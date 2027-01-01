// check-pending.mjs — OFFLINE (mock localStorage, mock fetch, no network).
//
// The in-flight send ledger (src/lib/pending.ts) is the persisted half of the
// double-pay guard: an ambiguous broadcast failure may still land, and the
// wallet must not let the user pay again until it knows. This suite proves:
//   A. the decision rules (block / allow / prune / TTL / same-nonce retry);
//      since the audit of 2026-10-26 (H1/M2): every attempt at a nonce stays
//      recorded, a mined one settles its whole nonce, an "unknown" one blocks
//      until it is old enough that an honest node would have shown it, and a
//      same-nonce retry must outbid what it replaces; a Solana or EVM
//      attempt recorded while the clock ran fast is dated now at the next
//      check, so it holds one window, not until the clock catches up (audit
//      2026-12-16, A18 to A21);
//   B. the EVM network lookup classifies only viem's explicit "not found" as
//      not-found, and every other failure as 'unreachable' (which blocks);
//   C. the wiring: a broadcast that dies mid-flight is still recorded, and
//      prepareEvmSend / assertNoSolInFlight actually consult the ledger;
//   D. UTXO entries (audit 2026-10-26, M1): an unseen attempt blocks for up
//      to 30 minutes, a seen one is dropped, a failed lookup blocks; one
//      recorded while the clock ran fast is dated now at the next check, so
//      it holds one window, not until the clock catches up (audit
//      2026-12-16, utxo-3);
//   E. the providers' txSeen: an explicit 404 is "not seen", a 200 that
//      holds the transaction asked about is "seen", anything else throws
//      (and so blocks), a 200 with anything else in it included (review
//      2026-12-24);
//   I. lost answers (bug audit 2026-10-27, BH1/BM1/BM2/BM3/BM11): esplora asks
//      /tx/:txid (its /status path says 200 for anything); an attempt whose
//      broadcast failed and then landed is REPORTED before any new send
//      (kept up to a day), a clean one dropped silently; every engine's
//      broadcast tells a refusal (record dropped) from a lost answer (record
//      kept, marked failed); EVM asks each RPC and keeps every answer;
//      Solana's height is the block height, not the slot; TRON holds by this
//      device's clock and re-sends the SAME bytes; another window's record
//      is seen;
//   J. before a Speed up (BH5): a payment sent since that the network doesn't
//      show yet blocks it (a scan can't see what it spends); the transaction
//      being replaced, and attempts the network shows, don't.
//   M. two Solana servers (review 2026-10-29): a read fails over to the
//      second; the hold ends on the LOWER of their block heights, and
//      "landed" or "never seen" counts only when every server that answers
//      agrees; a refusal after the first server went quiet keeps the record;
//      a server that gave no answer rests for a minute instead of costing
//      every call its deadline (review 2026-10-30).
//   P. two windows (review 2026-12-11): a send window B records during
//      window A's review refuses A's Confirm, and Speed up's Replace, even
//      once a later Continue has dropped B's entry; A's own tries, other
//      accounts and other chains don't; the device clock moving either way
//      neither hides a try nor holds sends back; an older build's ledger
//      reads as before, and an older build reads past the stamps; a later
//      try of bytes still on record (Speed up's Back, then Replace at the
//      same fee) is never refused, and once their record is gone it is;
//      the send form's Retry carries its gate too, so once its record is
//      gone a send another window recorded since refuses it, in words that
//      claim nothing of the first try (audit 2026-12-16, utxo-1);
//   Q. every ledger write reads storage again first: a write from a stale
//      copy, or one that crossed another window's write while reading,
//      keeps that window's entries; what is left, two windows writing in the
//      same moment, is on the public list of open risks (Q4);
//   R. the same for EVM (review 2026-12-11): a send window B records at the
//      nonce window A is reviewing refuses A's Confirm, which would replace
//      it at a 10 % higher fee; a same-nonce retry carries no gate;
//   S. a window whose ledger write storage refused still reads storage
//      before every decision and write, with its own unsaved changes put
//      back on top: it sees other windows' sends, and its next write that
//      lands keeps them; and its gate sees them whatever the clocks did, a
//      stamp storage refused being one no other window ever saw (S9 to S12,
//      review 2026-12-14);
//   T. a record is on the disk before its bytes go out: a write storage
//      refuses, or one dropped because the store locked meanwhile, refuses
//      the send with nothing sent; not in the store-locked mode, and not for
//      bytes already on record. Every form that broadcasts (UTXO, Solana
//      send, swap and stake, TRON send and stake) shows such a refusal as
//      "Not sent" (the UTXO form, for bytes it already handed out with no
//      clear answer: "Didn't send it again", claiming nothing of that try),
//      never on its failed screen (T6, T6b);
//   U. a swap's deposit (2026-12-08): its record is marked `swap` and held
//      like any payment; the mark survives every change to the record and a
//      retry that forgets to say it; the address it pays (the swap network's
//      of the hour) is never written to the send log, whatever the outcome,
//      while an ordinary send still records its own.
//   V. an answer that isn't the network's own (review 2026-12-24). Only one
//      that names this transaction is a yes, and only a refusal the network
//      itself words is a no: a gateway's JSON, a maintenance page sent as a
//      200, another transaction's id or a half answer is neither, so the
//      record stays, marked failed, the next send waits, and no screen says
//      "Sent" or "Nothing was sent". A lookup answered that way says nothing
//      of the transaction and ends no hold. And a clock put back: TRON's
//      attempts are dated now like the others' (V4), and a server that was
//      resting is asked again (V8). TRON is V1 to V4, Solana V5 to V8, the
//      Ethereum-type networks V9; Bitcoin, Dogecoin and Litecoin are E and I5g.
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}

const { unlockSecureStore, lockSecureStore } = await import('../src/lib/securestore.ts')
const ledger = await import('../src/lib/pending.ts')
const evm = await import('../src/lib/evm.ts')
const sol = await import('../src/lib/sol.ts')
// the pace the wallet keeps with TronGrid is check-amounts B12's; here it only made the suite wait
Object.assign((await import('../src/lib/tron.ts')).tronTuning, { gapMs: 0, countMs: 0 })
const solLib = await import('micro-sol-signer')
const { keccak256 } = await import('viem')
const { base58 } = await import('@scure/base')

/** what a Solana server answers a broadcast it took with: the id of those bytes, their first signature */
const sigOf = (signed) => base58.encode(Buffer.from(signed, 'base64').subarray(1, 65))

const MN = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
let failures = 0
const check = (name, cond, detail = '') => {
  if (!cond) failures++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const rejects = async (fn) => {
  try {
    await fn()
    return null
  } catch (e) {
    return e
  }
}

await unlockSecureStore(MN)
const BASE_SEPOLIA = evm.EVM_CHAINS['base-sepolia']
const CHAIN = BASE_SEPOLIA.chainId
const H = (n) => '0x' + n.toString(16).padStart(64, '0')
const clearLedger = async () => {
  for (const p of ledger.pendingEvm(CHAIN)) await ledger.dropPending(p)
  for (const p of ledger.pendingEvm(1)) await ledger.dropPending(p)
  for (const id of ['sol', 'sol-devnet']) for (const p of ledger.pendingSol(id)) await ledger.dropPending(p)
}

// ===========================================================================
console.log('--- A. decision rules ---')
{
  const rec = async (nonce, extra = {}) =>
    await ledger.recordPending({ kind: 'evm', chainId: CHAIN, nonce, hash: H(nonce), to: '0x000000000000000000000000000000000000dEaD', ts: Date.now(), ...extra })
  const stub = (status) => {
    const asked = []
    return { asked, fn: async (h) => (asked.push(h), typeof status === 'function' ? status(h) : status) }
  }

  await clearLedger(); await rec(5)
  let s = stub('pending'); let b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check('A1 EVM pending attempt blocks a new send', b?.reason === 'pending' && b.entry.nonce === 5)
  check('A1b …and stays recorded', ledger.pendingEvm(CHAIN).length === 1)

  s = stub('unreachable'); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check("A2 EVM 'unreachable' blocks (couldn't check is not safe)", b?.reason === 'unreachable' && ledger.pendingEvm(CHAIN).length === 1)

  s = stub(() => { throw new Error('boom') }); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check('A3 EVM lookup that throws blocks as unreachable', b?.reason === 'unreachable')

  s = stub('mined'); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check('A4 EVM mined attempt is dropped and allows the send', b === null && ledger.pendingEvm(CHAIN).length === 0)

  await rec(6); s = stub('unknown-to-network'); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check('A5 a fresh attempt the network claims never to have seen still blocks (a node that took it would show it)', b?.reason === 'pending' && ledger.pendingEvm(CHAIN).length === 1)
  await clearLedger(); await rec(6, { ts: Date.now() - ledger.EVM_UNKNOWN_GRACE_MS - 1 }); s = stub('unknown-to-network'); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check('A5b ...and is dropped once older than the grace period', b === null && ledger.pendingEvm(CHAIN).length === 0)

  await clearLedger(); await rec(7); s = stub('pending'); b = await ledger.evmInFlightBlock(CHAIN, 7, s.fn)
  check('A6 same-nonce retry is not blocked by the attempt it replaces (which stays recorded, and is checked for having mined)', b === null && s.asked.length === 1 && ledger.pendingEvm(CHAIN).length === 1)

  s = stub('pending'); b = await ledger.evmInFlightBlock(CHAIN, 8, s.fn)
  check('A7 a different nonce is still blocked by it', b?.entry.nonce === 7)

  await clearLedger(); await ledger.recordPending({ kind: 'evm', chainId: 1, nonce: 1, hash: H(1), to: '0x00', ts: Date.now() })
  s = stub('pending'); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check("A8 another chain's attempt does not block this chain", b === null && s.asked.length === 0)

  await clearLedger(); await rec(9, { ts: Date.now() - 25 * 3600 * 1000 })
  s = stub('pending'); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check('A9 EVM records expire after 24 h', b === null && s.asked.length === 0)

  await clearLedger(); await rec(10); await rec(10, { hash: H(1010) })
  check('A10 a second attempt at the same chain+nonce is recorded BESIDE the first (a retry never erases what it replaces)', ledger.pendingEvm(CHAIN).length === 2 && ledger.pendingEvm(CHAIN).map((p) => p.hash).sort().join() === [H(10), H(1010)].sort().join())
  await rec(10); check('A10b the same hash recorded twice is one entry', ledger.pendingEvm(CHAIN).length === 2)
  // one of them mined: the nonce is settled, both go, and a retry at that nonce is told so
  s = stub((h) => (h === H(10) ? 'mined' : 'unknown-to-network')); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check('A10c when either attempt at a nonce mined, every attempt at that nonce is dropped', b === null && ledger.pendingEvm(CHAIN).length === 0 && s.asked.length === 2)
  await clearLedger(); await rec(10); await rec(10, { hash: H(1010) })
  s = stub((h) => (h === H(10) ? 'mined' : 'unknown-to-network')); b = await ledger.evmInFlightBlock(CHAIN, 10, s.fn)
  check("A10d a same-nonce retry whose earlier attempt has mined is answered 'mined', not allowed", b?.reason === 'mined' && b.entry.hash === H(10) && ledger.pendingEvm(CHAIN).length === 0)
  // the retry B was refused by the node (underpriced, never in the pool) and the modal closed: A still blocks a NEW send
  await clearLedger(); await rec(10); await rec(10, { hash: H(1010) })
  s = stub('unknown-to-network'); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check("A10e both attempts 'unknown' right after the fact: still blocked (an honest node would show a tx it took)", b?.reason === 'pending' && ledger.pendingEvm(CHAIN).length === 2)
  await clearLedger(); await rec(10, { ts: Date.now() - ledger.EVM_UNKNOWN_GRACE_MS - 1 })
  s = stub('unknown-to-network'); b = await ledger.evmInFlightBlock(CHAIN, undefined, s.fn)
  check("A10f an 'unknown' attempt older than the grace period is forgotten", b === null && ledger.pendingEvm(CHAIN).length === 0)
  await clearLedger(); await rec(10, { maxFeePerGas: '1000', maxPriorityFeePerGas: '100' }); await rec(10, { hash: H(1010), maxFeePerGas: '1500', maxPriorityFeePerGas: '90' })
  const fl = ledger.evmReplacementFloor(CHAIN, 10)
  check('A10g a same-nonce retry must outbid the highest recorded attempt by 10 %', fl?.maxFeePerGas === 1650n && fl?.maxPriorityFeePerGas === 110n, JSON.stringify(fl, (_, v) => (typeof v === 'bigint' ? String(v) : v)))
  check('A10h no recorded attempt at a nonce → no floor', ledger.evmReplacementFloor(CHAIN, 11) === null)

  await clearLedger()
  const recSol = async (sig, ts = Date.now()) => await ledger.recordPending({ kind: 'sol', chainId: 'sol-devnet', signature: sig, ts })
  await recSol('sigA'); let sb = await ledger.solInFlightBlock('sol-devnet', async () => false)
  check('A11 Solana unseen signature blocks', sb?.reason === 'pending' && sb.entry.signature === 'sigA')
  sb = await ledger.solInFlightBlock('sol-devnet', async () => { throw new Error('rpc down') })
  check('A12 Solana lookup failure blocks (bounded by the 90 s TTL)', sb?.reason === 'unreachable' && ledger.pendingSol('sol-devnet').length === 1)
  sb = await ledger.solInFlightBlock('sol-devnet', async () => true)
  check('A13 Solana seen signature is dropped and allows the send', sb === null && ledger.pendingSol('sol-devnet').length === 0)
  await recSol('sigOld', Date.now() - 91_000)
  let askedOld = false; sb = await ledger.solInFlightBlock('sol-devnet', async () => ((askedOld = true), false))
  check('A14 Solana records without a recorded height expire after 90 s', sb === null && !askedOld)
  // audit M7: with a recorded last valid block height, the chain decides after 90 s
  const recSolH = async (sig, ts, lastValidBlockHeight) => await ledger.recordPending({ kind: 'sol', chainId: 'sol-devnet', signature: sig, ts, lastValidBlockHeight })
  await recSolH('sigH', Date.now() - 91_000, 1000)
  sb = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 999)
  check('A14b 90 s old but the chain has not passed its last valid height: still blocks', sb?.reason === 'pending')
  sb = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => { throw new Error('no height') })
  check('A14c ...and when the height cannot be asked, it still blocks', sb?.reason === 'pending')
  sb = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 1001)
  check('A14d once the chain is past its last valid height, it is dropped', sb === null && ledger.pendingSol('sol-devnet').length === 0)
  await recSolH('sigY', Date.now() - 30_000, 1000)
  sb = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 999)
  check('A14e younger than 90 s, its blockhash still valid: blocks', sb?.reason === 'pending')
  let askedHeight = false
  sb = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => ((askedHeight = true), 1001))
  check('A14e2 ...but once the chain is past its last valid height it can\'t land, however young: dropped (bug audit BM17; it held sends 90 s)', sb === null && askedHeight && ledger.pendingSol('sol-devnet').length === 0)
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  await recSolH('sigZ', Date.now() - ledger.SOL_TTL_HARD_MS - 1, 10 ** 9)
  check('A14f nothing is held past the hard limit, whatever the height', (await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 1)) === null)

  await rec(11); await new Promise((r) => setTimeout(r, 50))
  lockSecureStore()
  check('A15 locked: the ledger is not readable', ledger.pendingEvm(CHAIN).length === 0)
  await unlockSecureStore(MN)
  check('A16 unlock restores it from the encrypted store', ledger.pendingEvm(CHAIN).some((p) => p.nonce === 11))
  check('A17 …and it is ciphertext at rest', typeof store.get('kailah.sec.pending') === 'string' && !store.get('kailah.sec.pending').includes(H(11).slice(2, 20)))
  await clearLedger()

  // A18-A21: attempts recorded while the clock ran a week fast, the clock
  // since set right (audit 2026-12-16; UTXO's is D7). Their dates lie ahead
  // of the clock, and an age below zero held the next send until the clock
  // caught up: on Solana neither the hard limit nor the chain's height ended
  // the hold (a height read against a negative age looked like no block
  // height and was set aside); on EVM an attempt the network has never seen
  // stayed "younger" than its grace. The next check dates such an entry now.
  // The ledger as it stood is put back after (the stamps written here lie a
  // week ahead).
  {
    const sec = await import('../src/lib/securestore.ts')
    const kept = sec.secureGet('pending')
    const realNow = Date.now
    let offset = 0
    Date.now = () => realNow() + offset
    const WEEK = 7 * 24 * 3600_000
    const recordFast = async (p, ahead = WEEK) => {
      offset = ahead
      await ledger.recordPending({ ...p, ts: Date.now() })
      offset = 0
    }
    /** an entry as storage holds it */
    const stored = async (find) => {
      await sec.securePersisted('pending')
      await sec.refreshSecure('pending')
      return find()
    }
    const solEntry = (sig) => () => ledger.pendingSol('sol-devnet').find((p) => p.signature === sig)
    const evmEntry = (nonce) => () => ledger.pendingEvm(CHAIN).find((p) => p.nonce === nonce)
    const when = (p) => (p === undefined ? 'record gone' : Math.abs(p.ts - Date.now()) < 60_000 ? 'dated now' : `dated ${Math.round((p.ts - Date.now()) / 3600_000)} h ahead`)
    try {
      await recordFast({ kind: 'sol', chainId: 'sol-devnet', signature: 'fastH', lastValidBlockHeight: 1000 })
      const valid = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 999)
      const redated = await stored(solEntry('fastH'))
      const passed = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 1001)
      check('A18 Solana: an attempt recorded while the clock ran a week fast still holds while its blockhash is valid, and is dated now, on disk; once the chain is past its last valid height it holds no more (not a week on)',
        valid?.reason === 'pending' && Math.abs((redated?.ts ?? 0) - Date.now()) < 60_000 && passed === null && solEntry('fastH')() === undefined,
        `${valid?.reason ?? 'allowed'}, ${when(redated)}; past the height: ${passed?.reason ?? 'allowed'}`)

      await recordFast({ kind: 'sol', chainId: 'sol-devnet', signature: 'fastL', lastValidBlockHeight: 10 ** 9 })
      const lagging = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 1)
      offset = ledger.SOL_TTL_HARD_MS + 1_000
      const hard = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 1)
      offset = 0
      check('A19 ...and the hard limit holds again: with a height that never passes its own, five minutes on, not a week on, it holds no more',
        lagging?.reason === 'pending' && hard === null, `${lagging?.reason ?? 'allowed'}, then ${hard?.reason ?? 'allowed'}`)

      await recordFast({ kind: 'sol', chainId: 'sol-devnet', signature: 'fastN' })
      const n1 = await ledger.solInFlightBlock('sol-devnet', async () => false)
      offset = ledger.SOL_TTL_MS + 1_000
      const n2 = await ledger.solInFlightBlock('sol-devnet', async () => false)
      offset = 0
      check('A19b ...and one with no height on record holds 90 seconds, not a week', n1?.reason === 'pending' && n2 === null, `${n1?.reason ?? 'allowed'}, then ${n2?.reason ?? 'allowed'}`)

      await recordFast({ kind: 'sol', chainId: 'sol-devnet', signature: 'fastM', lastValidBlockHeight: 1000 }, 60_000)
      const m0 = (await stored(solEntry('fastM')))?.ts
      const minute = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 999)
      const m1 = (await stored(solEntry('fastM')))?.ts
      check('A20 control: a Solana attempt recorded a minute fast keeps its date, and holds as before', m0 !== undefined && m1 === m0 && minute?.reason === 'pending')
      await clearLedger()

      await recordFast({ kind: 'evm', chainId: CHAIN, nonce: 30, hash: H(30), to: '0x000000000000000000000000000000000000dEaD' })
      const unknown = await ledger.evmInFlightBlock(CHAIN, undefined, async () => 'unknown-to-network')
      const eRedated = await stored(evmEntry(30))
      offset = ledger.EVM_UNKNOWN_GRACE_MS + 1_000
      const graceOver = await ledger.evmInFlightBlock(CHAIN, undefined, async () => 'unknown-to-network')
      offset = 0
      check('A21 EVM: an attempt recorded while the clock ran a week fast, that the network has never seen, waits out its grace from now (ten minutes, not a week), its record dated now, on disk',
        unknown?.reason === 'pending' && Math.abs((eRedated?.ts ?? 0) - Date.now()) < 60_000 && graceOver === null && evmEntry(30)() === undefined,
        `${unknown?.reason ?? 'allowed'}, ${when(eRedated)}; after the grace: ${graceOver?.reason ?? 'allowed'}`)

      await clearLedger()
      await recordFast({ kind: 'evm', chainId: CHAIN, nonce: 31, hash: H(31), to: '0x000000000000000000000000000000000000dEaD' })
      offset = ledger.EVM_UNKNOWN_GRACE_MS + 1_000
      const waiting = await ledger.evmInFlightBlock(CHAIN, undefined, async () => 'pending')
      offset = 0
      check('A21b ...while one the network shows waiting still holds the next send, whatever its date', waiting?.reason === 'pending' && waiting.entry.nonce === 31)
      await clearLedger()

      await recordFast({ kind: 'evm', chainId: CHAIN, nonce: 32, hash: H(32), to: '0x000000000000000000000000000000000000dEaD' }, 60_000)
      const e0 = (await stored(evmEntry(32)))?.ts
      await ledger.evmInFlightBlock(CHAIN, undefined, async () => 'unknown-to-network')
      const e1 = (await stored(evmEntry(32)))?.ts
      check('A21c control: an EVM attempt recorded a minute fast keeps its date', e0 !== undefined && e1 === e0)
    } finally {
      offset = 0
      await clearLedger()
      Date.now = realNow
      sec.secureSet('pending', Array.isArray(kept) ? kept : [])
      await sec.securePersisted('pending')
    }
  }
}

// ===========================================================================
// Mock JSON-RPC network for EVM (viem) and Solana. `net` decides answers.
const net = { down: false, evm: {}, sol: {}, send: 'ok' }
const SOL_ERR = { processed: 'Transaction simulation failed: This transaction has already been processed', expired: 'Transaction simulation failed: Blockhash not found', other: 'Node is behind by 12 slots', rent: 'Transaction simulation failed: Transaction results in an account (1) with insufficient funds for rent', slippage: 'Transaction simulation failed: Error processing Instruction 3: custom program error: 0x1771' }
const TX = (hash) => ({
  hash, nonce: '0x7', blockHash: null, blockNumber: null, transactionIndex: null,
  from: '0x9858effd232b4033e47d90003d41ec34ecaeda94', to: '0x000000000000000000000000000000000000dead',
  value: '0x1', gas: '0x5208', maxFeePerGas: '0x1', maxPriorityFeePerGas: '0x1', gasPrice: '0x1',
  input: '0x', type: '0x2', chainId: '0x14a34', v: '0x0', r: '0x1', s: '0x1', yParity: '0x0', accessList: [],
})
const RECEIPT = (hash) => ({
  transactionHash: hash, transactionIndex: '0x0', blockHash: '0x' + '11'.repeat(32), blockNumber: '0x10',
  from: '0x9858effd232b4033e47d90003d41ec34ecaeda94', to: '0x000000000000000000000000000000000000dead',
  cumulativeGasUsed: '0x5208', gasUsed: '0x5208', effectiveGasPrice: '0x1', contractAddress: null,
  logs: [], logsBloom: '0x' + '00'.repeat(256), status: '0x1', type: '0x2',
})
const BLOCK = { number: '0x10', hash: '0x' + '22'.repeat(32), parentHash: '0x' + '33'.repeat(32), baseFeePerGas: '0x1',
  timestamp: '0x1', gasLimit: '0x1c9c380', gasUsed: '0x0', difficulty: '0x0', transactions: [], logsBloom: '0x' + '00'.repeat(256),
  miner: '0x0000000000000000000000000000000000000000', extraData: '0x', nonce: '0x0000000000000000', sha3Uncles: '0x' + '44'.repeat(32),
  size: '0x1', stateRoot: '0x' + '55'.repeat(32), receiptsRoot: '0x' + '66'.repeat(32), transactionsRoot: '0x' + '77'.repeat(32), uncles: [] }
const reply = (id, payload) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', id, ...payload }), { status: 200, headers: { 'content-type': 'application/json' } })
globalThis.fetch = async (_url, init) => {
  if (net.down) throw new TypeError('fetch failed')
  const req = JSON.parse(init.body)
  const { id, method, params } = req
  const e = net.evm, s = net.sol
  switch (method) {
    case 'eth_getTransactionByHash': {
      if (e.tx === 'neterr') throw new TypeError('fetch failed')
      if (e.tx === 'rpcerr') return reply(id, { error: { code: -32000, message: 'header not found' } })
      const st = e.byHash?.[params[0]] // 'pending' | 'mined' | undefined
      const present = st !== undefined ? st !== 'unknown' : e.tx === 'present'
      return reply(id, { result: present ? TX(params[0]) : null })
    }
    case 'eth_getTransactionReceipt': {
      if (e.receipt === 'neterr') throw new TypeError('fetch failed')
      const st = e.byHash?.[params[0]]
      const present = st !== undefined ? st === 'mined' : e.receipt === 'present'
      return reply(id, { result: present ? { ...RECEIPT(params[0]), status: e.reverted?.includes(params[0]) ? '0x0' : '0x1' } : null })
    }
    case 'eth_sendRawTransaction':
      if (net.send === 'neterr') throw new TypeError('fetch failed')
      if (net.send === 'rejected') return reply(id, { error: { code: -32000, message: 'insufficient funds for gas * price + value' } })
      if (net.send === 'known') return reply(id, { error: { code: -32000, message: 'already known' } })
      if (net.send === 'nonce-low') return reply(id, { error: { code: -32000, message: 'nonce too low: next nonce 8, tx nonce 7' } })
      return reply(id, { result: keccak256(params[0]) })
    case 'eth_getBalance': return reply(id, { result: '0xde0b6b3a7640000' })
    case 'eth_call': return reply(id, { result: '0x' + '0'.repeat(64) })
    case 'eth_getBlockByNumber': return reply(id, { result: BLOCK })
    case 'eth_maxPriorityFeePerGas': return reply(id, { result: '0x1' })
    // 'latest' counts mined transactions only; unset, nothing has mined
    case 'eth_getTransactionCount': return reply(id, { result: params[1] === 'latest' ? (e.latestNonce ?? '0x0') : (e.nonce ?? '0x8') })
    case 'eth_getCode': return reply(id, { result: '0x' })
    case 'eth_chainId': return reply(id, { result: '0x14a34' })
    case 'sendTransaction':
      if (s.send === 'neterr') throw new TypeError('fetch failed')
      if (s.send && s.send !== 'ok') return reply(id, { error: { code: -32002, message: SOL_ERR[s.send] } })
      return reply(id, { result: s.sig ?? sigOf(params[0]) })
    case 'getBlockHeight': return reply(id, { result: s.height ?? 1 })
    case 'getEpochInfo': return reply(id, { result: { blockHeight: s.height ?? 1, absoluteSlot: (s.height ?? 1) + 22_000_000, epoch: s.epoch ?? 500 } })
    case 'getMultipleAccounts': return reply(id, { result: { context: { slot: 1 }, value: params[0].map((_, i) => s.stakeAccounts?.[i] ?? null) } })
    case 'getBalance': return reply(id, { result: { context: { slot: 1 }, value: 1_000_000_000 } })
    case 'getLatestBlockhash': return reply(id, { result: { context: { slot: 1 }, value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 777 } } })
    case 'getMinimumBalanceForRentExemption': return reply(id, { result: s.rentFor?.[params[0]] ?? 890880 })
    case 'getAccountInfo': return reply(id, { result: { context: { slot: 1 }, value: s.accounts?.[params[0]] ?? s.account ?? null } })
    case 'getSignatureStatuses':
      if (s.status === 'neterr') throw new TypeError('fetch failed')
      return reply(id, { result: { context: { slot: 1 }, value: [s.status === 'seen' || s.status === 'seen-failed' ? { slot: 1, confirmations: null, err: s.status === 'seen-failed' ? { InstructionError: [0, { Custom: 1 }] } : null, confirmationStatus: 'confirmed' } : null] } })
    default:
      return reply(id, { error: { code: -32601, message: `mock: no ${method}` } })
  }
}

// ===========================================================================
console.log('--- B. EVM network lookup classification ---')
{
  const st = (tx, receipt) => ((net.evm = { tx, receipt }), evm.evmAttemptStatus(BASE_SEPOLIA, H(42)))
  check("B1 tx not found -> 'unknown-to-network'", (await st('missing', 'missing')) === 'unknown-to-network')
  check("B2 tx found, no receipt -> 'pending'", (await st('present', 'missing')) === 'pending')
  check("B3 tx found, receipt found -> 'mined'", (await st('present', 'present')) === 'mined')
  check("B4 network failure on the tx lookup -> 'unreachable' (old code read this as never-seen and dropped the guard)", (await st('neterr', 'missing')) === 'unreachable')
  check("B5 RPC error response -> 'unreachable'", (await st('rpcerr', 'missing')) === 'unreachable')
  check("B6 network failure on the receipt lookup -> 'unreachable'", (await st('present', 'neterr')) === 'unreachable')
}

// ===========================================================================
console.log('--- C. wiring: record before broadcast, prepare consults the ledger ---')
{
  await clearLedger()
  const key = evm.deriveEvmKey(MN)
  const request = { to: '0x000000000000000000000000000000000000dEaD', value: 1n, data: undefined, gas: 21000n,
    maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, nonce: 7, chainId: CHAIN }
  const prepared = { chain: BASE_SEPOLIA, asset: 'gas', to: request.to, amount: 1n, feeWei: 21000n, request }
  net.down = true
  const err = await rejects(() => evm.broadcastEvmSend(key, prepared))
  net.down = false
  const expectHash = keccak256(await key.account.signTransaction({ type: 'eip1559', ...request }))
  const rec = ledger.pendingEvm(CHAIN)
  check('C1 EVM broadcast that dies mid-flight still left a record', err !== null && rec.length === 1 && rec[0].nonce === 7)
  check('C2 …keyed by the hash of the exact signed bytes', rec[0]?.hash === expectHash)

  const send = () => evm.prepareEvmSend({ chain: BASE_SEPOLIA, key, to: '0x1111111111111111111111111111111111111111', amount: 1000n, asset: 'gas' })
  net.evm = { tx: 'present', receipt: 'missing' }
  let e2 = await rejects(send)
  check('C3 prepareEvmSend refuses while that attempt is in the mempool, and says it is waiting (no "ten minutes"; bug audit BM15)', e2 instanceof evm.EvmSendWaiting && e2.entry.nonce === 7 && /still waiting to be confirmed/.test(e2.message) && !/ten minutes/.test(e2.message), e2?.message?.slice(0, 70))
  net.evm = { tx: 'neterr', receipt: 'missing' }
  e2 = await rejects(send)
  check("C4 prepareEvmSend refuses when it can't check", /Couldn't check/.test(e2?.message ?? ''), e2?.message?.slice(0, 70))
  e2 = await rejects(() => evm.prepareEvmSend({ chain: BASE_SEPOLIA, key, to: '0x1111111111111111111111111111111111111111', amount: 1000n, asset: 'gas', reuseNonce: 7 }))
  check('C5 …but allows the same-nonce retry that replaces it', e2 === null, e2?.message)
  net.evm = { tx: 'present', receipt: 'present' }
  e2 = await rejects(send)
  check("C6 once the failed attempt has mined, a new send is told it went through (bug audit BH1), not silently allowed",
    e2 instanceof ledger.EarlierSendLanded && /went through after all/.test(e2.message) && ledger.pendingEvm(CHAIN).length === 1, e2?.message?.slice(0, 70))
  await ledger.dismissLanded(e2.entry)
  e2 = await rejects(send)
  check('C6b ...and once the user says send again anyway, the record is gone and sending works', e2 === null && ledger.pendingEvm(CHAIN).length === 0, e2?.message)

  // Solana: same two properties through the real broadcast + prepare guard.
  await clearLedger()
  const skey = sol.deriveSolKey(MN)
  const devnet = sol.SOL_CHAINS['sol-devnet']
  const ix = solLib.sys.transferSol({ source: skey.address, destination: '11111111111111111111111111111112', amount: 1n })
  const unsigned = solLib.createTx(skey.address, [ix], '11111111111111111111111111111111')
  net.down = true
  const serr = await rejects(() => sol.broadcastSolSend(skey, { chain: devnet, asset: 'sol', to: '11111111111111111111111111111112', amount: 1n, feeLamports: 5000n, rentLamports: 0n, unsigned, blockhash: '11111111111111111111111111111111' }))
  net.down = false
  const srec = ledger.pendingSol('sol-devnet')
  check('C7 Solana broadcast that dies mid-flight still left a record', serr instanceof sol.SolBroadcastError && srec.length === 1)
  check('C8 …keyed by the signature the error carries', srec[0]?.signature === serr?.signature)
  net.sol = { status: 'unseen' }
  let se = await rejects(() => sol.assertNoSolInFlight(devnet))
  check('C9 Solana prepare refuses while the attempt is unseen', /may still go through/.test(se?.message ?? ''), se?.message?.slice(0, 60))
  net.sol = { status: 'neterr' }
  se = await rejects(() => sol.assertNoSolInFlight(devnet))
  check("C10 Solana prepare refuses when it can't check (old code allowed the send)", /Couldn't check/.test(se?.message ?? ''), se?.message?.slice(0, 60))
  net.sol = { status: 'seen' }
  se = await rejects(() => sol.assertNoSolInFlight(devnet))
  check('C11 once the failed attempt is seen, the next prepare says it went through (bug audit BH1)',
    se instanceof ledger.EarlierSendLanded && ledger.pendingSol('sol-devnet').length === 1, se?.message?.slice(0, 70))
  await ledger.dismissLanded(se.entry)
  se = await rejects(() => sol.assertNoSolInFlight(devnet))
  check('C11b ...dismissed, the record is gone and sending works again', se === null && ledger.pendingSol('sol-devnet').length === 0, se?.message)
}

console.log('--- C2. the same-nonce retry, end to end (audit H1/M2/M3) ---')
{
  const { deriveEvmKey, prepareEvmSend, broadcastEvmSend, EVM_CHAINS } = evm
  const CH = EVM_CHAINS['base-sepolia']
  const key = deriveEvmKey(MN)
  const to = '0x000000000000000000000000000000000000dEaD'
  const clear = async () => { for (const p of ledger.pendingEvm(CH.chainId)) await ledger.dropPending(p) }
  const prep = (extra = {}) => prepareEvmSend({ chain: CH, key, to, amount: 1000n, asset: 'gas', ...extra })
  // A: accepted by a node but the answer never arrives
  await clear(); net.evm = { byHash: {}, nonce: '0x7' }; net.send = 'neterr'
  const A = await prep()
  check('C2.1 A prepares at the pending nonce', A.request.nonce === 7)
  const eA = await rejects(() => broadcastEvmSend(key, A))
  const hashA = ledger.pendingEvm(CH.chainId)[0]?.hash
  check('C2.2 A\'s broadcast fails with a network error and A stays recorded with its fees', eA !== null && ledger.pendingEvm(CH.chainId).length === 1 && BigInt(ledger.pendingEvm(CH.chainId)[0].maxFeePerGas) === A.request.maxFeePerGas)
  // B: the modal's same-nonce retry; the node holds A silently
  net.evm = { byHash: { [hashA]: 'pending' }, nonce: '0x8' }
  const B = await prep({ reuseNonce: 7 })
  check('C2.3 B re-signs at nonce 7 and outbids A by at least 10 %', B.request.nonce === 7 && B.request.maxFeePerGas >= (A.request.maxFeePerGas * 11n + 9n) / 10n && B.request.maxPriorityFeePerGas >= (A.request.maxPriorityFeePerGas * 11n + 9n) / 10n)
  net.send = 'neterr'
  await rejects(() => broadcastEvmSend(key, B))
  const hashes = ledger.pendingEvm(CH.chainId).map((p) => p.hash)
  check('C2.4 after B, BOTH attempts are on record', hashes.length === 2 && hashes.includes(hashA))
  // the modal is closed; A is in the pool: a new send must wait
  net.evm = { byHash: { [hashA]: 'pending' }, nonce: '0x8' }
  const eC = await rejects(() => prep())
  check('C2.5 a new send is refused while A is still in the mempool', eC instanceof evm.EvmSendWaiting, eC?.message?.slice(0, 60))
  // BM15: from there the form can replace it — the same nonce at a higher fee
  const R = await prep({ reuseNonce: eC?.entry?.nonce }).catch((x) => x)
  const floor = ledger.evmReplacementFloor(CH.chainId, 7)
  check('C2.5b "Replace it": the waiting send\'s nonce, outbidding every attempt on record by at least 10 % (BM15)',
    R?.request?.nonce === 7 && floor !== null && R.request.maxFeePerGas >= floor.maxFeePerGas && R.request.maxPriorityFeePerGas >= floor.maxPriorityFeePerGas, R?.message ?? `nonce ${R?.request?.nonce}`)
  // the node now hides A and B: too young to forget → still refused
  net.evm = { byHash: {}, nonce: '0x8' }
  const eC2 = await rejects(() => prep())
  check("C2.6 ...and while the node claims it never saw either (younger than the grace period)", eC2 instanceof evm.EvmSendWaiting, eC2?.message?.slice(0, 60))
  // A mines: the nonce is settled. A's broadcast had failed, so a new send is
  // first told that it went through (bug audit BH1); sent anyway, it takes 8
  net.evm = { byHash: { [hashA]: 'mined' }, nonce: '0x8' }
  const eL = await rejects(() => prep())
  check('C2.7 once A (whose broadcast failed) has mined, a new send is told it went through', eL instanceof ledger.EarlierSendLanded && eL.entry.hash === hashA, eL?.message?.slice(0, 60))
  await ledger.dismissLanded(eL.entry)
  const C = await prep()
  check('C2.7b dismissed: every attempt at nonce 7 is dropped and the next send takes nonce 8', C.request.nonce === 8 && ledger.pendingEvm(CH.chainId).length === 0)
  // the retry when A has already mined: told so, nothing re-sent
  await clear(); net.evm = { byHash: {}, nonce: '0x7' }; net.send = 'neterr'
  const A2 = await prep(); await rejects(() => broadcastEvmSend(key, A2))
  const hA2 = ledger.pendingEvm(CH.chainId)[0].hash
  net.evm = { byHash: { [hA2]: 'mined' }, nonce: '0x8' }
  const eR = await rejects(() => prep({ reuseNonce: 7 }))
  check("C2.8 a retry whose first attempt has mined is told 'it went through' and prepares nothing", /went through after all/.test(eR?.message ?? ''), eR?.message?.slice(0, 60))
  // a definite rejection by the node drops the record at once; 'already known' keeps it
  await clear(); net.evm = { byHash: {}, nonce: '0x7' }; net.send = 'rejected'
  const A3 = await prep(); await rejects(() => broadcastEvmSend(key, A3))
  check('C2.9 a node that answered with a rejection never took the tx: the record is dropped', ledger.pendingEvm(CH.chainId).length === 0)
  net.send = 'known'
  const A4 = await prep(); await rejects(() => broadcastEvmSend(key, A4))
  check("C2.10 'already known' means it IS in the pool: the record stays", ledger.pendingEvm(CH.chainId).length === 1)
  // BM14: a retry at a nonce the chain has already used (not by an attempt
  // on record) is refused before signing, and the records stay
  await clear(); net.evm = { byHash: {}, nonce: '0x7' }; net.send = 'neterr'
  const A5 = await prep(); await rejects(() => broadcastEvmSend(key, A5))
  net.evm = { byHash: {}, nonce: '0x8', latestNonce: '0x8' }
  const eU = await rejects(() => prep({ reuseNonce: 7 }))
  check('C2.10b a retry at a nonce the chain has already used is told so, prepares nothing, and keeps the record (BM14)',
    eU instanceof evm.EvmNonceSettled && /already been used/.test(eU.message) && ledger.pendingEvm(CH.chainId).length === 1, eU?.message?.slice(0, 70))
  net.evm = { byHash: { [ledger.pendingEvm(CH.chainId)[0].hash]: 'pending' }, nonce: '0x8', latestNonce: '0x7' }
  const B5 = await prep({ reuseNonce: 7 }).catch((x) => x)
  check('C2.10c ...while a nonce the chain has not used yet is still retried at the same nonce', B5?.request?.nonce === 7, B5?.message)
  // "Replace it", then the waiting send mines while the review is open:
  // every node refuses the replacement "nonce too low". That refusal took
  // nothing, and the form keeps the nonce, so its next try says the first
  // send went through. Clearing the nonce there (12aefe0) let the next try
  // prepare a fresh one and pay twice (review 2026-10-28).
  await clear(); net.evm = { byHash: {}, nonce: '0x7' }; net.send = 'ok'
  const W = await prep(); await broadcastEvmSend(key, W)
  const hW = ledger.pendingEvm(CH.chainId)[0]?.hash
  net.evm = { byHash: { [hW]: 'pending' }, nonce: '0x8' }
  const eW = await rejects(() => prep())
  const RW = await prep({ reuseNonce: eW?.entry?.nonce })
  net.evm = { byHash: { [hW]: 'mined' }, nonce: '0x8', latestNonce: '0x8' }; net.send = 'nonce-low'
  const eN = await rejects(() => broadcastEvmSend(key, RW))
  check('C2.10d a replacement refused "nonce too low" is a definite refusal: its own record goes, the waiting send\'s stays',
    eN instanceof evm.EvmBroadcastError && eN.definite && ledger.pendingEvm(CH.chainId).map((p) => p.hash).join() === hW)
  const eAgain = await rejects(() => prep({ reuseNonce: 7 }))
  check('C2.10e ...and the retry the form keeps (same nonce) says the waiting send went through, preparing nothing',
    eAgain instanceof evm.EvmNonceSettled && /went through after all/.test(eAgain.message), eAgain?.message?.slice(0, 70))
  {
    const { readFileSync } = await import('node:fs')
    const modal = readFileSync(new URL('../src/components/EvmSendModal.tsx', import.meta.url), 'utf8')
    const onFail = /broadcastEvmSend\(evmKey, prepared\)[\s\S]*?\.catch\(\(e\) => \{([\s\S]*?)\n {6}\}\)/.exec(modal)?.[1] ?? ''
    check('C2.10f the send form never drops its retry nonce when a broadcast fails (that let a "nonce too low" retry pay twice)',
      /setRetryNonce\(prepared\.request\.nonce\)/.test(onFail) && !/setRetryNonce\(null\)/.test(onFail))
  }
  await clear(); net.send = 'ok'; net.evm = { byHash: {}, nonce: '0x7' }
  // M3: tokens to the token contract, the zero address, or a contract
  const eT = await rejects(() => prepareEvmSend({ chain: CH, key, to: CH.token.address, amount: 1n, asset: 'token' }))
  check("C2.11 USDC to the USDC contract itself is refused", /token's own contract/.test(eT?.message ?? ''), eT?.message?.slice(0, 60))
  const eZ = await rejects(() => prepareEvmSend({ chain: CH, key, to: '0x0000000000000000000000000000000000000000', amount: 1n, asset: 'token' }))
  check('C2.12 USDC to the zero address is refused', /zero address/.test(eZ?.message ?? ''), eZ?.message?.slice(0, 60))
  const native = await prep()
  check('C2.13 an ordinary recipient is not flagged as a contract', native.recipientIsContract === false)
}

console.log('--- F. TRON entries and wiring (audit H2) ---')
{
  const tron = await import('../src/lib/tron.ts')
  const CH = tron.TRON_CHAINS['tron-nile']
  const clearTron = async () => { for (const p of ledger.pendingTron(CH.id)) await ledger.dropPending(p) }
  await clearTron()
  const TX = 'f'.repeat(64)
  await ledger.recordPending({ kind: 'tron', chainId: CH.id, txid: TX, to: 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', expiration: Date.now() + 60_000, ts: Date.now() })
  const b1 = await ledger.tronInFlightBlock(CH.id, async () => false)
  check('F1 an unseen attempt blocks until its expiration', b1?.reason === 'pending' && b1.entry.txid === TX)
  const b2 = await ledger.tronInFlightBlock(CH.id, async () => { throw new Error('down') })
  check('F2 a failed lookup blocks (unreachable)', b2?.reason === 'unreachable')
  const b3 = await ledger.tronInFlightBlock(CH.id, async () => true)
  check('F3 once the node knows it, the entry is dropped', b3 === null && ledger.pendingTron(CH.id).length === 0)
  await ledger.recordPending({ kind: 'tron', chainId: CH.id, txid: 'e'.repeat(64), to: 'x', expiration: Date.now() - 1, ts: Date.now() - 70_000 })
  check('F4 an attempt past its own expiration no longer blocks', (await ledger.tronInFlightBlock(CH.id, async () => false)) === null)

  // wiring through the real tron.ts with a mock node
  const realFetch = globalThis.fetch
  const node = { seen: false, broadcast: 'ok', calls: [] }
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    node.calls.push(path)
    if (node.broadcast === 'neterr' && path.endsWith('/broadcasttransaction')) throw new TypeError('fetch failed')
    const body = (() => {
      if (path.endsWith('/gettransactionbyid')) return node.seen ? { txID: JSON.parse(init.body).value } : {}
      if (path.endsWith('/broadcasttransaction')) {
        // java-tron's api.proto Return.response_code is DUP_TRANSACTION_ERROR;
        // this mock said DUP_TRANSACTION, the name the wallet wrongly checked
        if (node.broadcast === 'dup') return { result: false, code: 'DUP_TRANSACTION_ERROR', message: Buffer.from('Transaction already exists').toString('hex') }
        if (node.broadcast === 'rejected') return { result: false, code: 'SIGERROR', message: Buffer.from('validate signature error').toString('hex') }
        return { result: true }
      }
      return {}
    })()
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const key = tron.deriveTronKey(MN, true)
  const prepared = { chain: CH, asset: 'trx', to: 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', amount: 1n, estimatedFeeSun: 0n, feeLimitSun: 0n, createsAccount: false,
    rawDataHex: '0a02aabb', rawData: {}, txID: 'd'.repeat(64), expiration: Date.now() + 60_000 }
  await clearTron(); node.broadcast = 'neterr'
  const e1 = await rejects(() => tron.broadcastTronSend(key, prepared))
  check('F5 a broadcast whose answer never arrives keeps its record', e1 !== null && ledger.pendingTron(CH.id).length === 1 && ledger.pendingTron(CH.id)[0].txid === prepared.txID)
  node.seen = false
  const e2 = await rejects(() => tron.prepareTronSend(CH, key, 'trx', 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', 1n))
  check('F6 prepareTronSend refuses while that attempt is unseen and unexpired', /may still go through/.test(e2?.message ?? ''), e2?.message?.slice(0, 60))
  node.seen = true
  node.calls.length = 0
  const e3 = await rejects(() => tron.prepareTronSend(CH, key, 'trx', 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', 1n))
  check('F7 once the node reports the failed attempt, the next prepare says it went through instead of building a second payment (bug audit BH1; this used to pass silently)',
    e3 instanceof ledger.EarlierSendLanded && ledger.pendingTron(CH.id).length === 1 && node.calls[0].endsWith('/gettransactionbyid'), e3?.message?.slice(0, 60))
  await ledger.dismissLanded(e3.entry)
  const e3b = await rejects(() => tron.prepareTronSend(CH, key, 'trx', 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', 1n))
  check('F7b dismissed: the next prepare gets past the ledger (and fails later on the mock, not on the guard)', !(e3b instanceof ledger.EarlierSendLanded) && !/may still go through/.test(e3b?.message ?? '') && ledger.pendingTron(CH.id).length === 0)
  await clearTron(); node.broadcast = 'dup'
  const dup = await tron.broadcastTronSend(key, prepared).catch((e) => e)
  check('F8 DUP_TRANSACTION_ERROR, java-tron\'s "the node already holds it", counts as success (review 2026-10-28: the code name was wrong)', dup === prepared.txID)
  await clearTron(); node.broadcast = 'rejected'
  const e4 = await rejects(() => tron.broadcastTronSend(key, prepared))
  check('F9 a node that answered with a rejection never took it: the record is dropped', e4 !== null && ledger.pendingTron(CH.id).length === 0)
  const { sentToAddresses } = await import('../src/lib/sentlog.ts')
  await clearTron(); node.broadcast = 'rejected'
  await rejects(() => tron.broadcastTronSend(key, { ...prepared, to: 'TRmZH7sn1PkHk5zW4fk2AEzywkE4PTbFmh', txID: 'e'.repeat(64) }))
  check('F9b ...nor does its recipient become trusted in the send log (bug audit 2026-10-27, BL19)', !sentToAddresses(CH.id).includes('TRmZH7sn1PkHk5zW4fk2AEzywkE4PTbFmh') && sentToAddresses(CH.id).includes(prepared.to))
  await clearTron(); node.broadcast = 'ok'
  await tron.broadcastTronSend(key, prepared)
  check('F10 a successful broadcast stays recorded until the node reports it', ledger.pendingTron(CH.id).length === 1)
  await clearTron()
  key.zero()
  globalThis.fetch = realFetch
}

console.log('--- G. Solana: re-sending the same bytes (audit M7) ---')
{
  const devnet = sol.SOL_CHAINS['sol-devnet']
  net.sol = { send: 'ok', sig: 'sigA' }
  check('G1 a resend the node accepts returns the same signature', (await sol.rebroadcastSol(devnet, 'sigA', 'AAAA')) === 'sigA')
  net.sol = { send: 'processed' }
  check('G2 "already processed" means the first try landed: success, same signature', (await sol.rebroadcastSol(devnet, 'sigA', 'AAAA')) === 'sigA')
  net.sol = { send: 'expired' }
  const ex = await rejects(() => sol.rebroadcastSol(devnet, 'sigA', 'AAAA'))
  check('G3 an expired blockhash is reported as expired (safe to start over)', ex instanceof sol.SolExpiredError)
  net.sol = { send: 'other' }
  const oe = await rejects(() => sol.rebroadcastSol(devnet, 'sigA', 'AAAA'))
  check('G4 any other failure keeps the signed bytes for another resend', oe instanceof sol.SolBroadcastError && oe.signed === 'AAAA' && oe.signature === 'sigA')
  net.sol = { send: 'neterr' }
  const ne = await rejects(() => sol.rebroadcastSol(devnet, 'sigA', 'AAAA'))
  check('G5 a network failure too', ne instanceof sol.SolBroadcastError && ne.signed === 'AAAA')
  // the broadcast error carries the signed bytes, and the record carries the height
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  const skey = sol.deriveSolKey(MN, 0, true)
  const unsigned = solLib.createTx(skey.address, [solLib.sys.transferSol({ source: skey.address, destination: '11111111111111111111111111111112', amount: 1n })], '11111111111111111111111111111111')
  net.sol = { send: 'neterr' }
  const be = await rejects(() => sol.broadcastSolSend(skey, { chain: devnet, asset: 'sol', to: '11111111111111111111111111111112', lastValidBlockHeight: 4242, amount: 1n, feeLamports: 5000n, rentLamports: 0n, unsigned, blockhash: '11111111111111111111111111111111' }))
  check('G6 a failed broadcast hands back the signed bytes and records the last valid height', be instanceof sol.SolBroadcastError && typeof be.signed === 'string' && be.signed.length > 0 && ledger.pendingSol('sol-devnet')[0]?.lastValidBlockHeight === 4242)
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  skey.zero()
  net.sol = {}
}

console.log('--- H. Solana Pay extras and the destination check (audit L11/L14) ---')
{
  const devnet = sol.SOL_CHAINS['sol-devnet']
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  const skey = sol.deriveSolKey(MN, 0, true)
  const TO = '11111111111111111111111111111112'
  const R1 = 'Hh8QwFUA6MtVu1qAoq12ucvFHNwCcVTV7hpWjeY1Hztb'
  net.sol = {}
  const p1 = await sol.prepareSolSend({ chain: devnet, key: skey, asset: 'sol', to: TO, amount: 1_000_000n, reference: [R1], memo: 'Order 42' })
  const raw = solLib.TransactionRaw.decode(Uint8Array.from(atob(p1.unsigned), (c) => c.charCodeAt(0)))
  const keys = raw.msg.data.keys
  const ixs = raw.msg.data.instructions
  const memo = ixs[0], transfer = ixs[1]
  check('H1 the transfer carries the reference as an extra read-only account', transfer !== undefined && transfer.keys.map((k) => keys[k]).includes(R1) && !raw.msg.data.header.requiredSignatures !== undefined && keys.indexOf(R1) >= raw.msg.data.header.requiredSignatures)
  check('H2 the memo instruction comes immediately BEFORE the transfer, signed by the payer (Solana Pay; bug audit 2026-10-27, BM19)', ixs.length === 2 && memo !== undefined && keys[memo.programIdx] === sol.MEMO_PROGRAM && new TextDecoder().decode(memo.data) === 'Order 42' && memo.keys.map((k) => keys[k]).includes(skey.address) && keys[transfer.programIdx] === solLib.SYS_PROGRAM)
  check('H3 the prepared send reports them for the review', p1.reference.join() === R1 && p1.memo === 'Order 42' && p1.lastValidBlockHeight === 777)
  const p2 = await sol.prepareSolSend({ chain: devnet, key: skey, asset: 'sol', to: TO, amount: 1_000_000n })
  const raw2 = solLib.TransactionRaw.decode(Uint8Array.from(atob(p2.unsigned), (c) => c.charCodeAt(0)))
  check('H4 without extras the transaction is the plain transfer', raw2.msg.data.instructions.length === 1 && p2.memo === null && p2.reference.length === 0)
  net.sol = { account: { owner: solLib.TOKEN_PROGRAM, lamports: 2039280, data: ['', 'base64'], executable: false, rentEpoch: 0 } }
  const e1 = await rejects(() => sol.prepareSolSend({ chain: devnet, key: skey, asset: 'sol', to: TO, amount: 1_000_000n }))
  check('H5 SOL to a token account is refused (the USDC path already did this)', /token account, not a wallet/.test(e1?.message ?? ''), e1?.message?.slice(0, 60))
  net.sol = { account: { owner: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', lamports: 1, data: ['', 'base64'], executable: false, rentEpoch: 0 } }
  const e2 = await rejects(() => sol.prepareSolSend({ chain: devnet, key: skey, asset: 'sol', to: TO, amount: 1_000_000n }))
  check("H6 SOL to a program's account is refused", /belongs to a program/.test(e2?.message ?? ''), e2?.message?.slice(0, 60))
  net.sol = {}
  const e3 = await rejects(() => sol.prepareSolSend({ chain: devnet, key: skey, asset: 'sol', to: TO, amount: 1_000_000n, memo: 'x'.repeat(300) }))
  check('H7 an oversized memo is refused at prepare too', /memo/.test(e3?.message ?? ''))
  // USDC to a first-time holder: [open their token account, memo, transfer]
  const tokenData = new Uint8Array(165)
  tokenData.set([0x40, 0x42, 0x0f], 64) // 1 USDC
  const tokenAccount = { owner: solLib.TOKEN_PROGRAM, lamports: 2039280, data: [btoa(String.fromCharCode(...tokenData)), 'base64'], executable: false, rentEpoch: 0 }
  net.sol = { accounts: { [sol.solUsdcAta(devnet, skey.address)]: tokenAccount } }
  const pu = await sol.prepareSolSend({ chain: devnet, key: skey, asset: 'usdc', to: TO, amount: 1000n, reference: [R1], memo: 'Order 42' }).catch((e) => e)
  const rawU = pu?.unsigned !== undefined ? solLib.TransactionRaw.decode(Uint8Array.from(atob(pu.unsigned), (c) => c.charCodeAt(0))) : null
  const keysU = rawU?.msg.data.keys ?? []
  const progs = (rawU?.msg.data.instructions ?? []).map((ix) => keysU[ix.programIdx])
  const tU = rawU?.msg.data.instructions[2]
  check('H8 a USDC payment: open the account, then the memo, then the transfer (with the reference)', progs.join() === [solLib.ASSOCIATED_TOKEN_PROGRAM, sol.MEMO_PROGRAM, solLib.TOKEN_PROGRAM].join() && tU?.keys.map((k) => keysU[k]).includes(R1), progs.join() || pu?.message)
  // Audit 2026-12-16 (r2money2-3): anyone can work out a wallet's USDC-account address,
  // and SOL sent there before it is opened leaves a plain system account. The send read
  // any account there as opened, left out the opening and was refused by the network
  // every time. The opening instruction opens such an address, topping it up to the
  // deposit, so the send now opens it and pays only what the SOL there lacks.
  {
    const RECIPIENT_ATA = sol.solUsdcAta(devnet, TO)
    const programsOf = (p) => {
      const raw = p?.unsigned !== undefined ? solLib.TransactionRaw.decode(Uint8Array.from(atob(p.unsigned), (c) => c.charCodeAt(0))) : null
      return (raw?.msg.data.instructions ?? []).map((ix) => raw.msg.data.keys[ix.programIdx]).join()
    }
    const usdcTo = (recipientAta) => {
      net.sol = { rentFor: { 165: 2_039_280 }, accounts: { [sol.solUsdcAta(devnet, skey.address)]: tokenAccount, ...(recipientAta && { [RECIPIENT_ATA]: recipientAta }) } }
      return sol.prepareSolSend({ chain: devnet, key: skey, asset: 'usdc', to: TO, amount: 1000n }).catch((e) => e)
    }
    const OPEN_AND_PAY = [solLib.ASSOCIATED_TOKEN_PROGRAM, solLib.TOKEN_PROGRAM].join()
    const solOnly = (lamports) => ({ owner: solLib.SYS_PROGRAM, lamports, data: ['', 'base64'], executable: false, rentEpoch: 0 })
    const dusted = await usdcTo(solOnly(890_880))
    check('H8b USDC to a wallet whose USDC-account address someone sent 0.00089088 SOL to: the send opens the account and the review shows the 0.0011484 SOL the deposit still lacks (r2money2-3)',
      programsOf(dusted) === OPEN_AND_PAY && dusted.rentLamports === 2_039_280n - 890_880n, dusted?.message ?? `${programsOf(dusted)}; deposit ${dusted?.rentLamports}`)
    const covered = await usdcTo(solOnly(3_000_000))
    const fresh = await usdcTo(null)
    check('H8c ...with the deposit already there in SOL, it opens it at no deposit; an address with nothing there pays the whole 0.00203928 SOL (as before)',
      programsOf(covered) === OPEN_AND_PAY && covered.rentLamports === 0n && programsOf(fresh) === OPEN_AND_PAY && fresh.rentLamports === 2_039_280n,
      `${covered?.message ?? covered?.rentLamports} / ${fresh?.message ?? fresh?.rentLamports}`)
    // a token account at that address: [mint | owner | amount | delegate | state | ...], 165 bytes
    const usdcAccount = ({ mint = devnet.usdc.mint, owner = TO, state = 1 } = {}) => {
      const d = new Uint8Array(165)
      d.set(solLib.parseAddress(mint), 0)
      d.set(solLib.parseAddress(owner), 32)
      d[108] = state
      return { owner: solLib.TOKEN_PROGRAM, lamports: 2_039_280, data: [btoa(String.fromCharCode(...d)), 'base64'], executable: false, rentEpoch: 0 }
    }
    const opened = await usdcTo(usdcAccount())
    check('H8d ...the recipient\'s own open USDC account: only the transfer, no deposit (as before)', programsOf(opened) === solLib.TOKEN_PROGRAM && opened.rentLamports === 0n, opened?.message ?? programsOf(opened))
    const notTheirs = await usdcTo(usdcAccount({ owner: R1 }))
    const otherMint = await usdcTo(usdcAccount({ mint: R1 }))
    const frozen = await usdcTo(usdcAccount({ state: 2 }))
    const program = await usdcTo({ owner: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', lamports: 1, data: ['', 'base64'], executable: false, rentEpoch: 0 })
    const unreadable = await usdcTo({ owner: solLib.TOKEN_PROGRAM, lamports: 2_039_280, data: ['', 'base64'], executable: false, rentEpoch: 0 })
    const elsewhere = (e) => e instanceof Error && /^Something other than the recipient's own USDC account sits where theirs belongs, so USDC sent there wouldn't reach them\. Ask the recipient for another address\.$/.test(e.message)
    check('H8e ...anything else there is refused before signing, in plain words: a token account another wallet owns, another token\'s, one owned by a program, one it can\'t read; and a frozen USDC account says so',
      [notTheirs, otherMint, program, unreadable].every(elsewhere) &&
        frozen instanceof Error && frozen.message === "The recipient's USDC account is frozen by USDC's issuer, so it can't receive USDC now.",
      [notTheirs, otherMint, frozen, program, unreadable].map((e) => e?.message?.slice(0, 40) ?? programsOf(e)).join(' | '))
  }
  net.sol = {}
  // BM18: SOL to an address that has never held any must open it at the rent-exempt minimum
  const low = await rejects(() => sol.prepareSolSend({ chain: devnet, key: skey, asset: 'sol', to: TO, amount: 890_879n }))
  check('H9 SOL below the rent-exempt minimum to an address that has never held SOL is refused before signing (BM18)', /never held SOL/.test(low?.message ?? '') && /0\.00089088 SOL/.test(low?.message ?? ''), low?.message?.slice(0, 80))
  const atMin = await sol.prepareSolSend({ chain: devnet, key: skey, asset: 'sol', to: TO, amount: 890_880n }).catch((e) => e)
  check('H9b ...exactly the minimum is fine', atMin?.amount === 890_880n, atMin?.message)
  net.sol = { account: { owner: solLib.SYS_PROGRAM, lamports: 5, data: ['', 'base64'], executable: false, rentEpoch: 0 } }
  const toExisting = await sol.prepareSolSend({ chain: devnet, key: skey, asset: 'sol', to: TO, amount: 1000n }).catch((e) => e)
  check('H9c ...and an address that already exists takes any amount', toExisting?.amount === 1000n, toExisting?.message)
  net.sol = {}
  skey.zero()
}

console.log('--- D. UTXO entries ---')
{
  const TX = 'a'.repeat(64)
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: TX, to: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', ts: Date.now() })
  const b1 = await ledger.utxoInFlightBlock('btc', async () => false)
  check('D1 an attempt the network does not report blocks the next send', b1?.reason === 'pending' && b1.entry.txid === TX)
  const asked = []
  const b2 = await ledger.utxoInFlightBlock('btc', async (t) => { asked.push(t); throw new Error('timeout') })
  check('D2 a failed lookup blocks too (unreachable), after asking about the right txid', b2?.reason === 'unreachable' && asked[0] === TX)
  check('D3 another chain is not blocked', (await ledger.utxoInFlightBlock('ltc', async () => false)) === null)
  const b3 = await ledger.utxoInFlightBlock('btc', async () => true)
  check('D4 once the network reports it, the entry is dropped', b3 === null && ledger.pendingUtxo('btc').length === 0)
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: 'b'.repeat(64), to: 'x', ts: Date.now() - ledger.UTXO_TTL_MS - 1 })
  check('D5 an attempt older than 30 minutes no longer blocks', (await ledger.utxoInFlightBlock('btc', async () => false)) === null)
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: 'c'.repeat(64), to: 'x', ts: Date.now() })
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: 'c'.repeat(64), to: 'x', ts: Date.now() })
  check('D6 the same txid recorded twice (a Retry) is one entry', ledger.pendingUtxo('btc').length === 1)
  await ledger.utxoInFlightBlock('btc', async () => true)

  // D7: an attempt recorded while the clock ran fast (audit 2026-12-16,
  // utxo-3). With the clock set right its date lies a week ahead, and "from
  // the last half hour" held every send on its account, and Speed up, for
  // that week, with nothing to dismiss. The next check dates it now: it
  // holds one window more, and nothing is dropped unseen. The ledger as it
  // stood is put back after (the stamps D7 writes lie a week ahead).
  {
    const { CHAINS } = await import('../src/lib/networks.ts')
    const utxo = await import('../src/lib/utxosend.ts')
    const sec = await import('../src/lib/securestore.ts')
    const kept = sec.secureGet('pending')
    const realNow = Date.now
    let offset = 0
    Date.now = () => realNow() + offset
    const WEEK = 7 * 24 * 3600_000
    const FAST = 'f7'.repeat(32)
    const ORIG = 'f9'.repeat(32)
    const clear = async () => { for (const p of ledger.pendingUtxo('btc')) await ledger.dropPending(p) }
    /** a send from the seed account whose answer is lost (its record stays, flagged), made with the clock `ahead` fast and then set right */
    const lostSend = async (ahead) => {
      offset = ahead
      const r = await utxo.broadcastUtxo({ broadcast: async () => { throw new Error('could not reach any provider') } }, CHAINS.btc,
        { txid: FAST, hex: '00', toAddress: 'bc1qpayee' }, { account: 'seed' }).then((t) => t, (e) => e)
      offset = 0
      return r
    }
    /** the attempt's record as storage holds it */
    const stored = async () => {
      await sec.securePersisted('pending')
      await sec.refreshSecure('pending')
      return ledger.pendingUtxo('btc').find((p) => p.txid === FAST)
    }
    const hoursAhead = (p) => (p === undefined ? 'record gone' : `dated ${Math.round((p.ts - Date.now()) / 3600_000)} h ahead`)
    const lastTry = async () => (await ledger.ledgerGate('utxo', 'btc', 'seed')).last

    // the send form's check
    await clear()
    const lost = await lostSend(WEEK)
    const stampBefore = await lastTry()
    const hold = await ledger.utxoInFlightBlock('btc', async () => false, 'seed')
    const redated = await stored()
    check('D7 an attempt recorded while the clock ran a week fast, the clock since set right: the next send is held (the attempt may still land), and its record is dated now, on disk, not a week ahead',
      lost?.definite === false && hold?.reason === 'pending' && hold.entry.txid === FAST && redated?.failed === true && Math.abs(redated.ts - Date.now()) < 60_000,
      `${hold?.reason ?? 'allowed'}; ${hoursAhead(redated)}`)
    offset = ledger.UTXO_TTL_MS + 60_000
    const after = await ledger.utxoInFlightBlock('btc', async () => false, 'seed')
    const gone = (await stored()) === undefined
    offset = 0
    check('D7b ...and half an hour on, not a week on, it holds sends no more: the network still doesn\'t show it, so it is forgotten', after === null && gone, after?.reason ?? (gone ? '' : 'record kept'))
    check('D7c ...while the stamp of that try keeps its date: a gate taken before the check sees the same stamp after it', stampBefore !== null && (await lastTry()) === stampBefore)

    // Speed up's check, which drops nothing
    await clear()
    await lostSend(WEEK)
    const bump = await ledger.utxoUnseenBlock('btc', async () => false, ORIG, 'seed')
    const redated2 = await stored()
    offset = ledger.UTXO_TTL_MS + 60_000
    const bumpLater = await ledger.utxoUnseenBlock('btc', async () => false, ORIG, 'seed')
    offset = 0
    check('D7d the same for Speed up: held while the attempt may still land, its record dated now, and free half an hour on',
      bump?.reason === 'pending' && redated2 !== undefined && Math.abs(redated2.ts - Date.now()) < 60_000 && bumpLater === null,
      `${bump?.reason ?? 'allowed'}; ${hoursAhead(redated2)}; then ${bumpLater?.reason ?? 'allowed'}`)

    // a minute fast: less than a window ahead, so it keeps its date and its full window
    await clear()
    await lostSend(60_000)
    const dated = (await stored())?.ts
    const early = await ledger.utxoInFlightBlock('btc', async () => false, 'seed')
    offset = ledger.UTXO_TTL_MS - 60_000
    const late = await ledger.utxoInFlightBlock('btc', async () => false, 'seed')
    const still = await stored()
    offset = 0
    check('D7e control: one recorded a minute fast keeps its date, and still holds the next send 29 minutes on (its full window)',
      dated !== undefined && early?.reason === 'pending' && late?.reason === 'pending' && still?.ts === dated, `${late?.reason ?? 'allowed'}; ${still === undefined ? 'record gone' : still.ts === dated ? 'date kept' : 'date moved'}`)

    await clear()
    Date.now = realNow
    sec.secureSet('pending', Array.isArray(kept) ? kept : [])
    await sec.securePersisted('pending')
  }
}

console.log('--- E. the providers\' txSeen ---')
{
  const { EsploraProvider } = await import('../src/lib/esplora.ts')
  const { BlockcypherProvider } = await import('../src/lib/blockcypher.ts')
  const { BitcoreProvider } = await import('../src/lib/bitcore.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const realFetch = globalThis.fetch
  const ID = 'a'.repeat(64)
  const providers = [
    ['esplora', new EsploraProvider({ name: 'mock', kind: 'esplora', base: 'https://esplora.invalid/api', pageSize: 50 }, CHAINS.btc)],
    ['blockcypher', new BlockcypherProvider({ name: 'blockcypher', kind: 'blockcypher', base: 'https://api.blockcypher.com/v1/doge/main' }, CHAINS.doge)],
    ['bitcore', new BitcoreProvider({ name: 'bitcore', kind: 'bitcore', base: 'https://api.bitcore.io/api/DOGE/mainnet' }, CHAINS.doge)],
  ]
  for (const [name, p] of providers) {
    const field = name === 'blockcypher' ? 'hash' : 'txid'
    const says = (body) => { globalThis.fetch = async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 }) }
    says({ [field]: ID, status: { confirmed: false } })
    check(`E ${name}: a 200 that holds the transaction → seen`, (await p.txSeen(ID)) === true)
    says({ [field]: ID.toUpperCase() })
    check(`E ${name}: ...in capitals too`, (await p.txSeen(ID).catch((e) => e)) === true)
    // each of these read as "seen" until 2026-12-24: a payment that never went out was said to have landed
    const odd = {
      'a maintenance page': '<!doctype html><title>Back soon</title>', 'a line of text': 'Down for maintenance', nothing: '', null: 'null', 'an empty object': {},
      "a gateway's JSON": { message: 'API rate limit exceeded' }, "another transaction's": { [field]: 'b'.repeat(64) }, 'a status with no id': { confirmed: false },
    }
    const wrong = []
    for (const [what, body] of Object.entries(odd)) {
      says(body)
      const r = await p.txSeen(ID).then((v) => `said ${v}`, () => 'throws')
      if (r !== 'throws') wrong.push(`${what}: ${r}`)
    }
    check(`E ${name}: a 200 with anything else in it → throws (the ledger blocks), never "seen" (review 2026-12-24)`, wrong.length === 0, wrong.join('; '))
    globalThis.fetch = async () => new Response('Transaction not found', { status: 404 })
    check(`E ${name}: 404 → not seen`, (await p.txSeen('a'.repeat(64))) === false)
    globalThis.fetch = async () => new Response('busy', { status: 503 })
    check(`E ${name}: 503 → throws (the ledger blocks)`, (await rejects(() => p.txSeen('a'.repeat(64)))) !== null)
    globalThis.fetch = async () => { throw new TypeError('Load failed') }
    check(`E ${name}: a network failure → throws (the ledger blocks)`, (await rejects(() => p.txSeen('a'.repeat(64)))) !== null)
  }
  {
    // what a broadcast it refused, or answered with no JSON, hands to the failure card
    const { replacementFloorFrom } = await import('../src/lib/utxosend.ts')
    const bc = providers.find(([name]) => name === 'blockcypher')[1]
    const refusedWith = async (body, status = 400) => {
      globalThis.fetch = async () => new Response(body, { status })
      return (await rejects(() => bc.broadcast('00')))?.message ?? 'taken'
    }
    const long = await refusedWith(JSON.stringify({ error: `Error validating transaction: ${'x'.repeat(5_000)}` }))
    const floor = await refusedWith(JSON.stringify({ error: `Error validating transaction: insufficient fee, rejecting replacement ${'c'.repeat(64)}${' and then some'.repeat(30)}; less fees than conflicting txs; 0.5 < 1.25` }))
    const page = await refusedWith('<html>Back soon</html>', 200)
    const nothing = await refusedWith('null', 200)
    check('E2 blockcypher: a refusal\'s text is cut at 300 characters, as the other services\' is, but the fee a replacement must beat is kept; a 200 that holds no transaction is no broadcast, and shows nothing of itself',
      long.length === 300 && floor.length <= 300 && replacementFloorFrom(floor, 8) === 125_000_000n && page === 'Broadcast response did not include a transaction hash' && nothing === page, JSON.stringify([long.length, floor, page, nothing]))
  }
  globalThis.fetch = realFetch
}

console.log('--- I. lost answers: the guard after a failed broadcast (bug audit 2026-10-27) ---')
{
  const { EsploraProvider } = await import('../src/lib/esplora.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const utxo = await import('../src/lib/utxosend.ts')
  const tron = await import('../src/lib/tron.ts')
  const mockRpc = globalThis.fetch // the JSON-RPC mock above
  const clearUtxo = async (id = 'btc') => { for (const p of ledger.pendingUtxo(id)) await ledger.dropPending(p) }
  const tick = () => new Promise((r) => setTimeout(r, 30))

  // --- UTXO ---
  const asked = []
  globalThis.fetch = async (url) => {
    const u = String(url)
    asked.push(u)
    return u.endsWith('/status') ? new Response('{"confirmed":false}', { status: 200 }) : new Response('Transaction not found', { status: 404 })
  }
  const ep = new EsploraProvider({ name: 'mock', kind: 'esplora', base: 'https://esplora.invalid/api', pageSize: 50 }, CHAINS.btc)
  const fake = await ep.txSeen('ab'.repeat(32))
  check('I1 esplora: a txid that never existed is NOT seen (asks /tx/:txid; the /status path says 200 for anything, which switched the guard off)',
    fake === false && asked.at(-1) === `https://esplora.invalid/api/tx/${'ab'.repeat(32)}`, asked.at(-1))
  globalThis.fetch = mockRpc

  await clearUtxo()
  const TXa = '1'.repeat(64)
  const recA = { kind: 'utxo', chainId: 'btc', txid: TXa, to: 'bc1qrecipient', ts: Date.now() }
  await ledger.recordPending(recA)
  await ledger.markPendingFailed(recA)
  let b = await ledger.utxoInFlightBlock('btc', async () => true)
  check('I2 a UTXO attempt whose broadcast failed and which is now seen → "landed", kept until dismissed', b?.reason === 'landed' && b.entry.txid === TXa && ledger.pendingUtxo('btc').length === 1)
  await ledger.dismissLanded(b.entry)
  check('I2b dismissed ("Send again anyway") → gone, and the next send is allowed', (await ledger.utxoInFlightBlock('btc', async () => true)) === null && ledger.pendingUtxo('btc').length === 0)
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: '2'.repeat(64), to: 'x', ts: Date.now() })
  b = await ledger.utxoInFlightBlock('btc', async () => true)
  check('I3 an attempt that went out cleanly is dropped silently once seen (no notice after a success)', b === null && ledger.pendingUtxo('btc').length === 0)

  const old = Date.now() - ledger.UTXO_TTL_MS - 60_000
  await ledger.recordPending({ ...recA, ts: old, failed: true })
  b = await ledger.utxoInFlightBlock('btc', async () => true)
  check('I4 a failed attempt that lands after the 30-minute window is still reported (a retry hours later is caught)', b?.reason === 'landed')
  await ledger.dismissLanded(b.entry)
  await ledger.recordPending({ ...recA, ts: old, failed: true })
  b = await ledger.utxoInFlightBlock('btc', async () => { throw new Error('down') })
  check('I4b past its window a failed lookup no longer blocks, and the record is kept for the next check', b === null && ledger.pendingUtxo('btc').length === 1)
  b = await ledger.utxoInFlightBlock('btc', async () => false)
  check('I4c never seen, past its window: forgotten (it is not coming)', b === null && ledger.pendingUtxo('btc').length === 0)
  await ledger.recordPending({ ...recA, ts: Date.now() - ledger.FAILED_KEEP_MS - 1, failed: true })
  check('I4d a failed record is kept at most a day', ledger.pendingUtxo('btc').length === 0)

  const built = { txid: '3'.repeat(64), hex: '00', toAddress: 'bc1qpayee' }
  const client = (fn) => ({ broadcast: fn })
  await clearUtxo()
  let r = await utxo.broadcastUtxo(client(async () => { throw new Error('mempool.space: sendrawtransaction RPC error: {"code":-27,"message":"Transaction already in block chain"}') }), CHAINS.btc, built).catch((e) => e)
  check('I5 "already in block chain" is the network saying it has it: success', r === built.txid)
  await clearUtxo()
  r = await utxo.broadcastUtxo(client(async () => { throw new Error('mempool.space: sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met"}') }), CHAINS.btc, built).catch((e) => e)
  check('I5b a node refusal drops the record (no 30-minute hold) and says nothing was sent', r instanceof utxo.UtxoBroadcastError && r.definite === true && /Nothing was sent/.test(r.message) && ledger.pendingUtxo('btc').length === 0)
  r = await utxo.broadcastUtxo(client(async () => { throw new Error('mempool.space broadcast failed (HTTP 502)') }), CHAINS.btc, built).catch((e) => e)
  check('I5c anything unclear keeps the record, marked failed', r instanceof utxo.UtxoBroadcastError && r.definite === false && ledger.pendingUtxo('btc')[0]?.failed === true)
  await clearUtxo()
  // A 200 says the service answered, not that the network has it. "Sent" stood
  // over a payment that never went out when a maintenance page came back as
  // one; its text once reached the Sent screen as the id (audit 2026-12-16,
  // utxo-2). Only this transaction's own id is a yes (review 2026-12-24).
  {
    const VERIFY = 'Transaction received but held for review. To release it within 10 minutes, verify your wallet at https://example.invalid/verify'
    const odd = { 'a line of text': VERIFY, "another transaction's id": '6'.repeat(64), 'a maintenance page': '<!doctype html><title>Back soon</title>', nothing: '', 'words that read as a refusal': 'insufficient fee', 'words that read as known': 'txn-already-in-mempool', 'a refusal that names it': `Transaction ${built.txid} was not accepted`, 'no text at all': undefined }
    const wrong = []
    for (const [what, answer] of Object.entries(odd)) {
      await clearUtxo()
      const x = await utxo.broadcastUtxo(client(async () => answer), CHAINS.btc, built).catch((e) => e)
      const held = ledger.pendingUtxo('btc')
      const ok = x instanceof utxo.UtxoBroadcastError && x.definite === false && held.length === 1 && held[0].failed === true &&
        !/verify|Back soon|insufficient|already-in|not accepted|6666/.test(x.message) && /can't tell whether the network has it/.test(x.message)
      if (!ok) wrong.push(`${what}: ${String(x?.message ?? x).slice(0, 90)} (${held.length} on record${held[0]?.failed === true ? ', failed' : ''})`)
    }
    check('I5g an answer with a 200 that isn\'t this transaction\'s id is no word on it: the wallet says it can\'t tell, the record is kept and marked failed, never "Sent" nor "Nothing was sent", and none of the service\'s text on the screen (review 2026-12-24)',
      wrong.length === 0, wrong.join(' | '))
    await clearUtxo()
    const own = []
    for (const answer of [built.txid, `${built.txid.toUpperCase()}\n`]) own.push(await utxo.broadcastUtxo(client(async () => answer), CHAINS.btc, built).catch((e) => e))
    check('I5g2 ...while its own id is a yes, with a line end or in capitals too, and what a send resolves is the id of the bytes the wallet signed', own.every((x) => x === built.txid) && ledger.pendingUtxo('btc').every((p) => p.failed !== true), own.map((x) => String(x?.message ?? x).slice(0, 40)).join(' | '))
  }
  await clearUtxo()
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: '4'.repeat(64), to: 'x', ts: Date.now() })
  await utxo.broadcastUtxo(client(async () => '5'.repeat(64)), CHAINS.btc, { txid: '5'.repeat(64), hex: '00', toAddress: 'bc1qpayee' }, { replaces: '4'.repeat(64) })
  check('I5d a Speed up that went out supersedes the record of the transaction it replaces', ledger.pendingUtxo('btc').map((p) => p.txid).join() === '5'.repeat(64))
  {
    const { sentToAddresses } = await import('../src/lib/sentlog.ts')
    const to = (a) => ({ txid: '6'.repeat(64), hex: '00', toAddress: a })
    await utxo.broadcastUtxo(client(async () => { throw new Error('mempool.space: sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met"}') }), CHAINS.btc, to('bc1qrefusedonly')).catch(() => null)
    await utxo.broadcastUtxo(client(async () => { throw new Error('mempool.space broadcast failed (HTTP 502)') }), CHAINS.btc, to('bc1qmaybepaid')).catch(() => null)
    const log = sentToAddresses('btc')
    check('I5e the send log trusts an address paid or maybe paid, never one the node refused (bug audit 2026-10-27, BL19)', !log.includes('bc1qrefusedonly') && log.includes('bc1qmaybepaid') && log.includes('bc1qpayee'), log.join())
    await clearUtxo()
  }
  await clearUtxo()
  const o = utxo.utxoBroadcastOutcome
  check('I6 classification: no answer/timeout → unclear; already known → known; node refusals and 429 → refused; anything else → unclear',
    o(new TypeError('Load failed')) === 'ambiguous' && o(new Error('Broadcast failed: could not reach any provider (x)')) === 'ambiguous' &&
      o(new Error('The operation timed out')) === 'ambiguous' && o(new Error('txn-already-in-mempool')) === 'known' &&
      o(new Error('blockcypher: Error validating transaction: Transaction with hash x already exists.')) === 'known' &&
      o(new Error('blockcypher: Error validating transaction: bad signature')) === 'rejected' && o(new Error('bitcore: TX decode failed')) === 'rejected' &&
      o(new Error('bitcore: Rate Limited')) === 'rejected' && o(new Error('something odd')) === 'ambiguous')

  // --- EVM: each RPC asked, every answer kept ---
  const { deriveEvmKey, prepareEvmSend, broadcastEvmSend, EVM_CHAINS } = evm
  // Base Sepolia's config has one RPC; the same chain with two shows the
  // per-RPC rule (the client cache is keyed by chain id, so reads still go
  // to the mock; the broadcast asks prepared.chain.rpcs)
  const CH = { ...EVM_CHAINS['base-sepolia'], rpcs: ['https://rpc-one.invalid', 'https://rpc-two.invalid'] }
  const key = deriveEvmKey(MN)
  const clearEvm = async () => { for (const p of ledger.pendingEvm(CH.chainId)) await ledger.dropPending(p) }
  const answers = {}
  const sendAsked = []
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (body.method !== 'eth_sendRawTransaction') return mockRpc(url, init)
    const a = answers[String(url)] ?? 'ok'
    sendAsked.push(String(url))
    const j = (obj, status = 200) => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, ...obj }), { status, headers: { 'content-type': 'application/json' } })
    if (a === 'neterr') throw new TypeError('fetch failed')
    if (a === '504') return new Response('<html>Gateway Timeout</html>', { status: 504 })
    if (a === '429json') return j({ error: { code: -32005, message: 'rate limit exceeded' } }, 429)
    if (a === 'refused') return j({ error: { code: -32000, message: 'insufficient funds for gas * price + value' } })
    if (a === 'known') return j({ error: { code: -32010, message: 'AlreadyKnown' } })
    return j({ result: keccak256(body.params[0]) })
  }
  const [R1, R2] = CH.rpcs
  const prep = (extra = {}) => prepareEvmSend({ chain: CH, key, to: '0x000000000000000000000000000000000000dEaD', amount: 1000n, asset: 'gas', ...extra })
  net.evm = { byHash: {}, nonce: '0x7' }
  await clearEvm(); answers[R1] = '504'; answers[R2] = '429json'; sendAsked.length = 0
  const A = await prep()
  let eb = await rejects(() => broadcastEvmSend(key, A))
  check('I7 EVM: RPC 1 answers 504 (it may have taken it), RPC 2 a JSON 429 → the record is KEPT, marked failed (the last RPC used to decide, and erased it)',
    eb instanceof evm.EvmBroadcastError && eb.definite === false && ledger.pendingEvm(CH.chainId)[0]?.failed === true && sendAsked.length === 2)
  await clearEvm(); answers[R1] = 'refused'; answers[R2] = 'refused'
  eb = await rejects(() => broadcastEvmSend(key, A))
  check('I7b refused by every RPC asked → the record goes, in plain words: nothing was sent', eb instanceof evm.EvmBroadcastError && eb.definite === true && /Nothing was sent/.test(eb.message) && ledger.pendingEvm(CH.chainId).length === 0)
  await clearEvm(); answers[R1] = 'neterr'; answers[R2] = 'refused'
  eb = await rejects(() => broadcastEvmSend(key, A))
  check('I7c one RPC unclear, the other refusing → kept (not every node refused)', eb?.definite === false && ledger.pendingEvm(CH.chainId).length === 1)
  await clearEvm(); answers[R1] = '429json'; answers[R2] = '429json'
  eb = await rejects(() => broadcastEvmSend(key, A))
  check('I7f every RPC answering only a JSON rate-limit error is not a refusal: kept, marked failed', eb?.definite === false && ledger.pendingEvm(CH.chainId)[0]?.failed === true)
  {
    const { sentToAddresses } = await import('../src/lib/sentlog.ts')
    await clearEvm(); answers[R1] = 'refused'; answers[R2] = 'refused'
    const RX = await prepareEvmSend({ chain: CH, key, to: '0x00000000000000000000000000000000000beef1', amount: 1000n, asset: 'gas' })
    await rejects(() => broadcastEvmSend(key, RX))
    const log = sentToAddresses(CH.id).map((a) => a.toLowerCase())
    check('I7g a send every RPC refused leaves its recipient untrusted; one that may have gone out (I7) is trusted (BL19)', !log.includes('0x00000000000000000000000000000000000beef1') && log.includes('0x000000000000000000000000000000000000dead'), log.join())
    await clearEvm()
  }
  // prepared afresh: A's review began before RX was recorded, so its gate
  // refuses A's Confirm now (section R), as it would in the form
  await clearEvm(); answers[R1] = 'known'; sendAsked.length = 0
  const AK = await prep()
  const hk = await broadcastEvmSend(key, AK).catch((e) => e)
  check('I7d "AlreadyKnown" (Nethermind) means the node holds it: success', typeof hk === 'string' && hk.startsWith('0x') && sendAsked.length === 1)
  await clearEvm(); answers[R1] = 'ok'; sendAsked.length = 0
  await broadcastEvmSend(key, await prep())
  check('I7e accepted by RPC 1: RPC 2 is not asked', sendAsked.length === 1 && sendAsked[0] === R1)
  await clearEvm(); answers[R1] = 'neterr'; answers[R2] = 'neterr'
  const A2 = await prep()
  await rejects(() => broadcastEvmSend(key, A2))
  const h2 = ledger.pendingEvm(CH.chainId)[0].hash
  net.evm = { byHash: { [h2]: 'mined' }, nonce: '0x8', reverted: [h2] }
  const eR = await rejects(() => prep({ reuseNonce: 7 }))
  check('I8 a same-nonce retry whose first attempt REVERTED is told it failed on chain (nonce used, nothing paid), not "went through"', eR instanceof evm.EvmNonceSettled && /failed there/.test(eR.message) && ledger.pendingEvm(CH.chainId).length === 0, eR?.message?.slice(0, 70))
  await clearEvm(); net.evm = { byHash: {}, nonce: '0x7' }
  const A3 = await prep(); await rejects(() => broadcastEvmSend(key, A3))
  const h3 = ledger.pendingEvm(CH.chainId)[0].hash
  net.evm = { byHash: { [h3]: 'mined' }, nonce: '0x8', reverted: [h3] }
  const eN = await rejects(() => prep())
  check('I8b a new send after a failed attempt that reverted is allowed (nothing was paid)', eN === null && ledger.pendingEvm(CH.chainId).length === 0, eN?.message)
  await clearEvm()
  globalThis.fetch = mockRpc
  net.evm = {}

  // --- Solana ---
  const methods = []
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    methods.push(body.method)
    if (body.method === 'getEpochInfo') return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { blockHeight: 440103210, absoluteSlot: 462077494 } }), { status: 200 })
    if (body.method === 'getBlockHeight') return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: 462077487 }), { status: 200 })
    return mockRpc(url, init)
  }
  const hgt = await sol.solBlockHeight(sol.SOL_CHAINS.sol)
  check('I9 Solana block height comes from getEpochInfo (publicnode answers getBlockHeight with the slot)', hgt === 440103210 && methods.includes('getEpochInfo') && !methods.includes('getBlockHeight'))
  globalThis.fetch = mockRpc
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  await ledger.recordPending({ kind: 'sol', chainId: 'sol-devnet', signature: 'sigSlot', ts: Date.now() - 100_000, lastValidBlockHeight: 440096936 })
  let sb = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 462077487)
  check('I9b a "height" millions above the last valid height (a slot) is no proof of expiry: the attempt still holds', sb?.reason === 'pending')
  sb = await ledger.solInFlightBlock('sol-devnet', async () => false, async () => 440096937)
  check('I9c a real height just past it: expired and dropped', sb === null && ledger.pendingSol('sol-devnet').length === 0)
  await ledger.recordPending({ kind: 'sol', chainId: 'sol-devnet', signature: 'sigF', ts: Date.now() - 100_000, lastValidBlockHeight: 1000, failed: true })
  sb = await ledger.solInFlightBlock('sol-devnet', async () => true, async () => 2000)
  check('I9d a failed attempt whose window closed but which DID land is reported, not dropped unasked', sb?.reason === 'landed')
  await ledger.dismissLanded(sb.entry)
  const devnet = sol.SOL_CHAINS['sol-devnet']
  const skey = sol.deriveSolKey(MN, 0, true)
  const mk = () => solLib.createTx(skey.address, [solLib.sys.transferSol({ source: skey.address, destination: '11111111111111111111111111111112', amount: 1n })], '11111111111111111111111111111111')
  const ssend = () => sol.broadcastSolSend(skey, { chain: devnet, asset: 'sol', to: '11111111111111111111111111111112', lastValidBlockHeight: 4242, amount: 1n, feeLamports: 5000n, rentLamports: 0n, unsigned: mk(), blockhash: '11111111111111111111111111111111' })
  net.sol = { send: 'rent' }
  let er = await rejects(ssend)
  check('I10 Solana: a preflight refusal is final — plain words, no resend offered, record gone (no 90 s lock)',
    er !== null && !(er instanceof sol.SolBroadcastError) && /minimum balance/.test(er.message) && ledger.pendingSol('sol-devnet').length === 0, er?.message?.slice(0, 80))
  {
    const { sentToAddresses } = await import('../src/lib/sentlog.ts')
    const REFUSED_TO = 'So11111111111111111111111111111111111111112'
    await rejects(() => sol.broadcastSolSend(skey, { chain: devnet, asset: 'sol', to: REFUSED_TO, lastValidBlockHeight: 4242, amount: 1n, feeLamports: 5000n, rentLamports: 0n, unsigned: mk(), blockhash: '11111111111111111111111111111111' }))
    check('I10a ...and its recipient is not trusted in the send log (bug audit 2026-10-27, BL19)', !sentToAddresses('sol-devnet').includes(REFUSED_TO))
  }
  net.sol = { send: 'expired', height: 5000 }
  er = await rejects(ssend)
  check('I10b an expired blockhash the chain never saw, the chain past its last valid height: "did not go through", record gone', er instanceof sol.SolExpiredError && ledger.pendingSol('sol-devnet').length === 0)
  net.sol = { send: 'expired', height: 4000 }
  er = await rejects(ssend)
  check('I10e "blockhash not found" while the chain says the window is still open (a lagging node): not called expired — kept, marked failed, the same bytes can be re-sent (BM17)',
    er instanceof sol.SolBroadcastError && !(er instanceof sol.SolExpiredError) && ledger.pendingSol('sol-devnet')[0]?.failed === true, er?.message?.slice(0, 80))
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  net.sol = { send: 'expired', status: 'seen' }
  const sok = await ssend().catch((e) => e)
  check('I10c an expired blockhash whose transaction DID land (an earlier try): success, not "did not go through"', typeof sok === 'string')
  // BL25: landed, but failed there
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  net.sol = { send: 'expired', status: 'seen-failed', height: 5000 }
  const lf = await rejects(ssend)
  check('I10f an attempt that landed but FAILED on chain is not reported as a success: nothing was sent, record gone (bug audit 2026-10-27, BL25)', lf?.message === sol.SOL_LANDED_FAILED && ledger.pendingSol('sol-devnet').length === 0, lf?.message?.slice(0, 60))
  net.sol = { status: 'seen-failed' }
  check('I10g solTxStatus tells ok, failed and unseen apart', (await sol.solTxStatus(devnet, 'x')) === 'failed' && ((net.sol = { status: 'seen' }), await sol.solTxStatus(devnet, 'x')) === 'ok' && ((net.sol = {}), await sol.solTxStatus(devnet, 'x')) === 'unseen')
  await ledger.recordPending({ kind: 'sol', chainId: 'sol-devnet', signature: 'sigFailedLanded', to: '11111111111111111111111111111112', ts: Date.now(), failed: true, lastValidBlockHeight: 10 ** 9 })
  net.sol = { status: 'seen-failed' }
  const nf = await rejects(() => sol.assertNoSolInFlight(devnet))
  check('I10h a lost-answer attempt that landed but failed: the next send hears it failed (nothing paid), not "it went through", and may go ahead',
    nf !== null && !(nf instanceof ledger.EarlierSendLanded) && /failed there, so nothing was paid/.test(nf.message) && ledger.pendingSol('sol-devnet').length === 0, nf?.message?.slice(0, 70))
  net.sol = {}
  check('I10i ...and the guard is clear for the next try', (await rejects(() => sol.assertNoSolInFlight(devnet))) === null)
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  net.sol = { send: 'neterr' }
  er = await rejects(ssend)
  check('I10d no answer: the record stays, marked failed and naming the recipient, and the error carries the same bytes',
    er instanceof sol.SolBroadcastError && typeof er.signed === 'string' && ledger.pendingSol('sol-devnet')[0]?.failed === true && ledger.pendingSol('sol-devnet')[0]?.to === '11111111111111111111111111111112')
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  net.sol = {}
  skey.zero()

  // --- TRON ---
  const CHT = tron.TRON_CHAINS['tron-nile']
  const clearT = async () => { for (const p of ledger.pendingTron(CHT.id)) await ledger.dropPending(p) }
  const node = { bcast: 'neterr', seen: false, bodies: [] }
  const jr = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } })
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    if (path.endsWith('/broadcasttransaction')) {
      node.bodies.push(init.body)
      if (node.bcast === 'neterr') throw new TypeError('fetch failed')
      if (node.bcast === 'expired') return jr({ result: false, code: 'TRANSACTION_EXPIRATION_ERROR', message: Buffer.from('Transaction expired').toString('hex') })
      return jr({ result: true })
    }
    if (path.endsWith('/gettransactionbyid')) return jr(node.seen ? { txID: JSON.parse(init.body).value } : {})
    return jr({})
  }
  const tkey = tron.deriveTronKey(MN, true)
  const nodeNow = Date.now()
  const tprep = { chain: CHT, asset: 'trx', to: 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', amount: 1n, estimatedFeeSun: 0n, feeLimitSun: 0n, createsAccount: false,
    rawDataHex: '0a02aabb', rawData: {}, txID: 'c'.repeat(64), expiration: nodeNow + 60_000, timestamp: nodeNow }
  await clearT()
  const realNow = Date.now
  Date.now = () => realNow() + 120_000 // this device's clock runs two minutes fast
  const te = await rejects(() => tron.broadcastTronSend(tkey, tprep))
  const trec = ledger.pendingTron(CHT.id)
  const tblk = await ledger.tronInFlightBlock(CHT.id, async () => false)
  Date.now = realNow
  check('I11 TRON with the device clock two minutes fast: a lost answer leaves a record that blocks (it used to be dropped as it was written)',
    te instanceof tron.TronBroadcastError && trec.length === 1 && trec[0].failed === true && tblk?.reason === 'pending')
  node.bcast = 'ok'
  const again = await tron.rebroadcastTron(CHT, te)
  check('I11b "Send again" posts the SAME signed body', again === tprep.txID && node.bodies.length === 2 && node.bodies[0] === node.bodies[1])
  node.bcast = 'expired'; node.seen = true
  check('I11c an expiry answer for a transaction the chain DID see: success', (await tron.rebroadcastTron(CHT, te)) === tprep.txID)
  node.seen = false
  const tx2 = await rejects(() => tron.rebroadcastTron(CHT, te))
  check('I11d an expiry answer for one the chain never saw: expired (safe to start over), record gone', tx2 instanceof tron.TronExpiredError && ledger.pendingTron(CHT.id).length === 0)
  const envErr = await rejects(async () => tron.assertTronEnvelope({ expiration: BigInt(Date.now() + 3_600_000), timestamp: 0n, feeLimit: 0n, contracts: [] }, 0n))
  check("I11e an expiry an hour off this device's clock names the clock, not just the node", /device's clock/.test(envErr?.message ?? ''), envErr?.message?.slice(0, 60))
  await clearT()
  tkey.zero()
  globalThis.fetch = mockRpc

  // --- another window of the wallet ---
  const storeB = await import('../src/lib/securestore.ts?window=b')
  await storeB.unlockSecureStore(MN)
  await clearUtxo('ltc')
  await tick()
  storeB.secureSet('pending', [{ kind: 'utxo', chainId: 'ltc', txid: '9'.repeat(64), to: 'ltc1qx', ts: Date.now(), failed: true }])
  await tick()
  const bx = await ledger.utxoInFlightBlock('ltc', async () => false)
  check("I12 another window's record is seen: every check re-reads the ledger from storage first", bx?.reason === 'pending' && bx.entry.txid === '9'.repeat(64))
  await ledger.recordPending({ kind: 'utxo', chainId: 'ltc', txid: '8'.repeat(64), to: 'ltc1qy', ts: Date.now() })
  await tick()
  await storeB.refreshSecure('pending')
  const inB = storeB.secureGet('pending')
  check("I12b ...and a record written afterwards keeps the other window's entry instead of overwriting it", Array.isArray(inB) && inB.filter((p) => p.kind === 'utxo').length === 2)
  storeB.lockSecureStore()
  await clearUtxo('ltc')
  await tick()

  // storage that refuses writes (quota full) once an attempt is recorded: its
  // "failed" mark lives in memory only, and a refresh must not replace it
  // with the older blob on disk (review 2026-10-28). A first record storage
  // refuses is itself refused, with nothing sent (section T).
  await ledger.recordPending({ kind: 'utxo', chainId: 'ltc', txid: '7'.repeat(64), to: 'ltc1qz', ts: Date.now() })
  await tick()
  const realSet = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError') }
  await ledger.markPendingFailed(ledger.pendingUtxo('ltc').find((p) => p.txid === '7'.repeat(64)))
  await tick()
  const bq = await ledger.utxoInFlightBlock('ltc', async () => true)
  globalThis.localStorage.setItem = realSet
  check('I13 with storage refusing writes, a "failed" mark made after the record still counts at the next send: it went through after all (a refresh read the older blob back and wiped it)',
    bq?.reason === 'landed' && bq.entry.txid === '7'.repeat(64), bq === null ? 'allowed, no notice' : bq.reason)
  await clearUtxo('ltc')
  await tick()
  await storeB.unlockSecureStore(MN)
  check('I13b ...and once a write goes through again, the disk has the current ledger', Array.isArray(storeB.secureGet('pending')) && !storeB.secureGet('pending').some((p) => p.txid === '7'.repeat(64)))
  storeB.lockSecureStore()
}

console.log('--- J. before a Speed up: attempts the network does not show yet (bug audit 2026-10-27, BH5) ---')
{
  const clearUtxo = async (id) => { for (const p of ledger.pendingUtxo(id)) await ledger.dropPending(p) }
  await clearUtxo('btc')
  const A = 'a'.repeat(64), C = 'c'.repeat(64), OLD = 'e'.repeat(64)
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: A, to: 'bc1qrecipientA', ts: Date.now() })
  const asked = []
  const j1 = await ledger.utxoUnseenBlock('btc', async (t) => (asked.push(t), false), A)
  check('J1 the transaction being replaced does not block its own Speed up (it is not even asked about)', j1 === null && asked.length === 0)
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: C, to: 'bc1qrecipientC', ts: Date.now() })
  const j2 = await ledger.utxoUnseenBlock('btc', async (t) => t === A, A)
  check('J2 a payment sent since, not on the network yet, blocks it: its coins are invisible to the scan', j2?.reason === 'pending' && j2.entry.txid === C)
  const j3 = await ledger.utxoUnseenBlock('btc', async () => { throw new Error('timeout') }, A)
  check('J3 a failed lookup blocks too (unreachable)', j3?.reason === 'unreachable' && j3.entry.txid === C)
  await ledger.markPendingFailed(ledger.pendingUtxo('btc').find((p) => p.txid === C))
  const j4 = await ledger.utxoUnseenBlock('btc', async () => true, A)
  check('J4 once the network shows it, the scan sees its coins: no block, and its record is kept (the next send still reports a landed one)', j4 === null && ledger.pendingUtxo('btc').some((p) => p.txid === C && p.failed === true))
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: OLD, to: 'bc1qold', ts: Date.now() - ledger.UTXO_TTL_MS - 1 })
  const j5 = await ledger.utxoUnseenBlock('btc', async (t) => t !== OLD, A)
  check('J5 an attempt older than the 30-minute window does not block', j5 === null)
  check('J6 another chain\'s attempt does not block', (await ledger.utxoUnseenBlock('ltc', async () => false, A)) === null)
  await clearUtxo('btc')

  // BL47: a UTXO attempt holds back only the account that sent it
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: C, to: 'bc1qfromseed', ts: Date.now(), account: 'seed' })
  const fromLedger = await ledger.utxoInFlightBlock('btc', async () => false, 'ledger:btc:abcd')
  const fromSeed = await ledger.utxoInFlightBlock('btc', async () => false, 'seed')
  check('J7 a seed send not on the network yet holds back the seed account\'s next send, not a Ledger account\'s on the same chain (their coins are separate; BL47)',
    fromLedger === null && fromSeed?.reason === 'pending')
  check('J7b ...and a Speed up from the Ledger account is not held back by it either', (await ledger.utxoUnseenBlock('btc', async () => false, A, 'ledger:btc:abcd')) === null)
  await clearUtxo('btc')
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: C, to: 'bc1qolder', ts: Date.now() })
  check('J7c an older record with no account still holds back every account (it could be any)', (await ledger.utxoInFlightBlock('btc', async () => false, 'ledger:btc:abcd'))?.reason === 'pending')
  await clearUtxo('btc')
  const { readFileSync } = await import('node:fs')
  const send = readFileSync(new URL('../src/components/SendModal.tsx', import.meta.url), 'utf8')
  check('J7d the send form records and checks by account',
    /const key = ledgerAccountKey\(account\)/.test(send) && /ledgerGate\('utxo', chain\.id, key\)/.test(send) &&
      /utxoInFlightBlock\(chain\.id, \(txid\) => client\.txSeen\(txid\), key\)/.test(send) &&
      /const opts = \{ account: ledgerAccountKey\(account\),[^\n]*\n\s*broadcastUtxo\(client, chain, built, opts\)/.test(send))
}

console.log('--- K. the Solana stake view (bug audit 2026-10-27, BL26) ---')
{
  const solstake = await import('../src/lib/solstake.ts')
  const devnet = sol.SOL_CHAINS['sol-devnet']
  for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p)
  const skey = sol.deriveSolKey(MN, 0, true)
  const stakeAcc = (lamports, activationEpoch, deactivationEpoch) => ({
    owner: 'Stake11111111111111111111111111111111111111', lamports, executable: false, rentEpoch: 0,
    data: { parsed: { info: { stake: { delegation: { voter: 'Vote111111111111111111111111111111111111111', activationEpoch: String(activationEpoch), deactivationEpoch: String(deactivationEpoch) } } } } },
  })
  net.sol = { epoch: 500, stakeAccounts: [stakeAcc(3_000_000, 500, 500)] }
  const [same] = await solstake.fetchStakeAccounts(devnet, skey.address)
  check('K1 a stake deactivated in the epoch it was activated never took effect: withdrawable at once, not "winding down"', same?.state === 'withdrawable', same?.state)
  net.sol = { epoch: 500, stakeAccounts: [stakeAcc(3_000_000, 400, 500)] }
  const [winding] = await solstake.fetchStakeAccounts(devnet, skey.address)
  check('K1b ...while one active before and deactivated now is still winding down', winding?.state === 'deactivating')
  // the dashboard saw 2 000 000 lamports; rewards have since made it 2 500 000
  net.sol = { epoch: 501, stakeAccounts: [stakeAcc(2_500_000, 400, 500)] }
  const stale = { ...winding, lamports: 2_000_000n, state: 'withdrawable' }
  const wd = await solstake.prepareWithdraw(devnet, skey, stale).catch((e) => e)
  check('K2 Withdraw takes the account as it is now, not the stale view (BL26)', wd?.amount === 2_500_000n, wd?.message ?? String(wd?.amount))
  net.sol = { epoch: 500, stakeAccounts: [stakeAcc(2_500_000, 400, 500)] }
  const early = await rejects(() => solstake.prepareWithdraw(devnet, skey, { ...winding, state: 'withdrawable' }))
  check('K2b ...and refuses when the fresh read says it is still cooling down', /cooling down/.test(early?.message ?? ''), early?.message?.slice(0, 60))
  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  check('K3 a stake that is activating or winding down is re-read on quick polls (its state changes at the epoch, no balance moving)', /prev\.txs\.length === 0 \|\| stakeMoving \|\| due > 0 \|\| unread\)/.test(app))
  net.sol = {}
  skey.zero()
}

console.log('--- L. resends: a refusal is about the resend, not the first try (review 2026-10-28) ---')
{
  const mockRpc = globalThis.fetch
  const tron = await import('../src/lib/tron.ts')
  const utxo = await import('../src/lib/utxosend.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const { createFailoverClient } = await import('../src/lib/api.ts')
  const { EsploraProvider } = await import('../src/lib/esplora.ts')

  // --- TRON ---
  const CH = tron.TRON_CHAINS['tron-nile']
  const clearTron = async () => { for (const p of ledger.pendingTron(CH.id)) await ledger.dropPending(p) }
  const node = { broadcast: 'ok', tx: 'unseen' }
  // TronGrid's refusal, naming a pause under a second (the wallet sits it out, on the real clock here)
  const suspended = () => new Response('{"Error":"request credit rate exceeded the allowed_credit(300 credits\\/s), and the query server is suspended for 0 s."}', { status: 429 })
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    node.paths?.push(path.split('/').pop())
    if (path.endsWith('/broadcasttransaction')) {
      node.posted = (node.posted ?? 0) + 1
      if (node.broadcast === 'neterr') throw new TypeError('fetch failed')
      if (node.broadcast === 'suspended') return suspended()
      const hex = (t) => Buffer.from(t).toString('hex')
      const answer = {
        ok: { result: true },
        dup: { result: false, code: 'DUP_TRANSACTION_ERROR', message: hex('Transaction already exists') },
        busy: { result: false, code: 'SERVER_BUSY', message: hex('Server busy.') },
        balance: { result: false, code: 'CONTRACT_VALIDATE_ERROR', message: hex('Validate TransferContract error, balance is not sufficient.') },
        expired: { result: false, code: 'TRANSACTION_EXPIRATION_ERROR', message: hex('Transaction expired') },
      }[node.broadcast]
      return new Response(JSON.stringify(answer), { status: 200 })
    }
    if (path.endsWith('/gettransactionbyid')) {
      node.asked = (node.asked ?? 0) + 1
      const tx = node.asked > 1 && node.then !== undefined ? node.then : node.tx // `then`: from the second question on
      if (tx === 'silent') throw new TypeError('fetch failed')
      if (tx === 'suspended') return suspended()
      if (tx === 'bad gateway') return new Response('<html>502 Bad Gateway</html>', { status: 502 })
      if (tx === 'odd') return new Response('{"message":"Service degraded"}', { status: 200 })
      const id = JSON.parse(init.body).value
      const body = tx === 'unseen' ? {} : { txID: id, ...(tx === 'out-of-energy' || tx.startsWith('trial failed') ? { ret: [{ contractRet: 'OUT_OF_ENERGY' }] } : tx === 'success' ? { ret: [{ contractRet: 'SUCCESS' }] } : {}) }
      return new Response(JSON.stringify(body), { status: 200 })
    }
    // the receipt names the block; a transaction still in the pool has none
    if (path.endsWith('/gettransactioninfobyid')) {
      if (node.receipts?.length > 0) return node.receipts.shift()(JSON.parse(init.body).value)
      if (node.tx === 'trial failed, no receipt to be had') throw new TypeError('fetch failed')
      const id = JSON.parse(init.body).value
      return new Response(JSON.stringify(node.tx === 'out-of-energy' ? { id, blockNumber: 89152176, result: 'FAILED', receipt: { result: 'OUT_OF_ENERGY' } } : {}), { status: 200 })
    }
    return new Response('{}', { status: 200 })
  }
  const key = tron.deriveTronKey(MN, true)
  const now0 = Date.now()
  const tprep = (id, extra = {}) => ({ chain: CH, asset: 'trx', to: 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', amount: 1n, estimatedFeeSun: 0n, feeLimitSun: 0n,
    createsAccount: false, rawDataHex: '0a02aabb', rawData: {}, txID: id.repeat(64), expiration: now0 + 60_000, timestamp: now0, ...extra })
  const guard = () => tron.assertNoTronInFlight(CH).then(() => null, (e) => e)
  const lostAnswer = async (id) => {
    await clearTron(); node.broadcast = 'neterr'; node.tx = 'unseen'
    return rejects(() => tron.broadcastTronSend(key, tprep(id)))
  }

  let e = await lostAnswer('a')
  node.broadcast = 'dup'; node.tx = 'waiting' // the node took the first try: it shows it, with no result yet
  let r = await tron.rebroadcastTron(CH, e).catch((x) => x)
  check('L1 TRON: "Send again" answered DUP_TRANSACTION_ERROR by a node that shows the transaction is a success, and the record stays (the send is on its way)',
    r === 'a'.repeat(64) && ledger.pendingTron(CH.id).length === 1, r?.message)
  node.tx = 'unseen'
  let g = await guard()
  check('L1b ...as an ordinary attempt: while unseen the next send waits for it', /may still go through/.test(g?.message ?? ''), g?.message?.slice(0, 60))
  node.tx = 'success'
  g = await guard()
  check('L1c ...and once seen it is dropped without a false "went through after all" (the person was told it was sent)', g === null && ledger.pendingTron(CH.id).length === 0, g?.message?.slice(0, 60))
  // A node can keep the id of everything it was handed for an hour (java-tron's
  // trxCacheEnable), what it refused included, and answers DUP for all of it:
  // "Sent" stood over a payment nobody had taken (review 2026-12-24).
  {
    const dups = {}
    for (const [what, tx] of [['not shown', 'unseen'], ['not asked', 'silent'], ['failed in its block', 'out-of-energy'], ['confirmed', 'success']]) {
      e = await lostAnswer('a')
      node.broadcast = 'dup'; node.tx = tx
      r = await tron.rebroadcastTron(CH, e).catch((x) => x)
      dups[what] = { r, held: ledger.pendingTron(CH.id).map((p) => p.failed === true).join() }
    }
    const unsure = (x) => x.r instanceof tron.TronBroadcastError && /may still go through/.test(x.r.message) && !/Nothing was sent/.test(x.r.message) && x.held === 'true'
    node.tx = 'unseen'
    check('L1d ...while one the node knows and can\'t show, or can\'t be asked about, is no word on the payment: "may still go through", the record kept and marked failed, Send again still there; one that failed in its block paid nothing, and says so; a confirmed one is sent',
      unsure(dups['not shown']) && unsure(dups['not asked']) && dups['failed in its block'].r instanceof Error && /failed there, so nothing was paid/.test(dups['failed in its block'].r.message) && dups['failed in its block'].held === '' && dups.confirmed.r === 'a'.repeat(64),
      Object.entries(dups).map(([k, x]) => `${k}: ${String(x.r?.message ?? x.r).slice(0, 70)} (${x.held || 'none held'})`).join(' | '))
    // the first try answered DUP too (a try from another window of the wallet, say)
    await clearTron(); node.broadcast = 'dup'; node.tx = 'unseen'
    const firstTry = await rejects(() => tron.broadcastTronSend(key, tprep('c')))
    check('L1e ...and so for a first try', firstTry instanceof tron.TronBroadcastError && /may still go through/.test(firstTry.message) && ledger.pendingTron(CH.id)[0]?.failed === true, firstTry?.message)
  }

  for (const [code, label] of [['busy', 'SERVER_BUSY'], ['balance', 'balance is not sufficient (the first try spent it)']]) {
    e = await lostAnswer('b')
    node.broadcast = code
    r = await rejects(() => tron.rebroadcastTron(CH, e))
    const kept = ledger.pendingTron(CH.id)
    check(`L2 TRON: a resend refused with ${label} keeps the first try's record, still failed, and can be sent again`,
      r instanceof tron.TronBroadcastError && /may still go through/.test(r.message) && kept.length === 1 && kept[0].failed === true, r?.message?.slice(0, 80))
    g = await guard()
    check(`L2b ...so the next send waits instead of paying again (${code})`, /may still go through/.test(g?.message ?? ''), g?.message?.slice(0, 60))
  }
  await clearTron(); node.broadcast = 'busy'
  r = await rejects(() => tron.broadcastTronSend(key, tprep('c')))
  check('L2c ...while a FIRST broadcast the node refuses still drops its record ("Nothing was sent")', /Nothing was sent/.test(r?.message ?? '') && ledger.pendingTron(CH.id).length === 0)
  // "Too many requests" is no answer about a payment (2026-12-25).
  await lostAnswer('e'); node.tx = 'suspended'; node.asked = 0
  g = await guard()
  check('L2d while TronGrid refuses the lookup that could settle an earlier try, and refuses it again after the pause it names, the next send waits: "Couldn\'t check whether..."',
    /^Couldn't check whether your transaction from .* went through\. .*could pay twice/.test(g?.message ?? '') && node.asked === 2 && ledger.pendingTron(CH.id).length === 1, `asked ${node.asked} times; ${g?.message?.slice(0, 60)}`)
  node.tx = 'success'
  g = await guard()
  check('L2e ...and once it answers, the next send says first that the earlier one went through', g instanceof ledger.EarlierSendLanded, g?.message?.slice(0, 60))
  await clearTron(); node.broadcast = 'suspended'; node.posted = 0
  r = await rejects(() => tron.broadcastTronSend(key, tprep('e')))
  check('L2f a broadcast it refuses for too many requests goes out once, and "may still go through": its record is kept, marked failed',
    r instanceof tron.TronBroadcastError && /may still go through/.test(r.message) && node.posted === 1 && ledger.pendingTron(CH.id).map((p) => p.failed === true).join() === 'true', `${node.posted} sent; ${r?.message}`)
  // Its window over, a try's lost question let the next send by, as if what it asks for next were lost too: the
  // review of a second payment came up with nothing said of a first that had landed (reviews 2026-12-25).
  const cantSay = (x) => /^Couldn't check whether your transaction from .* went through\. .*could pay twice/.test(x?.message ?? '')
  {
    const wrong = []
    const real = Date.now
    for (const [tx, asked] of [['suspended', 2], ['silent', 1], ['bad gateway', 1], ['odd', 1]]) {
      await lostAnswer('e'); Object.assign(node, { tx, asked: 0 })
      Date.now = () => real() + 91_000
      try {
        g = await guard()
        const held = `asked ${node.asked} times, record failed: ${ledger.pendingTron(CH.id).map((p) => p.failed === true).join() || 'none'}`
        node.tx = 'success'
        const then = await guard()
        if (!cantSay(g) || held !== `asked ${asked} times, record failed: true` || !(then instanceof ledger.EarlierSendLanded)) wrong.push(`${tx}: ${g?.message?.slice(0, 60) ?? 'let through'}, ${held}; then ${then?.message?.slice(0, 60)}`)
      } finally {
        Date.now = real
      }
    }
    check('L2g ...and with an earlier try\'s window over, a question about it that gets no answer (refused twice, lost, a web page, an odd object) still stops the next send, in the same words, and the record stays; the next one asked says that the earlier one went through',
      wrong.length === 0, wrong.join(' | '))
  }
  // Shown by the node, and then the question how it ended refused, or not answered: "went through after all", of one that failed.
  {
    const wrong = []
    for (const [then, asked] of [['suspended', 3], ['silent', 2]]) {
      await lostAnswer('e'); Object.assign(node, { tx: 'out-of-energy', then, asked: 0 })
      g = await guard()
      const held = `asked ${node.asked} times, record failed: ${ledger.pendingTron(CH.id).map((p) => p.failed === true).join() || 'none'}`
      delete node.then
      const next = await guard()
      if (g instanceof ledger.EarlierSendLanded || !cantSay(g) || held !== `asked ${asked} times, record failed: true` || !/failed there, so nothing was paid/.test(next?.message ?? '')) wrong.push(`${then}: ${g?.message?.slice(0, 60) ?? 'let through'}, ${held}; then ${next?.message?.slice(0, 80)}`)
    }
    check('L2h ...nor is an earlier try the node shows said to have gone through while the wallet can\'t ask how it ended: the same words, which name it, the record kept, and the next one asked says that it failed and nothing was paid', wrong.length === 0, wrong.join(' | '))
  }
  // A stake action's transaction expires a minute after the node has built it, and this question can sit out a
  // pause: asked after the build, it ate into that minute and nothing showed it (review 2026-12-25).
  {
    const stake = await import('../src/lib/tronstake.ts')
    const actions = {
      freeze: () => stake.prepareFreeze(CH, key, 1_000_000n, 'ENERGY'),
      unfreeze: () => stake.prepareUnfreeze(CH, key, 1_000_000n, 'ENERGY'),
      vote: () => stake.prepareVote(CH, key, [{ address: 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', count: 1n }]),
      claim: () => stake.prepareClaimReward(CH, key),
      withdraw: () => stake.prepareWithdrawUnfrozen(CH, key),
    }
    const wrong = []
    for (const [name, prepare] of Object.entries(actions)) {
      await lostAnswer('f'); node.paths = []
      const held = await rejects(prepare)
      if (!/may still go through/.test(held?.message ?? '') || node.paths.join() !== 'gettransactionbyid') wrong.push(`${name}: asked ${node.paths.join(', ')}; ${held?.message?.slice(0, 50)}`)
    }
    delete node.paths
    check('L2i a stake action (stake, unstake, vote, claim, withdraw) asks about an earlier try before the node builds anything, and nothing is built while that one may still go through', wrong.length === 0, wrong.join(' | '))
  }
  // A payment can wait in the line for a pause of the service's to end, and the wallet be locked or erased meanwhile
  // (another window's Lock, say). It goes out all the same: its user confirmed it, and one that silently stayed would
  // leave its coins behind in a wallet erased the moment after. A lookup isn't asked: it names the address of a
  // wallet nobody has open (review 2026-12-25).
  {
    const sec = await import('../src/lib/securestore.ts')
    const wrong = []
    // what happens meanwhile, what comes after it, and how the ledger then has a first try and "Send again" (failed or not)
    const happens = {
      nothing: [() => {}, () => {}, ['false', 'false']],
      'a lock': [() => lockSecureStore(), () => unlockSecureStore(MN), ['false', 'true']],
      'a lock and an unlock': [async () => { lockSecureStore(); await unlockSecureStore(MN) }, () => {}, ['false', 'false']],
      'an erase': [() => sec.clearSecureStore(), () => unlockSecureStore(MN), ['', '']],
    }
    for (const [what, [meanwhile, after, left]] of Object.entries(happens)) {
      for (const again of [false, true]) {
        const first = await lostAnswer('c')
        if (!again) await clearTron()
        Object.assign(node, { broadcast: 'ok', tx: 'unseen' })
        tron.tronTuning.gapMs = 300
        await tron.tronTxSeen(CH, 'c'.repeat(64)) // the next request waits its 300 ms
        node.paths = []
        const lookup = tron.getTronAccount(CH, key.address).then(() => 'read', (x) => x.message)
        const going = (again ? tron.rebroadcastTron(CH, first) : tron.broadcastTronSend(key, tprep('c'))).catch((x) => x)
        await new Promise((ok) => setTimeout(ok, 100))
        const early = node.paths.length
        await meanwhile()
        r = await going
        const read = await lookup
        tron.tronTuning.gapMs = 0
        const sent = node.paths.join()
        delete node.paths
        await after()
        const record = ledger.pendingTron(CH.id).map((x) => x.failed === true).join()
        const right = what === 'nothing' ? sent === 'broadcasttransaction,getaccount' && read === 'read' : sent === 'broadcasttransaction' && read === 'The wallet was locked before this was looked up.'
        if (early !== 0 || !right || r !== 'c'.repeat(64) || record !== left[Number(again)]) wrong.push(`${what}${again ? ', Send again' : ''}: ${sent} (${early} before it), "${String(r?.message ?? r).slice(0, 50)}", the lookup "${read}", record failed: ${record || 'none'}`)
      }
    }
    await clearTron()
    check('L2j a payment still waiting its turn when the wallet is locked or erased goes out once all the same ("Send again" too), and a lookup waiting beside it is never asked; with nothing happening meanwhile both go', wrong.length === 0, wrong.join(' | '))
  }

  e = await lostAnswer('d')
  node.tx = 'out-of-energy'
  g = await guard()
  check('L3 TRON: a failed attempt that reached a block but failed there (OUT_OF_ENERGY) is not reported as "went through"',
    !(g instanceof ledger.EarlierSendLanded) && /failed there, so nothing was paid/.test(g?.message ?? '') && ledger.pendingTron(CH.id).length === 0, g?.message?.slice(0, 70))
  check('L3b ...and the send after that one goes ahead', (await guard()) === null)
  e = await lostAnswer('e')
  node.broadcast = 'expired'; node.tx = 'out-of-energy'
  r = await rejects(() => tron.rebroadcastTron(CH, e))
  check('L3c ...nor is a resend answered "expired" whose first try failed in a block', /failed there/.test(r?.message ?? '') && !(r instanceof tron.TronExpiredError) && ledger.pendingTron(CH.id).length === 0, r?.message?.slice(0, 60))
  // The node shows a transaction still in its pool with the result of its own
  // trial run, and its run in a block can end otherwise (review 2026-12-24).
  {
    const wrong = []
    for (const tx of ['trial failed, still waiting', 'trial failed, no receipt to be had']) {
      e = await lostAnswer('a')
      node.tx = tx
      g = await guard()
      const heldThen = ledger.pendingTron(CH.id).map((p) => p.failed === true).join()
      node.broadcast = 'dup'
      r = await tron.rebroadcastTron(CH, e).catch((x) => x)
      const heldAfter = ledger.pendingTron(CH.id).map((p) => p.failed === true).join()
      node.broadcast = 'expired'
      const late = await tron.rebroadcastTron(CH, e).catch((x) => x)
      const heldLate = ledger.pendingTron(CH.id).map((p) => p.failed === true).join()
      // its window over, it can't land: the next send isn't held for a day
      const real = Date.now
      Date.now = () => real() + 91_000
      const then = await guard().finally(() => { Date.now = real })
      const after = ledger.pendingTron(CH.id).length
      const ok = /may still go through/.test(g?.message ?? '') && !(g instanceof ledger.EarlierSendLanded) && heldThen === 'true' &&
        r instanceof tron.TronBroadcastError && /may still go through/.test(r.message) && heldAfter === 'true' &&
        late instanceof tron.TronBroadcastError && /couldn't ask whether it landed/.test(late.message) && heldLate === 'true' &&
        /failed there, so nothing was paid/.test(then?.message ?? '') && after === 0
      if (!ok) wrong.push(`${tx}: next send "${g?.message?.slice(0, 50)}" (${heldThen}), again "${String(r?.message ?? r).slice(0, 50)}" (${heldAfter}), expired "${String(late?.message ?? late).slice(0, 50)}" (${heldLate}), 91 s on "${then?.message?.slice(0, 60)}" (${after} left)`)
    }
    check('L3d ...while one still waiting whose trial run failed, or whose receipt can\'t be read, is no "nothing was paid, you can go ahead now": the next send waits and "Send again" says it may still go through, the record kept, until its window is over',
      wrong.length === 0, wrong.join(' | '))
    // its window over, "Send again" says what the next send's check says
    const again = []
    for (const tx of ['trial failed, still waiting', 'trial failed, no receipt to be had']) {
      for (const answer of ['dup', 'expired']) {
        for (const [ms, over] of [[89_000, false], [91_000, true]]) {
          e = await lostAnswer('a')
          node.tx = tx; node.broadcast = answer
          const real = Date.now
          Date.now = () => real() + ms
          r = await tron.rebroadcastTron(CH, e).catch((x) => x).finally(() => { Date.now = real })
          const left = ledger.pendingTron(CH.id).length
          const right = over ? /failed there, so nothing was paid/.test(r?.message ?? '') && left === 0 : r instanceof tron.TronBroadcastError && left === 1
          if (!right) again.push(`${tx}, ${answer}, ${ms / 1000} s on: "${String(r?.message ?? r).slice(0, 80)}" (${left} left)`)
        }
      }
    }
    check('L3e ...and from then on "Send again" says so too: it went on saying the payment may still go through, or that the wallet couldn\'t ask, where the next send\'s check said it had failed',
      again.length === 0, again.join(' | '))
    // another window settled it: nothing here says how long it can still land
    e = await lostAnswer('a')
    await clearTron()
    node.tx = 'trial failed, still waiting'; node.broadcast = 'dup'
    r = await tron.rebroadcastTron(CH, e).catch((x) => x)
    check('L3f ...and with no record of it left, "Send again" never says it failed there: it may still go through',
      r instanceof tron.TronBroadcastError && /may still go through/.test(r.message), String(r?.message ?? r).slice(0, 80))

    // A receipt lookup can sit out a pause the service names, and the payment reach its block in it.
    const landedWell = (id) => new Response(JSON.stringify({ id, blockNumber: 89152176, receipt: { result: 'SUCCESS' } }), { status: 200 })
    e = await lostAnswer('a')
    node.tx = 'trial failed, still waiting'; node.broadcast = 'dup'
    node.receipts = [suspended, landedWell]
    g = await guard()
    const keptThen = ledger.pendingTron(CH.id).length
    node.receipts = [suspended, landedWell]
    r = await tron.rebroadcastTron(CH, e).catch((x) => x)
    check('L3g ...nor is one that lands well while the receipt lookup sits out a pause: the next send\'s check says it went through after all, and "Send again" that it is sent. "Failed there, so nothing was paid. You can go ahead now" stood over it',
      g instanceof ledger.EarlierSendLanded && keptThen === 1 && r === 'a'.repeat(64) && ledger.pendingTron(CH.id)[0]?.failed !== true, `next send "${g?.message?.slice(0, 80)}" (${keptThen} on record), again "${String(r?.message ?? r).slice(0, 60)}"`)
    // its window ends while the lookup waits, and the node has no receipt yet
    const early = []
    for (const [what, answer] of [['the next send', null], ['"Send again", answered dup', 'dup'], ['"Send again", answered expired', 'expired']]) {
      e = await lostAnswer('a')
      node.tx = 'trial failed, still waiting'; node.broadcast = answer
      const real = Date.now
      const ends = ledger.pendingTron(CH.id)[0].holdUntil
      let clock = ends - 1_000
      Date.now = () => clock
      node.receipts = [() => { clock = ends + 1_000; return suspended() }]
      r = await (answer === null ? guard() : tron.rebroadcastTron(CH, e).catch((x) => x)).finally(() => { Date.now = real })
      const left = ledger.pendingTron(CH.id).length
      if (!/may still go through|couldn't ask whether it landed/.test(r?.message ?? '') || left !== 1) early.push(`${what}: "${String(r?.message ?? r).slice(0, 80)}" (${left} left)`)
    }
    delete node.receipts
    check('L3h ...nor one whose window ends while that lookup waits, with no receipt to be had yet: whether it can still land goes by the moment before the question, so it may still go through, and the record is kept', early.length === 0, early.join(' | '))
    // shown at the first question and not at the second: the node lets go of one no block has taken
    const real = Date.now
    const gone = []
    for (const [ms, says] of [[0, /may still go through/], [91_000, /went through after all/]]) {
      await lostAnswer('a'); Object.assign(node, { tx: 'success', then: 'unseen', asked: 0 })
      Date.now = () => real() + ms
      g = await guard().finally(() => { Date.now = real })
      if (!says.test(g?.message ?? '') || ledger.pendingTron(CH.id).length !== 1) gone.push(`${ms / 1000} s on: ${g?.message?.slice(0, 80) ?? 'let through'}`)
    }
    delete node.then
    check('L3i ...and one the node shows, and a moment later doesn\'t, is not said to have gone through while it can still land: the next send waits. Shown once its window is over, it is', gone.length === 0, gone.join(' | '))
  }
  // What the wallet says of a payment whose answer was lost, held against what became of it: 1,000 made-up ones. The
  // node has it or not, its trial run ends well or badly, a block takes it or none does, and it can end otherwise
  // there; the service refuses everything for five seconds now and then, and on every other connection one answer
  // in five is lost. Someone tries the next send, or "Send again", around the moments that matter. A wait is always
  // true, if the record stays. One the node still shows waiting, its trial run good, is let pass as "went through":
  // it can yet fail in its block (45 of the 353 times it is said here; known, and left). (81 of the 2,496 things
  // 2.9.3 says here are untrue: 43 times the next send is let through with no word of one that paid, 38 times one
  // that paid nothing "went through after all".)
  {
    const { onVirtualClock } = await import('./virtual-clock.mjs')
    const mockNode = globalThis.fetch
    const later = (ms) => new Promise((r) => setTimeout(r, ms))
    const generator = (n) => () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const said = { paid: 0, 'nothing was paid': 0, expired: 0, sent: 0, 'let through': 0, wait: 0 }
    const wrong = []
    const payment = (seed) => onVirtualClock(async (clock) => {
      const r = generator(seed)
      const at = clock.elapsed
      const chain = { ...CH, api: `https://payment-${seed}.test` } // a line of its own
      const ID = 'd'.repeat(64)
      const [trialWell, endsWell, slowReceipt] = [r() < 0.5, r() < 0.6, r() < 0.5 ? 0 : r() * 4_000]
      let has = r() < 0.2 ? Infinity : 0 // from when on the node has it
      let lands = has === 0 && r() < 0.85 ? r() * 59_000 : Infinity
      const now = () => (at() < has ? null : at() >= lands ? { well: endsWell } : at() < 60_000 ? { well: trialWell, waiting: true } : null)
      const refusing = []
      if (r() < 0.7) for (let t = r() * 6_000; t < 600_000; t += 5_000 - Math.log(1 - r()) * 6_000) refusing.push(t)
      const loses = r() < 0.5 ? 0.2 : 0 // how often an answer never arrives, or isn't one
      let shown = null
      globalThis.fetch = async (url) => {
        const path = new URL(String(url)).pathname.split('/').pop()
        await later(20 + r() * 300)
        const from = refusing.find((t) => at() >= t && at() < t + 5_000)
        const lost = r() < loses ? Math.floor(r() * 3) : null
        let answer = {}
        if (from === undefined && path === 'gettransactionbyid') {
          const is = now()
          if (lost === null) shown = is
          if (is !== null) answer = { txID: ID, ret: [{ contractRet: is.well ? 'SUCCESS' : 'OUT_OF_ENERGY' }] }
        } else if (from === undefined && path === 'gettransactioninfobyid') {
          if (at() >= lands + slowReceipt) answer = { id: ID, blockNumber: 1, receipt: { result: endsWell ? 'SUCCESS' : 'OUT_OF_ENERGY' } }
        } else if (from === undefined && at() >= 60_000) answer = { result: false, code: 'TRANSACTION_EXPIRATION_ERROR' }
        else if (from === undefined && now() !== null) answer = { result: false, code: 'DUP_TRANSACTION_ERROR' }
        else if (from === undefined) {
          answer = { result: true, txid: ID }
          has = at()
          lands = r() < 0.85 ? at() + r() * (60_000 - at()) : Infinity
        }
        const refusal = from === undefined ? null : `{"Error":"...the query server is suspended for ${Math.floor((from + 5_000 - at()) / 1_000)} s"}`
        await later(20 + r() * 100)
        if (lost === 0) throw new TypeError('fetch failed')
        if (lost !== null) return new Response(lost === 1 ? '<html>502 Bad Gateway</html>' : '{"message":"Service degraded"}', { status: lost === 1 ? 502 : 200 })
        return new Response(refusal ?? JSON.stringify(answer), { status: refusal === null ? 200 : 429 })
      }
      for (const p of ledger.pendingTron(CH.id)) await ledger.dropPending(p)
      const T = Date.now()
      await ledger.recordPending({ kind: 'tron', chainId: CH.id, txid: ID, to: 'x', expiration: T + 60_000, holdUntil: T + 90_000, ts: T, failed: true })
      const lostTry = new tron.TronBroadcastError('no answer', { txID: ID, raw_data: {}, raw_data_hex: '0a02aabb', signature: ['00'], visible: true })
      await later(Math.max(0, [Math.min(lands, 60_000), 60_000, 90_000, r() * 150_000][Math.floor(r() * 4)] - r() * 8_000))
      for (let told = false, n = 0; n < 20; n++) {
        const again = r() < 0.3 && ledger.pendingTron(CH.id).length > 0
        const x = await (again ? tron.rebroadcastTron(chain, lostTry).then(() => 'sent') : tron.assertNoTronInFlight(chain).then(() => 'let through')).catch((e) => e)
        const words = x?.message ?? x
        const what = said[x] !== undefined ? x : x instanceof ledger.EarlierSendLanded ? 'paid' : x instanceof tron.TronExpiredError ? 'expired' : /failed there, so nothing was paid/.test(words) ? 'nothing was paid' : 'wait'
        const pays = endsWell && lands < Infinity
        const right = { paid: pays || (shown !== null && shown.waiting === true && shown.well), 'nothing was paid': !pays, expired: !pays, 'let through': !pays || told, sent: has <= at(), wait: /busy|may still go through|Couldn't check|couldn't ask/.test(words) && ledger.pendingTron(CH.id).length === 1 }[what]
        said[what] += 1
        if (!right) wrong.push(`payment ${seed}, ${Math.round(at())} ms: "${String(words).slice(0, 70)}", and it ${pays ? `lands at ${Math.round(lands)}` : 'never pays'}`)
        if (what === 'sent') told = true
        else if (what !== 'wait') break
        await later(1_000 + r() * 20_000)
      }
      await later(30_000) // the line's own waits end here
    })
    lockSecureStore() // the ledger in memory alone: this clock can't wait for encryption
    Object.assign(tron.tronTuning, { gapMs: 350, countMs: 1_000 })
    for (let seed = 1; seed <= 1_000; seed++) await payment(seed)
    Object.assign(tron.tronTuning, { gapMs: 0, countMs: 0 })
    await unlockSecureStore(MN)
    globalThis.fetch = mockNode
    check('L3j ...and whatever becomes of such a payment, whenever the service refuses, and whichever answers are lost, nothing the next send\'s check or "Send again" says is untrue: never "nothing was paid" or a next send let through without a word of one that pays, never "went through" of one that didn\'t (but for one the node still shows waiting, its trial run good, which can yet fail in its block: known), and a wait keeps the record',
      wrong.length === 0 && Object.values(said).every((n) => n >= 50), `${wrong.length} wrong: ${wrong.slice(0, 3).join(' | ')}; said: ${JSON.stringify(said)}`)
  }

  // a node that sets the timestamp just short of the expiration
  await clearTron(); node.broadcast = 'neterr'; node.tx = 'unseen'
  const exp = Date.now() + 9 * 60_000
  await rejects(() => tron.broadcastTronSend(key, tprep('f', { expiration: exp, timestamp: exp - 1_000 })))
  const ent = ledger.pendingTron(CH.id)[0]
  check('L4 TRON: the hold lasts at least to the transaction\'s own expiration, whatever its unchecked timestamp says',
    ent !== undefined && ent.holdUntil >= exp, `holdUntil − expiration = ${Math.round(((ent?.holdUntil ?? 0) - exp) / 1000)} s`)
  {
    const real = Date.now
    Date.now = () => real() + 5 * 60_000
    const b = await ledger.tronInFlightBlock(CH.id, async () => false)
    Date.now = real
    check('L4b ...so five minutes on, unseen and still valid, it still holds the next send', b?.reason === 'pending')
  }
  await clearTron(); node.broadcast = 'neterr'
  // this clock 50 s fast: the node's 60 s window ends 10 s from "now" here
  await rejects(() => tron.broadcastTronSend(key, tprep('9', { expiration: Date.now() + 10_000, timestamp: Date.now() - 50_000 })))
  const ent2 = ledger.pendingTron(CH.id)[0]
  check('L4c ...and an honest node\'s 60 s window still holds a whole 60 s on a device clock running fast (BM3 kept)',
    ent2 !== undefined && ent2.holdUntil - Date.now() >= 60_000, `${Math.round(((ent2?.holdUntil ?? 0) - Date.now()) / 1000)} s`)
  await clearTron()
  key.zero()
  globalThis.fetch = mockRpc

  // --- Solana ---
  const devnet = sol.SOL_CHAINS['sol-devnet']
  const clearSol = async () => { for (const p of ledger.pendingSol('sol-devnet')) await ledger.dropPending(p) }
  const skey = sol.deriveSolKey(MN, 0, true)
  const unsigned = solLib.createTx(skey.address, [solLib.sys.transferSol({ source: skey.address, destination: '11111111111111111111111111111112', amount: 1n })], '11111111111111111111111111111111')
  const sprep = (lvbh) => ({ chain: devnet, asset: 'sol', to: '11111111111111111111111111111112', lastValidBlockHeight: lvbh, amount: 1n, feeLamports: 5000n, rentLamports: 0n, unsigned, blockhash: '11111111111111111111111111111111' })
  const solLost = async (lvbh = 4242) => {
    await clearSol(); net.sol = { send: 'neterr', status: 'unseen', height: 100 }
    return rejects(() => sol.broadcastSolSend(skey, sprep(lvbh)))
  }
  const sguard = () => sol.assertNoSolInFlight(devnet).then(() => null, (x) => x)

  let se = await solLost()
  net.sol = { send: 'slippage', status: 'unseen', height: 100 }
  let sr = await rejects(() => sol.rebroadcastSol(devnet, se.signature, se.signed))
  check('L5 Solana: a resend refused in its test run (a swap\'s slippage once the first try moved the price) keeps the record and the bytes',
    sr instanceof sol.SolBroadcastError && sr.signed === se.signed && /may still go through/.test(sr.message) && ledger.pendingSol('sol-devnet')[0]?.failed === true, sr?.message?.slice(0, 80))
  let sg = await sguard()
  check('L5b ...so the next send waits for the first try', /may still go through/.test(sg?.message ?? ''), sg?.message?.slice(0, 60))
  check('L5c ...and the refusal reads cleanly (no ".." where the node\'s text ends)', !/\.\./.test(sr?.message ?? ''), sr?.message)

  se = await solLost()
  net.sol = { send: 'ok', status: 'unseen', height: 100 }
  sr = await sol.rebroadcastSol(devnet, se.signature, se.signed).catch((x) => x)
  check('L6 Solana: a resend that goes out cleanly is a success and no longer flagged failed', sr === se.signature && ledger.pendingSol('sol-devnet')[0]?.failed === undefined)
  net.sol = { status: 'seen', height: 100 }
  sg = await sguard()
  check('L6b ...so once seen it is dropped, not reported as "went through after all"', sg === null && ledger.pendingSol('sol-devnet').length === 0, sg?.message?.slice(0, 60))

  se = await solLost()
  net.sol = { status: 'seen-failed', height: 100 }
  const st = await sol.settleSolAttempt(devnet, se.signature)
  sg = await sguard()
  check('L7 Solana: Back after a failed broadcast that landed but failed there: told once, and the next send goes ahead (no second refusal)',
    st === 'failed' && sg === null && ledger.pendingSol('sol-devnet').length === 0, sg?.message?.slice(0, 60))
  se = await solLost()
  net.sol = { status: 'seen', height: 100 }
  check('L7b ...and one that went through: shown as sent, record settled', (await sol.settleSolAttempt(devnet, se.signature)) === 'ok' && ledger.pendingSol('sol-devnet').length === 0)
  se = await solLost()
  net.sol = { status: 'unseen', height: 100 }
  check('L7c ...while one the network doesn\'t show yet keeps its record (it may still land)', (await sol.settleSolAttempt(devnet, se.signature)) === 'unseen' && ledger.pendingSol('sol-devnet').length === 1)
  for (const f of ['SolSendModal', 'SolSwapModal']) {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL(`../src/components/${f}.tsx`, import.meta.url), 'utf8')
    check(`L7d ${f}'s Back after a failed broadcast settles through settleSolAttempt`, /settleSolAttempt\(chain, signature\)/.test(src) && !/solTxStatus\(/.test(src))
  }

  // no recorded height: "blockhash not found" from a lagging node is not proof
  se = await solLost(Number.MAX_SAFE_INTEGER)
  net.sol = { send: 'expired', status: 'unseen', height: 100 }
  sr = await rejects(() => sol.rebroadcastSol(devnet, se.signature, se.signed))
  check('L8 Solana: with no block height on record, "blockhash not found" on a young attempt keeps the record (no proof it expired)',
    sr instanceof sol.SolBroadcastError && ledger.pendingSol('sol-devnet').length === 1, sr?.name)
  await clearSol(); net.sol = {}
  skey.zero()

  // --- UTXO ---
  const clearUtxo = async () => { for (const p of ledger.pendingUtxo('btc')) await ledger.dropPending(p) }
  const built = { txid: '7'.repeat(64), hex: '00', toAddress: 'bc1qpayee' }
  const client = (fn) => ({ broadcast: fn })
  const lost = async () => {
    await clearUtxo()
    await utxo.broadcastUtxo(client(async () => { throw new Error('mempool.space broadcast failed (HTTP 502)') }), CHAINS.btc, built).catch(() => null)
  }
  for (const [label, msg] of [
    ['"inputs missing or spent" (the first try spent them)', 'mempool.space: sendrawtransaction RPC error: {"code":-25,"message":"bad-txns-inputs-missingorspent"}'],
    ['rate limited', 'mempool.space: rate limited (HTTP 429)'],
  ]) {
    await lost()
    const ur = await utxo.broadcastUtxo(client(async () => { throw new Error(msg) }), CHAINS.btc, built).catch((x) => x)
    check(`L9 UTXO: a Retry refused with ${label} keeps the first try's record, failed, and is not "Nothing was sent"`,
      ur instanceof utxo.UtxoBroadcastError && ur.definite === false && !/Nothing was sent/.test(ur.message) && ledger.pendingUtxo('btc')[0]?.failed === true, ur?.message?.slice(0, 70))
    check(`L9b ...so the next send waits for it (${label.split(' ')[0]})`, (await ledger.utxoInFlightBlock('btc', async () => false))?.reason === 'pending')
  }
  await lost()
  await utxo.broadcastUtxo(client(async () => built.txid), CHAINS.btc, built)
  check('L10 UTXO: a Retry that goes out cleanly clears the failed flag', ledger.pendingUtxo('btc')[0]?.failed === undefined)
  check('L10b ...so once seen it is dropped, not reported as "went through after all"', (await ledger.utxoInFlightBlock('btc', async () => true)) === null && ledger.pendingUtxo('btc').length === 0)
  await lost()
  check('L10c ...while a Retry interrupted mid-flight leaves it failed (recorded failed before it goes out)',
    await (async () => {
      let during
      await utxo.broadcastUtxo(client(async () => { during = ledger.pendingUtxo('btc')[0]?.failed; throw new TypeError('Load failed') }), CHAINS.btc, built).catch(() => null)
      return during === true && ledger.pendingUtxo('btc')[0]?.failed === true
    })())

  // the failover: provider 1's answer is lost (it may have taken it), provider 2 refuses
  const prov = (name, fn) => ({ providerName: name, getTipHeight: async () => 100, broadcast: fn })
  const fc = createFailoverClient([
    prov('first', async () => { throw new TypeError('Load failed') }),
    prov('second', async () => { throw new Error('second: rate limited (HTTP 429)') }),
  ])
  await clearUtxo()
  const fr = await utxo.broadcastUtxo(fc, CHAINS.btc, built).catch((x) => x)
  check('L11 UTXO: a refusal from the next provider after one went quiet is not "Nothing was sent": the record stays, failed',
    fr instanceof utxo.UtxoBroadcastError && fr.definite === false && ledger.pendingUtxo('btc')[0]?.failed === true, fr?.message?.slice(0, 70))
  const fc2 = createFailoverClient([prov('only', async () => { throw new Error('only: sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met"}') })])
  await clearUtxo()
  const fr2 = await utxo.broadcastUtxo(fc2, CHAINS.btc, built).catch((x) => x)
  check('L11b ...while the first provider\'s own refusal is still definite', fr2 instanceof utxo.UtxoBroadcastError && fr2.definite === true && ledger.pendingUtxo('btc').length === 0)

  // BL1 end to end: the node's floor, through esplora, the failover and the broadcast's own sentence
  {
    const realFetch = globalThis.fetch
    globalThis.fetch = async () => new Response(`sendrawtransaction RPC error: {"code":-26,"message":"insufficient fee, rejecting replacement ${'b'.repeat(64)}, less fees than conflicting txs; 0.00000564 < 0.00001046"}`, { status: 400 })
    const ep = new EsploraProvider({ name: 'mock', kind: 'esplora', base: 'https://esplora.invalid/api', pageSize: 50 }, CHAINS.btc)
    await clearUtxo()
    const br = await utxo.broadcastUtxo(createFailoverClient([ep]), CHAINS.btc, { txid: '8'.repeat(64), hex: '00', toAddress: 'bc1qpayee' }, { replaces: '9'.repeat(64) }).catch((x) => x)
    globalThis.fetch = realFetch
    check('L12 Speed up: the floor a node names is read from the message the failed step shows (BL1 end to end; "Rebuild at the required fee" never appeared)',
      utxo.replacementFloorFrom(br?.message ?? '', 8) === 1046n, br?.message)
  }
  await clearUtxo()
  globalThis.fetch = mockRpc
}

console.log('--- M. two Solana servers: either can serve a read, neither alone ends a hold (review 2026-10-29) ---')
{
  const mockRpc = globalThis.fetch
  const MAIN = sol.SOL_CHAINS.sol
  const [A, B] = MAIN.rpcs
  check('M1 Solana mainnet asks publicnode, then Pocket Network\'s public gateway', MAIN.rpcs.join() === 'https://solana-rpc.publicnode.com,https://solana.api.pocket.network', MAIN.rpcs.join())
  // each server's own behaviour: 'down' (no answer), a height, a status, a send outcome
  const srv = {}
  const reset = () => {
    srv[A] = { height: 1000, status: 'unseen', send: 'ok' }
    srv[B] = { height: 1000, status: 'unseen', send: 'ok' }
  }
  const asked = []
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    const me = srv[u]
    if (me === undefined) throw new Error(`unexpected server ${u}`)
    const { id, method, params } = JSON.parse(init.body)
    asked.push(`${u === A ? 'A' : 'B'}:${method}`)
    if (me.down) throw new TypeError('Load failed')
    switch (method) {
      case 'getEpochInfo': return reply(id, { result: { blockHeight: me.height, absoluteSlot: me.height + 22_000_000, epoch: 500 } })
      case 'getSignatureStatuses':
        return reply(id, { result: { context: { slot: 1 }, value: [me.status === 'unseen' ? null : { slot: 1, confirmations: null, err: me.status === 'failed' ? { InstructionError: [0, { Custom: 1 }] } : null, confirmationStatus: 'confirmed' }] } })
      case 'sendTransaction':
        if (me.send === 'refused') return reply(id, { error: { code: -32002, message: 'Transaction simulation failed: Attempt to debit an account but found no record of a prior credit.' } })
        return reply(id, { result: me.sig ?? sigOf(params[0]) })
      case 'getBalance': return reply(id, { result: { context: { slot: 1 }, value: 4_200_000 } })
      default: return reply(id, { error: { code: -32601, message: `mock: no ${method}` } })
    }
  }
  const clearMain = async () => { for (const p of ledger.pendingSol(MAIN.id)) await ledger.dropPending(p) }
  // these checks ask about each moment on its own; M6 turns the rest back on
  const savedRest = sol.solRpcTuning.restMs
  sol.solRpcTuning.restMs = 0
  const rec = async (sig, lvbh, extra = {}) => {
    const p = { kind: 'sol', chainId: MAIN.id, signature: sig, ts: Date.now() - 30_000, lastValidBlockHeight: lvbh, ...extra }
    await ledger.recordPending(p)
    return p
  }
  const guard = () => sol.assertNoSolInFlight(MAIN).then(() => null, (e) => e)

  reset(); srv[A].down = true
  const bal = await sol.getSolBalance(MAIN, 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk').catch((e) => e)
  check('M2 with publicnode down, a read is answered by the second server', bal === 4_200_000n, String(bal?.message ?? bal))

  // the hold ends on the LOWER height: one server can't end it early
  reset(); await clearMain(); await rec('M3', 1500)
  srv[A].height = 1600; srv[B].height = 1490
  const held = await guard()
  check('M3 one server reports the chain past an attempt\'s last valid height, the other doesn\'t: the send is still held',
    /may still go through/.test(held?.message ?? ''), held?.message?.slice(0, 60) ?? 'released!')
  srv[B].height = 1510
  const freed = await guard()
  check('M3b ...and once both are past it, the attempt that never showed is released', freed === null && ledger.pendingSol(MAIN.id).length === 0, freed?.message)

  // "landed" or "unseen" counts only when every server that answers agrees
  reset(); await clearMain(); await rec('M4', 5000)
  srv[A].status = 'ok'; srv[B].status = 'unseen'
  const split = await guard()
  check('M4 one server says the attempt landed, the other has never seen it: the wallet says it couldn\'t check, and holds',
    /Couldn't check whether your send/.test(split?.message ?? '') && ledger.pendingSol(MAIN.id).length === 1, split?.message?.slice(0, 60))
  srv[B].status = 'ok'
  const agreed = await guard()
  check('M4b ...both say it landed: the record is settled', agreed === null && ledger.pendingSol(MAIN.id).length === 0, agreed?.message)
  reset(); await clearMain(); await rec('M4c', 5000); srv[A].down = true; srv[B].status = 'ok'
  const oneUp = await guard()
  check('M4c with one server down, the other\'s answer is used (no worse than one server)', oneUp === null && ledger.pendingSol(MAIN.id).length === 0, oneUp?.message)
  reset()
  check('M4d the status lookups and the height ask both servers', ['A:getSignatureStatuses', 'B:getSignatureStatuses'].every((m) => asked.includes(m)) && ['A:getEpochInfo', 'B:getEpochInfo'].every((m) => asked.includes(m)))

  // Pruning servers (2026-11-18): Pocket said "never seen" for 11 of 24 asks
  // about a confirmed, 16-hour-old transaction that publicnode showed every
  // time. A failed attempt past its window can no longer land, so one server
  // showing it is the answer: it went through.
  const late = async (sig) => await rec(sig, 500, { ts: Date.now() - 6 * 3600 * 1000, failed: true, to: '11111111111111111111111111111112' })
  reset(); await clearMain(); await late('M4e')
  srv[A].status = 'ok'; srv[B].status = 'unseen'
  const lateA = await guard()
  check('M4e a send that got no clear answer, retried hours later: one server still shows it, the other has pruned it → "went through after all" (it went ahead unsaid before)',
    lateA instanceof ledger.EarlierSendLanded && /went through after all/.test(lateA.message) && ledger.pendingSol(MAIN.id).length === 1, lateA?.message?.slice(0, 70) ?? 'went ahead!')
  reset(); await clearMain(); await late('M4f')
  srv[A].status = 'unseen'; srv[B].status = 'ok'
  const lateB = await guard()
  check('M4f ...whichever server is the one that still has it', lateB instanceof ledger.EarlierSendLanded && lateB.entry.signature === 'M4f', lateB?.message?.slice(0, 70) ?? 'went ahead!')
  await ledger.dismissLanded(lateB.entry)
  check('M4g ...and once dismissed, the next send goes ahead', (await guard()) === null && ledger.pendingSol(MAIN.id).length === 0)
  reset(); await clearMain(); await late('M4h')
  const neither = await guard()
  check('M4h no server shows it: it never landed, and is forgotten', neither === null && ledger.pendingSol(MAIN.id).length === 0, neither?.message)
  reset(); await clearMain(); await rec('M4i', 5000, { ts: Date.now(), failed: true })
  srv[A].status = 'ok'; srv[B].status = 'unseen'
  const young = await guard()
  check('M4i inside its window nothing changed: servers that disagree settle nothing, and the send is held',
    !(young instanceof ledger.EarlierSendLanded) && /Couldn't check whether your send/.test(young?.message ?? '') && ledger.pendingSol(MAIN.id).length === 1, young?.message?.slice(0, 60))
  reset(); await clearMain(); await late('M4j')
  srv[A].down = true; srv[B].status = 'unseen'
  const oneQuiet = await guard()
  check('M4j one server down and the other without it: "never seen" needs every server\'s word, so the record is kept for the next check',
    oneQuiet === null && ledger.pendingSol(MAIN.id).some((p) => p.signature === 'M4j' && p.failed === true), oneQuiet?.message)
  srv[A].down = false; srv[A].status = 'ok'
  const backUp = await guard()
  check('M4j2 ...and when the quiet server is back and shows it, the retry is told', backUp instanceof ledger.EarlierSendLanded && backUp.entry.signature === 'M4j', backUp?.message?.slice(0, 60) ?? 'went ahead!')
  {
    // the ledger's own rule, whatever the engine: only SeenBySome counts, only outside the window
    await clearMain(); await late('M4k')
    const other = await ledger.solInFlightBlock(MAIN.id, async () => { throw new Error('rpc down') }, async () => 1000)
    const some = await ledger.solInFlightBlock(MAIN.id, async () => { throw new ledger.SeenBySome('servers disagree') }, async () => 1000)
    check('M4k a lookup that simply failed still decides nothing (kept for the next check); SeenBySome reads as landed',
      other === null && some?.reason === 'landed' && some.entry.signature === 'M4k' && ledger.pendingSol(MAIN.id).length === 1)
    await clearMain()
  }

  // a refusal after the first server went quiet proves nothing
  reset(); await clearMain()
  srv[A].down = true; srv[B].send = 'refused'
  const entry = await rec('M5', 9_999_999)
  const quiet = await rejects(() => sol.submitSolTx(MAIN, 'M5', 'AAAA', entry))
  check('M5 publicnode goes quiet, then Pocket refuses: "it may still go through", and the record stays (marked failed)',
    quiet instanceof sol.SolBroadcastError && /may still go through/.test(quiet.message) && ledger.pendingSol(MAIN.id).some((p) => p.signature === 'M5' && p.failed === true),
    quiet?.message?.slice(0, 70))
  reset(); await clearMain()
  srv[A].send = 'refused'; srv[B].send = 'refused'
  const entry2 = await rec('M5b', 9_999_999)
  const both = await rejects(() => sol.submitSolTx(MAIN, 'M5b', 'AAAA', entry2))
  check('M5b both servers refuse in their test run: "Nothing was sent", and the record goes',
    /Nothing was sent/.test(both?.message ?? '') && !ledger.pendingSol(MAIN.id).some((p) => p.signature === 'M5b'), both?.message?.slice(0, 70))
  reset(); await clearMain()
  srv[A].send = 'refused'
  srv[B].sig = 'M5c'
  const entry3 = await rec('M5c', 9_999_999)
  const second = await sol.submitSolTx(MAIN, 'M5c', 'AAAA', entry3).catch((e) => e)
  check('M5c the first server refuses (a lagging node, say) and the second takes it: sent', second === 'M5c', String(second?.message ?? second))
  await clearMain()

  // a server that gave no answer rests, so it doesn't cost every call its deadline
  sol.solRpcTuning.restMs = 60_000
  const ADDR = 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk'
  const callsSince = (n, who) => asked.slice(n).filter((c) => c.startsWith(`${who}:`)).length
  // the clock is moved, not waited for: a rest of 60 ms was over on a busy machine before it was looked at
  const realNow = Date.now
  let ahead = 0
  Date.now = () => realNow() + ahead
  const wake = async () => { ahead += 61_000 }
  reset(); await wake()
  srv[A].down = true
  await sol.getSolBalance(MAIN, ADDR)
  let mark = asked.length
  const rested = await sol.getSolBalance(MAIN, ADDR).catch((e) => e)
  check('M6 once the first server gave no answer, the next call goes straight to the second',
    rested === 4_200_000n && callsSince(mark, 'A') === 0 && callsSince(mark, 'B') === 1, `${callsSince(mark, 'A')} / ${callsSince(mark, 'B')}`)
  srv[A].down = false; await wake()
  mark = asked.length
  await sol.getSolBalance(MAIN, ADDR)
  check('M6b ...and when its rest is over it is asked first again', callsSince(mark, 'A') === 1 && callsSince(mark, 'B') === 0)
  reset(); await wake()
  srv[A].down = true
  await sol.getSolBalance(MAIN, ADDR)
  srv[A].down = false
  srv[B].send = 'refused'
  mark = asked.length
  const entry4 = await rec('M6c', 9_999_999)
  const refusedAwake = await rejects(() => sol.submitSolTx(MAIN, 'M6c', 'AAAA', entry4))
  check('M6c a refusal from the server that is awake is final when the resting one was never asked: "Nothing was sent", and it isn\'t woken for nothing',
    /Nothing was sent/.test(refusedAwake?.message ?? '') && callsSince(mark, 'A') === 0, refusedAwake?.message?.slice(0, 60))
  await clearMain()
  reset(); await wake()
  srv[A].down = true
  await sol.getSolBalance(MAIN, ADDR)
  srv[A].down = false; srv[B].down = true
  mark = asked.length
  const lastResort = await sol.getSolBalance(MAIN, ADDR).catch((e) => e)
  check('M6d if the awake server goes quiet too, the resting one is still asked', lastResort === 4_200_000n && callsSince(mark, 'A') === 1, String(lastResort?.message ?? lastResort))
  reset(); await wake()
  srv[A].down = true; srv[B].down = true
  const allQuiet = await rejects(() => sol.getSolBalance(MAIN, ADDR))
  check('M6e nobody answering still reads as "couldn\'t reach the network"', /Couldn't reach/.test(allQuiet?.message ?? ''), allQuiet?.message?.slice(0, 60))
  // the rest is for reads: one server must never end a hold, so the guard asks both
  reset(); await clearMain(); await wake()
  srv[A].down = true
  await sol.getSolBalance(MAIN, ADDR)
  srv[A].down = false
  mark = asked.length
  await sol.getSolBalance(MAIN, ADDR)
  const stillResting = callsSince(mark, 'A') === 0
  await rec('M6f', 1500)
  srv[A].height = 1490; srv[B].height = 1600
  mark = asked.length
  const heldByResting = await guard()
  check('M6f the double-pay guard still asks a resting server, so it can hold a send the other server would release',
    stillResting && callsSince(mark, 'A') > 0 && /may still go through/.test(heldByResting?.message ?? ''), heldByResting?.message?.slice(0, 60) ?? 'released!')
  await clearMain()
  sol.solRpcTuning.restMs = savedRest
  Date.now = realNow
  globalThis.fetch = mockRpc
}

console.log('--- N. two windows crossing: a re-read never undoes this window\'s own "failed" mark (review 2026-12-09) ---')
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const utxo = await import('../src/lib/utxosend.ts')
  const tick = () => new Promise((r) => setTimeout(r, 30))
  const clearUtxo = async () => { for (const id of ['btc', 'ltc']) for (const p of ledger.pendingUtxo(id)) await ledger.dropPending(p) }
  // a window for the store to listen on; storage events go to window A's listener only
  const listeners = []
  globalThis.window = {
    addEventListener: (type, fn) => { if (type === 'storage') listeners.push(fn) },
    removeEventListener: (type, fn) => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1) },
  }
  lockSecureStore()
  await unlockSecureStore(MN)
  const toA = listeners.at(-1)
  const windowB = await import('../src/lib/securestore.ts?window=crossing-b')
  await windowB.unlockSecureStore(MN)
  // the store's decrypt, held open on cue so a write can land while it runs
  const realDecrypt = crypto.subtle.decrypt
  let gate = null
  crypto.subtle.decrypt = function (...args) {
    const result = realDecrypt.apply(this, args)
    const g = gate
    if (g === null) return result
    gate = null
    g.reached()
    return g.held.then(() => result)
  }

  const TX = 'c1'.repeat(32)
  const built = { txid: TX, hex: '00', toAddress: 'bc1qpayee' }
  const LOST = 'mempool.space broadcast failed (HTTP 502)'
  const SPENT = 'mempool.space: sendrawtransaction RPC error: {"code":-25,"message":"bad-txns-inputs-missingorspent"}'
  const onDisk = async () => { await windowB.refreshSecure('pending'); return (windowB.secureGet('pending') ?? []).find((p) => p.txid === TX) }
  /** The first try's answer is lost; with `cross`, window B writes the ledger just before, and A's re-read is decrypting when A marks the try failed. */
  const firstTry = async (cross) => {
    await clearUtxo()
    await tick()
    let release = () => {}
    const r = await utxo.broadcastUtxo({
      broadcast: async () => {
        if (cross) {
          await tick() // A's record has reached the disk
          await windowB.refreshSecure('pending')
          windowB.secureSet('pending', [...(windowB.secureGet('pending') ?? []), { kind: 'utxo', chainId: 'ltc', txid: 'c2'.repeat(32), to: 'ltc1qother', ts: Date.now() }])
          await windowB.securePersisted('pending')
          const reached = new Promise((ok) => { gate = { reached: ok, held: new Promise((go) => { release = go }) } })
          toA({ key: 'kailah.sec.pending' })
          await reached
        }
        throw new Error(LOST)
      },
    }, CHAINS.btc, built).catch((e) => e)
    release()
    await tick()
    await tick()
    return r
  }

  for (const cross of [false, true]) {
    const tag = cross ? 'N' : 'Nc'
    const what = cross ? 'with the crossing' : 'control, no crossing'
    const r1 = await firstTry(cross)
    const mine = ledger.pendingUtxo('btc').find((p) => p.txid === TX)
    const disk = await onDisk()
    check(`${tag}1 (${what}) the lost answer leaves the attempt failed in this window's memory, as on disk`,
      r1 instanceof utxo.UtxoBroadcastError && r1.definite === false && mine?.failed === true && disk?.failed === true,
      `memory ${mine === undefined ? 'none' : mine.failed === true ? 'failed' : 'clean'}, disk ${disk === undefined ? 'none' : disk.failed === true ? 'failed' : 'clean'}`)
    // Retry in A (SendModal calls broadcastUtxo without re-reading); a node says the coins are spent
    const r2 = await utxo.broadcastUtxo({ broadcast: async () => { throw new Error(SPENT) } }, CHAINS.btc, built).catch((e) => e)
    check(`${tag}2 (${what}) a refused Retry says the first try may still have gone through, never "Nothing was sent"`,
      r2 instanceof utxo.UtxoBroadcastError && r2.definite === false && /may still have gone through/.test(r2.message) && !/Nothing was sent/.test(r2.message), r2?.message?.slice(0, 80))
    const held = await ledger.utxoInFlightBlock('btc', async () => false)
    check(`${tag}3 (${what}) ...so the next send waits for the first try`, held?.reason === 'pending' && held.entry.txid === TX, held === null ? 'allowed at once' : held.reason)
    const landed = await ledger.utxoInFlightBlock('btc', async () => true)
    check(`${tag}4 (${what}) ...and if the first try landed, the next send says it went through after all`, landed?.reason === 'landed', landed === null ? 'allowed, no notice' : landed.reason)
  }

  // second line, in broadcastUtxo itself: an entry already on record for the
  // same transaction, flagged or not, makes this a later try
  await clearUtxo()
  await tick()
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: TX, to: 'bc1qpayee', ts: Date.now() })
  const r3 = await utxo.broadcastUtxo({ broadcast: async () => { throw new Error(SPENT) } }, CHAINS.btc, built).catch((e) => e)
  const kept = ledger.pendingUtxo('btc').find((p) => p.txid === TX)
  check('N5 a try of a transaction already on record (even unflagged) is a later try: its refusal is not "Nothing was sent", and the record stays, failed',
    r3 instanceof utxo.UtxoBroadcastError && r3.definite === false && !/Nothing was sent/.test(r3.message) && kept?.failed === true, r3?.message?.slice(0, 70))
  await clearUtxo()
  await tick()
  const r4 = await utxo.broadcastUtxo({ broadcast: async () => { throw new Error(SPENT) } }, CHAINS.btc, built).catch((e) => e)
  check('N5b ...while a first try the node refuses is still "Nothing was sent", with no record left', r4 instanceof utxo.UtxoBroadcastError && r4.definite === true && /Nothing was sent/.test(r4.message) && ledger.pendingUtxo('btc').length === 0)

  crypto.subtle.decrypt = realDecrypt
  windowB.lockSecureStore()
  await clearUtxo()
  await tick()
  lockSecureStore()
  delete globalThis.window
  await unlockSecureStore(MN)
}

console.log('--- O. a broadcast that settles after an erase writes nothing into the next wallet (review 2026-12-09) ---')
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const utxo = await import('../src/lib/utxosend.ts')
  const { sentToAddresses } = await import('../src/lib/sentlog.ts')
  const sec = await import('../src/lib/securestore.ts')
  const tick = () => new Promise((r) => setTimeout(r, 30))
  const OTHER = 'legal winner thank year wave sausage worth useful legal winner thank yellow'
  const TX = 'e1'.repeat(32)
  const PAYEE = 'bc1qfirstwalletpayee'
  const clearUtxo = async () => { for (const p of ledger.pendingUtxo('btc')) await ledger.dropPending(p) }
  /** A broadcast whose answer comes only when `settle` is called. */
  const slowBroadcast = (answer) => {
    let settle = () => {}
    const settled = new Promise((go) => { settle = go })
    const result = utxo.broadcastUtxo({ broadcast: async () => { await settled; return answer() } }, CHAINS.btc, { txid: TX, hex: '00', toAddress: PAYEE }).catch((e) => e)
    return { settle, result }
  }
  // what another window unlocked with `mnemonic` finds on disk
  const diskOf = async (mnemonic) => {
    const w = await import(`../src/lib/securestore.ts?window=disk-${Math.random()}`)
    await w.unlockSecureStore(mnemonic)
    const out = { pending: w.secureGet('pending') ?? [], sentto: w.secureGet('sentto') ?? {} }
    w.lockSecureStore()
    return out
  }
  const mentions = (x) => JSON.stringify(x).includes(TX) || JSON.stringify(x).includes(PAYEE)

  await clearUtxo()
  await tick()
  for (const [label, answer] of [
    ['gives up (no answer)', () => { throw new Error('mempool.space broadcast failed (HTTP 502)') }],
    ['is refused', () => { throw new Error('mempool.space: sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met"}') }],
    ['goes out', () => TX],
  ]) {
    await unlockSecureStore(MN)
    await clearUtxo()
    await tick()
    const b = slowBroadcast(answer)
    // until it is on the ledger, however busy this machine is
    for (let i = 0; i < 100 && !ledger.pendingUtxo('btc').some((p) => p.txid === TX); i++) await tick()
    await sec.securePersisted('pending')
    const recorded = ledger.pendingUtxo('btc').some((p) => p.txid === TX)
    sec.clearSecureStore() // Erase, as Shell runs it
    await unlockSecureStore(OTHER) // ...and another wallet restored
    await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: 'e2'.repeat(32), to: 'bc1qsecondwallet', ts: Date.now() })
    b.settle()
    await b.result
    await tick()
    await sec.securePersisted('pending')
    await sec.securePersisted('sentto')
    const disk = await diskOf(OTHER)
    check(`O1 erase, restore another wallet, then the first wallet's broadcast ${label}: the second wallet's ledger and send log hold nothing of it, in memory or on disk`,
      recorded && !ledger.pendingUtxo('btc').some((p) => p.txid === TX) && !sentToAddresses('btc').includes(PAYEE) && !mentions(disk) && disk.pending.some((p) => p.txid === 'e2'.repeat(32)),
      `memory ${ledger.pendingUtxo('btc').map((p) => p.txid.slice(0, 4)).join(',')}; disk ${disk.pending.filter((p) => p.txid !== undefined).map((p) => p.txid.slice(0, 4)).join(',')}; sent ${sentToAddresses('btc').join(',')}`)
    sec.clearSecureStore()
  }

  // the same wallet locked and unlocked meanwhile: the late "failed" mark must still land
  await unlockSecureStore(MN)
  await clearUtxo()
  await tick()
  const b = slowBroadcast(() => { throw new Error('mempool.space broadcast failed (HTTP 502)') })
  await tick()
  lockSecureStore()
  await unlockSecureStore(MN)
  b.settle()
  await b.result
  await tick()
  const disk = await diskOf(MN)
  check('O2 locked and unlocked again (the same wallet) while the broadcast ran: its late "failed" mark still lands, in memory and on disk',
    ledger.pendingUtxo('btc').find((p) => p.txid === TX)?.failed === true && disk.pending.find((p) => p.txid === TX)?.failed === true && sentToAddresses('btc').includes(PAYEE))
  await clearUtxo()
  await tick()

  // every engine's late writes go through the same helpers with the entry it
  // recorded: none of them may reach another wallet
  const entries = [
    { kind: 'evm', chainId: 8453, nonce: 3, hash: H(0xe3), to: '0x000000000000000000000000000000000000dEaD', ts: Date.now() },
    { kind: 'sol', chainId: 'sol', signature: 'e4'.repeat(32), to: 'So1ana', ts: Date.now() },
    { kind: 'tron', chainId: 'tron', txid: 'e5'.repeat(32), to: 'Tron', expiration: Date.now() + 60_000, holdUntil: Date.now() + 120_000, ts: Date.now() },
    { kind: 'utxo', chainId: 'btc', txid: 'e6'.repeat(32), to: 'bc1q', ts: Date.now() },
  ]
  for (const e of entries) await ledger.recordPending(e)
  const { recordSentTo } = await import('../src/lib/sentlog.ts')
  const wallet = sec.storeWallet()
  await tick()
  sec.clearSecureStore()
  await unlockSecureStore(OTHER)
  for (const e of entries) { await ledger.markPendingFailed(e); await ledger.markPendingSent(e); await ledger.dismissLanded(e) }
  for (const e of entries) await ledger.markPendingFailed(e)
  recordSentTo('sol', 'So1anaLatePayee', wallet)
  await tick()
  const after = await diskOf(OTHER)
  check('O3 the ledger helpers every engine calls after its broadcast (failed, sent, dismissed) ignore an entry recorded under another wallet; so does the send log',
    ledger.pendingEvm(8453).length === 0 && ledger.pendingSol('sol').length === 0 && ledger.pendingTron('tron').length === 0 && ledger.pendingUtxo('btc').length === 0 &&
      after.pending.length === 0 && !sentToAddresses('sol').includes('So1anaLatePayee'), JSON.stringify(after).slice(0, 120))
  const { readFileSync } = await import('node:fs')
  const src = (f) => readFileSync(new URL(`../src/lib/${f}`, import.meta.url), 'utf8')
  check('O4 each engine\'s broadcast names the wallet it began under when it trusts the address it paid',
    ['utxosend.ts', 'evm.ts', 'sol.ts', 'tron.ts'].every((f) => {
      const calls = [...src(f).matchAll(/recordSentTo\(([^)]*)\)/g)]
      return calls.length > 0 && calls.every((m) => /,\s*wallet\s*$/.test(m[1]))
    }))
  sec.clearSecureStore()
  await unlockSecureStore(MN)
}

// ===========================================================================
// Two windows of the wallet, each with its own memory and the same storage:
// window A is this process's store and ledger; window B is a separate copy
// of both modules (securestore.ts and pending.ts loaded again from a scratch
// folder), as another tab would run them. Nothing tells either window that
// the other wrote (no storage events here), as when the event hasn't arrived.
const scratchDirs = []
const openWindow = async (label) => {
  const { mkdtempSync, copyFileSync, symlinkSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL, fileURLToPath } = await import('node:url')
  const dir = mkdtempSync(join(tmpdir(), `kailah-window-${label}-`))
  scratchDirs.push(dir)
  for (const f of ['securestore.ts', 'pending.ts']) copyFileSync(new URL(`../src/lib/${f}`, import.meta.url), join(dir, f))
  symlinkSync(fileURLToPath(new URL('../node_modules', import.meta.url)), join(dir, 'node_modules'), 'dir')
  const store = await import(pathToFileURL(join(dir, 'securestore.ts')).href)
  const pending = await import(pathToFileURL(join(dir, 'pending.ts')).href)
  await store.unlockSecureStore(MN)
  return { store, pending }
}
const secA = await import('../src/lib/securestore.ts')
/** The ledger as storage holds it, every item (read through window B's store). */
const diskItems = async (B) => {
  await B.store.refreshSecure('pending')
  const v = B.store.secureGet('pending')
  return Array.isArray(v) ? v : []
}
/** Every UTXO attempt off the ledger, from storage (other items stay). */
const clearUtxoEverywhere = async () => {
  await secA.refreshSecure('pending')
  for (const id of ['btc', 'ltc', 'doge']) for (const p of ledger.pendingUtxo(id)) await ledger.dropPending(p)
  await secA.securePersisted('pending')
}

console.log('--- P. a send another window records during a review is caught at Confirm (review 2026-12-11) ---')
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const utxo = await import('../src/lib/utxosend.ts')
  const B = await openWindow('p')
  const A_TX = 'a7'.repeat(32)
  const P1 = 'b7'.repeat(32)
  const P2 = 'b8'.repeat(32)
  const ORIG = 'a6'.repeat(32)
  const realNow = Date.now
  let clockOffset = 0
  Date.now = () => realNow() + clockOffset

  /** Window A's send form up to its review: the gate, then the in-flight check (the scan follows). */
  const formA = async (account = 'seed', chainId = 'btc') => {
    const gate = await ledger.ledgerGate?.('utxo', chainId, account)
    const block = await ledger.utxoInFlightBlock(chainId, async () => false, account)
    return { gate, block }
  }
  /** Window A's Confirm: a first try under the form's gate. `went`: the bytes were handed to the network. */
  const confirmA = async (gate, { account = 'seed', chainId = 'btc', txid = A_TX, replaces, answer = () => txid, laterTry } = {}) => {
    let went = false
    const r = await utxo
      .broadcastUtxo({ broadcast: async () => { went = true; return answer() } }, CHAINS[chainId], { txid, hex: '00', toAddress: 'payee-of-a' },
        { account, ...(gate !== undefined && { gate }), ...(replaces !== undefined && { replaces }), ...(laterTry !== undefined && { laterTry }) })
      .then((t) => t, (e) => e)
    await secA.securePersisted('pending')
    return { went, r }
  }
  const refused = (c) => !c.went && c.r?.name === 'AnotherTryRecorded'
  const said = (c) => (c.went ? `sent (${String(c.r?.message ?? c.r).slice(0, 40)})` : `${c.r?.name}: ${String(c.r?.message).slice(0, 60)}`)
  /** Window B records a send, as its broadcast does before the bytes go out (under B's form's gate, if given). */
  const sendB = async (txid = P1, { account = 'seed', chainId = 'btc', gate } = {}) => {
    await B.store.refreshSecure('pending') // so that B's own write is right on any build
    await B.pending.recordPending({ kind: 'utxo', chainId, txid, to: 'bc1qpaidbyb', ts: Date.now(), ...(account !== undefined && { account }) }, gate !== undefined ? { gate } : {})
    await B.store.securePersisted('pending')
  }
  const onDisk = async (txid) => (await diskItems(B)).some((p) => p.txid === txid)

  // P1: the gap. B sends P1 during A's review; a later Continue (here in B)
  // sees P1 on the network and drops its entry; A's Confirm must still refuse.
  await clearUtxoEverywhere()
  let f = await formA()
  await sendB()
  await B.pending.ledgerGate?.('utxo', 'btc', 'seed') // a real Continue takes its gate first (P9)
  await B.pending.utxoInFlightBlock('btc', async () => true, 'seed')
  await B.store.securePersisted('pending')
  const dropped = !(await onDisk(P1))
  let c = await confirmA(f.gate)
  check('P1 window B sends during window A\'s review and a later Continue drops its entry (the network shows it): A\'s Confirm refuses, sends nothing and records nothing',
    f.block === null && dropped && refused(c) && !(await onDisk(A_TX)), `${dropped ? 'entry dropped' : 'entry kept'}; ${said(c)}`)
  check('P1b ...in plain words that say no more than what the record shows (nothing on when the other send began)',
    refused(c) && /wasn.t sent/i.test(c.r.message) && !/while|during|just now|ago|minute|second/i.test(c.r.message), c.r?.message)

  // P2: the same with B's entry still on record
  await clearUtxoEverywhere()
  f = await formA()
  await sendB()
  c = await confirmA(f.gate)
  check('P2 ...and with B\'s entry still on record, the same', refused(c), said(c))

  // P3: nothing recorded since the gate: Confirm goes out
  await clearUtxoEverywhere()
  f = await formA()
  c = await confirmA(f.gate)
  check('P3 control: nothing recorded since A\'s gate, so its Confirm goes out and is recorded', c.went && c.r === A_TX && (await onDisk(A_TX)), said(c))

  // P4: Speed up has the same shape: its gate, utxoUnseenBlock, a scan, then Replace
  await clearUtxoEverywhere()
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: ORIG, to: 'bc1qorig', ts: Date.now(), account: 'seed' })
  await secA.securePersisted('pending')
  const bumpGate = await ledger.ledgerGate?.('utxo', 'btc', 'seed')
  const bumpBlock = await ledger.utxoUnseenBlock('btc', async () => true, ORIG, 'seed')
  await sendB()
  c = await confirmA(bumpGate, { replaces: ORIG })
  check('P4 Speed up: a send B records while A reviews a replacement refuses the Replace, and the original\'s record stays',
    bumpBlock === null && refused(c) && (await onDisk(ORIG)), said(c))

  // P5: this form's own tries never refuse it
  // A's Retry is driven as SendModal makes it: under the form's gate when its
  // failed screen passes one (P9; audit 2026-12-16, utxo-1), else without.
  const sendSrc = (await import('node:fs')).readFileSync(new URL('../src/components/SendModal.tsx', import.meta.url), 'utf8')
  const retryGate = (gate) => (/onClick=\{\(\) => handleBroadcast\(step\.built, step\.gate\)\}\s*>\s*Retry\s*</.test(sendSrc) ? gate : undefined)
  const lostAnswer = { answer: () => { throw new Error('mempool.space broadcast failed (HTTP 502)') } }
  await clearUtxoEverywhere()
  f = await formA()
  c = await confirmA(f.gate, lostAnswer)
  const again = await confirmA(f.gate, { txid: 'a8'.repeat(32) })
  check('P5 A\'s first try loses its answer; a second Confirm under the same gate (Speed up\'s Back, then Replace) is not refused by A\'s own first try',
    c.went && c.r?.definite === false && again.went, `${said(c)} / ${said(again)}`)
  await sendB(P2)
  const third = await confirmA(f.gate, { txid: 'a9'.repeat(32) })
  check('P5b ...but once B records a send, the next Confirm under that gate refuses', refused(third), said(third))
  const retry = await confirmA(retryGate(f.gate))
  check('P5c ...while a Retry of A\'s first try (the same bytes, under the form\'s gate, its record still on the ledger) still goes out', retry.went && retry.r === A_TX, said(retry))

  // P5d: the same Retry once its record has left the ledger (audit
  // 2026-12-16, utxo-1). A's first try loses its answer and A's failed
  // screen stays open. Past its half hour, a Continue in B asks the network,
  // which doesn't show it, and drops its record; B's scan sees its coins
  // unspent, and B sends. A's Retry is then a first try on the ledger, and on
  // Bitcoin and Litecoin it could replace B's send (it pays the higher fee,
  // or fees fell): the gate the failed screen keeps is what stops it.
  await clearUtxoEverywhere()
  f = await formA()
  c = await confirmA(f.gate, lostAnswer)
  clockOffset = ledger.UTXO_TTL_MS + 60_000 // half an hour and a minute on
  let gB = await B.pending.ledgerGate('utxo', 'btc', 'seed')
  let checkB = await B.pending.utxoInFlightBlock('btc', async () => false, 'seed')
  await B.store.securePersisted('pending')
  const goneA = !(await onDisk(A_TX))
  await sendB(P2, { gate: gB })
  const late = await confirmA(retryGate(f.gate))
  check('P5d A\'s first try loses its answer; half an hour on, B\'s Continue drops its record (the network doesn\'t show it) and B sends: A\'s Retry is refused under the form\'s gate, nothing handed out or recorded, and B\'s send stays on record',
    c.went && c.r?.definite === false && checkB === null && goneA && refused(late) && !(await onDisk(A_TX)) && (await onDisk(P2)),
    `${goneA ? 'A dropped' : 'A kept'}, B's check ${checkB?.reason ?? 'clear'}; ${said(late)}`)

  // P5e: the control. Nothing recorded since: the same Retry goes out, recorded anew
  clockOffset = 0
  await clearUtxoEverywhere()
  f = await formA()
  c = await confirmA(f.gate, lostAnswer)
  clockOffset = ledger.UTXO_TTL_MS + 60_000
  gB = await B.pending.ledgerGate('utxo', 'btc', 'seed')
  checkB = await B.pending.utxoInFlightBlock('btc', async () => false, 'seed')
  await B.store.securePersisted('pending')
  const goneA2 = !(await onDisk(A_TX))
  const alone = await confirmA(retryGate(f.gate))
  check('P5e ...control: with nothing recorded since its record left, the same Retry under that gate goes out, and is on record again',
    c.went && checkB === null && goneA2 && alone.went && alone.r === A_TX && (await onDisk(A_TX)), said(alone))
  clockOffset = 0

  // P5f: that Retry refused by the network (the first try confirmed and its coins are spent, say):
  // bytes the form handed out with no clear answer are a later try even with their record gone, so
  // the refusal keeps it and never says "Nothing was sent" (final review 2026-12-16)
  await clearUtxoEverywhere()
  f = await formA()
  c = await confirmA(f.gate, lostAnswer)
  clockOffset = ledger.UTXO_TTL_MS + 60_000
  gB = await B.pending.ledgerGate('utxo', 'btc', 'seed')
  checkB = await B.pending.utxoInFlightBlock('btc', async () => false, 'seed')
  await B.store.securePersisted('pending')
  const goneA3 = !(await onDisk(A_TX))
  const nodeSaysNo = { answer: () => { throw new Error('mempool.space: sendrawtransaction RPC error: {"code":-25,"message":"bad-txns-inputs-missingorspent"}') } }
  const refusedLater = await confirmA(retryGate(f.gate), { ...nodeSaysNo, laterTry: true })
  check('P5f ...and when the network refuses that Retry, the bytes the form handed out with no clear answer are a later try: the refusal is not final, their record stays, and it never says "Nothing was sent"; SendModal and Speed up pass laterTry from what they handed out',
    c.went && goneA3 && refusedLater.went && refusedLater.r?.definite === false && !/Nothing was sent/.test(String(refusedLater.r?.message)) && (await onDisk(A_TX)) &&
      /laterTry: handedOutRef\.current\.has\(built\.txid\)/.test(sendSrc) &&
      /laterTry: handedOutRef\.current\.has\(b\.txid\)/.test((await import('node:fs')).readFileSync(new URL('../src/components/BumpModal.tsx', import.meta.url), 'utf8')),
    said(refusedLater))
  clockOffset = 0

  // P6: whose tries count
  await clearUtxoEverywhere()
  f = await formA()
  await sendB(P1, { account: 'ledger-x' })
  await sendB(P2, { chainId: 'ltc' })
  c = await confirmA(f.gate)
  check('P6 a send from another account (a Ledger account\'s coins are its own) or on another chain does not refuse A\'s Confirm', c.went, said(c))
  await clearUtxoEverywhere()
  f = await formA()
  await sendB(P1, { account: undefined })
  c = await confirmA(f.gate)
  check('P6b a send recorded without an account (it concerns every account, as in the in-flight check) refuses it', refused(c), said(c))

  // P7: the device clock. A try recorded after the gate refuses however it
  // is dated; a stamp the gate itself saw never refuses, however it is dated.
  // (Dogecoin: no try on record there yet, so nothing earlier dates B's.)
  await clearUtxoEverywhere()
  f = await formA('seed', 'doge')
  clockOffset = -3_600_000 // the clock goes back an hour during A's review
  await sendB(P1, { chainId: 'doge' })
  c = await confirmA(f.gate, { chainId: 'doge' })
  check('P7 the clock set back an hour during A\'s review, then B sends: its record is dated before A\'s gate and not after the clock, and A\'s Confirm still refuses', refused(c), said(c))
  await B.store.refreshSecure('pending')
  for (const p of B.pending.pendingUtxo('doge')) await B.pending.dropPending(p)
  await B.store.securePersisted('pending')
  clockOffset = 3_600_000 // now an hour fast...
  await sendB()
  await B.pending.ledgerGate?.('utxo', 'btc', 'seed')
  await B.pending.utxoInFlightBlock('btc', async () => true, 'seed')
  await B.store.securePersisted('pending')
  clockOffset = 0 // ...then set right
  f = await formA()
  c = await confirmA(f.gate)
  check('P7b a send recorded while the clock ran an hour fast, before A\'s gate: A\'s Confirm goes out (no hold until the clock catches up)', f.block === null && c.went, said(c))
  clockOffset = 0

  // P8: older ledgers
  await clearUtxoEverywhere()
  const sec = await import('../src/lib/securestore.ts')
  const oldEntry = { kind: 'utxo', chainId: 'btc', txid: 'c8'.repeat(32), to: 'bc1qolder', ts: Date.now() }
  B.store.secureSet('pending', [oldEntry]) // what an older build writes: entries only
  await B.store.securePersisted('pending')
  f = await formA()
  check('P8 a ledger an older build wrote (entries, no stamp) reads as before: its unseen send still holds A\'s form back', f.block?.reason === 'pending' && f.block.entry.txid === oldEntry.txid, f.block?.reason ?? 'allowed')
  await ledger.dropPending(ledger.pendingUtxo('btc').find((p) => p.txid === oldEntry.txid))
  await secA.securePersisted('pending')
  f = await formA()
  c = await confirmA(f.gate)
  check('P8b ...and once it is gone, A\'s Confirm goes out (no stamp is no refusal)', c.went, said(c))
  await sendB()
  const items = await diskItems(B)
  const KNOWN = ['evm', 'sol', 'utxo', 'tron']
  const extras = items.filter((p) => !KNOWN.includes(p.kind))
  check('P8c what an older build finds: every item it doesn\'t know (the stamps) has a kind none of its four, and a ts it can age by; its lists show entries only',
    extras.length > 0 && extras.every((p) => typeof p.kind === 'string' && typeof p.ts === 'number' && p.ts > 0 && p.txid === undefined && p.hash === undefined && p.signature === undefined) &&
      ledger.pendingUtxo('btc').every((p) => p.kind === 'utxo' && typeof p.txid === 'string'),
    JSON.stringify(extras).slice(0, 160))
  void sec
  await clearUtxoEverywhere()
  f = await formA()
  B.store.secureSet('pending', (await diskItems(B)).filter((x) => x.kind !== 'lasttry')) // an older build's write, half an hour on
  await B.store.securePersisted('pending')
  c = await confirmA(f.gate)
  check('P8d a stamp an older build aged out between A\'s gate and Confirm (nothing recorded since) does not refuse it', f.gate?.last != null && c.went, said(c))

  // P9: the forms hand their gate to every try: SendModal's Retry too, which
  // went without one until audit 2026-12-16 (utxo-1, P5d)
  const { readFileSync } = await import('node:fs')
  const comp = (f) => readFileSync(new URL(`../src/components/${f}`, import.meta.url), 'utf8')
  const send = comp('SendModal.tsx')
  const bump = comp('BumpModal.tsx')
  const before = (s, a, b) => s.indexOf(a) >= 0 && s.indexOf(b) > s.indexOf(a)
  check('P9 SendModal takes its gate before the in-flight check and records every try under it: Confirm, the Ledger signing, and the failed screen\'s Retry, which keeps the gate',
    before(send, 'ledgerGate(', 'utxoInFlightBlock(') &&
      /const handleBroadcast = \(built: BuiltTx, gate: LedgerGate\) =>/.test(send) &&
      /const opts = \{ account: ledgerAccountKey\(account\), gate, laterTry: handedOutRef\.current\.has\(built\.txid\) \}\s*broadcastUtxo\(client, chain, built, opts\)/.test(send) &&
      /onClick=\{\(\) => handleBroadcast\(step\.built, step\.gate\)\}\s*>\s*Confirm/.test(send) &&
      /handleHardwareSign\(step\.unsigned, step\.prevTxs, step\.gate\)/.test(send) && /handleBroadcast\(built, gate\)/.test(send) &&
      /kind: 'failed',\s*built,\s*gate,/.test(send) &&
      /onClick=\{\(\) => handleBroadcast\(step\.built, step\.gate\)\}\s*>\s*Retry\s*</.test(send) &&
      !/handleBroadcast\([^,()]*\)/.test(send))
  check('P9b Speed up takes its gate before utxoUnseenBlock and hands it to Replace',
    before(bump, 'ledgerGate(', 'utxoUnseenBlock(') && /broadcastUtxo\(client, chain, b, \{[^}]*, gate, laterTry: handedOutRef\.current\.has\(b\.txid\) \}\)/.test(bump))
  const text = (name) => /"([^"]+)"/.exec(bump.slice(bump.indexOf(`const ${name} =`)))?.[1] ?? ''
  check('P9c Speed up remembers a Replace that got no clear answer, and a later refusal of those bytes says it didn\'t send the replacement AGAIN, claiming nothing of the earlier try',
    /if \(e instanceof UtxoBroadcastError && !e\.definite\) handedOutRef\.current\.add\(b\.txid\)/.test(bump) &&
      /handedOutRef\.current\.has\(b\.txid\) \? AGAIN_REFUSED : FIRST_REFUSED/.test(bump) &&
      /didn.t send the replacement again/i.test(text('AGAIN_REFUSED')) && !/replacement wasn.t sent|nothing was sent/i.test(text('AGAIN_REFUSED')) &&
      /may still have gone through/i.test(text('AGAIN_REFUSED')) && /replacement wasn.t sent/i.test(text('FIRST_REFUSED')),
    text('AGAIN_REFUSED').slice(0, 80))
  const sendText = (name) => /"([^"]+)"/.exec(send.slice(send.indexOf(`const ${name} =`)))?.[1] ?? ''
  check('P9d the send form remembers a try that got no clear answer, and a later refusal of those bytes (P5d\'s Retry) says it didn\'t send them again, claiming nothing of the first try, never "Not sent"',
    /if \(e instanceof UtxoBroadcastError && !e\.definite\) handedOutRef\.current\.add\(built\.txid\)/.test(send) &&
      /if \(handedOutRef\.current\.has\(built\.txid\)\) \{\s*setStep\(\{ kind: 'prepare-error', title: 'Didn’t send it again', message: e instanceof RecordNotStored \? AGAIN_UNSTORED : AGAIN_REFUSED \}\)\s*return\s*\}\s*setStep\(\{ kind: 'prepare-error', title: 'Not sent'/.test(send) &&
      ['AGAIN_REFUSED', 'AGAIN_UNSTORED'].every((n) =>
        /^The wallet didn.t send this again: /.test(sendText(n)) && /The first try may still have gone through/.test(sendText(n)) &&
          !/wasn.t sent|nothing was sent|not sent/i.test(sendText(n))) &&
      /another send from this account since, and the two could spend the same coins/.test(sendText('AGAIN_REFUSED')),
    sendText('AGAIN_REFUSED').slice(0, 80))
  // Speed up's failed screen read a floor out of any refusal and said "Nothing was sent." under it,
  // also of a later try of bytes it had handed out with no clear answer (review of round 2,
  // 2026-12-16, r2rev-money-1): the words now follow the refusal's own `definite`.
  {
    const floorAnswer = { answer: () => { throw new Error('mempool.space: sendrawtransaction RPC error: {"code":-26,"message":"insufficient fee, rejecting replacement b0b0, less fees than conflicting txs; 0.00000564 < 0.00001046"}') } }
    const words = (c) => {
      const floor = c.r instanceof utxo.UtxoBroadcastError ? utxo.replacementFloorFrom(c.r.message, 8) : null
      return floor === null ? null : utxo.replacementFloorText(floor, 'sats', c.r.definite, 'Bitcoin')
    }
    await clearUtxoEverywhere()
    let fb = await formA()
    const firstRefused = await confirmA(fb.gate, { ...floorAnswer, replaces: 'b0'.repeat(32) })
    const firstWords = words(firstRefused)
    await clearUtxoEverywhere()
    fb = await formA()
    const handedOut = await confirmA(fb.gate, { ...lostAnswer, replaces: 'b0'.repeat(32) })
    const laterRefused = await confirmA(fb.gate, { ...floorAnswer, replaces: 'b0'.repeat(32), laterTry: true })
    const laterWords = words(laterRefused)
    const unstored = text('AGAIN_UNSTORED')
    check('P9e Speed up\'s refusal for a fee floor says "Nothing was sent." only of a definite refusal: of a later try of a Replace it handed out, it says the earlier one may still have gone through; and a record storage refused for those bytes says it didn\'t send the replacement again',
      firstRefused.r?.definite === true && /above 1046 sats to replace it\. Nothing was sent\.$/.test(firstWords ?? '') &&
        handedOut.r?.definite === false && laterRefused.went && laterRefused.r?.definite === false && /above 1046 sats/.test(laterWords ?? '') &&
        !/Nothing was sent/.test(laterWords ?? '') && /may still have gone through/.test(laterWords ?? '') &&
        /definite: e instanceof UtxoBroadcastError && e\.definite/.test(bump) && /replacementFloorText\(floor, unit, step\.definite, chain\.name\)/.test(bump) &&
        /e instanceof RecordNotStored && handedOutRef\.current\.has\(b\.txid\)\s*\?\s*\{ kind: 'error', message: AGAIN_UNSTORED \}/.test(bump) &&
        /didn.t send the replacement again/i.test(unstored) && /may still have gone through/.test(unstored) && !/nothing was sent|wasn.t sent/i.test(unstored),
      `${firstWords} | ${laterWords}`)
  }

  // P10: a later try of bytes still on record is never refused (review
  // 2026-12-11): Speed up's Back, then Replace at the same fee, re-sends the
  // replacement whose answer was lost. Another window's send since then had
  // to pass a check that saw its record, so these bytes spend nothing new.
  await clearUtxoEverywhere()
  const B1 = 'b9'.repeat(32)
  const R1 = 'c1'.repeat(32)
  await B.store.refreshSecure('pending')
  await B.pending.recordPending({ kind: 'utxo', chainId: 'btc', txid: B1, to: 'bc1qpaidbyb', ts: Date.now(), account: 'seed' })
  await B.pending.markPendingFailed({ kind: 'utxo', chainId: 'btc', txid: B1, to: 'bc1qpaidbyb', ts: Date.now(), account: 'seed' }) // B's Confirm lost its answer
  await B.store.securePersisted('pending')
  await ledger.recordPending({ kind: 'utxo', chainId: 'btc', txid: ORIG, to: 'bc1qorig', ts: Date.now(), account: 'seed' })
  await secA.securePersisted('pending')
  const g10 = await ledger.ledgerGate?.('utxo', 'btc', 'seed')
  const b10 = await ledger.utxoUnseenBlock('btc', async () => true, ORIG, 'seed') // the network shows B1: Speed up goes on
  const first = await confirmA(g10, { txid: R1, replaces: ORIG, answer: () => { throw new Error('mempool.space broadcast failed (HTTP 502)') } })
  await B.store.refreshSecure('pending')
  await B.pending.recordPending({ kind: 'utxo', chainId: 'btc', txid: B1, to: 'bc1qpaidbyb', ts: Date.now(), account: 'seed', failed: true }) // B's Retry: a later try, its stamp moves
  await B.store.securePersisted('pending')
  const flaggedBefore = (await diskItems(B)).some((p) => p.txid === R1 && p.failed === true)
  const later = await confirmA(g10, { txid: R1, replaces: ORIG })
  const r1After = (await diskItems(B)).find((p) => p.txid === R1)
  check('P10 Speed up\'s Replace loses its answer, B retries its own send (the stamp moves), then A\'s Back and Replace at the same fee re-sends the same bytes: not refused, and it goes out',
    b10 === null && first.went && first.r?.definite === false && flaggedBefore && later.went && later.r === R1, `${said(first)} / ${said(later)}`)
  check('P10b ...as a later try: the clean answer clears its failed flag, and the original it replaces leaves the ledger',
    r1After !== undefined && r1After.failed !== true && !(await onDisk(ORIG)), JSON.stringify(r1After ?? null).slice(0, 120))
  const R2 = 'c2'.repeat(32)
  const next = await confirmA(g10, { txid: R2, replaces: R1 })
  check('P10c ...and that later try moved the form\'s gate: a further Replace (new bytes, nothing recorded elsewhere since) is not refused', next.went && next.r === R2, said(next))

  // P10d: once the record is gone the gate refuses those bytes again: a
  // send recorded since may spend their coins (their record aged out unseen,
  // or they landed and the user dismissed them)
  await clearUtxoEverywhere()
  const R3 = 'c3'.repeat(32)
  const g11 = await ledger.ledgerGate?.('utxo', 'btc', 'seed')
  const lost = await confirmA(g11, { txid: R3, answer: () => { throw new Error('mempool.space broadcast failed (HTTP 502)') } })
  await B.store.refreshSecure('pending')
  for (const p of B.pending.pendingUtxo('btc')) if (p.txid === R3) await B.pending.dropPending(p)
  await B.store.securePersisted('pending')
  await sendB(P2)
  const gone = await confirmA(g11, { txid: R3 })
  check('P10d ...but once those bytes\' record has left the ledger and B has recorded a send, the same bytes under the same gate are refused, unsent',
    lost.went && refused(gone), `${said(lost)} / ${said(gone)}`)

  // P10e: two windows built identical bytes: B's try is on record, and A's
  // Confirm of the same bytes is a later try of them, not another send
  await clearUtxoEverywhere()
  const SAME = 'c4'.repeat(32)
  const g12 = await ledger.ledgerGate?.('utxo', 'btc', 'seed')
  await sendB(SAME)
  const twin = await confirmA(g12, { txid: SAME })
  check('P10e B recorded the very bytes A reviewed: A\'s Confirm is a later try of them, goes out, and isn\'t told "wasn\'t sent"',
    twin.went && twin.r === SAME, said(twin))

  Date.now = realNow
  B.store.lockSecureStore()
  await clearUtxoEverywhere()
}

console.log('--- Q. writes from a stale copy: every ledger write reads storage again first (review 2026-12-11) ---')
{
  const B = await openWindow('q')
  const E_B = 'bb'.repeat(32)
  const E_B2 = 'bc'.repeat(32)
  const MINE = 'aa'.repeat(32)
  const mineEntry = (extra = {}) => ({ kind: 'utxo', chainId: 'btc', txid: MINE, to: 'bc1qwindowa', ts: Date.now(), account: 'seed', ...extra })
  /** Window B records a send, reading storage first so that its own write is right on any build. */
  const sendB = async (txid) => {
    await B.store.refreshSecure('pending')
    await B.pending.recordPending({ kind: 'utxo', chainId: 'btc', txid, to: 'bc1qwindowb', ts: Date.now(), account: 'seed' })
    await B.store.securePersisted('pending')
  }
  const find = (items, txid) => items.find((p) => p.txid === txid)

  for (const [label, act, mineAfter] of [
    ['records a new attempt', (m) => ledger.recordPending(m), (p) => p !== undefined],
    ['marks its attempt failed', (m) => ledger.markPendingFailed(m), (p) => p?.failed === true],
    ['marks its resend sent', (m) => ledger.markPendingSent(m), (p) => p !== undefined && p.failed === undefined],
    ['drops its attempt', (m) => ledger.dropPending(m), (p) => p === undefined],
    ['dismisses its landed attempt', (m) => ledger.dismissLanded(m), (p) => p === undefined],
  ]) {
    await clearUtxoEverywhere()
    const mine = mineEntry(label === 'marks its attempt failed' ? {} : { failed: true })
    if (label !== 'records a new attempt') {
      await ledger.recordPending(mine)
      await secA.securePersisted('pending')
    }
    // A's copy of the ledger is now older than what B writes next
    await sendB(E_B)
    const target = label === 'records a new attempt' ? mine : ledger.pendingUtxo('btc').find((p) => p.txid === MINE) ?? mine
    await act(target)
    await secA.securePersisted('pending')
    const disk = await diskItems(B)
    const theirs = find(disk, E_B)
    check(`Q1 window A ${label} from a copy read before window B recorded a send: B's record (its hold) stays on disk, unchanged, and A's change lands`,
      theirs !== undefined && theirs.failed === undefined && mineAfter(find(disk, MINE)),
      `on disk: ${disk.filter((p) => p.txid !== undefined).map((p) => `${p.txid.slice(0, 2)}${p.failed ? '!' : ''}`).join(',') || 'nothing'}`)
  }

  // Q2: B writes while A's write is reading storage (its decrypt held open):
  // A's write must carry B's newer record too
  await clearUtxoEverywhere()
  await sendB(E_B)
  const realDecrypt = crypto.subtle.decrypt
  let hook = null
  crypto.subtle.decrypt = function (...args) {
    const result = realDecrypt.apply(this, args)
    const h = hook
    if (h === null) return result
    hook = null
    h.reached()
    return h.held.then(() => result)
  }
  let release = () => {}
  const reached = new Promise((ok) => { hook = { reached: ok, held: new Promise((go) => { release = go }) } })
  const write = ledger.recordPending(mineEntry())
  const crossed = await Promise.race([reached.then(() => true), new Promise((r) => setTimeout(() => r(false), 200))])
  hook = null
  await sendB(E_B2)
  release()
  await write
  await secA.securePersisted('pending')
  crypto.subtle.decrypt = realDecrypt
  let disk = await diskItems(B)
  check('Q2 window B records a send while A\'s write is reading storage: A\'s write keeps both of B\'s records and adds its own',
    find(disk, E_B) !== undefined && find(disk, E_B2) !== undefined && find(disk, MINE) !== undefined,
    `${crossed ? 'crossed' : 'no read to cross'}; on disk: ${disk.filter((p) => p.txid !== undefined).map((p) => p.txid.slice(0, 2)).join(',')}`)

  // Q3: one window's own writes, fired together, with a re-read between them
  await clearUtxoEverywhere()
  await sendB(E_B)
  const X = 'ad'.repeat(32)
  const Y = 'ae'.repeat(32)
  const w1 = ledger.recordPending(mineEntry({ txid: X }))
  const r = secA.refreshSecure('pending')
  const w2 = ledger.recordPending(mineEntry({ txid: Y }))
  await Promise.all([w1, r, w2])
  await secA.securePersisted('pending')
  disk = await diskItems(B)
  check('Q3 two writes from one window at once, with a re-read between them: both land, beside the other window\'s record',
    [X, Y, E_B].every((t) => find(disk, t) !== undefined), disk.filter((p) => p.txid !== undefined).map((p) => p.txid.slice(0, 2)).join(','))
  check('Q3b ...and this window\'s memory agrees with storage', [X, Y, E_B].every((t) => ledger.pendingUtxo('btc').some((p) => p.txid === t)))

  B.store.lockSecureStore()
  await clearUtxoEverywhere()
}

// What Q leaves open (two windows writing in the same moment, with no lock across windows) is open
// by decision, and SECURITY.md sends a researcher to "Residual risks" before reporting one; that
// list didn't name it (audit 2026-12-16, docs-6). While no code takes a Web Lock, the list says so.
{
  const { readFileSync, readdirSync, statSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const { join } = await import('node:path')
  const root = (f) => fileURLToPath(new URL(`../${f}`, import.meta.url))
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []))
  const locked = walk(root('src')).some((f) => /\bnavigator\.locks\b/.test(readFileSync(f, 'utf8')))
  const review = readFileSync(root('SECURITY-REVIEW-2026-10-21.md'), 'utf8')
  const residual = review.slice(review.indexOf('### Residual risks'), review.indexOf('## Suggested fix order'))
  const item = residual.split(/\n(?=\d+\. )/).find((i) => /two windows/i.test(i)) ?? ''
  check('Q4 two windows writing in the same moment, left open by decision (no Web Locks), is on the list of open risks SECURITY.md sends reporters to',
    /"Residual risks" in\s+\[SECURITY-REVIEW-2026-10-21\.md\]/.test(readFileSync(root('SECURITY.md'), 'utf8')) &&
      (locked || (/by\s+decision/.test(item) && /Web Locks/.test(item) && /lose one of the two/.test(item))),
    locked ? 'the code takes a Web Lock now' : item.split('\n')[0])
}

/** A refusal with nothing sent (pending.ts NotSent); false on a build without the class. */
const isNotSent = (e) => typeof ledger.NotSent === 'function' && e instanceof ledger.NotSent

console.log('--- R. EVM: a send another window records during a review is caught at Confirm (review 2026-12-11) ---')
{
  const { deriveEvmKey, prepareEvmSend, broadcastEvmSend, evmErrorText, EVM_CHAINS } = evm
  const CH = EVM_CHAINS['base-sepolia']
  const key = deriveEvmKey(MN)
  const B = await openWindow('r')
  const to = '0x000000000000000000000000000000000000dEaD'
  const prep = (extra = {}) => prepareEvmSend({ chain: CH, key, to, amount: 1000n, asset: 'gas', ...extra })
  // the network mock, watched: the signed bytes handed to it, and a cue run
  // once, at the first lookup of a recorded attempt
  const sends = []
  const mock = globalThis.fetch
  let onLookup = null
  globalThis.fetch = async (url, init) => {
    const { method, params } = JSON.parse(init.body)
    if (method === 'eth_sendRawTransaction') sends.push(params[0])
    if (method === 'eth_getTransactionByHash' && onLookup !== null) {
      const cue = onLookup
      onLookup = null
      await cue()
    }
    return mock(url, init)
  }
  const clearEvmEverywhere = async () => {
    await secA.refreshSecure('pending')
    for (const p of ledger.pendingEvm(CH.chainId)) await ledger.dropPending(p)
    await secA.securePersisted('pending')
  }
  const B_TO = '0x00000000000000000000000000000000000b0b0b'
  /** Window B records a send at `nonce`, as its broadcast does just before its bytes go out. */
  const sendB = async (nonce, hash = H(0xb000 + nonce)) => {
    await B.store.refreshSecure('pending')
    await B.pending.recordPending({ kind: 'evm', chainId: CH.chainId, nonce, hash, to: B_TO, ts: Date.now(), maxFeePerGas: '3', maxPriorityFeePerGas: '1' })
    await B.store.securePersisted('pending')
    return hash
  }
  /** Window A's Confirm. `went`: A's bytes reached the network. */
  const confirmA = async (prepared) => {
    const before = sends.length
    const r = await broadcastEvmSend(key, prepared).then((h) => h, (e) => e)
    await secA.securePersisted('pending')
    return { went: sends.length > before, r }
  }
  const said = (c) => (c.went ? `sent (${String(c.r?.message ?? c.r).slice(0, 40)})` : `${c.r?.name}: ${String(c.r?.message).slice(0, 60)}`)
  const evmOnDisk = async () => (await diskItems(B)).filter((p) => p.kind === 'evm' && p.chainId === CH.chainId)

  // R1: the gap. A reviews a send at nonce 7; B sends at nonce 7; A's Confirm
  // at a fee 10 % higher than B's would replace B's send.
  await clearEvmEverywhere(); net.evm = { byHash: {}, nonce: '0x7' }; net.send = 'ok'
  const A = await prep()
  const hB = await sendB(7)
  let c = await confirmA(A)
  const disk = await evmOnDisk()
  check('R1 window B sends at nonce 7 while window A reviews its own send at nonce 7: A\'s Confirm refuses (it would replace B\'s send, whose payee would never be paid), sends nothing and records nothing',
    A.request.nonce === 7 && !c.went && c.r?.name === 'AnotherTryRecorded' && disk.length === 1 && disk[0].hash === hB, `${said(c)}; on disk ${disk.map((p) => p.hash.slice(-4)).join(',')}`)
  check('R1b ...in plain words, whole on the form, about the place in line, and nothing on when the other send began',
    isNotSent(c.r) && evmErrorText(c.r, CH) === c.r.message && /wasn.t sent/i.test(c.r.message) && /place in line/.test(c.r.message) && !/coins|while|during|just now|ago|minute|second/i.test(c.r.message), c.r?.message)

  // R2: nothing recorded since A's review began: its Confirm goes out
  await clearEvmEverywhere(); net.evm = { byHash: {}, nonce: '0x7' }
  c = await confirmA(await prep())
  check('R2 control: nothing recorded since A\'s review began, so its Confirm goes out and is recorded', c.went && typeof c.r === 'string' && (await evmOnDisk()).some((p) => p.hash === c.r), said(c))

  // R3: a same-nonce retry carries no gate: it replaces attempts at its nonce on purpose
  await clearEvmEverywhere(); net.evm = { byHash: {}, nonce: '0x7' }; net.send = 'neterr'
  const first = await confirmA(await prep())
  const hA = ledger.pendingEvm(CH.chainId)[0]?.hash
  net.send = 'ok'; net.evm = { byHash: { [hA]: 'pending' }, nonce: '0x8' }
  const RA = await prep({ reuseNonce: 7 })
  await sendB(7) // B's "Replace it" of A's waiting send, during A's review of its retry
  c = await confirmA(RA)
  check('R3 A\'s first try loses its answer; a send B records at nonce 7 during A\'s review of its same-nonce retry does not refuse the retry (only one of the attempts at 7 can land)',
    first.r?.definite === false && RA.request.nonce === 7 && c.went, said(c))

  // R4: the gate comes before the in-flight check: a send B records while
  // A's check is asking the network about an older attempt is one the check
  // never saw, and it still refuses A's Confirm
  await clearEvmEverywhere()
  const h6 = H(0xa006)
  await ledger.recordPending({ kind: 'evm', chainId: CH.chainId, nonce: 6, hash: h6, to, ts: Date.now() - 60_000, maxFeePerGas: '3', maxPriorityFeePerGas: '1' })
  await secA.securePersisted('pending')
  net.evm = { byHash: { [h6]: 'mined' }, nonce: '0x7' }
  let crossed = false
  onLookup = async () => { await sendB(7); crossed = true }
  const A4 = await prep().catch((e) => e)
  onLookup = null
  c = A4 instanceof Error ? { went: false, r: A4 } : await confirmA(A4)
  check('R4 B sends while A\'s in-flight check is asking about A\'s older (mined) attempt: the check never saw B\'s send, and A\'s Confirm still refuses',
    crossed && !(A4 instanceof Error) && !c.went && c.r?.name === 'AnotherTryRecorded', `${crossed ? 'crossed' : 'no lookup to cross'}; ${said(c)}`)

  // R5: the wiring
  const { readFileSync } = await import('node:fs')
  const evmSrc = readFileSync(new URL('../src/lib/evm.ts', import.meta.url), 'utf8')
  const prepSrc = evmSrc.slice(evmSrc.indexOf('export async function prepareEvmSend'), evmSrc.indexOf('export async function evmAttemptStatus'))
  const bcSrc = evmSrc.slice(evmSrc.indexOf('export async function broadcastEvmSend'))
  check('R5 prepareEvmSend takes its gate, first tries only, before the nonce and the in-flight check; broadcastEvmSend records under it',
    /reuseNonce === undefined \? await ledgerGate\('evm', chain\.chainId\) : undefined/.test(prepSrc) &&
      prepSrc.indexOf('ledgerGate(') < prepSrc.indexOf('getTransactionCount(') && prepSrc.indexOf('ledgerGate(') < prepSrc.indexOf('evmInFlightBlock(') &&
      /recordPending\(entry, prepared\.gate !== undefined \? \{ gate: prepared\.gate \} : \{\}\)/.test(bcSrc) && bcSrc.indexOf('recordPending(') < bcSrc.indexOf('submitEvmTx('))
  const modal = readFileSync(new URL('../src/components/EvmSendModal.tsx', import.meta.url), 'utf8')
  const onFail = /broadcastEvmSend\(evmKey, prepared\)[\s\S]*?\.catch\(\(e\) => \{([\s\S]*?)\n {6}\}\)/.exec(modal)?.[1] ?? ''
  const notSent = /if \(e instanceof NotSent\) \{([\s\S]*?)\n {8}\}/.exec(onFail)
  check('R5b the EVM form shows a refusal with nothing sent as "Not sent" (Back, then Continue checks again), and neither sets nor clears its retry nonce for it',
    notSent !== null && /kind: 'prepare-error', title: 'Not sent'/.test(notSent[1]) && /return/.test(notSent[1]) && !/setRetryNonce/.test(notSent[1]) &&
      onFail.indexOf('instanceof NotSent') < onFail.indexOf('setRetryNonce(prepared.request.nonce)'))

  globalThis.fetch = mock
  net.evm = {}; net.send = 'ok'
  B.store.lockSecureStore()
  await clearEvmEverywhere()
}

console.log('--- S. a window whose ledger write storage refused still reads storage (review 2026-12-11) ---')
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const utxo = await import('../src/lib/utxosend.ts')
  const B = await openWindow('s')
  const realSet = globalThis.localStorage.setItem
  /** Storage refuses every write (quota full), from both windows, until switched back. */
  const refuse = (on) => { globalThis.localStorage.setItem = on ? () => { throw new Error('QuotaExceededError') } : realSet }
  const X = 'f1'.repeat(32) // window A's own attempt, on Litecoin
  const P1 = 'f2'.repeat(32)
  const P2 = 'f3'.repeat(32)
  const Z = 'f4'.repeat(32)
  const W = 'f5'.repeat(32)
  const sendB = async (txid, chainId = 'btc') => {
    await B.store.refreshSecure('pending')
    await B.pending.recordPending({ kind: 'utxo', chainId, txid, to: 'bc1qwindowb', ts: Date.now(), account: 'seed' })
    await B.store.securePersisted('pending')
  }
  const recordA = async (txid, chainId) => {
    await ledger.recordPending({ kind: 'utxo', chainId, txid, to: 'bc1qwindowa', ts: Date.now(), account: 'seed' })
    await secA.securePersisted('pending')
  }
  const confirmA = async (gate, chainId, txid) => {
    let went = false
    const r = await utxo.broadcastUtxo({ broadcast: async () => { went = true; return txid } }, CHAINS[chainId], { txid, hex: '00', toAddress: 'bc1qpayeeofa' }, { account: 'seed', gate }).then((t) => t, (e) => e)
    await secA.securePersisted('pending')
    return { went, r }
  }
  const mineA = (txid, chainId = 'ltc') => ledger.pendingUtxo(chainId).find((p) => p.txid === txid)
  const stampOf = (items, chainId) => items.find((x) => x.kind === 'lasttry' && x.of === 'utxo' && x.chainId === chainId && x.account === 'seed')?.ts

  // A's attempt X lands; then storage refuses A's "failed" mark for it
  await clearUtxoEverywhere()
  await recordA(X, 'ltc')
  refuse(true)
  await ledger.markPendingFailed(mineA(X))
  const unsaved = (await secA.securePersisted('pending')) === false
  refuse(false)
  await sendB(P1)
  const blk = await ledger.utxoInFlightBlock('btc', async () => false, 'seed')
  check('S1 window A\'s ledger write was refused (quota full); B then records a send: A\'s in-flight check still sees it and holds A\'s send back',
    unsaved && blk?.reason === 'pending' && blk.entry.txid === P1, `${unsaved ? 'unsaved' : 'saved'}; ${blk === null ? 'allowed' : blk.reason}`)
  await secA.refreshSecure('pending')
  check('S2 ...while A\'s own change storage refused (its attempt marked failed) stays in A\'s copy through every re-read', mineA(X)?.failed === true)

  const f = await ledger.ledgerGate('utxo', 'btc', 'seed')
  await sendB(P2)
  let c = await confirmA(f, 'btc', 'a1'.repeat(32))
  check('S3 A\'s gate, taken while its write is still unsaved, sees B\'s tries: a send B records after it refuses A\'s Confirm, with nothing sent',
    !c.went && c.r?.name === 'AnotherTryRecorded', c.went ? 'sent' : `${c.r?.name}`)

  const g = await ledger.ledgerGate('utxo', 'doge', 'seed')
  c = await confirmA(g, 'doge', 'a2'.repeat(32))
  let disk = await diskItems(B)
  const has = (txid) => disk.some((p) => p.txid === txid)
  check('S4 A\'s next write that lands (a Dogecoin send) keeps B\'s sends and their stamp on disk, and carries A\'s own unsaved "failed" mark there',
    c.went && has(P1) && has(P2) && has('a2'.repeat(32)) && disk.find((p) => p.txid === X)?.failed === true && stampOf(disk, 'btc') !== undefined,
    `${c.went ? 'sent' : c.r?.name}; on disk ${disk.filter((p) => p.txid !== undefined).map((p) => `${p.txid.slice(0, 2)}${p.failed ? '!' : ''}`).join(',')}`)

  // S5: the merge is not a union. An entry another window dropped stays
  // dropped; one this window dropped while unsaved stays dropped too.
  await clearUtxoEverywhere()
  await recordA(X, 'ltc'); await recordA(Z, 'btc'); await recordA(W, 'btc')
  refuse(true)
  await ledger.markPendingFailed(mineA(X))
  await ledger.dropPending(mineA(W, 'btc'))
  await secA.securePersisted('pending') // A's writes are tried while storage refuses them
  refuse(false)
  await B.store.refreshSecure('pending')
  await B.pending.dropPending(B.pending.pendingUtxo('btc').find((p) => p.txid === Z))
  await B.store.securePersisted('pending')
  await sendB(P1)
  await secA.refreshSecure('pending')
  const btcA = ledger.pendingUtxo('btc').map((p) => p.txid)
  check('S5 A re-reads while unsaved: an entry B dropped stays dropped, an entry A dropped stays dropped (storage still has it), B\'s new send shows, and A\'s own mark stays',
    !btcA.includes(Z) && !btcA.includes(W) && btcA.includes(P1) && mineA(X)?.failed === true, `A sees btc ${btcA.map((t) => t.slice(0, 2)).join(',')}`)

  // S6: a stamp A wrote while unsaved (its record refused) gives way to B's newer one
  await clearUtxoEverywhere()
  refuse(true)
  const refusedA = await ledger.recordPending({ kind: 'utxo', chainId: 'ltc', txid: 'a3'.repeat(32), to: 'ltc1qa', ts: Date.now(), account: 'seed' }).then(() => null, (e) => e)
  await secA.securePersisted('pending')
  refuse(false)
  const realNow = Date.now
  Date.now = () => realNow() + 5_000
  await sendB(P2, 'ltc')
  Date.now = realNow
  const bStamp = stampOf(await diskItems(B), 'ltc')
  const gA = await ledger.ledgerGate('utxo', 'ltc', 'seed')
  check('S6 a stamp A wrote while its write was refused gives way to the newer one B writes for the same chain and account (a stamp marks the newest try)',
    refusedA?.name === 'RecordNotStored' && bStamp !== undefined && gA.last === bStamp, `A's gate ${gA.last}, B's stamp ${bStamp}`)

  // S7: the merge itself, where both windows changed the same entry
  const e = { kind: 'utxo', chainId: 'btc', txid: 'a4'.repeat(32), to: 'bc1q', ts: 1 }
  const ef = { ...e, failed: true }
  const s1 = (x) => JSON.stringify(x)
  check('S7 merge: an entry this window removed but another window changed meanwhile keeps the other window\'s change; one this window changed that another dropped comes back as this window has it',
    typeof ledger.mergeLedger === 'function' && s1(ledger.mergeLedger([e], [], [ef])) === s1([ef]) && s1(ledger.mergeLedger([e], [ef], [])) === s1([ef]) && s1(ledger.mergeLedger([e], [e], [])) === s1([]))

  const { readFileSync } = await import('node:fs')
  const store = readFileSync(new URL('../src/lib/securestore.ts', import.meta.url), 'utf8')
  check('S8 the ledger registers its merge with the store, and only a name without one keeps a stale copy while unsaved',
    /setSecureMerge\(NAME, mergeLedger\)/.test(readFileSync(new URL('../src/lib/pending.ts', import.meta.url), 'utf8')) &&
      /if \(unsaved\.has\(name\) && merge === undefined\) return use\(\)/.test(store) && !/aesKey !== key \|\| unsaved\.has\(name\)/.test(store))

  // S9 to S11: A's Confirm is refused by storage, so its stamp is one no other
  // window ever sees; A continues (a new gate) and B sends during A's review.
  // B dates its stamp from what storage holds: at or before A's, once the
  // clock is set back or when storage's stamps already lie ahead of it.
  // `ahead`: a try B made while the clock ran that far ahead; `step`: how the
  // clock moves before B's send; `who`: whose send B records, or null for none.
  const emptyLedger = async () => { secA.secureSet('pending', []); await secA.securePersisted('pending'); await B.store.refreshSecure('pending') }
  const gateRun = async ({ kind, ahead = 0, step = 0, who = 'seed' }) => {
    await emptyLedger() // the stamps too: an earlier run's may lie ahead of the clock
    const chainId = kind === 'evm' ? 8453 : 'btc'
    const entry = (b, account = 'seed') => kind === 'evm'
      ? { kind, chainId, nonce: 7, hash: `0x${b.repeat(32)}`, to: '0x0', ts: Date.now(), maxFeePerGas: '3', maxPriorityFeePerGas: '1' }
      : { kind, chainId, txid: b.repeat(32), to: 'bc1q', ts: Date.now(), account }
    const gate = () => (kind === 'evm' ? ledger.ledgerGate(kind, chainId) : ledger.ledgerGate(kind, chainId, 'seed'))
    const record = async (p) => {
      await B.store.refreshSecure('pending')
      await B.pending.recordPending(p)
      await B.store.securePersisted('pending')
    }
    const stamps = (items) => items.filter((x) => x.kind === 'lasttry' && x.of === kind && x.chainId === chainId).map((x) => x.ts)
    const clock = Date.now
    let off = ahead
    Date.now = () => clock() + off
    try {
      if (ahead !== 0) { const old = entry('b0'); await record(old); await B.pending.dropPending(old); await B.store.securePersisted('pending') }
      off = 0
      refuse(true)
      const first = await ledger.recordPending(entry('b1'), { gate: await gate() }).then(() => null, (e) => e)
      await secA.securePersisted('pending')
      refuse(false)
      const g = await gate()
      off = step
      if (who !== null) await record(entry('b2', who))
      const theirs = who === null ? null : Math.max(...stamps(await diskItems(B)))
      const r = await ledger.recordPending(entry('b3'), { gate: g }).then(() => null, (e) => e)
      await secA.securePersisted('pending')
      return { unsaved: first?.name === 'RecordNotStored', behind: theirs !== null && theirs <= g.last, theirs, mine: g.last, r }
    } finally {
      Date.now = clock
      refuse(false)
    }
  }
  const tell = (x) => `${x.unsaved ? 'unsaved' : 'saved'}, B's stamp ${x.theirs === null ? 'none' : x.theirs - x.mine} ms past A's, ${x.r === null ? 'recorded' : x.r.name}`
  const isRefused = (x) => x.unsaved && x.behind && x.r?.name === 'AnotherTryRecorded'
  const back = { utxo: await gateRun({ kind: 'utxo', step: -120_000 }), evm: await gateRun({ kind: 'evm', step: -120_000 }) }
  check('S9 A\'s record was refused by storage, then the clock is set back two minutes and B sends, so B\'s stamp is dated before the one only A holds: A\'s gate still sees B\'s try and refuses A\'s Confirm, on Bitcoin and on EVM',
    isRefused(back.utxo) && isRefused(back.evm), `btc: ${tell(back.utxo)} | evm: ${tell(back.evm)}`)
  const tie = { utxo: await gateRun({ kind: 'utxo', ahead: 3_600_000 }), evm: await gateRun({ kind: 'evm', ahead: 3_600_000 }) }
  check('S10 ...and so with no step at all when storage\'s stamps lie ahead of the clock: A and B then date theirs alike, one past the newest there, and A\'s gate still tells B\'s try from its own',
    isRefused(tie.utxo) && isRefused(tie.evm) && tie.utxo.theirs === tie.utxo.mine && tie.evm.theirs === tie.evm.mine, `btc: ${tell(tie.utxo)} | evm: ${tell(tie.evm)}`)
  const free = [
    await gateRun({ kind: 'utxo', step: -120_000, who: null }), await gateRun({ kind: 'evm', step: -120_000, who: null }),
    await gateRun({ kind: 'utxo', ahead: 3_600_000, who: null }), await gateRun({ kind: 'utxo', step: -120_000, who: 'ledger:btc:0123456789abcdef' }),
  ]
  check('S11 control: with no try of another window since A\'s gate, or one of another account only, A\'s Confirm goes through whatever the clock did',
    free.every((x) => x.unsaved && x.r === null), free.map(tell).join(' | '))

  // S12: the merge itself: which stamps are dated anew, and that reading the same copy again changes nothing
  const st = (ts, account, more = {}) => ({ kind: 'lasttry', of: 'utxo', chainId: 'btc', ...(account !== undefined && { account }), ts, ...more })
  const merged = ledger.mergeLedger([st(1, 'seed')], [st(9, 'seed')], [st(2, 'seed')])
  check('S12 merge: a stamp another window wrote is dated past every stamp this window has for that chain, whatever the account, and only when it isn\'t already; this window\'s own stands while the other is as it was; other chains and kinds are left alone; and merging the same copy again changes nothing',
    s1(merged) === s1([st(10, 'seed')]) && s1(ledger.mergeLedger([st(2, 'seed')], merged, [st(2, 'seed')])) === s1(merged) &&
      s1(ledger.mergeLedger([st(1, 'seed')], [st(9, 'seed')], [st(9, 'seed')])) === s1([st(10, 'seed')]) &&
      s1(ledger.mergeLedger([st(1, 'seed')], [st(9, 'seed')], [st(12, 'seed')])) === s1([st(12, 'seed')]) &&
      s1(ledger.mergeLedger([st(1, 'seed')], [st(9, 'seed')], [st(1, 'seed')])) === s1([st(9, 'seed')]) &&
      s1(ledger.mergeLedger([], [st(9)], [st(2, 'seed')])) === s1([st(10, 'seed'), st(9)]) &&
      s1(ledger.mergeLedger([], [st(9, 'seed')], [st(2, 'seed', { chainId: 'ltc' }), st(3, undefined, { of: 'tron' })])) === s1([st(2, 'seed', { chainId: 'ltc' }), st(3, undefined, { of: 'tron' }), st(9, 'seed')]),
    s1(merged))
  await emptyLedger()

  refuse(false)
  B.store.lockSecureStore()
  await clearUtxoEverywhere()
}

console.log('--- T. a record is on the disk before its bytes go out (review 2026-12-11) ---')
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const utxo = await import('../src/lib/utxosend.ts')
  const B = await openWindow('t')
  const realSet = globalThis.localStorage.setItem
  const refuse = (on) => { globalThis.localStorage.setItem = on ? () => { throw new Error('QuotaExceededError') } : realSet }
  const TX = 'd1'.repeat(32)
  const built = { txid: TX, hex: '00', toAddress: 'bc1qpayee' }
  const tryA = async (answer = () => TX) => {
    let went = false
    const r = await utxo.broadcastUtxo({ broadcast: async () => { went = true; return answer() } }, CHAINS.btc, built, { account: 'seed' }).then((t) => t, (e) => e)
    return { went, r }
  }
  const said = (c) => (c.went ? 'sent' : `${c.r?.name}: ${String(c.r?.message).slice(0, 70)}`)
  const onDisk = async () => (await diskItems(B)).some((p) => p.txid === TX)
  const inMemory = () => ledger.pendingUtxo('btc').some((p) => p.txid === TX)

  // T1: storage refuses the record
  await clearUtxoEverywhere()
  refuse(true)
  let c = await tryA()
  refuse(false)
  check('T1 storage refuses the record of a first try (quota full): nothing is sent, in plain words',
    !c.went && c.r?.name === 'RecordNotStored' && isNotSent(c.r) && /wasn.t sent/i.test(c.r.message) && /nothing was sent/i.test(c.r.message), said(c))
  const held = await ledger.utxoInFlightBlock('btc', async () => false, 'seed')
  check('T1b ...and the record is taken back: nothing on disk, nothing in memory, nothing holding the next send back',
    !(await onDisk()) && !inMemory() && held === null, held === null ? '' : `held: ${held.reason}`)

  // T2: Solana and EVM record through the same function
  {
    const sends = []
    const mock = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      const { method } = JSON.parse(init.body)
      if (method === 'sendTransaction' || method === 'eth_sendRawTransaction') sends.push(method)
      return mock(url, init)
    }
    const skey = sol.deriveSolKey(MN)
    const devnet = sol.SOL_CHAINS['sol-devnet']
    const ix = solLib.sys.transferSol({ source: skey.address, destination: '11111111111111111111111111111112', amount: 1n })
    const unsigned = solLib.createTx(skey.address, [ix], '11111111111111111111111111111111')
    refuse(true)
    const se = await sol.broadcastSolSend(skey, { chain: devnet, asset: 'sol', to: '11111111111111111111111111111112', amount: 1n, feeLamports: 5000n, rentLamports: 0n, unsigned, blockhash: '11111111111111111111111111111111' }).then(() => null, (e) => e)
    refuse(false)
    net.evm = { byHash: {}, nonce: '0x7' }; net.send = 'ok'
    const CH = evm.EVM_CHAINS['base-sepolia']
    const key = evm.deriveEvmKey(MN)
    const EP = await evm.prepareEvmSend({ chain: CH, key, to: '0x000000000000000000000000000000000000dEaD', amount: 1000n, asset: 'gas' })
    refuse(true)
    const ee = await evm.broadcastEvmSend(key, EP).then(() => null, (e) => e)
    refuse(false)
    globalThis.fetch = mock
    net.evm = {}
    check('T2 the same for a Solana send and an EVM send: refused before anything reaches the network, no record left',
      se?.name === 'RecordNotStored' && ee?.name === 'RecordNotStored' && sends.length === 0 && ledger.pendingSol('sol-devnet').length === 0 && ledger.pendingEvm(CH.chainId).length === 0,
      `sol ${se?.name}, evm ${ee?.name}, sent ${sends.join(',') || 'nothing'}`)
  }

  // T3: the store locks while the record is being encrypted: its write is dropped
  const realEncrypt = crypto.subtle.encrypt
  let hold = null
  crypto.subtle.encrypt = function (...args) {
    const result = realEncrypt.apply(this, args)
    const h = hold
    if (h === null) return result
    hold = null
    h.reached()
    return h.held.then(() => result)
  }
  const holdNextEncrypt = () => {
    let release = () => {}
    const reached = new Promise((ok) => { hold = { reached: ok, held: new Promise((go) => { release = go }) } })
    return { reached, release: () => release() }
  }
  for (const [tag, label, again] of [['T3', 'locks', false], ['T3b', 'locks and unlocks again (the same wallet)', true]]) {
    await clearUtxoEverywhere()
    const h = holdNextEncrypt()
    const pend = tryA()
    const got = await Promise.race([h.reached.then(() => true), new Promise((r) => setTimeout(() => r(false), 500))])
    lockSecureStore()
    if (again) await unlockSecureStore(MN)
    h.release()
    c = await pend
    if (!again) await unlockSecureStore(MN)
    await secA.refreshSecure('pending')
    check(`${tag} the store ${label} while the record is being encrypted (its write is dropped): nothing is sent, and no record is left`,
      got && !c.went && c.r?.message === ledger.LOCKED_BEFORE_SEND && !(await onDisk()) && !inMemory(), `${got ? 'held' : 'no write to hold'}; ${said(c)}`)
  }
  hold = null
  crypto.subtle.encrypt = realEncrypt

  // T4: the store-locked mode Shell's openCaches falls back to: sends work from memory
  await clearUtxoEverywhere()
  lockSecureStore()
  c = await tryA()
  const kept = inMemory()
  await unlockSecureStore(MN)
  check('T4 with the store locked on purpose (it couldn\'t open; the ledger lives in memory), a send still goes out, recorded in memory', c.went && c.r === TX && kept, said(c))

  // T5: bytes already on record: that record covers them
  await clearUtxoEverywhere()
  const lost = await tryA(() => { throw new Error('mempool.space broadcast failed (HTTP 502)') })
  refuse(true)
  const retry = await tryA()
  refuse(false)
  await secA.refreshSecure('pending')
  check('T5 a Retry of bytes already on record goes out with storage refusing writes: the first try\'s record covers them, and stays',
    lost.went && lost.r?.definite === false && retry.went && retry.r === TX && (await onDisk()) && inMemory(), `${said(lost)} / ${said(retry)}`)

  const { readFileSync } = await import('node:fs')
  const send = readFileSync(new URL('../src/components/SendModal.tsx', import.meta.url), 'utf8')
  check('T6 the UTXO send form shows every refusal with nothing sent back on the form, never on its failed screen (whose headline speaks of something that went out): "Not sent", or "Didn\'t send it again" for bytes it already handed out with no clear answer',
    /if \(e instanceof NotSent\) \{\s*if \(handedOutRef\.current\.has\(built\.txid\)\) \{\s*setStep\(\{ kind: 'prepare-error', title: 'Didn’t send it again'[\s\S]{0,160}return\s*\}\s*setStep\(\{ kind: 'prepare-error', title: 'Not sent'[\s\S]{0,80}return/.test(send) &&
      !/instanceof AnotherTryRecorded/.test(send))
  // The Solana and TRON screens' broadcasts record through the same
  // recordPending (T2), so a record storage refuses reaches them too: each
  // broadcast's catch tells it apart before its failed step, whose headline
  // ("Broadcast failed", "Swap not completed", "Not completed") speaks of
  // something that went out (audit 2026-12-16, engines-5).
  const broadcasting = {
    SolSendModal: 'const handleBroadcast = ',
    SolSwapModal: 'const handleBroadcast = ',
    SolStakeModal: 'const handleBroadcast = ',
    TronSendModal: 'const settle = ',
    TronStakeModal: 'const settle = ',
  }
  const unheld = Object.entries(broadcasting).filter(([f, start]) => {
    const src = readFileSync(new URL(`../src/components/${f}.tsx`, import.meta.url), 'utf8')
    const from = src.indexOf(start)
    const to = from < 0 ? -1 : src.indexOf("kind: 'failed'", from)
    const handler = to < 0 ? '' : src.slice(from, to)
    return !(
      /import \{[^}]*\bNotSent\b[^}]*\} from '\.\.\/lib\/pending'/.test(src) &&
      /\.catch\(\(e(?:: unknown)?\) => \{\s*if \(!aliveRef\.current\) return\s*if \(e instanceof NotSent\) \{[\s\S]{0,400}?setStep\(\{ kind: 'prepare-error', title: 'Not sent', message: e\.message \}\)\s*return\s*\}\s*setStep\(\{\s*kind: 'failed'$/.test(handler + "kind: 'failed'") &&
      // its prepare-error step names it, and Back starts the form or list again
      /title=\{step\.title \?\? '[^']*'\}[\s\S]{0,160}?onBack=\{(?:\(\) => \{?\s*setStep\(\{ kind: '(?:form|list)' \}\)|reload\})/.test(src)
    )
  })
  check('T6b ...and so do the Solana send, swap and stake screens and the TRON send and stake screens: a refused record is "Not sent", back to the form or list, never their failed screen with its "Broadcast failed" or "Not completed" (audit 2026-12-16, engines-5)',
    unheld.length === 0, unheld.map(([f]) => f).join(', '))

  refuse(false)
  B.store.lockSecureStore()
  await clearUtxoEverywhere()
}

{
  const { rmSync } = await import('node:fs')
  for (const dir of scratchDirs) rmSync(dir, { recursive: true, force: true })
}

// ===========================================================================
console.log("--- U. a swap's deposit: held like any send, never a trusted address (2026-12-08) ---")
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const utxo = await import('../src/lib/utxosend.ts')
  const { sentToAddresses } = await import('../src/lib/sentlog.ts')
  const client = (fn) => ({ broadcast: fn })
  const fails = (msg) => client(async () => { throw new Error(msg) })
  const clear = async (id) => { for (const p of ledger.pendingUtxo(id)) await ledger.dropPending(p) }
  const KNOWN = 'mempool.space: sendrawtransaction RPC error: {"code":-27,"message":"Transaction already in block chain"}'
  const REFUSED = 'mempool.space: sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met"}'
  const LOST = 'mempool.space broadcast failed (HTTP 502)'
  // what the swap screen passes: the seed account's key, and the mark
  const SWAP = { account: 'seed', swap: true }

  // ---- the ledger's own marks ----
  await clear('btc')
  const rec = { kind: 'utxo', chainId: 'btc', txid: 'f0'.repeat(32), to: 'bc1qswapnetworkaddress', ts: Date.now(), account: 'seed', swap: true }
  const stored = () => ledger.pendingUtxo('btc').find((p) => p.txid === rec.txid)
  await ledger.recordPending(rec)
  await ledger.markPendingFailed(rec)
  check('U1 the swap mark survives markPendingFailed', stored()?.swap === true && stored().failed === true && stored().account === 'seed' && stored().to === rec.to)
  await ledger.markPendingSent(rec)
  check('U1b ...and markPendingSent, which clears the failed mark and nothing else', stored()?.swap === true && stored().failed === undefined && stored().account === 'seed' && stored().to === rec.to)
  await ledger.dropPending(rec)
  await ledger.markPendingFailed(rec)
  check('U1c ...and markPendingFailed for an attempt not on record yet', ledger.pendingUtxo('btc').length === 1 && stored()?.swap === true && stored().failed === true)
  await new Promise((r) => setTimeout(r, 50))
  lockSecureStore()
  const whileLocked = ledger.pendingUtxo('btc').length
  await unlockSecureStore(MN)
  check('U1d ...and a lock and unlock (it is stored with the entry, encrypted)',
    whileLocked === 0 && stored()?.swap === true && stored().failed === true && !store.get('kailah.sec.pending').includes('swap'))
  await clear('btc')

  // ---- the broadcast, on each chain that swaps ----
  // Made-up strings, as elsewhere in this suite: broadcastUtxo never parses them.
  let n = 0
  for (const [id, vault, payee] of [
    ['btc', 'bc1qswapnetworkaddressofthehour', 'bc1qsomeonepaid'],
    ['ltc', 'ltc1qswapnetworkaddressofthehour', 'ltc1qsomeonepaid'],
    ['doge', 'DSwapNetworkAddressOfTheHour', 'DSomeonePaid'],
  ]) {
    const chain = CHAINS[id]
    await clear(id)
    const one = () => ledger.pendingUtxo(id)
    const log = () => JSON.stringify(sentToAddresses(id))
    // a record's id alone identifies it across chains, so no two here share one
    const deposit = () => ({ txid: (0xd0 + n++).toString(16).repeat(32), hex: '00', toAddress: vault })
    const before = log()

    // a first try that goes out
    const d1 = deposit()
    let during
    let r = await utxo.broadcastUtxo(client(async () => { during = one()[0]; return d1.txid }), chain, d1, SWAP)
    check(`U2 ${id}: a swap's deposit is recorded BEFORE it goes out: marked a swap, for the seed account, with the swap network's address`,
      r === d1.txid && during?.txid === d1.txid && during.swap === true && during.account === 'seed' && during.to === vault && during.failed === undefined)
    check(`U3 ${id}: ...once out, the record is still marked and NOTHING was written to the send log`, one().length === 1 && one()[0].swap === true && log() === before, log())
    const held = await ledger.utxoInFlightBlock(id, async () => false, 'seed')
    check(`U4 ${id}: it holds the account's next send like any payment (the 30-minute rule), and only that account's`,
      held?.reason === 'pending' && held.entry.txid === d1.txid && held.entry.swap === true && (await ledger.utxoInFlightBlock(id, async () => false, 'another-account')) === null && one().length === 1)
    const speedUp = await ledger.utxoUnseenBlock(id, async () => false, 'ab'.repeat(32), 'seed')
    check(`U5 ${id}: ...and a Speed up of another payment, while the network doesn't show it (a scan can't see the coins it spends)`, speedUp?.reason === 'pending' && speedUp.entry.txid === d1.txid)
    check(`U6 ${id}: once the network shows it, the record goes without a word`, (await ledger.utxoInFlightBlock(id, async () => true, 'seed')) === null && one().length === 0)

    // "the network already has it"
    const d2 = deposit()
    r = await utxo.broadcastUtxo(fails(KNOWN), chain, d2, SWAP).catch((e) => e)
    check(`U7 ${id}: "already in block chain" is a success for a swap too, and still nothing is logged`, r === d2.txid && one()[0]?.swap === true && one()[0].failed === undefined && log() === before, log())
    await clear(id)

    // an answer that never came, then every kind of retry
    const d3 = deposit()
    r = await utxo.broadcastUtxo(fails(LOST), chain, d3, SWAP).catch((e) => e)
    check(`U8 ${id}: an unclear failure keeps the record, failed and still marked, and logs nothing (an ordinary send's address IS logged here, as "maybe paid")`,
      r instanceof utxo.UtxoBroadcastError && r.definite === false && one().length === 1 && one()[0].failed === true && one()[0].swap === true && one()[0].account === 'seed' && log() === before, log())
    r = await utxo.broadcastUtxo(fails(REFUSED), chain, d3, SWAP).catch((e) => e)
    check(`U9 ${id}: a retry the node refuses keeps the first try's record, failed and marked (the refusal is about the retry)`,
      r instanceof utxo.UtxoBroadcastError && r.definite === false && !/Nothing was sent/.test(r.message) && one()[0]?.failed === true && one()[0].swap === true && log() === before)
    r = await utxo.broadcastUtxo(fails(LOST), chain, d3, { account: 'seed' }).catch((e) => e)
    check(`U10 ${id}: a retry that forgets the option is still a swap's (the same bytes): marked, and nothing logged on a second unclear failure`,
      r instanceof utxo.UtxoBroadcastError && one().length === 1 && one()[0].swap === true && one()[0].failed === true && log() === before, log())
    r = await utxo.broadcastUtxo(fails(KNOWN), chain, d3).catch((e) => e)
    check(`U11 ${id}: ...nor when that retry learns the network already has it: the failed mark clears, the swap mark stays`,
      r === d3.txid && one().length === 1 && one()[0].swap === true && one()[0].failed === undefined && log() === before, log())
    await clear(id)

    const d4 = deposit()
    await utxo.broadcastUtxo(fails(LOST), chain, d4, SWAP).catch(() => null)
    let mid
    r = await utxo.broadcastUtxo(client(async () => { mid = one()[0]; return d4.txid }), chain, d4, SWAP)
    check(`U12 ${id}: a retry with the option that goes out cleanly: failed and a swap while in flight, then an ordinary attempt again, still a swap`,
      r === d4.txid && mid?.failed === true && mid.swap === true && one().length === 1 && one()[0].swap === true && one()[0].failed === undefined && one()[0].account === 'seed' && log() === before, log())
    await clear(id)

    const d5 = deposit()
    await utxo.broadcastUtxo(fails(LOST), chain, d5, SWAP).catch(() => null)
    const landed = await ledger.utxoInFlightBlock(id, async () => true, 'seed')
    check(`U13 ${id}: a deposit whose answer was lost and which the network then shows is reported ("went through after all"), its record still saying it was a swap`,
      landed?.reason === 'landed' && landed.entry.txid === d5.txid && landed.entry.swap === true && one().length === 1 && log() === before)
    if (landed) await ledger.dismissLanded(landed.entry)
    await clear(id)

    // a first try the node refuses
    const d6 = deposit()
    r = await utxo.broadcastUtxo(fails(REFUSED), chain, d6, SWAP).catch((e) => e)
    check(`U14 ${id}: a first try the node refuses drops the record ("Nothing was sent"), and logs nothing`,
      r instanceof utxo.UtxoBroadcastError && r.definite === true && /Nothing was sent/.test(r.message) && one().length === 0 && log() === before, log())

    // an ordinary send is as it was
    const s1 = { ...deposit(), toAddress: payee }
    r = await utxo.broadcastUtxo(client(async () => s1.txid), chain, s1, { account: 'seed' })
    check(`U15 ${id}: an ordinary send still records its address, and its record carries no swap mark`,
      r === s1.txid && sentToAddresses(id).includes(payee) && !sentToAddresses(id).includes(vault) && one().length === 1 && !('swap' in one()[0]), log())
    await clear(id)
    const s2 = { ...deposit(), toAddress: `${payee}too` }
    await utxo.broadcastUtxo(fails(LOST), chain, s2, { account: 'seed' }).catch(() => null)
    check(`U16 ${id}: ...and so does one whose answer was lost ("maybe paid"); a later try of it is not taken for a swap`,
      sentToAddresses(id).includes(`${payee}too`) && one().length === 1 && one()[0].failed === true && !('swap' in one()[0]))
    await utxo.broadcastUtxo(client(async () => s2.txid), chain, s2, { account: 'seed' })
    check(`U16b ${id}: ...even after its clean retry`, one().length === 1 && !('swap' in one()[0]) && one()[0].failed === undefined)
    await clear(id)
    const s3 = { ...deposit(), toAddress: `${payee}three` }
    await utxo.broadcastUtxo(fails(REFUSED), chain, s3, { account: 'seed' }).catch(() => null)
    check(`U17 ${id}: an ordinary send the node refuses still isn't logged`, !sentToAddresses(id).includes(`${payee}three`) && one().length === 0)

    // the log is left exactly as found, whichever address a swap pays
    const logged = log()
    const d7 = { ...deposit(), toAddress: payee }
    await utxo.broadcastUtxo(client(async () => d7.txid), chain, d7, SWAP)
    await utxo.broadcastUtxo(fails(LOST), chain, { ...deposit(), toAddress: `${payee}too` }, SWAP).catch(() => null)
    check(`U18 ${id}: a swap leaves the log exactly as it found it: an address already there stays, in its place`, log() === logged && logged !== before, log())
    await clear(id)

    // age
    await ledger.recordPending({ kind: 'utxo', chainId: id, txid: deposit().txid, to: vault, ts: Date.now() - ledger.UTXO_TTL_MS - 1, account: 'seed', swap: true })
    check(`U19 ${id}: a deposit older than 30 minutes no longer holds a send (the same rule as a payment)`, (await ledger.utxoInFlightBlock(id, async () => false, 'seed')) === null && one().length === 0)
    await clear(id)
  }

  // ---- the source: one way into the send log, and a swap doesn't take it ----
  {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL('../src/lib/utxosend.ts', import.meta.url), 'utf8')
    const body = src.slice(src.indexOf('export async function broadcastUtxo('))
    check('U20 broadcastUtxo writes the send log in one place only, and never for a swap',
      (src.match(/recordSentTo\(/g) ?? []).length === 1 && /const trust = \(\) => \{\s*if \(!swap\) recordSentTo\(chain\.id, built\.toAddress, wallet\)\s*\}/.test(body))
    check('U21 ...the mark comes from the option or from the record of the same transaction id, and goes on the record before the broadcast',
      /const same = pendingUtxo\(chain\.id\)\.filter\(\(p\) => p\.txid === built\.txid\)/.test(body) &&
        /swap: opts\?\.swap === true \|\| same\.some\(\(p\) => p\.swap === true\)/.test(body) &&
        body.indexOf('...(swap && { swap: true as const })') > 0 && body.indexOf('...(swap && { swap: true as const })') < body.indexOf('await recordPending(entry') &&
        body.indexOf('await recordPending(entry') < body.indexOf('await client.broadcast(built.hex)'))
  }
}

console.log('--- V. an answer that isn\'t the network\'s own, and a clock put back (review 2026-12-24) ---')
{
  const mockRpc = globalThis.fetch
  const tron = await import('../src/lib/tron.ts')
  const { sentToAddresses } = await import('../src/lib/sentlog.ts')
  const hex = (t) => Buffer.from(t).toString('hex')
  const send = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

  // --- TRON: a broadcast answered with something that isn't java-tron's ---
  const CH = tron.TRON_CHAINS['tron-nile']
  const clearTron = async () => { for (const p of ledger.pendingTron(CH.id)) await ledger.dropPending(p) }
  const node = { push: { result: true }, status: 200, lookup: () => ({}), receipt: () => ({}), bodies: [] }
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    if (path.endsWith('/broadcasttransaction')) {
      node.bodies.push(init.body)
      return send(node.push, node.status)
    }
    if (path.endsWith('/gettransactionbyid')) {
      const a = node.lookup(JSON.parse(init.body).value)
      return a instanceof Response ? a : send(a)
    }
    if (path.endsWith('/gettransactioninfobyid')) {
      const a = node.receipt()
      return a instanceof Response ? a : send(a)
    }
    return send({})
  }
  const tkey = tron.deriveTronKey(MN, true)
  const T0 = Date.now()
  const tprep = (id, to = 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M', extra = {}) => ({ chain: CH, asset: 'trx', to, amount: 1n, estimatedFeeSun: 0n, feeLimitSun: 0n, createsAccount: false,
    rawDataHex: '0a02aabb', rawData: {}, txID: id.repeat(64), expiration: T0 + 60_000, timestamp: T0, ...extra })
  const odd = {
    'an empty object': {}, 'a list': [], 'a word': '"ok"', null: 'null', "a gateway's words": { message: 'Service degraded' }, 'a numeric code': { code: 429, message: 'Too many requests' },
    'a refusal with no code': { result: false }, 'words that say expired, with no code': { result: false, message: hex('Session expired') }, 'a code of its own': { result: false, code: 'RATE_LIMITED', message: 'slow down' },
    // java-tron's own, but proof of nothing: the node may have taken it before either
    OTHER_ERROR: { result: false, code: 'OTHER_ERROR', message: hex('Error: expired cache') }, NOT_ENOUGH_EFFECTIVE_CONNECTION: { result: false, code: 'NOT_ENOUGH_EFFECTIVE_CONNECTION', message: hex('P2P no effective connection.') },
    'a result that is no true': { result: 'true' }, 'a yes about another transaction': { result: true, txid: 'e'.repeat(64) },
  }
  const wrong = []
  for (const [what, answer] of Object.entries(odd)) {
    await clearTron(); node.push = answer; node.bodies.length = 0
    const e = await rejects(() => tron.broadcastTronSend(tkey, tprep('a')))
    const held = ledger.pendingTron(CH.id)
    const next = await rejects(() => tron.assertNoTronInFlight(CH))
    const ok = e instanceof tron.TronBroadcastError && /may still go through/.test(e.message) && !/Nothing was sent/.test(e.message) && held.length === 1 && held[0].failed === true &&
      node.bodies.length === 1 && /may still go through/.test(next?.message ?? '')
    if (!ok) wrong.push(`${what}: ${String(e?.message ?? 'said sent').slice(0, 80)} (${held.length} on record; next send ${next === null ? 'allowed' : 'waits'})`)
  }
  check('V1 TRON: a broadcast answered with JSON that isn\'t a refusal the node names is no word on the payment: "may still go through", its record kept and marked failed, and the next send waits. "Nothing was sent" stood over them all, and the record went',
    wrong.length === 0, wrong.join(' | '))
  const refusals = ['SIGERROR', 'CONTRACT_VALIDATE_ERROR', 'CONTRACT_EXE_ERROR', 'BANDWITH_ERROR', 'TAPOS_ERROR', 'TOO_BIG_TRANSACTION_ERROR', 'SERVER_BUSY', 'NO_CONNECTION', 'BLOCK_UNSOLIDIFIED']
  const notRefused = []
  for (const code of refusals) {
    await clearTron(); node.push = { result: false, code, message: hex('Made-up reason.') }
    const e = await rejects(() => tron.broadcastTronSend(tkey, tprep('b')))
    if (!(/Made-up reason\./.test(e?.message ?? '') && /Nothing was sent/.test(e?.message ?? '') && ledger.pendingTron(CH.id).length === 0)) notRefused.push(`${code}: ${e?.message}`)
  }
  check('V1b ...while every refusal java-tron names (Wallet.java, broadcastTransaction) still says "Nothing was sent", with its reason, and lets the next send go', notRefused.length === 0, notRefused.join(' | '))
  await clearTron(); node.push = { result: false, code: 'SIGERROR', message: hex('x'.repeat(4_000)) }
  const long = await rejects(() => tron.broadcastTronSend(tkey, tprep('b')))
  check('V1c ...a reason of any length is cut short on the screen', /Nothing was sent/.test(long?.message ?? '') && long.message.length < 320, `${long?.message?.length} characters`)
  await clearTron(); node.push = { message: 'Service degraded' }
  const PAYEE = 'TRmZH7sn1PkHk5zW4fk2AEzywkE4PTbFmh'
  const maybe = await rejects(() => tron.broadcastTronSend(tkey, tprep('c', PAYEE)))
  node.push = { result: true }
  const resent = await tron.rebroadcastTron(CH, maybe).catch((e) => e)
  check('V1d after such an answer "Send again" posts the same signed body, and goes through', resent === 'c'.repeat(64) && node.bodies.at(-1) === node.bodies.at(-2) && ledger.pendingTron(CH.id).every((p) => p.failed !== true) && sentToAddresses(CH.id).includes(PAYEE), String(resent?.message ?? resent))

  await clearTron(); node.push = { result: true, txid: 'A'.repeat(64) }
  check('V1e ...and a yes that names it, in capitals too, is one, as is one that names none', (await tron.broadcastTronSend(tkey, tprep('a')).catch((e) => e)) === 'a'.repeat(64) && ledger.pendingTron(CH.id)[0]?.failed !== true)

  // --- TRON: a lookup answered with something that isn't about the transaction ---
  const ID = 'd'.repeat(64)
  const lookups = { 'an empty object': {}, "its own": { txID: ID }, 'its own, in capitals': { txID: ID.toUpperCase(), ret: [{ contractRet: 'SUCCESS' }] } }
  const about = {}
  for (const [what, answer] of Object.entries(lookups)) { node.lookup = () => answer; about[what] = `${await tron.tronTxSeen(CH, ID)} ${await tron.tronTxStatus(CH, ID)}` }
  check('V2 TRON: a lookup answered with the transaction is "seen", and java-tron\'s empty object is "never seen"', about['an empty object'] === 'false unseen' && about['its own'] === 'true ok' && about['its own, in capitals'] === 'true ok', JSON.stringify(about))
  const said = []
  for (const [what, answer] of Object.entries({
    "a gateway's words": { message: 'Service degraded' }, 'a list': [], 'a word': '"ok"', null: 'null', "another transaction's": { txID: 'e'.repeat(64) }, 'an id that is no text': { txID: 7 },
    'an empty object with a 503': () => send({}, 503),
  })) {
    node.lookup = () => (typeof answer === 'function' ? answer() : answer)
    const seen = await tron.tronTxSeen(CH, ID).then((v) => `seen ${v}`, () => null)
    const status = await tron.tronTxStatus(CH, ID).then((v) => `status ${v}`, () => null)
    if (seen !== null || status !== null) said.push(`${what}: ${seen} ${status}`)
  }
  check('V2b ...and any other answer is none: the lookup fails, as it does with no answer at all', said.length === 0, said.join(' | '))
  const failedIn = {}
  node.lookup = (id) => ({ txID: id, ret: [{ contractRet: 'REVERT' }] })
  for (const [what, answer] of Object.entries({
    'its receipt': { id: ID, blockNumber: 89152176 }, 'its receipt, in capitals': { id: ID.toUpperCase(), blockNumber: 89152176 },
    'no receipt': {}, 'a receipt with no block': { id: ID }, "another transaction's": { id: 'e'.repeat(64), blockNumber: 89152176 }, "a gateway's words": { message: 'Service degraded' }, null: 'null', 'an empty object with a 503': () => send({}, 503),
  })) {
    node.receipt = typeof answer === 'function' ? answer : () => answer
    failedIn[what] = await tron.tronTxStatus(CH, ID).catch((e) => `threw ${e.message}`)
  }
  node.receipt = () => ({})
  check('V2d ...and a failure is the block\'s only with a receipt that names the transaction and its block: with any other, the transaction is still waiting', Object.entries(failedIn).every(([what, s]) => s === (what.startsWith('its receipt') ? 'failed' : 'waiting')), JSON.stringify(failedIn))
  const ended = {}
  for (const result of ['SUCCESS', 'OUT_OF_ENERGY', 'REVERT']) {
    node.receipt = () => ({ id: ID, blockNumber: 89152176, ...(result === 'SUCCESS' ? {} : { result: 'FAILED' }), receipt: { result } })
    ended[result] = await tron.tronTxStatus(CH, ID).catch((e) => `threw ${e.message}`)
  }
  node.receipt = () => ({})
  check('V2e ...and how it ended there is the receipt\'s to say: one that says SUCCESS is of a payment that reached its block after the node had shown it failing', JSON.stringify(ended) === '{"SUCCESS":"ok","OUT_OF_ENERGY":"failed","REVERT":"failed"}', JSON.stringify(ended))
  await clearTron()
  await ledger.recordPending({ kind: 'tron', chainId: CH.id, txid: ID, to: 'x', expiration: Date.now() - 60_000, holdUntil: Date.now() - 1, ts: Date.now() - 120_000, failed: true })
  node.lookup = () => ({ message: 'Service degraded' })
  const oddThen = await rejects(() => tron.assertNoTronInFlight(CH)) // its window is over
  const keptThrough = ledger.pendingTron(CH.id).length
  node.lookup = (id) => ({ txID: id, ret: [{ contractRet: 'SUCCESS' }] })
  const landed = await rejects(() => tron.assertNoTronInFlight(CH))
  check('V2c ...so a payment whose answer was lost isn\'t forgotten over one: the next send waits, and the next check still finds that it went through', /^Couldn't check whether/.test(oddThen?.message ?? '') && keptThrough === 1 && landed instanceof ledger.EarlierSendLanded, `${keptThrough} on record, then ${landed?.message?.slice(0, 60) ?? 'allowed'}`)
  await clearTron()

  // --- TRON's hold, with the clock put back ---
  {
    const sec = await import('../src/lib/securestore.ts')
    const kept = sec.secureGet('pending')
    const realNow = Date.now
    let offset = 0
    Date.now = () => realNow() + offset
    const WEEK = 7 * 24 * 3600_000
    const entry = (id) => ledger.pendingTron(CH.id).find((p) => p.txid === id.repeat(64))
    const lostSend = async (id, ahead, windowMs) => {
      offset = ahead
      const now = Date.now()
      node.push = {}
      await rejects(() => tron.broadcastTronSend(tkey, tprep(id, undefined, { expiration: now + windowMs, timestamp: now })))
      offset = 0
    }
    try {
      await lostSend('1', WEEK, 60_000)
      const first = await ledger.tronInFlightBlock(CH.id, async () => false)
      await sec.securePersisted('pending'); await sec.refreshSecure('pending')
      const dated = entry('1')
      offset = 91_000
      const over = await ledger.tronInFlightBlock(CH.id, async () => false)
      offset = 0
      check('V4 TRON: an attempt recorded while the clock ran a week fast is dated now at the next check, on disk, its hold with it: it holds its own minute and the margin, not a week',
        first?.reason === 'pending' && Math.abs(dated?.ts - Date.now()) < 60_000 && Math.abs(dated?.holdUntil - dated?.ts - 90_000) < 1_000 && over === null,
        `${first?.reason ?? 'allowed'}, ${dated === undefined ? 'record gone' : `held ${Math.round((dated.holdUntil - dated.ts) / 1000)} s from ${Math.round((dated.ts - Date.now()) / 1000)} s`}; 91 s on: ${over?.reason ?? 'allowed'}`)
      await clearTron()
      await lostSend('2', 0, tron.TRON_MAX_EXPIRATION_MS)
      const longest = entry('2')
      check('V4b the longest hold a send can write is the one the ledger dates by (tron.ts\'s bound on a transaction\'s window, and its margin)', longest !== undefined && longest.holdUntil - longest.ts === ledger.TRON_HOLD_MAX_MS, `${longest?.holdUntil - longest?.ts} / ${ledger.TRON_HOLD_MAX_MS}`)
      await clearTron()
      await lostSend('3', 60_000, 60_000)
      const before = entry('3')?.ts
      const still = await ledger.tronInFlightBlock(CH.id, async () => false)
      check('V4c control: one recorded a minute fast keeps its date, and holds', still?.reason === 'pending' && before !== undefined && entry('3')?.ts === before)
      await clearTron()
      await ledger.recordPending({ kind: 'tron', chainId: CH.id, txid: '4'.repeat(64), to: 'x', expiration: Date.now() + 60_000, ts: Date.now() + WEEK })
      const older = await ledger.tronInFlightBlock(CH.id, async () => false)
      check('V4d an older build\'s record, which has no hold of its own, is dated now too and goes by the transaction\'s expiration as before', older?.reason === 'pending' && Math.abs(entry('4')?.ts - Date.now()) < 60_000 && entry('4')?.holdUntil === undefined)
      await clearTron()
      await lostSend('5', 0, 60_000)
      const states = []
      for (const [when, at] of [['put back an hour', -3600_000], ['right again', 10_000], ['its minute over', 61_000]]) {
        offset = at
        states.push(`${when}: ${(await ledger.tronInFlightBlock(CH.id, async () => false))?.reason ?? 'allowed'}`)
      }
      offset = 0
      check('V4e with the clock put back for one check and right at the next, a payment the chain can still take holds the next send until its own minute is over: dated an hour back meanwhile, its hold had passed and the first payment could still land (review 2026-12-24)',
        states.join(', ') === 'put back an hour: pending, right again: pending, its minute over: allowed', states.join(', '))
      await clearTron()
      await ledger.recordPending({ kind: 'tron', chainId: CH.id, txid: '6'.repeat(64), to: 'x', expiration: Date.now() + WEEK, holdUntil: Date.now() - 1, ts: Date.now() - 120_000, failed: true })
      const kept = entry('6') !== undefined
      check('V4f ...while an expiration further off than any hold lasts (a clock was wrong when it was made) holds nothing', kept && (await ledger.tronInFlightBlock(CH.id, async () => false)) === null, kept ? '' : 'no record to read')
      await clearTron()
      const byDays = []
      for (const [how, sendIt] of [['its answer lost', () => lostSend('7', 0, 60_000)], ['sent', () => ledger.recordPending({ kind: 'tron', chainId: CH.id, txid: '7'.repeat(64), to: 'x', expiration: Date.now() + 60_000, holdUntil: Date.now() + 90_000, ts: Date.now() })]]) {
        for (const back of [25, 48, 24 * 400]) {
          await sendIt()
          const at = async (ms) => { offset = ms; const b = await ledger.tronInFlightBlock(CH.id, async () => false); offset = 0; return b?.reason ?? 'allowed' }
          const said = [await at(-back * 3600_000), await at(10_000), await at(61_000)].join(', ')
          if (said !== 'pending, pending, allowed') byDays.push(`${how}, back ${back} h: ${said}`)
          await clearTron()
        }
      }
      check('V4g put back by a day or more it holds as well: the record read as older than any is kept, and went, so the next send went ahead at once', byDays.length === 0, byDays.join(' | '))
      await lostSend('8', 0, 60_000)
      offset = -48 * 3600_000
      await ledger.tronInFlightBlock(CH.id, async () => false)
      offset = 600_000
      const toldOf = await ledger.tronInFlightBlock(CH.id, async () => true)
      const dayOn = [23 * 3600_000, 25 * 3600_000].map((ms) => { offset = ms; return ledger.pendingTron(CH.id).length })
      offset = 0
      check('V4h ...and one that landed meanwhile is still told of after its minute, for a day', toldOf?.reason === 'landed' && dayOn.join() === '1,0', `${toldOf?.reason ?? 'allowed, with no word of it'}; on record 23 h and 25 h on: ${dayOn.join()}`)
    } finally {
      offset = 0
      await clearTron()
      Date.now = realNow
      sec.secureSet('pending', Array.isArray(kept) ? kept : [])
      await sec.securePersisted('pending')
    }
  }

  // --- TRON: what its card and its forms say ---
  {
    const PAGE = 'x'.repeat(5_000)
    const ACCOUNT = 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M'
    const words = {}
    for (const [what, make] of Object.entries({
      text: () => send({ Error: `class java.lang.IllegalArgumentException : ${PAGE}` }), number: () => send({ error: 7 }), odd: () => send('null'), page: () => send('<html>', 502), busy: () => send({}, 429), silent: () => { throw new TypeError('Failed to fetch') },
      // the node's empty object with an error status, and JSON that isn't about the account
      down: () => send({}, 503), gateway: () => send({ message: 'Service degraded' }), list: () => send([]), another: () => send({ address: PAYEE, balance: 5_000_000 }), 'no text': () => send({ address: 7, balance: 5_000_000 }),
    })) {
      globalThis.fetch = async () => make()
      words[what] = await tron.getTronAccount(CH, ACCOUNT).then((a) => ({ read: a }), (e) => e)
    }
    const own = `Couldn't read your balance on ${CH.networkName} right now. Your coins are safe; try again in a moment.`
    const card = Object.fromEntries(Object.entries(words).map(([k, e]) => [k, e instanceof Error ? tron.tronBalanceErrorText(e, CH) : `read as ${e.read.balance}`]))
    check('V3 TRON\'s card never repeats the data service\'s own text: whatever that is, it says the balance couldn\'t be read; a service that is busy or silent is named as before. And none of it is read as an account with nothing in it: the card said 0 TRX over the wallet\'s own coins, and the next good answer read as "Received" (review 2026-12-24)',
      Object.keys(card).filter((k) => k !== 'busy' && k !== 'silent').every((k) => card[k] === own) && Object.keys(card).length === 11 && card.silent.startsWith(`Couldn't reach the ${CH.networkName} network`) && card.busy === words.busy.message && !card.busy.startsWith("Couldn't read") && card.busy.length < 200, JSON.stringify(card).slice(0, 900))
    check('V3b ...and what a form can show of it is cut short', Object.values(words).every((e) => e instanceof Error && e.message.length > 0 && e.message.length <= 220) && words.text.message.length === 200, `${words.text.message?.length}`)
    // every reading of an account goes by the same rule: the card's, a send's checks and the stake screen's
    const stake = await import('../src/lib/tronstake.ts')
    const readers = {
      card: async () => (await tron.getTronAccount(CH, ACCOUNT)).balance, send: async () => tron.getTronBalance(CH, ACCOUNT),
      stake: async () => (await stake.fetchTronStake(CH, ACCOUNT)).stakedEnergy,
    }
    const accounts = {
      used: { address: ACCOUNT, balance: 7, frozenV2: [{ type: 'ENERGY', amount: 7 }] }, 'used, the address in hex': { address: tron.tronAddressToHex(ACCOUNT), balance: 7, frozenV2: [{ type: 'ENERGY', amount: 7 }] },
      'never used': {}, 'used and empty': { address: ACCOUNT }, "a gateway's words": { message: 'Service degraded' }, 'a list': [],
    }
    const readAs = {}
    for (const [who, read] of Object.entries(readers)) {
      readAs[who] = []
      for (const answer of Object.values(accounts)) {
        globalThis.fetch = async (url) => (String(url).endsWith('/wallet/getaccount') ? send(answer) : send({ reward: 0 }))
        readAs[who].push(await read().then(String, (e) => (/^Couldn't read an account on /.test(e.message) ? 'refused' : e.message)))
      }
    }
    globalThis.fetch = async (url) => (String(url).endsWith('/wallet/getaccount') ? send({ Error: 'class org.tron.core.exception.ContractValidateException : Made-up reason.' }) : send({ reward: 0 }))
    const stakeSays = await stake.fetchTronStake(CH, ACCOUNT).then(() => 'read', (e) => e.message)
    const { readFileSync, readdirSync } = await import('node:fs')
    const askers = readdirSync(new URL('../src/lib/', import.meta.url)).filter((f) => f.endsWith('.ts')).flatMap((f) => [...readFileSync(new URL(`../src/lib/${f}`, import.meta.url), 'utf8').matchAll(/'\/wallet\/getaccount'/g)].map(() => f))
    check('V3c ...nor does a send\'s own check, or the stake screen: an account is read only from an answer that names it, or as never used from the node\'s empty object, and one place asks for it',
      Object.values(readAs).every((r) => r.join() === '7,7,0,0,refused,refused') && askers.join() === 'tron.ts', `${JSON.stringify(readAs)} ${askers.join()}`)
    check('V3d ...and the stake screen still shows a node\'s reason without its Java name', stakeSays === 'Made-up reason.', stakeSays)
  }
  tkey.zero()

  // --- the Ethereum-type networks: the same rule, each server asked ---
  {
    const EV = { ...evm.EVM_CHAINS['base-sepolia'], rpcs: ['https://rpc-one.invalid', 'https://rpc-two.invalid'] }
    const ekey = evm.deriveEvmKey(MN)
    const clearEv = async () => { for (const p of ledger.pendingEvm(EV.chainId)) await ledger.dropPending(p) }
    const pushes = []
    let answer = () => ({})
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body)
      if (body.method !== 'eth_sendRawTransaction') return mockRpc(url, init)
      pushes.push(body.params[0])
      const a = answer(String(url).includes('one'), keccak256(body.params[0]))
      return a instanceof Response ? a : send({ jsonrpc: '2.0', id: body.id, ...a })
    }
    net.evm = { byHash: {}, nonce: '0x7' }
    const evil = 'Visit https://example.invalid/claim'
    const oddEvm = {
      "another transaction's hash": () => ({ result: `0x${'ab'.repeat(32)}` }), 'a word': () => ({ result: 'accepted' }), 'a result of null': () => ({ result: null }), 'a result of true': () => ({ result: true }), 'an empty object': () => send({}),
      "a gateway's JSON": () => send({ message: evil }, 429), 'a list': () => send([]), null: () => send('null'), 'a page': () => send('<html>', 200),
    }
    const wrongEvm = []
    for (const [what, a] of Object.entries(oddEvm)) {
      await clearEv(); answer = a; pushes.length = 0
      const prepared = await evm.prepareEvmSend({ chain: EV, key: ekey, to: '0x000000000000000000000000000000000000dEaD', amount: 1000n, asset: 'gas' })
      const e = await rejects(() => evm.broadcastEvmSend(ekey, prepared))
      const held = ledger.pendingEvm(EV.chainId)
      if (!(e instanceof evm.EvmBroadcastError && e.definite === false && /may still go through/.test(e.message) && !/example\.invalid/.test(e.message) && held.length === 1 && held[0].failed === true && pushes.length === 2 && pushes[0] === pushes[1])) wrongEvm.push(`${what}: ${e?.message ?? 'said sent'} (${held.length} on record, ${pushes.length} asked)`)
    }
    check('V9 Base, Ethereum, Arbitrum and BNB: a broadcast answered with anything but this transaction\'s own hash is no yes either: the other server is asked, and with neither saying so it "may still go through", its record kept and marked failed', wrongEvm.length === 0, wrongEvm.join(' | '))
    const yes = {}
    for (const [what, a] of Object.entries({ 'its hash': (_, h) => ({ result: h }), 'in capitals': (_, h) => ({ result: `0x${h.slice(2).toUpperCase()}` }), 'from the second server': (first, h) => ({ result: first ? 'accepted' : h }) })) {
      await clearEv(); answer = a
      const prepared = await evm.prepareEvmSend({ chain: EV, key: ekey, to: '0x000000000000000000000000000000000000dEaD', amount: 1000n, asset: 'gas' })
      const h = await evm.broadcastEvmSend(ekey, prepared).catch((e) => e)
      yes[what] = typeof h === 'string' && h === ledger.pendingEvm(EV.chainId)[0]?.hash && ledger.pendingEvm(EV.chainId)[0].failed !== true
    }
    check('V9b ...and its hash, from either server, is', Object.values(yes).every((ok) => ok), JSON.stringify(yes))
    await clearEv()

    // A lookup answered with neither a result nor an error. viem hands that on
    // as undefined, and reads it of a transaction as "not found": eleven
    // minutes after a payment whose answer was lost, a second one was offered
    // with no word of the first (review 2026-12-24).
    const DEAD = '0x000000000000000000000000000000000000dEaD'
    const none = { "a gateway's JSON": () => send({ message: evil }), 'no result': () => send({ jsonrpc: '2.0', id: 1 }), 'an empty body': () => new Response('', { status: 200 }), 'an empty object': () => send({}) }
    const looked = []
    const holds = []
    for (const [what, a] of Object.entries(none)) {
      for (const [second, want] of [['shows it waiting', 'pending'], ['has never seen it', 'unknown-to-network'], ['answers so too', 'unreachable']]) {
        await clearEv()
        const hash = H(77)
        const servers = []
        globalThis.fetch = async (url, init) => {
          const req = JSON.parse(init.body)
          const at = String(url).includes('one') ? 'first' : 'second'
          if (req.method !== 'eth_getTransactionByHash') return mockRpc(url, init)
          servers.push(at)
          if (at === 'first' || second === 'answers so too') return a()
          return reply(req.id, { result: second === 'shows it waiting' ? TX(hash) : null })
        }
        const status = await evm.evmAttemptStatus(EV, hash)
        if (status !== want || !servers.includes('second')) looked.push(`${what}, the second ${second}: ${status}, asked ${servers.join()}`)
        // the guard of the next send, past the ten minutes an unseen attempt is held
        await ledger.recordPending({ kind: 'evm', chainId: EV.chainId, nonce: 7, hash, to: DEAD, ts: Date.now() - ledger.EVM_UNKNOWN_GRACE_MS - 60_000, failed: true })
        const block = await ledger.evmInFlightBlock(EV.chainId, undefined, (h) => evm.evmAttemptStatus(EV, h))
        const held = ledger.pendingEvm(EV.chainId).length
        const right = want === 'unknown-to-network' ? block === null && held === 0 : block !== null && held === 1
        if (!right) holds.push(`${what}, the second ${second}: next send ${block?.reason ?? 'allowed'}, ${held} on record`)
      }
    }
    check('V9c ...and so for a lookup: one with neither a result nor an error in it says nothing of the transaction, the second server is asked, and with no word from it either the network couldn\'t be reached', looked.length === 0, looked.join(' | '))
    check('V9d ...so past its ten minutes a payment still waiting, or one nobody could say anything of, goes on holding the next send, its record kept; one the second server has never seen holds no more, as before', holds.length === 0, holds.join(' | '))
    await clearEv()

    // a result about no transaction, or another one
    const nameless = []
    for (const [what, tx, receipt] of [['an empty transaction', () => ({}), RECEIPT], ["another's", () => TX(H(78)), RECEIPT], ['an empty receipt', TX, () => ({})], ["another's receipt", TX, () => RECEIPT(H(78))], ['its own', TX, RECEIPT], ['its own, in capitals', (h) => ({ ...TX(h), hash: `0x${h.slice(2).toUpperCase()}` }), (h) => ({ ...RECEIPT(h), transactionHash: `0x${h.slice(2).toUpperCase()}` })]]) {
      const hash = H(77)
      globalThis.fetch = async (url, init) => {
        const req = JSON.parse(init.body)
        if (req.method === 'eth_getTransactionByHash') return reply(req.id, { result: tx(hash) })
        if (req.method === 'eth_getTransactionReceipt') return reply(req.id, { result: receipt(hash) })
        return mockRpc(url, init)
      }
      const status = await evm.evmAttemptStatus({ ...EV, id: `named-${what}`, rpcs: ['https://named-one.invalid', 'https://named-two.invalid'] }, hash)
      if (status !== (what.startsWith('its own') ? 'mined' : 'unreachable')) nameless.push(`${what}: ${status}`)
    }
    check('V9f ...nor does a result that names no transaction, or another one: it read as confirmed, and the hold was gone', nameless.length === 0, nameless.join(' | '))

    // the same answer to "is this a contract?" (servers of its own: the ones
    // above may be resting)
    const codeAsked = []
    globalThis.fetch = async (url, init) => {
      const req = JSON.parse(init.body)
      if (req.method === 'eth_estimateGas') return reply(req.id, { result: '0xc350' })
      if (req.method !== 'eth_getCode') return mockRpc(url, init)
      const first = String(url).includes('code-one')
      codeAsked.push(first ? 'first' : 'second')
      return first ? send({ message: evil }) : reply(req.id, { result: '0x6001' })
    }
    const toContract = await evm.prepareEvmSend({ chain: { ...EV, id: 'code-test', rpcs: ['https://code-one.invalid', 'https://code-two.invalid'] }, key: ekey, to: DEAD, amount: 1000n, asset: 'gas' }).catch((e) => e)
    check('V9e ...and to "is there a contract at this address?": the review\'s warning was gone with it', toContract?.recipientIsContract === true && codeAsked.join() === 'first,second', `${toContract?.message ?? toContract?.recipientIsContract}, asked ${codeAsked.join()}`)

    // a token the user holds beside the wallet's own, and a test run of its transfer that nobody made
    const TOKEN = { address: '0x1111111111111111111111111111111111111111', symbol: 'MADEUP', unnamed: false, decimals: 6, balance: 1_000_000n }
    const estimate = async (a) => {
      globalThis.fetch = async (url, init) => {
        const req = JSON.parse(init.body)
        if (req.method === 'eth_call') return reply(req.id, { result: '0x' + (1_000_000).toString(16).padStart(64, '0') })
        if (req.method === 'eth_estimateGas') return a(req, String(url).includes('one'))
        return mockRpc(url, init)
      }
      return evm.prepareEvmSend({ chain: EV, key: ekey, to: DEAD, amount: 1000n, asset: 'token', customToken: TOKEN }).then((p) => `ready, ${p.request.gas} gas`, (e) => evm.evmErrorText(e, EV))
    }
    const err = (code, message) => (req) => reply(req.id, { error: { code, message } })
    const ran = {
      'the contract refuses': await estimate(err(3, 'execution reverted: transfer not allowed')), 'nobody reached': await estimate(() => { throw new TypeError('Failed to fetch') }), 'a limit': await estimate(err(-32005, 'rate limit exceeded')),
      'a 429': await estimate(() => send({ message: 'Too Many Requests' }, 429)), 'no result': await estimate(() => send({ message: evil })), 'the first silent': await estimate((req, one) => { if (one) throw new TypeError('Failed to fetch'); return reply(req.id, { result: '0xc350' }) }),
      // servers' trouble of their own, as their software words it
      "a gateway's own error": await estimate((req) => send({ jsonrpc: '2.0', id: req.id, error: { code: -31001, message: 'Failed to receive any response from endpoints.' } }, 500)), 'no node behind it': await estimate((req) => send({ jsonrpc: '2.0', id: req.id, error: { code: -32011, message: 'no backend is currently healthy to serve traffic' } }, 503)),
      "a node's own error": await estimate(err(-32000, 'header not found')), 'an internal error': await estimate(err(-32603, 'Internal error')), 'a limit in other words': await estimate(err(-32007, '50/second request limit reached - reduce calls per second or upgrade your account')),
      // the contract's refusals, in its own words and as the nine servers word them
      'the contract, over a timeout of its own': await estimate(err(3, 'execution reverted: Cooldown timeout')), 'the contract, over a network of its own': await estimate(err(3, 'execution reverted: network error, unlock at the claim page')), 'the contract, over a limit of its own': await estimate(err(3, 'execution reverted: Transfer limit exceeded')),
      'the contract burns all its gas': await estimate(err(-32003, 'out of gas: gas required exceeds: 16777216')), 'the contract runs a bad instruction': await estimate(err(-32000, 'invalid opcode: INVALID')), 'the contract, on Base': await estimate(err(-32003, 'EVM error: InvalidFEOpcode')), 'the contract jumps nowhere': await estimate(err(-32000, 'invalid jump destination')),
    }
    // the rest of the endings, as Arbitrum's and BNB's servers word them
    for (const said of ['stack underflow (0 <=> 1)', 'stack limit reached 1024 (1023)', 'return data out of bounds', 'gas uint64 overflow']) ran[`the contract: ${said}`] = await estimate(err(-32000, said))
    // the first server past its limit all along, the second cut off once and resting
    {
      const TWO = { ...EV, id: 'mixed-test', rpcs: ['https://mixed-one.invalid', 'https://mixed-two.invalid'] }
      let cut = 0
      globalThis.fetch = async (url, init) => {
        const req = JSON.parse(init.body)
        if (String(url).includes('mixed-one')) return reply(req.id, { error: { code: -32016, message: 'over rate limit' } })
        if (req.method === 'eth_call') return reply(req.id, { result: '0x' + (1_000_000).toString(16).padStart(64, '0') })
        if (req.method === 'eth_estimateGas') { if (cut++ === 0) throw new TypeError('Failed to fetch'); return reply(req.id, { result: '0xc350' }) }
        return mockRpc(url, init)
      }
      ran['nobody reached: one limited, one cut off'] = await evm.prepareEvmSend({ chain: TWO, key: ekey, to: DEAD, amount: 1000n, asset: 'token', customToken: TOKEN }).then((p) => `ready, ${p.request.gas} gas`, (e) => evm.evmErrorText(e, TWO))
    }
    const blames = (t) => /contract refused the transfer/.test(t)
    const saidOf = (what, t) => what.startsWith('the contract') ? blames(t) : what.startsWith('nobody reached') ? /^Couldn't reach/.test(t) : what === 'the first silent' ? /^ready, \d+ gas$/.test(t) : /^Couldn't (reach the|work out the network fee for this send on) /.test(t)
    check('V10 a token the user added: its contract is blamed for its own refusal alone, whatever its reason mentions. A lost connection, or a server past its limit or with trouble of its own, asked it nothing, and read "Some airdropped tokens are deliberately non-transferable scams"',
      Object.entries(ran).every(([what, t]) => saidOf(what, t)) && Object.values(ran).every((t) => !/example\.invalid|-invalid/.test(t)),
      Object.entries(ran).filter(([what, t]) => !saidOf(what, t)).map(([what, t]) => `${what}: ${t.slice(0, 90)}`).join(' | '))
    await clearEv()
  }

  // --- Solana: two servers, an answer that isn't the network's ---
  const MAIN = sol.SOL_CHAINS.sol
  const [A, B] = MAIN.rpcs
  const srv = { [A]: null, [B]: null }
  const asked = []
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    const req = JSON.parse(init.body)
    asked.push(`${u === A ? 'A' : 'B'}:${req.method}`)
    const r = srv[u](req)
    if (r instanceof Response) return r
    return reply(req.id, r)
  }
  const clearMain = async () => { for (const p of ledger.pendingSol(MAIN.id)) await ledger.dropPending(p) }
  const savedRest = sol.solRpcTuning.restMs
  sol.solRpcTuning.restMs = 0
  const oddSol = {
    'a gateway\'s 429': () => send({ message: 'API rate limit exceeded' }, 429), 'its 503': () => send({ error: 'upstream unavailable' }, 503), 'an empty object': () => send({}), null: () => send('null'), 'a list': () => send([]), 'a word': () => send('"ok"'),
    'a result of null': () => ({ result: null }), "another transaction's id": () => ({ result: sigOf(Buffer.alloc(80, 7).toString('base64')) }), 'a result that is no text': () => ({ result: { ok: true } }), 'error text with no form': () => ({ error: 'rate limited' }),
  }
  const wrongSol = []
  for (const [what, answer] of Object.entries(oddSol)) {
    await clearMain()
    srv[A] = srv[B] = answer
    const entry = { kind: 'sol', chainId: MAIN.id, signature: 'V5', ts: Date.now(), lastValidBlockHeight: 9_999_999 }
    await ledger.recordPending(entry)
    const e = await sol.submitSolTx(MAIN, 'V5', 'AAAA', entry).then(() => 'said sent', (x) => x)
    const held = ledger.pendingSol(MAIN.id)
    const ok = e instanceof sol.SolBroadcastError && /may still go through/.test(e.message) && !/upstream|rate limit|API/.test(e.message) && e.signed === 'AAAA' && held.length === 1 && held[0].failed === true
    if (!ok) wrongSol.push(`${what}: ${String(e?.message ?? e).slice(0, 110)} (${held.length} on record${held[0]?.failed === true ? ', failed' : ''})`)
  }
  check('V5 Solana: a broadcast answered with anything but this transaction\'s id (a gateway\'s own JSON, a result of null, another id) is no word on the payment: "may still go through", the record kept and marked failed, the same bytes handed back. "Sent" stood over them all',
    wrongSol.length === 0, wrongSol.join(' | '))
  await clearMain()
  srv[A] = () => send({ message: 'API rate limit exceeded' }, 429); srv[B] = () => ({ result: 'V5b' })
  asked.length = 0
  const second = await sol.submitSolTx(MAIN, 'V5b', 'AAAA', undefined).catch((e) => e)
  check('V5b ...and a gateway\'s JSON from the first server sends the same bytes to the second, whose answer counts', second === 'V5b' && asked.join() === 'A:sendTransaction,B:sendTransaction', `${second?.message ?? second} | ${asked.join()}`)
  srv[A] = srv[B] = () => { throw new TypeError('Failed to fetch') }
  const neither = await sol.submitSolTx(MAIN, 'V5d', 'AAAA', undefined).catch((e) => e)
  check('V5d ...and with no answer from either server the words are whole (they ended in the middle of another sentence: "…try again in a). It may still go through.")', neither?.message === "The network didn't confirm it received this transaction. It may still go through.", neither?.message)
  srv[A] = () => ({ error: { code: -32000, message: 'z'.repeat(3_000) } }); srv[B] = srv[A]
  const wordy = await sol.getSolBalance(MAIN, 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk').catch((e) => e)
  check('V5e ...and a server\'s own text is cut short wherever a form can show it', wordy?.message?.length === 200, String(wordy?.message?.length))
  srv[A] = () => send({ message: 'API rate limit exceeded' }, 429)
  srv[B] = ({ method }) => (method === 'getBalance' ? { result: { context: { slot: 1 }, value: 4_200_000 } } : { result: null })
  const read = await sol.getSolBalance(MAIN, 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk').catch((e) => e)
  check('V5c ...and a read the first server\'s gateway turned away is answered by the second', read === 4_200_000n, String(read?.message ?? read))

  // a status lookup
  const unseen = () => ({ result: { context: { slot: 1 }, value: [null] } })
  const status = (value) => () => ({ result: { context: { slot: 1 }, value } })
  const statusOdd = { 'no list': status(undefined), 'an empty list': status([]), 'two entries': status([null, null]), text: status('none'), 'a list of text': status(['none']), 'a gateway\'s JSON': () => send({ message: 'API rate limit exceeded' }, 429), 'a result of null': () => ({ result: null }) }
  const oneOdd = []
  for (const [what, answer] of Object.entries(statusOdd)) {
    for (const [a, b] of [[answer, unseen], [unseen, answer], [answer, answer]]) {
      srv[A] = a; srv[B] = b
      const seen = await sol.solTxSeen(MAIN, 'V6').then((v) => `seen ${v}`, () => null)
      const st = a === b ? await sol.solTxStatus(MAIN, 'V6').then((v) => `status ${v}`, () => null) : null
      if (seen !== null || st !== null) oneOdd.push(`${what} (${a === b ? 'both' : a === answer ? 'the first' : 'the second'}): ${seen} ${st}`)
    }
  }
  srv[A] = srv[B] = unseen
  const bothUnseen = await sol.solTxSeen(MAIN, 'V6').catch((e) => e)
  srv[A] = status([{ slot: 1, confirmations: null, err: null, confirmationStatus: 'confirmed' }]); srv[B] = statusOdd['an empty list']
  const oneShows = await sol.solTxSeen(MAIN, 'V6').catch((e) => e)
  check('V6 Solana: "never seen" needs every server\'s word in the network\'s own form (a list of one, for the one asked about); a status answered any other way says nothing of the transaction, and one server that shows it is enough',
    oneOdd.length === 0 && bothUnseen === false && oneShows === true, `${oneOdd.join(' | ')} ${bothUnseen} ${oneShows}`)
  await clearMain()
  await ledger.recordPending({ kind: 'sol', chainId: MAIN.id, signature: 'V6b', ts: Date.now() - 6 * 3600_000, lastValidBlockHeight: 500, failed: true, to: '11111111111111111111111111111112' })
  const height = (rest) => (req) => (req.method === 'getEpochInfo' ? { result: { blockHeight: 1000, absoluteSlot: 22_001_000, epoch: 500 } } : rest(req))
  srv[A] = srv[B] = height(statusOdd['an empty list'])
  const oddGuard = await sol.assertNoSolInFlight(MAIN).then(() => null, (e) => e)
  const stillHere = ledger.pendingSol(MAIN.id).length
  srv[A] = height(status([{ slot: 1, confirmations: null, err: null, confirmationStatus: 'finalized' }]))
  const foundLater = await sol.assertNoSolInFlight(MAIN).then(() => null, (e) => e)
  check('V6b ...so a payment whose answer was lost isn\'t forgotten over one: the next check still finds that it went through', oddGuard === null && stillHere === 1 && foundLater instanceof ledger.EarlierSendLanded, `${stillHere} on record, then ${foundLater?.message?.slice(0, 60) ?? 'allowed'}`)
  await clearMain()

  // what its card says
  const cardSays = {}
  for (const [what, answer] of Object.entries({ text: () => ({ error: { code: -32000, message: 'y'.repeat(3_000) } }), odd: () => send({ message: 'API rate limit exceeded' }, 429), noForm: () => ({ error: 'rate limited' }), silent: () => { throw new TypeError('Failed to fetch') } })) {
    srv[A] = srv[B] = answer
    cardSays[what] = await sol.getSolBalance(MAIN, 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk').then(() => 'read', (e) => sol.solBalanceErrorText(e, MAIN))
  }
  check('V7 Solana\'s card never repeats a server\'s own text either: with an error answer it says the balance couldn\'t be read, and with no usable answer from either server that it couldn\'t reach the network',
    cardSays.text === `Couldn't read your balance on ${MAIN.networkName} right now. Your coins are safe; try again in a moment.` && /^Couldn't reach/.test(cardSays.odd) && cardSays.odd === cardSays.silent && cardSays.noForm === cardSays.silent, JSON.stringify(cardSays).slice(0, 500))

  // a server that was resting, with the clock put back
  {
    const realNow = Date.now
    let offset = 0
    Date.now = () => realNow() + offset
    const ADDR = 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk'
    const good = () => ({ result: { context: { slot: 1 }, value: 4_200_000 } })
    try {
      sol.solRpcTuning.restMs = 60_000
      offset = 24 * 3600_000 // past any rest an earlier check left
      srv[A] = () => { throw new TypeError('Failed to fetch') }; srv[B] = good
      await sol.getSolBalance(MAIN, ADDR)
      srv[A] = good
      asked.length = 0
      await sol.getSolBalance(MAIN, ADDR)
      const resting = asked.join()
      offset -= 3600_000
      asked.length = 0
      await sol.getSolBalance(MAIN, ADDR)
      check('V8 Solana: a server that was resting when the clock was put back an hour is asked first again; it was left for last for that hour, and its rest is a minute',
        resting === 'B:getBalance' && asked.join() === 'A:getBalance', `resting: ${resting}; after: ${asked.join()}`)
    } finally {
      Date.now = realNow
      sol.solRpcTuning.restMs = savedRest
    }
  }
  globalThis.fetch = mockRpc
}

console.log(failures === 0 ? '\nAll pending-ledger checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
