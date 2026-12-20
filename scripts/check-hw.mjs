// check-hw.mjs — OFFLINE. Hardware signing (docs/hardware-signing.md §10).
//
// Drives the wallet's real Ledger code (src/lib/ledger/*, hwaccount, hwsign,
// prepareTxV2/prepareBump) against scripts/ledger-emulator.mjs — a device-side
// implementation of both Ledger protocols holding the public BIP39 test seed —
// and against a mock signer that only sees standard PSBTv2 bytes parsed by
// @scure/btc-signer. The core claim: a send or RBF bump signed through the
// device path is BYTE-IDENTICAL to the software path's buildTxV2/buildBump.
// Section L: two windows of the wallet keep each other's Ledger accounts
// (audit 2026-12-16, r2storage-2), also after storage refused one window's
// write (L6 to L6h4, r2rev-windows-2, its verification and the final
// verification of its repair).
//
// Run: npx tsx scripts/check-hw.mjs   (part of npm run check:offline)

const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}
const { webcrypto } = await import('node:crypto')
if (!globalThis.crypto) globalThis.crypto = webcrypto

const { HDKey } = await import('@scure/bip32')
const { mnemonicToSeedSync } = await import('@scure/bip39')
const { RawTx, Transaction, p2wpkh } = await import('@scure/btc-signer')
const { sha256 } = await import('@noble/hashes/sha2.js')
const { hex } = await import('@scure/base')
const { CHAINS } = await import('../src/lib/networks.ts')
const { deriveAccount } = await import('../src/lib/keys.ts')
const { buildTxV2, buildBump, prepareTxV2, prepareBump, decodeVerifiedTx } = await import('../src/lib/txbuild.ts')
const { fetchPrevTxs, buildSignRequest, assembleSigned, parseDerSignature, encodeDerSignature, SIGNATURE_MISMATCH } =
  await import('../src/lib/hwsign.ts')
const hwacc = await import('../src/lib/hwaccount.ts')
const { hardwareAccount, loadHardwareRecords, saveHardwareRecords } = hwacc
const { importLedgerAccount, verifyAddressOnLedger, ledgerSigner, LedgerError } = await import('../src/lib/ledger/index.ts')
const { makeFrames, FrameReader } = await import('../src/lib/ledger/framing.ts')
const { MerkleTree, ClientCommandInterpreter, WalletPolicy, leafHash, psbtV2Maps, serializePsbt } =
  await import('../src/lib/ledger/btcapp.ts')
const { unlockSecureStore, lockSecureStore, clearSecureStore } = await import('../src/lib/securestore.ts')
const { LedgerEmulator } = await import('./ledger-emulator.mjs')

let failures = 0
function check(name, cond, detail = '') {
  const ok = Boolean(cond)
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}
async function rejects(name, fn, test) {
  try {
    await fn()
    check(name, false, 'did not throw')
  } catch (e) {
    const ok = typeof test === 'function' ? test(e) : test.test(e instanceof Error ? e.message : String(e))
    check(name, ok, `${e?.kind ? `[${e.kind}] ` : ''}${e instanceof Error ? e.message : String(e)}`)
  }
}
const kind = (k) => (e) => e instanceof LedgerError && e.kind === k
const cat = (...p) => {
  const out = new Uint8Array(p.reduce((s, x) => s + x.length, 0))
  let o = 0
  for (const x of p) {
    out.set(x, o)
    o += x.length
  }
  return out
}
const json = (v) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x))

const MN = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const OTHER = 'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong'
const DEVICES = {
  btc: { app: 'Bitcoin', coinType: 0 },
  'btc-testnet': { app: 'Bitcoin Test', coinType: 1, testnet: true },
  ltc: { app: 'Litecoin', coinType: 2 },
}
const emu = (id, mnemonic = MN, extra = {}) =>
  new LedgerEmulator({ mnemonic, network: CHAINS[id].network, ...DEVICES[id], ...extra })
const src = (dev) => async () => dev.transport()

// ===========================================================================
console.log('--- A: HID framing ---')
{
  let ok = true
  for (const n of [0, 1, 2, 55, 56, 57, 58, 59, 60, 114, 115, 116, 117, 118, 200, 255, 260, 1000, 4000]) {
    const apdu = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255)
    const frames = makeFrames(apdu, 0xabcd)
    const r = new FrameReader(0xabcd)
    let out = null
    for (const f of frames) out = r.push(f)
    if (!out || hex.encode(out) !== hex.encode(apdu) || frames.some((f) => f.length !== 64)) ok = false
  }
  check('A1 frames round-trip at every boundary size (0…4000 bytes, 64-byte packets)', ok)
  const f = makeFrames(new Uint8Array(100), 0x1234)
  const bad = (mut) => {
    const r = new FrameReader(0x1234)
    try {
      for (const [i, fr] of f.entries()) r.push(i === 1 ? mut(fr.slice()) : fr)
      return false
    } catch {
      return true
    }
  }
  {
    // BL45: a stray frame from another exchange is skipped, not fatal
    const r = new FrameReader(0x1234)
    const stray = makeFrames(new Uint8Array(10).fill(7), 0x9999)[0]
    let out = null
    let threw = false
    try {
      out = r.push(f[0])
      out = r.push(stray) ?? out
      out = r.push(f[1])
    } catch {
      threw = true
    }
    check('A2 a frame on another channel (a late reply to an abandoned exchange) is skipped; the reply still assembles (bug audit 2026-10-27, BL45)',
      !threw && out !== null && out.length === 100)
  }
  check('A3 wrong tag refused', bad((x) => ((x[2] = 0x06), x)))
  check('A4 out-of-sequence frame refused', bad((x) => ((x[4] = 0x05), x)))
}

// ===========================================================================
console.log('--- B: merkle tree + client commands ---')
{
  const node = (l, r) => sha256(cat(Uint8Array.of(1), l, r))
  const naive = (ls) => {
    if (ls.length === 0) return new Uint8Array(32)
    if (ls.length === 1) return ls[0]
    let k = 1
    while (k * 2 < ls.length) k *= 2
    return node(naive(ls.slice(0, k)), naive(ls.slice(k)))
  }
  const verify = (lh, i, n, proof, root) => {
    // independent fold: recompute the split path top-down, then hash bottom-up
    const sides = []
    let lo = 0
    let hi = n
    while (hi - lo > 1) {
      let k = 1
      while (k * 2 < hi - lo) k *= 2
      if (i < lo + k) {
        sides.push('L')
        hi = lo + k
      } else {
        sides.push('R')
        lo = lo + k
      }
    }
    if (sides.length !== proof.length) return false
    let h = lh
    proof.forEach((p, d) => {
      h = sides[sides.length - 1 - d] === 'L' ? node(h, p) : node(p, h)
    })
    return hex.encode(h) === hex.encode(root)
  }
  let rootsOk = true
  let proofsOk = true
  for (let n = 0; n <= 70; n++) {
    const leaves = Array.from({ length: n }, (_, i) => leafHash(Uint8Array.of(i, n)))
    const t = new MerkleTree(leaves)
    if (hex.encode(t.root) !== hex.encode(naive(leaves))) rootsOk = false
    for (let i = 0; i < n; i++) if (!verify(leaves[i], i, n, t.proof(i), t.root)) proofsOk = false
  }
  check('B1 roots match an independent recursive reference for 0…70 leaves (empty = 32 zero bytes)', rootsOk)
  check('B2 every leaf proof (leaf-to-root) folds back to the root', proofsOk)

  const cci = new ClientCommandInterpreter()
  const elems = Array.from({ length: 70 }, (_, i) => Uint8Array.of(i))
  const tree = cci.addList(elems)
  const r = cci.execute(cat(Uint8Array.of(0x41), tree.root, Uint8Array.of(70, 0)))
  const total = r[32]
  const first = r[33]
  const more = cci.execute(Uint8Array.of(0xa0))
  check('B3 deep proof: 6 hashes inline, the rest via GET_MORE_ELEMENTS', total === 7 && first === 6 && more[0] === 1 && more[1] === 32)
  const big = Uint8Array.from({ length: 600 }, (_, i) => i & 255)
  cci.addPreimage(big)
  const p = cci.execute(cat(Uint8Array.of(0x40, 0x00), sha256(big)))
  let got = p.slice(4)
  while (got.length < 600) {
    const m = cci.execute(Uint8Array.of(0xa0))
    got = cat(got, m.subarray(2))
  }
  check('B4 600-byte preimage: varint length, 251 inline, rest streamed 1-byte elements', p[0] === 0xfd && p[3] === 251 && hex.encode(got) === hex.encode(big))
  const li = cci.execute(cat(Uint8Array.of(0x42), tree.root, leafHash(Uint8Array.of(42))))
  const miss = cci.execute(cat(Uint8Array.of(0x42), tree.root, leafHash(Uint8Array.of(0xff, 0xff))))
  check('B5 GET_MERKLE_LEAF_INDEX found / not found', li[0] === 1 && li[1] === 42 && miss.length === 2 && miss[0] === 0)
  const leafPre = cci.execute(cat(Uint8Array.of(0x40, 0x00), leafHash(Uint8Array.of(7))))
  check('B6 list elements are served as 0x00 || element', leafPre[0] === 2 && leafPre[1] === 2 && leafPre[2] === 0 && leafPre[3] === 7)
  const y = cci.execute(cat(Uint8Array.of(0x10), Uint8Array.of(1, 2, 3)))
  check('B7 YIELD stores the data and answers empty', y.length === 0 && hex.encode(cci.yielded[0]) === '010203')
}

// ===========================================================================
console.log('--- C: wallet policy ---')
const root = HDKey.fromMasterSeed(mnemonicToSeedSync(MN))
const MFP = root.identifier.slice(0, 4)
{
  const xpub = root.derive("m/84'/0'/0'").publicExtendedKey
  const pol = WalletPolicy.defaultWpkh(MFP, [0x80000054, 0x80000000, 0x80000000], xpub)
  check('C1 key info string', pol.keys[0] === `[73c5da0a/84'/0'/0']${xpub}`, pol.keys[0].slice(0, 30))
  const ser = pol.serialize()
  const want = cat(
    Uint8Array.of(0x02, 0x00, 11),
    sha256(new TextEncoder().encode('wpkh(@0/**)')),
    Uint8Array.of(1),
    sha256(cat(Uint8Array.of(0), new TextEncoder().encode(pol.keys[0]))),
  )
  check('C2 serialization: v2 | empty name | len+sha256(template) | 1 key | keys root', hex.encode(ser) === hex.encode(want))
  check('C3 wallet id = sha256(serialization)', hex.encode(pol.id()) === hex.encode(sha256(ser)))
}

// ===========================================================================
console.log('--- D: import + hardware accounts ---')
const hw = {}
const sw = {}
for (const id of ['btc', 'btc-testnet', 'ltc']) {
  const chain = CHAINS[id]
  const dev = emu(id)
  const rec = await importLedgerAccount(id, src(dev))
  hw[id] = hardwareAccount(rec)
  sw[id] = deriveAccount(MN, chain)
  const shown = dev.screens.at(-1)
  check(`D1 ${id}: import made the device show receive 0/0, and stored it`, shown?.kind === 'address' && shown.address === rec.verifiedAddress && rec.verifiedAddress === sw[id].address(0, 0).address, rec.verifiedAddress)
  check(`D2 ${id}: canonical xpub equals the software account's${id === 'ltc' ? ' (assembled from legacy replies, parent fingerprint included)' : ''}`, hw[id].xpubs.xpub === sw[id].xpubs.xpub && hw[id].xpubs.slip132 === sw[id].xpubs.slip132)
  let same = true
  for (const b of [0, 1]) for (let i = 0; i < 8; i++) if (hw[id].address(b, i).address !== sw[id].address(b, i).address) same = false
  check(`D3 ${id}: public derivation matches the seed derivation on both branches`, same)
  check(`D4 ${id}: no private key anywhere in the hardware account`, !('privateKey' in hw[id].address(0, 1)) && rec.masterFingerprint === (DEVICES[id].app === 'Litecoin' ? null : '73c5da0a'))
}
check('D5 BTC vector: m/84\'/0\'/0\'/0/0 = bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', hw.btc.address(0, 0).address === 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu')
check('D6 testnet record keeps the device tpub verbatim', hw['btc-testnet'].record.xpub.startsWith('tpub'))
{
  const r = hw.btc.record
  const bad = (name, mut) => {
    let threw = false
    try {
      hardwareAccount(mut({ ...r }))
    } catch {
      threw = true
    }
    check(`D7 record refused: ${name}`, threw)
  }
  bad('wrong network (tpub on mainnet)', (x) => ({ ...x, xpub: hw['btc-testnet'].record.xpub, id: hwacc.hardwareRecordId('btc', hw['btc-testnet'].record.xpub) }))
  bad('private extended key', (x) => {
    const xprv = root.derive("m/84'/0'/0'").privateExtendedKey
    return { ...x, xpub: xprv, id: hwacc.hardwareRecordId('btc', xprv) }
  })
  bad('wrong depth', (x) => {
    const k = root.derive("m/84'/0'").publicExtendedKey
    return { ...x, xpub: k, id: hwacc.hardwareRecordId('btc', k) }
  })
  bad('other account path', (x) => ({ ...x, accountPath: "m/84'/0'/1'" }))
  bad('id not bound to the xpub', (x) => ({ ...x, id: 'ledger:btc:0000000000000000' }))
  bad('verified address not derived by the xpub', (x) => ({ ...x, verifiedAddress: hw.btc.address(0, 1).address }))
  bad('unknown chain', (x) => ({ ...x, chain: 'doge' }))
}

// ===========================================================================
// Funding transactions (some segwit-serialized, to prove witness stripping)
const hexOf = new Map()
const client = { getRawTxHex: async (txid) => hexOf.get(txid) ?? (await Promise.reject(new Error('unknown tx'))) }
let seedByte = 1
function fund(chain, address, value, segwit) {
  const script = p2wpkh(sw[chain.id].address(0, 0).publicKey, chain.network).script
  const outScript = (() => {
    for (const b of [0, 1]) for (let i = 0; i < 20; i++) {
      const k = sw[chain.id].address(b, i)
      if (k.address === address) return p2wpkh(k.publicKey, chain.network).script
    }
    throw new Error('unknown test address')
  })()
  const raw = RawTx.encode({
    version: 2,
    segwitFlag: segwit,
    inputs: [{ txid: new Uint8Array(32).fill(seedByte++), index: 0, finalScriptSig: segwit ? new Uint8Array(0) : Uint8Array.of(0x51), sequence: 0xfffffffd }],
    outputs: [
      { amount: 777n, script },
      { amount: value, script: outScript },
    ],
    witnesses: segwit ? [[new Uint8Array(71).fill(7), new Uint8Array(33).fill(2)]] : undefined,
    lockTime: 0,
  })
  const txid = Transaction.fromRaw(raw, { allowUnknownOutputs: true, disableScriptCheck: true }).id
  hexOf.set(txid, hex.encode(raw))
  return txid
}
function coin(chain, branch, index, value, segwit) {
  const k = sw[chain.id].address(branch, index)
  return { txid: fund(chain, k.address, value, segwit), vout: 1, value, address: k.address, branch, index, confirmed: true }
}

/** Device path end to end: prepare → prevouts → request → device → assemble. */
async function viaDevice(chain, account, unsigned, dev, known) {
  const prev = await fetchPrevTxs(chain, client, unsigned, known)
  const req = buildSignRequest(unsigned, account, prev)
  const sigs = await ledgerSigner(account, src(dev)).sign(req)
  return { built: assembleSigned(unsigned, sigs), req, sigs }
}

/**
 * Mock signer: sees only standard PSBTv2 bytes, parsed by @scure/btc-signer.
 * One adaptation: btc-signer 1.8.1 reads PSBT_IN_PREVIOUS_TXID in display
 * (reversed) order, while BIP-370 — its own test vector, checked in G23 — and
 * Ledger use the raw hash. The wallet follows BIP-370; for btc-signer's parser
 * only that field is flipped. It still binds NON_WITNESS_UTXO to it.
 */
const forBtcSigner = (maps) => ({
  ...maps,
  inputs: maps.inputs.map((m) => new Map([...m].map(([k, v]) => [k, k === '0e' ? v.slice().reverse() : v]))),
})
const mockSigner = {
  async sign(req) {
    const tx = Transaction.fromPSBT(serializePsbt(forBtcSigner(psbtV2Maps(req))))
    const out = []
    for (let i = 0; i < tx.inputsLength; i++) {
      const inp = tx.getInput(i)
      const [[pub, { fingerprint, path }]] = inp.bip32Derivation
      if (fingerprint !== root.fingerprint) throw new Error('mock: foreign fingerprint')
      let k = root
      for (const p of path) k = k.deriveChild(p)
      if (hex.encode(k.publicKey) !== hex.encode(pub)) throw new Error('mock: derivation does not match pubkey')
      if (!inp.nonWitnessUtxo || !inp.witnessUtxo) throw new Error('mock: missing utxo data')
      tx.signIdx(k.privateKey, i)
      out.push({ index: i, publicKey: pub, signature: tx.getInput(i).partialSig[0][1] })
    }
    return out
  },
}

// ===========================================================================
console.log('--- E: sends — device-signed bytes == software bytes ---')
const originals = {}
for (const id of ['btc', 'btc-testnet', 'ltc']) {
  const chain = CHAINS[id]
  const utxos = [coin(chain, 0, 0, 80_000n, true), coin(chain, 0, 3, 50_000n, false), coin(chain, 1, 2, 30_000n, true)]
  const to = sw[id].address(0, 40).address
  for (const [label, amount, feeRate, sendMax] of [
    ['3 inputs + change', 120_000n, 3n, false],
    ['1 input + change', 20_000n, 5n, false],
    ['MAX sweep', 0n, 2n, true],
  ]) {
    const dev = emu(id)
    const soft = buildTxV2({ chain, utxos, keyFor: (u) => sw[id].address(u.branch, u.index), toAddress: to, amount, feeRate, sendMax, changeAddress: sw[id].address(1, 7).address })
    const unsigned = prepareTxV2({ chain, utxos, keyFor: (u) => hw[id].address(u.branch, u.index), toAddress: to, amount, feeRate, sendMax, change: hw[id].address(1, 7) })
    check(`E1 ${id} ${label}: review summary equals the software build`, unsigned.amount === soft.amount && unsigned.fee === soft.fee && unsigned.change === soft.change && unsigned.toAddress === soft.toAddress)
    const { built, req } = await viaDevice(chain, hw[id], unsigned, dev)
    check(`E2 ${id} ${label}: device-signed tx is byte-identical to buildTxV2`, built.hex === soft.hex && built.txid === soft.txid, `${built.txid.slice(0, 16)}…`)
    const screen = dev.screens.at(-1)
    check(`E3 ${id} ${label}: the device displayed exactly the review screen (recipient, amount, fee; change hidden)`, screen?.kind === 'tx' && json(screen.outputs) === json([{ address: to, amount: unsigned.amount }]) && screen.fee === unsigned.fee)
    check(`E4 ${id} ${label}: size estimate is an upper bound`, unsigned.vbytesEstimate >= built.vbytes, `${unsigned.vbytesEstimate} ≥ ${built.vbytes}`)
    if (id !== 'ltc') {
      const viaMock = assembleSigned(unsigned, await mockSigner.sign(req))
      check(`E5 ${id} ${label}: PSBTv2 parsed by @scure/btc-signer and signed from it — same bytes`, viaMock.hex === soft.hex)
    }
    if (label === '3 inputs + change') originals[id] = { soft, utxos }
  }
}

// Several coins from ONE segwit funding tx (change + receive in the same tx is
// the common case): the funding tx is fetched once and re-verified per coin.
{
  const chain = CHAINS.btc
  const k0 = sw.btc.address(0, 11)
  const k1 = sw.btc.address(1, 11)
  const raw = RawTx.encode({
    version: 2,
    segwitFlag: true,
    inputs: [{ txid: new Uint8Array(32).fill(0xab), index: 1, finalScriptSig: new Uint8Array(0), sequence: 0xfffffffd }],
    outputs: [
      { amount: 45_000n, script: p2wpkh(k1.publicKey, chain.network).script },
      { amount: 70_000n, script: p2wpkh(k0.publicKey, chain.network).script },
    ],
    witnesses: [[new Uint8Array(72).fill(5), new Uint8Array(33).fill(3)]],
    lockTime: 0,
  })
  const txid = Transaction.fromRaw(raw, { allowUnknownOutputs: true, disableScriptCheck: true }).id
  hexOf.set(txid, hex.encode(raw))
  const utxos = [
    { txid, vout: 1, value: 70_000n, address: k0.address, branch: 0, index: 11, confirmed: true },
    { txid, vout: 0, value: 45_000n, address: k1.address, branch: 1, index: 11, confirmed: true },
  ]
  const to = sw.btc.address(0, 42).address
  const soft = buildTxV2({ chain, utxos, keyFor: (u) => sw.btc.address(u.branch, u.index), toAddress: to, amount: 100_000n, feeRate: 2n, changeAddress: sw.btc.address(1, 12).address })
  const unsigned = prepareTxV2({ chain, utxos, keyFor: (u) => hw.btc.address(u.branch, u.index), toAddress: to, amount: 100_000n, feeRate: 2n, change: hw.btc.address(1, 12) })
  let fetches = 0
  const counting = { getRawTxHex: async (id) => (fetches++, hexOf.get(id)) }
  const prev = await fetchPrevTxs(chain, counting, unsigned)
  const sigs = await ledgerSigner(hw.btc, src(emu('btc'))).sign(buildSignRequest(unsigned, hw.btc, prev))
  check('E6 btc: two coins of one segwit funding tx — fetched once, both verified, bytes identical', fetches === 1 && assembleSigned(unsigned, sigs).hex === soft.hex, `fetches=${fetches}`)
}

// ===========================================================================
console.log('--- F: RBF bumps — device-signed bytes == buildBump ---')
for (const id of ['btc', 'ltc']) {
  const chain = CHAINS[id]
  const { soft, utxos } = originals[id]
  const dec = decodeVerifiedTx(chain, soft.txid, soft.hex)
  const byOut = new Map(utxos.map((u) => [`${u.txid}:${u.vout}`, u]))
  check(
    `F0 ${id}: decodeVerifiedTx reports outpoints as display txids (regression: they came back byte-reversed)`,
    dec.inputs.every((i) => byOut.has(`${i.prevTxid}:${i.prevVout}`)) && utxos.some((u) => u.txid !== u.txid.match(/../g).reverse().join('')),
  )
  const original = {
    txid: soft.txid,
    height: null,
    time: null,
    fee: soft.fee,
    rbfSignaled: dec.rbfSignaled,
    inputs: dec.inputs.map((i) => ({ ...i, address: byOut.get(`${i.prevTxid}:${i.prevVout}`).address, value: byOut.get(`${i.prevTxid}:${i.prevVout}`).value })),
    outputs: dec.outputs,
  }
  const ours = new Set()
  for (const b of [0, 1]) for (let i = 0; i < 12; i++) ours.add(sw[id].address(b, i).address)
  const find = (acct) => (addr) => {
    for (const b of [0, 1]) for (let i = 0; i < 12; i++) if (acct.address(b, i).address === addr) return acct.address(b, i)
    return null
  }
  const extra = [coin(chain, 0, 5, 60_000n, true)]
  for (const [label, rate, extras, conflict] of [
    ['higher rate', 10n, [], 0n],
    ['needs an extra input', 60n, extra, 0n],
    ['outbids an outside spender', 12n, [], 3_000n],
  ]) {
    const common = { chain, original, ourAddresses: ours, originalUtxos: [], extraUtxos: extras, newFeeRate: rate, conflictExtraFees: conflict }
    const softBump = buildBump({ ...common, keyFor: find(sw[id]), extraKeyFor: (u) => sw[id].address(u.branch, u.index), changeAddress: sw[id].address(1, 8).address })
    const unsigned = prepareBump({ ...common, keyFor: find(hw[id]), extraKeyFor: (u) => hw[id].address(u.branch, u.index), change: hw[id].address(1, 8) })
    const dev = emu(id)
    const { built } = await viaDevice(chain, hw[id], unsigned, dev)
    check(`F1 ${id} bump (${label}): device-signed replacement is byte-identical to buildBump`, built.hex === softBump.hex && built.fee === softBump.fee, `fee ${built.fee}`)
    check(`F2 ${id} bump (${label}): device showed the recipient and the new fee`, json(dev.screens.at(-1).outputs) === json([{ address: soft.toAddress, amount: soft.amount }]) && dev.screens.at(-1).fee === softBump.fee)
  }
}

// ===========================================================================
console.log('--- G: refusals ---')
{
  const id = 'btc'
  const chain = CHAINS[id]
  const utxos = [coin(chain, 0, 1, 90_000n, true), coin(chain, 1, 4, 40_000n, true)]
  const to = sw[id].address(0, 41).address
  const plan = () => prepareTxV2({ chain, utxos, keyFor: (u) => hw[id].address(u.branch, u.index), toAddress: to, amount: 100_000n, feeRate: 4n, change: hw[id].address(1, 9) })
  const signed = async (dev, unsigned = plan()) => {
    const prev = await fetchPrevTxs(chain, client, unsigned)
    return { unsigned, sigs: await ledgerSigner(hw[id], src(dev)).sign(buildSignRequest(unsigned, hw[id], prev)) }
  }
  for (const proto of ['btc', 'ltc']) {
    const dev = emu(proto, MN, { tamper: 'digest' })
    if (proto === 'btc') {
      const { unsigned, sigs } = await signed(dev)
      await rejects('G1 Bitcoin app signing a different digest is refused', () => assembleSigned(unsigned, sigs), (e) => e.message === SIGNATURE_MISMATCH)
    } else {
      const ltc = CHAINS.ltc
      const lu = [coin(ltc, 0, 2, 70_000n, true)]
      const unsigned = prepareTxV2({ chain: ltc, utxos: lu, keyFor: (u) => hw.ltc.address(u.branch, u.index), toAddress: sw.ltc.address(0, 41).address, amount: 30_000n, feeRate: 3n, change: hw.ltc.address(1, 9) })
      const prev = await fetchPrevTxs(ltc, client, unsigned)
      const sigs = await ledgerSigner(hw.ltc, src(dev)).sign(buildSignRequest(unsigned, hw.ltc, prev))
      await rejects('G2 Litecoin app signing a different digest is refused', () => assembleSigned(unsigned, sigs), (e) => e.message === SIGNATURE_MISMATCH)
      const dev2 = emu('ltc', MN, { tamper: 'trusted-amount' })
      await rejects('G3 Litecoin trusted input with another amount is refused before signing', () => ledgerSigner(hw.ltc, src(dev2)).sign(buildSignRequest(unsigned, hw.ltc, prev)), /different coin/)
    }
  }
  const good = await signed(emu(id))
  await rejects('G4 signatures swapped between inputs are refused', () => assembleSigned(good.unsigned, good.sigs.map((s, i, a) => ({ ...a[(i + 1) % a.length], index: s.index }))), (e) => e.message === SIGNATURE_MISMATCH)
  await rejects('G5 a missing signature is refused', () => assembleSigned(good.unsigned, good.sigs.slice(1)), (e) => e.message === SIGNATURE_MISMATCH)
  await rejects('G6 a duplicate / out-of-range index is refused', () => assembleSigned(good.unsigned, [...good.sigs, { ...good.sigs[0], index: 5 }]), (e) => e.message === SIGNATURE_MISMATCH)
  await rejects('G7 a signature under the wrong public key is refused', () => assembleSigned(good.unsigned, good.sigs.map((s) => ({ ...s, publicKey: hw.btc.address(0, 9).publicKey }))), (e) => e.message === SIGNATURE_MISMATCH)
  {
    // high-S: same signature, s → n − s. Valid ECDSA, non-standard; normalized.
    const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n
    const flip = (sig) => {
      const { r, s } = parseDerSignature(sig.subarray(0, -1))
      return cat(encodeDerSignature(r, N - s), Uint8Array.of(1))
    }
    const normal = assembleSigned(good.unsigned, good.sigs)
    const fromHigh = assembleSigned(good.unsigned, good.sigs.map((s) => ({ ...s, signature: flip(s.signature) })))
    check('G8 a high-S signature is normalized to low-S (same final bytes)', fromHigh.hex === normal.hex)
    const padded = good.sigs.map((s) => {
      const d = s.signature
      return { ...s, signature: cat(Uint8Array.of(0x30, d[1] + 1, 0x02, d[3] + 1, 0x00), d.subarray(4)) }
    })
    await rejects('G9 non-canonical DER is refused', () => assembleSigned(good.unsigned, padded), (e) => e.message === SIGNATURE_MISMATCH)
    const sighashNone = good.sigs.map((s) => ({ ...s, signature: cat(s.signature.subarray(0, -1), Uint8Array.of(2)) }))
    await rejects('G10 a non-SIGHASH_ALL signature is refused', () => assembleSigned(good.unsigned, sighashNone), (e) => e.message === SIGNATURE_MISMATCH)
  }
  {
    const u = plan()
    const liar = { getRawTxHex: async (txid) => (txid === u.inputs[0].txid ? hexOf.get(u.inputs[1].txid) : hexOf.get(txid)) }
    await rejects('G11 a provider returning the wrong funding tx is refused', () => fetchPrevTxs(chain, liar, u), /wrong transaction/)
    const inflated = { ...u, inputs: u.inputs.map((x, i) => (i === 0 ? { ...x, value: x.value + 1000n } : x)) }
    await rejects('G12 a scan that disagrees with the funding tx is refused', () => fetchPrevTxs(chain, client, inflated), /isn't what the scan reported/)
  }
  const prev = await fetchPrevTxs(chain, client, plan())
  const req = buildSignRequest(plan(), hw.btc, prev)
  await rejects('G13 a different Ledger (other seed) is refused before signing', () => ledgerSigner(hw.btc, src(emu('btc', OTHER))).sign(req), kind('wrong-device'))
  await rejects('G14 the same seed on a Litecoin account check: other seed refused', () => verifyAddressOnLedger(hw.ltc, 0, 0, src(emu('ltc', OTHER))), kind('wrong-device'))
  const rejecting = emu('btc')
  rejecting.approve = false
  await rejects('G15 user rejects on the Bitcoin app → "rejected"', () => ledgerSigner(hw.btc, src(rejecting)).sign(req), kind('rejected'))
  const rejectingLtc = emu('ltc')
  rejectingLtc.approve = false
  await rejects('G16 user rejects on the Litecoin app → "rejected"', () => verifyAddressOnLedger(hw.ltc, 0, 3, src(rejectingLtc)), kind('rejected'))
  const locked = emu('btc')
  locked.locked = true
  await rejects('G17 locked device → "locked"', () => ledgerSigner(hw.btc, src(locked)).sign(req), kind('locked'))
  await rejects('G18 dashboard instead of the app → "wrong-app"', () => ledgerSigner(hw.btc, src(emu('btc', MN, { app: 'BOLOS', version: '2.2.3' }))).sign(req), kind('wrong-app'))
  await rejects('G19 another app open → "wrong-app"', () => importLedgerAccount('btc', src(emu('btc', MN, { app: 'Ethereum', version: '1.10.4' }))), (e) => kind('wrong-app')(e) && /Ethereum/.test(e.message))
  await rejects('G20 Bitcoin app older than 2.1 → "app-too-old"', () => importLedgerAccount('btc', src(emu('btc', MN, { version: '2.0.6' }))), kind('app-too-old'))
  await rejects('G21 testnet account on the mainnet Bitcoin app → "wrong-app"', () => importLedgerAccount('btc-testnet', src(emu('btc'))), kind('wrong-app'))
  let threw = false
  try {
    prepareTxV2({ chain: CHAINS.doge, utxos: [], keyFor: () => null, toAddress: 'D', amount: 1n, feeRate: 1n, change: hw.btc.address(1, 0) })
  } catch (e) {
    threw = /native segwit only/.test(e.message)
  }
  check('G22 non-segwit chains are refused by the hardware path', threw)

  // BIP-370's own valid-PSBTv2 vector: its PSBT_IN_PREVIOUS_TXID equals the raw
  // sha256d of its NON_WITNESS_UTXO (internal byte order). Ours must too.
  const v = Buffer.from(
    'cHNidP8BAgQCAAAAAQQBAQEFAQIB+wQCAAAAAAEAUgIAAAABwaolbiFLlqGCL5PeQr/ztfP/jQUZMG41FddRWl6AWxIAAAAAAP////8BGMaaOwAAAAAWABSwo68UQghBJpPKfRZoUrUtsK7wbgAAAAABAR8Yxpo7AAAAABYAFLCjrxRCCEEmk8p9FmhStS2wrvBuAQ4gCwrZIUGcHIcZc11y3HOfnqngY40f5MHu8PmUQISBX8gBDwQAAAAAAQMIAAivLwAAAAABBBYAFMQw9kj8hWPZRMEtc6j1h7PMVTwWAAEDCIEhAQAAAAAAAQQWABSZNZWi1UrWcAvbqL0Vyn5HeKkXzQA=',
    'base64',
  ).toString('hex')
  const at = v.indexOf('0100520200')
  const vTx = hex.decode(v.slice(at + 6, at + 6 + 0x52 * 2))
  const vField = v.slice(v.indexOf('010e20') + 6, v.indexOf('010e20') + 70)
  const ours = psbtV2Maps(req).inputs[0]
  check(
    'G23 PSBT_IN_PREVIOUS_TXID uses BIP-370 byte order (raw sha256d, as in the BIP\'s own vector)',
    vField === hex.encode(sha256(sha256(vTx))) && hex.encode(ours.get('0e')) === hex.encode(sha256(sha256(ours.get('00')))),
  )
}

// ===========================================================================
console.log('--- H: on-device address verification ---')
for (const id of ['btc', 'btc-testnet', 'ltc']) {
  const dev = emu(id)
  await verifyAddressOnLedger(hw[id], 0, 6, src(dev))
  check(`H1 ${id}: the device displayed receive 0/6 and it matched`, dev.screens.at(-1)?.address === sw[id].address(0, 6).address)
}

// ===========================================================================
console.log('--- I: storage, lock, erase ---')
{
  await unlockSecureStore(MN)
  const recs = [hw.btc.record, hw.ltc.record]
  saveHardwareRecords(recs)
  await new Promise((r) => setTimeout(r, 50))
  const blob = localStorage.getItem('kailah.sec.hwaccounts')
  check('I1 records persist only as ciphertext (no xpub in the clear)', blob !== null && !blob.includes(hw.btc.record.xpub.slice(4, 20)) && !blob.includes('ledger:'))
  lockSecureStore()
  check('I2 locked: nothing readable', loadHardwareRecords().length === 0)
  await unlockSecureStore(MN)
  check('I3 unlocked again: both records come back intact', json(loadHardwareRecords()) === json(recs))
  saveHardwareRecords([...recs, { ...hw.btc.record, verifiedAddress: 'bc1qforged' }])
  check('I4 an inconsistent record is dropped on load, the rest survive', loadHardwareRecords().length === 2)
  // What another build wrote (audit 2026-12-16, r2storage-5): a record this
  // build can't read (here one of a later version) was dropped by the next
  // add or removal made here, so an account added in a newer tab left it.
  // It is kept as stored, never used. One with the id of a record this
  // build reads (the forged copy above) is not: the readable one stands.
  const sec = await import('../src/lib/securestore.ts')
  const later = { ...hw.ltc.record, v: 2, id: 'ledger:ltc:0123456789abcdef' }
  saveHardwareRecords([...recs, later, { ...hw.btc.record, verifiedAddress: 'bc1qforged' }])
  await hwacc.addHardwareRecord(hw['btc-testnet'].record)
  await hwacc.removeHardwareRecord(hw.ltc.record.id)
  await sec.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts')
  const stored = sec.secureGet('hwaccounts') ?? []
  const laterKept = stored.filter((r) => r.id === later.id)
  check("I4b a record this build can't read is kept as stored through an add and a removal here, and never loaded; a copy with a readable record's id goes",
    laterKept.length === 1 && json(laterKept[0]) === json(later) && stored.length === 3 && stored.filter((r) => r.id === hw.btc.record.id).length === 1 &&
      json(loadHardwareRecords().map((r) => r.id).sort()) === json([hw.btc.record.id, hw['btc-testnet'].record.id].sort()),
    `${stored.length} stored: ${stored.map((r) => r.id.split(':')[1]).join(', ')}`)
  await new Promise((r) => setTimeout(r, 50))
  clearSecureStore()
  check('I5 erase removes kailah.sec.hwaccounts', localStorage.getItem('kailah.sec.hwaccounts') === null && [...store.keys()].every((k) => !k.startsWith('kailah.sec.')))
}

// ===========================================================================
console.log('--- J: Speed up refuses a provider-forged original (audit 2026-10-26) ---')
{
  const { OutScript, Address } = await import('@scure/btc-signer')
  const { verifiedRawTxInfo, verifiedPrevout } = await import('../src/lib/txbuild.ts')
  const { assertSignedByUs, NOT_OURS } = await import('../src/lib/hwsign.ts')
  const chain = CHAINS.btc
  const OPTS = { allowUnknownOutputs: true, allowUnknownInputs: true, disableScriptCheck: true }
  const hexOf = new Map()
  const client = { getRawTxHex: async (t) => { const h = hexOf.get(t); if (!h) throw new Error('unknown ' + t); return h } }
  // one real coin of ours at 0/3, funded by a segwit tx the provider serves
  const k03 = sw.btc.address(0, 3)
  const fundRaw = RawTx.encode({
    version: 2, segwitFlag: true,
    inputs: [{ txid: new Uint8Array(32).fill(0x42), index: 0, finalScriptSig: new Uint8Array(0), sequence: 0xfffffffd }],
    outputs: [{ amount: 100_000n, script: p2wpkh(k03.publicKey, chain.network).script }],
    witnesses: [[new Uint8Array(71).fill(9), new Uint8Array(33).fill(2)]], lockTime: 0,
  })
  const fundTxid = Transaction.fromRaw(fundRaw, OPTS).id
  hexOf.set(fundTxid, hex.encode(fundRaw))
  const attacker = deriveAccount(OTHER, chain).address(0, 0).address
  const myChange = sw.btc.address(1, 2)
  // the provider's forgery: our coin, RBF-signalled, paying the attacker, garbage witness
  const forgedRaw = RawTx.encode({
    version: 2, segwitFlag: true,
    inputs: [{ txid: hex.decode(fundTxid), index: 0, finalScriptSig: new Uint8Array(0), sequence: 0xfffffffd }],
    outputs: [
      { amount: 60_000n, script: OutScript.encode(Address(chain.network).decode(attacker)) },
      { amount: 39_000n, script: p2wpkh(myChange.publicKey, chain.network).script },
    ],
    witnesses: [[new Uint8Array(72).fill(0xde), new Uint8Array(33).fill(0xad)]], lockTime: 0,
  })
  const forgedTxid = Transaction.fromRaw(forgedRaw, OPTS).id
  hexOf.set(forgedTxid, hex.encode(forgedRaw))
  // a genuine original: our own signed send of the same coin
  const genuine = buildTxV2({
    chain, utxos: [{ txid: fundTxid, vout: 0, value: 100_000n, address: k03.address, branch: 0, index: 3 }],
    keyFor: () => k03, toAddress: attacker, amount: 60_000n, feeRate: 2n, sendMax: false, changeAddress: myChange.address,
  })
  hexOf.set(genuine.txid, genuine.hex)
  // exactly BumpModal's preparation up to the signature check
  const prepare = async (txid) => {
    const rawHex = await client.getRawTxHex(txid)
    const decoded = decodeVerifiedTx(chain, txid, rawHex)
    const fundingHex = new Map()
    for (const inp of decoded.inputs) if (!fundingHex.has(inp.prevTxid)) fundingHex.set(inp.prevTxid, await client.getRawTxHex(inp.prevTxid))
    const original = verifiedRawTxInfo({ txid, height: null, time: null }, decoded, (p, v) => verifiedPrevout(chain, p, fundingHex.get(p), v))
    const inputs = original.inputs.map((inp) => ({ publicKey: hw.btc.address(0, 3).publicKey, value: inp.value }))
    assertSignedByUs(chain, rawHex, inputs)
    return original
  }
  await rejects('J1 the forged "pending" tx is refused before any replacement is planned', () => prepare(forgedTxid), (e) => e.message === NOT_OURS)
  let original = null
  try { original = await prepare(genuine.txid) } catch (e) { original = e }
  check('J2 our own pending tx passes the same check, with the device-derived keys', original !== null && !(original instanceof Error) && original.outputs.length === 2, original instanceof Error ? original.message : '')
}

// ===========================================================================
console.log('--- K: a Ledger that re-enumerates, a check that can\'t be abandoned, a removed account (bug audit 2026-10-27) ---')
{
  // BM27: opening an app, or a replug, re-enumerates the device and kills
  // the handle; the session must reopen instead of failing the next tap
  const { makeHid, makeHidDevice, installNavigator } = await import('./fakehid.mjs')
  const { browserTransport, closeLedgerSession } = await import('../src/lib/ledger/index.ts')
  const device = emu('btc')
  const hw = hardwareAccount(await importLedgerAccount('btc', src(device)))
  const hid = makeHid()
  hid.devices.push(makeHidDevice(device, hid))
  installNavigator(hid)
  const tap = async () => {
    try {
      await verifyAddressOnLedger(hw, 0, 1, browserTransport(true))
      return 'ok'
    } catch (e) {
      return e?.kind ?? e?.message
    }
  }
  device.app = 'BOLOS'
  check('K1 a tap while the dashboard is open asks for the Bitcoin app', (await tap()) === 'wrong-app')
  device.app = 'Bitcoin'
  hid.reenumerate(device)
  check('K2 the user opens the app (the device re-enumerates): the next tap works, not "Your Ledger disconnected" (BM27)', (await tap()) === 'ok')
  check('K3 ...and the one after it, on the same handle', (await tap()) === 'ok')
  hid.reenumerate(device)
  check('K4 after a replug between two actions, the first tap reopens the device and works', (await tap()) === 'ok')
  // a browser that never reports the old device gone: the wrong-app answer
  // already let the handle go, so opening the app still works
  device.app = 'BOLOS'
  check('K4b (dashboard again: wrong app)', (await tap()) === 'wrong-app')
  device.app = 'Bitcoin'
  for (const d of hid.devices) d.gone = true // gone without a 'disconnect' event
  hid.devices.push(makeHidDevice(device, hid))
  check('K4c ...and opening the app works even when the browser never reports the old device gone', (await tap()) === 'ok')
  await closeLedgerSession()
  delete globalThis.navigator

  const { readFileSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
  // BM28: the Receive check holds the modal open while the device shows the address
  check('K5 the Receive modal can\'t be closed while "Verify on Ledger" waits on the device (BM28)', /canDismiss=\{!device\.busy\}/.test(read('components/ReceiveModal.tsx')))
  // BM29: removing a Ledger account mid-scan (or another window removing it:
  // both reach the slot through applyHwRecords)
  const app = read('App.tsx')
  const removal = app.slice(app.indexOf('const applyHwRecords'), app.indexOf('const handleExportCsv'))
  check('K6 removing a Ledger account clears its slot\'s scan bookkeeping, so re-adding it doesn\'t spin until lock (BM29)',
    ['scanInFlightRef', 'pendingManualScanRef', 'escalatedRef', 'lastTotalsRef'].every((r) => removal.includes(`delete ${r}.current[key]`)))
  check('K6b ...and a scan still in flight for it keeps no address map (persist: isCurrent)', /persist: isCurrent,/.test(app))

  // BL44: a Ledger on this wallet's own recovery phrase
  const importer = read('components/HardwareImportModal.tsx')
  check('K7 a Ledger account that is this wallet\'s own (same first address) is not added twice (BL44)',
    /if \(ownFirstAddress\(rec\.chain\) === rec\.verifiedAddress\) \{\n\s+setDuplicate\('own'\)/.test(importer) && /ownFirstAddress=\{\(id\) => accountsRef\.current\?\.\[id\]\?\.address\(0, 0\)\.address\}/.test(app))
  // BL46: the device opens while the tap's activation lasts
  const bump = read('components/BumpModal.tsx')
  check('K8 Speed up opens the Ledger before fetching the funding transactions (the chooser needs the tap) (BL46)',
    bump.indexOf('const transport = await browserTransport(true)()') > 0 && bump.indexOf('const transport = await browserTransport(true)()') < bump.indexOf('const prevTxs = await fetchPrevTxs(chain, client, u, prep.fundingHex)'))
  // BL48: the words
  const { toLedgerError } = await import('../src/lib/ledger/index.ts')
  const { LedgerStatusError } = await import('../src/lib/ledger/transport.ts')
  const declined = toLedgerError(new LedgerStatusError(0x6985))
  const outside = toLedgerError(new Error('mempool.space broadcast failed (HTTP 502)'))
  check('K9 a decline says nothing was signed (true of an address check too), and an error from outside the device is not a "Ledger problem" (BL48)',
    declined.kind === 'rejected' && /nothing was signed/.test(declined.message) && !/Nothing was sent/.test(declined.message) && outside.kind === 'other' &&
      /'Couldn’t finish'/.test(read('components/LedgerPrompt.tsx')) && !/tap Connect/.test(read('lib/ledger/index.ts')))
}

// ===========================================================================
// Two windows of the wallet open at once (two tabs, or the installed app and
// a tab) share the Ledger list in storage. Each read it at unlock and wrote
// its own copy back on every add or removal: an add in one window dropped
// the account the other had added, and a removal put back one the other had
// removed (audit 2026-12-16, r2storage-2). Window B here is a second copy of
// the store and the module over the same storage (second-window.mjs); a
// window that hasn't re-read holds its old copy, as one whose storage event
// hasn't come yet does, or as App's state did.
console.log('--- L: two windows (audit 2026-12-16, r2storage-2) ---')
{
  const sec = await import('../src/lib/securestore.ts')
  const { secondWindow } = await import('./second-window.mjs')
  const B = await secondWindow(['src/lib/securestore.ts', 'src/lib/hwaccount.ts'])
  const C = await secondWindow(['src/lib/securestore.ts', 'src/lib/hwaccount.ts'])
  const [secB, hwB] = [B['src/lib/securestore.ts'], B['src/lib/hwaccount.ts']]
  const [secC, hwC] = [C['src/lib/securestore.ts'], C['src/lib/hwaccount.ts']]
  const ids = (list) => (list ?? []).map((r) => r.id.split(':')[1]).sort().join(' + ') || 'none'
  // what storage holds, read by a third window that writes nothing
  const onDisk = async () => {
    await sec.securePersisted('hwaccounts')
    await secB.securePersisted('hwaccounts')
    await secC.refreshSecure('hwaccounts')
    return ids(hwC.loadHardwareRecords())
  }
  const [ltc, btc, tbtc] = [hw.ltc.record, hw.btc.record, hw['btc-testnet'].record]
  sec.clearSecureStore()
  await sec.unlockSecureStore(MN)
  await secB.unlockSecureStore(MN)
  await secC.unlockSecureStore(MN)
  check('L0 window B is a copy of the module with a store of its own, over the same storage', hwB !== hwacc && secB !== sec && hwB.loadHardwareRecords().length === 0)

  // both windows read an empty list at unlock
  // each change lands before the next one starts, as a person's would: two
  // windows writing in the same moment can still lose one of the two (open
  // by decision, SECURITY-REVIEW 9)
  const landed = async () => {
    await sec.securePersisted('hwaccounts')
    await secB.securePersisted('hwaccounts')
  }
  await hwacc.addHardwareRecord(ltc) // A adds a Litecoin account
  await landed()
  const bAdds = await hwB.addHardwareRecord(btc) // B, still holding the empty list, adds a Bitcoin one
  const l1 = await onDisk()
  check("L1 window B adds a Ledger account after window A added one it never read: storage keeps both (B's own copy said none)",
    l1 === 'btc + ltc' && ids(bAdds) === 'btc + ltc', l1)
  await hwacc.addHardwareRecord(tbtc) // A, holding only its own Litecoin add, adds a testnet one
  await landed()
  const l1b = await onDisk()
  check("L1b ...and the other way round: A's next add, from a copy without B's account, keeps it", l1b === 'btc + btc-testnet + ltc', l1b)

  const bRemoves = await hwB.removeHardwareRecord(ltc.id) // B, which never read A's testnet add, removes the Litecoin account
  await landed()
  const l2 = await onDisk()
  check("L2 a removal in B keeps the account A added since B read the list", l2 === 'btc + btc-testnet' && ids(bRemoves) === 'btc + btc-testnet', l2)
  await hwacc.removeHardwareRecord(tbtc.id) // A, whose copy still lists the Litecoin account, removes the testnet one
  const l2b = await onDisk()
  check("L2b ...and a removal in A doesn't put back the account B removed (A's copy still had it)", l2b === 'btc', l2b)

  // hearing of the other window's change
  await secB.refreshSecure('hwaccounts') // B up to date
  let heardB = 0
  const offB = hwB.onHardwareRecordsChange(() => heardB++)
  await secB.refreshSecure('hwaccounts')
  const quiet = heardB
  await hwacc.addHardwareRecord(ltc)
  await sec.securePersisted('hwaccounts')
  await secB.refreshSecure('hwaccounts') // as B's storage event does
  check("L3 window B is told when a re-read brings in A's list, and then reads it; a re-read that brings nothing new tells nothing",
    quiet === 0 && heardB === 1 && ids(hwB.loadHardwareRecords()) === 'btc + ltc', `${quiet} then ${heardB}; B reads ${ids(hwB.loadHardwareRecords())}`)
  let heardA = 0
  const offA = hwacc.onHardwareRecordsChange(() => heardA++)
  await hwacc.removeHardwareRecord(ltc.id)
  check("L3b ...and a window's own change tells it nothing (its caller has the list)", heardA === 0)
  offA()
  offB()

  // a change started just before a lock writes nothing
  await sec.securePersisted('hwaccounts')
  const late = hwacc.addHardwareRecord(tbtc)
  sec.lockSecureStore()
  const lateResult = await late
  const l4 = await onDisk()
  check('L4 an add started just before the wallet locked writes nothing and says so (null)', lateResult === null && l4 === 'btc', `${lateResult === null ? 'null' : ids(lateResult)}; storage ${l4}`)
  await sec.unlockSecureStore(MN)

  // App builds no list of its own any more
  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  // a callback's text, up to the next one
  const fn = (name) => {
    const head = `const ${name} = useCallback`
    const start = app.indexOf(head)
    return start < 0 ? '' : app.slice(start, app.indexOf('useCallback', start + head.length))
  }
  check('L5 App writes the Ledger list only through the fresh-read changes (no saveHardwareRecords, no list built from its own copy), and takes up a list another window stored',
    !/saveHardwareRecords/.test(app) && !/\[\.\.\.hwRecordsRef\.current|hwRecordsRef\.current\.filter\(/.test(app) &&
      /void addHardwareRecord\(rec\)\.then/.test(fn('handleHardwareAdded')) && /void removeHardwareRecord\(id\)\.then/.test(fn('handleHardwareRemove')) &&
      /onHardwareRecordsChange\(\(\) => applyHwRecords\(loadHardwareRecords\(\)\)\)/.test(app))

  // After one write storage refused (quota full), a window never read the
  // list again: a re-read kept its own copy of a name with no merge, so it
  // never heard of a Ledger account another window added or removed, and
  // its next add or removal that landed erased that window's change, and a
  // record a later build had stored (review of round 2, 2026-12-16,
  // r2rev-windows-2). It now re-reads and puts its own unsaved changes back
  // on top (mergeHardwareRecords, through setSecureMerge), as the double-pay
  // ledger and the contact book do.
  // Another device's Bitcoin account gives A something new to add once
  // storage has room again; `later` is a record of a later build, on a
  // network this build doesn't know.
  const other = await importLedgerAccount('btc', src(emu('btc', OTHER)))
  const later = {
    v: 2, id: 'ledger:newnet:00112233aabbccdd', chain: 'newnet', device: 'ledger', app: 'newapp', accountPath: "m/84'/7'/0'",
    xpub: 'a later build\'s key', masterFingerprint: null, verifiedAddress: 'nw1qlater', label: 'On a newer network', addedAt: 13,
  }
  const label = new Map([[ltc.id, 'ltc'], [btc.id, 'btc'], [tbtc.id, 'tbtc'], [other.id, 'other'], [later.id, 'later']])
  const named = (list) => (Array.isArray(list) ? list.map((r) => label.get(r?.id) ?? json(r)).sort().join(' + ') || 'none' : json(list))
  // everything storage holds, read by the third window
  const rawDisk = async () => {
    await landed()
    await secC.refreshSecure('hwaccounts')
    return secC.secureGet('hwaccounts')
  }
  /** storage holds `list`, and windows A and B have read it */
  const start = async (list) => {
    sec.clearSecureStore()
    await sec.unlockSecureStore(MN)
    saveHardwareRecords(list)
    await landed()
    secB.lockSecureStore()
    await secB.unlockSecureStore(MN)
  }
  const realSet = globalThis.localStorage.setItem
  /** `act` in window A with the browser refusing every write, until A's refused write has settled */
  const refusing = async (act) => {
    globalThis.localStorage.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    try {
      const out = await act()
      return { out, stored: await sec.securePersisted('hwaccounts') }
    } finally {
      globalThis.localStorage.setItem = realSet
    }
  }

  await start([ltc])
  const aAdds = await refusing(() => hwacc.addHardwareRecord(btc)) // A adds a Bitcoin account; storage is full
  // meanwhile B, whose writes land, adds a testnet account and removes the
  // Litecoin one, and a later build's window stores a record of its own
  await hwB.addHardwareRecord(tbtc)
  await hwB.removeHardwareRecord(ltc.id)
  await secB.securePersisted('hwaccounts')
  secB.secureSet('hwaccounts', [...secB.secureGet('hwaccounts'), later])
  await secB.securePersisted('hwaccounts')
  let toldA = 0
  const offTold = hwacc.onHardwareRecordsChange(() => toldA++)
  await sec.refreshSecure('hwaccounts') // as A's storage event does
  offTold()
  const l6 = named(hwacc.loadHardwareRecords())
  check("L6 after an add storage refused, window A still hears of the list B stored meanwhile, and reads it with its own unsaved add on top: B's testnet account in, the Litecoin account B removed out (A used to keep its own copy for good)",
    aAdds.stored === false && named(aAdds.out) === 'btc + ltc' && toldA === 1 && l6 === 'btc + tbtc', `${toldA} told; A reads ${l6}`)
  const aAddsAgain = await hwacc.addHardwareRecord(other) // storage has room again: A adds another device's account
  const l6b = await rawDisk()
  check("L6b ...and A's next add that lands keeps B's add and B's removal, A's own unsaved add and new one, and the later build's record as it stored it (never loaded here): it used to write its own copy over them",
    named(l6b) === 'btc + later + other + tbtc' && json(l6b.find((r) => r.id === later.id)) === json(later) &&
      named(hwC.loadHardwareRecords()) === 'btc + other + tbtc' && named(aAddsAgain) === 'btc + other + tbtc',
    named(l6b))

  // the same account added in both windows: one id (the chain, and the key
  // the device gave for that chain's account path) is one account, and the
  // copy storage holds stands for it
  await start([btc])
  await refusing(() => hwacc.addHardwareRecord({ ...tbtc, label: 'Testnet (A)' }))
  await hwB.addHardwareRecord({ ...tbtc, label: 'Testnet (B)' })
  await hwB.addHardwareRecord(ltc)
  await secB.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts')
  const heldOnce = hwacc.loadHardwareRecords().filter((r) => r.id === tbtc.id)
  await hwacc.addHardwareRecord(other)
  const l6c = await rawDisk()
  // where storage holds a later build's copy under that id, the record this build reads stands in its place
  const overLater = hwacc.mergeHardwareRecords?.([btc], [btc, tbtc], [{ ...tbtc, v: 2 }, btc])
  check("L6c an account added in both windows (one id) is held and stored once, as storage has it (B's copy), beside B's other add; over a later build's copy of it, A's readable record stands in its place",
    heldOnce.length === 1 && heldOnce[0].label === 'Testnet (B)' && named(l6c) === 'btc + ltc + other + tbtc' &&
      l6c.filter((r) => r.id === tbtc.id).length === 1 && l6c.find((r) => r.id === tbtc.id)?.label === 'Testnet (B)' &&
      json(overLater) === json([tbtc, btc]),
    `${heldOnce.length} held, ${heldOnce[0]?.label}; storage ${named(l6c)}`)

  // ...and then removed in the other window (verification of
  // r2rev-windows-2, 2026-12-16): A held its own copy, which differed from
  // the stored one by its import time alone, and read that as a change of
  // its own for good, so B's removal came back with A's next change, in
  // both windows
  await start([btc])
  await refusing(() => hwacc.addHardwareRecord({ ...ltc, addedAt: 2000 }))
  await hwB.addHardwareRecord({ ...ltc, addedAt: 3000 }) // B's user adds the same account, and storage takes it
  await secB.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts') // A's storage event
  const asStored = hwacc.loadHardwareRecords().find((r) => r.id === ltc.id)?.addedAt
  await hwB.removeHardwareRecord(ltc.id) // then B's user removes it
  await secB.securePersisted('hwaccounts')
  let toldL6c2 = 0
  const offL6c2 = hwacc.onHardwareRecordsChange(() => toldL6c2++)
  await sec.refreshSecure('hwaccounts')
  offL6c2()
  const l6c2A = named(hwacc.loadHardwareRecords())
  await hwacc.addHardwareRecord(tbtc) // storage has room again: A's next change lands
  const l6c2 = named(await rawDisk())
  await secB.refreshSecure('hwaccounts')
  check("L6c2 ...and once storage holds that account, A holds the stored copy: when B's user then removes it, A is told and drops it, and A's next change that lands doesn't put it back (it came back in both windows)",
    asStored === 3000 && toldL6c2 === 1 && l6c2A === 'btc' && l6c2 === 'btc + tbtc' && named(hwB.loadHardwareRecords()) === 'btc + tbtc',
    `A held ${asStored}; ${toldL6c2} told; A reads ${l6c2A}; storage ${l6c2}`)

  // ...and one A's user removed and added again, both writes refused,
  // which B's user then removed (final verification of the repair of
  // r2rev-windows-2, 2026-12-17): A's copy differed from the one A last saw
  // there by its import time alone, which read as a change of A's, and B's
  // removal came back with A's next change that landed, in both windows.
  // Removed and added again, it is the same account (the id is the chain and
  // the key the device gave), so no change of A's: B's removal, which
  // landed after A's two changes (A reads storage before each), stands.
  await start([btc, ltc])
  const l6hRefused = await refusing(async () => {
    await hwacc.removeHardwareRecord(ltc.id)
    return hwacc.addHardwareRecord({ ...ltc, addedAt: 5000 })
  })
  await hwB.removeHardwareRecord(ltc.id)
  await secB.securePersisted('hwaccounts')
  let toldL6h = 0
  const offL6h = hwacc.onHardwareRecordsChange(() => toldL6h++)
  await sec.refreshSecure('hwaccounts')
  offL6h()
  const l6hA = named(hwacc.loadHardwareRecords())
  await hwacc.addHardwareRecord(other) // storage has room again: A's next change lands
  const l6h = named(await rawDisk())
  await secB.refreshSecure('hwaccounts')
  check("L6h an account A's user removed and added again, both writes refused, is no change of A's: when B's user then removes it, A is told and drops it, and A's next change that lands doesn't put it back (it came back in both windows)",
    l6hRefused.stored === false && named(l6hRefused.out) === 'btc + ltc' && toldL6h === 1 && l6hA === 'btc' && l6h === 'btc + other' &&
      named(hwB.loadHardwareRecords()) === 'btc + other',
    `${toldL6h} told; A reads ${l6hA}; storage ${l6h}`)
  // ...while one A's user adds after A has read B's removal is an add of A's
  await start([btc, ltc])
  await refusing(() => hwacc.removeHardwareRecord(ltc.id))
  await hwB.removeHardwareRecord(ltc.id)
  await secB.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts')
  await refusing(() => hwacc.addHardwareRecord({ ...ltc, addedAt: 6000 }))
  await hwacc.addHardwareRecord(other) // storage has room again
  const l6h2 = await rawDisk()
  check("L6h2 ...while an account A's user adds again once A has read B's removal is an add of A's: A's next change that lands stores it, as A added it",
    named(l6h2) === 'btc + ltc + other' && l6h2.find((r) => r.id === ltc.id)?.addedAt === 6000, named(l6h2))

  // ...and an account A's user added over a later build's copy of it, which
  // A read but couldn't load, its write refused: when that build's window
  // then removes it, the removal came after A's add (A reads storage
  // before each change) and stands; A's add came back over it, in every
  // window (verification of 74c24af, 2026-12-17). Where that build's window
  // rewrites its copy instead, A's record stands in its place, as a record
  // this build can load does over any later build's copy (L6c, L6c3).
  await start([{ ...ltc, v: 2 }, btc])
  const l6h3Refused = await refusing(() => hwacc.addHardwareRecord(ltc))
  secB.secureSet('hwaccounts', [btc]) // the later build's window removes its Litecoin account, and storage takes it
  await secB.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts')
  const l6h3A = named(hwacc.loadHardwareRecords())
  await hwacc.addHardwareRecord(other) // storage has room again
  const l6h3 = named(await rawDisk())
  await start([{ ...ltc, v: 2 }, btc])
  await refusing(() => hwacc.addHardwareRecord(ltc))
  secB.secureSet('hwaccounts', [{ ...ltc, v: 2, note: 'rewritten by a later build' }, btc])
  await secB.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts')
  await hwacc.addHardwareRecord(other)
  const l6h3b = await rawDisk()
  check("L6h3 an account A's user added over a later build's copy of it, its write refused, stays removed once that build's window removes it, in A and through A's next change that lands (it came back); rewritten there instead, A's record stands in its place, as over any later build's copy (L6c)",
    l6h3Refused.stored === false && l6h3A === 'btc' && l6h3 === 'btc + other' && named(l6h3b) === 'btc + ltc + other' && json(l6h3b.find((r) => r.id === ltc.id)) === json(ltc),
    `A reads ${l6h3A}; storage ${l6h3}, then ${named(l6h3b)}`)
  // ...while an account A's user removed and added again, no change of A's,
  // leaves a later build's copy written there since as it is
  await start([btc, ltc])
  await refusing(async () => {
    await hwacc.removeHardwareRecord(ltc.id)
    await hwacc.addHardwareRecord({ ...ltc, addedAt: 7000 })
  })
  const laterLtc = { ...ltc, v: 2, note: "a later build's copy" }
  secB.secureSet('hwaccounts', [btc, laterLtc]) // a later build's window rewrites the account in its own form
  await secB.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts')
  await hwacc.addHardwareRecord(other) // storage has room again
  const l6h4 = await rawDisk()
  check("L6h4 ...and a later build's copy written since stands as stored over an account A's user removed and added again (no change of A's), through A's next change that lands",
    named(l6h4) === 'btc + ltc + other' && json(l6h4.find((r) => r.id === ltc.id)) === json(laterLtc), named(l6h4))

  // an account A's user adds where storage holds a later build's copy of
  // it, which A read but can't load: A's record is a change of A's own
  // (the copy A last saw is that later build's), and stands in that copy's
  // place when B changes another account
  await start([{ ...ltc, v: 2 }, btc])
  await refusing(() => hwacc.addHardwareRecord(ltc))
  await hwB.addHardwareRecord(tbtc)
  await secB.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts')
  const l6c3A = named(hwacc.loadHardwareRecords())
  await hwacc.addHardwareRecord(other) // storage has room again
  const l6c3 = await rawDisk()
  check("L6c3 an account A's user added over a later build's copy of it that A had read (and couldn't load) is a change of A's against that copy: it stays in the copy's place when B adds another account, A goes on loading it, and A's next change that lands stores it beside B's",
    l6c3A === 'btc + ltc + tbtc' && named(l6c3) === 'btc + ltc + other + tbtc' && l6c3.filter((r) => r.id === ltc.id).length === 1 &&
      l6c3.find((r) => r.id === ltc.id)?.v === 1,
    `A reads ${l6c3A}; storage ${named(l6c3)}`)

  // a removal storage refused, and the other window's change to that account
  await start([ltc, btc, tbtc])
  await refusing(async () => {
    await hwacc.removeHardwareRecord(ltc.id)
    await hwacc.removeHardwareRecord(tbtc.id)
  })
  await hwB.addHardwareRecord({ ...ltc, label: 'Litecoin, renamed' }) // B changes the Litecoin account meanwhile
  await secB.securePersisted('hwaccounts')
  await hwacc.addHardwareRecord(other)
  const l6d = await rawDisk()
  check("L6d A's removals storage refused still go when its next change lands, except where B changed the account meanwhile: B's change stands",
    named(l6d) === 'btc + ltc + other' && l6d.find((r) => r.id === ltc.id)?.label === 'Litecoin, renamed', named(l6d))

  // a list this build can't read, and input it can't make sense of
  await start([btc])
  await refusing(() => hwacc.addHardwareRecord(ltc))
  const newer = { v: 2, accounts: [{ id: btc.id, of: "a later build's list" }] }
  secB.secureSet('hwaccounts', newer)
  await secB.securePersisted('hwaccounts')
  let rereadThrew = null
  try {
    await sec.refreshSecure('hwaccounts')
  } catch (e) {
    rereadThrew = e
  }
  const heldNewer = sec.secureGet('hwaccounts')
  const odd = [undefined, null, 7, 'x', {}, [], [null, 7, 'x', [], {}], [{ id: 7 }, { id: 'ledger:x:1' }, { id: 'ledger:x:1', v: 3 }], [later], newer]
  let mergeThrew = null
  for (const b of odd) for (const m of odd) for (const f of odd) {
    try {
      hwacc.mergeHardwareRecords(b, m, f)
    } catch (e) {
      mergeThrew = e
    }
  }
  for (const [b, m, f] of [[[btc], [btc, btc, { ...btc, verifiedAddress: 'bc1qforged' }], [{ ...btc, verifiedAddress: 'bc1qforged' }, btc]], [odd[6], [btc], odd[7]], [[btc], 'x', [btc, later]]]) {
    try {
      hwacc.mergeHardwareRecords(b, m, f)
    } catch (e) {
      mergeThrew = e
    }
  }
  check("L6e a list in a shape this build can't read (a later build's) stays exactly as storage holds it in a window whose add storage refused, which then loads no account from it; and the merge never throws, whatever the three copies hold",
    rereadThrew === null && json(heldNewer) === json(newer) && hwacc.loadHardwareRecords().length === 0 && mergeThrew === null,
    `${rereadThrew ?? mergeThrew ?? ''} A holds ${json(heldNewer)}`)
  // ...and once a window of this build stores a list over it, A takes that
  // list up: were it to hold on to its copy of the later build's list, it
  // would never hear of B's account, and its next add that landed would
  // drop it
  await secB.refreshSecure('hwaccounts')
  await hwB.addHardwareRecord(btc) // B, which reads the later build's list as none, adds a Bitcoin account: a list again
  await secB.securePersisted('hwaccounts')
  await sec.refreshSecure('hwaccounts')
  const l6fA = named(hwacc.loadHardwareRecords())
  await hwacc.addHardwareRecord(other) // storage has room again: A adds another device's account
  const l6f = named(await rawDisk())
  check("L6f ...and once window B, of this build, stores a list over that one, A (whose unsaved add went with the list it couldn't read) takes B's list up, and its next add that lands keeps B's account",
    l6fA === 'btc' && l6f === 'btc + other', `A reads ${l6fA}; storage ${l6f}`)

  // one account stored twice under its id, a later build's copy and one
  // this build reads, in either order (a later build may keep both)
  const twice = []
  for (const order of [[{ ...ltc, v: 2 }, ltc], [ltc, { ...ltc, v: 2 }]]) {
    await start([btc])
    await refusing(() => hwacc.addHardwareRecord(tbtc))
    secB.secureSet('hwaccounts', [...order, btc])
    await secB.securePersisted('hwaccounts')
    await sec.refreshSecure('hwaccounts')
    const held = sec.secureGet('hwaccounts')
    twice.push(`${named(hwacc.loadHardwareRecords())}, held v${held.filter((r) => r?.id === ltc.id).map((r) => r.v).join(' v')}`)
  }
  check("L6g one account stored twice under its id, a later build's copy and a record this build reads, in either order: a window whose add storage refused holds the one it reads, once, and loads it beside its own add (holding the later build's copy instead, it would lose the account, and its next write would drop it from storage)",
    twice.every((t) => t === 'btc + ltc + tbtc, held v1'), twice.join('; '))
  sec.clearSecureStore()
  secB.lockSecureStore()
  secC.lockSecureStore()
}

console.log(`\n${failures === 0 ? 'ALL HARDWARE CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`)
process.exit(failures === 0 ? 0 : 1)
