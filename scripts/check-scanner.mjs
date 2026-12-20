// check-scanner.mjs — OFFLINE (mock provider + mock localStorage).
// Proves the scan-frontier hardening and snapshot validation:
//  • a cold scan is uncapped (deep restores find their true frontier);
//  • the frontier is computed over scan ∪ cache (a provider hiding usage
//    can't cause address reuse);
//  • a provider inventing a run of fake-used addresses can push the frontier
//    at most GAP_LIMIT−1 past the pre-scan cache frontier, never past MAX_INDEX;
//  • a persisted snapshot must re-derive from the account's keys;
//  • after the 2026-10-27 audit: a failed worker pool stops taking items;
//    a scan from before a lock or erase writes nothing afterwards; a
//    snapshot carries its own flag; and the dashboard keeps the last
//    complete balance, queues rescans as asked, polls a chain on a backup
//    slowly, and a send says when coins couldn't load; confirmations count
//    from a tip no lower than the payment's block, and quick polls advance
//    them; a tip cached ahead of the clock is not fresh (audit 2026-12-16,
//    r2storage-4).
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}
const { deriveAccount } = await import('../src/lib/keys.ts')
const { CHAINS } = await import('../src/lib/networks.ts')
const { scanAccount } = await import('../src/lib/scanner.ts')
const { unlockSecureStore } = await import('../src/lib/securestore.ts')
const { snapshotMatchesAccount } = await import('../src/lib/statecache.ts')
const { lockSecureStore } = await import('../src/lib/securestore.ts')
const addrcache = await import('../src/lib/addrcache.ts')

const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const acct = deriveAccount(MNEMONIC, CHAINS.btc)
await unlockSecureStore(MNEMONIC) // caches are encrypted; the key comes from the seed
let failures = 0
const check = (name, cond, detail = '') => {
  if (!cond) failures++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

// --- frontier ---------------------------------------------------------------
const addrIndex = new Map()
for (let b = 0; b <= 1; b++) for (let i = 0; i <= 120; i++) addrIndex.set(acct.address(b, i).address, [b, i])
const mkClient = (usedFn) => ({
  getTipHeight: async () => 100,
  getAddressStats: async (address) => {
    const [b, i] = addrIndex.get(address) ?? [0, 9999]
    const used = usedFn(b, i)
    return { balance: { confirmed: used ? 1000n : 0n, unconfirmed: 0n }, txCount: used ? 1 : 0 }
  },
  getAddressUtxos: async () => [],
  getAddressTxs: async () => [],
})
const honest = (b, i) => (b === 0 ? i <= 23 : i <= 3)
const cold = await scanAccount(acct, mkClient(honest))
check('cold scan uncapped: deep wallet gets its true frontier', cold.nextReceive.index === 24 && cold.nextChange.index === 4, `receive=${cold.nextReceive.index} change=${cold.nextChange.index}`)
const warm = await scanAccount(acct, mkClient(honest))
check('warm scan reproduces the frontier', warm.nextReceive.index === 24 && warm.nextChange.index === 4)
const liar = await scanAccount(acct, mkClient(() => true))
check('fake-used run capped at GAP_LIMIT-1 past the cache frontier', liar.nextReceive.index === 24 + 19 && liar.nextChange.index === 4 + 19, `receive=${liar.nextReceive.index} change=${liar.nextChange.index}`)
const hider = await scanAccount(acct, mkClient(() => false))
check('hidden usage cannot drag the frontier back (no reuse), never past MAX_INDEX', hider.nextReceive.index >= 24 && hider.nextReceive.index <= 1000 && hider.nextChange.index >= 4, `receive=${hider.nextReceive.index} change=${hider.nextChange.index}`)

// --- snapshot validation ------------------------------------------------------
const a = (branch, index, used) => ({ address: acct.address(branch, index).address, branch, index, used })
const base = {
  balance: { confirmed: 0n, unconfirmed: 0n },
  addresses: [a(0, 0, true), a(1, 0, true)],
  nextReceive: a(0, 1, false),
  nextChange: a(1, 1, false),
  utxos: [], txs: [], rawTxs: [], tipHeight: 0,
  incomplete: { balance: false, utxos: true },
}
check('honest snapshot validates', snapshotMatchesAccount(base, acct))
check('forged nextReceive address rejected', !snapshotMatchesAccount({ ...base, nextReceive: { ...base.nextReceive, address: 'bc1qattacker0000000000000000000000000000xx' } }, acct))
check('forged entry in addresses rejected', !snapshotMatchesAccount({ ...base, addresses: [base.addresses[0], { ...base.addresses[1], address: base.addresses[0].address }] }, acct))
check('receive address on change branch rejected', !snapshotMatchesAccount({ ...base, nextReceive: a(1, 1, false) }, acct))
check('out-of-range index rejected', !snapshotMatchesAccount({ ...base, nextChange: { ...base.nextChange, index: 5000 } }, acct))
check("another wallet's snapshot rejected", !snapshotMatchesAccount(base, deriveAccount('legal winner thank year wave sausage worth useful legal winner thank yellow', CHAINS.btc)))

// --- encrypted cache round trip -----------------------------------------------
// The caches persist as AES-GCM ciphertext under a seed-derived key: lock
// drops the key and the mirror; unlock with the same seed restores the data;
// unlock with another seed (or tampering) yields nothing.
await new Promise((r) => setTimeout(r, 50)) // let the background persist land
const blob = store.get('kailah.sec.addrmap')
check('cache persisted as an opaque blob (no JSON, no xpub in the clear)',
  typeof blob === 'string' && blob.includes('.') && !/[{}"]/.test(blob) && !blob.includes(acct.xpubs.xpub.slice(0, 12)), String(blob).slice(0, 40))
const before = addrcache.get(acct.xpubs.xpub)
lockSecureStore()
check('locked: cache reads empty', addrcache.get(acct.xpubs.xpub).receive.length === 0)
await unlockSecureStore(MNEMONIC)
const after = addrcache.get(acct.xpubs.xpub)
check('unlock with the same seed restores the cache', JSON.stringify(after) === JSON.stringify(before) && before.receive.length > 0, `${before.receive.length} receive indices`)
lockSecureStore()
await unlockSecureStore('legal winner thank year wave sausage worth useful legal winner thank yellow')
check("another seed cannot read this wallet's cache", addrcache.get(acct.xpubs.xpub).receive.length === 0)
lockSecureStore()
store.set('kailah.sec.addrmap', blob.slice(0, -4) + 'AAAA') // tamper the ciphertext tail
await unlockSecureStore(MNEMONIC)
check('tampered blob is rejected (reads empty, no throw)', addrcache.get(acct.xpubs.xpub).receive.length === 0)

// --- after the 2026-10-27 bug audit -------------------------------------------
{
  const { runPool } = await import('../src/lib/scanner.ts')
  const { secureGet, secureRemove, clearSecureStore } = await import('../src/lib/securestore.ts')
  const { saveStateSnapshot, loadStateSnapshot } = await import('../src/lib/statecache.ts')
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  // BL12: a failed pool stops taking items
  let calls = 0
  const err = await runPool([...Array(20).keys()], 4, async (i) => {
    calls++
    await sleep(5)
    if (i === 0) throw new Error('down')
  }).then(() => null, (e) => e)
  await sleep(50)
  check('S1 once one item fails, the pool stops taking items: no requests spent on a pass that has failed (BL12)', err?.message === 'down' && calls === 4, `${calls} calls`)

  // BL9: an erased wallet's scan writes nothing afterwards
  lockSecureStore()
  await unlockSecureStore(MNEMONIC)
  const used = acct.address(0, 0).address
  let release = () => {}
  let gate = Promise.resolve()
  const client = {
    getTipHeight: async () => {
      await gate
      return 800_000
    },
    getAddressStats: async (addr) => ({ balance: { confirmed: addr === used ? 1n : 0n, unconfirmed: 0n }, txCount: addr === used ? 1 : 0 }),
    getAddressUtxos: async () => [],
    getAddressTxs: async () => [],
  }
  store.delete('kailah.tipcache.v1')
  secureRemove('addrmap')
  const control = await scanAccount(acct, client)
  await sleep(50)
  check('S2 control: a scan writes the tip cache and the address map', store.has('kailah.tipcache.v1') && Object.keys(secureGet('addrmap') ?? {}).includes(acct.xpubs.xpub))
  store.delete('kailah.tipcache.v1')
  secureRemove('addrmap')
  gate = new Promise((r) => (release = r))
  const orphan = scanAccount(acct, client)
  clearSecureStore() // the user erases the wallet mid-scan…
  const OTHER = 'legal winner thank year wave sausage worth useful legal winner thank yellow'
  await unlockSecureStore(OTHER) // …and restores another
  release()
  await orphan
  await sleep(100)
  check('S2b the erased wallet\'s scan, finishing afterwards, writes no tip cache back (BL9)', !store.has('kailah.tipcache.v1'))
  check('S2c ...and none of its address map into the next wallet\'s store', !Object.keys(secureGet('addrmap') ?? {}).includes(acct.xpubs.xpub))
  lockSecureStore()
  await unlockSecureStore(MNEMONIC)

  // BL10: a snapshot says it's one; a real partial scan doesn't
  saveStateSnapshot('btc', control)
  const snap = loadStateSnapshot('btc')
  check('S3 a restored snapshot carries its own flag, a scan doesn\'t (BL10)', snap?.snapshot === true && snap.incomplete?.utxos === true && control.snapshot === undefined)

  // the dashboard's side, read from the source
  const { readFileSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
  const app = read('App.tsx')
  check('S4 polls tell a snapshot by its flag, not by a real scan\'s missing coins (BL10)', /const snapshotOnly = baseline\?\.snapshot === true/.test(app) && !/snapshotOnly = baseline\?\.incomplete/.test(app))
  const { partialRescanDue, PARTIAL_RESCAN_MS } = await import('../src/lib/pollbackoff.ts')
  const T0 = 1_760_000_000_000
  const missed = (what) => ({ incomplete: { balance: false, utxos: what === 'utxos', history: what === 'history' } })
  const rule = PARTIAL_RESCAN_MS === 600_000 &&
    partialRescanDue(missed('utxos'), T0, T0 + PARTIAL_RESCAN_MS) && !partialRescanDue(missed('utxos'), T0, T0 + PARTIAL_RESCAN_MS - 1) &&
    partialRescanDue(missed('history'), T0, T0 + PARTIAL_RESCAN_MS) && !partialRescanDue(missed('history'), T0, T0 + 60_000) &&
    !partialRescanDue({ ...missed('utxos'), snapshot: true }, T0, T0 + PARTIAL_RESCAN_MS * 6) && !partialRescanDue(missed('none'), T0, T0 + PARTIAL_RESCAN_MS * 6) &&
    !partialRescanDue(undefined, undefined, T0)
  check('S4b ...and a real scan that missed coins, or history (review of round 2, 2026-12-16), is scanned in full again every 10 minutes, not left until the balance moves; never a snapshot, and Dogecoin stays quick (review 2026-10-28)',
    rule && /const partialDue = partialRescanDue\(baseline, fullScanAtRef\.current\[key\], Date\.now\(\)\)/.test(app) &&
      /\(budgetChain \|\| \(!snapshotOnly && !partialDue\)\)/.test(app) && /if \(prevAccount === undefined\) fullScanAtRef\.current\[key\] = Date\.now\(\)/.test(app))
  check('S5 a partial scan keeps the last complete balance on screen, with a note (BM4)', /const keepLast = kept != null && kept\.incomplete\?\.balance !== true/.test(app) && /showing the last complete balance/.test(app))
  check('S6 a rescan queued mid-scan runs as asked (quick stays quick) and not for a network hidden since (BL11)',
    /pendingManualScanRef\.current\[key\] = \{ quick: opts\?\.quick === true/.test(app) && /if \(shown\) refreshSlotRef\.current\?\.\(key, queued\.quick \? \{ quick: true \} : undefined\)/.test(app))
  check('S7 a chain whose backup is answering polls on the slow, 10-minute cadence (BL7)', /getClient\(chain\)\.onBackup\(\)/.test(app) && /poll\('slow'\), 600_000/.test(app))
  const card = read('components/ChainCard.tsx')
  check('S8 a possibly-low balance is marked and never reads "Nothing here yet" (BM4)', /const isEmpty = balance !== null && !partialBalance/.test(card) && /balance may be higher/.test(card))
  const send = read('components/SendModal.tsx')
  check('S9 with coins that couldn\'t load, a send says so instead of "Insufficient funds" (BM5)', /state\.incomplete\?\.utxos === true && \/\^Insufficient funds\//.test(send))

  // BM10: confirmations from a tip that can't trail the chain, advanced on quick polls
  const a0 = acct.address(0, 0).address
  let tip = 900_005
  let tipCalls = 0
  const TX = {
    txid: 'ab'.repeat(32), height: 900_000, time: 1_760_000_000, fee: 500n, rbfSignaled: false,
    inputs: [{ address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', value: 100_500n, prevTxid: 'cd'.repeat(32), prevVout: 0 }],
    outputs: [{ address: a0, value: 100_000n }],
  }
  const chainClient = {
    getTipHeight: async () => (tipCalls++, tip),
    getAddressStats: async (x) => (x === a0 ? { balance: { confirmed: 100_000n, unconfirmed: 0n }, txCount: 1 } : { balance: { confirmed: 0n, unconfirmed: 0n }, txCount: 0 }),
    getAddressUtxos: async (x) => (x === a0 ? [{ txid: TX.txid, vout: 0, value: 100_000n, confirmed: true }] : []),
    getAddressTxs: async (x) => (x === a0 ? [TX] : []),
  }
  // a cached tip (fresh, so no network call) that trails the block the payment is in
  store.set('kailah.tipcache.v1', JSON.stringify({ btc: { h: 899_990, at: Date.now() } }))
  const full = await scanAccount(acct, chainClient)
  check('S10 a confirmed payment never reads 0 confirmations: the tip is at least its block (BM10)', full.txs[0]?.confirmations === 1 && full.tipHeight === 900_000, `${full.txs[0]?.confirmations} conf at tip ${full.tipHeight}`)
  store.set('kailah.tipcache.v1', JSON.stringify({ btc: { h: 900_000, at: 0 } })) // stale: the next tip read goes out
  const quick = await scanAccount(acct, chainClient, { quickCheckAgainst: full })
  check('S11 a quick poll that finds nothing changed still advances the confirmations', quick.txs[0]?.confirmations === 6 && quick.tipHeight === 900_005 && quick.balance === full.balance, `${quick.txs[0]?.confirmations} conf`)
  tipCalls = 0
  const again = await scanAccount(acct, chainClient, { quickCheckAgainst: quick })
  check('S11b ...from the tip cache while it is fresh (no extra request), handing back the same state when the tip hasn\'t moved', again === quick && tipCalls === 0)
  // the cache ages out at the 600 s poll cadence: once no payment still shows
  // its count, a quick poll reads the cached tip however old (review 2026-10-28)
  store.set('kailah.tipcache.v1', JSON.stringify({ btc: { h: 900_007, at: 0 } }))
  tip = 900_009; tipCalls = 0
  const deep = await scanAccount(acct, chainClient, { quickCheckAgainst: quick })
  check('S11c past the confirmations the list shows, a quick poll asks for no live tip, the cache being stale or not (Dogecoin\'s budget)',
    tipCalls === 0 && deep.txs[0]?.confirmations === 8, `${tipCalls} tip call(s), ${deep.txs[0]?.confirmations} conf`)
  store.set('kailah.tipcache.v1', JSON.stringify({ btc: { h: 900_001, at: 0 } }))
  tipCalls = 0
  const shallow = await scanAccount(acct, chainClient, { quickCheckAgainst: { ...full, txs: full.txs.map((t) => ({ ...t, confirmations: 2 })), tipHeight: 900_001 } })
  check('S11d ...while one still shows its count gets one live tip when the cache is stale', tipCalls === 1 && shallow.txs[0]?.confirmations === 10, `${tipCalls} tip call(s)`)
  // A tip cached while the clock ran fast is dated ahead of it once the
  // clock is put right. It read as fresh until the clock caught up: no live
  // tip for that long, and counts that stood still (audit 2026-12-16,
  // r2storage-4). The cache is plain storage, so a planted entry did the same.
  const ahead = (at) => store.set('kailah.tipcache.v1', JSON.stringify({ btc: { h: 900_001, at } }))
  ahead(Date.now() + 3_600_000)
  tipCalls = 0
  const fullAhead = await scanAccount(acct, chainClient)
  const redated = JSON.parse(store.get('kailah.tipcache.v1') ?? '{}').btc?.at
  check('S11e a tip cached an hour ahead of the clock is not fresh: a full scan asks for the live tip and shows the current count, and the cache is dated now',
    tipCalls === 1 && fullAhead.txs[0]?.confirmations === 10 && typeof redated === 'number' && redated <= Date.now() && Date.now() - redated < 60_000,
    `${tipCalls} tip call(s), ${fullAhead.txs[0]?.confirmations} conf`)
  ahead(Date.now() + 3_600_000)
  tipCalls = 0
  const quickAhead = await scanAccount(acct, chainClient, { quickCheckAgainst: { ...full, txs: full.txs.map((t) => ({ ...t, confirmations: 2 })), tipHeight: 900_001 } })
  check('S11f ...and so does a quick poll while a payment still shows its count', tipCalls === 1 && quickAhead.txs[0]?.confirmations === 10, `${tipCalls} tip call(s), ${quickAhead.txs[0]?.confirmations} conf`)
  ahead('soon')
  tipCalls = 0
  const oddDate = await scanAccount(acct, chainClient)
  check('S11g ...as does an entry whose date is no number', tipCalls === 1 && oddDate.txs[0]?.confirmations === 10, `${tipCalls} tip call(s)`)
  ahead(Date.now() - 60_000)
  tipCalls = 0
  const minuteOld = await scanAccount(acct, chainClient)
  check('S11h control: a tip cached a minute ago is still used, with no live call', tipCalls === 0 && minuteOld.tipHeight === 900_001 && minuteOld.txs[0]?.confirmations === 2, `${tipCalls} tip call(s)`)

  // BM29: a scan for an account removed meanwhile keeps no address map
  secureRemove('addrmap')
  await scanAccount(acct, chainClient, { persist: () => false })
  await sleep(50)
  check('S12 a scan whose account was removed meanwhile (persist says no) writes no address map (BM29)', !Object.keys(secureGet('addrmap') ?? {}).includes(acct.xpubs.xpub))
  await scanAccount(acct, chainClient, { persist: () => true })
  await sleep(50)
  check('S12b ...and one whose account is still there does', Object.keys(secureGet('addrmap') ?? {}).includes(acct.xpubs.xpub))
}

// --- the "Received" alert (audit 2026-12-16, utxo-5) --------------------------
// A pending send of the wallet's own that leaves the network (expired, pushed
// out in a fee spike, replaced) gives its coins back: the balance grows by what
// it took. The alert read that growth as "Received"; lib/alerts.ts's
// utxoReceived takes off what the account's own sends that left the list gave
// back. Real scans of a mocked esplora history, the rows classified as the
// wallet classifies them.
{
  const { utxoReceived } = await import('../src/lib/alerts.ts')
  const stranger = deriveAccount('legal winner thank year wave sausage worth useful legal winner thank yellow', CHAINS.btc).address(0, 0).address
  const a0 = acct.address(0, 0).address
  const a1 = acct.address(0, 1).address
  const c0 = acct.address(1, 0).address
  const spend = (txid, fee) => ({
    txid, height: null, time: 1_760_000_500, fee, rbfSignaled: true,
    inputs: [{ address: a0, value: 100_000n, prevTxid: 'f0'.repeat(32), prevVout: 0 }],
    outputs: [{ address: stranger, value: 60_000n }, { address: c0, value: 100_000n - 60_000n - fee }],
  })
  const FUND = {
    txid: 'f0'.repeat(32), height: 900_000, time: 1_760_000_000, fee: 300n, rbfSignaled: false,
    inputs: [{ address: stranger, value: 100_300n, prevTxid: 'ee'.repeat(32), prevVout: 0 }],
    outputs: [{ address: a0, value: 100_000n }],
  }
  const SEND = spend('e1'.repeat(32), 1_000n) // 60,000 out, fee 1,000: takes 61,000
  const BUMP = spend('e2'.repeat(32), 3_000n) // Speed up: the same coin, fee 3,000
  const PAY = {
    txid: 'd1'.repeat(32), height: null, time: 1_760_000_900, fee: 200n, rbfSignaled: false,
    inputs: [{ address: stranger, value: 25_200n, prevTxid: 'dd'.repeat(32), prevVout: 1 }],
    outputs: [{ address: a1, value: 25_000n }],
  }
  // what esplora answers: confirmed = chain funded - spent; pending = mempool funded - spent
  const world = (pending, payment) => {
    const stats = { [a0]: { confirmed: 100_000n, unconfirmed: pending ? -100_000n : 0n, txs: pending ? [pending, FUND] : [FUND] } }
    if (pending) stats[c0] = { confirmed: 0n, unconfirmed: pending.outputs[1].value, txs: [pending] }
    if (payment) stats[a1] = { confirmed: 0n, unconfirmed: 25_000n, txs: [PAY] }
    const at = (x) => stats[x] ?? { confirmed: 0n, unconfirmed: 0n, txs: [] }
    return {
      getTipHeight: async () => 900_010,
      getAddressStats: async (x) => ({ balance: { confirmed: at(x).confirmed, unconfirmed: at(x).unconfirmed }, txCount: at(x).txs.length }),
      getAddressUtxos: async () => [],
      getAddressTxs: async (x) => at(x).txs,
    }
  }
  store.set('kailah.tipcache.v1', JSON.stringify({ btc: { h: 900_010, at: Date.now() } }))
  const scan = (pending, payment) => scanAccount(acct, world(pending, payment))
  const held = await scan(null, false) // 100,000
  const sending = await scan(SEND, false) // 39,000: the send takes 61,000 until it confirms
  const dropped = await scan(null, false) // the send left the network: 100,000 again
  const paid = await scan(null, true) // a payment of 25,000 arrived
  const bumped = await scan(BUMP, true) // the send replaced by Speed up, and the payment
  const total = (s) => s.balance.confirmed + s.balance.unconfirmed
  const sendRow = sending.txs.find((t) => t.txid === SEND.txid)
  check('S13 the fixture reads as the wallet reads it: the send pending, taking 61,000 of 100,000; then 100,000 again; the payment pending, 25,000',
    total(held) === 100_000n && total(sending) === 39_000n && sendRow?.pending === true && sendRow.amount === -61_000n &&
      total(dropped) === 100_000n && dropped.txs.length === 1 && total(paid) === 125_000n && paid.txs.some((t) => t.txid === PAY.txid && t.direction === 'in' && t.amount === 25_000n),
    `${total(held)} ${total(sending)} ${total(dropped)} ${total(paid)}`)
  const shown = (v) => (v === null ? 'nothing' : String(v))
  const gone = utxoReceived(sending, dropped)
  check('S13b the wallet\'s own pending send leaving the network raises no "Received" (it said "Received 0.00061 BTC")', gone === null, shown(gone))
  const arrived = utxoReceived(dropped, paid)
  check('S13c a new payment still alerts, its amount', arrived === 25_000n, shown(arrived))
  const both = utxoReceived(sending, paid)
  check('S13d the send leaving and a payment arriving between two scans announce the payment alone (25,000, not 86,000)', both === 25_000n, shown(both))
  const sped = utxoReceived(sending, bumped)
  check('S13e a Speed up\'s replacement spends the coins of the send it replaced: a payment beside one is still announced, less the 2,000 the replacement added to the fee, as before',
    sped === 23_000n, shown(sped))
  check('S13f no alert for the first scan, for a send going out, or for a Speed up alone',
    utxoReceived(undefined, held) === null && utxoReceived(held, sending) === null && utxoReceived(sending, await scan(BUMP, false)) === null)
  // BlockCypher serves a large transaction in part: a row whose inputs it cut off reads as incoming
  const cut = await scan({ ...SEND, inputs: [], partial: true }, false)
  const cutRow = cut.txs.find((t) => t.txid === SEND.txid)
  const cutGone = utxoReceived(cut, dropped)
  check('S13g a pending row served in part that left the list (here it read as incoming): what it gave back can\'t be told, so nothing is announced',
    cutRow?.partial === true && cutRow.direction === 'in' && cutGone === null, shown(cutGone))
  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  // A history read that failed only trims the list (scanner.ts): the pending send's row goes missing
  // while the send itself is still out there, and the alert took that for a send that left the
  // network, keeping a real payment's alert to its amount less the send's (final review 2026-12-16).
  const lossy = (pending, payment) => {
    const w = world(pending, payment)
    return { ...w, getAddressTxs: async (x) => (x === a0 || x === c0 ? Promise.reject(new Error('HTTP 503')) : w.getAddressTxs(x)) }
  }
  // a payment larger than the send (90,000 against 61,000), so that reading the lost row as a send that
  // left would announce a wrong 29,000 rather than nothing: the case tells the rule from its absence
  const BIG = { ...PAY, txid: 'd2'.repeat(32), inputs: [{ ...PAY.inputs[0], value: 90_200n }], outputs: [{ address: a1, value: 90_000n }] }
  const bigPay = (w) => ({
    ...w,
    getAddressStats: async (x) => (x === a1 ? { balance: { confirmed: 0n, unconfirmed: 90_000n }, txCount: 1 } : w.getAddressStats(x)),
    getAddressTxs: async (x) => (x === a1 ? [BIG] : w.getAddressTxs(x)),
  })
  const short = await scanAccount(acct, bigPay(lossy(SEND, false))) // the send still pending, the payment arrived, a0's and c0's history lost
  const missed = utxoReceived(sending, short)
  const later = utxoReceived(sending, await scanAccount(acct, bigPay(world(SEND, false)))) // the next complete scan, measured from the last complete one
  check('S13i a scan whose history came back short says so (incomplete.history) and announces nothing, since it can\'t tell a send that left from a row the read lost; the next complete scan still announces the payment, measured from the last complete one',
    short.incomplete?.history === true && !short.txs.some((t) => t.txid === SEND.txid) && short.txs.some((t) => t.txid === BIG.txid) && missed === null && later === 90_000n && sending.incomplete?.history === false,
    `flag ${short.incomplete?.history}, short ${shown(missed)}, later ${shown(later)}`)
  check('S13h the dashboard\'s UTXO alert goes by that rule: the baseline is utxoAlertBaseline\'s (the last complete scan; a short one only while there is none), the toast names what utxoReceived announces',
    /const got = utxoReceived\(lastTotalsRef\.current\[key\], state\)\n(?:\s*\/\/[^\n]*\n)*\s+lastTotalsRef\.current\[key\] = utxoAlertBaseline\(lastTotalsRef\.current\[key\], state\)\n\s+if \(got !== null\) \{\n\s+const msg = `Received \$\{formatCoin\(got, chain\.decimals\)\} \$\{chain\.ticker\}`/.test(app) &&
      !/total > prev/.test(app))
  // App's own loop, replayed on the real scanner: a background poll quick-checks against the scan
  // on screen unless partialRescanDue says a full scan is due; the alert is utxoReceived against
  // utxoAlertBaseline's baseline. A short scan withheld its alert, but quick polls then handed the
  // same short scan back until the balance moved, and with no baseline yet the payment that moved
  // it was measured against nothing (review of round 2, 2026-12-16).
  {
    const { utxoAlertBaseline } = await import('../src/lib/alerts.ts')
    const { partialRescanDue } = await import('../src/lib/pollbackoff.ts')
    const loseA0 = (w) => ({ ...w, getAddressTxs: async (x) => (x === a0 ? Promise.reject(new Error('HTTP 503')) : w.getAddressTxs(x)) })
    const dash = () => ({ shown: undefined, base: undefined, lastFull: undefined, now: 1_760_000_000_000, toasts: [] })
    const poll = async (d, client, { quick = true } = {}) => {
      const due = partialRescanDue(d.shown, d.lastFull, d.now)
      const prevAccount = quick && d.shown !== undefined && d.shown.snapshot !== true && !due ? d.shown : undefined
      if (prevAccount === undefined) d.lastFull = d.now
      const state = await scanAccount(acct, client, prevAccount !== undefined ? { quickCheckAgainst: prevAccount } : {})
      const got = utxoReceived(d.base, state)
      if (got !== null) d.toasts.push(got)
      d.base = utxoAlertBaseline(d.base, state)
      d.shown = state
      d.now += 60_000
    }
    // 1: the unlock scan loses a0's history; quick polls; the payment arrives, then confirms
    const one = dash()
    await poll(one, loseA0(world(null, false)), { quick: false })
    const shortAtUnlock = one.shown.incomplete?.history === true
    for (let i = 0; i < 3; i++) await poll(one, world(null, false))
    await poll(one, world(null, true))
    await poll(one, world(null, true))
    check('S13j App\'s loop: after an unlock scan whose history came back short, the payment that arrives next is announced once (the short scan stood in as the baseline), and nothing more',
      shortAtUnlock && one.toasts.length === 1 && one.toasts[0] === 25_000n, `toasts ${JSON.stringify(one.toasts.map(String))}`)
    // 2: a complete unlock; the payment first seen in a short scan; quick polls find nothing new
    const two = dash()
    await poll(two, world(null, false), { quick: false })
    await poll(two, loseA0(world(null, true)))
    const quiet = two.toasts.length === 0 && two.shown.incomplete?.history === true
    for (let i = 0; i < 12; i++) await poll(two, world(null, true))
    check('S13k ...and a payment first seen in a short scan is announced by the full scan that comes due within ten minutes, once, by its own amount',
      quiet && two.toasts.length === 1 && two.toasts[0] === 25_000n && two.shown.incomplete?.history === false, `toasts ${JSON.stringify(two.toasts.map(String))}`)
  }
}

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
