// check-netprefs.mjs — OFFLINE (mock localStorage, no network).
//
// "Networks shown" (src/lib/netprefs.ts) decides which networks the dashboard
// shows — and so which ones are scanned and polled at all. This suite proves:
//   A. storage: encrypted in the secure store, bound to the seed that saved
//      it, gone after lock (memory) and erase (disk); bad records never hide
//      anything; an empty choice is refused; an id this build doesn't know
//      stays stored through its writes (audit 2026-12-16, r2storage-5);
//   B. visibility: undecided shows everything, practice mirrors real, and
//      practice never comes up empty;
//   C. the per-engine activity classifiers: a balance of any asset is
//      "funded", a failed or partial scan is "unknown", never "unused"; and
//      a network known to hold something is known to while it is being read
//      again, so hiding it takes its second tap (review 2026-12-23);
//   D. decideShown: waits for every network, keeps defaults + anything that
//      isn't provably unused (an engine that failed to load counts as unknown);
//      and what the pick says (autoPickNote): with nothing found on any of
//      the nine, to check the recovery phrase (audit 2026-12-16); never in
//      the render real mode arrives in, by what the last visit found, nor
//      while a background check is under way or by a render its answer has
//      overtaken (review 2026-12-23);
//   E. wiring: every scan/poll loop in App.tsx goes through the filter, each
//      engine chunk is requested only when engineShown says so, and the
//      chooser's code never value-imports an engine (that would undo the
//      code split);
//   F. engineShown: which engine chunks load for a choice, in both modes;
//   G. netprefs' static ids and labels match the engines' real configs;
//   H. (bug audit 2026-10-27, BM8/BM9) a lookup that failed is "unknown",
//      never "unused": EVM history that couldn't be read is an error, not an
//      empty list; a used UTXO address is history; staked or unstaking TRX
//      is funds and an activated TRON account is history; the portfolio
//      counts staked SOL/TRX and a gas coin without its token's price, and
//      (audit 2026-12-16) Solana's USDC and TRON's USDT without SOL or TRX,
//      and its header says how many shown networks the total leaves out
//      (the dashboard itself is rendered, offline).
//   K. (audit 2026-12-16) a Solana devnet or TRON Nile address, which is
//      also valid on the real network, says "test coins only" wherever it is
//      handed out: Receive, Get coins, the card's copy row (rendered, offline).
//   L. (audit 2026-12-16) a Ledger card's address row sends to Receive's
//      device check ("Verify") instead of copying the address in one tap.
//   M. (audit 2026-12-16, r2storage-2) two windows: a toggle or an
//      automatic pick is built on a fresh read of storage, so it keeps what
//      another window chose meanwhile, and a window hears of that choice;
//      also a window whose write storage refused, which puts its own unsaved
//      toggles back on top of what it reads, where an automatic pick yields
//      to any choice stored since and the toggles made on it don't (M6 to
//      M11d, r2rev-windows-2 and its verification); while storage held no
//      choice, by the networks each stored choice names as set by hand,
//      another window's hand choice stands over an earlier one here, and a
//      hand choice here, toggles that cancel out included, over another
//      window's pick (A16, M12 to M14b, final verification of its repair).
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}
const { webcrypto } = await import('node:crypto')
if (!globalThis.crypto) globalThis.crypto = webcrypto
const { readFile } = await import('node:fs/promises')
/** a source file without its comments, so that one added beside a line a check reads fails nothing */
const withoutComments = (src) =>
  src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/^[ \t]*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/[ \t]*)\n/gm, '')
    .replace(/[ \t]+(?:\/\/[^\n]*|\/\*[^\n]*?\*\/[ \t]*)$/gm, '')

const { unlockSecureStore, lockSecureStore, clearSecureStore, secureSet } = await import('../src/lib/securestore.ts')
const np = await import('../src/lib/netprefs.ts')

const MN = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const OTHER = 'legal winner thank year wave sausage worth useful legal winner thank yellow'
const KEY = 'kailah.sec.netprefs'
let failures = 0
const check = (name, cond, detail = '') => {
  if (!cond) failures++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}
// secureSet encrypts in the background; wait for the ciphertext to land
const settle = async () => {
  for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 2))
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ===========================================================================
console.log('--- A. storage ---')
{
  await unlockSecureStore(MN)
  check('A1 a wallet with nothing stored is undecided', np.loadNetworkPrefs() === null)

  np.saveNetworkPrefs(np.DEFAULT_SHOWN)
  await settle()
  check('A2 the default is Bitcoin plus Base', same(np.loadNetworkPrefs()?.shown, ['btc', 'base']))
  const blob = store.get(KEY) ?? ''
  check('A3 stored under kailah.sec.netprefs as ciphertext, not plain ids', blob !== '' && !/btc|base/.test(blob), blob.slice(0, 24))

  np.saveNetworkPrefs(['tron', 'btc', 'tron', 'doge'])
  check('A4 a choice is de-duplicated and kept in dashboard order', same(np.loadNetworkPrefs()?.shown, ['btc', 'doge', 'tron']))
  let threw = false
  try {
    np.saveNetworkPrefs([])
  } catch {
    threw = true
  }
  check('A5 an empty choice is refused (one network always stays shown)', threw && np.loadNetworkPrefs()?.shown.length === 3)
  await settle()

  lockSecureStore()
  check('A6 locked: the choice is not readable', np.loadNetworkPrefs() === null)
  await unlockSecureStore(MN)
  check('A7 unlocked again with the same seed: the choice is back', same(np.loadNetworkPrefs()?.shown, ['btc', 'doge', 'tron']))
  lockSecureStore()
  await unlockSecureStore(OTHER)
  check("A8 another seed can't read it (each wallet keeps its own)", np.loadNetworkPrefs() === null)
  lockSecureStore()

  await unlockSecureStore(MN)
  secureSet('netprefs', { v: 1, shown: ['btc', 'nonsense', 'sol'] })
  check('A9 unknown ids in a record are dropped', same(np.loadNetworkPrefs()?.shown, ['btc', 'sol']))
  secureSet('netprefs', { v: 1, shown: ['nonsense'] })
  check('A10 a record that would hide everything reads as undecided', np.loadNetworkPrefs() === null)
  secureSet('netprefs', { v: 2, shown: ['btc'] })
  check('A11 an unknown version reads as undecided', np.loadNetworkPrefs() === null)
  secureSet('netprefs', 'btc')
  check('A12 garbage reads as undecided', np.loadNetworkPrefs() === null)
  np.saveNetworkPrefs(['btc'])
  await settle()

  clearSecureStore()
  check('A13 erase (clearSecureStore) removes kailah.sec.netprefs', !store.has(KEY))
  await unlockSecureStore(MN)
  check('A14 …and the wallet is undecided again', np.loadNetworkPrefs() === null)

  // What another build wrote (audit 2026-12-16, r2storage-5): an id this
  // build doesn't know, a network a later build added, used to be dropped
  // by the next change made here, so a network shown in a newer tab was
  // hidden again there. It stays in the stored choice, and out of what this
  // build reads.
  const sec = await import('../src/lib/securestore.ts')
  const stored = async () => {
    await sec.securePersisted('netprefs')
    await sec.refreshSecure('netprefs')
    return sec.secureGet('netprefs')?.shown?.join(' ')
  }
  secureSet('netprefs', { v: 1, shown: ['btc', 'newnet', 'sol'] })
  const toggled = await np.setNetworkShown('doge', true)
  const a15 = await stored()
  check("A15 an id this build doesn't know stays in the stored choice through a toggle here, and out of the choice this build reads",
    a15 === 'btc doge sol newnet' && same(toggled?.shown, ['btc', 'doge', 'sol']) && same(np.loadNetworkPrefs()?.shown, ['btc', 'doge', 'sol']), a15)
  np.saveNetworkPrefs(['base'])
  const a15b = await stored()
  check('A15b ...and through any other write of the choice', a15b === 'base newnet' && same(np.loadNetworkPrefs()?.shown, ['base']), a15b)

  // The networks set by hand, beside the shown list (final verification of
  // the repair of r2rev-windows-2, 2026-12-17): the merge for a window whose
  // write storage refused tells by them another window's hand choice from
  // its automatic pick (M12 to M14b). An older build ignores them, and what
  // it writes names none: it reads as a pick.
  const rawChoice = async () => {
    await sec.securePersisted('netprefs')
    await sec.refreshSecure('netprefs')
    return sec.secureGet('netprefs')
  }
  clearSecureStore()
  await unlockSecureStore(MN)
  await np.decideNetworks(['btc', 'base', 'sol'])
  const a16pick = await rawChoice()
  await np.setNetworkShown('sol', false)
  await np.setNetworkShown('doge', true)
  const a16 = await rawChoice()
  check('A16 a toggle names its network as set by hand beside the shown list, with every network the choice it was made on names, in dashboard order; an automatic pick names none; what the wallet reads of the choice is the shown list alone',
    same(a16pick, { v: 1, shown: ['btc', 'base', 'sol'] }) && same(a16, { v: 1, shown: ['btc', 'doge', 'base'], hand: ['doge', 'sol'] }) &&
      same(np.loadNetworkPrefs(), { v: 1, shown: ['btc', 'doge', 'base'] }), JSON.stringify(a16))
  secureSet('netprefs', { v: 1, shown: ['btc', 'newnet'], hand: ['tron', 'newnet', 7, 'newnet'] }) // a later build's choice
  await np.setNetworkShown('ltc', true)
  const a16b = await rawChoice()
  check("A16b ...and the ids a later build names there stay, once each, as in the shown list (anything that is no id goes)",
    same(a16b, { v: 1, shown: ['btc', 'ltc', 'newnet'], hand: ['ltc', 'tron', 'newnet'] }), JSON.stringify(a16b))
  clearSecureStore()
  await unlockSecureStore(MN)
}

// ===========================================================================
console.log('--- B. visibility ---')
{
  const prefs = (shown) => ({ v: 1, shown })
  const all = [...np.REAL_NETWORKS, ...Object.keys(np.PRACTICE_TWINS)]
  check('B1 undecided shows every network, real and practice', all.every((id) => np.isNetworkShown(null, id)))
  const p = prefs(['btc', 'base'])
  check('B2 real: exactly the chosen ones', np.REAL_NETWORKS.filter((id) => np.isNetworkShown(p, id)).join() === 'btc,base')
  check('B3 practice mirrors: tBTC and Base Sepolia shown', np.isNetworkShown(p, 'btc-testnet') && np.isNetworkShown(p, 'base-sepolia'))
  check('B4 practice mirrors: Solana devnet and Nile hidden', !np.isNetworkShown(p, 'sol-devnet') && !np.isNetworkShown(p, 'tron-nile'))
  const noTwin = prefs(['doge', 'ltc'])
  check(
    'B5 no shown network has a practice twin → practice shows all four, not nothing',
    Object.keys(np.PRACTICE_TWINS).every((id) => np.isNetworkShown(noTwin, id)),
  )
  check('B6 an unknown chain id is never shown under a choice', !np.isNetworkShown(p, 'btc-signet'))
  check(
    'B7 every practice twin points at a real network',
    Object.values(np.PRACTICE_TWINS).every((id) => np.REAL_NETWORKS.includes(id)),
  )
}

// ===========================================================================
console.log('--- C. activity ---')
{
  const acct = (confirmed, unconfirmed, txs, incomplete) => ({
    balance: { confirmed, unconfirmed },
    addresses: [],
    txs: Array.from({ length: txs }, (_, i) => ({ txid: String(i) })),
    ...(incomplete && { incomplete: { balance: true, utxos: true } }),
  })
  const u = (account, extra = {}) => ({ account, loading: false, error: null, ...extra })
  check('C1 UTXO: not scanned yet → pending', np.utxoActivity(u(null)) === 'pending' && np.utxoActivity(undefined) === 'pending')
  check('C2 UTXO: scanning → pending', np.utxoActivity(u(acct(0n, 0n, 0), { loading: true })) === 'pending')
  check('C3 UTXO: unconfirmed incoming alone → funded', np.utxoActivity(u(acct(0n, 5n, 0))) === 'funded')
  check('C4 UTXO: history, zero balance → used', np.utxoActivity(u(acct(0n, 0n, 2))) === 'used')
  check('C5 UTXO: empty and complete → unused', np.utxoActivity(u(acct(0n, 0n, 0))) === 'unused')
  check('C6 UTXO: empty but partial scan → unknown', np.utxoActivity(u(acct(0n, 0n, 0, true))) === 'unknown')
  check('C7 UTXO: scan failed, nothing known → unknown', np.utxoActivity(u(null, { error: '429' })) === 'unknown')
  check('C8 UTXO: empty snapshot + failed rescan → unknown', np.utxoActivity(u(acct(0n, 0n, 0), { error: 'x' })) === 'unknown')

  const e = (o) => ({ token: 0n, gas: 0n, others: [], txs: [], loading: false, error: null, ...o })
  check('C9 EVM: no balances yet → pending', np.evmActivity(e({ token: null, gas: null })) === 'pending')
  check('C10 EVM: balance call failed → unknown', np.evmActivity(e({ token: null, gas: null, error: 'rpc' })) === 'unknown')
  check('C11 EVM: gas coin alone → funded', np.evmActivity(e({ gas: 1n })) === 'funded')
  check('C12 EVM: a custom token with a balance → funded', np.evmActivity(e({ others: [{ balance: 3n }] })) === 'funded')
  check('C13 EVM: history only → used', np.evmActivity(e({ txs: [{}] })) === 'used')
  check('C14 EVM: empty → unused', np.evmActivity(e({})) === 'unused')

  const s = (o) => ({ balance: 0n, usdcBalance: 0n, stakeAccounts: [], txs: [], loading: false, error: null, ...o })
  check('C15 Solana: USDC alone → funded', np.solActivity(s({ usdcBalance: 1n })) === 'funded')
  check('C16 Solana: a stake account (SOL locked in staking) → funded', np.solActivity(s({ stakeAccounts: [{}] })) === 'funded')
  check("C17 Solana: USDC lookup failed, SOL zero → unknown", np.solActivity(s({ usdcBalance: null })) === 'unknown')
  check('C18 Solana: empty → unused', np.solActivity(s({})) === 'unused')

  const t = (o) => ({ balance: 0n, usdtBalance: 0n, txs: [], loading: false, error: null, ...o })
  check('C19 TRON: USDT alone → funded', np.tronActivity(t({ usdtBalance: 9n })) === 'funded')
  check('C20 TRON: USDT lookup failed → unknown', np.tronActivity(t({ usdtBalance: null })) === 'unknown')
  check('C21 TRON: history only → used', np.tronActivity(t({ txs: [{}] })) === 'used')
  check('C22 TRON: empty → unused', np.tronActivity(t({})) === 'unused')

  const act = np.realNetworkActivity({
    utxo: { btc: u(acct(0n, 0n, 0)), doge: u(null, { error: 'x' }), ltc: u(acct(1n, 0n, 1)) },
    evm: { base: e({}), ethereum: e({ txs: [{}] }), arbitrum: e({}), bnb: e({ token: 2n }) },
    sol: { sol: s({}) },
    tron: { tron: t({}) },
  })
  check(
    'C23 realNetworkActivity reads the right slot for each network',
    same(act, { btc: 'unused', doge: 'unknown', ltc: 'funded', base: 'unused', ethereum: 'used', arbitrum: 'unused', bnb: 'funded', sol: 'unused', tron: 'unused' }),
    JSON.stringify(act),
  )

  // Hiding a network that holds something takes a second tap. Read as "no
  // answer yet" while a refresh was under way (or a scan stopped with its mode,
  // whose slot stays loading), a funded one went at the first (review
  // 2026-12-23).
  const busy = { loading: true }
  const reading = { historyPending: true }
  const again = {
    utxo: { btc: u(acct(1n, 0n, 1), busy), doge: u(acct(2n, 0n, 1), busy), ltc: u(acct(0n, 3n, 1), busy) },
    evm: { base: e({ token: 1n, ...busy }), ethereum: e({ gas: 1n, ...reading }), arbitrum: e({ others: [{ balance: 1n }], ...busy }), bnb: e({ gas: 5n, ...busy, ...reading }) },
    sol: { sol: s({ balance: 1n, ...reading }) },
    tron: { tron: t({ staked: 1n, ...busy }) },
  }
  const now = np.realNetworkActivity(again)
  check('C24 every one of the nine that holds something is known to while it is being read again, balance or history...',
    same(np.knownFunded(again), np.REAL_NETWORKS), np.knownFunded(again).join())
  check('C24b ...while the automatic pick still waits for them all: the same states are "no answer yet" to it',
    np.REAL_NETWORKS.every((id) => now[id] === 'pending') && np.decideShown(now) === null, JSON.stringify(now))
  const nothing = {
    utxo: { btc: u(null, busy), doge: u(acct(0n, 0n, 4), busy), ltc: u(null, { error: 'x' }) },
    evm: { base: e({ token: null, gas: null, ...busy }), ethereum: e({ txs: [{}] }), arbitrum: e({ lookupFailed: true }), bnb: undefined },
    sol: { sol: s({ balance: null, ...busy }) },
    tron: {},
  }
  check('C24c ...and one not read yet, empty, used but empty, or that failed is not claimed to hold anything', same(np.knownFunded(nothing), []), np.knownFunded(nothing).join())
  const failed = { error: 'x' }
  const before = {
    utxo: { btc: u(acct(1n, 0n, 1), failed), doge: u(acct(2n, 0n, 1), failed), ltc: u(acct(0n, 0n, 1), failed) },
    evm: { base: e({ token: 1n, ...failed }), ethereum: e({ ...failed }), arbitrum: e({ token: 3n, ...failed }), bnb: e({ ...failed }) },
    sol: { sol: s({ balance: 4n, ...failed }) },
    tron: { tron: t({ ...failed }) },
  }
  check('C24e a network whose last refresh failed is still known to hold what was read before it', same(np.knownFunded(before), ['btc', 'doge', 'base', 'arbitrum', 'sol']), np.knownFunded(before).join())
  const [appSrc, settings] = await Promise.all(['App.tsx', 'components/SettingsModal.tsx'].map((f) => readFile(new URL(`../src/${f}`, import.meta.url), 'utf8')))
  check('C24d Settings asks for the second tap by that list',
    /const fundedNetworks = knownFunded\(\{ utxo: chainStates, evm: evmStates, sol: solStates, tron: tronStates \}\)/.test(appSrc) && /fundedNetworks=\{fundedNetworks\}/.test(appSrc) &&
      /if \(fundedNetworks\.includes\(id\) && armedHide !== id\) \{/.test(settings))
}

// ===========================================================================
console.log('--- D. decideShown ---')
{
  const every = (a) => Object.fromEntries(np.REAL_NETWORKS.map((id) => [id, a]))
  check('D1 waits while any network is pending', np.decideShown({ ...every('unused'), tron: 'pending' }) === null)
  check('D2 an existing wallet that uses nothing gets the new-wallet default', same(np.decideShown(every('unused')), ['btc', 'base']))
  check(
    'D3 funded, used and unknown networks all stay shown',
    same(np.decideShown({ ...every('unused'), doge: 'funded', arbitrum: 'used', tron: 'unknown' }), ['btc', 'doge', 'base', 'arbitrum', 'tron']),
  )
  check('D4 a wallet active everywhere keeps all nine', np.decideShown(every('used'))?.length === 9)
  check('D5 every network failing to answer hides nothing', np.decideShown(every('unknown'))?.length === 9)
  const none = { utxo: {}, evm: {}, sol: {}, tron: {} }
  const failedAct = np.realNetworkActivity(none, { evm: true, sol: true, tron: true })
  check(
    "D6 an engine chunk that failed to load reads as unknown (kept), not pending forever",
    ['base', 'ethereum', 'arbitrum', 'bnb', 'sol', 'tron'].every((id) => failedAct[id] === 'unknown') && failedAct.btc === 'pending',
  )
  // r2journeys-4 (audit 2026-12-16): a wrong word that is itself on the list passes the phrase's
  // checksum about one time in sixteen, and a restore opens another, empty wallet. Its first real-mode
  // scan said only that networks were now hidden; now, when all nine found nothing, it says to check.
  const note = typeof np.autoPickNote === 'function' ? np.autoPickNote : () => 'no autoPickNote'
  check('D7 a pick that found nothing on any of the nine says so first, and to check every word of the recovery phrase',
    note(every('unused'), np.decideShown(every('unused'))) ===
      'No funds or history found on any network. If you expected some, check every word of your recovery phrase. 7 empty networks are now hidden; show them in Settings › Networks shown.',
    note(every('unused'), ['btc', 'base']))
  check('D7b ...while a wallet with anything anywhere hears only that networks were hidden, as before, and one that couldn\'t tell somewhere isn\'t "nothing"',
    note({ ...every('unused'), doge: 'used' }, ['btc', 'doge', 'base']) === '6 networks with no funds or history are now hidden and not checked. Show them any time in Settings › Networks shown.' &&
      note({ ...every('unused'), tron: 'unknown' }, ['btc', 'base', 'tron']) === '6 networks with no funds or history are now hidden and not checked. Show them any time in Settings › Networks shown.' &&
      note({ ...every('used'), bnb: 'unused' }, np.REAL_NETWORKS.filter((id) => id !== 'bnb')) === '1 network with no funds or history is now hidden and not checked. Show it any time in Settings › Networks shown.' &&
      note(every('used'), np.REAL_NETWORKS) === null)
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
  check('D7c the wallet\'s automatic pick says what autoPickNote says, from the same activity it decided on, and only when this window made the pick (decideNetworks: another window\'s choice is taken up silently)',
    /const shown = decideShown\(activity\)/.test(app) && /const note = outcome\.picked \? autoPickNote\(activity, outcome\.prefs\.shown\) : null\n\s*if \(note !== null\) pushToast\('Networks', note\)/.test(app) &&
      !/now hidden and not checked/.test(app))
  const code = withoutComments(app)
  check('D7d ...and not in the render real mode arrives in: the scans just started show as loading only in the next one, and until then the states are the last visit\'s (one with 5 LTC found since hid Litecoin)',
    /const pickModeRef = useRef<NetMode \| null>\(null\)\n\s+useEffect\(\(\) => \{\n\s+const arrived = pickModeRef\.current !== mode\n\s+pickModeRef\.current = mode\n\s+if \(mode !== 'real' \|\| netPrefs !== null \|\| pickedRef\.current \|\| arrived\) return\n/.test(code))
  check('D7e ...nor while a background check of Bitcoin, Dogecoin or Litecoin is under way, which shows as no loading: made by the answer before, the pick hid Litecoin while its scan was reading 5 LTC that had just arrived, and stopped that scan',
    /\|\| arrived\) return\n\s+if \(chainsForMode\('real'\)\.some\(\(c\) => scanInFlightRef\.current\[c\.id\] === true\)\) return\n/.test(code) &&
      /\n\s+scanInFlightRef\.current\[key\] = true\n\s+const seq = /.test(code))
  // what makes React run the pick again: the list its effect ends with
  const pickedFrom = [...code.matchAll(/if \(chainStatesRef\.current !== chainStates\) return\n[\s\S]*?\n  \}, \[([^\]]*)\]\)/g)].map((m) => m[1].split(',').map((s) => s.trim()))
  check('D7f ...nor by a render that check\'s answer has overtaken: written at once, it is in the next render, and with the page 40 ms behind the pick still went by the one before ("Received 3 LTC", and Litecoin hidden). Each newer state runs it again, so it is never put off for good',
    /=== true\)\) return\n\s+if \(chainStatesRef\.current !== chainStates\) return\n\s+const activity = realNetworkActivity\(\n\s+\{ utxo: chainStates, /.test(code) && pickedFrom.length === 1 && ['mode', 'netPrefs', 'chainStates', 'evmStates', 'solStates', 'tronStates'].every((s) => pickedFrom[0].includes(s)) &&
      /const putSlot = useCallback\(\(key: string, slot: ChainUiState\) => \{\n\s+chainStatesRef\.current = \{ \.\.\.chainStatesRef\.current, \[key\]: slot \}\n\s+setChainStates\(/.test(code) && /\n  chainStatesRef\.current = chainStates\n/.test(code))
}

// ===========================================================================
console.log('--- E. wiring ---')
{
  // A loop straight over a mode's chain list would scan hidden networks.
  // Every scan, poll, refresh-all and export loop must filter through
  // shownIn(…); the unhide handler's loops filter by `appeared` instead.
  const read = (f) => readFile(new URL(`../src/${f}`, import.meta.url), 'utf8')
  const src = await read('App.tsx')
  // every `for (const chain of <expr>)` whose expr lists a mode's chains
  const loops = [...src.matchAll(/for \(const chain of ([^\n]*?)\) (?=\{|\w)/g)]
    .map((m) => m[1])
    .filter((expr) => /ChainsForMode\(|chainsForMode\(/.test(expr))
  const bare = loops.filter((expr) => !expr.startsWith('shownIn(') && !expr.endsWith('.filter(appeared)'))
  check('E1 no scan loop in App.tsx iterates a mode\'s chains unfiltered', loops.length >= 14 && bare.length === 0, bare.join(' | ') || `${loops.length} loops`)
  const filtered = (src.match(/shownIn\([^\n]*?[cC]hainsForMode\(/g) ?? []).length
  check('E2 the filter is in place (unlock, engine scans, polls, refresh all, export, render)', filtered >= 16, `${filtered} uses`)
  const wired = ['Evm', 'Sol', 'Tron'].every((E) =>
    new RegExp(`useEngine\\(\\s*load${E},[\\s\\S]{0,200}?engineShown\\(netPrefs, '${E.toLowerCase()}', mode\\)`).test(src),
  )
  check('E3 each engine chunk is requested only when engineShown says one of its networks shows', wired)
  const dash = await read('components/Dashboard.tsx')
  check(
    'E4 an engine not wanted shows no loading placeholder',
    ['evm', 'sol', 'tron'].every((e) => dash.includes(`${e}Ui === null && ${e}.wanted && <EnginePending`)),
  )
  const valueImport = /^import (?!type )[^\n]*from '(?:\.\.\/lib\/|\.\/)(?:evm|sol|tron)'/m
  const chooserFiles = { 'lib/netprefs.ts': await read('lib/netprefs.ts'), 'components/SettingsModal.tsx': await read('components/SettingsModal.tsx') }
  const leaks = Object.entries(chooserFiles).filter(([, text]) => valueImport.test(text)).map(([f]) => f)
  check('E5 the chooser never value-imports an engine (type imports only)', leaks.length === 0, leaks.join(', '))
}

// ===========================================================================
console.log('--- F. engineShown ---')
{
  const p = (shown) => ({ v: 1, shown })
  const loads = (prefs, mode) => ['evm', 'sol', 'tron'].filter((e) => np.engineShown(prefs, e, mode)).join(',') || 'none'
  check('F1 undecided: every engine loads, both modes', loads(null, 'real') === 'evm,sol,tron' && loads(null, 'practice') === 'evm,sol,tron')
  const def = p(['btc', 'base'])
  check('F2 the default (Bitcoin + Base): only EVM loads, in real mode…', loads(def, 'real') === 'evm', loads(def, 'real'))
  check('F3 …and in practice (Base Sepolia mirrors Base)', loads(def, 'practice') === 'evm', loads(def, 'practice'))
  check('F4 UTXO only, real mode: no engine chunk at all', loads(p(['btc', 'doge', 'ltc']), 'real') === 'none')
  check('F5 BNB alone loads EVM in real mode', loads(p(['bnb']), 'real') === 'evm')
  check('F6 Solana + Bitcoin: only Solana in both modes', loads(p(['btc', 'sol']), 'real') === 'sol' && loads(p(['btc', 'sol']), 'practice') === 'sol')
  check(
    "F7 practice follows isNetworkShown: no shown network has a twin → all four practice networks, so every engine",
    loads(p(['doge', 'bnb']), 'practice') === 'evm,sol,tron',
  )
  check('F8 TRON only: TRON engine, no EVM or Solana', loads(p(['tron']), 'real') === 'tron' && loads(p(['tron']), 'practice') === 'tron')
}

// ===========================================================================
console.log('--- G. static ids and labels match the engines ---')
{
  const { CHAINS, chainsForMode } = await import('../src/lib/networks.ts')
  const evm = await import('../src/lib/evm.ts')
  const sol = await import('../src/lib/sol.ts')
  const tron = await import('../src/lib/tron.ts')
  const ids = (list) => list.map((c) => c.id).join()
  for (const mode of ['real', 'practice']) {
    check(`G1 ${mode}: ENGINE_NETWORKS.evm = evmChainsForMode`, np.ENGINE_NETWORKS.evm[mode].join() === ids(evm.evmChainsForMode(mode)))
    check(`G2 ${mode}: ENGINE_NETWORKS.sol = solChainsForMode`, np.ENGINE_NETWORKS.sol[mode].join() === ids(sol.solChainsForMode(mode)))
    check(`G3 ${mode}: ENGINE_NETWORKS.tron = tronChainsForMode`, np.ENGINE_NETWORKS.tron[mode].join() === ids(tron.tronChainsForMode(mode)))
    const all = [chainsForMode(mode), evm.evmChainsForMode(mode), sol.solChainsForMode(mode), tron.tronChainsForMode(mode)].map(ids).join()
    check(`G4 ${mode}: networksForMode is every engine's chains, in dashboard order`, np.networksForMode(mode).join() === all, all)
  }
  const config = (id) => CHAINS[id] ?? evm.EVM_CHAINS[id] ?? sol.SOL_CHAINS[id] ?? tron.TRON_CHAINS[id]
  const assets = (id) => {
    if (CHAINS[id]) return CHAINS[id].ticker
    const e = evm.EVM_CHAINS[id]
    if (e) return (e.gasPrimary ? [e.gas, e.token] : [e.token, e.gas]).map((a) => a.symbol).join(' · ')
    if (sol.SOL_CHAINS[id]) return `SOL · ${sol.SOL_CHAINS[id].usdc.symbol}`
    return `TRX · ${tron.TRON_CHAINS[id].usdt.symbol}`
  }
  const wrong = np.REAL_NETWORKS.filter((id) => {
    const l = np.NETWORK_LABELS[id]
    return l.name !== config(id).name || l.color !== config(id).color || l.assets !== assets(id)
  })
  check('G5 every Settings label (name, color, assets) matches its engine config', wrong.length === 0, wrong.join(', '))
}

console.log('--- H. lookups that failed, staked TRX, the portfolio (bug audit 2026-10-27, BM8/BM9) ---')
{
  const u = (o) => ({ account: { balance: { confirmed: 0n, unconfirmed: 0n }, addresses: [], txs: [], ...o }, loading: false, error: null })
  check('H1 UTXO: a used address whose transactions didn\'t load is used, not unused', np.utxoActivity(u({ addresses: [{ used: true }, { used: false }] })) === 'used')
  const e = (o) => ({ token: 0n, gas: 0n, others: [], txs: [], loading: false, error: null, ...o })
  check('H2 EVM: a history or token lookup that failed can\'t say "unused"', np.evmActivity(e({ lookupFailed: true })) === 'unknown' && np.evmActivity(e({ lookupFailed: true, gas: 1n })) === 'funded')
  const s = (o) => ({ balance: 0n, usdcBalance: 0n, stakeAccounts: [], txs: [], loading: false, error: null, ...o })
  check('H3 Solana: nor can a history or stake lookup that failed', np.solActivity(s({ lookupFailed: true })) === 'unknown' && np.solActivity(s({ lookupFailed: false })) === 'unused')
  const t = (o) => ({ balance: 0n, usdtBalance: 0n, txs: [], loading: false, error: null, ...o })
  check('H4 TRON: staked or unstaking TRX alone is funds', np.tronActivity(t({ staked: 5_000_000n })) === 'funded')
  check('H4b ...and an account that exists on chain is used, even with nothing listed (staking, votes)', np.tronActivity(t({ activated: true })) === 'used' && np.tronActivity(t({ activated: false })) === 'unused')

  // the engines' side: a lookup that fails says so
  const evm = await import('../src/lib/evm.ts')
  const tron = await import('../src/lib/tron.ts')
  tron.tronTuning.gapMs = 0
  tron.tronTuning.v1GapMs = 0
  const realFetch = globalThis.fetch
  const ADDR = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
  const answer = (transfers, txs) => (globalThis.fetch = async (url) => {
    const which = String(url).includes('token-transfers') ? transfers : txs
    return which === 'fail' ? new Response('{"message":"Too Many Requests"}', { status: 429 }) : new Response(JSON.stringify({ items: which }), { status: 200 })
  })
  const outcome = async () => { try { return await evm.fetchEvmHistory(evm.EVM_CHAINS.ethereum, ADDR) } catch (err) { return err } }
  answer('fail', 'fail')
  check('H5 EVM history: both explorer calls failing is an error, not an empty history', (await outcome()) instanceof Error)
  answer([], 'fail')
  check('H5b one failing with nothing found is an error too', (await outcome()) instanceof Error)
  answer('fail', [{ hash: '0x' + 'ab'.repeat(32), value: '5', from: { hash: '0x' + '11'.repeat(20) }, to: { hash: ADDR }, timestamp: '2026-10-01T00:00:00Z' }])
  const partial = await outcome()
  check('H5c one failing with rows found keeps the rows (that is history)', Array.isArray(partial) && partial.length === 1)
  answer([], [])
  const none = await outcome()
  check('H5d both answering empty is a real empty history', Array.isArray(none) && none.length === 0)

  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init?.body ?? '{}')
    if (String(url).endsWith('/wallet/getaccount')) {
      return new Response(JSON.stringify(body.address === 'TNew' ? {} : {
        address: body.address, balance: 1_000_000,
        frozenV2: [{ amount: 50_000_000 }, { type: 'ENERGY', amount: 20_000_000 }, { type: 'TRON_POWER' }],
        unfrozenV2: [{ unfreeze_amount: 3_000_000, unfreeze_expire_time: 1 }],
        frozen: [{ frozen_balance: 7_000_000 }],
        account_resource: { frozen_balance_for_energy: { frozen_balance: 2_000_000 } },
      }), { status: 200 })
    }
    return new Response('{}', { status: 404 })
  }
  const acc = await tron.getTronAccount(tron.TRON_CHAINS.tron, 'TStaker')
  check('H6 TRON: staked (Stake 2.0 for bandwidth and energy, legacy Stake 1.0) plus unstaking TRX is read, beside the liquid balance', acc.balance === 1_000_000n && acc.staked === 82_000_000n && acc.activated === true, `${acc.staked}`)
  const fresh = await tron.getTronAccount(tron.TRON_CHAINS.tron, 'TNew')
  check('H6b a never-activated address: nothing staked, not activated', fresh.balance === 0n && fresh.staked === 0n && fresh.activated === false)
  // Audit 2026-12-16 (r2money2-2): a phrase restored from another wallet can hold
  // Stake 1.0 and TRX it delegated to another account. java-tron moves delegated
  // stake out of frozenV2 into the delegated_* fields, which the card never read,
  // so 4,000 delegated TRX were missing from the card and the portfolio. TRX others
  // delegated TO the account (acquired_*) is theirs and stays out.
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init?.body ?? '{}')
    if (!String(url).endsWith('/wallet/getaccount')) return new Response('{}', { status: 404 })
    const restored = {
      address: body.address, balance: 1_000_000_000,
      frozen: [{ frozen_balance: 2_000_000_000, expire_time: 1_660_000_000_000 }],
      account_resource: {
        frozen_balance_for_energy: { frozen_balance: 3_000_000_000, expire_time: 1_660_000_000_000 },
        delegated_frozenV2_balance_for_energy: 4_000_000_000,
        acquired_delegated_frozenV2_balance_for_energy: 8_000_000_000,
      },
      acquired_delegated_frozenV2_balance_for_bandwidth: 7_000_000_000,
      frozenV2: [{}, { type: 'ENERGY', amount: 500_000_000 }, { type: 'TRON_POWER' }],
      votes: [{ vote_address: 'TMadeUpRepresentative1111111111111', vote_count: 9_500 }],
    }
    const delegatedV1 = {
      address: body.address, balance: 5,
      delegated_frozen_balance_for_bandwidth: 1_000_000_000,
      account_resource: { delegated_frozen_balance_for_energy: 500_000_000, acquired_delegated_frozen_balance_for_energy: 9_000_000_000 },
      delegated_frozenV2_balance_for_bandwidth: 250_000_000,
      acquired_delegated_frozen_balance_for_bandwidth: 6_000_000_000,
      frozenV2: [{ amount: 100_000_000 }],
    }
    return new Response(JSON.stringify(body.address === 'TRestored' ? restored : delegatedV1), { status: 200 })
  }
  const restored = await tron.getTronAccount(tron.TRON_CHAINS.tron, 'TRestored')
  const delegatedV1 = await tron.getTronAccount(tron.TRON_CHAINS.tron, 'TDelegator')
  check('H6c TRON: TRX the account staked and delegated to another account is its own and counted, Stake 1.0 or 2.0 (5,000 Stake 1.0 + 500 + 4,000 delegated = 9,500 TRX staked); TRX others delegated to it is not (r2money2-2)',
    restored.staked === 9_500_000_000n && restored.balance === 1_000_000_000n && delegatedV1.staked === 1_850_000_000n,
    `${restored.staked} / ${delegatedV1.staked}`)
  globalThis.fetch = realFetch

  // BM9: the portfolio counts staked SOL and TRX, and a network's gas coin without its USDC price
  const dash = await readFile(new URL('../src/components/Dashboard.tsx', import.meta.url), 'utf8')
  check('H7 the portfolio counts staked SOL and staked/unstaking TRX (BM9)', /evmToUsd\(st\.balance \+ staked, c\.decimals, price\)/.test(dash) && /evmToUsd\(st\.balance \+ \(st\.staked \?\? 0n\), c\.decimals, price\)/.test(dash))
  check('H7b ...and a network\'s ETH/BNB even when the USDC price is missing', /if \(tokenUsd === null && gasUsd === null\) continue/.test(dash))
  const tronCard = await readFile(new URL('../src/components/TronCard.tsx', import.meta.url), 'utf8')
  check('H7c the TRON card shows staked TRX and never says "Nothing here yet" over it', /TRX staked/.test(tronCard) && /staked === 0n && \(/.test(tronCard))
  // Audit 2026-12-16 (shell-3): a shown network whose balance or price didn't
  // load was left out of "Total balance" with nothing said, so the figure read
  // as money gone. The dashboard itself is rendered here (react-dom/server,
  // the engines' own chunks, every request refused), and its header read.
  {
    const realFetch = globalThis.fetch
    globalThis.fetch = async () => { throw new Error('offline check') }
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { default: Dashboard } = await import('../src/components/Dashboard.tsx')
    const { CHAINS } = await import('../src/lib/networks.ts')
    const { SOL_CHAINS } = await import('../src/lib/sol.ts')
    const lib = { evm: await import('../src/engines/evm.ts'), sol: await import('../src/engines/sol.ts'), tron: await import('../src/engines/tron.ts') }
    const noop = () => {}
    const utxo = (confirmed) => ({ account: { balance: { confirmed, unconfirmed: 0n }, addresses: [], txs: [], utxos: [], nextReceive: { address: 'bc1qmadeupaddress', branch: 0, index: 0, used: false } }, loading: false, error: null })
    // made-up addresses: the cards only print them
    const base = {
      mode: 'real', chains: [CHAINS.btc], accounts: { btc: { address: () => ({ address: 'bc1qmadeupaddress' }) } }, hwAccounts: [], chainStates: { btc: utxo(100_000_000n) },
      evm: { lib: lib.evm, failed: false, wanted: true }, evmChains: [evm.EVM_CHAINS.base], evmKey: { address: `0x${'ab'.repeat(20)}` },
      evmStates: { base: { token: 7_000_000n, gas: 1_000_000_000_000_000n, others: [], txs: [], loading: false, error: null } },
      sol: { lib: lib.sol, failed: false, wanted: true }, solChains: [SOL_CHAINS.sol], solKey: { address: 'MadeUpSo1anaAddress1111111111111111111111111' },
      solStates: { sol: { balance: 2_000_000_000n, usdcBalance: 5_000_000n, stakeAccounts: [], txs: [], loading: false, error: null } },
      tron: { lib: lib.tron, failed: false, wanted: true }, tronChains: [tron.TRON_CHAINS.tron], tronKey: { address: 'TMadeUpTronAddress11111111111111111' },
      tronStates: { tron: { balance: 10_000_000n, usdtBalance: 3_000_000n, staked: 0n, txs: [], loading: false, error: null } },
      prices: { BTC: 100, ETH: 1000, USDC: 1, SOL: 10, TRX: 0.1, USDT: 1 }, priceHistory: {},
      hiddenCount: 0, shownNetworks: ['btc', 'base', 'sol', 'tron'], storageNudge: false,
      onRequestModeChange: noop, onRefreshChain: noop, onRefreshHw: noop, onAddHardware: noop, onRefreshEvm: noop, onRefreshSol: noop, onRefreshTron: noop,
      onOwnCredit: noop, onRefreshAll: noop, onShowHidden: noop, onLock: noop, onDismissStorageNudge: noop, onOpenSettings: noop,
    }
    // the header as "label | total": $100 of BTC, $8 on Base (7 USDC, 0.001 ETH), $25 on Solana (2 SOL, 5 USDC), $4 on TRON (10 TRX, 3 USDT)
    const header = (o) => {
      const html = renderToStaticMarkup(createElement(Dashboard, { ...base, ...o }))
      const m = /<span class="portfolio-label">([^<]*)<\/span><span class="portfolio-total tnum">([^<]*)<\/span>/.exec(html)
      return m === null ? 'no header' : `${m[1]} | ${m[2]}`
    }
    // the legend as "label total, …"
    const legend = (o) => {
      const html = renderToStaticMarkup(createElement(Dashboard, { ...base, ...o }))
      return [...html.matchAll(/<span class="portfolio-legend-item"><span class="portfolio-dot"[^>]*><\/span>([^<]*)<span class="tnum text-secondary">([^<]*)<\/span><\/span>/g)]
        .map((x) => `${x[1]} ${x[2]}`).join(', ')
    }
    const without = (sym) => Object.fromEntries(Object.entries(base.prices).filter(([k]) => k !== sym))
    const seen = {
      all: header({}),
      noSolPrice: header({ prices: without('SOL') }),
      noTrxPrice: header({ prices: without('TRX') }),
      solFailed: header({ solStates: { sol: { ...base.solStates.sol, balance: null, usdcBalance: null, error: 'x' } } }),
      noUsdcPrice: header({ prices: without('USDC') }),
      btcUnread: header({ chainStates: {} }),
      emptyNoPrice: header({ chainStates: { btc: utxo(0n) }, prices: without('BTC') }),
      engines: header({ evm: { lib: null, failed: false, wanted: true }, evmChains: [], tron: { lib: null, failed: true, wanted: true }, tronChains: [], shownNetworks: ['btc', 'base', 'ethereum', 'sol', 'tron'] }),
      hidden: header({ tron: { lib: null, failed: false, wanted: false }, tronChains: [], shownNetworks: ['btc', 'base', 'sol'], hiddenCount: 6 }),
      hiddenUnread: header({ tron: { lib: null, failed: false, wanted: false }, tronChains: [], shownNetworks: ['btc', 'base', 'sol'], hiddenCount: 6, chainStates: {} }),
    }
    const ownHalves = seen.noSolPrice === 'Total so far · 1 network not counted | $117.00' && seen.noTrxPrice === 'Total so far · 1 network not counted | $136.00' &&
      seen.noUsdcPrice === 'Total so far · 2 networks not counted | $125.00'
    check('H7d ...and Solana\'s USDC and TRON\'s USDT count on their own when the SOL or TRX price or balance is missing, as an EVM network\'s halves do (audit 2026-12-16)',
      ownHalves, ownHalves ? '' : JSON.stringify([seen.noSolPrice, seen.noTrxPrice, seen.noUsdcPrice]))
    const said = seen.all === 'Total balance | $137.00' && seen.solFailed === 'Total so far · 1 network not counted | $112.00' && seen.btcUnread === 'Total so far · 1 network not counted | $37.00' &&
      seen.emptyNoPrice === 'Total balance | $37.00' && seen.engines === 'Total so far · 3 networks not counted | $125.00' && seen.hidden === 'Total · shown networks | $133.00'
    check('H7e the total says how many shown networks it leaves out: a balance or price that didn\'t load, an engine still loading or that couldn\'t; a network holding nothing, or hidden, isn\'t one (audit 2026-12-16)',
      said, said ? '' : JSON.stringify(seen))
    check('H7f ...and with networks hidden, the label keeps saying it counts only the shown ones while one of them isn\'t counted (final review 2026-12-16)',
      seen.hiddenUnread === 'Total so far · shown networks · 1 network not counted | $33.00', seen.hiddenUnread)
    const legends = { noSol: legend({ prices: without('SOL') }), noTrx: legend({ prices: without('TRX') }), all: legend({}) }
    check('H7g the legend names Solana\'s and TRON\'s parts by network, since one can hold its USDC or USDT alone: never "SOL $5.00" for 5 USDC (final review 2026-12-16)',
      legends.noSol.includes('Solana $5.00') && !/\bSOL \$/.test(legends.noSol) && legends.noTrx.includes('TRON $3.00') && !/\bTRX \$/.test(legends.noTrx) &&
        legends.all === 'BTC $100.00, Base $8.00, Solana $25.00, TRON $4.00',
      JSON.stringify(legends))
    globalThis.fetch = realFetch
  }
  check('H8 a modal whose network was hidden (the automatic pick) closes for good instead of coming back when it shows again (BL42)',
    /if \(activeGone\) setActive\(null\)/.test(dash) && /'evmId' in active && activeEvmChain === undefined/.test(dash))
  const buy = await readFile(new URL('../src/components/BuyModal.tsx', import.meta.url), 'utf8')
  const receive = await readFile(new URL('../src/components/ReceiveModal.tsx', import.meta.url), 'utf8')
  check('H9 the Buy modal\'s delivery address is fixed when it opens, and a Ledger account is sent to verify THAT address on the device (BL43; review 2026-10-28)',
    /onBuy=\{\(\) => setActive\(\{ kind: 'buy', slot: s\.key, receive: receiveFor\(s\) \}\)\}/.test(dash) && /address=\{active\.receive\.address\}/.test(dash) &&
      /onVerifyOnDevice: \(\) => setActive\(\{ kind: 'receive', slot: activeSlot\.key, pinned: active\.receive \}\)/.test(dash) &&
      /pinned: active\.pinned/.test(dash) && /useState\(pinned \?\? accountState\?\.nextReceive \?\? null\)/.test(receive) && /Verify on Ledger/.test(buy))
}

console.log('--- I. what a store reviewer meets (review 2026-10-28) ---')
{
  const src = (f) => readFile(new URL(`../${f}`, import.meta.url), 'utf8')
  const shell = await src('src/Shell.tsx')
  check('I1 a brand-new wallet shows every network (it showed only Bitcoin and Base, hiding most of what the listing describes)',
    same(np.NEW_WALLET_SHOWN, np.REAL_NETWORKS) && np.NEW_WALLET_SHOWN.length === 9 &&
      /const \{ saveNetworkPrefs, NEW_WALLET_SHOWN \} = await import\('\.\/lib\/netprefs'\)\n\s*saveNetworkPrefs\(NEW_WALLET_SHOWN\)/.test(shell))
  const unused = Object.fromEntries(np.REAL_NETWORKS.map((id) => [id, 'unused']))
  check('I1b ...while a restored wallet that uses nothing still keeps just Bitcoin and Base', same(np.decideShown(unused), ['btc', 'base']))

  // Every Buy option the app can list, from every place that builds one.
  const onramp = await import('../src/lib/onramp.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const options = [
    ...Object.values(CHAINS).flatMap((c) => onramp.getBuyOptions(c, 'addr')),
    onramp.strikeOption('addr'), onramp.krakenOption('SOL', 'Solana', 'addr'), onramp.geminiOption('SOL', 'Solana', 'addr'),
  ]
  const referral = (o) => /invite|referral|[?&]ref=|proinvite/i.test(o.url)
  const refs = options.filter(referral)
  check('I2 every referral link is tagged "Invite link", says what a new account gets, and that the creator is rewarded (store affiliate policy)',
    refs.length >= 3 && refs.every((o) => o.tag === 'Invite link' && /bonus|fee-free/.test(o.blurb) && /creator gets/.test(o.blurb)),
    refs.filter((o) => !(o.tag === 'Invite link' && /bonus|fee-free/.test(o.blurb) && /creator gets/.test(o.blurb))).map((o) => o.name).join(', '))
  check('I2b ...and nothing else carries a tag or a referral-looking URL', options.filter((o) => !referral(o)).every((o) => o.tag === undefined))
  const inline = [await src('src/components/ChainCard.tsx'), await src('src/components/BuyModal.tsx')]
  check('I2c the two inline Strike mentions (empty Bitcoin card, practice Buy) carry the tag, the benefit and the reward too',
    inline.every((t) => /buy-option-tag">Invite link</.test(t) && /fee-free trades to start through this invite/.test(t) && /creator gets a\s+referral reward/.test(t)))
  const listing = await src('extension/store/description.txt')
  check('I3 the store description discloses the referral links: which, what a new account gets, that the developer is rewarded',
    /REFERRAL LINKS/.test(listing) && ['Strike', 'Kraken', 'Gemini'].every((n) => listing.includes(n)) && /developer receives a referral reward/.test(listing) && /sign-up offer/.test(listing))
  check('I4 the listing promises biometric unlock only where the device supports it', /Face ID or fingerprint unlock with a passkey, where your device supports it/.test(listing))
  // Yellow Argon (keyword spam), the store's 2026-10-28 rejection: the
  // summary listed eight tickers, and the description said "wallet" 15 times
  const manifestSrc = await src('extension/manifest.ts')
  const summary = /description:\s*'([^']*)'/.exec(manifestSrc)?.[1] ?? ''
  const tickerList = /\b[A-Z]{2,5}\b(?:,\s*(?:and\s+)?[A-Z]{2,5}\b|\s+and\s+[A-Z]{2,5}\b){2,}/
  check('I6 the store summary lists no tickers (it was rejected as keyword spam for "BTC, DOGE, LTC, USDC, ETH, BNB, SOL and TRX")',
    summary.length > 0 && summary.length <= 132 && !tickerList.test(summary) && tickerList.test('BTC, DOGE, LTC and SOL') && /lists tickers/.test(manifestSrc), summary)
  // Yellow Argon again, 2026-11-22: the 2.8.1 summary "A self-custody wallet
  // for Bitcoin, Dogecoin, Litecoin, Solana, TRON and USDC that …" was
  // rejected for the names alone. The title named three coins and wasn't cited.
  const coinWord = /\b(Bitcoin|Dogecoin|Litecoin|Ethereum|Base|Arbitrum|BNB|Solana|TRON|USDC|USDT|BTC|DOGE|LTC|ETH|SOL|TRX)\b/
  check('I6b ...and names no coin or network at all (the store rejected "Bitcoin, Dogecoin, Litecoin, Solana, TRON and USDC" there as keyword spam)',
    !coinWord.test(summary) && coinWord.test('A self-custody wallet for Bitcoin, Dogecoin, Litecoin, Solana, TRON and USDC') && /names a coin or network/.test(manifestSrc), summary)
  const prose = listing.replace(/https?:\/\/\S+/g, '').replace(/[a-z0-9.-]+\.(?:app|org)\b/g, '')
  const counts = Object.fromEntries(['wallet', 'kailah', 'crypto', 'bitcoin', 'dogecoin', 'litecoin', 'ethereum', 'solana', 'tron', 'usdc', 'usdt', 'swap', 'swaps', 'extension', 'networks', 'coins', 'app']
    .map((w) => [w, (prose.match(new RegExp(`\\b${w}\\b`, 'gi')) ?? []).length]))
  check('I7 ...and the description repeats no keyword more than five times, nor lists tickers (the store\'s keyword-spam rule)',
    Object.values(counts).every((n) => n <= 5) && !tickerList.test(prose), JSON.stringify(Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 3))))
  // Found 2026-11-22: after that rejection the listing named four networks
  // and never said "Dogecoin", and the title named no coin, so the store's
  // search showed the wallet for its own name only.
  const nine = ['Bitcoin', 'Dogecoin', 'Litecoin', 'Ethereum', 'Base', 'Arbitrum One', 'BNB Chain', 'Solana', 'TRON']
  const unnamed = nine.filter((n) => !new RegExp(`\\b${n}\\b`).test(listing))
  check('I8 the store description names all nine networks (it once left out Dogecoin, and the store\'s search showed the wallet for no coin)',
    unnamed.length === 0, unnamed.join(', '))
  // 2026-11-22, after the second keyword-spam rejection: the owner chose the
  // plain name over 2.8.1's "Kailah Wallet: Bitcoin, Dogecoin & Litecoin"
  // (which the reviewer hadn't cited) rather than risk a third.
  const title = /\bname:\s*'([^']*)'/.exec(manifestSrc)?.[1] ?? ''
  check('I9 the store title is the plain name, naming no coin (the owner\'s choice after two keyword-spam rejections), and the build refuses a coin there',
    title === 'Kailah Wallet' && !coinWord.test(title) && /name names a coin or network/.test(manifestSrc) && /at most 75 characters/.test(manifestSrc), title)
  // The title's two rules fail apart (audit 2026-12-16, docs-2). One message gave both and cited the
  // store, so a fork that renamed the build as TRADEMARK.md asks was told the store wants "Kailah
  // Wallet" and nudged to keep the name. The 75 characters are the store's; the name is this project's.
  const { assertPrivilegeSurface } = await import('../extension/manifest.ts')
  const refusal = (name) => {
    try {
      assertPrivilegeSurface({ manifest_version: 3, name, description: 'A wallet.', version: '1.0' })
      return ''
    } catch (e) {
      return e.message
    }
  }
  const tooLong = refusal(`Kailah Wallet ${'x'.repeat(62)}`) // 76 characters
  const renamed = refusal('Another Wallet')
  check('I9b the build gives the title\'s two rules apart: over 75 characters is the Chrome Web Store\'s limit and says so; a name that doesn\'t start with "Kailah Wallet" is refused by this project\'s own rule, in words that cite no store and send a fork to TRADEMARK.md',
    refusal('Kailah Wallet') === '' && /at most 75 characters \(Chrome Web Store limit\)/.test(tooLong) && !/Kailah Wallet/.test(tooLong) &&
      /must start with "Kailah Wallet"/.test(renamed) && /this project's own rule/.test(renamed) && /TRADEMARK\.md/.test(renamed) && !/store|75/i.test(renamed),
    `${tooLong} | ${renamed}`)
  const welcome = await src('src/components/Welcome.tsx')
  check('I5 the welcome screen names more than Bitcoin, Dogecoin and Litecoin', /Ethereum, Solana, TRON/.test(welcome) && !/Dogecoin &amp; Litecoin/.test(welcome))
}

console.log('--- J. a balance shown before its history is read (review 2026-10-30) ---')
{
  const evmS = { token: 5n, gas: 0n, others: [], txs: [], loading: false, error: null }
  const solS = { balance: 5n, usdcBalance: 0n, stakeAccounts: [], txs: [], loading: false, error: null }
  const tronS = { balance: 5n, usdtBalance: 0n, staked: 0n, activated: false, txs: [], loading: false, error: null }
  check('J1 while a history is still being read, a network decides nothing yet, funded or not',
    np.evmActivity({ ...evmS, historyPending: true }) === 'pending' && np.solActivity({ ...solS, historyPending: true }) === 'pending' && np.tronActivity({ ...tronS, historyPending: true }) === 'pending' &&
      np.evmActivity({ ...evmS, token: 0n, historyPending: true }) === 'pending')
  check('J1b ...so an empty one can\'t be hidden before its history answers, and it decides as before once it has',
    np.evmActivity({ ...evmS, token: 0n }) === 'unused' && np.evmActivity(evmS) === 'funded' && np.solActivity(solS) === 'funded' && np.tronActivity(tronS) === 'funded')

  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const refresh = (name, next) => app.slice(app.indexOf(`const refresh${name} = useCallback`), app.indexOf(next))
  const engines = [
    ['Evm', refresh('Evm', 'const refreshSol = useCallback'), 'lib.fetchEvmHistory('],
    ['Sol', refresh('Sol', 'const refreshTron = useCallback'), 'lib.fetchSolHistory('],
    ['Tron', refresh('Tron', 'const refreshAll'), 'lib.fetchTronHistory('],
  ]
  for (const [name, body, history] of engines) {
    check(`J2 ${name}: the balance is on the card before the history lookup is even asked`,
      body.includes('historyPending: true') && body.indexOf('historyPending: true') < body.indexOf(history), `${body.length} chars`)
    check(`J2b ${name}: a failed refresh doesn't leave a history "still being read", and the finished one replaces the state whole`,
      /loading: false,\s*historyPending: false,/.test(body) && !/\.\.\.s\[chain\.id\],\s*(?:token: b\.token, gas: b\.gas, others|balance,\s*usd[ct]Balance[^}]*?txs)/.test(body))
    check(`J3 ${name}: a lookup that failed, or that a poll replaced before it finished, is read again on the next poll`,
      /const unread = prev\.lookupFailed === true \|\| prev\.historyPending === true/.test(body) && /\|\| unread\) \{/.test(body))
    check(`J4 ${name}: a poll leaves a refresh under way alone, and a finished one frees it`,
      /if \(opts\?\.silent === true && !pollMayStart\(accountRefreshAtRef\.current\[chain\.id\], Date\.now\(\)\)\) return/.test(body) &&
        /\.finally\(\(\) => \{\s*if \(isCurrent\(\)\) delete accountRefreshAtRef\.current\[chain\.id\]/.test(body))
  }
  check('J4b locking forgets refreshes under way', /accountRefreshAtRef\.current = \{\}/.test(app))
  check('J3b a history with rows missing counts as a failed lookup', /othersRes\.status === 'rejected' \|\| txsRes\.value\.partial === true/.test(app))
  // The figure named is the one that is always read whole. The stake, USDC or
  // USDT may be what failed, and is then missing from the card with no other
  // word, so "your balance isn't affected" was untrue there. And never that the
  // balance is current: failed background checks say nothing, and the note stood
  // for hours over one that wasn't (reviews 2026-12-23).
  for (const [card, figure] of [['EvmCard', 'The balance above'], ['SolCard', 'The SOL balance above'], ['TronCard', 'The TRX balance above']]) {
    const src = withoutComments(await readFile(new URL(`../src/components/${card}.tsx`, import.meta.url), 'utf8'))
    const note = src.match(/\{lookupFailed === true && !loading && \(\s*<p className="zero-state" role="status">([\s\S]*?)<\/p>/)?.[1].replace(/\s+/g, ' ').trim()
    check(`J5 ${card} says when activity couldn't load, and that "${figure}" isn't affected: that figure alone, and never that it is current`,
      note === `Some activity couldn&rsquo;t load just now; the wallet will try again. ${figure} isn&rsquo;t affected.` && src.split('lookupFailed === true').length === 2)
  }
}

console.log('--- K. a practice address where it is handed out (audit 2026-12-16, r2journeys-1) ---')
{
  // Solana devnet and TRON Nile sign with the practice keys (coin type 1), so
  // their addresses are valid on the real networks too, where real mode never
  // reads them: SOL, USDC, TRX or USDT sent there by mistake shows nowhere in
  // this wallet. The screens that hand one out are rendered here, practice and
  // real, with made-up addresses (react-dom/server, every request refused).
  const realFetch = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('offline check') }
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { SOL_CHAINS } = await import('../src/lib/sol.ts')
  const { TRON_CHAINS } = await import('../src/lib/tron.ts')
  const load = async (name) => (await import(`../src/components/${name}.tsx`)).default
  const noop = () => {}
  const SOL_ADDR = 'MadeUpSo1anaAddress1111111111111111111111111'
  const TRON_ADDR = 'TMadeUpTronAddress11111111111111111'
  // the page's words, tags dropped (React writes &rsquo; as the character itself)
  const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
  const title = (html) => /<h2 class="modal-title"[^>]*>([^<]*)<\/h2>/.exec(html)?.[1] ?? 'no title'
  const warning = (network, coins) =>
    `Test coins only This isn’t your real ${network} address: ${coins} sent here on the real network won’t show in this wallet. Switch to Real for your real address.`
  const engines = [
    { network: 'Solana', coins: 'SOL or USDC', practice: SOL_CHAINS['sol-devnet'], real: SOL_CHAINS.sol, address: SOL_ADDR, receive: 'SolReceiveModal', buy: 'SolBuyModal', card: 'SolCard',
      titles: ['Receive test SOL', 'Receive SOL'],
      state: { balance: 0n, usdcBalance: 0n, stakeAccounts: [], txs: [], loading: false, error: null } },
    { network: 'TRON', coins: 'TRX or USDT', practice: TRON_CHAINS['tron-nile'], real: TRON_CHAINS.tron, address: TRON_ADDR, receive: 'TronReceiveModal', buy: 'TronBuyModal', card: 'TronCard',
      titles: ['Receive test TRX', 'Receive on TRON'],
      state: { balance: 0n, usdtBalance: 0n, staked: 0n, txs: [], loading: false, error: null } },
  ]
  for (const e of engines) {
    const said = warning(e.network, e.coins)
    // the warning, and before the address (and its QR code), never after it
    const warnsFirst = (html) => {
      const text = words(html)
      return text.includes(said) && text.indexOf(said) < text.indexOf(e.address)
    }
    const Receive = await load(e.receive)
    const receive = (chain) => renderToStaticMarkup(createElement(Receive, { chain, address: e.address, onClose: noop }))
    const practiceReceive = receive(e.practice)
    const realReceive = receive(e.real)
    check(`K1 ${e.network}: practice Receive is titled "${e.titles[0]}" and says, above the address and its QR code, that real coins sent there won't show in this wallet`,
      title(practiceReceive) === e.titles[0] && warnsFirst(practiceReceive) && practiceReceive.indexOf('Test coins only') < practiceReceive.indexOf('qr-frame'),
      `${title(practiceReceive)} | ${words(practiceReceive).slice(0, 160)}`)
    check(`K1b ${e.network}: ...while real Receive keeps "${e.titles[1]}" and no such warning`,
      title(realReceive) === e.titles[1] && !/Test coins only|test coins/i.test(words(realReceive)), title(realReceive))
    const Buy = await load(e.buy)
    const buy = (chain) => words(renderToStaticMarkup(createElement(Buy, { chain, address: e.address, onClose: noop })))
    check(`K2 ${e.network}: the practice Buy screen (Get coins) says the same above the address it hands out; the real one doesn't`,
      warnsFirst(buy(e.practice)) && !buy(e.real).includes('Test coins only'), buy(e.practice).slice(0, 160))
    const Card = await load(e.card)
    const card = (chain) => renderToStaticMarkup(createElement(Card, {
      chain, address: e.address, state: e.state, price: undefined, usdcPrice: undefined, usdtPrice: undefined, history: undefined,
      onRefresh: noop, onReceive: noop, onSend: noop, onBuy: noop, onSwap: noop, onStake: noop, onTxClick: noop,
    }))
    const row = (html) => /<div class="chain-address">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? ''
    const practiceRow = row(card(e.practice))
    const realRow = row(card(e.real))
    check(`K3 ${e.network}: the practice card's copy row is labelled a practice address, and its copy button says test coins only`,
      /<span class="chain-address-label text-tertiary">Practice address<\/span>/.test(practiceRow) && /aria-label="Copy practice address \(test coins only\)"/.test(practiceRow),
      practiceRow.slice(0, 200))
    check(`K3b ${e.network}: ...while the real card's row is as before`,
      !/Practice address|practice/i.test(realRow) && realRow.includes(`aria-label="Copy ${e.real.name} address"`), realRow.slice(0, 200))
  }
  globalThis.fetch = realFetch
}

console.log('--- L. a Ledger card\'s address row (audit 2026-12-16, r2journeys-8) ---')
{
  // The Ledger card's own empty state says to check the address on the device,
  // and Buy sends there first (BL43), yet its address row copied the address
  // in one tap, unchecked. The card is rendered here, a seed account's and a
  // Ledger account's (a made-up address; nothing is asked of any network).
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: ChainCard } = await import('../src/components/ChainCard.tsx')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const noop = () => {}
  const ADDR = 'bc1qmadeupledgeraddress'
  const card = (o) => renderToStaticMarkup(createElement(ChainCard, {
    chain: CHAINS.btc, account: { address: () => ({ address: ADDR }) }, state: { account: null, loading: false, error: null },
    price: undefined, priceHistory: [], onRefresh: noop, onReceive: noop, onSend: noop, onBuy: noop, onSelectTx: noop, ...o,
  }))
  const row = (html) => /<div class="chain-address">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? ''
  const ledger = row(card({ deviceLabel: 'Ledger' }))
  const seed = row(card({}))
  check('L1 a Ledger card\'s address row has no copy button: it offers "Verify", which opens Receive, where the device shows the address',
    ledger.includes(ADDR) && !/aria-label="Copy/.test(ledger) && /<button type="button" class="btn btn-ghost btn-small" aria-label="Verify this address on your Ledger">[\s\S]*Verify<\/button>/.test(ledger),
    ledger.slice(0, 240))
  check('L1b ...while a seed account\'s row still copies its address in one tap', /aria-label="Copy Bitcoin address"/.test(seed) && !/Verify/.test(seed), seed.slice(0, 240))
  const src = await readFile(new URL('../src/components/ChainCard.tsx', import.meta.url), 'utf8')
  check('L1c ...and "Verify" is wired to the card\'s Receive (ReceiveModal\'s "Verify on Ledger"), for a device account only',
    /\{deviceLabel === undefined \? \(\s*<CopyButton text=\{receiveAddr\}[^>]*\/>\s*\) : \([\s\S]*?<button[^>]*?onClick=\{onReceive\}[\s\S]*?Verify\s*<\/button>\s*\)\}/.test(src))
}

// ===========================================================================
// Two windows of the wallet open at once share the choice in storage. Each
// read it at unlock and wrote its own copy back on every toggle: a network
// shown in one window was hidden again by any toggle in the other, and from
// then on never scanned; an undecided window wrote its automatic pick over a
// choice the other window had made (audit 2026-12-16, r2storage-2). Window B
// is a second copy of the store and the module over the same storage
// (second-window.mjs); a window that hasn't re-read holds its old copy, as
// one whose storage event hasn't come yet does, or as App's state did.
console.log('--- M. two windows (audit 2026-12-16, r2storage-2) ---')
{
  const sec = await import('../src/lib/securestore.ts')
  const { secondWindow } = await import('./second-window.mjs')
  const B = await secondWindow(['src/lib/securestore.ts', 'src/lib/netprefs.ts'])
  const C = await secondWindow(['src/lib/securestore.ts', 'src/lib/netprefs.ts'])
  const [secB, npB] = [B['src/lib/securestore.ts'], B['src/lib/netprefs.ts']]
  const [secC, npC] = [C['src/lib/securestore.ts'], C['src/lib/netprefs.ts']]
  const shown = (prefs) => (prefs === null || prefs === undefined ? 'undecided' : prefs.shown.join(' '))
  // each change lands before the next one starts, as a person's would: two
  // windows writing in the same moment can still lose one of the two (open
  // by decision, SECURITY-REVIEW 9)
  const landed = async () => {
    await sec.securePersisted('netprefs')
    await secB.securePersisted('netprefs')
  }
  // what storage holds, read by a third window that writes nothing
  const onDisk = async () => {
    await landed()
    await secC.refreshSecure('netprefs')
    return shown(npC.loadNetworkPrefs())
  }
  /** both windows open on what storage holds now */
  const open = async () => {
    await landed()
    secB.lockSecureStore()
    await secB.unlockSecureStore(MN)
    await sec.refreshSecure('netprefs')
  }
  sec.clearSecureStore()
  await sec.unlockSecureStore(MN)
  await secC.unlockSecureStore(MN)
  np.saveNetworkPrefs(['btc', 'doge', 'base'])
  await open()
  check('M0 window B is a copy of the module with a store of its own, over the same storage, and both read Bitcoin, Dogecoin and Base',
    npB !== np && secB !== sec && shown(npB.loadNetworkPrefs()) === 'btc doge base' && shown(np.loadNetworkPrefs()) === 'btc doge base')

  await np.setNetworkShown('tron', true) // A shows TRON, to receive USDT
  await landed()
  const bHides = await npB.setNetworkShown('doge', false) // B, still holding the three, hides Dogecoin
  const k1 = await onDisk()
  check("M1 window A shows TRON, then window B, which never read that, hides Dogecoin: TRON stays shown (B's own copy would have hidden it again, and it was never scanned)",
    k1 === 'btc base tron' && shown(bHides) === 'btc base tron', k1)
  await np.setNetworkShown('base', false) // A, whose copy still shows Dogecoin, hides Base
  const k1b = await onDisk()
  check("M1b ...and A's next toggle, from a copy that still shows Dogecoin, doesn't show it again", k1b === 'btc tron', k1b)

  // an undecided window's automatic pick
  sec.clearSecureStore()
  await sec.unlockSecureStore(MN)
  await open() // both undecided
  await np.setNetworkShown('doge', false) // A hides Dogecoin by hand: the other eight stay shown
  await landed()
  const pick = await npB.decideNetworks(['btc', 'base', 'sol']) // B's first real scan has answered: its pick
  const k2 = await onDisk()
  const eight = 'btc ltc base ethereum arbitrum bnb sol tron'
  check("M2 an undecided window's automatic pick doesn't overwrite a choice another window made since it opened: that choice stands, and is the one handed back to take up",
    pick?.picked === false && shown(pick.prefs) === eight && k2 === eight, `${pick?.picked ? 'picked' : 'kept'}: ${k2}`)
  sec.clearSecureStore()
  await sec.unlockSecureStore(MN)
  const own = await np.decideNetworks(['btc', 'base', 'sol'])
  const k2b = await onDisk()
  check('M2b ...while with no choice stored, the pick is stored and said to be one', own?.picked === true && k2b === 'btc base sol' && shown(own.prefs) === k2b, k2b)
  sec.secureSet('netprefs', { v: 2, shown: ['btc'] })
  await landed()
  const unread = await np.decideNetworks(['btc', 'base'])
  const k2c = await onDisk()
  check("M2c ...and a choice this build can't read (a newer build's) is left as it is: nothing is picked over it, and the window stays undecided (every network shows)",
    unread?.picked === false && unread.prefs === null && k2c === 'undecided' && JSON.stringify(sec.secureGet('netprefs')) === '{"v":2,"shown":["btc"]}', k2c)

  // hearing of the other window's change
  np.saveNetworkPrefs(['btc', 'base'])
  await open()
  let heardB = 0
  const offB = npB.onNetworkPrefsChange(() => heardB++)
  await secB.refreshSecure('netprefs')
  const quiet = heardB
  await np.setNetworkShown('sol', true)
  await landed()
  await secB.refreshSecure('netprefs') // as B's storage event does
  check("M3 window B is told when a re-read brings in A's choice, and then reads it; a re-read that brings nothing new tells nothing",
    quiet === 0 && heardB === 1 && shown(npB.loadNetworkPrefs()) === 'btc base sol', `${quiet} then ${heardB}; B reads ${shown(npB.loadNetworkPrefs())}`)
  offB()

  // what writes nothing
  np.saveNetworkPrefs(['btc'])
  await landed()
  const last = await np.setNetworkShown('btc', false)
  const k4 = await onDisk()
  const late = np.setNetworkShown('doge', true)
  sec.lockSecureStore()
  const lateResult = await late
  const k4b = await onDisk()
  check('M4 hiding the last network shown writes nothing (one always stays shown), and a toggle started just before the wallet locked writes nothing; both say so (null)',
    last === null && k4 === 'btc' && lateResult === null && k4b === 'btc', `${shown(last)} / ${k4}; ${shown(lateResult)} / ${k4b}`)
  await sec.unlockSecureStore(MN)

  // App builds no choice of its own any more
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const fn = (name) => {
    const head = `const ${name} = useCallback`
    const start = app.indexOf(head)
    return start < 0 ? '' : app.slice(start, app.indexOf('useCallback', start + head.length))
  }
  const pickEffect = app.slice(app.indexOf('const pickedRef = useRef(false)'), app.indexOf('// Hardware accounts get their own effect'))
  check("M5 App writes the choice only through the fresh-read changes: a toggle through setNetworkShown, the automatic pick through decideNetworks, never saveNetworkPrefs or a list built from its own copy; it takes up another window's choice; and what appeared is measured against what this window was scanning",
    !/saveNetworkPrefs/.test(app) && !/netPrefsRef\.current\?\.shown|before\?\.shown \?\? REAL_NETWORKS/.test(app) &&
      /void setNetworkShown\(id, show\)\.then/.test(fn('handleSetNetworkShown')) &&
      /void decideNetworks\(shown\)\.then/.test(pickEffect) && !/saveNetworkPrefs|netPrefsRef\.current !== null/.test(pickEffect) &&
      /onNetworkPrefsChange\(\(\) => applyNetPrefs\(loadNetworkPrefs\(\)\)\)/.test(app) &&
      /const before = netPrefsRef\.current[\s\S]{0,400}const appeared = \(c: \{ id: string \}\) =>\s*!isNetworkShown\(before, c\.id\) && isNetworkShown\(prefs, c\.id\)/.test(fn('applyNetPrefs')))

  // After one write storage refused (quota full), a window never read the
  // choice again: a re-read kept its own copy of a name with no merge, so
  // it never heard of a network another window showed or hid, and its next
  // toggle that landed wrote its own copy back: a network shown there was
  // hidden again and never scanned, and a later build's network went (review
  // of round 2, 2026-12-16, r2rev-windows-2). It now re-reads and puts its
  // own unsaved toggles back on top (mergeNetworkPrefs, through
  // setSecureMerge), as the double-pay ledger and the contact book do.
  /** everything storage holds, read by the third window */
  const raw = async () => {
    await landed()
    await secC.refreshSecure('netprefs')
    return secC.secureGet('netprefs')
  }
  /** storage holds `choice` (none: undecided), and windows A and B have read it */
  const start = async (choice) => {
    sec.clearSecureStore()
    await sec.unlockSecureStore(MN)
    if (choice !== undefined) np.saveNetworkPrefs(choice)
    await open()
  }
  const realSet = globalThis.localStorage.setItem
  /** `act` in window A with the browser refusing every write, until A's refused write has settled */
  const refusing = async (act) => {
    globalThis.localStorage.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    try {
      const out = await act()
      return { out, stored: await sec.securePersisted('netprefs') }
    } finally {
      globalThis.localStorage.setItem = realSet
    }
  }
  /** A re-reads, as its storage event does; how many times it was told */
  const rereadA = async () => {
    let told = 0
    const off = np.onNetworkPrefsChange(() => told++)
    await sec.refreshSecure('netprefs')
    off()
    return told
  }

  await start(['btc', 'doge', 'base'])
  const aHides = await refusing(() => np.setNetworkShown('base', false)) // A hides Base; storage is full
  // meanwhile B, whose writes land, shows TRON and hides Dogecoin, and a
  // later build's window shows a network this build doesn't know
  await npB.setNetworkShown('tron', true)
  await npB.setNetworkShown('doge', false)
  await secB.securePersisted('netprefs')
  secB.secureSet('netprefs', { v: 1, shown: [...secB.secureGet('netprefs').shown, 'newnet'] })
  await secB.securePersisted('netprefs')
  const toldM6 = await rereadA()
  const m6 = shown(np.loadNetworkPrefs())
  check("M6 after a toggle storage refused, window A still hears of the choice B stored meanwhile, and reads it with its own toggle on top: B's TRON shown and Dogecoin hidden, A's Base hidden (A used to keep its own copy for good)",
    aHides.stored === false && shown(aHides.out) === 'btc doge' && toldM6 === 1 && m6 === 'btc tron', `${toldM6} told; A reads ${m6}`)
  const aShows = await np.setNetworkShown('sol', true) // storage has room again: A shows Solana
  const m6b = (await raw())?.shown?.join(' ')
  check("M6b ...and A's next toggle that lands keeps B's toggles, A's own unsaved one and the later build's network: TRON stays shown, Dogecoin and Base hidden (it used to write its own copy over them)",
    m6b === 'btc sol tron newnet' && shown(aShows) === 'btc sol tron' && (await onDisk()) === 'btc sol tron', m6b)

  // an automatic pick storage refused: decideNetworks stores one only while
  // storage holds no choice at all, so the merge never makes it an override
  // of a choice stored since (`eight`: Dogecoin hidden, as in M2)
  await start(undefined) // both windows undecided
  const aPicks = await refusing(() => np.decideNetworks(['btc', 'base', 'sol'])) // A's first real scan has answered; storage is full
  await sec.refreshSecure('netprefs') // a re-read while storage still holds no choice
  const pickKept = shown(np.loadNetworkPrefs())
  await npB.setNetworkShown('doge', false) // B's user hides Dogecoin by hand: the other eight stay shown
  await secB.securePersisted('netprefs')
  const toldM7 = await rereadA()
  const m7 = shown(np.loadNetworkPrefs())
  check("M7 an automatic pick storage refused stands in its window while storage holds no choice, and yields to a choice another window made by hand meanwhile: A takes up B's choice, never puts its pick over it",
    aPicks.out?.picked === true && aPicks.stored === false && pickKept === 'btc base sol' && toldM7 === 1 && m7 === eight, `kept ${pickKept}; then ${m7}`)
  await np.setNetworkShown('ltc', false) // storage has room again: A's user hides Litecoin
  const m7b = await onDisk()
  check("M7b ...and A's next toggle that lands is made on B's choice: every network B's user left shown stays shown, less the one A's user hid",
    m7b === 'btc base ethereum arbitrum bnb sol tron', m7b)
  await start(undefined)
  await refusing(() => np.decideNetworks(['btc', 'base', 'sol']))
  const bPicks = await npB.decideNetworks(['btc', 'base', 'tron']) // B's scan has answered too, and storage holds no choice
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m7c = shown(np.loadNetworkPrefs())
  check("M7c ...and to another window's automatic pick stored meanwhile: both windows end on the one pick storage holds",
    bPicks?.picked === true && m7c === 'btc base tron' && (await onDisk()) === 'btc base tron', m7c)

  // a choice this build can't read, and input it can't make sense of
  await start(['btc', 'base'])
  await refusing(() => np.setNetworkShown('sol', true))
  const newer = { v: 2, shown: ['btc', 'newnet'], order: ['newnet', 'btc'] }
  secB.secureSet('netprefs', newer) // a later build's window stores its choice in a version this build can't read
  await secB.securePersisted('netprefs')
  let rereadThrew = null
  try {
    await sec.refreshSecure('netprefs')
  } catch (e) {
    rereadThrew = e
  }
  const held = sec.secureGet('netprefs')
  const odd = [undefined, null, 7, 'btc', [], {}, { v: 1 }, { v: 1, shown: 'btc' }, { v: 1, shown: [null, 7, 'newnet'] }, { v: 1, shown: ['btc'] }, { v: 1, shown: ['btc', 'sol', 'newnet', 'newnet'] }, newer,
    { v: 1, shown: ['btc'], hand: 'doge' }, { v: 1, shown: ['btc', 'doge'], hand: [null, 'doge', 7, 'newnet', 'newnet'] }, { v: 1, shown: ['sol'], hand: { doge: 1 } }, { v: 2, shown: ['btc'], hand: ['btc'] }]
  let mergeThrew = null
  for (const b of odd) for (const m of odd) for (const f of odd) {
    try {
      np.mergeNetworkPrefs(b, m, f)
    } catch (e) {
      mergeThrew = e
    }
  }
  check("M8 a choice in a version this build can't read (a later build's) stays exactly as storage holds it in a window whose toggle storage refused, which reads it as undecided (every network shows); and the merge never throws, whatever the three copies hold, the networks set by hand included",
    rereadThrew === null && same(held, newer) && np.loadNetworkPrefs() === null && mergeThrew === null, `${rereadThrew ?? mergeThrew ?? ''} A holds ${JSON.stringify(held)}`)

  // one network always stays shown
  await start(['btc', 'doge'])
  await refusing(() => np.setNetworkShown('btc', false)) // A hides Bitcoin: Dogecoin is left
  await npB.setNetworkShown('doge', false) // B hides Dogecoin: Bitcoin is left
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m9 = shown(np.loadNetworkPrefs())
  check("M9 where A's unsaved toggle would hide the last network B's choice leaves shown, the stored choice stands, as setNetworkShown refuses to hide the last one",
    m9 === 'btc', m9)

  // While storage held no choice, A's automatic pick yields to a choice
  // stored since, and the networks A's user set by hand on it don't: each
  // toggle names its network as set by hand in the choice (A16), and the
  // merge goes by those marks (verification of r2rev-windows-2, 2026-12-16,
  // and the final verification of its repair, 2026-12-17; M12 to M14b).
  // Taken as one change with the pick, a network A's user showed by hand
  // after the pick had hidden it was hidden again by B's pick, and never
  // scanned.
  await start(undefined)
  await refusing(() => np.decideNetworks(['btc', 'base', 'sol'])) // A's first real scan has answered: its pick; storage is full
  await refusing(async () => {
    await np.setNetworkShown('doge', true) // A's user shows Dogecoin, which the pick hid, to receive some
    await np.setNetworkShown('sol', false) // and hides Solana, which it showed
  })
  const bPicksM10 = await npB.decideNetworks(['btc', 'base', 'sol', 'tron']) // B's scan has answered too, and storage holds no choice
  await secB.securePersisted('netprefs')
  const toldM10 = await rereadA()
  const m10 = shown(np.loadNetworkPrefs())
  check("M10 networks A's user showed or hid by hand after A's automatic pick (storage refused all three) keep A's choice when B's automatic pick lands, and the rest is as B picked: Dogecoin stays shown, Solana hidden, TRON shown (B's pick hid Dogecoin again, and it was never scanned)",
    bPicksM10?.picked === true && toldM10 === 1 && m10 === 'btc doge base tron', `${toldM10} told; A reads ${m10}`)
  await np.setNetworkShown('ltc', true) // storage has room again: A's user shows Litecoin
  const m10b = await onDisk()
  check("M10b ...and A's next toggle that lands stores B's pick with A's toggles on it", m10b === 'btc doge ltc base tron', m10b)
  await start(undefined)
  await refusing(() => np.setNetworkShown('doge', false)) // A's user hides Dogecoin on an undecided wallet; storage is full
  await npB.setNetworkShown('tron', false) // B's user hides TRON, and storage takes it
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m10c = shown(np.loadNetworkPrefs())
  check("M10c ...and so does a toggle A's user made on an undecided wallet, with no pick: B's choice comes in with A's hidden Dogecoin on it (B's choice stood whole over it, and Dogecoin showed again)",
    m10c === 'btc ltc base ethereum arbitrum bnb sol', m10c)

  // toggles of A's that cancel out are no change: what B changed stands
  await start(['btc', 'doge', 'base', 'tron'])
  await refusing(async () => {
    await np.setNetworkShown('doge', false) // A's user hides Dogecoin
    await np.setNetworkShown('doge', true) // and shows it again
  })
  await npB.setNetworkShown('tron', false) // B's user hides TRON
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m11A = shown(np.loadNetworkPrefs())
  await np.setNetworkShown('sol', true) // storage has room again
  const m11 = await onDisk()
  check("M11 toggles of A's that cancel out are no change: TRON, which B's user hid meanwhile, stays hidden in A and through A's next toggle that lands",
    m11A === 'btc doge base' && m11 === 'btc doge base sol', `A reads ${m11A}; storage ${m11}`)

  // a later build's network that its own window hid meanwhile
  sec.clearSecureStore()
  await sec.unlockSecureStore(MN)
  sec.secureSet('netprefs', { v: 1, shown: ['btc', 'base', 'newnet'] })
  await open()
  await refusing(() => np.setNetworkShown('sol', true))
  secB.secureSet('netprefs', { v: 1, shown: ['btc', 'base'] }) // the later build's window hides its own network
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  await np.setNetworkShown('tron', true) // storage has room again
  const m11b = (await raw())?.shown?.join(' ')
  check("M11b a network a later build added, which that build's window hid meanwhile, stays hidden through A's next toggle that lands: ids this build doesn't know are as storage has them now, never as A's copy or the copy A last saw had them",
    m11b === 'btc base sol tron', m11b)

  // a choice in a version this build can't read, then a window of this build stores one over it
  await start(['btc', 'doge', 'base'])
  await refusing(() => np.setNetworkShown('sol', true))
  secB.secureSet('netprefs', { v: 2, shown: ['btc', 'newnet'] }) // a later build's window stores its own version
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m11cFirst = shown(np.loadNetworkPrefs())
  await secB.refreshSecure('netprefs')
  await npB.setNetworkShown('doge', false) // B, of this build, reads that as undecided and hides Dogecoin: a choice it reads again
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m11cA = shown(np.loadNetworkPrefs())
  await np.setNetworkShown('tron', false) // storage has room again
  const m11c = await onDisk()
  check("M11c ...and once window B, of this build, stores a choice over that one, A takes it up and its next toggle that lands keeps it: Dogecoin stays hidden (were A to hold on to its copy of the later build's choice, it would never hear of B's, and would show Dogecoin again)",
    m11cFirst === 'undecided' && m11cA === eight && m11c === 'btc ltc base ethereum arbitrum bnb sol', `${m11cFirst}, then ${m11cA}; storage ${m11c}`)

  // a stored choice that names none of this build's networks
  await start(['btc'])
  await refusing(() => np.setNetworkShown('doge', true))
  secB.secureSet('netprefs', { v: 1, shown: ['newnet'] }) // a later build's window shows only its own network
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m11d = shown(np.loadNetworkPrefs())
  check("M11d a stored choice that names none of this build's networks (a later build's window showing only its own) is read by the merge as loadNetworkPrefs reads it, undecided: A shows every network and keeps the later build's, never only the one A toggled",
    m11d === 'btc doge ltc base ethereum arbitrum bnb sol tron' && sec.secureGet('netprefs')?.shown?.at(-1) === 'newnet', m11d)

  // While storage held no choice, each window's toggles were made on its
  // own automatic pick, or on undecided, so a network both windows' users
  // set by hand can't be measured against one copy. Each stored choice
  // names the networks set by hand (A16), and the merge goes by them: the
  // fresh copy's (they landed after A's toggles, which A makes on a fresh
  // read of storage), then A's, toggles that cancel out included, then the
  // fresh copy's pick (final verification of the repair of
  // r2rev-windows-2, 2026-12-17). Measured against A's pick, B's hand
  // choice read as a pick of B's, and A's toggles that cancelled out as no
  // change.
  await start(undefined)
  await refusing(async () => {
    await np.decideNetworks(['btc', 'base', 'sol']) // A's pick hides Dogecoin; storage is full
    await np.setNetworkShown('doge', true) // A's user shows Dogecoin by hand
  })
  await npB.setNetworkShown('doge', false) // then B's user, undecided there (every network shows), hides it by hand, and storage takes it
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m12A = shown(np.loadNetworkPrefs())
  await np.setNetworkShown('tron', false) // storage has room again: A's user hides TRON
  const m12 = await onDisk()
  const m12hand = (await raw())?.hand?.join(' ')
  await secB.refreshSecure('netprefs')
  check("M12 while storage held no choice, a network B's user hid by hand after A's user showed it by hand stays hidden, in A and through A's next toggle that lands, and in B (A's earlier show came back over it in both windows); the rest is as B's choice has it, and the choice stored names as set by hand what either window's did",
    m12A === eight && m12 === 'btc ltc base ethereum arbitrum bnb sol' && shown(npB.loadNetworkPrefs()) === m12 && m12hand === 'doge tron',
    `A reads ${m12A}; storage ${m12}, by hand ${m12hand}`)

  await start(undefined)
  await refusing(async () => {
    await np.decideNetworks(['btc', 'base', 'sol']) // A's pick shows Solana (A's lookup there couldn't tell)
    await np.setNetworkShown('sol', false) // A's user hides Solana by hand
    await np.setNetworkShown('sol', true) // and shows it again, to receive some
  })
  const bPicksM13 = await npB.decideNetworks(['btc', 'base']) // B's scan found Solana unused: B's pick hides it, and storage takes it
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m13A = shown(np.loadNetworkPrefs())
  await np.setNetworkShown('doge', true) // storage has room again
  const m13 = await onDisk()
  const m13hand = (await raw())?.hand?.join(' ')
  check("M13 ...and toggles of A's that cancel out are a hand choice too: Solana, which A's user hid and showed again, stays shown over B's automatic pick, in A and through A's next toggle that lands (B's pick hid it), and the choice stored still names it as set by hand",
    bPicksM13?.picked === true && m13A === 'btc base sol' && m13 === 'btc doge base sol' && m13hand === 'doge sol', `A reads ${m13A}; storage ${m13}, by hand ${m13hand}`)

  await start(undefined)
  await refusing(async () => {
    await np.decideNetworks(['btc', 'base', 'sol']) // A's pick shows Solana
    await np.setNetworkShown('btc', false) // A's user hides Bitcoin by hand
    await np.setNetworkShown('base', false) // and Base: Solana alone stays shown
  })
  await npB.decideNetworks(['btc', 'base']) // B's pick hides Solana, and storage takes it
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m14A = shown(np.loadNetworkPrefs())
  await np.setNetworkShown('tron', true) // storage has room again
  const m14 = await onDisk()
  check("M14 where A's hand choice on B's automatic pick would leave no network shown, A's copy goes over B's pick as well: Solana, the one network A's user left shown, stays shown, and Bitcoin and Base stay hidden, through A's next toggle that lands (B's pick replaced A's hand choice whole)",
    m14A === 'sol' && m14 === 'sol tron', `A reads ${m14A}; storage ${m14}`)

  await start(undefined)
  await refusing(async () => {
    await np.decideNetworks(['btc', 'base', 'sol'])
    await np.setNetworkShown('btc', false)
    await np.setNetworkShown('base', false) // A's user leaves Solana alone shown
    await npB.decideNetworks(['btc', 'base', 'sol']) // B's pick, which storage refuses too
  })
  await npB.setNetworkShown('sol', false) // B's user hides Solana by hand, and storage takes B's choice
  await secB.securePersisted('netprefs')
  await sec.refreshSecure('netprefs')
  const m14bA = shown(np.loadNetworkPrefs())
  check("M14b ...but where B's user hid by hand the one network A's user left shown, B's choice stands, as a stored choice does where A's toggle would leave none shown (M9)",
    m14bA === 'btc base', `A reads ${m14bA}`)
  sec.clearSecureStore()
  secB.lockSecureStore()
  secC.lockSecureStore()
}

console.log(failures === 0 ? '\nAll networks-shown checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
