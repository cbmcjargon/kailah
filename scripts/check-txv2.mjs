// Standalone verification for the v2 transaction layer:
//   src/lib/txbuild.ts   (buildTxV2, buildBump, buildSwapTx, decodeSwapTx, swapCoins)
//   src/lib/history.ts   (classifyTxs)
//   src/lib/csvexport.ts (txsToCsv)
//
// Run from the repo root: npx tsx scripts/check-txv2.mjs
// Exits nonzero on any failed assertion. Keys are derived inline via @scure so
// this doesn't depend on keys.ts / scanner.ts (which may be mid-build).

import { mnemonicToSeedSync } from '@scure/bip39'
import { HDKey } from '@scure/bip32'
import { RawTx, p2pkh, p2wpkh } from '@scure/btc-signer'
import { sha256 } from '@noble/hashes/sha2.js'
import { hex } from '@scure/base'
import { CHAINS } from '../src/lib/networks.ts'
import {
  buildTxV2,
  buildBump,
  decodeVerifiedTx,
  verifiedPrevout,
  verifiedRawTxInfo,
} from '../src/lib/txbuild.ts'
import { classifyTxs } from '../src/lib/history.ts'
import { csvExportHint, txsToCsv } from '../src/lib/csvexport.ts'

let failures = 0
function check(name, cond, detail = '') {
  const ok = Boolean(cond)
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}
function checkThrows(name, fn, msgRe) {
  try {
    fn()
    check(name, false, 'did not throw')
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    check(name, msgRe.test(msg), `message: "${msg}"`)
  }
}
const absBig = (v) => (v < 0n ? -v : v)

// --- inline HD key derivation (do NOT import keys.ts) ----------------------
const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const root = HDKey.fromMasterSeed(mnemonicToSeedSync(MNEMONIC))

function deriveAt(chain, branch, index) {
  const path = `${chain.accountPath}/${branch}/${index}`
  const node = root.derive(path)
  if (!node.privateKey || !node.publicKey) throw new Error('derivation failed')
  const payment =
    chain.addressType === 'p2wpkh'
      ? p2wpkh(node.publicKey, chain.network)
      : p2pkh(node.publicKey, chain.network)
  return {
    chain: chain.id,
    address: payment.address,
    path,
    publicKey: node.publicKey,
    privateKey: node.privateKey,
    branch,
    index,
  }
}
const scriptOf = (chain, key) =>
  (chain.addressType === 'p2wpkh' ? p2wpkh(key.publicKey, chain.network) : p2pkh(key.publicKey, chain.network))
    .script

// Encode a synthetic funding tx paying `value` to `key`'s address (for legacy
// nonWitnessUtxo signing), returning {txid, hex}.
function fund(chain, key, value, seed) {
  return fundScript(scriptOf(chain, key), value, seed)
}
// The same, paying `value` into any output script, byte for byte as given.
function fundScript(script, value, seed) {
  const raw = RawTx.encode({
    version: 1,
    segwitFlag: undefined,
    inputs: [
      { txid: new Uint8Array(32).fill(seed), index: 0, finalScriptSig: Uint8Array.from([0x51]), sequence: 0xffffffff },
    ],
    outputs: [{ amount: value, script }],
    witnesses: undefined,
    lockTime: 0,
  })
  return { txid: hex.encode(sha256(sha256(raw)).reverse()), hex: hex.encode(raw) }
}

// ===========================================================================
// Case A: buildTxV2 BTC segwit, two utxos from DIFFERENT indices/keys
// ===========================================================================
console.log('--- Case A: buildTxV2 BTC p2wpkh, per-input keys ---')
const btc = CHAINS.btc
const kA0 = deriveAt(btc, 0, 0) // funds input #0
const kA1 = deriveAt(btc, 0, 1) // funds input #1
const changeA = deriveAt(btc, 1, 0) // fresh change address
const recipA = deriveAt(btc, 0, 9) // stand-in external recipient

// Distinct values so input ordering (largest-first) is deterministic.
const uA0 = { txid: 'a1'.repeat(32), vout: 0, value: 80000n, address: kA0.address, branch: 0, index: 0 }
const uA1 = { txid: 'b2'.repeat(32), vout: 1, value: 50000n, address: kA1.address, branch: 0, index: 1 }
const keyByAddr = { [kA0.address]: kA0, [kA1.address]: kA1 }

const a = buildTxV2({
  chain: btc,
  utxos: [uA1, uA0], // pass out of order; selection sorts largest-first
  keyFor: (u) => keyByAddr[u.address],
  toAddress: recipA.address,
  amount: 100000n, // > either single utxo ⇒ forces BOTH inputs (distinct keys)
  feeRate: 2n,
  changeAddress: changeA.address,
})
const rawA = RawTx.decode(hex.decode(a.hex))
check('A1 two inputs', rawA.inputs.length === 2, `n=${rawA.inputs.length}`)
// largest-first ⇒ input0 = uA0 (80000), input1 = uA1 (50000)
check('A2 input0 = uA0 outpoint', hex.encode(rawA.inputs[0].txid) === uA0.txid && rawA.inputs[0].index === 0)
check('A3 input1 = uA1 outpoint', hex.encode(rawA.inputs[1].txid) === uA1.txid && rawA.inputs[1].index === 1)
check('A4 RBF sequence on both', rawA.inputs.every((i) => i.sequence === 0xfffffffd))
// per-index signing: witness = [sig, pubkey]; pubkey must be that input's key
check(
  'A5 input0 signed with kA0 pubkey',
  rawA.witnesses && hex.encode(rawA.witnesses[0][1]) === hex.encode(kA0.publicKey),
  rawA.witnesses ? hex.encode(rawA.witnesses[0][1]) : 'no witness',
)
check(
  'A6 input1 signed with kA1 pubkey (DIFFERENT key)',
  rawA.witnesses && hex.encode(rawA.witnesses[1][1]) === hex.encode(kA1.publicKey),
  rawA.witnesses ? hex.encode(rawA.witnesses[1][1]) : 'no witness',
)
check('A7 keys really differ', hex.encode(kA0.publicKey) !== hex.encode(kA1.publicKey))
// outputs: recipient + change to FRESH change address
const recipScript = scriptOf(btc, recipA)
const changeScript = scriptOf(btc, changeA)
const outRecip = rawA.outputs.find((o) => hex.encode(o.script) === hex.encode(recipScript))
const outChange = rawA.outputs.find((o) => hex.encode(o.script) === hex.encode(changeScript))
check('A8 recipient output = 100000 to toAddress', outRecip !== undefined && outRecip.amount === 100000n)
check('A9 change pays FRESH change addr', outChange !== undefined && outChange.amount === a.change, `change=${a.change}`)
check(
  'A10 change addr is NOT any input address',
  hex.encode(changeScript) !== hex.encode(scriptOf(btc, kA0)) &&
    hex.encode(changeScript) !== hex.encode(scriptOf(btc, kA1)),
)
const sumA = rawA.outputs.reduce((s, o) => s + o.amount, 0n)
check('A11 inputs = outputs + fee', sumA + a.fee === 130000n, `sum=${sumA} fee=${a.fee}`)
check(
  'A12 fee >= vbytes*rate and within 2 vB',
  a.fee >= BigInt(a.vbytes) * 2n && a.fee - BigInt(a.vbytes) * 2n <= 4n,
  `fee=${a.fee} vbytes=${a.vbytes}`,
)
check('A13 delivered amount', a.amount === 100000n)

// ===========================================================================
// Case B: buildTxV2 DOGE legacy, two synthetic-funded inputs
// ===========================================================================
console.log('--- Case B: buildTxV2 DOGE p2pkh, per-input keys ---')
const doge = CHAINS.doge
const kB0 = deriveAt(doge, 0, 0)
const kB1 = deriveAt(doge, 0, 1)
const changeB = deriveAt(doge, 1, 0)
const recipB = deriveAt(doge, 0, 9)
const fB0 = fund(doge, kB0, 300000000n, 0xc0)
const fB1 = fund(doge, kB1, 200000000n, 0xc1)
const uB0 = { txid: fB0.txid, vout: 0, value: 300000000n, rawTxHex: fB0.hex, address: kB0.address, branch: 0, index: 0 }
const uB1 = { txid: fB1.txid, vout: 0, value: 200000000n, rawTxHex: fB1.hex, address: kB1.address, branch: 0, index: 1 }
const keyByAddrB = { [kB0.address]: kB0, [kB1.address]: kB1 }

const b = buildTxV2({
  chain: doge,
  utxos: [uB0, uB1],
  keyFor: (u) => keyByAddrB[u.address],
  toAddress: recipB.address,
  amount: 400000000n, // > either single utxo ⇒ forces BOTH legacy inputs
  feeRate: doge.fixedFeeRate,
  changeAddress: changeB.address,
})
const rawB = RawTx.decode(hex.decode(b.hex))
check('B1 version 1', rawB.version === 1)
check('B2 no segwit flag', !rawB.segwitFlag)
check('B3 two inputs', rawB.inputs.length === 2)
check('B4 sequence 0xffffffff (no RBF on doge)', rawB.inputs.every((i) => i.sequence === 0xffffffff))
// input0 = uB0 (300M, larger) signed by kB0; input1 = uB1 signed by kB1
check(
  'B5 input0 scriptSig ends with kB0 pubkey',
  hex.encode(rawB.inputs[0].txid) === uB0.txid &&
    hex.encode(rawB.inputs[0].finalScriptSig).endsWith(hex.encode(kB0.publicKey)),
)
check(
  'B6 input1 scriptSig ends with kB1 pubkey (DIFFERENT key)',
  hex.encode(rawB.inputs[1].txid) === uB1.txid &&
    hex.encode(rawB.inputs[1].finalScriptSig).endsWith(hex.encode(kB1.publicKey)),
)
check('B7 both scriptSigs look like sig+pubkey', rawB.inputs.every((i) => i.finalScriptSig.length >= 100))
const changeScriptB = scriptOf(doge, changeB)
const outChangeB = rawB.outputs.find((o) => hex.encode(o.script) === hex.encode(changeScriptB))
check('B8 change pays fresh change addr, above dust', outChangeB !== undefined && b.change >= doge.dustLimit)
check('B9 inputs = outputs + fee', rawB.outputs.reduce((s, o) => s + o.amount, 0n) + b.fee === 500000000n)

// ===========================================================================
// Case C: sendMax — single output, no change
// ===========================================================================
console.log('--- Case C: buildTxV2 sendMax ---')
const c = buildTxV2({
  chain: btc,
  utxos: [uA0, uA1],
  keyFor: (u) => keyByAddr[u.address],
  toAddress: recipA.address,
  amount: 0n,
  feeRate: 2n,
  sendMax: true,
  changeAddress: changeA.address,
})
const rawC = RawTx.decode(hex.decode(c.hex))
check('C1 single output', rawC.outputs.length === 1)
check('C2 output pays recipient', hex.encode(rawC.outputs[0].script) === hex.encode(recipScript))
check('C3 amount + fee = total (130000)', c.amount + c.fee === 130000n && rawC.outputs[0].amount === c.amount)
check('C4 change 0', c.change === 0n)
check('C5 both inputs swept', rawC.inputs.length === 2)

// ===========================================================================
// Case CB: the same three sends, byte for byte. buildSwapTx (Case S) gave the
// shared coin selection a way to price one more output (2026-12-08); a send
// that passes none must come out exactly as it did before. These ids and
// hashes of the signed bytes were recorded from the tree as it stood before
// that change. Signing is deterministic, so they hold until the selection,
// the fee estimate or the signing library changes: change them only with a
// reason you can name.
// ===========================================================================
console.log('--- Case CB: buildTxV2 bytes unchanged ---')
{
  const sha = (h) => hex.encode(sha256(hex.decode(h)))
  for (const [label, built, txid, bytes] of [
    ['A (BTC, two inputs, change)', a, '98309d50ba3a08b95bbcedc4bad2af49f6dbc59e1a4d49fb73848d8ebc5bb678', 'fe9605cc77e89e29531581894a7380ef4d87254a773115d7a79be3ee12896696'],
    ['B (DOGE, two legacy inputs, change)', b, '655856139c75c66e7f09125e892ff04250187273e8cb3e8190c8695fb3069582', '8297f5c0d46f971119068ef327fff2494fff248fedfe02eb323e4a65bace6134'],
    ['C (BTC, send everything)', c, 'e26c41895ff671db0f0911f3b2204489174c1eeafbaa6acd2700c79a91750951', '4fb6a3f01750f6e6e31029fa0273858456ff89ef4936d0d7bb195641f63dcff0'],
  ]) {
    check(`CB1 Case ${label}: the same transaction id as before the swap builder`, built.txid === txid, built.txid)
    check(`CB2 Case ${label}: the same signed bytes (sha256)`, sha(built.hex) === bytes, sha(built.hex))
  }
  check('CB3 ...at the same fees and change (A 418 / 29582, B 748000 / 99252000, C 356 / 0)',
    a.fee === 418n && a.change === 29582n && b.fee === 748000n && b.change === 99252000n && c.fee === 356n && c.change === 0n)
}

// ===========================================================================
// Case D: buildBump — RBF replacement at a higher rate
// ===========================================================================
console.log('--- Case D: buildBump ---')
// Original: 2 inputs (kA0, kA1), recipient 40000, change to changeA, rate 2.
const orig = a // reuse Case A's tx
const origChangeAddr = changeA.address
// Reconstruct the provider-normalized RawTxInfo for `orig`.
const rawOrig = RawTx.decode(hex.decode(orig.hex))
const allUtxos = [uA0, uA1]
const origInputs = rawOrig.inputs.map((inp) => {
  const txid = hex.encode(inp.txid)
  const u = allUtxos.find((x) => x.txid === txid && x.vout === inp.index)
  return { address: u.address, value: u.value, prevTxid: txid, prevVout: inp.index }
})
const original = {
  txid: orig.txid,
  height: null,
  time: null,
  fee: orig.fee,
  inputs: origInputs,
  outputs: [
    { address: recipA.address, value: orig.amount }, // recipient
    { address: origChangeAddr, value: orig.change }, // our change (to be dropped)
  ],
  rbfSignaled: true,
}
const ourAddresses = new Set([kA0.address, kA1.address, origChangeAddr, changeA.address])
const bumpChange = deriveAt(btc, 1, 1)
const bump = buildBump({
  chain: btc,
  original,
  ourAddresses,
  keyFor: (addr) => keyByAddr[addr] ?? null,
  originalUtxos: allUtxos,
  extraUtxos: [],
  extraKeyFor: () => {
    throw new Error('no extra expected')
  },
  newFeeRate: 6n,
  changeAddress: bumpChange.address,
})
const rawBump = RawTx.decode(hex.decode(bump.hex))
// same inputs (same outpoints)
const bumpOutpoints = rawBump.inputs.map((i) => `${hex.encode(i.txid)}:${i.index}`).sort()
const origOutpoints = origInputs.map((i) => `${i.prevTxid}:${i.prevVout}`).sort()
check('D1 spends the same inputs', JSON.stringify(bumpOutpoints) === JSON.stringify(origOutpoints))
// keeps recipient output + value
const bumpRecip = rawBump.outputs.find((o) => hex.encode(o.script) === hex.encode(recipScript))
check('D2 keeps recipient output at original value', bumpRecip !== undefined && bumpRecip.amount === 100000n)
// old change addr dropped; new change to bumpChange
const oldChangeScript = scriptOf(btc, changeA)
const bumpChangeScript = scriptOf(btc, bumpChange)
check('D3 old change output dropped', !rawBump.outputs.some((o) => hex.encode(o.script) === hex.encode(oldChangeScript)))
check(
  'D4 new change to fresh bump change addr',
  rawBump.outputs.some((o) => hex.encode(o.script) === hex.encode(bumpChangeScript) && o.amount === bump.change),
)
// pays strictly higher absolute fee AND higher feerate
check('D5 higher absolute fee', bump.fee > orig.fee, `bump=${bump.fee} orig=${orig.fee}`)

// D5b/D5c — regression for the live -26 rejection ("less fees than
// conflicting txs"): when an unconfirmed OUTSIDE spender re-spent an output,
// the replacement must outbid the original PLUS that spender's fee; and a
// node-reported absolute floor must be honored even above the rate math.
{
  const extra = 5_000n // pretend an outside spender paid 5000 sats
  const bumpC = buildBump({
    chain: btc,
    original,
    ourAddresses,
    keyFor: (addr) => keyByAddr[addr] ?? null,
    originalUtxos: allUtxos,
    extraUtxos: [],
    extraKeyFor: () => {
      throw new Error('no extra expected')
    },
    newFeeRate: 6n,
    changeAddress: bumpChange.address,
    conflictExtraFees: extra,
  })
  check(
    'D5b conflict fees raise the floor (fee ≥ orig + extra + vsize)',
    bumpC.fee >= orig.fee + extra + BigInt(bumpC.vbytes),
    `fee=${bumpC.fee} needed>=${orig.fee + extra + BigInt(bumpC.vbytes)}`,
  )
  const floor = 30_000n
  const bumpF = buildBump({
    chain: btc,
    original,
    ourAddresses,
    keyFor: (addr) => keyByAddr[addr] ?? null,
    originalUtxos: allUtxos,
    extraUtxos: [],
    extraKeyFor: () => {
      throw new Error('no extra expected')
    },
    newFeeRate: 6n,
    changeAddress: bumpChange.address,
    absoluteFeeFloor: floor,
  })
  check('D5c node-reported absolute floor honored', bumpF.fee >= floor, `fee=${bumpF.fee} floor=${floor}`)
  check('D5c floor still balances (fee+outputs=inputs)', bumpF.fee + bumpF.amount + bumpF.change === uA0.value + uA1.value)
}
const origRateNum = Number(orig.fee) / orig.vbytes
const bumpRateNum = Number(bump.fee) / bump.vbytes
check('D6 higher fee rate', bumpRateNum > origRateNum, `bump=${bumpRateNum.toFixed(3)} orig=${origRateNum.toFixed(3)}`)
// signatures valid: both witness pubkeys match their input's key
check(
  'D7 signatures valid (per-input keys)',
  rawBump.witnesses &&
    hex.encode(rawBump.witnesses[0][1]) === hex.encode(kA0.publicKey) &&
    hex.encode(rawBump.witnesses[1][1]) === hex.encode(kA1.publicKey),
)

// D2 sub-case: bump needs EXTRA utxos when the rate is high enough
console.log('--- Case D2: buildBump pulling extra utxos ---')
const kD = deriveAt(btc, 0, 0)
const changeD = deriveAt(btc, 1, 0)
const recipD = deriveAt(btc, 0, 9)
const uD = { txid: 'd1'.repeat(32), vout: 0, value: 45000n, address: kD.address, branch: 0, index: 0 }
const origD = buildTxV2({
  chain: btc,
  utxos: [uD],
  keyFor: () => kD,
  toAddress: recipD.address,
  amount: 40000n,
  feeRate: 2n,
  changeAddress: changeD.address,
})
check('D2a original has small change', origD.change > 0n && origD.change < 6000n, `change=${origD.change}`)
const rawOrigD = RawTx.decode(hex.decode(origD.hex))
const origDInputs = rawOrigD.inputs.map((inp) => ({
  address: kD.address,
  value: uD.value,
  prevTxid: hex.encode(inp.txid),
  prevVout: inp.index,
}))
const originalD = {
  txid: origD.txid,
  height: null,
  time: null,
  fee: origD.fee,
  inputs: origDInputs,
  outputs: [
    { address: recipD.address, value: origD.amount },
    { address: changeD.address, value: origD.change },
  ],
  rbfSignaled: true,
}
const kExtra = deriveAt(btc, 0, 2)
const uExtra = { txid: 'e2'.repeat(32), vout: 0, value: 30000n, address: kExtra.address, branch: 0, index: 2 }
const bumpChangeD = deriveAt(btc, 1, 3)
const bumpD = buildBump({
  chain: btc,
  original: originalD,
  ourAddresses: new Set([kD.address, changeD.address, kExtra.address, bumpChangeD.address]),
  keyFor: (addr) => (addr === kD.address ? kD : null),
  originalUtxos: [uD],
  extraUtxos: [uExtra],
  extraKeyFor: () => kExtra,
  newFeeRate: 40n, // high enough that the recovered value can't cover it alone
  changeAddress: bumpChangeD.address,
})
const rawBumpD = RawTx.decode(hex.decode(bumpD.hex))
check('D2b pulled the extra input', rawBumpD.inputs.length === 2)
check(
  'D2c extra outpoint present',
  rawBumpD.inputs.some((i) => hex.encode(i.txid) === uExtra.txid && i.index === 0),
)
check('D2d higher absolute fee', bumpD.fee > origD.fee, `bump=${bumpD.fee} orig=${origD.fee}`)
check(
  'D2e extra input signed with extra key',
  rawBumpD.witnesses &&
    rawBumpD.inputs.some(
      (i, idx) =>
        hex.encode(i.txid) === uExtra.txid && hex.encode(rawBumpD.witnesses[idx][1]) === hex.encode(kExtra.publicKey),
    ),
)

// D3 sub-case: precondition failures
console.log('--- Case D3: buildBump preconditions ---')
checkThrows(
  'D3a non-rbf throws',
  () => buildBump({ ...bumpArgsFor(original, keyByAddr), original: { ...original, rbfSignaled: false } }),
  /can't be sped up/i,
)
checkThrows(
  'D3b unresolvable input key throws',
  () =>
    buildBump({
      ...bumpArgsFor(original, keyByAddr),
      keyFor: () => null,
    }),
  /can't be sped up/i,
)
function bumpArgsFor(orig, keymap) {
  return {
    chain: btc,
    original: orig,
    ourAddresses,
    keyFor: (addr) => keymap[addr] ?? null,
    originalUtxos: allUtxos,
    extraUtxos: [],
    extraKeyFor: () => {
      throw new Error('no extra')
    },
    newFeeRate: 6n,
    changeAddress: bumpChange.address,
  }
}

// ===========================================================================
// Case E: classifyTxs
// ===========================================================================
console.log('--- Case E: classifyTxs ---')
const A1 = 'ourReceive1'
const A2 = 'ourChange1'
const EXT = 'externalAddr'
const OUR = new Set([A1, A2])
const tip = 105

const txIn = {
  txid: 'ff01'.padEnd(64, '0'),
  height: 100,
  time: 1000,
  fee: 500n,
  inputs: [{ address: EXT, value: 100000n, prevTxid: 'p'.repeat(64), prevVout: 0 }],
  outputs: [{ address: A1, value: 100000n }],
  rbfSignaled: false,
}
const txOut = {
  txid: 'ff02'.padEnd(64, '0'),
  height: null,
  time: 2000,
  fee: 5000n,
  inputs: [{ address: A1, value: 100000n, prevTxid: 'q'.repeat(64), prevVout: 0 }],
  outputs: [
    { address: EXT, value: 70000n },
    { address: A2, value: 25000n }, // change back to us
  ],
  rbfSignaled: true,
}
const txSelf = {
  txid: 'ff03'.padEnd(64, '0'),
  height: 90,
  time: 900,
  fee: 2000n,
  inputs: [{ address: A1, value: 50000n, prevTxid: 'r'.repeat(64), prevVout: 0 }],
  outputs: [{ address: A2, value: 48000n }],
  rbfSignaled: false,
}
const txOutNoRbf = {
  txid: 'ff04'.padEnd(64, '0'),
  height: null,
  time: 2500,
  fee: 3000n,
  inputs: [{ address: A1, value: 60000n, prevTxid: 's'.repeat(64), prevVout: 0 }],
  outputs: [{ address: EXT, value: 57000n }],
  rbfSignaled: false, // pending + all ours, but NO rbf ⇒ not bumpable
}
const txOutForeignInput = {
  txid: 'ff05'.padEnd(64, '0'),
  height: null,
  time: 2600,
  fee: 1000n,
  inputs: [
    { address: A1, value: 30000n, prevTxid: 't'.repeat(64), prevVout: 0 },
    { address: EXT, value: 10000n, prevTxid: 'u'.repeat(64), prevVout: 0 }, // not ours
  ],
  outputs: [{ address: EXT, value: 39000n }],
  rbfSignaled: true, // pending + rbf, but an input isn't ours ⇒ not bumpable
}

const sums = classifyTxs([txIn, txOut, txSelf, txOutNoRbf, txOutForeignInput], OUR, tip)
const byId = Object.fromEntries(sums.map((s) => [s.txid, s]))

check('E1 in: direction', byId[txIn.txid].direction === 'in')
check('E2 in: amount = +100000', byId[txIn.txid].amount === 100000n)
check('E3 in: counterparty = external sender', byId[txIn.txid].counterparty === EXT)
check('E4 in: confirmations = tip-h+1 = 6', byId[txIn.txid].confirmations === 6)
check('E5 in: not pending', byId[txIn.txid].pending === false)

check('E6 out: direction', byId[txOut.txid].direction === 'out')
check('E7 out: amount = -(100000-25000) = -75000', byId[txOut.txid].amount === -75000n)
check('E8 out: counterparty = recipient EXT', byId[txOut.txid].counterparty === EXT)
check('E9 out: pending', byId[txOut.txid].pending === true && byId[txOut.txid].confirmations === 0)
check('E10 out: bumpable (pending+rbf+all ours)', byId[txOut.txid].bumpable === true)

check('E11 self: direction', byId[txSelf.txid].direction === 'self')
check('E12 self: amount = -fee = -2000', byId[txSelf.txid].amount === -2000n)
check('E13 self: counterparty null (no external output)', byId[txSelf.txid].counterparty === null)

check('E14 noRbf: not bumpable', byId[txOutNoRbf.txid].bumpable === false)
check('E15 foreignInput: not bumpable (input not ours)', byId[txOutForeignInput.txid].bumpable === false)

// sort: pending first (by time desc), then confirmed by height desc
const order = sums.map((s) => s.txid)
const pendingIds = new Set([txOut.txid, txOutNoRbf.txid, txOutForeignInput.txid])
const firstThreePending = order.slice(0, 3).every((id) => pendingIds.has(id))
check('E16 pending sorted before confirmed', firstThreePending, order.join(','))
// pending order by time desc: 2600 (foreign) > 2500 (noRbf) > 2000 (out)
check(
  'E17 pending ordered by time desc',
  order[0] === txOutForeignInput.txid && order[1] === txOutNoRbf.txid && order[2] === txOut.txid,
)
// confirmed order by height desc: txIn (100) before txSelf (90)
check('E18 confirmed ordered by height desc', order[3] === txIn.txid && order[4] === txSelf.txid)

// ===========================================================================
// Case F: txsToCsv
// ===========================================================================
console.log('--- Case F: txsToCsv ---')
const csvRows = [
  {
    txid: 'aaa',
    direction: 'in',
    amount: 100000000n, // 1 BTC
    fee: null,
    time: 1700000000,
    height: 800000,
    confirmations: 3,
    pending: false,
    counterparty: 'bc1qexample',
    bumpable: false,
  },
  {
    txid: 'bbb',
    direction: 'out',
    amount: -75000n,
    fee: 5000n,
    time: null,
    height: null,
    confirmations: 0,
    pending: true,
    counterparty: 'weird,addr"x', // forces RFC-4180 quoting
    bumpable: true,
  },
]
const csv = txsToCsv(btc, csvRows)
const lines = csv.split('\n')
check('F1 header: the amount is the net change, and the fee column says it is already in it (bug audit 2026-10-27, BL2)', lines[0] === 'Date,Type,Net amount BTC,Fee paid BTC (included in net amount),Counterparty,Txid,Confirmations', lines[0])
check('F2 in row: date ISO + positive amount + empty fee', lines[1] === `${new Date(1700000000 * 1000).toISOString()},in,1,,bc1qexample,aaa,3`)
check('F3 out row: pending date + negative amount', lines[2].startsWith('pending,out,-0.00075,0.00005,'))
check('F4 RFC-4180 quoting of comma+quote field', lines[2].includes('"weird,addr""x"'))
check('F5 exactly 3 lines (header + 2)', lines.length === 3)
const inWithFee = txsToCsv(btc, [{ ...csvRows[0], fee: 1234n }]).split('\n')[1]
check('F6 an incoming row has no fee: the sender paid it (BL2)', inWithFee === `${new Date(1700000000 * 1000).toISOString()},in,1,,bc1qexample,aaa,3`, inWithFee)
{
  const { readFileSync } = await import('node:fs')
  const detail = readFileSync(new URL('../src/components/TxDetailModal.tsx', import.meta.url), 'utf8')
  const settings = readFileSync(new URL('../src/components/SettingsModal.tsx', import.meta.url), 'utf8')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  check('F7 the detail view says an incoming fee was the sender\'s (BL2)', /paid by the sender/.test(detail))
  const real = ['Bitcoin', 'Dogecoin', 'Litecoin']
  check('F8 the export hint names the networks the file holds, each once (BL2)',
    csvExportHint(['Bitcoin testnet'], ['Bitcoin testnet']) === 'One file: Bitcoin testnet history' &&
    csvExportHint(['Bitcoin', 'Dogecoin'], real) === 'One file: Bitcoin and Dogecoin history' &&
    csvExportHint(['Bitcoin', 'Litecoin', 'Dogecoin', 'Bitcoin'], real) === 'One file: Bitcoin, Litecoin and Dogecoin history')
  // r2journeys-3 (audit 2026-12-16): the file holds the Bitcoin-family networks' history only, and a
  // wallet whose activity was all on Solana, TRON or a 0x network read "No history yet" there, the
  // export greyed out, while its cards listed that activity. Exporting those networks too is a
  // feature of its own; until then the row says what the file holds.
  const csvexport = await import('../src/lib/csvexport.ts')
  check('F8b ...and with nothing to export it names the networks the file holds history from, never "No history yet", and the line under the row says the other networks\' activity isn\'t in it (r2journeys-3)',
    csvExportHint([], real) === 'No Bitcoin, Dogecoin or Litecoin history yet' && csvExportHint([], ['Bitcoin testnet']) === 'No Bitcoin testnet history yet' &&
      typeof csvexport.csvExportScope === 'function' &&
      csvexport.csvExportScope(real) === 'Only Bitcoin, Dogecoin and Litecoin history goes in the file; activity on the other networks doesn’t.' &&
      csvexport.csvExportScope(['Bitcoin testnet']) === 'Only Bitcoin testnet history goes in the file; activity on the other networks doesn’t.',
    csvExportHint([], real))
  check('F8c ...and a network hidden is named as hidden, never as history the file holds: the export reads only the shown ones and the Ledger accounts (review of round 2, 2026-12-16)',
    csvexport.csvExportScope(['Bitcoin'], real) === 'Only Bitcoin history goes in the file (Dogecoin and Litecoin are hidden); activity on the other networks doesn’t.' &&
      csvexport.csvExportScope(['Bitcoin', 'Litecoin'], real) === 'Only Bitcoin and Litecoin history goes in the file (Dogecoin is hidden); activity on the other networks doesn’t.' &&
      csvexport.csvExportScope([], real) === 'Only Bitcoin, Dogecoin and Litecoin history goes in the file, and none of them is shown; activity on the other networks doesn’t.' &&
      csvexport.csvExportScope([], ['Bitcoin testnet']) === 'Only Bitcoin testnet history goes in the file, and it isn’t shown; activity on the other networks doesn’t.' &&
      csvExportHint([], ['Bitcoin'], real) === 'No Bitcoin history yet' && csvExportHint([], [], real) === 'No Bitcoin, Dogecoin or Litecoin network shown' &&
      csvexport.csvExportScope(real, real) === csvexport.csvExportScope(real),
    csvexport.csvExportScope(['Bitcoin'], real))
  check('F9 ...the row shows that hint, from the shown networks with history (not a fixed list), and what it can hold is what the export reads (App\'s csvCovers: the shown networks and this mode\'s Ledger accounts), against this mode\'s whole list',
    /\{csvExportHint\(csvNetworks, csvCovers, csvAll\)\}/.test(settings) && !/One file/.test(settings) &&
    /const csvAll = chainsForMode\(mode\)\.map\(\(c\) => c\.name\)/.test(settings) && /<p className="text-tertiary">\{csvExportScope\(csvCovers, csvAll\)\}<\/p>/.test(settings) &&
    /const csvCovers = \[\.\.\.shownIn\(chainsForMode\(mode\), netPrefs\), \.\.\.modeHwAccounts\.map\(\(a\) => CHAINS\[a\.chain\]\)\]\.map\(\(c\) => c\.name\)/.test(app) && /csvCovers=\{csvCovers\}/.test(app) &&
    /const csvNetworks = \[\s*\.\.\.shownIn\(chainsForMode\(mode\), netPrefs\)\.filter\(/.test(app) &&
    /const handleExportCsv = useCallback\(\(\) => \{[\s\S]{0,120}for \(const chain of shownIn\(chainsForMode\(modeRef\.current\), netPrefsRef\.current\)\)/.test(app))
  {
    // Settings as shown, a wallet with no Bitcoin, Dogecoin or Litecoin history, in each mode
    const hadStorage = 'localStorage' in globalThis
    if (!hadStorage) {
      const mem = new Map()
      globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => void mem.set(k, String(v)), removeItem: (k) => void mem.delete(k) }
    }
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { default: SettingsModal } = await import('../src/components/SettingsModal.tsx')
    const noop = () => {}
    const { chainsForMode } = await import('../src/lib/networks.ts')
    const data = (mode, csvCovers = chainsForMode(mode).map((c) => c.name)) => {
      const html = renderToStaticMarkup(createElement(SettingsModal, {
        mode, onRequestModeChange: noop, onLock: noop, onErase: noop, onClose: noop,
        bioAvailable: false, bioEnrolled: false, onEnableBiometric: async () => {}, onDisableBiometric: noop,
        notifyEnabled: false, notifyPermission: 'default', onToggleNotify: async () => {},
        onExportCsv: noop, csvNetworks: [], csvCovers, hwRecords: [], onAddHardware: noop, onRemoveHardware: noop,
        initialSection: null, shownNetworks: ['btc', 'sol', 'tron'], networksDecided: true, fundedNetworks: [], onSetNetworkShown: noop,
        contactKnown: () => ({ own: [], counterparties: [] }),
      }))
      const at = html.indexOf('>Data</h3>')
      return at < 0 ? 'no Data section' : html.slice(at + 1, html.indexOf('</section>', at)).replace(/<[^>]*disabled[^>]*>/, ' [disabled] ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    }
    const seen = { real: data('real'), practice: data('practice'), dogeHidden: data('real', ['Bitcoin', 'Litecoin']), noneShown: data('real', []) }
    if (!hadStorage) delete globalThis.localStorage
    check('F9b ...as shown: with no history in the file, the row is greyed out and names what it holds, in each mode, and says the other networks\' activity isn\'t exported (r2journeys-3)',
      seen.real === 'Data [disabled] Export transactions (CSV) No Bitcoin, Dogecoin or Litecoin history yet Only Bitcoin, Dogecoin and Litecoin history goes in the file; activity on the other networks doesn’t.' &&
        seen.practice === 'Data [disabled] Export transactions (CSV) No Bitcoin testnet history yet Only Bitcoin testnet history goes in the file; activity on the other networks doesn’t.',
      JSON.stringify(seen))
    check('F9c ...and with Dogecoin hidden it names only what the export reads, and says Dogecoin is hidden; with none shown, says so (review of round 2, 2026-12-16)',
      seen.dogeHidden === 'Data [disabled] Export transactions (CSV) No Bitcoin or Litecoin history yet Only Bitcoin and Litecoin history goes in the file (Dogecoin is hidden); activity on the other networks doesn’t.' &&
        seen.noneShown === 'Data [disabled] Export transactions (CSV) No Bitcoin, Dogecoin or Litecoin network shown Only Bitcoin, Dogecoin and Litecoin history goes in the file, and none of them is shown; activity on the other networks doesn’t.',
      JSON.stringify([seen.dogeHidden, seen.noneShown]))
  }
}

// ===========================================================================
// Case G: raw-byte verification for RBF bumps (decodeVerifiedTx & friends) —
// a bump must rebuild recipients from bytes bound to the txid, never from
// provider JSON.
// ===========================================================================
console.log('--- Case G: bump raw-byte verification ---')
const decG = decodeVerifiedTx(btc, origD.txid, origD.hex)
check(
  'G1 outputs decoded from bytes match the built tx',
  decG.outputs.length === 2 &&
    decG.outputs[0].address === recipD.address &&
    decG.outputs[0].value === origD.amount &&
    decG.outputs[1].address === changeD.address &&
    decG.outputs[1].value === origD.change,
)
check('G2 rbf signaling read from bytes', decG.rbfSignaled === true)
check(
  'G3 outpoints read from bytes',
  decG.inputs.length === 1 && decG.inputs[0].prevTxid === uD.txid && decG.inputs[0].prevVout === 0,
)
checkThrows('G4 txid mismatch refused', () => decodeVerifiedTx(btc, 'ff'.repeat(32), origD.hex), /does not match/)
const fundG = fund(btc, kD, 45000n, 9)
const prevG = verifiedPrevout(btc, fundG.txid, fundG.hex, 0)
check('G5 funding output verified (addr+value)', prevG.address === kD.address && prevG.value === 45000n)
checkThrows('G6 funding txid mismatch refused', () => verifiedPrevout(btc, 'aa'.repeat(32), fundG.hex, 0), /does not match/)
checkThrows('G7 out-of-range vout refused', () => verifiedPrevout(btc, fundG.txid, fundG.hex, 5), /does not match/)
const infoG = verifiedRawTxInfo({ txid: origD.txid, height: null, time: null }, decG, () => ({
  address: kD.address,
  value: uD.value,
}))
check('G8 fee recomputed from verified in/out', infoG.fee === origD.fee, `fee=${infoG.fee} want=${origD.fee}`)

// G9: the bump fee ceiling — a provider/node-fed absolute floor cannot push
// the replacement past MAX_BUMP_FEE_RATE.
const kH = deriveAt(btc, 0, 3)
const changeH = deriveAt(btc, 1, 5)
const recipH = deriveAt(btc, 0, 9)
const uH = { txid: 'f3'.repeat(32), vout: 0, value: 10_000_000n, address: kH.address, branch: 0, index: 3 }
const origH = buildTxV2({
  chain: btc,
  utxos: [uH],
  keyFor: () => kH,
  toAddress: recipH.address,
  amount: 100_000n,
  feeRate: 2n,
  changeAddress: changeH.address,
})
const originalH = {
  txid: origH.txid,
  height: null,
  time: null,
  fee: origH.fee,
  inputs: [{ address: kH.address, value: uH.value, prevTxid: uH.txid, prevVout: 0 }],
  outputs: [
    { address: recipH.address, value: origH.amount },
    { address: changeH.address, value: origH.change },
  ],
  rbfSignaled: true,
}
checkThrows(
  'G9 absurd node-fed fee floor refused by the rate ceiling',
  () =>
    buildBump({
      chain: btc,
      original: originalH,
      ourAddresses: new Set([kH.address, changeH.address]),
      keyFor: (a) => (a === kH.address ? kH : null),
      originalUtxos: [uH],
      extraUtxos: [],
      extraKeyFor: () => kH,
      newFeeRate: 3n,
      changeAddress: changeH.address,
      absoluteFeeFloor: 9_000_000n,
    }),
  /unreasonably high/,
)

// ===========================================================================
// Case H: dust is a property of the destination SCRIPT, not the chain.
// ===========================================================================
console.log('--- Case H: per-script dust limits ---')
{
  const kH2 = deriveAt(btc, 0, 4)
  const uH2 = { txid: 'c4'.repeat(32), vout: 0, value: 100_000n, address: kH2.address, branch: 0, index: 4 }
  const argsH = (toAddress, amount) => ({
    chain: btc, utxos: [uH2], keyFor: () => kH2, toAddress, amount, feeRate: 2n, changeAddress: deriveAt(btc, 1, 0).address,
  })
  checkThrows('H1 300 sat to a legacy p2pkh address refused (546 floor)', () => buildTxV2(argsH('1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2', 300n)), /546/)
  checkThrows('H2 300 sat to a p2sh address refused (540 floor)', () => buildTxV2(argsH('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', 300n)), /540/)
  check('H3 300 sat to p2wpkh still builds (294 floor)', buildTxV2(argsH(deriveAt(btc, 0, 5).address, 300n)).amount === 300n)
  check('H4 600 sat to legacy builds', buildTxV2(argsH('1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2', 600n)).amount === 600n)
}

// ===========================================================================
// Case I: the bump verification path with REAL transaction ids. Case G's
// synthetic txids ('d1'.repeat(32)) read the same in both byte orders, which
// hid a reversal bug that broke every Speed up in production: decoded
// outpoints must be the display-order ids that providers serve.
// ===========================================================================
// Case J: a pending transaction must carry OUR signatures before Speed up
// rebuilds it (audit 2026-10-26, C1): the provider chooses which tx it shows
// as pending and serves its bytes, so decodeVerifiedTx alone proves nothing
// about who made it. hwsign.assertSignedByUs verifies every input's witness
// signature against the wallet's own BIP143 digest under our public key.
console.log('--- Case J: a pending tx must be signed by us ---')
{
  const { assertSignedByUs, NOT_OURS } = await import('../src/lib/hwsign.ts')
  const ours = [{ publicKey: kA0.publicKey, value: uA0.value }, { publicKey: kA1.publicKey, value: uA1.value }]
  const refuses = (label, hexStr, inputs) => {
    let msg = ''
    try { assertSignedByUs(btc, hexStr, inputs) } catch (e) { msg = e.message }
    check(label, msg === NOT_OURS, msg || 'accepted!')
  }
  let ok = true
  try { assertSignedByUs(btc, a.hex, ours) } catch { ok = false }
  check('J1 the transaction buildTxV2 signed passes', ok)
  refuses('J2 inputs in the wrong order (keys swapped) → refused', a.hex, [ours[1], ours[0]])
  refuses('J3 a lied-about input value → refused (the digest commits to it)', a.hex, [{ ...ours[0], value: uA0.value + 1n }, ours[1]])
  refuses('J4 one input too few → refused', a.hex, [ours[0]])
  const forged = RawTx.decode(hex.decode(a.hex))
  forged.witnesses = forged.witnesses.map((w, i) => (i === 0 ? [new Uint8Array(72).fill(0x42), kA0.publicKey] : w))
  refuses('J5 a garbage signature with our public key → refused', hex.encode(RawTx.encode(forged)), ours)
  const swapped = RawTx.decode(hex.decode(a.hex))
  swapped.witnesses = [[swapped.witnesses[0][0], kA1.publicKey], swapped.witnesses[1]]
  refuses('J6 a real signature under a different key → refused', hex.encode(RawTx.encode(swapped)), ours)
  const extra = RawTx.decode(hex.decode(a.hex))
  extra.witnesses = [[...extra.witnesses[0], new Uint8Array(1)], extra.witnesses[1]]
  refuses('J7 a witness that is not exactly [signature, key] → refused', hex.encode(RawTx.encode(extra)), ours)
  const stripped = RawTx.decode(hex.decode(a.hex))
  stripped.segwitFlag = false
  stripped.witnesses = undefined
  refuses('J8 witness-stripped bytes → refused', hex.encode(RawTx.encode(stripped)), ours)
  let dogeMsg = ''
  try { assertSignedByUs(CHAINS.doge, a.hex, ours) } catch (e) { dogeMsg = e.message }
  check('J9 a legacy (p2pkh) chain is never sped up from here', dogeMsg === NOT_OURS)
}

console.log('--- Case I: bump verification with non-palindromic txids ---')
{
  const kI = deriveAt(btc, 0, 6)
  const fI = fund(btc, kI, 80_000n, 7) // txid = sha256d(bytes): a real hash
  const reversed = fI.txid.match(/../g).reverse().join('')
  check('I0 funding txid is not a byte palindrome (the test can see order bugs)', reversed !== fI.txid)
  const uI = { txid: fI.txid, vout: 0, value: 80_000n, address: kI.address, branch: 0, index: 6 }
  const origI = buildTxV2({
    chain: btc,
    utxos: [uI],
    keyFor: () => kI,
    toAddress: deriveAt(btc, 0, 9).address,
    amount: 30_000n,
    feeRate: 2n,
    changeAddress: deriveAt(btc, 1, 6).address,
  })
  const decI = decodeVerifiedTx(btc, origI.txid, origI.hex)
  check(
    'I1 decoded outpoint is the funding txid providers know (display order)',
    decI.inputs[0].prevTxid === fI.txid,
    `decoded ${decI.inputs[0].prevTxid.slice(0, 16)}… want ${fI.txid.slice(0, 16)}…`,
  )
  try {
    const prevI = verifiedPrevout(btc, decI.inputs[0].prevTxid, fI.hex, decI.inputs[0].prevVout)
    check('I2 funding tx verifies against the decoded outpoint', prevI.address === kI.address && prevI.value === 80_000n)
    const infoI = verifiedRawTxInfo({ txid: origI.txid, height: null, time: null }, decI, (t, v) =>
      verifiedPrevout(btc, t, fI.hex, v),
    )
    check('I3 fee recomputed end to end from verified bytes', infoI.fee === origI.fee, `fee=${infoI.fee} want=${origI.fee}`)
  } catch (e) {
    check('I2/I3 verified bump chain', false, e.message)
  }
}

// ===========================================================================
// Case D7: Speed up after the 2026-10-27 bug audit (BH5, BM25, BM26, BL1)
// ===========================================================================
console.log('--- Case D7: Speed up — fresh coins, the floor, the rate rule, the node floor ---')
{
  const { assertBumpRules, bumpExtraUtxos } = await import('../src/lib/txbuild.ts')
  const dArgs = {
    chain: btc,
    original: originalD,
    ourAddresses: new Set([kD.address, changeD.address, kExtra.address, bumpChangeD.address]),
    keyFor: (addr) => (addr === kD.address ? kD : null),
    originalUtxos: [uD],
    extraUtxos: [uExtra],
    extraKeyFor: () => kExtra,
    changeAddress: bumpChangeD.address,
  }
  // BM25: an outside spender paid 10 000 sats, so the floor (~10 491) is far
  // above the rate's fee (~1 254) and above the 5 000 recovered from the
  // original. Covering the rate alone stopped before the spare coin and
  // reported "not enough funds"; BM26 then refused the rate anyway.
  let d7a = null
  try {
    d7a = buildBump({ ...dArgs, newFeeRate: 6n, conflictExtraFees: 10_000n })
  } catch (e) {
    d7a = e
  }
  check('D7a a floor above the rate pulls in the spare coin (BM25) and passes the rate rule (BM26)',
    d7a?.hex !== undefined && RawTx.decode(hex.decode(d7a.hex)).inputs.length === 2 && d7a.fee >= origD.fee + 10_000n + BigInt(d7a.vbytes),
    d7a?.message ?? `fee=${d7a?.fee} vbytes=${d7a?.vbytes}`)
  check('D7a ...and balances to the sat', d7a?.hex === undefined || d7a.fee + d7a.amount + d7a.change === uD.value + uExtra.value)
  let d7b = null
  try {
    d7b = buildBump({ ...dArgs, newFeeRate: 3n, absoluteFeeFloor: 12_000n })
  } catch (e) {
    d7b = e
  }
  check('D7b a node-reported floor above the recovered value pulls in the spare coin too', d7b?.hex !== undefined && d7b.fee >= 12_000n, d7b?.message ?? `fee=${d7b?.fee}`)
  checkThrows('D7b ...and with no spare coin it is still "not enough funds", not a bad transaction',
    () => buildBump({ ...dArgs, extraUtxos: [], newFeeRate: 3n, absoluteFeeFloor: 12_000n }), /aren't enough funds/)

  // BM26: the rate rule compares with the original's OWN rate
  const newVsize = 209 // one input more than the original's 141 vB
  let passed = true
  try {
    assertBumpRules(btc, originalD, 10_000n, origD.fee + 10_000n + BigInt(newVsize), newVsize)
  } catch {
    passed = false
  }
  check('D7c a replacement paying the whole floor at a larger size passes (outside spenders count toward the fee, not the rate)', passed)
  checkThrows('D7d a rate at or below the original\'s own is still refused',
    () => assertBumpRules(btc, { ...originalD, fee: 14_100n }, 0n, 14_100n + BigInt(newVsize), newVsize), /isn't higher/)

  // BH5: coins a Speed up may add, from the fresh scan
  const T = (c) => c.repeat(64)
  const state = {
    utxos: [
      { txid: T('1'), vout: 0, value: 1n, confirmed: true },   // spare: kept
      { txid: T('2'), vout: 1, value: 1n, confirmed: false },  // unconfirmed: BIP125 rule 2
      { txid: T('3'), vout: 0, value: 1n, confirmed: true },   // spent by a pending payment C
      { txid: T('a'), vout: 1, value: 1n, confirmed: true },   // an output of the tx being replaced
      { txid: T('4'), vout: 2, value: 1n },                    // confirmation unknown: kept as before
    ],
    rawTxs: [
      { txid: T('c'), height: null, inputs: [{ prevTxid: T('3'), prevVout: 0 }] },
      { txid: T('d'), height: 800_000, inputs: [{ prevTxid: T('4'), prevVout: 2 }] }, // confirmed long ago, so its coin isn't listed anyway
    ],
  }
  const extras = bumpExtraUtxos(state, T('a')).map((u) => u.txid[0])
  check('D7e Speed up adds only confirmed coins no pending payment spends (BH5)', extras.join() === '1,4', extras.join())

  // BL1: the node's floor sits past 200 characters; the provider keeps it
  const { EsploraProvider } = await import('../src/lib/esplora.ts')
  const { replacementFloorFrom } = await import('../src/lib/utxosend.ts')
  const ep = new EsploraProvider({ name: 'mock', kind: 'esplora', base: 'https://esplora.invalid/api', pageSize: 50 }, btc)
  const realFetch = globalThis.fetch
  const answer = (body) => (globalThis.fetch = async () => new Response(body, { status: 400 }))
  const refusal = async () => { try { await ep.broadcast('00'); return '' } catch (e) { return e.message } }
  answer(`sendrawtransaction RPC error: {"code":-26,"message":"insufficient fee, rejecting replacement ${T('b')}; less fees than conflicting txs; 0.00000564 < 0.00001046"}`)
  const m1 = await refusal()
  check('D7f the node\'s floor survives the provider\'s bound (the full body is 216 characters)', replacementFloorFrom(m1, 8) === 1046n, m1)
  // what Speed up's failed step actually reads: broadcastUtxo's sentence
  // around it (check-pending K carries it end to end). Testing the bare
  // provider message alone hid that a closing period defeated the parser
  check('D7f ...and inside the sentence the broadcast wraps it in, ending with a period (review 2026-10-28)',
    replacementFloorFrom(`The network refused this transaction: ${m1}. Nothing was sent.`, 8) === 1046n &&
    replacementFloorFrom('less fees than conflicting txs; 0.1 < 0.00001046.5', 8) === null)
  check('D7f ...in a short, attributed message', m1.length < 140 && m1.startsWith('mock: '), `${m1.length} chars`)
  answer('x'.repeat(5000))
  const m2 = await refusal()
  check('D7g any other refusal is still cut at 200 characters', m2.length === 'mock: '.length + 200)
  answer(`less fees than conflicting txs; 1 < ${'9'.repeat(400)}`)
  const m3 = await refusal()
  check('D7h a hostile "floor" with hundreds of digits is not taken as one', replacementFloorFrom(m3, 8) === null && m3.length === 'mock: '.length + 200, m3.slice(0, 80))
  globalThis.fetch = realFetch
  check('D7i the floor parser reads exact decimals (no floats)', replacementFloorFrom('…less fees than conflicting txs; 0.1 < 1.23456789', 8) === 123_456_789n && replacementFloorFrom('insufficient fee', 8) === null)

  // BH5 wiring: the modal scans fresh and checks unseen attempts first
  const { readFileSync } = await import('node:fs')
  const bm = readFileSync(new URL('../src/components/BumpModal.tsx', import.meta.url), 'utf8')
  check('D7j Speed up builds from a fresh scan, after the unseen-attempt check, with the fresh coins (no mount-time snapshot)',
    /utxoUnseenBlock\(chain\.id/.test(bm) && /snap = await scanAccount\(account, client\)/.test(bm) && /bumpExtraUtxos\(snap, original\.txid\)/.test(bm) && !/snapRef|accountState/.test(bm))
  check('D7k a transaction missing from one history read is called replaced only when the network says it doesn\'t know it (review 2026-10-28)',
    /const seen = await client\.txSeen\(tx\.txid\)\.catch\(\(\) => null\)/.test(bm) && /seen === false\s*\?\s*"This transaction isn't on the network any more/.test(bm))
}

// ===========================================================================
// Case D8: a transaction the data service served in part (bug audit 2026-10-27, BM7)
// ===========================================================================
console.log('--- Case D8: partly served transactions ---')
{
  const me = deriveAt(btc, 0, 0).address
  const big = {
    txid: 'f8'.repeat(32), height: null, time: 1, fee: 500n, rbfSignaled: true, partial: true,
    inputs: [{ address: me, value: 50_000n, prevTxid: 'f9'.repeat(32), prevVout: 0 }],
    outputs: [{ address: 'bc1qsomeoneelse0000000000000000000000000', value: 1_000n }],
  }
  const [row] = classifyTxs([big], new Set([me]), 100)
  check('D8a a partly served transaction is marked partial, so its amount shows as unknown, not a wrong number', row?.partial === true)
  check('D8b ...and is never offered for Speed up (it can\'t be rebuilt)', row?.bumpable === false)
  const [whole] = classifyTxs([{ ...big, partial: undefined }], new Set([me]), 100)
  check('D8c the same transaction served whole is an ordinary row', whole?.partial === undefined && whole?.bumpable === true)
  const csv = txsToCsv(btc, [row]).split('\n')[1]?.split(',') ?? []
  check('D8d the CSV says "unknown", with no amount or counterparty to mislead', csv[1] === 'unknown' && csv[2] === '' && csv[4] === '', csv.join(','))
}

// ===========================================================================
// Case S: buildSwapTx — the deposit that starts a swap to another chain
// (2026-12-08). One transaction in the swap network's shape: its address
// (the vault) at output 0 with the exact amount; change back to INPUT 0's
// address, where the network would send a refund (the one builder whose
// change is not a fresh address); the instruction last, in a zero-value
// OP_RETURN. Confirmed coins only, no replace-by-fee signal, a ceiling on
// the fee, and the builder's own bytes held to its plan before it returns.
// From the review of 2026-12-08: a coin the list names twice is one coin
// (swapCoins); the fee refusal says which of its two causes it is; an
// output's address is read only from the exact script the wallet writes for
// it (a hash pushed the long way is not that payment), in the decoder and
// for a Dogecoin coin's funding output.
// ===========================================================================
console.log('--- Case S: buildSwapTx ---')
{
  const { buildSwapTx, decodeSwapTx, assertSwapTx, bumpExtraUtxos, swapCoins } = await import('../src/lib/txbuild.ts')
  const { assertSignedByUs, canonicalVerifiedSignature } = await import('../src/lib/hwsign.ts')
  const { formatCoin } = await import('../src/lib/format.ts')
  const { Address, OutScript, Transaction, p2sh } = await import('@scure/btc-signer')
  const ltc = CHAINS.ltc
  const same = (x, y) => hex.encode(x) === hex.encode(y)
  const messageOf = (fn) => {
    try {
      fn()
      return ''
    } catch (e) {
      return e instanceof Error ? e.message : String(e)
    }
  }

  // A stand-in vault that is nobody's wallet: the address of private key 1,
  // the example BIP173 uses. The network's vaults are P2WPKH on Bitcoin and
  // Litecoin and P2PKH on Dogecoin, so the stand-in is too.
  const KEY1 = hex.decode('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798')
  const vaultOf = (chain) => (chain.addressType === 'p2wpkh' ? p2wpkh(KEY1, chain.network) : p2pkh(KEY1, chain.network))
  check('S0 the stand-in vault is the published example address', vaultOf(btc).address === 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', vaultOf(btc).address)

  // The wallet's own size estimate, restated: half-vbytes so 10.5 stays exact.
  const memoOutSize = (len) => 8 + 1 + 1 + (len > 75 ? 2 : 1) + len // amount, script length, OP_RETURN, push, data
  const estimate = (chain, nInputs, memoLen, withChange) => {
    const segwit = chain.addressType === 'p2wpkh'
    const out = segwit ? 31 : 34 // the vault and the change are the chain's own kind of address
    const half = (segwit ? 21 : 20) + nInputs * (segwit ? 136 : 296) + 2 * (out + (withChange ? out : 0) + memoOutSize(memoLen))
    return Math.ceil(half / 2)
  }
  const memoScriptOf = (text) => {
    const data = new TextEncoder().encode(text)
    return Uint8Array.from([0x6a, ...(data.length > 75 ? [0x4c, data.length] : [data.length]), ...data])
  }
  // An address's own script with its 20-byte hash pushed the long way. The
  // library's decoder reads each of these as that same address, and none is
  // that payment: on Bitcoin and Litecoin it isn't a witness program at all.
  const LONG_PUSHES = [['OP_PUSHDATA1', [0x4c, 20]], ['OP_PUSHDATA2', [0x4d, 20, 0]], ['OP_PUSHDATA4', [0x4e, 20, 0, 0, 0]]]
  const longWay = (chain, script, push) => {
    const at = chain.addressType === 'p2wpkh' ? 1 : 2 // the hash's push follows OP_0, or OP_DUP OP_HASH160
    return Uint8Array.from([...script.subarray(0, at), ...push, ...script.subarray(at + 1)])
  }
  const viaLibrary = (chain, script) => {
    try {
      return Address(chain.network).encode(OutScript.decode(script))
    } catch {
      return null
    }
  }

  // Instructions in the real form, to the public test wallet's own addresses.
  const SETUPS = [
    { chain: btc, rate: 3n, bigAt: [0, 0], big: 90_000n, mid: 60_000n, small: 5_000n, unconf: 500_000n, amount: 100_000n,
      memo: '=:l:ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh:123456789/1/1:t:50' },
    // input 0 on the CHANGE branch: the refund address is input 0's wherever it sits
    { chain: ltc, rate: 25n, bigAt: [1, 3], big: 9_000_000n, mid: 6_000_000n, small: 500_000n, unconf: 50_000_000n, amount: 10_000_000n,
      memo: '=:b:bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu:43210/1/1:t:50' },
    { chain: doge, rate: doge.fixedFeeRate, bigAt: [0, 0], big: 800_000_000n, mid: 600_000_000n, small: 50_000_000n, unconf: 5_000_000_000n, amount: 1_000_000_000n,
      memo: '=:tr:TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH:98765432/1/1:t:50' },
  ]

  for (const { chain, rate, bigAt, big, mid, small, unconf, amount, memo } of SETUPS) {
    const id = chain.id
    const segwit = chain.addressType === 'p2wpkh'
    const vault = vaultOf(chain)
    // every coin's id is a real hash (not a byte palindrome), so an id read
    // back in the wrong byte order would show
    const coin = (branch, index, value, seed, extra = {}) => {
      const key = deriveAt(chain, branch, index)
      const f = fund(chain, key, value, seed)
      return { key, funding: f, u: { txid: f.txid, vout: 0, value, address: key.address, branch, index, ...(segwit ? {} : { rawTxHex: f.hex }), ...extra } }
    }
    const cBig = coin(bigAt[0], bigAt[1], big, 0xa0, { confirmed: true })
    const cMid = coin(0, 1, mid, 0xa1) // the provider didn't say: counts as confirmed, as for Speed up
    const cSmall = coin(0, 4, small, 0xa2, { confirmed: true })
    const cUnconf = coin(0, 2, unconf, 0xa3, { confirmed: false }) // the largest of all, still in the mempool
    const all = [cSmall, cUnconf, cMid, cBig]
    const byAddr = Object.fromEntries(all.map((c) => [c.u.address, c.key]))
    const keyFor = (u) => byAddr[u.address]
    const args = (over = {}) => ({
      chain, utxos: all.map((c) => c.u), keyFor, vaultAddress: vault.address, amount, memo, feeRate: rate, maxFee: amount / 20n, ...over,
    })

    // ---- shape ----
    const s = buildSwapTx(args())
    const raw = RawTx.decode(hex.decode(s.hex))
    const bigScript = scriptOf(chain, cBig.key)
    check(`S1 ${id}: three outputs, in the network's order`, raw.outputs.length === 3, `n=${raw.outputs.length}`)
    check(`S2 ${id}: output 0 pays the vault the exact amount`, same(raw.outputs[0].script, vault.script) && raw.outputs[0].amount === amount)
    check(`S3 ${id}: output 1 is the change, to INPUT 0's own script (not a fresh change address)`,
      same(raw.outputs[1].script, bigScript) && raw.outputs[1].amount === s.change && s.change > 0n, `change=${s.change}`)
    check(`S4 ${id}: the last output is OP_RETURN + one push of the instruction's bytes, value 0`,
      same(raw.outputs[2].script, memoScriptOf(memo)) && raw.outputs[2].amount === 0n, hex.encode(raw.outputs[2].script).slice(0, 12))
    check(`S5 ${id}: two inputs, largest confirmed coin first; the larger unconfirmed coin is left out`,
      raw.inputs.length === 2 && hex.encode(raw.inputs[0].txid) === cBig.u.txid && raw.inputs[0].index === 0 &&
        hex.encode(raw.inputs[1].txid) === cMid.u.txid && !raw.inputs.some((i) => hex.encode(i.txid) === cUnconf.u.txid))
    check(`S6 ${id}: every sequence is final (no replace-by-fee signal, so no Speed up), locktime 0, version ${chain.txVersion}`,
      raw.inputs.every((i) => i.sequence === 0xffffffff) && raw.lockTime === 0 && raw.version === chain.txVersion)
    if (segwit) {
      check(`S7 ${id}: each input carries its own key`, same(raw.witnesses[0][1], cBig.key.publicKey) && same(raw.witnesses[1][1], cMid.key.publicKey))
      let verified = true
      try {
        assertSignedByUs(chain, s.hex, [{ publicKey: cBig.key.publicKey, value: big }, { publicKey: cMid.key.publicKey, value: mid }])
      } catch {
        verified = false
      }
      check(`S8 ${id}: both signatures verify against the digest of THESE bytes (it commits to every output, the instruction included)`, verified)
    } else {
      check(`S7 ${id}: version 1 bytes with no segwit flag, each input carrying its own key`,
        !raw.segwitFlag && hex.encode(raw.inputs[0].finalScriptSig).endsWith(hex.encode(cBig.key.publicKey)) &&
          hex.encode(raw.inputs[1].finalScriptSig).endsWith(hex.encode(cMid.key.publicKey)))
      const parsed = Transaction.fromRaw(hex.decode(s.hex), { allowUnknownOutputs: true, allowUnknownInputs: true, disableScriptCheck: true })
      let verified = true
      try {
        ;[cBig, cMid].forEach((c, i) => {
          const sig = raw.inputs[i].finalScriptSig
          canonicalVerifiedSignature(sig.subarray(1, 1 + sig[0]), parsed.preimageLegacy(i, scriptOf(chain, c.key), 1), c.key.publicKey)
        })
      } catch {
        verified = false
      }
      check(`S8 ${id}: both signatures verify against the legacy digest of THESE bytes (it commits to every output, the instruction included)`, verified)
    }
    const outSum = raw.outputs.reduce((acc, o) => acc + o.amount, 0n)
    check(`S9 ${id}: inputs = outputs + fee`, outSum + s.fee === big + mid, `sum=${outSum} fee=${s.fee}`)
    check(`S10 ${id}: fee >= vbytes * rate and within 2 vB of it`,
      s.fee >= BigInt(s.vbytes) * rate && s.fee - BigInt(s.vbytes) * rate <= 2n * rate, `fee=${s.fee} vbytes=${s.vbytes} rate=${rate}`)
    check(`S11 ${id}: the fee is the wallet's estimate for 2 inputs, vault, change and the instruction's output`,
      s.fee === BigInt(estimate(chain, 2, memo.length, true)) * rate, `fee=${s.fee} est=${estimate(chain, 2, memo.length, true)}`)
    check(`S12 ${id}: the result names the vault, the amount, the refund address (input 0's) and the instruction`,
      s.toAddress === vault.address && s.amount === amount && s.refundAddress === cBig.u.address && s.memo === memo)
    const d = decodeSwapTx(chain, s.hex)
    check(`S13 ${id}: decodeSwapTx reads the same from the bytes alone (id, version, locktime, coins in display order, sequences)`,
      d.txid === s.txid && d.version === chain.txVersion && d.locktime === 0 && d.inputs.length === 2 &&
        d.inputs[0].prevTxid === cBig.u.txid && d.inputs[0].prevVout === 0 && d.inputs[1].prevTxid === cMid.u.txid &&
        d.inputs.every((i) => i.sequence === 0xffffffff), JSON.stringify(d.inputs))
    check(`S14 ${id}: ...vault and amount, change at input 0's address, the instruction, three outputs`,
      d.vault.address === vault.address && d.vault.value === amount && d.change?.address === cBig.u.address && d.change?.value === s.change &&
        d.memo === memo && d.outputCount === 3)
    let bound = true
    try {
      decodeVerifiedTx(chain, s.txid, s.hex)
    } catch {
      bound = false
    }
    check(`S15 ${id}: the id returned is the id of the bytes returned`, bound && (segwit || hex.encode(sha256(sha256(hex.decode(s.hex))).reverse()) === s.txid))

    // ---- no Speed up: the bytes carry no replace-by-fee signal ----
    {
      const dv = decodeVerifiedTx(chain, s.txid, s.hex)
      const info = verifiedRawTxInfo({ txid: s.txid, height: null, time: null }, dv, (prevTxid) => {
        const c = [cBig, cMid].find((x) => x.u.txid === prevTxid)
        return { address: c.u.address, value: c.u.value }
      })
      const ours = new Set(all.map((x) => x.u.address))
      const [row] = classifyTxs([info], ours, 100)
      // history's amount is the wallet's net change: the change that came back
      // to input 0's address is ours, so the wallet is down the amount and the fee
      check(`S15b ${id}: in history the unconfirmed deposit is a payment out (the amount and its fee, the change counted as ours) and is NOT offered Speed up`,
        info.rbfSignaled === false && row.direction === 'out' && row.amount === -(amount + s.fee) && row.fee === s.fee && row.bumpable === false,
        `direction=${row.direction} amount=${row.amount} fee=${row.fee} bumpable=${row.bumpable}`)
      checkThrows(`S15c ${id}: ...and a Speed up asked for anyway is refused from the verified bytes`,
        () => buildBump({
          chain, original: info, ourAddresses: ours, keyFor: (addr) => byAddr[addr] ?? null, originalUtxos: [cBig.u, cMid.u], extraUtxos: [],
          extraKeyFor: () => { throw new Error('no extra expected') }, newFeeRate: rate * 3n, changeAddress: deriveAt(chain, 1, 9).address,
        }),
        /can't be sped up/)
    }

    // ---- the instruction's bytes ----
    for (const n of [1, 75, 76, 80]) {
      const text = ('=:' + 'x'.repeat(80)).slice(0, n)
      const m = buildSwapTx(args({ memo: text }))
      const script = RawTx.decode(hex.decode(m.hex)).outputs.at(-1).script
      const head = n > 75 ? [0x6a, 0x4c, n] : [0x6a, n]
      check(`S16 ${id}: a ${n}-byte instruction is one push (${n > 75 ? 'OP_PUSHDATA1' : 'direct'}), its bytes exact`,
        script.length === head.length + n && same(script.subarray(0, head.length), Uint8Array.from(head)) && same(script, memoScriptOf(text)) &&
          decodeSwapTx(chain, m.hex).memo === text && m.memo === text, hex.encode(script.subarray(0, 4)))
      check(`S17 ${id}: ...and its ${memoOutSize(n)}-byte output is paid for`, m.fee === BigInt(estimate(chain, 2, n, true)) * rate, `fee=${m.fee}`)
    }
    checkThrows(`S18 ${id}: 81 bytes refused`, () => buildSwapTx(args({ memo: '=:' + 'x'.repeat(79) })), /1 to 80 plain characters/)
    checkThrows(`S18 ${id}: an empty instruction refused`, () => buildSwapTx(args({ memo: '' })), /1 to 80 plain characters/)
    for (const [label, bad] of [
      ['an accented letter', '=:b:caf\u00e9'],
      ['a line break', '=:b:a\nb'],
      ['a tab', '=:b:a\tb'],
      ['DEL', '=:b:a\u007fb'],
      ['a NUL', '=:b:a\u0000b'],
      ['a direction override', '\u202e=:b:abc'],
      ['a zero-width space', '=:b:a\u200bb'],
      ['an emoji', '=:b:\ud83d\ude00'],
    ]) {
      checkThrows(`S19 ${id}: ${label} in the instruction refused (the network would read no instruction at all)`, () => buildSwapTx(args({ memo: bad })), /1 to 80 plain characters/)
    }

    // ---- change at the edges: the instruction's output is counted in every fee ----
    const dust = chain.dustLimit
    const one = [cBig.u]
    const feeWith = BigInt(estimate(chain, 1, memo.length, true)) * rate
    const feeWithout = BigInt(estimate(chain, 1, memo.length, false)) * rate
    const atDust = buildSwapTx(args({ utxos: one, amount: big - feeWith - dust }))
    check(`S20 ${id}: change of exactly the dust limit is kept (three outputs)`,
      atDust.change === dust && atDust.fee === feeWith && RawTx.decode(hex.decode(atDust.hex)).outputs.length === 3, `change=${atDust.change} fee=${atDust.fee}`)
    const folded = buildSwapTx(args({ utxos: one, amount: big - feeWith - dust + 1n }))
    const rawF = RawTx.decode(hex.decode(folded.hex))
    check(`S21 ${id}: change one unit under dust is folded into the fee: two outputs, the vault then the instruction`,
      folded.change === 0n && folded.fee === feeWith + dust - 1n && rawF.outputs.length === 2 && same(rawF.outputs[0].script, vault.script) &&
        rawF.outputs[0].amount === big - feeWith - dust + 1n && same(rawF.outputs[1].script, memoScriptOf(memo)) && rawF.outputs[1].amount === 0n,
      `change=${folded.change} fee=${folded.fee}`)
    const dF = decodeSwapTx(chain, folded.hex)
    check(`S22 ${id}: ...decoded as no change, two outputs, the same instruction; the refund address is still input 0's`,
      dF.change === null && dF.outputCount === 2 && dF.memo === memo && dF.vault.address === vault.address && folded.refundAddress === cBig.u.address)
    const bare = buildSwapTx(args({ utxos: one, amount: big - feeWithout }))
    check(`S23 ${id}: a coin that covers the amount only without a change output still builds, at exactly the change-less fee`,
      bare.change === 0n && bare.fee === feeWithout && RawTx.decode(hex.decode(bare.hex)).outputs.length === 2, `fee=${bare.fee}`)
    checkThrows(`S24 ${id}: one unit more is short (the instruction's output is in the fee)`, () => buildSwapTx(args({ utxos: one, amount: big - feeWithout + 1n })), /Insufficient funds/)

    // ---- the fee ceiling ----
    check(`S25 ${id}: a fee equal to maxFee is allowed`, buildSwapTx(args({ maxFee: s.fee })).txid === s.txid)
    const over = messageOf(() => buildSwapTx(args({ maxFee: s.fee - 1n })))
    check(`S26 ${id}: a fee one unit above maxFee is refused, naming both figures in coins`,
      /network fee for this swap would be/.test(over) && over.includes(`${chain.ticker}, more than`) && over.includes(chain.ticker) && !/undefined|NaN/.test(over), over)
    checkThrows(`S27 ${id}: ...and so is a folded fee above it (the folded change counts)`,
      () => buildSwapTx(args({ utxos: one, amount: big - feeWith - dust + 1n, maxFee: feeWith + dust - 2n })), /network fee for this swap would be/)
    checkThrows(`S28 ${id}: a fee rate of 0 is refused (it would never confirm)`, () => buildSwapTx(args({ feeRate: 0n })), /needs a network fee rate/)

    // ---- the fee refusal says which of its two causes it is ----
    // One opening sentence (S26, S27 match it), then by cause. feeWith is this
    // swap's fee from ONE coin: when that fits under the ceiling and the
    // selection still doesn't, it is the number of coins that costs too much.
    // A larger amount would only spend more of them; combining them is what
    // helps, and that send has a fee of its own. "When fees are lower" is
    // true only where the rate moves: Dogecoin's is fixed.
    const rateMoves = chain.fixedFeeRate === undefined
    const OPENING = `^The network fee for this swap would be [0-9.]+ ${chain.ticker}, more than the [0-9.]+ ${chain.ticker} a swap of this size may pay\\.`
    const ENDING = rateMoves ? ', or try again when fees are lower\\.$' : '\\.$'
    const largerRe = new RegExp(`${OPENING} Swap a larger amount${ENDING}`)
    const combineRe = (n) =>
      new RegExp(`${OPENING} It is that high because the swap would spend ${n} of your coins\\. Combine them first \\(send your whole balance to one of your own addresses; that send pays a network fee of its own\\), then swap${ENDING}`)
    const oneOver = messageOf(() => buildSwapTx(args({ utxos: one, amount: big / 2n, maxFee: feeWith - 1n })))
    check(`S28b ${id}: one coin and the fee still over the ceiling: "Swap a larger amount"${rateMoves ? ', or wait for lower fees' : ', and no word of lower fees (this rate is fixed)'}`,
      largerRe.test(oneOver) && /fees are lower/.test(oneOver) === rateMoves && !/Combine|of your coins/.test(oneOver), oneOver)
    const twoOver = messageOf(() => buildSwapTx(args({ maxFee: feeWith })))
    check(`S28c ${id}: two coins where one would have fit (its fee exactly at the ceiling): the coins are named as the cause, with the way out and that it costs a fee too. The exact words`,
      twoOver ===
        `The network fee for this swap would be ${formatCoin(s.fee, chain.decimals)} ${chain.ticker}, more than the ${formatCoin(feeWith, chain.decimals)} ${chain.ticker} a swap of this size may pay. ` +
          'It is that high because the swap would spend 2 of your coins. Combine them first (send your whole balance to one of your own addresses; ' +
          `that send pays a network fee of its own), then swap${rateMoves ? ', or try again when fees are lower.' : '.'}` && combineRe(2).test(twoOver),
      twoOver)
    const twoSmall = messageOf(() => buildSwapTx(args({ maxFee: feeWith - 1n })))
    check(`S28d ${id}: ...with a ceiling one unit lower even one coin would not fit: the amount is the cause, however many coins`,
      largerRe.test(twoSmall) && !/Combine|of your coins/.test(twoSmall), twoSmall)

    // A wallet of many small coins. Spending one costs 1/15 of what it holds,
    // over the 1/20 a swap may pay, so no amount of them fits under the ceiling.
    const each = BigInt(segwit ? 68 : 148) * rate * 15n
    const purse = Array.from({ length: 60 }, (_, n) => coin(0, 20 + (n % 12), each, 0x10 + n, { confirmed: true }))
    const purseKey = Object.fromEntries(purse.map((c) => [c.u.address, c.key]))
    const purseArgs = (worthOf, over = {}) =>
      args({ utxos: purse.map((c) => c.u), keyFor: (u) => purseKey[u.address], amount: each * worthOf, maxFee: (each * worthOf) / 20n, ...over })
    const coinsSpent = (a) => decodeSwapTx(chain, buildSwapTx({ ...a, maxFee: a.amount }).hex).inputs.length
    const half = purseArgs(30n)
    const nHalf = coinsSpent(half)
    const halfMsg = messageOf(() => buildSwapTx(half))
    check(`S28e ${id}: 60 small coins, swap the worth of 30: refused for the ${nHalf} coins it would spend, with "Combine them first", never "Swap a larger amount"`,
      nHalf > 30 && combineRe(nHalf).test(halfMsg) && !/larger amount/.test(halfMsg), halfMsg)
    const most = purseArgs(50n)
    const nMost = coinsSpent(most)
    const mostMsg = messageOf(() => buildSwapTx(most))
    check(`S28f ${id}: ...and a larger amount would not have helped: the worth of 50 is refused the same way, for ${nMost} coins`,
      nMost > nHalf && combineRe(nMost).test(mostMsg) && !/larger amount/.test(mostMsg), mostMsg)
    // the advice, followed: one ordinary send of the whole balance to an
    // address of the wallet's own, then the same swap from the coin it made
    const home = deriveAt(chain, 0, 40)
    const sweep = buildTxV2({
      chain, utxos: purse.map((c) => c.u), keyFor: (u) => purseKey[u.address], toAddress: home.address, amount: 0n, feeRate: rate, sendMax: true,
      changeAddress: deriveAt(chain, 1, 0).address,
    })
    const combined = { txid: sweep.txid, vout: 0, value: sweep.amount, address: home.address, branch: 0, index: 40, confirmed: true, ...(segwit ? {} : { rawTxHex: sweep.hex }) }
    let afterSweep = null
    const afterMsg = messageOf(() => { afterSweep = buildSwapTx({ ...half, utxos: [combined], keyFor: () => home }) })
    check(`S28g ${id}: "Combine them first" is true advice: after that send the same swap builds from the one coin, at the one-coin fee, under the same ceiling`,
      afterSweep !== null && afterSweep.fee === feeWith && afterSweep.fee <= half.maxFee && decodeSwapTx(chain, afterSweep.hex).inputs.length === 1 &&
        afterSweep.refundAddress === home.address, afterMsg || `fee=${afterSweep?.fee} ceiling=${half.maxFee}`)
    check(`S28h ${id}: ...and that send does pay a network fee of its own, as the refusal says (here ${formatCoin(sweep.fee, chain.decimals)} of the ${formatCoin(each * 60n, chain.decimals)} ${chain.ticker} held)`,
      sweep.fee > 0n && sweep.amount + sweep.fee === each * 60n && RawTx.decode(hex.decode(sweep.hex)).inputs.length === 60)
    const purseTiny = messageOf(() => buildSwapTx(purseArgs(30n, { maxFee: feeWith - 1n })))
    check(`S28i ${id}: many small coins AND an amount too small even for one coin: the amount is named ("Swap a larger amount"), not the coins`,
      largerRe.test(purseTiny) && !/Combine|of your coins/.test(purseTiny), purseTiny)

    // ---- confirmed coins only ----
    const confirmedTotal = big + mid + small
    const spendable = bumpExtraUtxos({ utxos: all.map((c) => c.u), rawTxs: [] }, 'f'.repeat(64)).map((u) => u.txid).sort().join()
    check(`S29 ${id}: "confirmed" is the test Speed up uses (bumpExtraUtxos): everything but the coin marked unconfirmed`,
      spendable === [cBig, cMid, cSmall].map((c) => c.u.txid).sort().join())
    const three = buildSwapTx(args({ amount: big + mid + small / 2n, maxFee: confirmedTotal }))
    check(`S30 ${id}: an amount needing every confirmed coin spends those three, never the unconfirmed one`,
      decodeSwapTx(chain, three.hex).inputs.map((i) => i.prevTxid).join() === [cBig, cMid, cSmall].map((c) => c.u.txid).join())
    const waiting = messageOf(() => buildSwapTx(args({ amount: confirmedTotal + 1n, maxFee: confirmedTotal })))
    check(`S31 ${id}: more than the confirmed coins hold, though the whole balance would cover it: "still confirming", with the confirmed figure`,
      /^Some of your coins are still confirming/.test(waiting) && /confirmed coins/.test(waiting) && waiting.includes(` ${chain.ticker} so far`), waiting)
    checkThrows(`S32 ${id}: more than the whole balance is plain "Insufficient funds"`,
      () => buildSwapTx(args({ amount: confirmedTotal + unconf + 1n, maxFee: confirmedTotal })), /^Insufficient funds/)
    checkThrows(`S33 ${id}: with every coin unconfirmed, nothing is spent`,
      () => buildSwapTx(args({ utxos: [cUnconf.u] })), /still confirming/)

    // ---- a coin the list names twice is one coin (swapCoins) ----
    // A data service's answer can be two lists joined, confirmed and
    // unconfirmed (BlockCypher's is), so one coin can be named twice. Counted
    // twice it would be signed twice, in a transaction every node refuses.
    const listed = all.map((c) => c.u)
    const outpoints = (built) => decodeSwapTx(chain, built.hex).inputs.map((i) => `${i.prevTxid}:${i.prevVout}`)
    const twice = buildSwapTx(args({ utxos: [...listed, { ...cBig.u }] }))
    check(`S33b ${id}: the largest coin listed twice builds the very transaction it builds listed once: each coin is spent once`,
      twice.txid === s.txid && twice.hex === s.hex && new Set(outpoints(twice)).size === 2, outpoints(twice).join(' '))
    checkThrows(`S33c ${id}: ...and it is not twice the money: an amount above the one coin is "Insufficient funds"`,
      () => buildSwapTx(args({ utxos: [cBig.u, { ...cBig.u }], amount: big + big / 2n, maxFee: big })), /^Insufficient funds/)
    for (const [order, copies] of [
      ['confirmed first, as BlockCypher lists them', [{ ...cBig.u, confirmed: true }, { ...cBig.u, confirmed: false }]],
      ['unconfirmed first', [{ ...cBig.u, confirmed: false }, { ...cBig.u, confirmed: true }]],
    ]) {
      const msg = messageOf(() => buildSwapTx(args({ utxos: [cMid.u, cSmall.u, ...copies] })))
      check(`S33d ${id}: a coin listed as confirmed AND as unconfirmed (${order}) is unconfirmed, the cautious reading: it is not spent`,
        /^Some of your coins are still confirming/.test(msg) && msg.includes(`(${formatCoin(mid + small, chain.decimals)} ${chain.ticker} so far)`), msg || 'built!')
    }
    for (const [what, copy] of [
      ['value', { ...cBig.u, value: big + 1n }],
      ['address', { ...cBig.u, address: cMid.u.address }],
      ...(segwit ? [] : [['funding bytes', { ...cBig.u, rawTxHex: cMid.funding.hex }]]),
    ]) {
      checkThrows(`S33e ${id}: two copies of one coin that differ in ${what} can't both be true: the list is refused`,
        () => buildSwapTx(args({ utxos: [...listed, copy] })), /^The list of your coins names one coin twice with different details\. Refresh and try again\.$/)
    }
    {
      const x = { ...cBig.u }
      const plain = swapCoins([cSmall.u, x, cMid.u])
      check(`S33f ${id}: swapCoins hands back a list without repeats as it was: the same coins, the same order`,
        plain.length === 3 && plain[0] === cSmall.u && plain[1] === x && plain[2] === cMid.u)
      const given = [cSmall.u, { ...x, confirmed: true }, cMid.u, { ...x, confirmed: false }, { ...cSmall.u }]
      const once = swapCoins(given)
      check(`S33g ${id}: ...and a repeated coin once, where it was first listed, unconfirmed if any copy says so, leaving the list it was given untouched`,
        once.length === 3 && once[0] === cSmall.u && once[1].txid === x.txid && once[1].vout === x.vout && once[1].value === x.value && once[1].confirmed === false &&
          once[2] === cMid.u && given.length === 5 && given[1].confirmed === true && given[3].confirmed === false)
      const quiet = swapCoins([{ ...x, confirmed: undefined }, { ...x, confirmed: true }])
      check(`S33h ${id}: a copy that doesn't say counts as confirmed, as any coin that doesn't say does; another output of the same transaction is another coin`,
        quiet.length === 1 && quiet[0].confirmed !== false && swapCoins([x, { ...x, vout: 1 }]).length === 2)
    }

    // ---- keys ----
    checkThrows(`S34 ${id}: a key that doesn't own input 0's address is refused before anything is signed`,
      () => buildSwapTx(args({ keyFor: (u) => (u.address === cBig.u.address ? cMid.key : byAddr[u.address]) })), /wrong key supplied for coin/)
    checkThrows(`S35 ${id}: ...and for any other input`,
      () => buildSwapTx(args({ keyFor: (u) => (u.address === cMid.u.address ? cBig.key : byAddr[u.address]) })), /wrong key supplied for coin/)
    checkThrows(`S36 ${id}: the right public key with another private key cannot sign`,
      () => buildSwapTx(args({ keyFor: (u) => (u.address === cBig.u.address ? { ...cBig.key, privateKey: cMid.key.privateKey } : byAddr[u.address]) })),
      /Could not sign coin .*wrong key supplied/)

    // ---- what it refuses to pay ----
    const other = deriveAt(chain, 0, 9)
    const wrongKind = segwit ? p2pkh(KEY1, chain.network).address : p2sh(p2pkh(KEY1, chain.network), chain.network).address
    checkThrows(`S37 ${id}: a vault that isn't an address at all is refused`, () => buildSwapTx(args({ vaultAddress: 'not-an-address' })), /not an address the swap network uses/)
    checkThrows(`S38 ${id}: a vault of another kind of address (${segwit ? 'legacy' : 'script'}) is refused: the network derives only ${segwit ? 'P2WPKH' : 'P2PKH'} here`,
      () => buildSwapTx(args({ vaultAddress: wrongKind })), /not an address the swap network uses/)
    checkThrows(`S39 ${id}: another chain's vault is refused`,
      () => buildSwapTx(args({ vaultAddress: vaultOf(chain === btc ? ltc : btc).address })), /not an address the swap network uses/)
    checkThrows(`S40 ${id}: a "vault" that is the wallet's own input 0 address is refused`, () => buildSwapTx(args({ vaultAddress: cBig.u.address })), /one of this wallet's own/)
    checkThrows(`S41 ${id}: an amount under the chain's dust is refused`, () => buildSwapTx(args({ amount: 100n })), /below the dust limit/)

    // ---- the builder's own check of its bytes (assertSwapTx), on tampered copies ----
    const want = {
      txid: s.txid, inputs: [cBig, cMid].map((c) => ({ txid: c.u.txid, vout: 0 })), vaultAddress: vault.address, amount,
      refundAddress: cBig.u.address, change: s.change, memo,
    }
    let clean = true
    try {
      assertSwapTx(chain, s.hex, want)
    } catch {
      clean = false
    }
    check(`S42 ${id}: the bytes the builder returns pass its own check`, clean)
    const edit = (fn) => {
      const t = RawTx.decode(hex.decode(s.hex))
      fn(t)
      return hex.encode(RawTx.encode(t))
    }
    const memoScript = memoScriptOf(memo)
    const data = memoScript.subarray(2)
    const tampers = [
      ['the vault swapped for another address', (t) => { t.outputs[0].script = scriptOf(chain, other) }, 'payment'],
      ['one unit less to the vault', (t) => { t.outputs[0].amount -= 1n }, 'payment'],
      ['change sent to a fresh change address', (t) => { t.outputs[1].script = scriptOf(chain, deriveAt(chain, 1, 7)) }, 'change'],
      ['one unit more of change', (t) => { t.outputs[1].amount += 1n }, 'change'],
      ['one character of the instruction changed', (t) => { t.outputs[2].script = memoScriptOf(memo.slice(0, -1) + '1') }, 'note to the swap network'],
      ['the instruction pushed the long way (OP_PUSHDATA1 for under 76 bytes)', (t) => { t.outputs[2].script = Uint8Array.from([0x6a, 0x4c, data.length, ...data]) }, 'note to the swap network'],
      ['a second push after the instruction', (t) => { t.outputs[2].script = Uint8Array.from([...memoScript, 0x01, 0x41]) }, 'note to the swap network'],
      ['a byte outside printable ASCII in the instruction', (t) => { t.outputs[2].script = Uint8Array.from([0x6a, data.length, 0x80, ...data.subarray(1)]) }, 'note to the swap network'],
      ['value on the instruction output', (t) => { t.outputs[2].amount = 1n }, 'note to the swap network'],
      ['an empty OP_RETURN', (t) => { t.outputs[2].script = Uint8Array.from([0x6a]) }, 'note to the swap network'],
      ['a fourth output', (t) => { t.outputs.splice(2, 0, { amount: 1000n, script: scriptOf(chain, other) }) }, 'outputs'],
      ['a fourth output after the instruction', (t) => { t.outputs.push({ amount: 1000n, script: scriptOf(chain, other) }) }, 'outputs'],
      ['the change output dropped', (t) => { t.outputs.splice(1, 1) }, 'outputs'],
      ['the instruction before the change', (t) => { t.outputs = [t.outputs[0], t.outputs[2], t.outputs[1]] }, 'change'],
      ['a replace-by-fee sequence on input 1', (t) => { t.inputs[1].sequence = 0xfffffffd }, 'sequence'],
      ['a locktime', (t) => { t.lockTime = 1 }, 'locktime'],
      ['another version', (t) => { t.version = chain.txVersion === 2 ? 1 : 2 }, 'version'],
      ['the coins in another order (another refund address)', (t) => { t.inputs.reverse(); if (t.witnesses) t.witnesses.reverse() }, 'coins spent'],
      ['another output of the same funding transaction spent', (t) => { t.inputs[0].index = 1 }, 'coins spent'],
      ['a third coin spent', (t) => { t.inputs.push({ ...t.inputs[1], index: 5 }); if (t.witnesses) t.witnesses.push(t.witnesses[1]) }, 'coins spent'],
      // bytes that only READ as the right address (S47b): not that payment
      ...LONG_PUSHES.flatMap(([op, push]) => [
        [`the vault's hash pushed the long way (${op}): not a payment to the vault`, (t) => { t.outputs[0].script = longWay(chain, vault.script, push) }, 'payment'],
        [`the change's hash pushed the long way (${op}): not a payment to the refund address`, (t) => { t.outputs[1].script = longWay(chain, bigScript, push) }, 'change'],
      ]),
    ]
    for (const [label, fn, reason] of tampers) {
      const bytes = edit(fn)
      // with the tampered bytes' OWN id, so the field's check is what fires
      const msg = messageOf(() => assertSwapTx(chain, bytes, { ...want, txid: decodeSwapTx(chain, bytes).txid }))
      check(`S43 ${id}: ${label} is caught`, /is not the one that was planned/.test(msg) && msg.includes(`(${reason})`) && /Nothing was sent/.test(msg), msg || 'accepted!')
      check(`S44 ${id}: ...and by its id alone as well`, /\(id\)/.test(messageOf(() => assertSwapTx(chain, bytes, want))))
    }
    check(`S45 ${id}: a plan with no change refuses bytes that carry one, and the other way round`,
      /\(outputs\)/.test(messageOf(() => assertSwapTx(chain, s.hex, { ...want, change: 0n }))) &&
        /\(outputs\)/.test(messageOf(() => assertSwapTx(chain, folded.hex, { ...want, txid: folded.txid, inputs: [want.inputs[0]], amount: folded.amount, change: 1n }))))
    check(`S46 ${id}: bytes that aren't a transaction are refused, not read`,
      /unreadable/.test(messageOf(() => assertSwapTx(chain, s.hex.slice(0, -2), want))) && /not a transaction the wallet can read/.test(messageOf(() => decodeSwapTx(chain, 'zz'))) &&
        /not a transaction the wallet can read/.test(messageOf(() => decodeSwapTx(chain, ''))))
    // an output too many with the instruction STILL last: the shape that would
    // read as "the right vault, the right instruction" if nobody counted
    const four = decodeSwapTx(chain, edit((t) => { t.outputs.splice(2, 0, { amount: 1000n, script: scriptOf(chain, other) }) }))
    const after = decodeSwapTx(chain, edit((t) => { t.outputs.push({ amount: 1000n, script: scriptOf(chain, other) }) }))
    const moved = decodeSwapTx(chain, edit((t) => { t.outputs = [t.outputs[0], t.outputs[2], t.outputs[1]] }))
    const alone = decodeSwapTx(chain, edit((t) => { t.outputs = [t.outputs[2]] }))
    check(`S47 ${id}: decodeSwapTx reads no instruction from a transaction with an output too many (the instruction still last, or not), with it out of place, or with nothing else`,
      four.outputCount === 4 && four.memo === null && four.change === null && four.vault.address === vault.address &&
        after.outputCount === 4 && after.memo === null && after.change === null &&
        moved.outputCount === 3 && moved.memo === null && moved.change?.address === null &&
        alone.outputCount === 1 && alone.memo === null && alone.vault.address === null,
      JSON.stringify([four.memo, after.memo, moved.memo, alone.memo]))

    // ---- an address is read only from the exact script the wallet writes for it ----
    // The library's decoder also reads a hash pushed the long way as the
    // ordinary address. Read that way, bytes that are not a payment to the
    // vault (on Bitcoin and Litecoin not a witness program at all: a script
    // that needs no key) would pass every check above as one. The swap's
    // decoder compares bytes.
    for (const [op, push] of LONG_PUSHES) {
      const oddVault = longWay(chain, vault.script, push)
      const oddChange = longWay(chain, bigScript, push)
      check(`S47b ${id}: the library's decoder reads a hash pushed with ${op} as the ordinary address (why the swap's decoder must not rely on it)`,
        viaLibrary(chain, oddVault) === vault.address && viaLibrary(chain, oddChange) === cBig.u.address && !same(oddVault, vault.script) && !same(oddChange, bigScript))
      const vaultBytes = edit((t) => { t.outputs[0].script = oddVault })
      const changeBytes = edit((t) => { t.outputs[1].script = oddChange })
      const dV = decodeSwapTx(chain, vaultBytes)
      const dC = decodeSwapTx(chain, changeBytes)
      check(`S47c ${id}: decodeSwapTx names no address for a vault output written that way, nor for such a change output; everything else still reads`,
        dV.vault.address === null && dV.vault.value === amount && dV.change?.address === cBig.u.address && dV.memo === memo && dV.outputCount === 3 &&
          dC.change?.address === null && dC.change?.value === s.change && dC.vault.address === vault.address && dC.memo === memo,
        `vault=${dV.vault.address} change=${dC.change?.address}`)
      // the decoders Speed up uses are left as they were
      const odd = fundScript(oddChange, big, 0xab)
      check(`S47d ${id}: ...while the decoders Speed up uses (decodeVerifiedTx, verifiedPrevout) read those bytes as before: the strict reading is the swap's alone`,
        decodeVerifiedTx(chain, dV.txid, vaultBytes).outputs[0].address === vault.address && decodeVerifiedTx(chain, dC.txid, changeBytes).outputs[1].address === cBig.u.address &&
          verifiedPrevout(chain, odd.txid, odd.hex, 0).address === cBig.u.address)
    }

    if (!segwit) {
      // ---- Dogecoin: the funding transaction's bytes decide ----
      const withBig = (u) => args({ utxos: [cSmall.u, cMid.u, u] })
      checkThrows(`S48 ${id}: a coin without its raw funding transaction is refused`,
        () => buildSwapTx(withBig({ ...cBig.u, rawTxHex: undefined })), /raw funding transaction is missing/)
      checkThrows(`S49 ${id}: raw bytes that hash to another id are refused`,
        () => buildSwapTx(withBig({ ...cBig.u, rawTxHex: cMid.funding.hex })), /mismatched transaction data/)
      checkThrows(`S50 ${id}: a value the bytes don't pay is refused (a provider can't inflate a coin into a fee, or shrink it)`,
        () => buildSwapTx(withBig({ ...cBig.u, value: big + 1_000_000n })), /mismatched transaction data/)
      // bytes that DO hash to the coin's id, but pay someone else: the scan
      // says this coin sits at our address, the bytes say otherwise
      const stranger = fund(chain, other, big, 0xa9)
      checkThrows(`S51 ${id}: a funding transaction that pays another address than the coin's is refused: the refund address must be the one the bytes pay`,
        () => buildSwapTx(withBig({ ...cBig.u, txid: stranger.txid, rawTxHex: stranger.hex })), /mismatched transaction data/)
      checkThrows(`S52 ${id}: ...on an input other than the first too`,
        () => buildSwapTx(args({ utxos: [cBig.u, { ...cMid.u, rawTxHex: cSmall.funding.hex }] })), /mismatched transaction data/)
      // A funding output that only READS as the coin's address: our own hash,
      // pushed the long way. The bytes hash to the coin's id and pay the right
      // value, and the forgiving decoder names our address for them (S47d).
      // Which address, if any, the network would take from such a script as
      // the sender to refund is not something the wallet can know.
      const midScript = scriptOf(chain, cMid.key)
      for (const [op, push] of LONG_PUSHES) {
        const oddBig = fundScript(longWay(chain, bigScript, push), big, 0xac)
        const oddMid = fundScript(longWay(chain, midScript, push), mid, 0xad)
        const seen = verifiedPrevout(chain, oddBig.txid, oddBig.hex, 0)
        const msg0 = messageOf(() => buildSwapTx(withBig({ ...cBig.u, txid: oddBig.txid, rawTxHex: oddBig.hex })))
        check(`S52b ${id}: a funding output with the hash pushed the long way (${op}) is refused though it reads as the coin's address and value: the script must be the ordinary one, exactly`,
          seen.address === cBig.u.address && seen.value === big && /mismatched transaction data/.test(msg0), msg0 || 'signed!')
        const msg1 = messageOf(() => buildSwapTx(args({ utxos: [cBig.u, { ...cMid.u, txid: oddMid.txid, rawTxHex: oddMid.hex }] })))
        check(`S52c ${id}: ...on an input other than the first too (${op})`, /mismatched transaction data/.test(msg1), msg1 || 'signed!')
      }
    }
  }

  // ---- real mode only ----
  {
    const test = CHAINS['btc-testnet']
    const k = deriveAt(test, 0, 0)
    const u = { txid: fund(test, k, 90_000n, 0xb0).txid, vout: 0, value: 90_000n, address: k.address, branch: 0, index: 0, confirmed: true }
    checkThrows('S53 a practice network is refused (the swap network has no test twin the wallet uses)',
      () => buildSwapTx({ chain: test, utxos: [u], keyFor: () => k, vaultAddress: p2wpkh(KEY1, test.network).address, amount: 50_000n, memo: '=:l:x:1/1/1:t:50', feeRate: 2n, maxFee: 5_000n }),
      /Swaps aren't available on Bitcoin testnet/)
  }

  // ---- an ordinary send read as a swap says "no instruction" ----
  {
    const dA = decodeSwapTx(btc, a.hex)
    const dC = decodeSwapTx(btc, c.hex)
    check('S54 decodeSwapTx on an ordinary send (Case A): two outputs, no instruction; on a sweep (Case C): one output, no instruction',
      dA.outputCount === 2 && dA.memo === null && dA.change === null && dA.vault.address === recipA.address && dA.inputs.every((i) => i.sequence === 0xfffffffd) &&
        dC.outputCount === 1 && dC.memo === null && dC.change === null)
  }

  // ---- the source lines the site's demo quotes stay in the ordinary builders ----
  {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL('../src/lib/txbuild.ts', import.meta.url), 'utf8')
    const body = (name) => src.slice(src.indexOf(`export function ${name}(`), src.indexOf('\n}\n', src.indexOf(`export function ${name}(`)))
    check('S55 buildTx and buildTxV2 still build without allowUnknownOutputs and still signal replace-by-fee on Bitcoin and Litecoin; only buildSwapTx differs',
      ['buildTx', 'buildTxV2'].every((n) => body(n).includes('new Transaction({ version: chain.txVersion })') && body(n).includes("chain.id === 'doge' ? 0xffffffff : 0xfffffffd")) &&
        body('buildSwapTx').includes('new Transaction({ version: chain.txVersion, allowUnknownOutputs: true })') && !body('buildSwapTx').includes('0xfffffffd'))
    check('S56 buildSwapTx checks its own bytes after signing and before returning them',
      /tx\.finalize\(\)[\s\S]*assertSwapTx\(chain, hex, \{[\s\S]*return \{\s*hex,/.test(body('buildSwapTx')))
    const uses = (text, word) => text.split(word).length - 1
    check("S57 the strict address reading is the swap's alone: decodeSwapTx (vault and change) and buildSwapTx (a Dogecoin coin's funding output) call it; the decoders an ordinary send and Speed up use still call outputAddress",
      body('decodeSwapTx').includes('canonicalAddress(chain, first.script)') && body('decodeSwapTx').includes('canonicalAddress(chain, middle.script)') &&
        !body('decodeSwapTx').includes('outputAddress(') && body('buildSwapTx').includes('canonicalAddress(chain, fundedScript) !== u.address') &&
        ['decodeVerifiedTx', 'verifiedPrevout'].every((n) => body(n).includes('outputAddress(chain, o.script)') && !body(n).includes('canonicalAddress')) &&
        uses(src, 'canonicalAddress(') === 4,
      `canonicalAddress( appears ${uses(src, 'canonicalAddress(')} times`)
    check('S58 buildSwapTx reads the coin list once, through swapCoins, and selects from that',
      body('buildSwapTx').includes('const all = swapCoins(args.utxos)') && uses(body('buildSwapTx'), 'args.utxos') === 1 && uses(body('buildSwapTx'), 'utxos: all') === 1 &&
        body('buildSwapTx').includes('const confirmed = all.filter('))
  }
}

// ===========================================================================
// Case H2: Litecoin's dust (review 2026-12-09). Litecoin Core's dust relay fee
// is 30,000 litoshi/kvB since 0.21.2 (src/policy/policy.h, every release to
// 0.21.5.8; litecoinspace.org runs 0.21.2.2), ten times Bitcoin's 3,000, and
// GetDustThreshold sizes each script the same way: output plus spending input.
// ===========================================================================
console.log('--- Case H2: Litecoin dust floors ---')
{
  const { p2sh } = await import('@scure/btc-signer')
  const ltc = CHAINS.ltc
  const kL = deriveAt(ltc, 0, 0)
  const uL = { txid: 'c5'.repeat(32), vout: 0, value: 100_000n, address: kL.address, branch: 0, index: 0 }
  const send = (toAddress, amount) => buildTxV2({ chain: ltc, utxos: [uL], keyFor: () => kL, toAddress, amount, feeRate: 2n, changeAddress: deriveAt(ltc, 1, 0).address })
  const wpkh = deriveAt(ltc, 0, 5).address
  const pkh = p2pkh(deriveAt(ltc, 0, 6).publicKey, ltc.network).address
  const sh = p2sh(p2wpkh(deriveAt(ltc, 0, 7).publicKey, ltc.network), ltc.network).address
  check('H2a Litecoin\'s figures are Core\'s: 30,000 per kvB, and its change (p2wpkh) floor 98 vB of it', ltc.dustRelayFee === 30_000n && ltc.dustLimit === (98n * 30_000n) / 1000n && ltc.dustLimit === 2_940n)
  checkThrows('H2b 2,939 litoshi to a p2wpkh address refused (2,940 floor; 546 let it through)', () => send(wpkh, 2_939n), /2940 litoshis/)
  check('H2c 2,940 to p2wpkh builds', send(wpkh, 2_940n).amount === 2_940n)
  checkThrows('H2d 5,459 to a legacy L… address refused (5,460 floor)', () => send(pkh, 5_459n), /5460 litoshis/)
  checkThrows('H2e 5,399 to a p2sh M… address refused (5,400 floor)', () => send(sh, 5_399n), /5400 litoshis/)
  check('H2f 5,460 to legacy builds', send(pkh, 5_460n).amount === 5_460n)
  // change between the old 546 and the real 2,940 is dust: folded into the fee, never an output nodes refuse
  const folded = send(wpkh, 100_000n - 282n - 1_000n)
  check('H2g change of 1,000 litoshi is folded into the fee, not sent as a dust output', folded.change === 0n && folded.fee === 1_282n && RawTx.decode(hex.decode(folded.hex)).outputs.length === 1, `change=${folded.change} fee=${folded.fee}`)
  const kept = send(wpkh, 100_000n - 282n - 2_940n)
  check('H2h change of 2,940 is kept', kept.change === 2_940n && RawTx.decode(hex.decode(kept.hex)).outputs.length === 2)
  checkThrows('H2i Bitcoin\'s floors are unchanged: 293 sat to p2wpkh refused at 294', () => buildTxV2({ chain: btc, utxos: [{ txid: 'c6'.repeat(32), vout: 0, value: 100_000n, address: deriveAt(btc, 0, 4).address, branch: 0, index: 4 }], keyFor: () => deriveAt(btc, 0, 4), toAddress: deriveAt(btc, 0, 5).address, amount: 293n, feeRate: 2n, changeAddress: deriveAt(btc, 1, 0).address }), /294 sat/)
}

// ===========================================================================
// Case X: one outpoint is one coin (review 2026-12-09). A coin the data
// service lists twice (BlockCypher joins a confirmed and an unconfirmed list)
// was signed as two inputs: every node refuses that, so nothing was lost, but
// the fee and change the review screen showed were wrong.
// ===========================================================================
console.log('--- Case X: a coin listed twice ---')
{
  const { bumpExtraUtxos } = await import('../src/lib/txbuild.ts')
  const sendArgs = (utxos, extra = {}) => ({
    chain: btc, utxos, keyFor: (u) => keyByAddr[u.address], toAddress: recipA.address, amount: 100000n, feeRate: 2n, changeAddress: changeA.address, ...extra,
  })
  const twice = buildTxV2(sendArgs([uA1, uA0, { ...uA0 }]))
  check('X1 a coin listed twice is spent once: the same transaction as listing it once (fee and change as shown)',
    twice.hex === a.hex && RawTx.decode(hex.decode(twice.hex)).inputs.length === 2, `inputs=${RawTx.decode(hex.decode(twice.hex)).inputs.length} fee=${twice.fee}`)
  const sweepTwice = buildTxV2(sendArgs([uA0, uA1, { ...uA1 }, { ...uA0 }], { amount: 0n, sendMax: true }))
  check('X2 a sweep of a list with repeated coins sends what the coins hold, not more', sweepTwice.hex === c.hex && sweepTwice.amount + sweepTwice.fee === 130000n, `amount=${sweepTwice.amount}`)
  const onlyCopy = (() => { try { return buildTxV2(sendArgs([uA0, { ...uA0 }], { amount: 100000n })) } catch (e) { return e } })()
  check('X3 a coin listed twice does not count twice toward the amount: 80,000 listed twice can\'t pay 100,000',
    onlyCopy instanceof Error && /Insufficient funds/.test(onlyCopy.message), onlyCopy instanceof Error ? onlyCopy.message : `built ${onlyCopy.amount}`)
  checkThrows('X4 copies that disagree on the amount are refused in plain words', () => buildTxV2(sendArgs([uA1, uA0, { ...uA0, value: 80001n }])), /listed the coin a1a1.*twice.*Nothing was signed/s)
  checkThrows('X5 copies that disagree on the address are refused', () => buildTxV2(sendArgs([uA1, uA0, { ...uA0, address: kA1.address }])), /listed the coin a1a1.*twice/s)
  const dogeSweep = (utxos) => buildTxV2({ chain: doge, utxos, keyFor: (u) => keyByAddrB[u.address], toAddress: recipB.address, amount: 0n, sendMax: true, feeRate: doge.fixedFeeRate, changeAddress: changeB.address })
  const twiceB = dogeSweep([uB0, uB1, { ...uB1 }])
  check('X6 legacy: identical copies (same funding bytes) are one coin', twiceB.hex === dogeSweep([uB0, uB1]).hex && RawTx.decode(hex.decode(twiceB.hex)).inputs.length === 2)
  checkThrows('X7 legacy: copies whose funding bytes differ are refused', () => buildTxV2({ chain: doge, utxos: [uB0, uB1, { ...uB1, rawTxHex: fB0.hex }], keyFor: (u) => keyByAddrB[u.address], toAddress: recipB.address, amount: 400000000n, feeRate: doge.fixedFeeRate, changeAddress: changeB.address }), /listed the coin .*twice/s)
  checkThrows('X7b ...or that one copy lacks', () => buildTxV2({ chain: doge, utxos: [uB0, uB1, { ...uB1, rawTxHex: undefined }], keyFor: (u) => keyByAddrB[u.address], toAddress: recipB.address, amount: 400000000n, feeRate: doge.fixedFeeRate, changeAddress: changeB.address }), /listed the coin .*twice/s)
  const confirmedAndNot = bumpExtraUtxos({ utxos: [{ ...uA0, confirmed: true }, { ...uA0, confirmed: false }], rawTxs: [] }, 'ff'.repeat(32))
  check('X8 a coin one copy calls unconfirmed is unconfirmed: never a Speed up extra (BIP125 rule 2)', confirmedAndNot.length === 0, `${confirmedAndNot.length} offered`)
  const extrasTwice = bumpExtraUtxos({ utxos: [{ ...uA0, confirmed: true }, { ...uA0, confirmed: true }, { ...uA1, confirmed: true }], rawTxs: [] }, 'ff'.repeat(32))
  check('X9 ...and a confirmed coin listed twice is offered once', extrasTwice.length === 2 && new Set(extrasTwice.map((u) => `${u.txid}:${u.vout}`)).size === 2)
  const bumpWith = (extraUtxos, newFeeRate) => () => buildBump({
    chain: btc, original: originalD, ourAddresses: new Set([kD.address, changeD.address, kExtra.address, bumpChangeD.address]),
    keyFor: (addr) => (addr === kD.address ? kD : null), originalUtxos: [uD], extraUtxos,
    extraKeyFor: () => kExtra, newFeeRate, changeAddress: bumpChangeD.address,
  })
  check('X10 Speed up: an extra coin listed twice is added once (the same replacement as listing it once)', bumpWith([uExtra, { ...uExtra }], 40n)().hex === bumpD.hex)
  checkThrows('X10b ...so at a rate one copy can\'t pay, it is "not enough funds", not the same coin spent twice (control: listed once)', bumpWith([uExtra], 200n), /aren't enough funds/)
  checkThrows('X10c ...listed twice', bumpWith([uExtra, { ...uExtra }], 200n), /aren't enough funds/)
}

// ===========================================================================
// Case P: ordinary sends stay byte-identical (review 2026-12-09). The coin-
// list check must not change a send with no repeated coin: these are the
// sha256 of the signed bytes main built before it.
// ===========================================================================
console.log('--- Case P: ordinary sends, pinned ---')
{
  const pin = (x) => hex.encode(sha256(hex.decode(x.hex)))
  const PINS = {
    'A (BTC, two keys)': [a, 'fe9605cc77e89e29531581894a7380ef4d87254a773115d7a79be3ee12896696'],
    'B (DOGE legacy, two keys)': [b, '8297f5c0d46f971119068ef327fff2494fff248fedfe02eb323e4a65bace6134'],
    'C (BTC sweep)': [c, '4fb6a3f01750f6e6e31029fa0273858456ff89ef4936d0d7bb195641f63dcff0'],
    'D (Speed up)': [bump, 'c854531ba9add8236cc8444614a410b9ab70c0e74e8d102baace114829dd4784'],
    'D2 (Speed up with an extra coin)': [bumpD, '80f5c45ed74a36ce56d305617852e12e84537c48119ce48e2465ae3939603c32'],
  }
  for (const [label, [built, want]] of Object.entries(PINS)) check(`P ${label} is byte-identical`, pin(built) === want, pin(built))
}

// ===========================================================================
// Case N: a send with no change output, and a dust coin behind it (audit
// 2026-12-16, utxo-4). When no run of the largest coins pays a change output,
// the shortest run that pays without one is spent. Only every coin together
// was tried: a coin worth less than the fee for its own input (546 sat at 50
// sat/vB, where an input costs 3,400) made that worse, and a send the large
// coin pays alone was refused with a shortfall that wasn't there, on the
// software path and the Ledger plan alike. Covered sends and sweeps are
// unchanged (Case P).
// ===========================================================================
console.log('--- Case N: no change output, with a dust coin behind ---')
{
  const { prepareTxV2 } = await import('../src/lib/txbuild.ts')
  const tryIt = (fn) => { try { return fn() } catch (e) { return e } }
  const shown = (r) => (r instanceof Error ? r.message : `built: ${r.inputs?.length ?? RawTx.decode(hex.decode(r.hex)).inputs.length} input(s), fee ${r.fee}, change ${r.change}`)
  const kBig = deriveAt(btc, 0, 3)
  const kDust = deriveAt(btc, 0, 4)
  const uBig = { txid: 'f1'.repeat(32), vout: 0, value: 1_000_000n, address: kBig.address, branch: 0, index: 3 }
  const uDust = { txid: 'f2'.repeat(32), vout: 5, value: 546n, address: kDust.address, branch: 0, index: 4 }
  const keys = { [kBig.address]: kBig, [kDust.address]: kDust }
  const send = (utxos, amount, feeRate = 50n) => buildTxV2({ chain: btc, utxos, keyFor: (u) => keys[u.address], toAddress: recipA.address, amount, feeRate, changeAddress: changeA.address })
  const plan = (utxos, amount) => prepareTxV2({ chain: btc, utxos, keyFor: (u) => keys[u.address], toAddress: recipA.address, amount, feeRate: 50n, change: changeA })
  // one input, no change: 110 vB at 50 = 5,500, so the large coin sends 994,500 at most
  const most = 1_000_000n - 5_500n
  const built = tryIt(() => send([uDust, uBig], most))
  const rawN = built instanceof Error ? null : RawTx.decode(hex.decode(built.hex))
  check('N1 the most the large coin sends alone builds beside a 546-sat coin: that coin alone, fee 5,500, no change output',
    rawN !== null && rawN.inputs.length === 1 && hex.encode(rawN.inputs[0].txid) === uBig.txid && rawN.outputs.length === 1 &&
      built.amount === most && built.fee === 5_500n && built.change === 0n, shown(built))
  const alone = send([uBig], most)
  check('N2 ...the same transaction as with no dust coin in the list', !(built instanceof Error) && built.hex === alone.hex)
  const planned = tryIt(() => plan([uDust, uBig], most))
  check('N3 the Ledger plan (prepareTxV2) selects the same: the large coin alone, fee 5,500, one output',
    !(planned instanceof Error) && planned.inputs.length === 1 && planned.inputs[0].txid === uBig.txid && planned.outputs.length === 1 &&
      planned.fee === 5_500n && planned.change === 0n && planned.amount === most, shown(planned))
  // a change output would cost 31 vB more (1,550): every amount above 1,000,000 - 7,050 needs the change-less send
  const low = tryIt(() => send([uDust, uBig], 992_951n))
  check('N4 so does the low end of that window, 992,951: one input, the 7,049 left over as the fee (less than a change output costs)',
    !(low instanceof Error) && RawTx.decode(hex.decode(low.hex)).inputs.length === 1 && low.fee === 7_049n && low.change === 0n, shown(low))
  const over = tryIt(() => send([uDust, uBig], most + 1n))
  check('N5 one sat more is short by one sat, measured against the coins that send the most (it said 0.00002855 BTC)',
    over instanceof Error && /^Insufficient funds: you need 0\.00000001 BTC more /.test(over.message), shown(over))
  const kMid = deriveAt(btc, 0, 5)
  keys[kMid.address] = kMid
  const u600 = { ...uBig, txid: 'f3'.repeat(32), value: 600_000n }
  const u400 = { txid: 'f4'.repeat(32), vout: 1, value: 400_000n, address: kMid.address, branch: 0, index: 5 }
  // two inputs, no change: 178 vB at 50 = 8,900
  const two = tryIt(() => send([uDust, u400, u600], 1_000_000n - 8_900n))
  check('N6 the shortest run that pays is spent: 600,000 and 400,000 pay 991,100 at fee 8,900, and the 546-sat coin stays',
    !(two instanceof Error) && RawTx.decode(hex.decode(two.hex)).inputs.length === 2 && two.fee === 8_900n && two.change === 0n &&
      !RawTx.decode(hex.decode(two.hex)).inputs.some((i) => hex.encode(i.txid) === uDust.txid), shown(two))
  // Dogecoin: 0.001 DOGE beside 3 DOGE, at 2,000 koinu a byte (a 148-byte input costs 296,000)
  const kD0 = deriveAt(doge, 0, 3)
  const kD1 = deriveAt(doge, 0, 4)
  const fBig = fund(doge, kD0, 300_000_000n, 0xd3)
  const fDust = fund(doge, kD1, 100_000n, 0xd4)
  const dBig = { txid: fBig.txid, vout: 0, value: 300_000_000n, rawTxHex: fBig.hex, address: kD0.address, branch: 0, index: 3 }
  const dDust = { txid: fDust.txid, vout: 0, value: 100_000n, rawTxHex: fDust.hex, address: kD1.address, branch: 0, index: 4 }
  const dKeys = { [kD0.address]: kD0, [kD1.address]: kD1 }
  const dogeSend = tryIt(() => buildTxV2({ chain: doge, utxos: [dDust, dBig], keyFor: (u) => dKeys[u.address], toAddress: recipB.address, amount: 300_000_000n - 384_000n, feeRate: doge.fixedFeeRate, changeAddress: changeB.address }))
  check('N7 legacy too: 3 DOGE beside 0.001 DOGE sends 2.99616 DOGE from the 3 DOGE coin alone, fee 384,000 koinu',
    !(dogeSend instanceof Error) && RawTx.decode(hex.decode(dogeSend.hex)).inputs.length === 1 && dogeSend.fee === 384_000n && dogeSend.change === 0n, shown(dogeSend))
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`)
process.exit(failures === 0 ? 0 : 1)
