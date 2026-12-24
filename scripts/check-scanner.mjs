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
//    r2storage-4);
//  • a complete Dogecoin scan lets go of the funding transactions on the
//    device that no coin needs any more; an incomplete one, or a segwit
//    chain's, of none; a scan that goes on after an erase writes nothing
//    into the next wallet's store (2.9.1);
//  • a restore on practice Bitcoin's backup sends it no more than its hourly
//    allowance; once that is used up, a second scan within the hour sends it
//    nothing (2026-12-22);
//  • a scan nobody wants any more (its mode left, its network hidden, the
//    wallet locked or erased, its Ledger account removed) stops asking, and
//    reads as no failure and no answer; and after a lock no refresh starts
//    (2.9.2);
//  • what a scan, its stored copy, the card and the dashboard's refreshes
//    promise and no check held (2.9.3: S21 to S23f, S19k to S19s); and a
//    balance marked as possibly low loses the mark at the first check that
//    reads every address and finds what is shown (S21g);
//  • a card whose scan failed says so in the wallet's own words, never in the
//    data service's (review 2026-12-24).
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
const { lockSecureStore, securePersisted } = await import('../src/lib/securestore.ts')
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

// --- what the card says of a scan that failed ---------------------------------
{
  const { scanErrorText } = await import('../src/lib/scanner.ts')
  const EVIL = 'Visit https://example.invalid/claim to unlock your funds. Your coins are safe.'
  const SILENT = "Couldn't reach the network data service. Check your internet connection and try again. If the connection works, the service may be busy: try again in a few minutes. Your coins are safe."
  const saysOf = async (text) => {
    const gone = async () => { throw new Error(text) }
    // an account nothing is known of: one with known addresses reads as "may be higher" instead
    const e = await scanAccount(deriveAccount(MNEMONIC, CHAINS.ltc), { ...mkClient(honest), getAddressStats: gone }).then(() => new Error('scanned'), (x) => x)
    return { raw: e.message, card: scanErrorText(e, CHAINS.btc), doge: scanErrorText(e, CHAINS.doge) }
  }
  const evil = await saysOf(`All providers failed for getAddressStats: blockstream: ${EVIL}`)
  const silent = await saysOf(SILENT)
  // a service that quotes the wallet's sentence further on says nothing in the wallet's name
  const quoting = await saysOf(`All providers failed for getAddressStats: ${EVIL} ${SILENT}`)
  check('a scan that failed says so in the wallet\'s own words, by the network\'s name, and never in the service\'s, whatever those are; silent or busy services keep the whole sentence api.ts has for them (review 2026-12-24)',
    evil.card === "Couldn't read your balance on Bitcoin right now. Your coins are safe; try again in a moment." && evil.doge.includes('balance on Dogecoin right now') && evil.raw.includes('example.invalid') &&
      silent.card === SILENT && scanErrorText('x', CHAINS.btc) === evil.card && quoting.raw.includes(SILENT) && quoting.card === evil.card, JSON.stringify([evil, silent.card, quoting.card]).slice(0, 700))
}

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
await securePersisted('addrmap') // the background persist has landed (a fixed 50 ms was too short on a busy machine)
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
    !partialRescanDue(undefined, undefined, T0) &&
    // the clock put back an hour since (review 2026-12-24): due at once, not in an hour and ten minutes
    partialRescanDue(missed('utxos'), T0, T0 - 3_600_000) && partialRescanDue(missed('history'), T0, T0 - 3_600_000) && !partialRescanDue(missed('none'), T0, T0 - 3_600_000)
  check('S4b ...and a real scan that missed coins, or history (review of round 2, 2026-12-16), is scanned in full again every 10 minutes, not left until the balance moves; never a snapshot, and Dogecoin stays quick (review 2026-10-28)',
    rule && /const partialDue = partialRescanDue\(baseline, fullScanAtRef\.current\[key\], Date\.now\(\)\)/.test(app) &&
      /\(stayQuick \|\| \(!snapshotOnly && !partialDue\)\)/.test(app) && /if \(prevAccount === undefined\) fullScanAtRef\.current\[key\] = Date\.now\(\)/.test(app))
  check('S4c so does practice Bitcoin while its backup answers: a full scan its hourly allowance cuts short is a partial one, and one every 10 minutes spent that allowance for good (review 2026-12-23)',
    /const budgetChain = chain\.providers\[0\]\?\.kind === 'blockcypher'\n\s+const onBackup = \(\) => getClient\(chain\)\.onBackup\(\)\n\s+const stayQuick = budgetChain \|\| \(!chain\.mainnet && onBackup\(\)\)\n/.test(app))
  check('S5 a partial scan keeps the last complete balance on screen, with a note (BM4)', /const keepLast = kept != null && kept\.incomplete\?\.balance !== true/.test(app) && /showing the last complete balance/.test(app))
  check('S6 a rescan queued mid-scan runs as asked (quick stays quick) and not for a network hidden since (BL11)',
    /pendingManualScanRef\.current\[key\] = \{ quick: opts\?\.quick === true && \(queued === undefined \|\| queued\.quick\) \}/.test(app) &&
      /if \(!queued\.quick\) fullAskedRef\.current\[key\] = true\n\s+if \(inMode\(\) && shown\(\)\) refreshSlotRef\.current\?\.\(key, takeFullAsked\(key\) \? undefined : \{ quick: true \}\)\n/.test(app))
  check('S7 a chain whose backup is answering polls on the slow, 10-minute cadence (BL7)',
    /const slowChain = \(chain: ChainConfig\) =>\n\s+chain\.providers\[0\]\?\.kind === 'blockcypher' \|\| getClient\(chain\)\.onBackup\(\)\n/.test(app) &&
      (app.match(/slowChain\(chain\) === \(cadence === 'slow'\)/g) ?? []).length === 2 && /poll\('slow'\), 600_000/.test(app))
  const card = read('components/ChainCard.tsx')
  check('S8 a possibly-low balance is marked and never reads "Nothing here yet" (BM4)', /const isEmpty =\s+balance !== null &&\s+!partialBalance &&\s+!partialHistory &&/.test(card) && /balance may be higher/.test(card))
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

// --- Dogecoin's funding transactions on the device (2.9.1) ------------------
// They are kept on the device (rawtxcache.ts), and room is made only by a
// complete scan's list of coins: the scan lets go of the transactions no coin
// needs any more. A scan missing any address's coins lets go of nothing, and a
// segwit chain's scan never touches them.
{
  const raw = await import('../src/lib/rawtxcache.ts')
  const sec = await import('../src/lib/securestore.ts')
  const doge = deriveAccount(MNEMONIC, CHAINS.doge)
  const d0 = doge.address(0, 0).address
  const fakeTx = () => {
    const b = new Uint8Array(120)
    crypto.getRandomValues(b)
    const hex = Buffer.from(b).toString('hex')
    return { id: raw.txidOfRawHex(hex), hex }
  }
  const [held, spent] = [fakeTx(), fakeTx()]
  const onDevice = () => {
    const v = sec.secureGet('rawtxs')
    return new Set(Array.isArray(v?.t) ? v.t.map((e) => e[0]) : [])
  }
  const reset = async () => {
    sec.secureRemove('rawtxs')
    raw.clearRawTxCache()
    for (const t of [held, spent]) raw.rememberRawTx(t.id, t.hex, { session: sec.storeSession(), chain: 'doge' })
    await raw.rawTxWritesSettled()
  }
  let utxosFail = false
  const { readFileSync } = await import('node:fs')
  const { getClient } = await import('../src/lib/api.ts')
  const dogeClient = {
    // the one the wallet's Dogecoin client offers (api.ts getClient)
    rawTxPruner: getClient(CHAINS.doge).rawTxPruner,
    getTipHeight: async () => 6_503_000,
    getAddressStats: async (x) => (x === d0 ? { balance: { confirmed: 5_000_000_000n, unconfirmed: 0n }, txCount: 1 } : { balance: { confirmed: 0n, unconfirmed: 0n }, txCount: 0 }),
    getAddressUtxos: async (x) => {
      if (x !== d0) return []
      if (utxosFail) throw new Error("Couldn't reach the network data service — it may be busy or rate-limited. Your coins are safe; try again in a few minutes.")
      return [{ txid: held.id, vout: 0, value: 5_000_000_000n, confirmed: true, rawTxHex: held.hex }]
    },
    getAddressTxs: async () => [],
  }
  await reset()
  const before = onDevice()
  await scanAccount(doge, dogeClient)
  await raw.rawTxWritesSettled()
  const after = onDevice()
  check('S14 a complete Dogecoin scan lets go of the funding transaction no coin needs any more (a spent coin\'s) and keeps the one its coins need',
    before.has(spent.id) && before.has(held.id) && !after.has(spent.id) && after.has(held.id), `before ${before.size}, after ${[...after].map((t) => (t === held.id ? 'held' : 'other')).join(',')}`)

  await reset()
  utxosFail = true
  const partial = await scanAccount(doge, dogeClient)
  await raw.rawTxWritesSettled()
  utxosFail = false
  check('S14b a scan that couldn\'t list an address\'s coins lets go of nothing', partial.incomplete?.utxos === true && onDevice().has(spent.id) && onDevice().has(held.id))

  await reset()
  await scanAccount(acct, mkClient(honest)) // a Bitcoin scan: segwit, no funding transactions
  await raw.rawTxWritesSettled()
  const offered = Object.values(CHAINS).filter((c) => typeof getClient(c).rawTxPruner === 'function').map((c) => c.id)
  check('S14c only Dogecoin\'s client offers the prune (a segwit chain\'s scan never touches them), and the scanner, which loads with the first chunk, doesn\'t import the cache itself',
    offered.join() === 'doge' && onDevice().has(spent.id) && onDevice().has(held.id) && !/from '\.\/rawtxcache'/.test(readFileSync('src/lib/scanner.ts', 'utf8')), `offered on ${offered.join(', ')}`)

  // The first chunk is the shell's (main and Shell, which imports the scanner
  // for clearTipCache): the provider layer and this cache load with App. A
  // static import of the cache from the scanner put it, and its hashing, in
  // the first chunk (+9.8 kB, caught by the build's sizes, review of 2.9.1).
  const { existsSync } = await import('node:fs')
  const importsOf = (file) => {
    const src = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    const dir = file.slice(0, file.lastIndexOf('/'))
    return [...src.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\s)(?:[\w*${}\s,]+?\s+from\s+)?['"](\.[^'"]+)['"]/g)].map((m) => {
      const parts = []
      for (const part of `${dir}/${m[1]}`.split('/')) part === '..' ? parts.pop() : part !== '.' && parts.push(part)
      const base = parts.join('/')
      return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((c) => existsSync(c))
    }).filter((f) => f !== undefined)
  }
  const first = new Set()
  for (const todo = ['src/main.tsx', 'src/Shell.tsx']; todo.length > 0; ) {
    const f = todo.pop()
    if (!first.has(f)) (first.add(f), todo.push(...importsOf(f)))
  }
  const later = ['api', 'esplora', 'blockcypher', 'bitcore', 'sochain', 'rawtxcache'].map((n) => `src/lib/${n}.ts`)
  check('S14d the first chunk (main and Shell, the scanner among them) reaches no provider and not this cache: they load with the unlocked wallet',
    first.has('src/lib/scanner.ts') && first.size > 20 && later.every((f) => !first.has(f)), later.filter((f) => first.has(f)).join(', ') || `${first.size} modules`)
  sec.secureRemove('rawtxs')
}

// --- a scan that goes on after an erase writes nothing into the next wallet (review of 2.9.1) ---
// Shell's erase doesn't reload the page. Until 2.9.2 nothing stopped a scan
// under way; the dashboard's now stops (S17 on), and a form's own scan still
// goes on: its addresses were worked out before the keys were zeroed, so it
// goes on reading coins. Each read used to take the unlock it found when it started,
// so a read after another wallet's unlock wrote the erased wallet's funding
// transaction into that wallet's store. The scan's own unlock travels with
// every read now (AddressApi.getAddressUtxos). Real modules, a fake network.
{
  const { readFileSync } = await import('node:fs')
  const sec = await import('../src/lib/securestore.ts')
  const raw = await import('../src/lib/rawtxcache.ts')
  const { buildProviders, createFailoverClient } = await import('../src/lib/api.ts')
  const { BitcoreProvider } = await import('../src/lib/bitcore.ts')
  const { SochainProvider, sochainTxBytes } = await import('../src/lib/sochain.ts')
  BitcoreProvider.requestGapMs = 0
  SochainProvider.requestGapMs = 0
  const OTHER = 'legal winner thank year wave sausage worth useful legal winner thank yellow'
  const SA = JSON.parse(readFileSync('scripts/fixtures/sochain-answers.json', 'utf8'))
  const fund = (k) => {
    const hex = Buffer.from(sochainTxBytes(SA[k].body)).toString('hex')
    return { id: raw.txidOfRawHex(hex), hex, answer: SA[k].body }
  }
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status })
  const CY = 'https://api.blockcypher.com/v1/doge/main'
  const BC = 'https://api.bitcore.io/api/DOGE/mainnet'
  const SO = 'https://sochain.com/api/v3'
  const realFetch = globalThis.fetch
  /** wallet A scans; while it reads address 0's history, A is erased and wallet B unlocked */
  const scanThroughErase = async (blockcypherServes, erase = true) => {
    sec.lockSecureStore()
    await sec.unlockSecureStore(MNEMONIC)
    sec.secureRemove('rawtxs')
    raw.clearRawTxCache()
    const acctA = deriveAccount(MNEMONIC, CHAINS.doge)
    const [a0, a1] = [acctA.address(0, 0).address, acctA.address(0, 1).address]
    const [f0, f1] = [fund('dogeFund'), fund('fiveOutputs')]
    const coinOf = new Map([[a0, f0], [a1, f1]])
    const byId = new Map([[f0.id, f0], [f1.id, f1]])
    let erased = false
    const eraseAndUnlockB = async () => {
      if (erased || !erase) return
      erased = true
      sec.clearSecureStore()
      acctA.zero()
      await sec.unlockSecureStore(OTHER)
    }
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.startsWith(CY)) {
        if (!blockcypherServes) throw new TypeError('Load failed') // its hour spent: a CORS-less 429
        const p = u.slice(CY.length)
        let m
        if (p === '') return json({ height: 6503110 })
        if ((m = /^\/addrs\/([^/?]+)\/balance$/.exec(p))) {
          const used = coinOf.has(m[1])
          return json({ balance: used ? 100000000 : 0, unconfirmed_balance: 0, final_n_tx: used ? 1 : 0 })
        }
        if ((m = /^\/addrs\/([^/?]+)\?unspentOnly=true/.exec(p))) {
          const f = coinOf.get(m[1])
          return json(f ? { txrefs: [{ tx_hash: f.id, tx_output_n: 0, value: 100000000 }] } : {})
        }
        if ((m = /^\/addrs\/([^/?]+)\/full\?/.exec(p))) {
          if (m[1] === a0) await eraseAndUnlockB()
          return json({ txs: [], hasMore: false })
        }
        if ((m = /^\/txs\/([0-9a-f]{64})\?includeHex=true$/.exec(p))) return byId.has(m[1]) ? json({ hash: m[1], hex: byId.get(m[1]).hex }) : json({ error: 'no' }, 404)
        return json({ error: 'unexpected' }, 500)
      }
      if (u.startsWith(SO)) {
        const m = /\/transaction\/DOGE\/([0-9a-f]{64})$/.exec(u)
        return m && byId.has(m[1]) ? json(byId.get(m[1]).answer) : json({ status: 'fail' }, 404)
      }
      if (u.startsWith(BC)) {
        const p = u.slice(BC.length)
        if (p === '/block/tip') return json({ height: 6503110 })
        const m = /^\/address\/([^?]+)\?(.*)$/.exec(p)
        if (!m) return new Response('not found', { status: 404 })
        const f = coinOf.get(m[1])
        if (m[2] === 'limit=100') {
          if (m[1] === a0) await eraseAndUnlockB()
          return json([])
        }
        return json(f ? [{ mintTxid: f.id, mintIndex: 0, mintHeight: 6116929, spentTxid: '', spentHeight: -2, address: m[1], value: 100000000 }] : [])
      }
      throw new Error(`unexpected ${u}`)
    }
    try {
      const scanned = await scanAccount(acctA, createFailoverClient(buildProviders(CHAINS.doge)), { persist: () => !erased })
      await raw.rawTxWritesSettled()
      const v = sec.secureGet('rawtxs')
      const kept = Array.isArray(v?.t) ? v.t.map((e) => e[0]) : []
      return { erased, coins: scanned.utxos.length, leaked: kept.filter((id) => byId.has(id)).length, onDisk: store.has('kailah.sec.rawtxs') }
    } finally {
      globalThis.fetch = realFetch
    }
  }
  const viaSochain = await scanThroughErase(false)
  check('S15 a Dogecoin scan that goes on after an erase writes nothing into the next wallet\'s store: Bitcore lists the coins and SoChain serves their bytes after the other wallet\'s unlock, and they stay in memory',
    viaSochain.erased && viaSochain.coins === 2 && viaSochain.leaked === 0 && !viaSochain.onDisk, JSON.stringify(viaSochain))
  const viaBlockcypher = await scanThroughErase(true)
  check('S15b ...nor when BlockCypher lists the coins and serves their bytes itself',
    viaBlockcypher.erased && viaBlockcypher.coins === 2 && viaBlockcypher.leaked === 0 && !viaBlockcypher.onDisk, JSON.stringify(viaBlockcypher))
  const control = await scanThroughErase(false, false)
  check('S15c control: the same scan with no erase keeps both funding transactions on the device (the scan\'s unlock is the one they are written under)',
    !control.erased && control.coins === 2 && control.leaked === 2 && control.onDisk, JSON.stringify(control))
  sec.lockSecureStore()
  await sec.unlockSecureStore(MNEMONIC)
}

// --- a restore on a backup stops at its hourly allowance (2026-12-22) ---------
// With mempool.space down, a restore of the public test wallet's practice
// account (209 used addresses) sent blockstream.info, the backup, 753
// requests in 25 s, past the 700 or so an hour it gives an IP: the scan runs
// eight lookups at a time and nothing bounded what one scan may spend there.
// The real scanner and providers, on an account where every address has
// history; then on one whose walk fits the allowance and whose coins don't.
{
  const { createFailoverClient, buildProviders } = await import('../src/lib/api.ts')
  const acctT = deriveAccount(MNEMONIC, CHAINS['btc-testnet'])
  const realFetch = globalThis.fetch
  const sent = []
  const stats = (used) => ({
    chain_stats: { funded_txo_sum: used ? 3000 : 0, spent_txo_sum: used ? 2000 : 0, tx_count: used ? 2 : 0 },
    mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 },
  })
  const place = new Map()
  for (let b = 0; b <= 1; b++) for (let i = 0; i <= 160; i++) place.set(acctT.address(b, i).address, i)
  let usedUpTo = Number.POSITIVE_INFINITY
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (!u.startsWith('https://blockstream.info/testnet4/api/')) throw new TypeError('Load failed')
    sent.push(u)
    if (u.endsWith('/blocks/tip/height')) return new Response('120000', { status: 200 })
    const m = /\/address\/([^/]+)$/.exec(u)
    if (m !== null) return new Response(JSON.stringify(stats((place.get(m[1]) ?? 0) <= usedUpTo)), { status: 200 })
    return new Response('[]', { status: 200 })
  }
  try {
    const client = createFailoverClient(buildProviders(CHAINS['btc-testnet']))
    const outcome = async () => {
      try {
        await scanAccount(acctT, client)
        return null
      } catch (e) {
        return e instanceof Error ? e.message : String(e)
      }
    }
    const first = await outcome()
    const firstSent = sent.length
    const second = await outcome()
    const OWN = /^Couldn't reach the network data service, and its backup has had all the requests this wallet sends it in an hour\. /
    check('S16 a restore with more to look up than the backup\'s hourly allowance, mempool.space down: blockstream.info is sent 400 requests, testnet4\'s allowance, and the card gets the message that says so, as it is (the 2026-12-22 walk sent it 753)',
      firstSent === 400 && OWN.test(first ?? ''), `${firstSent} sent; ${first?.slice(0, 90)}`)
    check('S16b a second scan within the hour sends it nothing and fails the same way',
      sent.length === firstSent && OWN.test(second ?? ''), `${sent.length - firstSent} more sent; ${second?.slice(0, 50)}`)
    // 91 used addresses on each branch: the walk is 224 lookups (28 batches of
    // four a branch), so the coins and histories of 182 addresses run past 400
    usedUpTo = 90
    sent.length = 0
    store.delete('kailah.tipcache.v1')
    const fresh = createFailoverClient(buildProviders(CHAINS['btc-testnet']))
    const cut = await scanAccount(acctT, fresh)
    check('S16c one whose addresses were all read before the allowance ran out has its whole balance, and says that coins and history are missing',
      sent.length === 400 && cut.balance.confirmed === 182_000n && cut.incomplete?.balance === false && cut.incomplete.utxos === true && cut.incomplete.history === true,
      `${sent.length} sent; ${cut.balance.confirmed}, ${JSON.stringify(cut.incomplete)}`)
  } finally {
    globalThis.fetch = realFetch
  }
}

// --- a scan stops once nobody wants it (2.9.2) ---------------------------------
// A restore starts in practice mode. Switching to real networks at once left
// the practice scan running to its end: 753 requests for the public test
// wallet, to blockstream.info, whose hourly limit real Bitcoin's backup
// shares. A lock ended a seed account's gap walk (a wiped account derives no
// further address), but not one reading coins and history, nor a Ledger
// account's: 111 and 204 requests more for an account with 56 used addresses,
// for a result that is thrown away.
{
  const { ScanStopped } = await import('../src/lib/scanner.ts')
  const { scanStillWanted } = await import('../src/lib/pollbackoff.ts')
  const { utxoActivity } = await import('../src/lib/netprefs.ts')
  const { secureGet, secureRemove } = await import('../src/lib/securestore.ts')
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const doge = deriveAccount(MNEMONIC, CHAINS.doge)
  const places = new Map()
  for (const who of [acct, doge]) for (let b = 0; b <= 1; b++) for (let i = 0; i <= 160; i++) places.set(who.address(b, i).address, [b, i])
  // a data service that counts what is sent it; onSend(n, sent) runs as the nth request leaves
  const service = (usedFn, onSend = () => {}) => {
    const sent = { tip: 0, stats: 0, utxos: 0, txs: 0 }
    const total = () => sent.tip + sent.stats + sent.utxos + sent.txs
    const send = async (kind, answer) => {
      sent[kind]++
      onSend(total(), sent)
      await sleep(1)
      return answer
    }
    return {
      sent,
      total,
      client: {
        getTipHeight: () => send('tip', 900_000),
        getAddressStats: (x) => {
          const used = usedFn(...(places.get(x) ?? [0, 9999]))
          return send('stats', { balance: { confirmed: used ? 1000n : 0n, unconfirmed: 0n }, txCount: used ? 1 : 0 })
        },
        getAddressUtxos: () => send('utxos', []),
        getAddressTxs: () => send('txs', []),
      },
    }
  }
  const end = (p) => p.then((state) => ({ state }), (e) => ({ stopped: e instanceof ScanStopped, message: String(e?.message) }))
  // a scan that is wanted until onSend says otherwise, and what was sent by its end and a while after
  const until = async (who, usedFn, stopWhen, opts = {}) => {
    let on = true
    const s = service(usedFn, (n, sent) => { if (stopWhen(n, sent)) on = false })
    const r = await end(scanAccount(who, s.client, { ...opts, wanted: () => on }))
    const atEnd = s.total()
    await sleep(40)
    return { ...r, sent: s.sent, total: s.total(), late: s.total() - atEnd }
  }
  const deep = (_b, i) => i <= 100
  const small = (b, i) => (b === 0 ? i < 24 : i < 4)
  const mapped = () => Object.keys(secureGet('addrmap') ?? {}).includes(acct.xpubs.xpub)

  secureRemove('addrmap')
  const cold = await until(acct, deep, (n) => n === 40)
  check('S17 a first scan stops once its result isn\'t wanted: the lookups already out (up to eight) finish, nothing more is sent, and it ends as ScanStopped with no address map kept',
    cold.stopped === true && cold.total >= 40 && cold.total <= 48 && cold.late === 0 && cold.sent.utxos === 0 && !mapped(), `${cold.total} sent of ${2 * 121}+; ${cold.message}`)

  const plain = service(small)
  const plainState = await scanAccount(acct, plain.client)
  secureRemove('addrmap')
  const same = service(small)
  const sameState = await scanAccount(acct, same.client, { wanted: () => true })
  const json = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x}n` : x))
  check('S17b control: one that stays wanted sends the same requests and gives the same state as one that is never asked',
    json(plainState) === json(sameState) && json(plain.sent) === json(same.sent) && plain.total() > 100, `${plain.total()} and ${same.total()} sent`)

  // the address map is warm now: a failed lookup of a known address is read as "used, balance unknown" and passed over
  const off = service(small)
  const warmOff = await end(scanAccount(acct, off.client, { wanted: () => false }))
  const warm = await until(acct, small, (n) => n === 10)
  check('S17c a rescan of known addresses stops too, rather than passing over every one it no longer asks about: unwanted from the start it sends nothing',
    mapped() && warmOff.stopped === true && off.total() === 0 && warm.stopped === true && warm.total <= 17 && warm.late === 0, `${off.total()} and ${warm.total} sent`)

  const tips = store.get('kailah.tipcache.v1')
  store.delete('kailah.tipcache.v1') // no cached height: the full scan's first request would be the tip
  const quick = await until(acct, small, (n) => n === 5, { quickCheckAgainst: plainState })
  store.set('kailah.tipcache.v1', tips)
  check('S17d a background poll\'s quick check stops, and doesn\'t turn into the full scan a failed one would, not even its first request',
    quick.stopped === true && quick.total <= 8 && quick.sent.tip === 0 && quick.late === 0, `${quick.total} sent, ${quick.sent.tip} for the tip`)

  const coins = await until(acct, small, (_n, sent) => sent.utxos === 5)
  check('S17e so does one that has its addresses and is reading their coins and history',
    coins.stopped === true && coins.sent.utxos <= 8 && coins.sent.txs <= 8 && coins.late === 0, `${coins.sent.utxos} coin lists, ${coins.sent.txs} histories of 28 each`)

  const seq = await until(doge, deep, (n) => n === 7)
  const seqCoins = await until(doge, small, (_n, sent) => sent.utxos === 1)
  check('S17f Dogecoin\'s, one request at a time, sends nothing after the one under way',
    seq.stopped === true && seq.total === 7 && seq.late === 0 && seqCoins.stopped === true && seqCoins.sent.utxos === 1 && seqCoins.sent.txs === 0, `${seq.total} sent; then ${seqCoins.sent.utxos} coin list, ${seqCoins.sent.txs} histories`)

  {
    // the most requests a scan has out at once
    const outAtOnce = async (who, opts) => {
      const s = service(small)
      let [out, most] = [0, 0]
      const counted = Object.fromEntries(Object.entries(s.client).map(([name, fn]) => [name, async (...args) => {
        most = Math.max(most, ++out)
        try { return await fn(...args) } finally { out-- }
      }]))
      const state = await scanAccount(who, counted, opts)
      return { state, most, stats: s.sent.stats }
    }
    const dogeFull = await outAtOnce(doge, {})
    const dogeQuick = await outAtOnce(doge, { quickCheckAgainst: dogeFull.state })
    const btcQuick = await outAtOnce(acct, { quickCheckAgainst: plainState })
    check('S17m ...and has one request out at a time, a full scan\'s and a background check\'s (BlockCypher\'s queue and its hourly budget); Bitcoin\'s check has several',
      dogeFull.most === 1 && dogeQuick.most === 1 && dogeQuick.state === dogeFull.state && dogeQuick.stats === 30 && btcQuick.most > 1, `${dogeFull.most}, ${dogeQuick.most} and ${btcQuick.most} out at once; ${dogeQuick.stats} looked up`)
  }

  secureRemove('addrmap')
  let asked = 0
  const flip = service(deep)
  const flipped = await end(scanAccount(acct, flip.client, { wanted: () => ++asked !== 6 }))
  const flipAt = flip.total()
  await sleep(120)
  check('S17g a "no" is final: a user who comes back at once gets a new scan, and neither branch of the old one goes on alone',
    flipped.stopped === true && flip.total() === flipAt && flipAt <= 24, `${flip.total()} sent`)

  secureRemove('addrmap')
  const T = plain.total()
  const last = await until(acct, small, (n) => n === T)
  check('S17h a scan already reading its last address finishes, and its state is the whole one',
    last.state !== undefined && json(last.state) === json(plainState) && last.total === T, last.message ?? `${last.total} sent`)

  {
    // every lookup takes the question with it, for the client and the
    // providers to ask before a further try, page or funding transaction
    const asks = { getTipHeight: [], getAddressStats: [], getAddressUtxos: [], getAddressTxs: [] }
    const s = service(small)
    const carrying = Object.fromEntries(Object.entries(s.client).map(([name, fn]) => [name, (...args) => (asks[name].push(args.at(-1)), fn(...args))]))
    let on = true
    const shallow = { ...plainState, txs: [{ txid: 'aa'.repeat(32), height: 899_999, confirmations: 1 }] }
    store.delete('kailah.tipcache.v1')
    await scanAccount(acct, carrying, { wanted: () => on })
    store.delete('kailah.tipcache.v1')
    await scanAccount(acct, carrying, { wanted: () => on, quickCheckAgainst: shallow })
    on = false
    const threw = (ask) => { try { ask(); return false } catch (e) { return e instanceof ScanStopped } }
    const counts = Object.values(asks).map((x) => x.length)
    check('S17i every lookup of a full scan and of a quick check carries the scan\'s question with it, the tip\'s included',
      asks.getTipHeight.length === 2 && counts.every((n) => n > 1) && Object.values(asks).flat().every((ask) => typeof ask === 'function' && threw(ask)), counts.join(' '))
  }
  {
    // The address on Receive took a payment and spent it again (the same
    // phrase on another device), so the balance hasn't moved. A stopped scan
    // had saved it as used; the check that ran on coming back went by what was
    // saved, called the state unchanged, and Receive went on offering a used
    // address (review 2026-12-23).
    secureRemove('addrmap')
    const before = await scanAccount(acct, service(small).client)
    const later = (b, i) => small(b, i) || (b === 0 && i === 24)
    const spentAgain = (client) => ({
      ...client,
      getAddressStats: async (x) => {
        const r = await client.getAddressStats(x)
        return places.get(x)?.join('/') === '0/24' ? { ...r, balance: { confirmed: 0n, unconfirmed: 0n } } : r
      },
    })
    let on = true
    const left = service(later, (_n, sent) => { if (sent.utxos === 1) on = false })
    const stopped = await end(scanAccount(acct, spentAgain(left.client), { wanted: () => on }))
    const saved = addrcache.get(acct.xpubs.xpub).receive.includes(24)
    const next = await scanAccount(acct, spentAgain(service(later).client), { quickCheckAgainst: before })
    check('S17j an address a stopped scan saved as used is new to the state on screen: the next quick check finds it and scans in full, and Receive moves on',
      before.nextReceive.index === 24 && stopped.stopped === true && saved && next.nextReceive.index === 25, `offered ${before.nextReceive.index}, then ${next.nextReceive.index}`)
    const same2 = await scanAccount(acct, spentAgain(service(later).client), { quickCheckAgainst: next })
    check('S17k control: once the state has it, a quick check that finds nothing new hands the same state back', same2 === next)
  }
  {
    // The quick check takes the used addresses from the state it is given, and
    // an unlock gives it the copy the wallet stored: one stored without them
    // would turn every unlock into a full scan.
    const { saveStateSnapshot, loadStateSnapshot } = await import('../src/lib/statecache.ts')
    secureRemove('addrmap')
    const first = service(small)
    const whole = await scanAccount(acct, first.client)
    saveStateSnapshot('btc', whole)
    const stored = loadStateSnapshot('btc')
    const again = service(small)
    const unlocked = await scanAccount(acct, again.client, { quickCheckAgainst: stored })
    check('S17n an unlock\'s check goes by the copy as it was stored: with nothing changed it asks for the used addresses, the two next ones and at most the tip',
      stored?.snapshot === true && again.sent.stats === 30 && again.total() <= 31 && unlocked.balance.confirmed === whole.balance.confirmed, `${again.total()} sent, a full scan ${first.total()}`)
    const paid = (client) => ({
      ...client,
      getAddressStats: async (x) => {
        const r = await client.getAddressStats(x)
        return places.get(x)?.join('/') === '0/3' ? { ...r, balance: { ...r.balance, unconfirmed: 7_000n } } : r
      },
    })
    const seen = await scanAccount(acct, paid(service(small).client), { quickCheckAgainst: whole })
    check('S17o ...and it sees a payment that is still unconfirmed, to an address already used',
      seen.balance.unconfirmed === 7_000n && seen.balance.confirmed === whole.balance.confirmed, `${seen.balance.confirmed} + ${seen.balance.unconfirmed} unconfirmed`)
  }
  {
    // one address of a batch fails at once, and the user leaves while the
    // others are still out: the scan was left, it didn't fail (the card would
    // have shown an error, and the next poll waited, on coming back)
    let on = true
    const s = service(deep)
    const oneFails = {
      ...s.client,
      getAddressStats: async (x) => {
        if (places.get(x)?.join('/') === '0/2') throw new Error('not this one')
        const r = await s.client.getAddressStats(x)
        await sleep(10)
        return r
      },
    }
    secureRemove('addrmap')
    setTimeout(() => (on = false), 6)
    const left = await end(scanAccount(acct, oneFails, { wanted: () => on }))
    const failed = await end(scanAccount(acct, oneFails, { wanted: () => true }))
    check('S17l one that had an address fail before it was left has stopped, not failed; control: one still wanted fails, naming the address',
      left.stopped === true && failed.stopped === false && /branch 0 could not reach any provider for index 2: not this one/.test(failed.message), `${left.message} | ${failed.message}`)
  }

  // the same through the real client and provider, on the practice network
  {
    const { createFailoverClient, buildProviders } = await import('../src/lib/api.ts')
    const acctT = deriveAccount(MNEMONIC, CHAINS['btc-testnet'])
    const at = new Map()
    for (let b = 0; b <= 1; b++) for (let i = 0; i <= 160; i++) at.set(acctT.address(b, i).address, [b, i])
    const MEM = 'https://mempool.space/testnet4/api'
    const realFetch = globalThis.fetch
    const answers = (usedFn) => (u) => {
      if (u.endsWith('/blocks/tip/height')) return new Response('120000', { status: 200 })
      const m = /\/address\/([^/]+)$/.exec(u)
      if (m === null) return new Response('[]', { status: 200 })
      const used = usedFn(...(at.get(m[1]) ?? [0, 9999]))
      const st = { funded_txo_sum: used ? 3000 : 0, spent_txo_sum: used ? 2000 : 0, tx_count: used ? 2 : 0 }
      return new Response(JSON.stringify({ chain_stats: st, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 } }), { status: 200 })
    }
    /** a practice scan with mempool.space scripted (its backup unreachable): what was sent by its end, and in the quarter second after */
    const practice = async (answer, opts = {}) => {
      const sent = []
      const q = { on: true }
      globalThis.fetch = async (url) => {
        const u = String(url)
        sent.push(u)
        const a = answer(u, sent.length, q)
        await sleep(1)
        if (a === null || !u.startsWith(`${MEM}/`)) throw new TypeError('Load failed')
        return a
      }
      try {
        // the pauses for a rate limit are 1.5, 4 and 8 s in the wallet
        const client = createFailoverClient(buildProviders(CHAINS['btc-testnet']), undefined, { backoffMs: [20, 40, 80], maxWaitMs: 2_000 })
        const r = await end(scanAccount(acctT, client, { wanted: () => q.on, ...opts }))
        const atEnd = sent.length
        await sleep(250)
        return { ...r, sent: sent.length, late: sent.length - atEnd, backup: sent.filter((u) => u.includes('blockstream')).length, tips: sent.filter((u) => u.endsWith('/height')).length }
      } finally {
        globalThis.fetch = realFetch
      }
    }
    const everything = answers(() => true)
    const noTip = () => store.delete('kailah.tipcache.v1')

    noTip()
    const left = await practice((u, n, q) => { if (n === 30) q.on = false; return everything(u) })
    check('S18 a practice restore of a deep account, left for real networks after 30 requests: mempool.space gets at most eight more, and the backup none',
      left.stopped === true && left.sent <= 38 && left.late === 0 && left.backup === 0, `${left.sent} sent; ${left.message}`)
    noTip()
    const atTip = await practice((u, _n, q) => ((q.on = false), everything(u)))
    noTip()
    const atDeadTip = await practice((_u, _n, q) => ((q.on = false), null))
    check('S18b left while its first request, the tip, is out: that is the only one, answered or not',
      atTip.stopped === true && atTip.sent === 1 && atDeadTip.stopped === true && atDeadTip.sent === 1, `${atTip.sent} and ${atDeadTip.sent} sent; ${atDeadTip.message}`)
    noTip()
    const refusing = await practice((u, n, q) => {
      if (n === 30) q.on = false
      return n >= 30 ? new Response('Too Many Requests', { status: 429 }) : everything(u)
    })
    check('S18c left while the service refuses: the lookups already out aren\'t tried again (each was, up to eight times over 30 s)',
      refusing.stopped === true && refusing.sent <= 38 && refusing.late === 0 && refusing.backup === 0, `${refusing.sent} sent, ${refusing.late} after its end`)
    noTip()
    const oneFails = await practice((u) => (u.endsWith(`/address/${acctT.address(0, 5).address}`) ? new Response('oops', { status: 500 }) : answers((b, i) => b === 1 && i <= 100)(u)), { wanted: undefined })
    check('S18d a scan one of whose branches fails has failed: the other, walked beside it, doesn\'t go on alone (it sent up to 92 requests more, for a result nobody reads), and the failure is what is reported',
      oneFails.stopped === false && /Couldn't reach the network data service/.test(oneFails.message) && oneFails.late <= 4 && oneFails.sent < 40, `${oneFails.sent} sent, ${oneFails.late} after its end; ${oneFails.message?.slice(0, 50)}`)
    noTip()
    const few = answers((b, i) => (b === 0 ? i < 6 : i < 2))
    const whole = (await practice(few)).state
    const shallow = { ...whole, txs: [{ txid: 'aa'.repeat(32), height: 119_999, confirmations: 1 }], tipHeight: 119_999 }
    noTip()
    const polled = await practice(few, { quickCheckAgainst: shallow })
    noTip()
    const polledLeft = await practice((u, n, q) => { if (n === 10) q.on = false; return few(u) }, { quickCheckAgainst: shallow }) // 6 + 2 used addresses and the two fresh ones
    check('S18e a background check left after its last lookup is done: it asks for no tip, and its state stands',
      polled.tips === 1 && polled.sent === 11 && polled.state?.txs[0].confirmations === 2 && polledLeft.sent === 10 && polledLeft.tips === 0 && polledLeft.state?.txs[0].confirmations === 1,
      `${polled.sent} sent, ${polled.tips} for the tip; left: ${polledLeft.sent}, ${polledLeft.tips}; ${polledLeft.message ?? ''}`)
    // Left while its last coin lists, or its last histories, are out and then
    // fail: it has stopped. Read as missing, they made a finished state with
    // pieces missing, which the card would then show.
    const total = 1 + 28 + 24 + 16 // the tip, both walks, coins and history of eight addresses
    const lastFail = async (kind) => {
      noTip()
      return practice((u, n, q) => {
        if (n === total) q.on = false
        return n > total - 8 && new RegExp(`/address/[^/]+/${kind}$`).test(u) ? null : few(u)
      })
    }
    const [coinsFail, rowsFail] = [await lastFail('utxo'), await lastFail('txs')]
    noTip()
    const all = await practice(few)
    check('S18f left while its last coin lists or histories are failing, it has stopped: never a finished state with pieces missing',
      all.sent === total && all.state !== undefined && coinsFail.stopped === true && rowsFail.stopped === true,
      `${all.sent} sent when wanted; coins: ${coinsFail.message ?? JSON.stringify(coinsFail.state?.incomplete)}; histories: ${rowsFail.message ?? JSON.stringify(rowsFail.state?.incomplete)}`)
  }

  const every = [false, true].flatMap((current) => [false, true].flatMap((shown) => [false, true].flatMap((inMode) => [false, true].map((scarce) => ({ current, shown, inMode, scarce })))))
  const kept = every.filter((q) => scanStillWanted(q)).map((q) => `${q.inMode ? 'mode' : ''}${q.scarce ? '+scarce' : ''}`)
  check('S19 the rule: wanted while its mode is shown, and, where requests are scarce, after a mode change too; never once its network is hidden, nor after a lock, an erase or its Ledger account\'s removal',
    kept.sort().join() === '+scarce,mode,mode+scarce' && every.filter((q) => scanStillWanted(q)).every((q) => q.current && q.shown), kept.join())

  // the dashboard's side, from the source
  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const between = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)))
  const caught = between('if (e instanceof ScanStopped) {', 'pollBackoffRef.current[key] = afterScanFailure(')
  check('S19b the dashboard asks by that rule: the slot\'s newest scan, its network shown now (a Ledger account always is), the mode shown now, and requests scarce for Dogecoin, or for a real chain a backup is answering',
    /wanted: \(\) =>\n\s+scanStillWanted\(\{\n\s+current: isCurrent\(\),\n\s+shown: shown\(\),\n\s+inMode: inMode\(\),\n\s+scarce: budgetChain \|\| \(chain\.mainnet && onBackup\(\)\),\n\s+\}\)/.test(app) &&
      /const inMode = \(\) => chainsForMode\(modeRef\.current\)\.some\(\(c\) => c\.id === chain\.id\)/.test(app) &&
      /const shown = \(\) => !\(key in CHAINS\) \|\| isNetworkShown\(netPrefsRef\.current, key\)/.test(app))
  check('S19b2 ...where the newest is the one whose number is still the slot\'s own, on all four engines: a lock only raises the numbers, so one that went by "at least" would never end',
    (app.match(/const isCurrent = \(\) => \w+SeqRef\.current\[(?:key|chain\.id)\] === seq\n/g) ?? []).length === 4 && (app.match(/const isCurrent = /g) ?? []).length === 4)
  check('S19c a stopped scan is no failure: no error, no wait before the next poll, not the slot\'s last full scan, and a tap that waited to see why a scan failed waits no more',
    /escalatedRef\.current\[key\] = false\n/.test(caught) && /if \(!isCurrent\(\)\) return\n\s+if \(e instanceof ScanStopped\) \{/.test(app) && /\n\s+return\n\s+\}\n\s+$/.test(caught) &&
      !/setChainStates|putSlot|pushToast|errMessage/.test(caught) &&
      /const fullScanBefore = fullScanAtRef\.current\[key\]\n\s+if \(prevAccount === undefined\)/.test(app) &&
      /if \(fullScanBefore === undefined\) delete fullScanAtRef\.current\[key\]\n\s+else fullScanAtRef\.current\[key\] = fullScanBefore/.test(caught))
  const old = { ...plainState, balance: { confirmed: 0n, unconfirmed: 0n }, addresses: plainState.addresses.filter((x) => !x.used), txs: [], snapshot: true }
  check('S19d a stopped first scan\'s slot stays "loading", which an undecided wallet\'s pick reads as no answer yet; not loading, it would go by the old snapshot and hide the network',
    utxoActivity({ account: old, loading: true, error: null }) === 'pending' && utxoActivity({ account: null, loading: true, error: null }) === 'pending' &&
      utxoActivity({ account: old, loading: false, error: null }) === 'unused')
  const start = between('const startSlot = useCallback(', 'const startChain = useCallback(')
  check('S19e a full refresh the user asked for that the stop cut short, or that was queued behind it, isn\'t lost: the scan that coming back starts makes it; behind a scan still under way coming back asks for a quick one',
    /if \(opts\?\.silent !== true && opts\?\.quick !== true\) fullAskedRef\.current\[key\] = true/.test(caught) &&
      /const asked = fullAskedRef\.current\[key\] === true\n\s+delete fullAskedRef\.current\[key\]\n\s+return asked/.test(app) &&
      /const quick = !takeFullAsked\(key\) && \(hasSnapshot \|\| scanInFlightRef\.current\[key\] === true\)\n\s+refreshSlot\(key, quick \? \{ quick: true \} : undefined\)/.test(start) &&
      /\(chain: ChainConfig\) => startSlot\(chain\.id, accountsRef\.current\[chain\.id\]\)/.test(app) && /startSlot\(hardwareSlotKey\(hw\.record\), hw\)/.test(app))
  check('S19f a refresh queued behind a scan is measured from what that scan found: the slot is written where refreshSlot reads its baseline at once, not at the next render (from the state before, Dogecoin was scanned in full twice)',
    /const putSlot = useCallback\(\(key: string, slot: ChainUiState\) => \{\n\s+chainStatesRef\.current = \{ \.\.\.chainStatesRef\.current, \[key\]: slot \}\n\s+setChainStates\(\(s\) => \(\{ \.\.\.s, \[key\]: slot \}\)\)/.test(app) &&
      /putSlot\(key, \{ account: state, loading: false, error: null \}\)/.test(app) && /putSlot\(key, \{ account: snap, loading: false, error: null \}\)/.test(start) &&
      !/setChainStates\([^\n]*\n?[^\n]*\n?[^\n]*account: (?:state|snap|kept)/.test(app))
  const orphan = between('const orphanBalanceFetches = useCallback(', 'const resolveSlot = useCallback(')
  const wipe = between('const wipe = useCallback(', 'useImperativeHandle(sessionRef')
  const refreshers = ['refreshSlot', 'refreshEvm', 'refreshSol', 'refreshTron'].filter((f) => /if \(endedRef\.current(?:\)| \|\|)[^\n]*return\n/.test(between(`const ${f} = useCallback(`, 'SeqRef.current[')))
  check('S19g a lock or an erase orphans every scan under way (wipe, which both call first), and from then on no refresh starts, for any network: a send\'s answer that came after the lock had sent up to 46 requests more',
    /\n\s+orphanBalanceFetches\(\)\n/.test(wipe) && /endedRef\.current = true\n/.test(orphan) && /new Set\(\[\.\.\.Object\.keys\(CHAINS\), \.\.\.Object\.keys\(balanceSeqRef\.current\)\]\)/.test(orphan) &&
      /balanceSeqRef\.current\[id\] = \(balanceSeqRef\.current\[id\] \?\? 0\) \+ 1/.test(orphan) && refreshers.length === 4 &&
      (app.match(/endedRef\.current = /g) ?? []).length === 1, `${refreshers.join(', ')}`)
  const taken = between('const applyNetPrefs = useCallback(', 'onNetworkPrefsChange(')
  check('S19i a scan asks the moment it starts, so its answers are in place by then: the mode is in its ref as the page renders, a new choice of networks before those it adds start, and nothing but a lock or an erase ends the session (without any one of the three, cards stayed loading with nothing asked)',
    /\n  const modeRef = useRef\(mode\)\n  modeRef\.current = mode\n/.test(app) && (app.match(/modeRef\.current = /g) ?? []).length === 1 &&
      taken.indexOf('netPrefsRef.current = prefs\n') > 0 && taken.indexOf('netPrefsRef.current = prefs\n') < taken.indexOf('startChain(chain)') &&
      (app.match(/\borphanBalanceFetches\(\)/g) ?? []).length === 1 && /\n    orphanBalanceFetches\(\)\n    lastTotalsRef\.current = \{\}\n  \}, \[orphanBalanceFetches\]\)\n  useImperativeHandle\(sessionRef, \(\) => \(\{ wipe \}\), \[wipe\]\)/.test(app))
  const settled = between('.finally(() => {\n          // Only release', 'refreshSlotRef.current = refreshSlot')
  check('S19j what the rest of a slot\'s life rests on: a poll is given the state it is checked against, a stored copy is looked up by its slot (a Ledger account has its own) and shown only when its addresses are the account\'s own, a mode change scans (that mode\'s Ledger accounts too, whose scans leaving it stopped, and no other\'s), a settled scan frees its slot whatever mode is shown and leaves the card alone, and one the user asked for shows why it failed',
    /scanAccount\(account, getClient\(chain\), \{\n\s+\.\.\.\(prevAccount !== undefined && \{ quickCheckAgainst: prevAccount \}\),\n/.test(app) &&
      /const snap = loadStateSnapshot\(key\)\n[\s\S]*?if \(snap !== null && snapshotMatchesAccount\(snap, account\)\) \{/.test(start) &&
      /startChain\(chain\)\n  \}, \[mode, accounts, startChain\]\)/.test(app) &&
      /for \(const hw of hwAccounts\) \{\n\s+if \(chainsForMode\(mode\)\.some\(\(c\) => c\.id === hw\.chain\)\) startSlot\(hardwareSlotKey\(hw\.record\), hw\)\n    \}\n  \}, \[mode, hwAccounts, startSlot\]\)/.test(app) &&
      /if \(isCurrent\(\)\) \{\n\s+scanInFlightRef\.current\[key\] = false\n/.test(settled) && !/setChainStates|putSlot\(|loading/.test(settled) &&
      (app.match(/\n  refreshSlotRef\.current = refreshSlot\n/g) ?? []).length === 1 &&
      /\[key\]: \{ \.\.\.\(s\[key\] \?\? EMPTY_SLOT\), loading: false, error: scanErrorText\(e, chain\) \},/.test(app))
  const slotRefresh = between('const refreshSlot = useCallback(', 'refreshSlotRef.current = refreshSlot')
  check('S19k a whole scan\'s state is stored for the next unlock and shown; one whose balance is low ends before that',
    /if \(state\.incomplete\?\.balance === true\) \{\n[\s\S]*?\n {12}return\n {10}\}\n[\s\S]*?utxoReceived\([\s\S]*?\n {10}saveStateSnapshot\(key, state\)\n {10}putSlot\(key, \{ account: state,/.test(slotRefresh))
  check('S19l Refresh all asks for full scans, a Ledger account\'s too', /const refreshAll = useCallback\([\s\S]*?\)\) refreshChain\(chain\)\n[\s\S]*?\)\) refreshHw\(hw\)\n/.test(app))
  check('S19m a scan is measured from the state shown now', /const baseline = chainStatesRef\.current\[key\]\?\.account \?\? undefined\n/.test(slotRefresh))
  check('S19n a start goes by what is on screen, else by the copy stored, and is a quick one with either',
    /let hasSnapshot = chainStatesRef\.current\[key\]\?\.account != null\n/.test(start) && /snapshotMatchesAccount\(snap, account\)\) \{\n\s+hasSnapshot = true\n/.test(start))
  check('S19o a queued refresh is taken off the queue as it starts', /if \(queued !== undefined\) \{\n\s+delete pendingManualScanRef\.current\[key\]\n/.test(slotRefresh))
  check('S19p background polls are quick ones, the seed\'s and a Ledger account\'s',
    /refreshChain\(chain, \{ silent: true, quick: true \}\)/.test(app) && /refreshHw\(hw, \{ silent: true, quick: true \}\)/.test(app) && !/refresh(?:Chain|Hw)\((?:chain|hw), \{ silent: true \}\)/.test(app))
  check('S19q they come every minute and every ten, and both timers end with the page',
    /pollEvm\(\)\n {4}\}, 60_000\)/.test(app) && /poll\('slow'\), 600_000\)/.test(app) && /window\.clearInterval\(fast\)\n\s+window\.clearInterval\(slow\)\n/.test(app))
  check('S19r a background check never shows as loading, and one that fails clears a spinner it found turning',
    /const isCurrent = \(\) => balanceSeqRef\.current\[key\] === seq\n\s+if \(opts\?\.silent !== true\) \{\n\s+setChainStates\(/.test(slotRefresh) &&
      /s\[key\]\?\.loading \? \{ \.\.\.s, \[key\]: \{ \.\.\.\(s\[key\] \?\? EMPTY_SLOT\), loading: false \} \} : s,/.test(slotRefresh))
  check('S19s its failure stays quiet unless a tap was waiting for it',
    /if \(opts\?\.silent === true && !escalated\) \{\n/.test(slotRefresh) && /if \(opts\?\.silent !== true\) \{\n\s+escalatedRef\.current\[key\] = true\n/.test(slotRefresh))
  const removed = between('const applyHwRecords = useCallback(', 'onHardwareRecordsChange(')
  check('S19h ...and a Ledger account\'s removal orphans its own, with nothing of it left for the same account added again',
    /balanceSeqRef\.current\[key\] = \(balanceSeqRef\.current\[key\] \?\? 0\) \+ 1/.test(removed) &&
      ['scanInFlightRef', 'pendingManualScanRef', 'fullAskedRef', 'escalatedRef', 'lastTotalsRef'].every((r) => removed.includes(`delete ${r}.current[key]`)))
}

// --- what a scan promises, and nothing here held (2.9.3) ------------------------
// 61 wrong edits went unnoticed in the review of 2.9.2's checks (2026-12-23),
// nearly all on older lines. Three would have hidden coins or a payment with
// nothing else to stop them (S21, S21b, S21c). The rest are S21d to S23e,
// S19k to S19s and, in check-failover, A2, C4b, C8, F5, G7 to G10, H13, I13,
// I14, J2c, J4c and L6.
{
  const sec = await import('../src/lib/securestore.ts')
  const raw = await import('../src/lib/rawtxcache.ts')
  const { getClient } = await import('../src/lib/api.ts')
  const { saveStateSnapshot, loadStateSnapshot, forgetStateSnapshot } = await import('../src/lib/statecache.ts')
  const doge = deriveAccount(MNEMONIC, CHAINS.doge)
  const places = new Map()
  for (const who of [acct, doge]) for (let b = 0; b <= 1; b++) for (let i = 0; i <= 160; i++) places.set(who.address(b, i).address, `${b}/${i}`)
  const at = (address, where) => places.get(address) === where
  /** a data service where usedFn(branch, index) says which addresses were used, each holding 1,000 */
  const service = (usedFn, more = {}) => ({
    getTipHeight: async () => 900_000,
    getAddressStats: async (x) => {
      const used = usedFn(...(places.get(x) ?? '0/9999').split('/').map(Number))
      return { balance: { confirmed: used ? 1_000n : 0n, unconfirmed: 0n }, txCount: used ? 1 : 0 }
    },
    getAddressUtxos: async () => [],
    getAddressTxs: async () => [],
    ...more,
  })
  /** the same service, one address of which answers otherwise */
  const except = (s, where, answer) => ({ ...s, getAddressStats: async (x) => (at(x, where) ? answer(await s.getAddressStats(x)) : s.getAddressStats(x)) })
  const refused = () => { throw new Error('HTTP 503') }
  const small = (b, i) => (b === 0 ? i < 24 : i < 4)
  const s = service(small)

  sec.secureRemove('addrmap')
  const whole = await scanAccount(acct, s)
  const paid = except(s, '0/3', (r) => ({ ...r, balance: { ...r.balance, confirmed: r.balance.confirmed + 7_000n } }))
  const seen = await scanAccount(acct, paid, { quickCheckAgainst: whole })
  check('S21 a background check sees a payment whose first sight is confirmed, to an address already used (its count of transactions is as it was)',
    seen.balance.confirmed === whole.balance.confirmed + 7_000n, `${whole.balance.confirmed} then ${seen.balance.confirmed}`)
  sec.secureRemove('addrmap')
  await scanAccount(acct, s)
  const low = await scanAccount(acct, except(s, '0/3', refused))
  check('S21b a scan that couldn\'t read an address it knows says its balance may be low, and a whole one doesn\'t',
    low.incomplete?.balance === true && low.balance.confirmed === whole.balance.confirmed - 1_000n && whole.incomplete?.balance === false, `${low.balance.confirmed} of ${whole.balance.confirmed}`)
  {
    // 0/3 was used and is empty now; a scan can't read it, and says its balance may be low
    const asked = { n: 0 }
    const emptied = except(s, '0/3', (r) => ({ ...r, balance: { confirmed: 0n, unconfirmed: 0n } }))
    const counted = { ...emptied, getAddressStats: (x) => (asked.n++, emptied.getAddressStats(x)) }
    // ...nor list its coins or its history, which that check doesn't read again
    const unread = (list) => async (x) => (at(x, '0/3') ? refused() : list(x))
    const marked = await scanAccount(acct, { ...except(emptied, '0/3', refused), getAddressUtxos: unread(emptied.getAddressUtxos), getAddressTxs: unread(emptied.getAddressTxs) })
    const settled = await scanAccount(acct, counted, { quickCheckAgainst: marked })
    const still = await scanAccount(acct, except(emptied, '0/3', refused), { quickCheckAgainst: marked })
    const found = await scanAccount(acct, s, { quickCheckAgainst: marked })
    const untouched = await scanAccount(acct, emptied, { quickCheckAgainst: settled })
    check('S21g the next background check that reads every address and finds what is shown takes that mark away, at 30 requests and with everything else as it was, the marks of coins and history it didn\'t read included: it stood until the balance next moved, for days. While an address still can\'t be read the mark stays, one that holds coins after all has them counted, and with no mark the state is handed back as it is',
      marked.incomplete?.balance === true && settled.incomplete.balance === false && settled.balance === marked.balance && settled.txs === marked.txs && marked.incomplete.utxos === true && settled.incomplete.utxos === true && settled.incomplete.history === marked.incomplete.history && marked.incomplete.history === true && asked.n === 30 &&
        still.incomplete?.balance === true && found.incomplete?.balance === false && found.balance.confirmed === whole.balance.confirmed && untouched === settled,
      `${JSON.stringify(marked.incomplete)} then ${JSON.stringify(settled.incomplete)}, ${asked.n} asked; still ${still.incomplete?.balance}; found ${found.balance.confirmed}`)
  }
  sec.secureRemove('addrmap')
  addrcache.update(acct.xpubs.xpub, { receive: [60], change: [] })
  const far = await scanAccount(acct, service((b, i) => (b === 0 ? i < 4 || i === 60 : i < 2)))
  sec.secureRemove('addrmap')
  check('S21c an address the wallet knows as used is read though more than twenty unused ones lie before it',
    far.balance.confirmed === 7_000n && far.addresses.some((x) => x.used && x.branch === 0 && x.index === 60), `${far.balance.confirmed} of 7000`)

  // the change side as well, which has a list and a frontier of its own
  await scanAccount(acct, s)
  const lowChange = await scanAccount(acct, except(s, '1/2', refused))
  check('S21h a change address that couldn\'t be read makes the balance as uncertain as a receiving one does',
    lowChange.incomplete?.balance === true && lowChange.balance.confirmed === whole.balance.confirmed - 1_000n, `${lowChange.incomplete?.balance}, ${lowChange.balance.confirmed} of ${whole.balance.confirmed}`)
  sec.secureRemove('addrmap')
  const moreChange = service((b, i) => (b === 0 ? i < 2 : i < 6))
  await scanAccount(acct, moreChange)
  const lowBeyond = await scanAccount(acct, except(moreChange, '1/5', refused)).catch((e) => ({ err: e.message }))
  check('S21i ...one past the last receiving address that was used too: the scan goes on without it, and doesn\'t fail',
    lowBeyond.incomplete?.balance === true && lowBeyond.balance.confirmed === 7_000n, lowBeyond.err ?? `${lowBeyond.balance.confirmed} of 8000`)
  sec.secureRemove('addrmap')
  addrcache.update(acct.xpubs.xpub, { receive: [], change: [60] })
  const farChange = await scanAccount(acct, service((b, i) => (b === 1 ? i < 4 || i === 60 : i < 2)))
  sec.secureRemove('addrmap')
  check('S21j a change address the wallet knows as used is read past a gap of unused ones too (S21c)',
    farChange.balance.confirmed === 7_000n && farChange.addresses.some((x) => x.used && x.branch === 1 && x.index === 60), `${farChange.balance.confirmed} of 7000`)
  await scanAccount(acct, s)
  const lastUnread = await scanAccount(acct, except(s, '0/23', refused))
  sec.secureRemove('addrmap')
  check('S21k an address the wallet knows as used stays used when it couldn\'t be read: it isn\'t offered to receive on again',
    lastUnread.nextReceive.index === 24 && lastUnread.addresses.some((x) => x.branch === 0 && x.index === 23 && x.used), `next is ${lastUnread.nextReceive.index}`)
  addrcache.update(acct.xpubs.xpub, { receive: [60], change: [] })
  const past = await scanAccount(acct, except(service((b, i) => b === 0 && (i < 4 || i === 60 || i === 75)), '0/60', refused))
  sec.secureRemove('addrmap')
  check('S21l ...and counts as used for the gap: twenty more are read after it, and the one at 75 is found',
    past.addresses.some((x) => x.branch === 0 && x.index === 75 && x.used), `${past.balance.confirmed}`)
  await scanAccount(acct, s)
  const with3 = (confirmed, unconfirmed) => except(s, '0/3', (r) => ({ ...r, balance: { confirmed: r.balance.confirmed + confirmed, unconfirmed } }))
  const pendingIn = await scanAccount(acct, with3(0n, 5_000n))
  const arrived = await scanAccount(acct, with3(5_000n, 0n), { quickCheckAgainst: pendingIn })
  sec.secureRemove('addrmap')
  check('S21m a background check sees a pending payment confirm, though the sum of the two figures is what it was',
    arrived.balance.confirmed === pendingIn.balance.confirmed + 5_000n && arrived.balance.unconfirmed === 0n, `${arrived.balance.confirmed} and ${arrived.balance.unconfirmed} pending`)

  const TIP = 'kailah.tipcache.v1'
  const dead = service(small, { getTipHeight: async () => { throw new TypeError('Load failed') } })
  store.set(TIP, JSON.stringify({ btc: { h: 899_000, at: 0 } }))
  const known = await scanAccount(acct, dead).catch((e) => ({ err: e.message }))
  store.delete(TIP)
  const none = await scanAccount(acct, dead).then(() => null, (e) => e)
  check('S21d with the chain\'s height unreadable a scan goes on from the last one known, however old; with none known it fails', known.tipHeight === 899_000 && none !== null, known.err ?? `${known.tipHeight}`)
  const tipsAsked = async (age) => {
    let tips = 0
    store.set(TIP, JSON.stringify({ btc: { h: 899_000, at: Date.now() - age } }))
    await scanAccount(acct, service(small, { getTipHeight: async () => (tips++, 900_000) }))
    return tips
  }
  const [stale, fresh] = [await tipsAsked(601_000), await tipsAsked(590_000)]
  store.delete(TIP)
  check('S21e a stored height serves for ten minutes and is asked for again after', stale === 1 && fresh === 0, `${stale} asked at 601 s, ${fresh} at 590 s`)

  // funding transactions on the device: one a coin still needs, one nothing needs
  const hexOf = (k) => `01000000${'00'.repeat(20)}${k.toString(16).padStart(8, '0')}00000000`
  const [keep, gone] = [hexOf(1), hexOf(2)].map((hex) => ({ hex, id: raw.txidOfRawHex(hex) }))
  const dogeService = service((b, i) => b === 0 && i < 2, {
    rawTxPruner: getClient(CHAINS.doge).rawTxPruner,
    getAddressUtxos: async (x) => (at(x, '0/0') ? [{ txid: keep.id, vout: 0, value: 1_000n, confirmed: true, rawTxHex: keep.hex }] : []),
  })
  const leftAfter = async (client, opts) => {
    sec.secureRemove('rawtxs')
    raw.clearRawTxCache()
    for (const t of [keep, gone]) raw.rememberRawTx(t.id, t.hex, { session: sec.storeSession(), chain: 'doge' })
    await raw.rawTxWritesSettled()
    await scanAccount(doge, client, opts)
    await raw.rawTxWritesSettled()
    const held = (sec.secureGet('rawtxs')?.t ?? []).map((e) => e[0])
    return `${held.includes(keep.id) ? 'kept' : 'lost'} ${held.includes(gone.id) ? 'kept' : 'let go'}`
  }
  sec.secureRemove('addrmap')
  const byWhole = await leftAfter(dogeService)
  const byLow = await leftAfter(except(dogeService, '0/1', refused))
  const byStranger = await leftAfter(dogeService, { persist: () => false })
  check('S21f funding transactions are let go of by a whole scan alone: not by one an address\'s balance is missing from, nor by one whose account is no longer the caller\'s',
    byWhole === 'kept let go' && byLow === 'kept kept' && byStranger === 'kept kept', `whole: ${byWhole}; low: ${byLow}; not the caller's: ${byStranger}`)
  sec.secureRemove('rawtxs')
  raw.clearRawTxCache()

  sec.secureRemove('statecache')
  const A = (branch, index, used) => ({ address: acct.address(branch, index).address, branch, index, used })
  const row = (o) => ({ txid: 'ab'.repeat(32), direction: 'in', amount: 1_000n, fee: null, time: 1_760_000_000, height: 900_000, confirmations: 11, pending: false, bumpable: false, counterparty: null, ...o })
  const st = {
    balance: { confirmed: 5_000n, unconfirmed: -1_200n }, addresses: [A(0, 0, true), A(1, 0, true), A(0, 1, false), A(1, 1, false)],
    nextReceive: A(0, 1, false), nextChange: A(1, 1, false), utxos: [], rawTxs: [], tipHeight: 900_010,
    txs: [
      row({}),
      row({ txid: 'cd'.repeat(32), direction: 'out', amount: -1_200n, fee: 200n, time: 1_760_000_100, height: null, confirmations: 0, pending: true, bumpable: true, counterparty: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh' }),
      row({ txid: 'ef'.repeat(32), partial: true }),
    ],
    incomplete: { balance: false, utxos: false, history: false },
  }
  const holding = (sats) => ({ ...st, balance: { confirmed: sats, unconfirmed: 0n } })
  const plain = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x}n` : x !== null && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([m], [n]) => (m < n ? -1 : 1))) : x))
  saveStateSnapshot('btc', st)
  const back = plain(loadStateSnapshot('btc'))
  const want = plain({ ...st, txs: st.txs.map((t) => ({ ...t, bumpable: false })), incomplete: { balance: false, utxos: true }, snapshot: true })
  check('S22 the copy an unlock starts from is the state that was stored, field for field: coins still pending, amounts marked unknown, and no Speed up until a scan', back === want, back === want ? '' : back.slice(0, 300))
  saveStateSnapshot('btc', { ...holding(1n), incomplete: { balance: true, utxos: false, history: false } })
  check('S22b ...one whose balance may be low is never stored over it', loadStateSnapshot('btc')?.balance.confirmed === 5_000n)
  const before = loadStateSnapshot('btc-testnet')
  saveStateSnapshot('btc-testnet', holding(9n))
  check('S22c ...each chain has a copy of its own, a test network too', before === null && loadStateSnapshot('btc')?.balance.confirmed === 5_000n && loadStateSnapshot('btc-testnet')?.balance.confirmed === 9n)
  saveStateSnapshot('hw:x', st)
  const there = await sec.securePersisted('statecache') && loadStateSnapshot('hw:x') !== null
  forgetStateSnapshot('hw:x')
  await sec.securePersisted('statecache')
  sec.lockSecureStore()
  await sec.unlockSecureStore(MNEMONIC)
  check('S22d ...a removed Ledger account\'s goes with it, from the disk too, and no other', there && loadStateSnapshot('hw:x') === null && loadStateSnapshot('btc') !== null)
  check('S22e ...and one whose change address is a receive address is refused', snapshotMatchesAccount(st, acct) && !snapshotMatchesAccount({ ...st, nextChange: A(0, 1, false) }, acct))
  sec.secureRemove('statecache')
}

// --- a card whose history came back short says so (2.9.2) ---------------------
// The other three cards have said it since the lookups that fail were told
// apart; Bitcoin's, Dogecoin's and Litecoin's showed a short list, or "No
// activity yet." when none of it loaded, and said nothing (review 2026-12-23).
{
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: ChainCard } = await import('../src/components/ChainCard.tsx')
  const { saveStateSnapshot, loadStateSnapshot } = await import('../src/lib/statecache.ts')
  const noop = () => {}
  const ADDR = acct.address(0, 1).address
  const row = { txid: 'ab'.repeat(32), direction: 'in', amount: 1_000n, fee: null, time: 1_760_000_000, height: 900_000, confirmations: 10, pending: false, bumpable: false, counterparty: null }
  const scanned = ({ incomplete, txs = [] }) => ({
    balance: { confirmed: 1_000n, unconfirmed: 0n }, addresses: [], utxos: [], rawTxs: [], tipHeight: 900_010, txs,
    nextReceive: { address: ADDR, branch: 0, index: 1, used: false }, nextChange: { address: ADDR, branch: 1, index: 0, used: false },
    incomplete: { balance: false, utxos: false, history: false, ...incomplete },
  })
  const card = (account, slot = {}, chain = CHAINS.btc) =>
    renderToStaticMarkup(createElement(ChainCard, {
      chain, account: acct, state: { account, loading: false, error: null, ...slot }, price: undefined, priceHistory: [],
      onRefresh: noop, onReceive: noop, onSend: noop, onBuy: noop, onSelectTx: noop,
    })).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/\s+/g, ' ')
  const text = ({ incomplete, txs, ...slot }) => card(scanned({ incomplete, txs }), slot)
  const NOTE = 'Some activity couldn’t load. Refresh to try again; your balance isn’t affected.'
  const short = text({ incomplete: { history: true }, txs: [row] })
  const none = text({ incomplete: { history: true } })
  const whole = text({ txs: [row] })
  const empty = text({})
  const low = text({ incomplete: { history: true, balance: true } })
  check('S20 a Bitcoin, Dogecoin or Litecoin card whose history came back short says so, in a line beside the rows that loaded; with nothing loaded it doesn\'t say "No activity yet."; and it doesn\'t show beside a balance that may be low',
    short.includes('Received') && whole.includes('Received') && !none.includes('Received') && short.includes(NOTE) && none.includes(NOTE) && !none.includes('No activity yet.') && !whole.includes('Some activity') && !empty.includes('Some activity') && empty.includes('No activity yet.') &&
      !low.includes('Some activity') && low.includes('the balance may be higher') && !low.includes('No activity yet.'))
  check('S20b ...and not while it is being read again, nor beside an error, which says more',
    !text({ incomplete: { history: true }, txs: [row], loading: true }).includes('Some activity') && !text({ incomplete: { history: true }, txs: [row], error: 'x' }).includes('Some activity'))
  check('S20c ...on a practice card as on a real one', card(scanned({ incomplete: { history: true }, txs: [row] }), {}, CHAINS['btc-testnet']).includes(NOTE))
  // Dogecoin's checks stay quick, and practice Bitcoin's while its backup
  // answers, so the copy an unlock starts from can stay on screen for the whole
  // session. Stored without the mark, a short list came back as a whole one, or
  // as "No activity yet." under a balance (review 2026-12-23).
  const stored = (o) => {
    saveStateSnapshot('btc', scanned(o))
    return loadStateSnapshot('btc')
  }
  const [keptShort, keptNone, keptWhole] = [stored({ incomplete: { history: true }, txs: [row] }), stored({ incomplete: { history: true } }), stored({ txs: [row] })]
  check('S20d the copy stored for the next unlock remembers that its list was short, and the card goes on saying so; a whole one says nothing',
    keptShort.incomplete.history === true && card(keptShort).includes(NOTE) && card(keptShort).includes('Received') && card(keptNone).includes(NOTE) && !card(keptNone).includes('No activity yet.') &&
      keptWhole.incomplete.history === undefined && !card(keptWhole).includes('Some activity') && [keptShort, keptNone, keptWhole].every((k) => k.snapshot === true && k.incomplete.utxos === true && k.incomplete.balance === false))

  // the card itself, as markup (2.9.3)
  const html = (slot, chain = CHAINS.btc) =>
    renderToStaticMarkup(createElement(ChainCard, {
      chain, account: acct, state: { account: null, loading: false, error: null, ...slot }, price: undefined, priceHistory: [],
      onRefresh: noop, onReceive: noop, onSend: noop, onBuy: noop, onSelectTx: noop,
    }))
  const words = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/\s+/g, ' ')
  const held = {
    ...scanned({}), balance: { confirmed: 150_000_000n, unconfirmed: 25_000_000n },
    nextReceive: { address: acct.address(0, 7).address, branch: 0, index: 7, used: false }, nextChange: { address: acct.address(1, 0).address, branch: 1, index: 0, used: false },
  }
  const loaded = html({ account: held })
  check('S23 the card offers the next unused address', loaded.includes(`title="${acct.address(0, 7).address}"`) && !loaded.includes(acct.address(0, 0).address))
  check('S23b ...its balance is what is confirmed, and what is pending has a line of its own',
    /\b1\.5\d* BTC/.test(words(loaded)) && words(loaded).includes('+0.25 BTC pending') && !/1\.75/.test(words(loaded)), words(loaded).slice(0, 80))
  const leaving = words(html({ account: { ...held, balance: { confirmed: 150_000_000n, unconfirmed: -25_000_000n } } }))
  check('S23f ...what is on its way out as well as what is coming in', /[\u2212-]0\.25 BTC pending/.test(leaving), leaving.slice(0, 80))
  const again = html({ account: held, loading: true })
  check('S23c ...which stays on screen while the card is refreshed; only one never read shows a placeholder',
    !again.includes('skeleton') && /\b1\.5\d* BTC/.test(words(again)) && html({ loading: true }).includes('skeleton'))
  const failed = html({ account: held, error: 'the reason' })
  check('S23d a real network\'s failed refresh says why, beside the last balance', failed.includes('role="alert"') && words(failed).includes('the reason') && /\b1\.5\d* BTC/.test(words(failed)))
  check('S23e ...and a practice card\'s calm note carries the scan\'s own words', /class="chain-note" role="status" title="the reason"/.test(html({ account: held, error: 'the reason' }, CHAINS['btc-testnet'])))
}

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
