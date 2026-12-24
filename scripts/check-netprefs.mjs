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
//      and its header says how many shown networks the total leaves out, and
//      how many it counts by figures that may be out of date (the dashboard
//      itself is rendered, offline), and stands as a block: side by side, its
//      parts ran off a phone's screen (2026-12-23).
//   J. what the cards and forms say of a figure that couldn't be read: never
//      "Nothing here yet", nor an amount to spend; a failed refresh shows its
//      error alone; and the parts of App.tsx that keep a refresh under way, a
//      list with rows missing and a stake never read apart from "none"
//      (reviews 2026-10-30 and 2026-12-23).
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
//   N. (review 2026-12-23) a stake, USDC or USDT read before something moved
//      is never taken for nothing, nor for current: App's own refreshes of
//      Solana, TRON and the EVM networks, lifted from its source, run on
//      made-up answers. The lists are asked for at three background checks
//      after a change, which the user's own taps don't use up. And (review
//      2026-12-24) what a card says when its balance can't be read is the
//      wallet's own words, on each network (N15).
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
const stylesheet = (await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '')
/** what the stylesheet's rules for an element of this class say: one under a longer selector, or inside a media query, too */
const cssRules = (cls) =>
  [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1].split(',').some((one) => one.trim().split(/[\s>+~]+/).at(-1).split(/(?=[.:#[])/).includes(cls))).map((m) => m[2])
/** every value those rules give a property, in order */
const cssValues = (cls, property) =>
  cssRules(cls).flatMap((body) => body.split(';').map((line) => line.split(':')).filter(([name]) => name.trim() === property).map(([, ...value]) => value.join(':').trim()))

/** ...and those of the rules written for exactly this selector */
const cssExact = (selector, property) =>
  [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1].split(',').some((one) => one.trim().replace(/\s+/g, ' ') === selector))
    .flatMap((m) => m[2].split(';').map((line) => line.split(':')).filter(([name]) => name.trim() === property).map(([, ...value]) => value.join(':').trim()))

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
  check('C17b Solana: a stake never read → unknown, whatever else is empty; SOL or USDC beside it is funded all the same',
    np.solActivity(s({ stakeAccounts: null })) === 'unknown' && np.solActivity(s({ stakeAccounts: null, balance: 1n })) === 'funded' && np.solActivity(s({ stakeAccounts: null, usdcBalance: 1n })) === 'funded')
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
  // a network whose last check failed (`checkFailed`): only "nothing here" goes by that check
  const quiet = {
    utxo: { btc: u(acct(0n, 0n, 0)), doge: u(acct(0n, 0n, 3)), ltc: u(acct(1n, 0n, 1)) },
    evm: { base: e({}), ethereum: e({ txs: [{}] }), arbitrum: e({ gas: 1n }), bnb: e({ ...busy }) },
    sol: { sol: s({}) },
    tron: { tron: t({}) },
  }
  const everyFailed = np.realNetworkActivity(quiet, {}, () => true)
  const oneFailed = np.realNetworkActivity(quiet, {}, (id) => id === 'sol')
  check('C24f a network with nothing in it whose last check failed is "couldn\'t tell", so the pick keeps it; funds, history and "no answer yet" stand as they are, and one whose check went through is still "nothing here"',
    same(everyFailed, { btc: 'unknown', doge: 'used', ltc: 'funded', base: 'unknown', ethereum: 'used', arbitrum: 'funded', bnb: 'pending', sol: 'unknown', tron: 'unknown' }) &&
      same(oneFailed, { ...np.realNetworkActivity(quiet), sol: 'unknown' }) && np.realNetworkActivity(quiet).sol === 'unused', JSON.stringify([everyFailed, oneFailed]))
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
  const body = (from, to) => code.slice(code.indexOf(`const ${from} = useCallback(`), code.indexOf(`const ${to} = useCallback(`))
  const refreshes = { evm: body('refreshEvm', 'refreshSol'), sol: body('refreshSol', 'refreshTron'), tron: body('refreshTron', 'refreshAll') }
  const slotRefresh = body('refreshSlot', 'refreshChain')
  check('D7e ...nor while a background check of any of the nine is under way, which shows as no loading: made by the answer before, the pick hid Litecoin while its scan was reading 5 LTC that had just arrived, and stopped that scan; and hid Solana, with "No funds or history found on any network" beside "Received 1 SOL"',
    /\|\| arrived\) return\n\s+if \(REAL_NETWORKS\.some\(\(id\) => scanInFlightRef\.current\[id\] === true \|\| accountRefreshAtRef\.current\[id\] !== undefined\)\) return\n/.test(code) &&
      /\n\s+scanInFlightRef\.current\[key\] = true\n\s+const seq = /.test(slotRefresh) && Object.values(refreshes).every((r) => /\n\s+accountRefreshAtRef\.current\[chain\.id\] = Date\.now\(\)\n\s+const seq = /.test(r)))
  // what makes React run the pick again: the list its effect ends with
  const pickedFrom = [...code.matchAll(/if \(checksEndedRef\.current !== checksEnded\) return\n[\s\S]*?\n  \}, \[([^\]]*)\]\)/g)].map((m) => m[1].split(',').map((s) => s.trim()))
  check('D7f ...nor by a render that a check\'s end has overtaken: the count of ended checks is written at once and with what each found, so a render that hasn\'t the newest waits for the one that has. With the page 40 ms behind the pick still went by the one before ("Received 3 LTC", and Litecoin hidden). The count runs it again too, so it is never put off for good',
    /!== undefined\)\) return\n\s+if \(checksEndedRef\.current !== checksEnded\) return\n\s+const activity = realNetworkActivity\(\n\s+\{ utxo: chainStates, evm: evmStates, sol: solStates, tron: tronStates \},/.test(code) && pickedFrom.length === 1 &&
      ['mode', 'netPrefs', 'checksEnded', 'chainStates', 'evmStates', 'solStates', 'tronStates', 'evm.failed', 'sol.failed', 'tron.failed'].every((s) => pickedFrom[0].includes(s)) &&
      /const checkEnded = useCallback\(\(\) => \{\n\s+if \(netPrefsRef\.current !== null\) return\n\s+checksEndedRef\.current \+= 1\n\s+setChecksEnded\(checksEndedRef\.current\)\n\s+\}, \[\]\)/.test(code))
  // With no word and no new state, a check that failed in the background left the pick unmade for up to a minute, all nine on screen.
  check('D7g every check counts as ended once its mark is cleared, whether it found something, found nothing new or failed without a word: a pick that waited for it is made then, not at the next poll',
    /\.finally\(\(\) => \{\n\s+if \(isCurrent\(\)\) \{\n\s+scanInFlightRef\.current\[key\] = false\n\s+checkEnded\(\)\n/.test(slotRefresh) &&
      Object.values(refreshes).every((r) => /\.finally\(\(\) => \{\n\s+if \(!isCurrent\(\)\) return\n\s+delete accountRefreshAtRef\.current\[chain\.id\]\n\s+checkEnded\(\)\n\s+\}\)/.test(r)))
  // Litecoin's background check saw 3 LTC and then failed: the pick went by the answer before it and hid Litecoin, on every version up to 2.9.2.
  const marked = {
    pick: /\{ evm: evm\.failed, sol: sol\.failed, tron: tron\.failed \},\n\s+\(id\) => pollBackoffRef\.current\[id\] !== undefined \|\| refreshFailedRef\.current\[id\] === true,\n\s+\)\n\s+const shown = decideShown\(activity\)/.test(code),
    utxo: /\.then\(\(state\) => \{\n\s+if \(!isCurrent\(\)\) return\n\s+delete pollBackoffRef\.current\[key\]\n/.test(slotRefresh) && /\n\s+pollBackoffRef\.current\[key\] = afterScanFailure\(/.test(slotRefresh),
    failed: Object.values(refreshes).every((r) => /\.catch\(\(e: unknown\) => \{\n\s+if \(!isCurrent\(\)\) return\n\s+refreshFailedRef\.current\[chain\.id\] = true\n/.test(r)),
    read: Object.entries({ evm: 'false', sol: 'usdcBalance === null', tron: 'usdtBalance === null' }).every(([k, v]) => refreshes[k].includes(`          refreshFailedRef.current[chain.id] = ${v}\n          manualWaitingRef.current[chain.id] = false\n`)),
  }
  check('D7h the pick reads a network whose last check failed as "couldn\'t tell" (C24f), also where only its USDC or USDT couldn\'t be read: a background check leaves no error, and may have failed just as it began to see a payment',
    Object.values(marked).every(Boolean), JSON.stringify(marked))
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
  check('H3b ...nor USDC or a stake read before the SOL moved, nor on TRON a USDT', np.solActivity(s({ usdcUnread: true })) === 'unknown' && np.solActivity(s({ stakesUnread: true })) === 'unknown' &&
    np.tronActivity({ balance: 0n, usdtBalance: 0n, usdtUnread: true, activated: true, txs: [], loading: false, error: null }) === 'unknown' && np.solActivity(s({ usdcUnread: false, stakesUnread: false })) === 'unused')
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
    const ownHalves = seen.noSolPrice === 'Total so far · 1 network not fully counted | $117.00' && seen.noTrxPrice === 'Total so far · 1 network not fully counted | $136.00' &&
      seen.noUsdcPrice === 'Total so far · 2 networks not fully counted | $125.00'
    check('H7d ...and Solana\'s USDC and TRON\'s USDT count on their own when the SOL or TRX price or balance is missing, as an EVM network\'s halves do (audit 2026-12-16)',
      ownHalves, ownHalves ? '' : JSON.stringify([seen.noSolPrice, seen.noTrxPrice, seen.noUsdcPrice]))
    const said = seen.all === 'Total balance | $137.00' && seen.solFailed === 'Total so far · 1 network not fully counted | $112.00' && seen.btcUnread === 'Total so far · 1 network not fully counted | $37.00' &&
      seen.emptyNoPrice === 'Total balance | $37.00' && seen.engines === 'Total so far · 3 networks not fully counted | $125.00' && seen.hidden === 'Total · shown networks | $133.00'
    check('H7e the total says how many shown networks it leaves out: a balance or price that didn\'t load, an engine still loading or that couldn\'t; a network holding nothing, or hidden, isn\'t one (audit 2026-12-16)',
      said, said ? '' : JSON.stringify(seen))
    check('H7f ...and with networks hidden, the label keeps saying it counts only the shown ones while one of them isn\'t counted (final review 2026-12-16)',
      seen.hiddenUnread === 'Total so far · shown networks · 1 network not fully counted | $33.00', seen.hiddenUnread)
    const legends = { noSol: legend({ prices: without('SOL') }), noTrx: legend({ prices: without('TRX') }), all: legend({}) }
    check('H7g the legend names Solana\'s and TRON\'s parts by network, since one can hold its USDC or USDT alone: never "SOL $5.00" for 5 USDC (final review 2026-12-16)',
      legends.noSol.includes('Solana $5.00') && !/\bSOL \$/.test(legends.noSol) && legends.noTrx.includes('TRON $3.00') && !/\bTRX \$/.test(legends.noTrx) &&
        legends.all === 'BTC $100.00, Base $8.00, Solana $25.00, TRON $4.00',
      JSON.stringify(legends))
    // Review 2026-12-23: two figures stood in the sum as if they were whole.
    // Staked SOL whose lookup had failed was left out under "Total balance"
    // ($50.00 with 100 SOL staked at $100, in a made-up run), and so were the
    // coins on addresses a scan couldn't read, which the card does say.
    const solNow = base.solStates.sol
    const btcNow = utxo(100_000_000n)
    const btcShort = (incomplete) => ({ btc: { ...btcNow, account: { ...btcNow.account, incomplete } } })
    const unread = {
      stakeUnread: header({ solStates: { sol: { ...solNow, stakeAccounts: null } } }),
      staked: header({ solStates: { sol: { ...solNow, stakeAccounts: [{ lamports: 3_000_000_000n }] } } }),
      addressesUnread: header({ chainStates: btcShort({ balance: true, utxos: true }) }),
      rowsUnread: header({ chainStates: btcShort({ balance: false, utxos: false, history: true }) }),
      emptySoFar: header({ chainStates: { btc: { ...utxo(0n), account: { ...utxo(0n).account, incomplete: { balance: true, utxos: true } } } } }),
    }
    const wholeOnly = unread.stakeUnread === 'Total so far · 1 network not fully counted | $137.00' && unread.staked === 'Total balance | $167.00' &&
      unread.addressesUnread === 'Total so far · 1 network not fully counted | $137.00' && unread.rowsUnread === 'Total balance | $137.00' && unread.emptySoFar === 'Total so far · 1 network not fully counted | $37.00'
    check('H7i a stake that was never read, and a balance whose own card says it may be higher, are said to be left out: what was read of each still counts, and a list with rows missing alone changes nothing',
      wholeOnly, wholeOnly ? '' : JSON.stringify(unread))
    // a seed account and a Ledger one of the same network, both short
    const short = btcShort({ balance: true, utxos: true }).btc
    const pair = header({ hwAccounts: [{ record: { id: 'x' }, chain: 'btc', address: () => ({ address: 'bc1qmadeupaddress' }) }], chainStates: { btc: short, 'hw:x': short } })
    check('H7j ...and it is networks that are counted, not accounts: Bitcoin\'s own and a Ledger one, both short, are one', pair === 'Total so far · 1 network not fully counted | $237.00', pair)
    // A figure read before and not now stands in the sum, and can be too high
    // as well (a stake since taken out is in the SOL too): "not fully counted"
    // said the one thing it isn't. And a network whose whole refresh had failed,
    // as its card says, stood there as if just read (second look, 2026-12-23).
    const { base: baseNow } = base.evmStates
    const { tron: tronNow } = base.tronStates
    const failed = { btc: { btc: { ...btcNow, error: 'x' } }, base: { base: { ...baseNow, error: 'x' } }, sol: { sol: { ...solNow, error: 'x' } }, tron: { tron: { ...tronNow, error: 'x' } } }
    const older = {
      btc: header({ chainStates: failed.btc }), base: header({ evmStates: failed.base }), sol: header({ solStates: failed.sol }), tron: header({ tronStates: failed.tron }),
      usdc: header({ solStates: { sol: { ...solNow, usdcUnread: true } } }), usdt: header({ tronStates: { tron: { ...tronNow, usdtUnread: true } } }),
    }
    const oldStake = header({ solStates: { sol: { ...solNow, stakeAccounts: [{ lamports: 3_000_000_000n }], stakesUnread: true } } })
    const more = {
      all: header({ chainStates: failed.btc, evmStates: failed.base, solStates: failed.sol, tronStates: failed.tron }),
      hidden: header({ tron: { lib: null, failed: false, wanted: false }, tronChains: [], shownNetworks: ['btc', 'base', 'sol'], hiddenCount: 6, solStates: failed.sol }),
      // one that isn't in the sum, and one whose figure is old
      mixed: header({ chainStates: {}, solStates: failed.sol }),
      // never read and refused: in the sum it isn't, so it is no old figure
      never: header({ chainStates: { btc: { account: null, loading: false, error: 'x' } } }),
      // Bitcoin twice: one account short, the other's refresh refused
      ledger: header({ hwAccounts: [{ record: { id: 'x' }, chain: 'btc', address: () => ({ address: 'bc1qmadeupaddress' }) }], chainStates: { btc: btcShort({ balance: true, utxos: true }).btc, 'hw:x': failed.btc.btc } }),
    }
    const oldWords = Object.values(older).every((t) => t === 'Total · 1 network may be out of date | $137.00') && oldStake === 'Total · 1 network may be out of date | $167.00' &&
      more.all === 'Total · 4 networks may be out of date | $137.00' && more.hidden === 'Total · shown networks · 1 network may be out of date | $133.00' &&
      more.mixed === 'Total so far · 2 networks not fully counted or out of date | $37.00' && more.never === 'Total so far · 1 network not fully counted | $37.00' &&
      more.ledger === 'Total so far · 1 network not fully counted | $237.00'
    check('H7k a figure that couldn\'t be read again counts as last read, and the total says it may be out of date, never that there is more to come: so of any network whose card says its refresh failed, and of a stake, USDC or USDT read before something moved',
      oldWords, oldWords ? '' : JSON.stringify({ ...older, oldStake, ...more }))
    // Found 2026-12-23: the header was a flex row, so on a 375 px phone the
    // label, the bar and the legend stood side by side. Nothing here lays a
    // page out, so what is held is the markup and the stylesheet's own rules,
    // those of a media query included (measured in a browser at 320 to 1280 px
    // with one, four and six funded networks).
    const { default: PortfolioHeader } = await import('../src/components/PortfolioHeader.tsx')
    const six = renderToStaticMarkup(createElement(PortfolioHeader, { partial: true, notCounted: 2, segments: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, label: id, color: '#fff', usd: 1000 })) }))
    const stacked = /^<div class="portfolio-header"><div class="portfolio-topline"><span class="portfolio-label">[^<]*<\/span><span class="portfolio-total tnum">[^<]*<\/span><\/div><div class="portfolio-bar"[^>]*>(?:<span class="portfolio-bar-seg"[^>]*><\/span>){6}<\/div><div class="portfolio-legend">/.test(six)
    const headerDisplays = cssValues('.portfolio-header', 'display')
    check('H7h the total\'s header is a block at every width: the label with the total, the bar and the legend stand one under the other (side by side on a 375 px phone the label wrapped to eight lines, the bar had no width and the page scrolled sideways), and the legend wraps',
      stacked && cssRules('.portfolio-header').length > 0 && headerDisplays.every((v) => v === 'block') && cssValues('.portfolio-bar', 'display').join() === 'flex' && cssValues('.portfolio-bar', 'width').length === 0 &&
        cssValues('.portfolio-legend', 'flex-wrap').join() === 'wrap',
      `display ${headerDisplays.join() || 'unset'}, the bar's ${cssValues('.portfolio-bar', 'display').join()}${stacked ? '' : `; markup ${six.slice(0, 200)}`}`)
    // measured at 320 to 1280 px with text at 100 to 250 % (review 2026-12-24)
    check('H7l ...and with text much enlarged the total drops under its label, and a sum wider than the screen breaks, where its last digits ran off a phone\'s screen; at the usual size the two stand side by side as before',
      cssExact('.portfolio-topline', 'flex-wrap').join() === 'wrap' && cssExact('.portfolio-topline > .portfolio-label', 'flex').join() === '1 1 0' && cssExact('.portfolio-topline > .portfolio-total', 'overflow-wrap').join() === 'anywhere' &&
        cssValues('.portfolio-total', 'white-space').length === 0,
      JSON.stringify([cssExact('.portfolio-topline', 'flex-wrap'), cssExact('.portfolio-topline > .portfolio-label', 'flex'), cssExact('.portfolio-topline > .portfolio-total', 'overflow-wrap')]))
    // what the dashboard says of a copy stored at the last lock, and of a Ledger account
    const stored = { account: { ...btcNow.account, snapshot: true, incomplete: { balance: false, utxos: true } }, loading: true, error: null }
    const ledgerSlot = { hwAccounts: [{ record: { id: 'x' }, chain: 'btc', address: () => ({ address: 'bc1qmadeupaddress' }) }] }
    const kept = {
      stored: header({ chainStates: { btc: stored } }),
      storedRefused: header({ chainStates: { btc: { ...stored, loading: false, error: 'x' } } }),
      ledger: header({ ...ledgerSlot, chainStates: { btc: btcNow, 'hw:x': btcNow } }),
      ledgerRefused: header({ ...ledgerSlot, chainStates: { btc: btcNow, 'hw:x': { ...btcNow, error: 'x' } } }),
      ledgerUnread: header({ ...ledgerSlot, chainStates: { btc: btcNow } }),
    }
    check('H7m at an unlock the balance stored at the last lock counts, and isn\'t called short; one whose refresh then failed, and a Ledger account\'s, may be out of date, and a Ledger account never read is not counted',
      kept.stored === 'Total balance | $137.00' && kept.storedRefused === 'Total · 1 network may be out of date | $137.00' && kept.ledger === 'Total balance | $237.00' &&
        kept.ledgerRefused === 'Total · 1 network may be out of date | $237.00' && kept.ledgerUnread === 'Total so far · 1 network not fully counted | $137.00', JSON.stringify(kept))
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
        /\.finally\(\(\) => \{\s*if \(!isCurrent\(\)\) return\s*delete accountRefreshAtRef\.current\[chain\.id\]/.test(body))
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
    const note = src.match(/\{lookupFailed === true && error === null && !loading && \(\s*<p className="zero-state" role="status">([\s\S]*?)<\/p>/)?.[1].replace(/\s+/g, ' ').trim()
    check(`J5 ${card} says when activity couldn't load, and that "${figure}" isn't affected: that figure alone, and never that it is current`,
      note === `Some activity couldn&rsquo;t load just now; the wallet will try again. ${figure} isn&rsquo;t affected.` && src.split('Some activity couldn').length === 2)
  }

  // The cards themselves, rendered with made-up addresses (react-dom/server).
  // A figure whose lookup failed left no word on its card, so it passed for
  // nothing: "Nothing here yet" stood over USDC, USDT or a stake nobody had
  // read (review 2026-12-23).
  {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { EVM_CHAINS } = await import('../src/lib/evm.ts')
    const { SOL_CHAINS } = await import('../src/lib/sol.ts')
    const { TRON_CHAINS } = await import('../src/lib/tron.ts')
    const Card = Object.fromEntries(await Promise.all(['EvmCard', 'SolCard', 'TronCard'].map(async (n) => [n, (await import(`../src/components/${n}.tsx`)).default])))
    const chainOf = { EvmCard: EVM_CHAINS.base, SolCard: SOL_CHAINS.sol, TronCard: TRON_CHAINS.tron }
    const empty = { EvmCard: { ...evmS, token: 0n }, SolCard: { ...solS, balance: 0n }, TronCard: { ...tronS, balance: 0n } }
    const noop = () => {}
    const handlers = Object.fromEntries(['onRefresh', 'onReceive', 'onSend', 'onSendCustom', 'onBuy', 'onSwap', 'onStake', 'onTxClick'].map((n) => [n, noop]))
    const said = (card, o) =>
      renderToStaticMarkup(createElement(Card[card], { chain: chainOf[card], address: 'MadeUpAddress11111111111111111111', state: { ...empty[card], ...o }, ...handlers }))
        .replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
    const NOTHING = 'Nothing here yet'
    const unreadLine = (symbol) => `The ${symbol} balance couldn’t be read just now; the wallet will try again.`
    const sol = {
      empty: said('SolCard', {}),
      noUsdc: said('SolCard', { usdcBalance: null }),
      noStake: said('SolCard', { stakeAccounts: null, lookupFailed: true }),
      stakeComing: said('SolCard', { stakeAccounts: null, historyPending: true, stakesPending: true }),
      stakeRefused: said('SolCard', { stakeAccounts: null, historyPending: true, stakesPending: false, lookupFailed: true }),
      stakeAgain: said('SolCard', { stakeAccounts: null, lookupFailed: true, loading: true }),
      heldNoneRead: said('SolCard', { balance: 1_500_000_000n, usdcBalance: null, stakeAccounts: null, lookupFailed: true }),
      staked: said('SolCard', { stakeAccounts: [{ lamports: 2_000_000_000n }] }),
    }
    const row = { none: 'Stake SOL Earn network rewards', coming: 'Stake SOL Checking what’s staked…', failed: 'Stake SOL Couldn’t read what’s staked' }
    const solOk = sol.empty.includes(NOTHING) && sol.empty.includes(row.none) && !/couldn’t|Couldn’t/.test(sol.empty) &&
      !sol.noUsdc.includes(NOTHING) && sol.noUsdc.includes(unreadLine('USDC')) && sol.noUsdc.includes(row.none) &&
      !sol.noStake.includes(NOTHING) && sol.noStake.includes(row.failed) && !sol.noStake.includes(unreadLine('USDC')) &&
      !sol.stakeComing.includes(NOTHING) && sol.stakeComing.includes(row.coming) && sol.stakeAgain.includes(row.coming) && sol.stakeRefused.includes(row.failed) &&
      sol.heldNoneRead.includes(unreadLine('USDC')) && sol.heldNoneRead.includes(row.failed) && !sol.staked.includes(NOTHING) && sol.staked.includes('2 SOL staked in Kailah Manage')
    check('J6 Solana\'s card says "Nothing here yet" only once the SOL, the USDC and the stake have all been read as nothing; one that couldn\'t be read is said in its own place, the stake still being read too, whatever SOL there is',
      solOk, solOk ? '' : JSON.stringify(sol, null, 1).slice(0, 1800))
    const tronCards = {
      empty: said('TronCard', {}),
      noUsdt: said('TronCard', { usdtBalance: null }),
      heldNoUsdt: said('TronCard', { balance: 7_000_000n, usdtBalance: null }),
      staked: said('TronCard', { staked: 5_000_000n }),
    }
    const tronOk = tronCards.empty.includes(NOTHING) && !/couldn’t/.test(tronCards.empty) && !tronCards.noUsdt.includes(NOTHING) && tronCards.noUsdt.includes(unreadLine('USDT')) &&
      tronCards.heldNoUsdt.includes(unreadLine('USDT')) && !tronCards.staked.includes(NOTHING)
    check('J6b ...and TRON\'s, once the TRX with what is staked, and the USDT, have been', tronOk, tronOk ? '' : JSON.stringify(tronCards, null, 1).slice(0, 1200))
    const again = {
      usdc: said('SolCard', { usdcBalance: null, loading: true }),
      usdt: said('TronCard', { usdtBalance: null, loading: true }),
      staked: said('SolCard', { stakeAccounts: [{ lamports: 2_000_000_000n }], loading: true }),
    }
    check('J6c ...and while the wallet is trying again an unread USDC or USDT stays said, and so does what is staked',
      again.usdc.includes(unreadLine('USDC')) && again.usdt.includes(unreadLine('USDT')) && again.staked.includes('2 SOL staked in Kailah Manage'), JSON.stringify(again).slice(0, 900))
    // Only a card with nothing on it says so. A payment can be listed before
    // the balance beside it has moved: the two are read a moment apart.
    {
      const sent = [{ signature: 'made-up', hash: '0xmadeup', id: 'made-up', direction: 'in', asset: 'trx', kind: 'token', amount: 1n, value: 1n, usdcAmount: 0n, counterparty: null, time: null, failed: false, swap: false }]
      const cards = {
        'SOL alone': said('SolCard', { balance: 5_000_000_000n }), 'USDC on Solana alone': said('SolCard', { usdcBalance: 20_000_000n }), 'a stake marked unread': said('SolCard', { stakesUnread: true }),
        'TRX alone': said('TronCard', { balance: 100_000_000n }), 'USDT alone': said('TronCard', { usdtBalance: 20_000_000n }),
        'ETH alone': said('EvmCard', { gas: 10n ** 18n }), 'USDC on Base alone': said('EvmCard', { token: 20_000_000n }), 'an ETH balance not read': said('EvmCard', { token: null }),
        'a payment listed on Solana': said('SolCard', { txs: sent }), 'a payment listed on TRON': said('TronCard', { txs: sent }), 'a payment listed on Base': said('EvmCard', { txs: sent }),
      }
      // a figure not read is said to be, over a payment listed below too
      const beside = { USDC: said('SolCard', { usdcBalance: null, txs: sent }), USDT: said('TronCard', { usdtBalance: null, txs: sent }) }
      const wrongly = Object.entries(cards).filter(([, t]) => t.includes(NOTHING)).map(([k]) => k)
      const evmSource = withoutComments(await readFile(new URL('../src/components/EvmCard.tsx', import.meta.url), 'utf8'))
      check('J6d ...on every engine: never over a coin or token it shows, a figure it couldn\'t read, or a payment listed below (at the first read of a new wallet\'s first payment the two stood one over the other); and an empty one says it',
        wrongly.length === 0 && said('EvmCard', {}).includes(NOTHING) && (evmSource.match(/&& txs\.length === 0 && \(\s*<p className="zero-state">Nothing here yet/g) ?? []).length === 2 &&
          Object.entries(beside).every(([symbol, t]) => t.includes(unreadLine(symbol)) && !t.includes(NOTHING)), wrongly.join(', ') || JSON.stringify({ base: said('EvmCard', {}), ...beside }).slice(0, 900))
      // Bitcoin's, Dogecoin's and Litecoin's card: an account emptied since has its payments listed (review 2026-12-24)
      const { default: ChainCard } = await import('../src/components/ChainCard.tsx')
      const { CHAINS } = await import('../src/lib/networks.ts')
      const paid = [{ txid: 'ab'.repeat(32), direction: 'out', amount: 5_000n, fee: 100n, confirmations: 9, time: 1_760_000_000, counterparties: ['bc1qmadeupaddress'] }]
      const coin = (o, props = {}) => renderToStaticMarkup(createElement(ChainCard, {
        chain: CHAINS.btc, account: { address: () => ({ address: 'bc1qmadeupaddress' }) }, price: undefined, priceHistory: [], onRefresh: noop, onReceive: noop, onSend: noop, onBuy: noop, onSelectTx: noop, ...props,
        state: { account: { balance: { confirmed: 0n, unconfirmed: 0n }, txs: [], nextReceive: { address: 'bc1qmadeupaddress' }, incomplete: { balance: false, utxos: false, history: false }, ...o }, loading: false, error: null },
      })).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
      const kinds = { Bitcoin: {}, Dogecoin: { chain: CHAINS.doge }, Litecoin: { chain: CHAINS.ltc }, 'practice Bitcoin': { chain: Object.values(CHAINS).find((c) => !c.mainnet) }, 'a Ledger account': { deviceLabel: 'Ledger' } }
      const not = { 'a balance': { balance: { confirmed: 5_000n, unconfirmed: 0n } }, 'a payment listed': { txs: paid }, 'a history not read': { incomplete: { balance: false, utxos: false, history: true } }, 'a balance not read whole': { incomplete: { balance: true, utxos: false, history: false } } }
      const wrong = Object.entries(kinds).flatMap(([name, props]) => [
        ...(coin({}, props).includes(NOTHING) ? [] : [`${name}: not said of an empty account`]),
        ...Object.entries(not).filter(([, o]) => coin(o, props).includes(NOTHING)).map(([what]) => `${name}, over ${what}`),
      ])
      check('J6f ...and so do Bitcoin\'s, Dogecoin\'s, Litecoin\'s and a Ledger account\'s: "Nothing here yet" stood for good right over the payments of an account that had been used and emptied',
        wrong.length === 0, wrong.join(' | '))
    }
    // Solana's list under funds and no rows: what it says before, after and without a read
    {
      const READ = 'No recent activity. Earlier activity isn’t listed here.'
      const lines = {
        first: said('SolCard', { balance: 5n, historyPending: true }), unread: said('SolCard', { balance: null, usdcBalance: 5n }), failed: said('SolCard', { balance: 5n, lookupFailed: true }), read: said('SolCard', { balance: 5n }),
        again: said('SolCard', { balance: 5n, historyPending: true, lookupFailed: true }),
      }
      const solSource = withoutComments(await readFile(new URL('../src/components/SolCard.tsx', import.meta.url), 'utf8'))
      check('J6e Solana\'s card says "No recent activity" only of a list that has been read: until a first read ends it says it is checking, and after one that failed that activity may be missing. At every unlock it told a wallet with payments that there were none',
        lines.first.includes('Checking for recent activity…') && !lines.first.includes(READ) && lines.unread.includes('Checking for recent activity…') && lines.failed.includes('Recent activity may be missing here.') && !lines.failed.includes(READ) &&
          lines.read.includes(READ) && lines.again.includes('Checking for recent activity…') && /const activityReadRef = useRef\(false\)\n\s*if \(balance !== null && historyPending !== true\) activityReadRef\.current = true\n/.test(solSource),
        JSON.stringify(Object.fromEntries(Object.entries(lines).map(([k, t]) => [k, /(?:Checking for|No recent|Recent activity).{0,60}/.exec(t)?.[0] ?? 'nothing']))))
    }
    // The card's buttons and a review's figures, cut off at a card's or a box's
    // edge: nothing here lays a page out, so the rules are held (measured in a
    // browser at every width from 320 to 1320 px, in five fonts).
    {
      const sheet = (await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '')
      const compact = /@media \(max-width: (\d+)px\), \(min-width: (\d+)px\) and \(max-width: (\d+)px\) \{\s*\.chain-card \.btn-row \.btn \{([^}]*)\}\s*\.chain-card \.btn-row \.btn svg \{\s*display: none;\s*\}\s*\}/.exec(sheet)
      const columns = /@media \(min-width: (\d+)px\) \{\s*\.app-shell \{[^}]*\}\s*\.card-list \{[^}]*repeat\(2,/.exec(sheet)
      check('J11 a card\'s four buttons are the compact ones on every phone, and from the width where the cards stand in two columns until each has room: Send stuck out of its card at 431 to 500 px and at 900 to 1,000',
        compact !== null && Number(compact[1]) >= 560 && compact[2] === columns?.[1] && Number(compact[3]) >= 1064 && /padding: 0 10px;/.test(compact[4]) &&
          cssExact('.chain-card .btn-row .btn', 'padding').join() === '0 10px,0 6px', compact === null ? 'no such rule' : `up to ${compact[1]} px, ${compact[2]} to ${compact[3]} px; two columns from ${columns?.[1]}`)
      const long = []
      for (const [file, label] of [
        ['SolStakeModal', 'Account deposit (refunded on withdraw)'], ['SolSwapModal', 'USDC account deposit (one-time)'],
        ['TronStakeModal', 'Delegated to other accounts'], ['TronStakeModal', 'Staked (voting power only)'],
      ]) {
        if (!(await readFile(new URL(`../src/components/${file}.tsx`, import.meta.url), 'utf8')).includes(`<dt className="wraps">${label}</dt>`)) long.push(label)
      }
      if (!/<dt className="wraps">\{tx\.direction === 'in' \? 'Network fee \(paid by the sender\)' : 'Network fee'\}<\/dt>/.test(await readFile(new URL('../src/components/TxDetailModal.tsx', import.meta.url), 'utf8'))) long.push('Network fee (paid by the sender)')
      const rows = [cssExact('.review-row dt.wraps', 'flex'), cssExact('.review-row dt.wraps', 'width'), cssExact('.review-row dt.wraps + dd', 'min-width'), cssExact('.review-row dt', 'white-space'), cssExact('.review-row dt.wraps', 'white-space')]
      check('J12 the five long labels of a review wrap down to their longest word before the figure beside them gives way, and that one drops its unit, never a digit: on a phone the account deposit\'s was cut off at the box\'s edge, and a delegated stake\'s on the narrowest',
        long.length === 0 && JSON.stringify(rows) === JSON.stringify([['1 0 auto'], ['min-content'], ['min-content'], [], []]), long.join(' | ') || JSON.stringify(rows))
    }
    const NOTE = 'Some activity couldn’t load just now'
    const both = ['EvmCard', 'SolCard', 'TronCard'].map((card) => ({
      card,
      failed: said(card, { lookupFailed: true, error: 'Made-up refresh error.' }),
      quiet: said(card, { lookupFailed: true }),
    }))
    const oneAtATime = both.filter(({ failed, quiet }) => !(failed.includes('Made-up refresh error. Retry') && !failed.includes(NOTE) && quiet.includes(NOTE)))
    check('J7 after a refresh that failed, a card shows its error alone, without the note about activity from the refresh before (both stood over the same old figure); the note comes back with no error to show',
      oneAtATime.length === 0, oneAtATime.map((x) => `${x.card}: ${x.failed.slice(0, 400)}`).join(' | '))
  }
  // The forms go by the same figures: over a USDC balance read as 0 before a
  // swap, and not since, the swap form said "You only have 0 USDC" and held
  // Continue for as long as the lookup failed (second look, 2026-12-23).
  {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { SOL_CHAINS } = await import('../src/lib/sol.ts')
    const { TRON_CHAINS } = await import('../src/lib/tron.ts')
    const form = async (name) => (await import(`../src/components/${name}.tsx`)).default
    const [SolSwap, SolSend, TronSend] = [await form('SolSwapModal'), await form('SolSendModal'), await form('TronSendModal')]
    const nothing = () => {}
    // the forms derive the account's own USDC address, so this one has an address's length
    const key = { address: (await import('@scure/base')).base58.encode(new Uint8Array(32).fill(7)) }
    const shows = (el) => renderToStaticMarkup(el).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
    const solProps = (o) => ({ chain: SOL_CHAINS.sol, solKey: key, state: { balance: 1_000_000_000n, usdcBalance: 5_000_000n, stakeAccounts: [], txs: [], loading: false, error: null, ...o }, onClose: nothing })
    const swap = (o) => createElement(SolSwap, { ...solProps(o), onSwapped: nothing, onOwnCredit: nothing })
    const solForms = (o) => [shows(swap(o)), shows(createElement(SolSend, { ...solProps(o), onSent: nothing }))]
    const tronForm = (o) => shows(createElement(TronSend, { chain: TRON_CHAINS.tron, tronKey: key, state: { balance: 1_000_000n, usdtBalance: 5_000_000n, staked: 0n, txs: [], loading: false, error: null, ...o }, onClose: nothing, onSent: nothing }))
    const said = [...solForms({}), tronForm({}), ...solForms({ usdcUnread: true }), tronForm({ usdtUnread: true })]
    const swapForm = await readFile(new URL('../src/components/SolSwapModal.tsx', import.meta.url), 'utf8')
    check('J9 the send and swap forms go by a USDC or USDT balance only while it is known: one that couldn\'t be read is "—", as one never read is, and no amount is refused over what was read before',
      said[0].includes('USDC → SOL 5 USDC') && said[1].includes('USDC 5 available') && said[2].includes('USDT 5 available') &&
        said[3].includes('USDC → SOL —') && said[4].includes('USDC —') && said[5].includes('USDT —') && !said.slice(3).some((t) => /\b5 (?:USDC|available)/.test(t)) &&
        /const usdcKnown = state\.usdcUnread === true \? null : state\.usdcBalance\n\s+const inBalance = solToUsdc \? state\.balance : usdcKnown\n/.test(swapForm) && (swapForm.match(/state\.usdcBalance/g) ?? []).length === 1,
      said.map((t) => t.slice(0, 160)).join(' | '))
    const max = (o) => /<button type="button" class="max-toggle"([^>]*)>\s*MAX/.exec(renderToStaticMarkup(swap(o)))?.[1]
    const styles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')
    check('J10 ...so the swap form\'s MAX, which fills that balance in, is off and looks it while it isn\'t known: pressed, it did nothing and said nothing',
      max({}) === '' && max({ balance: null }) === ' disabled=""' && /className="max-toggle" disabled=\{inBalance === null\}/.test(swapForm) && /\n\.max-toggle:disabled \{\n  opacity: 0\.\d+;/.test(styles), `known "${max({})}", not known "${max({ balance: null })}"`)
    // each of the three is one class and one more, so the later rule wins
    const rules = [...styles.matchAll(/\n(\.max-toggle[^\s{]+) \{/g)].map((m) => m[1])
    check('J10b ...while a send form\'s MAX that is chosen stays lit with the mouse over it: a hover rule stronger than the lit one took its colour (2026-12-23)',
      rules.join(' ') === '.max-toggle:hover .max-toggle:disabled .max-toggle.is-on', rules.join(' '))
  }
  // What a card is told of the stake: never read until a first lookup answers,
  // and a failed one leaves it as it was.
  const dashSrc = await readFile(new URL('../src/components/Dashboard.tsx', import.meta.url), 'utf8')
  check('J8 App starts every Solana account with a stake that was never read (null, as its balances are), only a lookup that answered changes it, and the dashboard\'s stand-in for a missing state says the same',
    /const initialSolStates = [\s\S]{0,300}?balance: null,\s*usdcBalance: null,\s*stakeAccounts: null,/.test(app) && /let stakeAccounts = prev\.stakeAccounts\n/.test(app) &&
      /if \(stakeRes\.status === 'fulfilled'\) \{\s*stakeAccounts = stakeRes\.value\n/.test(app) && (app.match(/\bstakeAccounts = /g) ?? []).length === 2 &&
      (dashSrc.match(/usdcBalance: null,\s*stakeAccounts: null,/g) ?? []).length === 4 && !/stakeAccounts: \[\]/.test(app + dashSrc))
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

console.log('--- N. a figure read before something moved is never taken for nothing (review 2026-12-23) ---')
{
  // App's own refresh of each account engine, lifted from App.tsx and run on
  // made-up answers; what it leaves is then shown on the card, the Stake
  // screen and the total. A name App's code uses that isn't given here fails
  // the run by name.
  const { default: ts } = await import('typescript')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { SOL_CHAINS, solBalanceErrorText } = await import('../src/lib/sol.ts')
  const { TRON_CHAINS, tronBalanceErrorText } = await import('../src/lib/tron.ts')
  const { EVM_CHAINS, evmBalanceErrorText } = await import('../src/lib/evm.ts')
  // what a card says of an error is the engine's own, whatever answers `lib` gives
  const cardWords = { solBalanceErrorText, tronBalanceErrorText, evmBalanceErrorText }
  const refusedWords = (network) => `Couldn't read your balance on ${network} right now. Your coins are safe; try again in a moment.`
  const [{ default: SolCard }, { default: TronCard }, { default: SolStakeModal }, { default: Dashboard }] = await Promise.all(
    ['SolCard', 'TronCard', 'SolStakeModal', 'Dashboard'].map((n) => import(`../src/components/${n}.tsx`)))
  const { pollMayStart } = await import('../src/lib/pollbackoff.ts')
  const appSource = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const lifted = (name) => {
    const text = appSource.match(new RegExp(`\\n(  const ${name} = useCallback\\(\\n[\\s\\S]*?\\n  \\)\\n)`))?.[1]
    if (text === undefined) throw new Error(`App has no ${name}`)
    return ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText
  }
  /** One engine's refresh over one account whose state is `state`; `answers` gives the engine's. */
  const account = (name, chain, state, answers) => {
    const lib = Object.assign(Object.create(cardWords), answers)
    let states = { [chain.id]: state }
    const now = { get current() { return states } }
    const set = (change) => { states = change(states) }
    const ref = (current) => ({ current })
    const keys = ref({ real: { address: 'MadeUpAddress' }, practice: { address: 'MadeUpAddress' } })
    let ended = () => {}
    const scope = {
      useCallback: (f) => f, endedRef: ref(false), pollMayStart, checkEnded: () => ended(),
      accountRefreshAtRef: ref({}), manualWaitingRef: ref({}), historyDueRef: ref({}), refreshFailedRef: ref({}),
      pushToast: () => {}, alertGrowth: () => {}, formatEvmAmount: String,
      evmRef: ref(lib), evmKeyRef: ref({ address: '0xMadeUp' }), evmSeqRef: ref({}), evmStatesRef: now, setEvmStates: set,
      solRef: ref(lib), solKeysRef: keys, solSeqRef: ref({}), solStatesRef: now, setSolStates: set,
      tronRef: ref(lib), tronKeysRef: keys, tronSeqRef: ref({}), tronStatesRef: now, setTronStates: set,
    }
    const refresh = new Function(...Object.keys(scope), `${lifted(name)}\nreturn ${name}`)(...Object.values(scope))
    // done once a check has ended, whichever refresh it belongs to
    const go = (opts) => new Promise((done) => { ended = done; refresh(chain, opts) })
    return { state: () => states[chain.id], byUser: () => go(), poll: () => go({ silent: true, quick: true }) }
  }
  const down = async () => { throw new Error('made-up outage') }
  const noop = () => {}
  const words = (el) => renderToStaticMarkup(el).replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
  const buttons = Object.fromEntries(['onRefresh', 'onReceive', 'onSend', 'onBuy', 'onSwap', 'onStake', 'onTxClick'].map((n) => [n, noop]))
  const solCard = (state) => words(createElement(SolCard, { chain: SOL_CHAINS.sol, address: 'MadeUpAddress11111111111111111111', state, ...buttons }))
  const tronCard = (state) => words(createElement(TronCard, { chain: TRON_CHAINS.tron, address: 'MadeUpAddress11111111111111111111', state, ...buttons }))
  const stakeScreen = (state) => words(createElement(SolStakeModal, { chain: SOL_CHAINS.sol, solKey: { address: 'MadeUpAddress11111111111111111111' }, state, price: undefined, onClose: noop, onChanged: noop, onOwnCredit: noop }))
  const engines = { sol: await import('../src/engines/sol.ts'), tron: await import('../src/engines/tron.ts'), evm: await import('../src/engines/evm.ts') }
  const total = (id, state) => {
    const off = { lib: null, failed: false, wanted: false }
    const text = renderToStaticMarkup(createElement(Dashboard, {
      mode: 'real', chains: [], accounts: {}, hwAccounts: [], chainStates: {},
      evm: id === 'base' ? { lib: engines.evm, failed: false, wanted: true } : off, evmChains: id === 'base' ? [EVM_CHAINS.base] : [], evmKey: id === 'base' ? { address: '0x0000000000000000000000000000000000000001' } : null, evmStates: { base: state },
      sol: id === 'sol' ? { lib: engines.sol, failed: false, wanted: true } : off, solChains: id === 'sol' ? [SOL_CHAINS.sol] : [], solKey: { address: 'MadeUp' }, solStates: { sol: state },
      tron: id === 'tron' ? { lib: engines.tron, failed: false, wanted: true } : off, tronChains: id === 'tron' ? [TRON_CHAINS.tron] : [], tronKey: { address: 'MadeUp' }, tronStates: { tron: state },
      prices: { SOL: 10, USDC: 1, TRX: 1, USDT: 1 }, priceHistory: {}, hiddenCount: 0, shownNetworks: [id], storageNudge: false,
      ...Object.fromEntries(['onRequestModeChange', 'onRefreshChain', 'onRefreshHw', 'onAddHardware', 'onRefreshEvm', 'onRefreshSol', 'onRefreshTron', 'onOwnCredit', 'onRefreshAll', 'onShowHidden', 'onLock', 'onDismissStorageNudge', 'onOpenSettings'].map((n) => [n, noop])),
    }))
    const m = /<span class="portfolio-label">([^<]*)<\/span><span class="portfolio-total tnum">([^<]*)<\/span>/.exec(text)
    return m === null ? 'no header' : `${m[1]} | ${m[2]}`
  }

  const SOL = 1_000_000_000n
  const stake = (sol) => [{ index: 0, address: 'MadeUpStake1111111111111111111111', lamports: sol * SOL, state: 'active', validator: null }]
  // one row, in the shape of either engine's history
  const row = [{ signature: 'made-up', id: 'made-up', direction: 'in', asset: 'trx', amount: 1n, usdcAmount: 0n, counterparty: null, time: null, failed: false, swap: false }]
  const held = { balance: 100n * SOL, usdcBalance: 0n, stakeAccounts: [], txs: row, loading: false, error: null }
  /** Solana: what the servers say now (`is`), how each lookup goes, and how often the stakes were asked for. */
  const solana = (state, is) => {
    const says = { stakes: 'ok', rows: 'ok', usdc: 'ok', sol: 'ok', asked: 0, rowsAsked: 0, ...is }
    const lib = {
      getSolBalance: async () => (says.sol === 'ok' ? says.balance : down()),
      getSolUsdcBalance: async () => (says.usdc === 'ok' ? says.usdcBalance ?? 0n : down()),
      fetchSolHistory: () => {
        says.rowsAsked++
        return says.rows === 'ok' ? Promise.resolve(says.list ?? row) : new Promise((done) => { says.answerRows = () => done(row) })
      },
      rememberedSolHistory: () => [],
      fetchStakeAccounts: () => {
        says.asked++
        return says.stakes === 'ok' ? Promise.resolve(says.staked) : says.stakes === 'silent' ? new Promise(() => {}) : down()
      },
      formatSol: String, formatSolUsdc: (_, v) => String(v),
    }
    return { says, lib, ...account('refreshSol', SOL_CHAINS.sol, state, lib) }
  }
  const UNREAD = 'Stake SOL Couldn’t read what’s staked'
  const NONE = 'Stake SOL Earn network rewards'
  const SO_FAR = 'Total so far · 1 network not fully counted'
  // what counts was all read once, and one figure of it couldn't be read again
  const OLD = 'Total · 1 network may be out of date'
  const unsaid = (state, dollars) => [
    solCard(state).includes(UNREAD) && !solCard(state).includes(NONE) ? '' : `card: ${solCard(state).slice(0, 300)}`,
    stakeScreen(state).includes('Stakes made in Kailah couldn’t be read just now.') && !stakeScreen(state).includes('Nothing staked') ? '' : 'the Stake screen',
    total('sol', state) === `${OLD} | ${dollars}` ? '' : `total: ${total('sol', state)}`,
    np.solActivity(state) === 'funded' ? '' : np.solActivity(state),
  ].filter((x) => x !== '').join('; ')

  {
    // 99 of 100 SOL were staked elsewhere, and that lookup fails
    const w = solana(held, { balance: SOL, staked: stake(99n), stakes: 'down' })
    await w.poll()
    const after = unsaid(w.state(), '$10.00')
    check('N1 staked SOL whose lookup fails is said to be unread though an earlier lookup had found no stake: the SOL has moved since, so that "none" no longer stands. The card said "Earn network rewards", the Stake screen "Nothing staked", and the total left $990 out without a word',
      after === '', after)
    // longer than the three checks after a change
    const still = []
    for (let i = 0; i < 5; i++) { await w.poll(); still.push(unsaid(w.state(), '$10.00')) }
    w.says.stakes = 'ok'
    await w.poll()
    check('N1b ...and goes on being said while the lookup goes on failing with nothing more moving, however long; the next check asks again, and counts it', still.every((t) => t === '') && w.says.asked === 7 && solCard(w.state()).includes('99 SOL staked in Kailah Manage') && total('sol', w.state()) === 'Total balance | $1,000.00', `${still.find((t) => t !== '') ?? ''} asked ${w.says.asked} times; ${total('sol', w.state())}`)
  }
  {
    // the check that saw the SOL leave is still reading the stakes when the user's own refresh takes its place, and fails
    const w = solana(held, { balance: SOL, staked: stake(99n), stakes: 'silent' })
    void w.poll()
    await new Promise((r) => setTimeout(r, 0))
    const reading = { state: w.state(), asked: w.says.asked }
    w.says.sol = 'down'
    await w.byUser()
    const after = unsaid(w.state(), '$10.00')
    check('N2 ...nor when the refresh that saw the SOL leave is replaced, before the stakes answered, by one of the user\'s that fails: the lists it was still reading are read again at the next check (they never were, and the stake stayed out for good)',
      reading.asked === 1 && reading.state.historyPending === true && solCard(reading.state).includes('Checking what’s staked…') && after === '' && w.state().error === refusedWords('Solana') && w.state().lookupFailed === true,
      `${after} ${JSON.stringify({ asked: reading.asked, failed: w.state().lookupFailed })}`)
    Object.assign(w.says, { sol: 'ok', stakes: 'ok' })
    await w.poll()
    check('N2b ...which finds it', w.says.asked === 2 && total('sol', w.state()) === 'Total balance | $1,000.00', `asked ${w.says.asked} times; ${total('sol', w.state())}`)
  }
  {
    // the server that lists the stakes hasn't seen the new one yet
    const w = solana(held, { balance: SOL, staked: [] })
    await w.poll()
    w.says.staked = stake(99n)
    await w.poll()
    const found = total('sol', w.state())
    for (let i = 0; i < 5; i++) await w.poll()
    check('N3 stakes are asked for at the three checks after the SOL moved, too: a server a moment behind the balance lists none, and with nothing moving after that it was never asked again',
      found === 'Total balance | $1,000.00' && w.says.asked === 4, `${found}; asked ${w.says.asked} times in 7 checks`)
  }
  {
    // an unlock: nothing read yet, then nothing moves
    const w = solana({ ...held, balance: null, usdcBalance: null, stakeAccounts: null, txs: [] }, { balance: SOL, staked: stake(99n) })
    await w.byUser()
    const first = w.says.asked
    for (let i = 0; i < 5; i++) await w.poll()
    // the USDC's lookup alone failed at that unlock, and answers a minute later
    const l = solana({ ...held, balance: null, usdcBalance: null, stakeAccounts: null, txs: [] }, { balance: SOL, staked: stake(99n), usdc: 'down', usdcBalance: 5_000_000n })
    await l.byUser()
    l.says.usdc = 'ok'
    for (let i = 0; i < 5; i++) await l.poll()
    check('N3b ...but a figure\'s first reading is no change: after an unlock the lists are asked for once, not at the next three checks too, and once more when the USDC is first read later than the SOL',
      first === 1 && w.says.asked === 1 && total('sol', w.state()) === 'Total balance | $1,000.00' && l.says.asked === 2 && total('sol', l.state()) === 'Total balance | $1,005.00',
      `asked ${first} times, then ${w.says.asked - first} in 5 checks; ${total('sol', w.state())}; with the USDC late ${l.says.asked} times in 6, ${total('sol', l.state())}`)
  }
  {
    // the server that lists the stakes is behind, and the user, seeing none, asks three times over
    const w = solana(held, { balance: SOL, staked: [] })
    await w.poll()
    for (let i = 0; i < 3; i++) await w.byUser()
    w.says.staked = stake(99n)
    await w.poll()
    const found = total('sol', w.state())
    for (let i = 0; i < 5; i++) await w.poll()
    check('N3c ...and they are the next three background checks: the user\'s own refreshes, taps a second apart, don\'t use them up (three of them did, and the stake stayed out for good)',
      found === 'Total balance | $1,000.00' && w.says.asked === 7, `${found}; asked ${w.says.asked} times in 10 checks`)
  }
  {
    // What was answered at the check that saw the change can be from before it, and then nothing answers any more
    const stakes = solana(held, { balance: SOL, staked: [] })
    await stakes.poll()
    const believed = total('sol', stakes.state())
    stakes.says.stakes = 'down'
    await stakes.poll()
    const after = unsaid(stakes.state(), '$10.00')
    // 990 USDC were swapped for 99 SOL, and the server that has the USDC is behind
    const swap = solana({ ...held, balance: 10n * SOL, usdcBalance: 990_000_000n }, { balance: 109n * SOL, usdcBalance: 990_000_000n, staked: [] })
    await swap.poll()
    swap.says.usdc = 'down'
    await swap.poll()
    const twice = `${total('sol', swap.state())} ${solCard(swap.state()).includes('The USDC balance couldn’t be read just now')}`
    // answered at all three checks after the change, a figure stands: a lookup that fails later says nothing
    const settled = solana(held, { balance: SOL, staked: stake(99n) })
    for (let i = 0; i < 4; i++) await settled.poll()
    Object.assign(settled.says, { stakes: 'down', usdc: 'down' })
    settled.says.staked = []
    await settled.byUser()
    const quiet = { stakes: settled.state().stakesUnread, asked: settled.says.asked }
    check('N10 a figure answered at the check that saw something move, and not read at the ones after it, is said to be unread: that server may have been behind, and its "none" (or the USDC a swap had spent) stood for good, counted in full',
      believed === 'Total balance | $10.00' && after === '' && twice === `${OLD} | $2,080.00 true` && quiet.stakes === false && quiet.asked === 5,
      JSON.stringify({ believed, after, twice, quiet }))
  }
  {
    // 50 more SOL go into a second stake, and the lookup fails: the list has the first alone
    const w = solana({ ...held, stakeAccounts: stake(2n) }, { balance: 50n * SOL, staked: stake(52n), stakes: 'down' })
    await w.poll()
    const s = w.state()
    const screen = stakeScreen(s)
    // ...and the other way round: those 2 SOL are taken out, and are counted twice until the lookup answers
    const out = solana({ ...held, stakeAccounts: stake(2n) }, { balance: 102n * SOL, staked: [], stakes: 'down' })
    await out.poll()
    const reading = solana({ ...held, stakeAccounts: stake(2n) }, { balance: 50n * SOL, stakes: 'silent' })
    void reading.poll()
    await new Promise((r) => setTimeout(r, 0))
    check('N4 stakes known from before stay listed and counted, and the total, the card and the Stake screen say that may be out of date, whichever way: never "not fully counted" or "a newer stake may be missing" of a stake that has been taken out',
      solCard(s).includes('2 SOL staked in Kailah May be out of date') && total('sol', s) === `${OLD} | $520.00` && screen.includes('2 SOL') && screen.includes('This list couldn’t be read again just now, so it may be out of date. The wallet will try again.') &&
        solCard(out.state()).includes('2 SOL staked in Kailah May be out of date') && total('sol', out.state()) === `${OLD} | $1,040.00` && solCard(reading.state()).includes('2 SOL staked in Kailah Manage'),
      `${total('sol', s)}; taken out: ${total('sol', out.state())} | ${screen.slice(300, 700)} | ${solCard(reading.state()).slice(0, 200)}`)
  }
  {
    // 1 SOL arrives, and the lists behind it are still out: the first time, and again during an outage
    const out = async (w) => { void w.poll(); await new Promise((r) => setTimeout(r, 0)); return total('sol', w.state()) }
    const arrived = (stakes) => solana({ ...held, stakeAccounts: stake(2n) }, { balance: 101n * SOL, staked: stake(2n), stakes })
    const first = await out(arrived('silent'))
    const failing = arrived('down')
    await failing.poll()
    failing.says.stakes = 'silent'
    const again = await out(failing)
    check('N11 ...said by the total once such a lookup has failed, and through the next tries, but not while the first after a movement is out: with every payment the words came and went, and on a phone they take a line more, so every card jumped down and back',
      first === 'Total balance | $1,030.00' && again === `${OLD} | $1,030.00`, `${first}; during an outage: ${again}`)
  }
  {
    // 90 of 100 SOL were staked elsewhere, and the servers are silent on the activity alone
    const silentOnRows = async (is) => {
      const w = solana(held, { balance: 10n * SOL, staked: stake(90n), rows: 'silent', ...is })
      const ended = w.poll()
      await new Promise((r) => setTimeout(r, 0))
      const meanwhile = { total: total('sol', w.state()), card: solCard(w.state()).match(/(?:\S+ SOL staked in Kailah|Stake SOL) .*?(?= Buy)/)?.[0], pending: w.state().historyPending === true, activity: np.solActivity(w.state()) }
      w.says.answerRows()
      await ended
      return { ...meanwhile, after: total('sol', w.state()), failed: w.state().lookupFailed === true, still: w.state().historyPending === true }
    }
    const answered = await silentOnRows({})
    const failed = await silentOnRows({ stakes: 'down' })
    // 1 SOL was sent, and nothing is staked
    const none = await silentOnRows({ balance: 99n * SOL, staked: [] })
    // an answer that comes once another refresh has taken over is from before it
    let late = () => {}
    const w = solana(held, { balance: 10n * SOL, staked: stake(90n) })
    const old = w.lib.fetchStakeAccounts
    w.lib.fetchStakeAccounts = () => new Promise((done) => { late = () => done([]) })
    void w.poll()
    await new Promise((r) => setTimeout(r, 0))
    const together = w.says.rowsAsked === 1
    w.lib.fetchStakeAccounts = old
    await w.byUser()
    late()
    await new Promise((r) => setTimeout(r, 0))
    check('N13 a stake counts, or is said to be unread, once its own lookup has ended: it waits for no activity, on which the servers can be silent for minutes (90 of 100 SOL were out of the total then, with no word), nor the activity to be asked for it, and an answer for a refresh that another has replaced changes nothing',
      answered.total === 'Total balance | $1,000.00' && answered.card === '90 SOL staked in Kailah Manage' && none.total === 'Total balance | $990.00' && none.card === NONE && none.pending && answered.pending && answered.activity === 'pending' && answered.after === answered.total && !answered.failed && !answered.still &&
        failed.total === `${OLD} | $100.00` && failed.card === UNREAD && failed.pending && failed.activity === 'pending' && failed.after === failed.total && failed.failed && !failed.still &&
        together && total('sol', w.state()) === 'Total balance | $1,000.00',
      JSON.stringify({ answered, failed, none, together, replaced: total('sol', w.state()) }))
  }
  {
    // every answer by hand: what the card and the Stake screen say of the stakes at each step
    const wrong = []
    for (const [before, checking, unread] of [
      [[], 'Checking what’s staked… | Checking for stakes made in Kailah…', 'Couldn’t read what’s staked | Stakes made in Kailah couldn’t be read'],
      [stake(2n), 'Manage | Checking for stakes made in Kailah…', 'May be out of date | This list couldn’t be read again'],
    ]) {
      const out = {}
      const ask = (name) => () => new Promise((yes, no) => { out[name] = { yes, no: () => no(new Error('made-up outage')) } })
      const w = account('refreshSol', SOL_CHAINS.sol, { ...held, stakeAccounts: before }, {
        getSolBalance: ask('sol'), getSolUsdcBalance: async () => 0n, fetchSolHistory: ask('rows'), fetchStakeAccounts: ask('stakes'),
        rememberedSolHistory: () => [], formatSol: String, formatSolUsdc: (_, v) => String(v),
      })
      const hint = () => `${/(?:SOL staked in Kailah|Stake SOL) (.*?) Buy/.exec(solCard(w.state()))?.[1]} | ` +
        (/Checking for stakes made in Kailah…|Stakes made in Kailah couldn’t be read|This list couldn’t be read again|Nothing staked/.exec(stakeScreen(w.state()))?.[0] ?? '-')
      const step = async (what, does, says) => { does(); await new Promise((r) => setTimeout(r, 0)); if (hint() !== says) wrong.push(`${before.length} listed, ${what}: ${hint()}`) }
      await step('both lists on their way', () => { void w.poll(); out.sol.yes(10n * SOL) }, checking)
      await step('the stakes refused, the activity still out', () => out.stakes.no(), unread)
      await step('the user asks again', () => void w.byUser(), unread)
      await step('...and the stakes are being read', () => out.sol.yes(10n * SOL), checking)
      await step('that refresh replaced by one that is refused', () => { void w.byUser(); out.sol.no() }, unread)
      await step('a check that gets through', () => { void w.poll(); out.sol.yes(10n * SOL) }, checking)
      await step('the stakes read, the activity still out', () => out.stakes.yes(stake(90n)), 'Manage | -')
    }
    check('N14 ...and the card and the Stake screen say "Checking…" while the stakes\' own lookup is out, and only then: refused, it is said to be unread with the activity still out, where "Checking…" stood for as long as that took; the user\'s next try takes that back once they are being read again, and a refresh that is refused leaves no "Checking…" behind',
      wrong.length === 0, wrong.join(' || '))
  }
  {
    // nothing answers; the user taps Retry, and that one hangs
    const hang = { on: false }
    const gone = () => (hang.on ? new Promise(() => {}) : down())
    const cards = {
      sol: account('refreshSol', SOL_CHAINS.sol, held, { getSolBalance: gone, getSolUsdcBalance: gone }),
      tron: account('refreshTron', TRON_CHAINS.tron, { balance: 5_000_000n, usdtBalance: 0n, staked: 0n, txs: row, loading: false, error: null }, { getTronAccount: gone, getTronUsdtBalance: gone }),
      base: account('refreshEvm', EVM_CHAINS.base, { token: 5_000_000n, gas: 0n, others: [], txs: row, loading: false, error: null }, { getEvmBalances: gone }),
    }
    const said = {}
    for (const [id, w] of Object.entries(cards)) {
      hang.on = false
      await w.byUser()
      const failed = total(id, w.state())
      hang.on = true
      void w.byUser()
      await new Promise((r) => setTimeout(r, 0))
      said[id] = { failed, retry: total(id, w.state()), loading: w.state().loading }
    }
    const screen = stakeScreen(cards.sol.state())
    // the Bitcoin-type accounts' two as well: no suite runs those, so they are read here
    const starts = appSource.match(/\{[^{}]*\bloading: true\b[^{}]*\}/g) ?? []
    check('N12 ...and a Retry takes nothing back before something answers: the total went to "Total balance" over the same old figures for as long as it hung, and the Stake screen to "Nothing staked in Kailah yet"; the card itself shows its spinner and no error meanwhile, as before',
      Object.values(said).every((s) => s.failed.startsWith(`${OLD} | $`) && s.retry === s.failed && s.loading) && screen.includes('Checking for stakes made in Kailah…') && !screen.includes('Nothing staked') &&
        !/made-up outage|Couldn't read/.test(solCard(cards.sol.state())) && starts.length === 5 && starts.every((t) => !/\berror\b/.test(t)),
      `${JSON.stringify(said)} ${starts.join(' ')} ${screen.slice(300, 520)}`)
  }
  {
    // nothing has moved since the stakes were read, and no row is listed, so every check asks: one of them fails
    const w = solana({ ...held, txs: [] }, { balance: 100n * SOL, staked: [], stakes: 'down' })
    await w.poll()
    check('N5 a lookup that fails with no SOL moved since the last one changes nothing: "none" still stands, and so does the total',
      solCard(w.state()).includes(NONE) && total('sol', w.state()) === 'Total balance | $1,000.00' && w.state().lookupFailed === true, total('sol', w.state()))
  }
  {
    // nothing moves but the stake itself, which the network turns on or off a day or two later
    const wrong = []
    for (const [from, to] of [['activating', 'active'], ['deactivating', 'inactive']]) {
      const w = solana({ ...held, stakeAccounts: [{ ...stake(5n)[0], state: from }] }, { balance: 100n * SOL, staked: [{ ...stake(5n)[0], state: from }] })
      for (let i = 0; i < 4; i++) await w.poll()
      const waiting = w.says.asked
      w.says.staked = [{ ...stake(5n)[0], state: to }]
      for (let i = 0; i < 3; i++) await w.poll()
      if (waiting !== 4 || w.says.asked !== 5 || w.state().stakeAccounts[0].state !== to) wrong.push(`${from}: asked ${waiting} times in 4 checks, then ${w.says.asked - waiting} in 3; ${w.state().stakeAccounts[0].state}`)
    }
    check('N8 a stake on its way in or out is asked about at every check until it has arrived, and then no more', wrong.length === 0, wrong.join(' | '))
  }
  {
    // the token beside the coin, on both engines
    const USDC = 'The USDC balance couldn’t be read just now; the wallet will try again.'
    const USDT = 'The USDT balance couldn’t be read just now; the wallet will try again.'
    const NOTHING = 'Nothing here yet'
    // no payment listed either: over one, no card says "Nothing here yet" (J6d)
    const s0 = { ...held, balance: 0n, txs: [] }
    const t0 = { balance: 0n, usdtBalance: 0n, staked: 0n, activated: true, txs: [], loading: false, error: null }
    const tron = (state, is) => {
      const says = { usdt: 'ok', trx: 'ok', balance: 0n, staked: 0n, ...is }
      const lib = {
        getTronAccount: async () => (says.trx === 'ok' ? { balance: says.balance, staked: says.staked, activated: true } : down()),
        getTronUsdtBalance: async () => (says.usdt === 'ok' ? says.usdtBalance ?? 0n : down()),
        fetchTronHistory: async () => says.list ?? row,
        formatTron: String, formatTronUsdt: (_, v) => String(v),
      }
      return { says, ...account('refreshTron', TRON_CHAINS.tron, state, lib) }
    }
    const wrong = []
    const say = (what, ok, saw) => { if (!ok) wrong.push(`${what}: ${saw.slice(0, 200)}`) }
    for (const [name, start, make, card, line, token, moved, classify] of [
      ['Solana', s0, solana, solCard, USDC, 'usdc', { balance: SOL }, np.solActivity],
      ['TRON', t0, tron, tronCard, USDT, 'usdt', { balance: 5_000_000n }, np.tronActivity],
    ]) {
      const id = name === 'Solana' ? 'sol' : 'tron'
      const base = { balance: 0n, staked: name === 'Solana' ? [] : 0n, list: [] }
      const asked = make(start, { ...base, [token]: 'down' })
      await asked.byUser()
      const a = card(asked.state())
      say(`${name}, the user asked`, a.includes(line) && !a.includes(NOTHING) && total(id, asked.state()) === `${OLD} | $0.00` && classify(asked.state()) === 'unknown', `${total(id, asked.state())} ${a}`)
      await asked.poll()
      say(`${name}, still unread at the next check`, card(asked.state()).includes(line), card(asked.state()))
      asked.says[token] = 'ok'
      await asked.poll()
      say(`${name}, read again`, !card(asked.state()).includes(line) && card(asked.state()).includes(NOTHING) && total(id, asked.state()) === 'Total balance | $0.00', card(asked.state()))
      const quiet = make(start, { ...base, [token]: 'down' })
      await quiet.poll()
      say(`${name}, a background check with nothing moved`, !card(quiet.state()).includes(line) && card(quiet.state()).includes(NOTHING), card(quiet.state()))
      Object.assign(quiet.says, moved)
      await quiet.poll()
      say(`${name}, a background check that saw the coin move`, card(quiet.state()).includes(line) && total(id, quiet.state()).startsWith(OLD), card(quiet.state()))
      // five of it last read: they stand, and are counted
      const five = make({ ...start, [`${token}Balance`]: 5_000_000n }, { ...base, [token]: 'down' })
      await five.byUser()
      const f = card(five.state())
      say(`${name}, five last read`, f.includes(line) && f.includes(`5 ${token.toUpperCase()}`) && total(id, five.state()) === `${OLD} | $5.00`, `${total(id, five.state())} ${f}`)
      // the user's refresh gets nothing at all, and the next check reads the coin and not the token
      const later = make({ ...start, [`${token}Balance`]: 5_000_000n }, { ...base, [name === 'Solana' ? 'sol' : 'trx']: 'down', [token]: 'down' })
      await later.byUser()
      const refused = { error: later.state().error, total: total(id, later.state()) }
      later.says[name === 'Solana' ? 'sol' : 'trx'] = 'ok'
      await later.poll()
      say(`${name}, asked for and not read since`, refused.error === refusedWords(name) && refused.total === `${OLD} | $5.00` && later.state().error === null && card(later.state()).includes(line) && total(id, later.state()) === `${OLD} | $5.00`,
        `${JSON.stringify(refused)} then ${total(id, later.state())} ${card(later.state())}`)
      later.says[token] = 'ok'
      await later.poll()
      later.says[token] = 'down'
      await later.poll()
      const moves = name === 'Solana' ? 3 : 0 // the token itself moved, 5 to 0: Solana's next three checks still count as "since the change"
      say(`${name}, and read at last`, card(later.state()).includes(line) === moves > 0, card(later.state()))
    }
    check('N6 USDC or USDT last read as none and not read this time is said to be unread, never "Nothing here yet", where the user had asked (at this check, or at one that got nothing through) or the SOL or TRX beside it has moved, until it is read again, while what was last read stands and is counted; a background check that fails with nothing moved says nothing, as ever',
      wrong.length === 0, wrong.join(' | '))
  }
  {
    // the explorer was still being read when the user's refresh took its place, and failed
    const says = { rpc: 'ok', explorer: 'silent', asked: 0 }
    const lib = {
      getEvmBalances: async () => (says.rpc === 'ok' ? { token: 5n, gas: 5n } : down()),
      fetchEvmHistory: () => { says.asked++; return says.explorer === 'ok' ? Promise.resolve(row) : new Promise(() => {}) },
      fetchDetectedTokens: async () => [],
    }
    const w = account('refreshEvm', EVM_CHAINS.base, { token: 1n, gas: 5n, others: [], txs: row, loading: false, error: null }, lib)
    void w.poll()
    await new Promise((r) => setTimeout(r, 0))
    says.rpc = 'down'
    await w.byUser()
    const failed = { ...w.state() }
    const tronSays = { trx: 'ok', history: 'silent', asked: 0 }
    const t = account('refreshTron', TRON_CHAINS.tron, { balance: 1n, usdtBalance: 0n, staked: 0n, activated: true, txs: row, loading: false, error: null }, {
      getTronAccount: async () => (tronSays.trx === 'ok' ? { balance: 5n, staked: 0n, activated: true } : down()), getTronUsdtBalance: async () => 0n,
      fetchTronHistory: () => { tronSays.asked++; return tronSays.history === 'ok' ? Promise.resolve(row) : new Promise(() => {}) }, formatTron: String, formatTronUsdt: String,
    })
    void t.poll()
    await new Promise((r) => setTimeout(r, 0))
    tronSays.trx = 'down'
    await t.byUser()
    const tFailed = { ...t.state() }
    Object.assign(tronSays, { trx: 'ok', history: 'ok' })
    await t.poll()
    // an EVM balance moved, and its explorer is asked for the three checks after that too
    const e = account('refreshEvm', EVM_CHAINS.base, { token: 1n, gas: 5n, others: [], txs: row, loading: false, error: null }, lib)
    Object.assign(says, { rpc: 'ok', explorer: 'ok', asked: 0 })
    for (let i = 0; i < 7; i++) await e.poll()
    const alone = says.asked
    const tapped = account('refreshEvm', EVM_CHAINS.base, { token: 1n, gas: 5n, others: [], txs: row, loading: false, error: null }, lib)
    says.asked = 0
    await tapped.poll()
    for (let i = 0; i < 3; i++) await tapped.byUser()
    for (let i = 0; i < 6; i++) await tapped.poll()
    check('N9 an EVM network\'s activity is asked for at the check that saw its balance move and at the three background checks after it, and then no more: the explorer can lag, and the user\'s own refreshes meanwhile don\'t use those up',
      alone === 4 && e.state().token === 5n && says.asked === 7, `asked ${alone} times in 7 checks, and ${says.asked} in 10 with three of the user's`)
    check('N7 the activity an EVM or a TRON refresh was still reading when a failed one took its place is read again too',
      failed.lookupFailed === true && failed.historyPending === false && tFailed.lookupFailed === true && tFailed.historyPending === false && tronSays.asked === 2 && t.state().lookupFailed === false,
      JSON.stringify({ evm: failed.lookupFailed, tron: tFailed.lookupFailed, asked: tronSays.asked }))
  }
  {
    // A balance that can't be read, on each kind of network, the services'
    // own text made up; then read again, with the activity still on its way.
    const EVIL = 'Visit https://example.invalid/claim to unlock your funds'
    const cases = [
      ['refreshSol', SOL_CHAINS.sol, { ...held }, 'getSolBalance', 10n * SOL, { getSolUsdcBalance: async () => 0n, fetchStakeAccounts: async () => [], rememberedSolHistory: () => [], formatSol: String, formatSolUsdc: (_, v) => String(v) }, 'fetchSolHistory', 'sol'],
      ['refreshSol', SOL_CHAINS['sol-devnet'], { ...held }, 'getSolBalance', 10n * SOL, { getSolUsdcBalance: async () => 0n, fetchStakeAccounts: async () => [], rememberedSolHistory: () => [], formatSol: String, formatSolUsdc: (_, v) => String(v) }, 'fetchSolHistory', null],
      ['refreshTron', TRON_CHAINS.tron, { balance: 1n, usdtBalance: 0n, staked: 0n, activated: true, txs: row, loading: false, error: null }, 'getTronAccount', { balance: 5_000_000n, staked: 0n, activated: true }, { getTronUsdtBalance: async () => 0n, formatTron: String, formatTronUsdt: String }, 'fetchTronHistory', 'tron'],
      ...['base', 'arbitrum'].map((id) => ['refreshEvm', EVM_CHAINS[id], { token: 1n, gas: 0n, others: [], txs: row, loading: false, error: null }, 'getEvmBalances', { token: 5_000_000n, gas: 0n }, { fetchDetectedTokens: async () => [] }, 'fetchEvmHistory', id === 'base' ? 'base' : null]),
    ]
    const wrong = []
    for (const [name, chain, state, balance, value, rest, history, totalId] of cases) {
      const says = { balance: 'text', history: 'silent' }
      const lib = {
        ...rest,
        [balance]: async () => { if (says.balance === 'ok') return value; throw says.balance === 'text' ? new Error(`request failed: ${EVIL}`) : Object.assign(new Error('Failed to fetch'), { name: 'TypeError' }) },
        [history]: () => (says.history === 'ok' ? Promise.resolve(row) : new Promise(() => {})),
      }
      const w = account(name, chain, { ...state }, lib)
      await w.byUser()
      if (w.state().error !== refusedWords(chain.networkName)) wrong.push(`${chain.id}: ${w.state().error}`)
      // nothing was missing before it, so nothing is said to be
      if (w.state().lookupFailed !== false || w.state().historyPending !== false) wrong.push(`${chain.id}: activity said to be missing after a refresh that failed (${w.state().lookupFailed})`)
      const oldTotal = totalId === null ? '' : total(totalId, w.state())
      says.balance = 'ok'
      void w.poll()
      await new Promise((r) => setTimeout(r, 0))
      const read = w.state()
      if (read.error !== null || read.historyPending !== true) wrong.push(`${chain.id}: read again, and its card says ${read.error} (activity ${read.historyPending ? 'on its way' : 'done'})`)
      if (totalId !== null && !(oldTotal.startsWith(OLD) && !total(totalId, read).includes('out of date'))) wrong.push(`${chain.id}: total ${oldTotal}, then ${total(totalId, read)}`)
      // a lookup that had failed before stays said after a refresh that fails too
      const before = account(name, chain, { ...state, lookupFailed: true }, { ...lib, [balance]: down })
      await before.byUser()
      if (before.state().lookupFailed !== true) wrong.push(`${chain.id}: activity that couldn't load is no longer said after a refresh that failed`)
    }
    check('N15 a balance that can\'t be read is said in the wallet\'s own words, by the network\'s own name, and never in the service\'s: Solana\'s and TRON\'s cards repeated its text word for word, whatever it was. What the card said of the activity stands, and once the balance is read again the error goes at once, from the total too, with the activity still on its way',
      wrong.length === 0, wrong.join(' | ').slice(0, 1500))
    // USDT alone arrives, the TRX standing still
    let asked = 0
    const says = { usdt: 0n }
    const t = account('refreshTron', TRON_CHAINS.tron, { balance: 1n, usdtBalance: 0n, staked: 0n, activated: true, txs: row, loading: false, error: null }, {
      getTronAccount: async () => ({ balance: 1n, staked: 0n, activated: true }), getTronUsdtBalance: async () => says.usdt, fetchTronHistory: async () => { asked++; return row }, formatTron: String, formatTronUsdt: String,
    })
    await t.poll()
    const still = asked
    says.usdt = 5_000_000n
    await t.poll()
    check('N16 USDT that arrives by itself has TRON\'s activity read again, as TRX does, and nothing moving has not', still === 0 && asked === 1, `${still}, then ${asked}`)
  }
}

console.log(failures === 0 ? '\nAll networks-shown checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
