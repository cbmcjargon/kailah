// Which networks the dashboard shows — and therefore which ones get scanned
// and polled at all. A hidden network costs no provider requests (DOGE's
// BlockCypher budget is the one that matters), fires no payment alerts and
// stays out of the portfolio total. Coins that arrive on a hidden network
// stay hidden until the user shows it again; nothing moves or is lost.
//
// The choice is made over the nine real-mode networks. Practice mode mirrors
// it: a test network shows when its real twin does. Hardware accounts are not
// governed here (they are an explicit add, removed under Hardware wallets).
//
// Storage: the list of shown networks says which chains this wallet uses, so
// it lives in the encrypted secure store ('netprefs' → kailah.sec.netprefs):
// ciphertext while locked, keyed to this seed (another wallet's blob never
// decrypts, so each wallet keeps its own choice), cleared by erase with every
// other kailah.sec.* blob. Several windows of the wallet share it: a change
// is built on a fresh read of it (setNetworkShown, decideNetworks), and a
// window hears of a choice another window stored (onNetworkPrefsChange). A
// window whose write storage refused still reads what other windows store,
// its own unsaved toggles put back on top (mergeNetworkPrefs); for that,
// the stored choice also names the networks set by hand (handSet).
//
// No stored choice means "undecided": every network shows, exactly as before
// this feature. A brand-new wallet decides at once and shows every network
// (NEW_WALLET_SHOWN): it is how someone new, or a store reviewer, finds what
// the wallet does; it showed only Bitcoin and Base until 2026-10-28, hiding
// most of what the listing describes. An existing or restored wallet decides
// after its first real-mode scan of all nine (decideShown): DEFAULT_SHOWN
// plus every network with funds or history, plus every network whose scan
// could not tell — never hide funds the user already holds.
//
// Engines: the EVM, Solana and TRON code are chunks of their own
// (src/engines), and an engine whose every network is hidden in the current
// mode is never loaded at all (engineShown) — no chunk, no key derived. This
// module only names chain ids, so it pulls no engine into the shell or App
// chunk; check-netprefs.mjs proves the ids and labels match the engines.

import type { AccountState, NetMode } from './types'
import type { EvmChainId, EvmUiState } from './evm'
import type { SolChainId, SolUiState } from './sol'
import type { TronChainId, TronUiState } from './tron'
import { onSecureChange, secureGet, secureSet, setSecureMerge, storeSession, withFreshSecure } from './securestore'

export type RealNetworkId =
  | 'btc'
  | 'doge'
  | 'ltc'
  | 'base'
  | 'ethereum'
  | 'arbitrum'
  | 'bnb'
  | 'sol'
  | 'tron'

/** Every real-mode network, in dashboard order. */
export const REAL_NETWORKS: readonly RealNetworkId[] = [
  'btc',
  'doge',
  'ltc',
  'base',
  'ethereum',
  'arbitrum',
  'bnb',
  'sol',
  'tron',
]

/** What a restored wallet keeps even where it finds nothing: Bitcoin plus one stablecoin network. */
export const DEFAULT_SHOWN: readonly RealNetworkId[] = ['btc', 'base']

/** A brand-new wallet shows every network; the user hides what they don't use. */
export const NEW_WALLET_SHOWN: readonly RealNetworkId[] = REAL_NETWORKS

/** Practice network → the real network whose choice it mirrors. */
export const PRACTICE_TWINS: Readonly<Record<string, RealNetworkId>> = {
  'btc-testnet': 'btc',
  'base-sepolia': 'base',
  'sol-devnet': 'sol',
  'tron-nile': 'tron',
}

/** Every network of a mode, any engine, in dashboard order. */
export function networksForMode(mode: NetMode): readonly string[] {
  return mode === 'real' ? REAL_NETWORKS : Object.keys(PRACTICE_TWINS)
}

/** Settings' row for each real network: name, brand color, the assets its card shows. */
export const NETWORK_LABELS: Readonly<Record<RealNetworkId, { name: string; color: string; assets: string }>> = {
  btc: { name: 'Bitcoin', color: '#f7931a', assets: 'BTC' },
  doge: { name: 'Dogecoin', color: '#cba135', assets: 'DOGE' },
  ltc: { name: 'Litecoin', color: '#345d9d', assets: 'LTC' },
  base: { name: 'Base', color: '#0052ff', assets: 'USDC · ETH' },
  ethereum: { name: 'Ethereum', color: '#627eea', assets: 'USDC · ETH' },
  arbitrum: { name: 'Arbitrum', color: '#28a0f0', assets: 'USDC · ETH' },
  bnb: { name: 'BNB Chain', color: '#F0B90B', assets: 'BNB · USDC' },
  sol: { name: 'Solana', color: '#9945ff', assets: 'SOL · USDC' },
  tron: { name: 'TRON', color: '#ff0013', assets: 'TRX · USDT' },
}

export type ChunkEngine = 'evm' | 'sol' | 'tron'

/** The networks each engine chunk serves, by mode. */
export const ENGINE_NETWORKS: Readonly<Record<ChunkEngine, Readonly<Record<NetMode, readonly string[]>>>> = {
  evm: { real: ['base', 'ethereum', 'arbitrum', 'bnb'], practice: ['base-sepolia'] },
  sol: { real: ['sol'], practice: ['sol-devnet'] },
  tron: { real: ['tron'], practice: ['tron-nile'] },
}

/**
 * Should this engine's chunk load? Only when at least one network it serves
 * shows in this mode. (Undecided shows everything, so every engine loads.)
 */
export function engineShown(prefs: NetworkPrefs | null, engine: ChunkEngine, mode: NetMode): boolean {
  return ENGINE_NETWORKS[engine][mode].some((id) => isNetworkShown(prefs, id))
}

export interface NetworkPrefs {
  v: 1
  /** real-mode networks shown, in REAL_NETWORKS order; never empty */
  shown: RealNetworkId[]
}

const NAME = 'netprefs'

export function isRealNetworkId(id: string): id is RealNetworkId {
  return (REAL_NETWORKS as readonly string[]).includes(id)
}

/** The stored choice, or null when this wallet hasn't decided (or the blob is bad). */
export function loadNetworkPrefs(): NetworkPrefs | null {
  const v = secureGet(NAME) as Partial<NetworkPrefs> | undefined
  if (v === undefined || v === null || typeof v !== 'object' || v.v !== 1) return null
  if (!Array.isArray(v.shown)) return null
  const shown = REAL_NETWORKS.filter((id) => (v.shown as unknown[]).includes(id))
  // a bad record must never hide anything: undecided shows every network
  return shown.length > 0 ? { v: 1, shown } : null
}

/** The ids of a stored choice this build reads (v 1, a list), as stored; null for anything else. */
function storedIds(v: unknown): readonly unknown[] | null {
  if (v === null || typeof v !== 'object') return null
  const { v: version, shown } = v as { v?: unknown; shown?: unknown }
  return version === 1 && Array.isArray(shown) ? shown : null
}

/** The ids in a list of a stored choice that this build doesn't know, once each, in their order. */
function unknownOf(ids: unknown): string[] {
  if (!Array.isArray(ids)) return []
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && !isRealNetworkId(id)))]
}

/**
 * Ids in a stored choice that this build doesn't know: networks a later
 * build added. They are kept through every write here, as stored: written
 * back without them, a network shown in a newer tab was hidden again by any
 * change made in a tab still running this build (audit 2026-12-16,
 * r2storage-5).
 */
function unknownIds(v: unknown): string[] {
  return unknownOf(storedIds(v))
}

/** A stored choice's list of networks set by hand (`hand`), as stored; none for a choice this build can't read. */
function handIds(v: unknown): unknown {
  return storedIds(v) === null ? undefined : (v as { hand?: unknown }).hand
}

/**
 * The networks a stored choice names as shown or hidden by hand, as a set
 * of this build's ids; none when it names none. Every toggle adds its
 * network to those named by the choice it was made on (setNetworkShown);
 * an automatic pick names none (decideNetworks, and a brand-new wallet's),
 * nor does a choice an older build stored, which reads as a pick. They are
 * stored beside the shown list so that a window whose write storage refused
 * can tell a network another window's user set by hand from one that
 * window's automatic pick set (mergeNetworkPrefs; final verification of
 * the repair of r2rev-windows-2, 2026-12-17). An older build ignores them,
 * and nothing tells its toggle from its pick: while no choice was stored,
 * a network its user set by hand yields to one this window's user set by
 * hand before it, toggles that cancel out included, as its pick does.
 */
function handSet(v: unknown): ReadonlySet<RealNetworkId> {
  const ids = handIds(v)
  return new Set(Array.isArray(ids) ? REAL_NETWORKS.filter((id) => ids.includes(id)) : [])
}

/** A choice as storage holds it: the networks shown, then the ids this build doesn't know, and those set by hand. */
interface StoredChoice {
  v: 1
  shown: string[]
  hand?: string[]
}

/**
 * The choice to store: this build's networks `shown`, in dashboard order,
 * then the ids it doesn't know as `kept` (a stored choice) holds them; and
 * the networks set by hand, `hand` in dashboard order and then the unknown
 * ids `kept` names there, when there are any.
 */
function storedChoice(shown: readonly RealNetworkId[], hand: ReadonlySet<RealNetworkId>, kept: unknown): StoredChoice {
  const value: StoredChoice = { v: 1, shown: [...shown, ...unknownIds(kept)] }
  const marks = [...REAL_NETWORKS.filter((id) => hand.has(id)), ...unknownOf(handIds(kept))]
  if (marks.length > 0) value.hand = marks
  return value
}

/**
 * Persist a choice (normalized to dashboard order) and return it. Throws on
 * an empty list. Ids this build doesn't know stay in the stored choice
 * (unknownIds), and out of what is returned. `byHand` names the networks
 * this change sets by hand (a toggle names its one network), added to
 * those the choice it replaces names (handSet); an automatic pick names
 * none.
 */
export function saveNetworkPrefs(shown: Iterable<RealNetworkId>, byHand: Iterable<RealNetworkId> = []): NetworkPrefs {
  const set = new Set(shown)
  const prefs: NetworkPrefs = { v: 1, shown: REAL_NETWORKS.filter((id) => set.has(id)) }
  if (prefs.shown.length === 0) throw new Error('At least one network stays shown.')
  const before = secureGet(NAME)
  secureSet(NAME, storedChoice(prefs.shown, new Set([...handSet(before), ...byHand]), before))
  return prefs
}

/**
 * Show or hide one real network, on a fresh read of storage with nothing
 * awaited between the read and the write (withFreshSecure). Another window
 * of the wallet may have changed the choice since this one read it: built on
 * this window's copy, a toggle here put back a network that window had
 * hidden, or hid one it had shown, which was then never scanned (audit
 * 2026-12-16, r2storage-2). An undecided wallet starts from every network
 * shown. Resolves to the choice now held, or to null with nothing written:
 * the last network shown stays shown, and nothing is written once the
 * wallet has locked. The choice it stores names `id` as set by hand
 * (handSet), beside the networks the choice it was made on names.
 */
export function setNetworkShown(id: RealNetworkId, show: boolean): Promise<NetworkPrefs | null> {
  const session = storeSession()
  return withFreshSecure(NAME, () => {
    if (storeSession() !== session) return null
    const current = loadNetworkPrefs()?.shown ?? REAL_NETWORKS
    const next = show ? [...current, id] : current.filter((x) => x !== id)
    return next.length === 0 ? null : saveNetworkPrefs(next, [id])
  })
}

/**
 * An undecided wallet's pick (decideShown), stored only while storage holds
 * no choice at all, read afresh: another window may have decided since this
 * one read, by hand or by a pick of its own, and that choice stands (audit
 * 2026-12-16, r2storage-2). Resolves to the choice that stands and whether it
 * is this pick. The choice is null when what storage holds is one this build
 * can't read, which is left as it is (undecided shows every network). Null
 * with nothing written once the wallet has locked. A pick it stores names
 * no network as set by hand (handSet).
 */
export function decideNetworks(
  shown: Iterable<RealNetworkId>,
): Promise<{ prefs: NetworkPrefs | null; picked: boolean } | null> {
  const session = storeSession()
  return withFreshSecure(NAME, () => {
    if (storeSession() !== session) return null
    if (secureGet(NAME) !== undefined) return { prefs: loadNetworkPrefs(), picked: false }
    return { prefs: saveNetworkPrefs(shown), picked: true }
  })
}

/** Be told when a re-read changes the choice this window holds (another window stored one). Returns the unsubscribe. */
export function onNetworkPrefsChange(listener: () => void): () => void {
  return onSecureChange(NAME, listener)
}

/** The real networks a stored value shows, read as loadNetworkPrefs reads it: every one when it names none (undecided). */
function realShown(v: unknown): ReadonlySet<RealNetworkId> {
  const ids = storedIds(v) ?? []
  const shown = REAL_NETWORKS.filter((id) => ids.includes(id))
  return new Set(shown.length > 0 ? shown : REAL_NETWORKS)
}

/**
 * A fresh copy of the choice with this window's unsaved toggles put back on
 * top: the secure store's merge for a window whose write storage refused
 * (quota full). Without it that window kept its own copy for good: it never
 * heard of a network another window showed or hid, and its next toggle that
 * landed wrote its own copy back, hiding again a network shown there, which
 * was then never scanned (review of round 2, 2026-12-16, r2rev-windows-2).
 * `base` is what storage held when this window last saw it, `mine` this
 * window's copy, `fresh` what storage holds now. A network this window
 * showed or hid against `base` takes this window's choice; every other
 * network takes the fresh copy's, and so do the ids this build doesn't
 * know. Toggles that cancel out are no change. Where that would leave no
 * network shown, the fresh copy stands (one always stays shown, as
 * setNetworkShown keeps it).
 *
 * While storage held no choice at all (`base` undefined), there is
 * nothing to measure this window's toggles against, and the choice that
 * has appeared since may be another window's automatic pick or a choice
 * its user made there by hand. Each stored choice names the networks set
 * by hand on it (handSet), so each network goes, first that applies:
 *   - as the fresh copy has it, where that copy names it as set by hand:
 *     this window reads storage again before each toggle of its own, so
 *     every write behind the fresh copy landed after them, and where only
 *     this window's writes were refused, that hand came later (with both
 *     windows' refused at once, nothing records which came first, and the
 *     stored one stands, as it does once a choice is stored);
 *   - as this window has it, where it names it as set by hand, toggles
 *     that cancel out included: a hand choice goes over an automatic one;
 *   - as the fresh copy has it: its pick, or every network where it was
 *     made on undecided. decideNetworks stores a pick only while storage
 *     holds no choice, so any choice stored since, by hand or picked,
 *     stands over this window's own pick (and over undecided, where it
 *     made none).
 * Measured against this window's own pick instead (the repair after the
 * verification of r2rev-windows-2, 2026-12-16), a network the other
 * window's user hid by hand was shown again by a toggle made here before
 * it, and a network hidden and shown again here by hand was hidden by the
 * other window's pick (final verification of that repair, 2026-12-17).
 * Where that would leave no network shown, this window's copy goes over
 * the fresh copy's pick as well, so its user's hand choice isn't replaced
 * whole by an automatic one; where even that leaves none (the other
 * window's user hid by hand what this window shows), the fresh copy
 * stands. While storage still holds no choice, this window's copy stands
 * whole. A choice built from both copies names as set by hand every
 * network either names; one that stands whole (the fresh copy, or this
 * window's) stands as it is.
 *
 * A choice this build can't read (a later build's) stands exactly as
 * stored. Pure, and it never throws.
 */
export function mergeNetworkPrefs(base: unknown, mine: unknown, fresh: unknown): unknown {
  if (fresh !== undefined && storedIds(fresh) === null) return fresh
  if (storedIds(mine) === null) return fresh // nothing here this window could have changed
  if (base === undefined && fresh === undefined) return mine // storage holds no choice yet
  const now = realShown(mine)
  const theirs = realShown(fresh)
  const mineByHand = handSet(mine)
  const theirsByHand = handSet(fresh)
  let shown: RealNetworkId[]
  if (base !== undefined) {
    const was = realShown(base)
    const toggled = new Set(REAL_NETWORKS.filter((id) => was.has(id) !== now.has(id)))
    if (toggled.size === 0) return fresh
    shown = REAL_NETWORKS.filter((id) => (toggled.has(id) ? now : theirs).has(id))
  } else {
    if (mineByHand.size === 0) return fresh // this window's own pick, or undecided: the stored choice stands
    const take = (overPick: boolean) =>
      REAL_NETWORKS.filter((id) => (theirsByHand.has(id) ? theirs : mineByHand.has(id) || overPick ? now : theirs).has(id))
    shown = take(false)
    if (shown.length === 0) shown = take(true)
  }
  if (shown.length === 0) return fresh
  return storedChoice(shown, new Set([...mineByHand, ...theirsByHand]), fresh)
}

setSecureMerge(NAME, mergeNetworkPrefs)

/**
 * Is this chain (any engine's id, real or practice) on the dashboard? Practice
 * networks mirror their real twin; when no shown network has a practice twin,
 * practice shows all of them rather than an empty dashboard.
 */
export function isNetworkShown(prefs: NetworkPrefs | null, id: string): boolean {
  if (prefs === null) return true
  const twin = PRACTICE_TWINS[id]
  if (twin === undefined) return isRealNetworkId(id) && prefs.shown.includes(id)
  return (
    prefs.shown.includes(twin) ||
    !Object.values(PRACTICE_TWINS).some((t) => prefs.shown.includes(t))
  )
}

// ---------------------------------------------------------------------------
// What a scan said about one network, for the undecided wallet's first pick
// and for the "this one holds funds" check before hiding.
//
//   funded  — a balance of any asset the card shows (or a stake account, or
//             staked or unstaking TRX)
//   used    — no balance, but history (a used address, an activated TRON
//             account)
//   unused  — the scan completed: zero everywhere, no history
//   unknown — the scan failed or was partial, or a history, token or stake
//             lookup failed; can't tell, so it stays shown
//   pending — no answer yet

export type NetworkActivity = 'funded' | 'used' | 'unused' | 'unknown' | 'pending'

/** The UTXO engine's per-slot UI state (components/ui.ts ChainUiState). */
interface UtxoSlice {
  account: AccountState | null
  loading: boolean
  error: string | null
}

export function utxoActivity(s: UtxoSlice | undefined): NetworkActivity {
  if (s === undefined || s.loading) return 'pending'
  const a = s.account
  if (a === null) return s.error !== null ? 'unknown' : 'pending'
  if (a.balance.confirmed + a.balance.unconfirmed > 0n) return 'funded'
  if (a.incomplete?.balance === true) return 'unknown'
  // a used address is history even when its transactions didn't load (BM8)
  if (a.txs.length > 0 || a.addresses.some((x) => x.used)) return 'used'
  return s.error !== null ? 'unknown' : 'unused'
}

export function evmActivity(s: EvmUiState | undefined): NetworkActivity {
  if (s === undefined || s.loading || s.historyPending === true) return 'pending'
  if (s.token === null || s.gas === null) return s.error !== null ? 'unknown' : 'pending'
  if (s.token > 0n || s.gas > 0n || s.others.some((t) => t.balance > 0n)) return 'funded'
  if (s.txs.length > 0) return 'used'
  // a history or token lookup that failed can't say "nothing here" (BM8)
  if (s.lookupFailed === true) return 'unknown'
  return s.error !== null ? 'unknown' : 'unused'
}

export function solActivity(s: SolUiState | undefined): NetworkActivity {
  if (s === undefined || s.loading || s.historyPending === true) return 'pending'
  if (s.balance === null) return s.error !== null ? 'unknown' : 'pending'
  if (s.balance > 0n || (s.usdcBalance ?? 0n) > 0n || (s.stakeAccounts ?? []).length > 0) return 'funded'
  // the USDC and stake lookups are separate and may fail on their own: each
  // stays null, or as it was read before the SOL moved
  if (s.usdcBalance === null || s.usdcUnread === true || s.stakeAccounts === null || s.stakesUnread === true) return 'unknown'
  // rows the servers list now, or that this device remembers (solhistory.ts)
  if (s.txs.length > 0) return 'used'
  // nor can a history or stake lookup that failed (BM8)
  if (s.lookupFailed === true) return 'unknown'
  // Solana's keyless servers keep only a few days of history (2026-11-18), so
  // "no rows" can be an account last used a week ago on another device. It
  // still reads as unused: with no SOL, no USDC and no stake, hiding it hides
  // no funds, and "couldn't tell" would show Solana on every restored wallet
  // for good. Settings shows it again in one tap.
  return s.error !== null ? 'unknown' : 'unused'
}

export function tronActivity(s: TronUiState | undefined): NetworkActivity {
  if (s === undefined || s.loading || s.historyPending === true) return 'pending'
  if (s.balance === null) return s.error !== null ? 'unknown' : 'pending'
  // staked or unstaking TRX is the holder's (BM8)
  if (s.balance > 0n || (s.usdtBalance ?? 0n) > 0n || (s.staked ?? 0n) > 0n) return 'funded'
  if (s.usdtBalance === null || s.usdtUnread === true) return 'unknown'
  // an account that exists on chain has history, listed or not: only a
  // transaction activates one (staking and votes aren't listed)
  if (s.txs.length > 0 || s.activated === true) return 'used'
  return s.error !== null ? 'unknown' : 'unused'
}

/**
 * Every real network's activity from the four engines' UI state. An engine
 * whose chunk failed to load can't answer: its networks are 'unknown' (kept).
 * So is a network with nothing in it whose last check failed (`checkFailed`):
 * a background one fails without a word, the state still the one before it,
 * and it may have failed just as it began to see a payment (review 2026-12-23).
 */
export function realNetworkActivity(
  states: {
    utxo: Readonly<Record<string, UtxoSlice | undefined>>
    evm: Readonly<Partial<Record<EvmChainId, EvmUiState>>>
    sol: Readonly<Partial<Record<SolChainId, SolUiState>>>
    tron: Readonly<Partial<Record<TronChainId, TronUiState>>>
  },
  failed: Readonly<Partial<Record<ChunkEngine, boolean>>> = {},
  checkFailed: (id: RealNetworkId) => boolean = () => false,
): Record<RealNetworkId, NetworkActivity> {
  const evm = (s: EvmUiState | undefined) => (failed.evm === true ? 'unknown' : evmActivity(s))
  const activity: Record<RealNetworkId, NetworkActivity> = {
    btc: utxoActivity(states.utxo.btc),
    doge: utxoActivity(states.utxo.doge),
    ltc: utxoActivity(states.utxo.ltc),
    base: evm(states.evm.base),
    ethereum: evm(states.evm.ethereum),
    arbitrum: evm(states.evm.arbitrum),
    bnb: evm(states.evm.bnb),
    sol: failed.sol === true ? 'unknown' : solActivity(states.sol.sol),
    tron: failed.tron === true ? 'unknown' : tronActivity(states.tron.tron),
  }
  for (const id of REAL_NETWORKS) if (activity[id] === 'unused' && checkFailed(id)) activity[id] = 'unknown'
  return activity
}

/**
 * The real networks known to hold something, by the balances the wallet has
 * now, whether or not they are being read again: hiding one takes a second
 * tap. Read as "no answer yet" while a refresh was under way, a funded one
 * was hidden by the first tap, and a scan stopped with its mode stays
 * "loading" until the user comes back (review 2026-12-23). The pick below
 * still waits for every answer.
 */
export function knownFunded(states: Parameters<typeof realNetworkActivity>[0]): RealNetworkId[] {
  const settled = <T extends object>(slots: T): T =>
    Object.fromEntries(
      Object.entries(slots).map(([id, s]) => [id, s === undefined ? s : { ...s, loading: false, historyPending: false }]),
    ) as T
  const activity = realNetworkActivity({
    utxo: settled(states.utxo),
    evm: settled(states.evm),
    sol: settled(states.sol),
    tron: settled(states.tron),
  })
  return REAL_NETWORKS.filter((id) => activity[id] === 'funded')
}

/**
 * An undecided wallet's pick once every network has answered: the defaults,
 * every network with funds or history, and every one that couldn't tell.
 * Null while any network is still pending.
 */
export function decideShown(
  activity: Readonly<Record<RealNetworkId, NetworkActivity>>,
): RealNetworkId[] | null {
  if (REAL_NETWORKS.some((id) => activity[id] === 'pending')) return null
  return REAL_NETWORKS.filter((id) => DEFAULT_SHOWN.includes(id) || activity[id] !== 'unused')
}

/**
 * What the wallet says once that pick has hidden networks (null when it hid
 * none). When all nine answered with no funds and no history, it says that
 * first, and to check the phrase: a wrong word that is itself on the list
 * passes the phrase's checksum about one time in sixteen, and opens another,
 * empty wallet, which only said that networks were now hidden (audit
 * 2026-12-16, r2journeys-4). A network that couldn't tell isn't "nothing".
 */
export function autoPickNote(
  activity: Readonly<Record<RealNetworkId, NetworkActivity>>,
  shown: readonly RealNetworkId[],
): string | null {
  const hidden = REAL_NETWORKS.length - shown.length
  if (hidden <= 0) return null
  const one = hidden === 1
  if (REAL_NETWORKS.every((id) => activity[id] === 'unused')) {
    // the toast stays seven seconds: the hint first, the rest short
    return `No funds or history found on any network. If you expected some, check every word of your recovery phrase. ${hidden} empty ${one ? 'network is' : 'networks are'} now hidden; show ${one ? 'it' : 'them'} in Settings › Networks shown.`
  }
  return `${hidden} ${one ? 'network with no funds or history is' : 'networks with no funds or history are'} now hidden and not checked. Show ${one ? 'it' : 'them'} any time in Settings › Networks shown.`
}
