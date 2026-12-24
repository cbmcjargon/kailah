// Account scanner: turn an HD account + a failover client into an AccountState.
//
// Uniform per-address, gap-limit scan for every chain (esplora and blockcypher
// alike). For each branch we walk addresses from index 0, querying per-address
// stats, and stop after GAP_LIMIT consecutive unused addresses (BIP44 gap rule).
// The addrcache seeds the frontier so a warm scan (a) skips a long empty prefix
// and (b) keeps scanning past a hole wider than the gap limit when a higher
// index is already known used — both critical for staying inside DOGE's tight
// BlockCypher request budget.

import type {
  AccountAddressInfo,
  WatchAccountKeys,
  AccountState,
  AccountUtxo,
  Balance,
  BeforeRequest,
  ChainConfig,
  FailoverClient,
  RawTxInfo,
  TxSummary,
} from './types'
// Sibling module (history.ts) — may not exist yet; its absence is the only
// acceptable tsc error for this file. classifyTxs turns the deduped raw txs
// into signed, newest-first TxSummary rows using tipHeight for confirmations.
import { classifyTxs } from './history'
import * as addrcache from './addrcache'
import { storeSession } from './securestore'

/** BIP44 address gap limit. */
const GAP_LIMIT = 20

// ---------------------------------------------------------------------------
// Tip-height cache. The tip call opens every scan; when the provider is busy
// (BlockCypher's CORS-less 429s read as network failures in a browser) a
// slightly stale tip is far better than failing the whole scan — confirmation
// counts drift by a few blocks at worst. Fresh entries also skip the live call
// entirely, saving one request per scan on DOGE's tight budget.

const TIP_CACHE_KEY = 'kailah.tipcache.v1'
const TIP_FRESH_MS = 10 * 60 * 1000

function readTipCache(): Record<string, { h: number; at: number }> {
  try {
    const raw = localStorage.getItem(TIP_CACHE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, { h: number; at: number }>)
      : {}
  } catch {
    return {}
  }
}

function writeTipCache(chain: string, h: number): void {
  try {
    const map = readTipCache()
    map[chain] = { h, at: Date.now() }
    localStorage.setItem(TIP_CACHE_KEY, JSON.stringify(map))
  } catch {
    // best-effort cache
  }
}

/** Wallet erase clears every kailah.* key; the tip cache is one of them. */
export function clearTipCache(): void {
  try {
    localStorage.removeItem(TIP_CACHE_KEY)
  } catch {
    // ignore
  }
}

/** The last tip seen on `chain`, however old (null if none). */
function cachedTip(chain: string): number | null {
  const cached = readTipCache()[chain]
  return cached && typeof cached.h === 'number' ? cached.h : null
}

/**
 * Confirmations below this show on the history list (TxRow's badge); past
 * it a quick poll has nothing to update that would need a live tip.
 */
const SHALLOW_CONFIRMATIONS = 6

/**
 * Whether a cached tip read at `at` is fresh. One dated ahead of the clock
 * was read while the clock ran fast (or written by someone else: the cache
 * is plain storage), and how old it is can't be told. Counted as fresh, it
 * stood until the clock caught up with it, a year if the clock had been a
 * year fast, and confirmation counts stood still all that time (audit
 * 2026-12-16, r2storage-4).
 */
function tipFresh(at: unknown): boolean {
  if (typeof at !== 'number' || !Number.isFinite(at)) return false
  const age = Date.now() - at
  return age >= 0 && age < TIP_FRESH_MS
}

async function resolveTipHeight(
  chain: string,
  client: FailoverClient,
  session: number,
  checkWanted: BeforeRequest,
): Promise<number> {
  const cached = readTipCache()[chain]
  if (cached && typeof cached.h === 'number' && tipFresh(cached.at)) {
    return cached.h
  }
  try {
    const h = await client.getTipHeight(checkWanted)
    // not after a lock or erase: an erased wallet's cache must not come back
    if (storeSession() === session) writeTipCache(chain, h)
    return h
  } catch (e) {
    if (cached && typeof cached.h === 'number') return cached.h
    throw e
  }
}

/**
 * What a Bitcoin, Dogecoin or Litecoin card says when its scan failed: always
 * the wallet's own words. api.ts has whole sentences for services that are
 * silent or busy; past those the card named the scan's inner steps and then
 * the service's own text, whatever it said (review 2026-12-24).
 */
export function scanErrorText(e: unknown, chain: Pick<ChainConfig, 'name'>): string {
  return e instanceof Error && e.message.startsWith("Couldn't reach the network data service")
    ? e.message
    : `Couldn't read your balance on ${chain.name} right now. Your coins are safe; try again in a moment.`
}

/** Parallel per-address queries for esplora chains. */
const ESPLORA_CONCURRENCY = 4
/** Hard ceiling so a misbehaving provider can never drive an unbounded scan. */
const MAX_INDEX = 1000

type Branch = 0 | 1

interface AddrStats {
  balance: Balance
  txCount: number
}

/** An address counts as used if it has any history or any balance. */
function isUsed(s: AddrStats): boolean {
  return s.txCount > 0 || s.balance.confirmed !== 0n || s.balance.unconfirmed !== 0n
}

/** Ascending list of used indices from a scanned branch's stats map. */
function usedIndices(stats: Map<number, AddrStats>): number[] {
  return [...stats.entries()]
    .filter(([, s]) => isUsed(s))
    .map(([i]) => i)
    .sort((a, b) => a - b)
}

/** Smallest non-negative index not present in `used` (the fresh address). */
function lowestUnused(used: number[]): number {
  const set = new Set(used)
  let i = 0
  while (set.has(i)) i++
  return i
}

/**
 * Fresh index for a branch, hardened on both sides against a lying provider:
 *  • computed over the UNION of this scan and the pre-scan cache, so a
 *    provider that HIDES usage can't make the wallet silently reuse a
 *    previously used address;
 *  • capped at GAP_LIMIT−1 past the cache's own frontier, so a provider that
 *    INVENTS a long run of fake-used addresses can't push change/receive
 *    beyond the standard recovery gap — a seed restored elsewhere scans
 *    GAP_LIMIT consecutive unused addresses and stops, and funds past that
 *    would be invisible to every wallet. The capped index always lands within
 *    one recovery gap of the previously known frontier, and once real funds
 *    sit there the next cap window anchors on them.
 * The cap needs a baseline, so a cold scan (empty cache — first contact on
 * this device) runs uncapped: a restored wallet with deep history must get
 * its true frontier, not index GAP_LIMIT−1. The residual window — a provider
 * lying during that one first scan — is accepted and far narrower than lying
 * on any later pre-send scan, which the cap covers.
 */
function cappedLowestUnused(scanUsed: number[], cacheUsed: number[]): number {
  const union = lowestUnused([...scanUsed, ...cacheUsed])
  const capped =
    cacheUsed.length === 0 ? union : Math.min(union, lowestUnused(cacheUsed) + GAP_LIMIT - 1)
  // Never beyond MAX_INDEX: an index past the scan ceiling would be invisible
  // even to this wallet forever after.
  return Math.min(capped, MAX_INDEX)
}

/**
 * Bounded-concurrency worker pool that preserves the cap. With limit === 1 it
 * runs fully sequentially in item order (used for BlockCypher/DOGE).
 */
export async function runPool<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  const size = Math.max(1, limit)
  let cursor = 0
  // Once one item fails the pool has failed: the other workers stop taking
  // items instead of spending requests on a result nobody reads (bug audit
  // 2026-10-27, BL12; DOGE's budget).
  let failed = false
  const worker = async (): Promise<void> => {
    for (;;) {
      if (failed) return
      const idx = cursor++
      if (idx >= items.length) return
      try {
        await fn(items[idx]!)
      } catch (e) {
        failed = true
        throw e
      }
    }
  }
  const workers: Promise<void>[] = []
  for (let w = 0; w < Math.min(size, items.length); w++) workers.push(worker())
  await Promise.all(workers)
}

/**
 * How scanAccount ends once its caller no longer wants the result
 * (opts.wanted). Nothing failed: there is no error to show and no failure to
 * wait out.
 */
export class ScanStopped extends Error {
  constructor() {
    super('scan stopped: its result is no longer wanted')
    this.name = 'ScanStopped'
  }
}

/**
 * Gap-limit scan of one branch. Returns per-index stats for every address it
 * touched. Seeds from the cache: never stops before passing `seedCeiling`, and
 * treats a cached-used index that fails to load as used (so a transient outage
 * can't drop a known address). A non-cached frontier probe that fails after
 * failover is fatal — we cannot know the gap, so the frontier is undetermined.
 */
async function scanBranch(
  account: WatchAccountKeys,
  client: FailoverClient,
  branch: Branch,
  seedCeiling: number,
  knownUsed: Set<number>,
  concurrency: number,
  /** throws ScanStopped once the scan is no longer wanted */
  checkWanted: BeforeRequest,
): Promise<{ stats: Map<number, AddrStats>; balanceIncomplete: boolean }> {
  const statsByIndex = new Map<number, AddrStats>()
  let balanceIncomplete = false
  const batchSize = Math.max(1, concurrency)
  let index = 0
  let consecutiveUnused = 0

  while (index <= MAX_INDEX) {
    // outside the per-address catch below, which reads a failed lookup of a
    // known address as "used, balance unknown" and goes on
    checkWanted()
    const batch: number[] = []
    for (let k = 0; k < batchSize && index + k <= MAX_INDEX; k++) batch.push(index + k)

    const results = await Promise.all(
      batch.map(async (i) => {
        try {
          const address = account.address(branch, i).address
          const stats = await client.getAddressStats(address, checkWanted)
          return { i, stats, ok: true as const }
        } catch (err) {
          return { i, err, ok: false as const }
        }
      }),
    )
    // a lookup the stop cut short is no failure, nor is one that failed
    // while the scan was being left
    if (results.some((r) => !r.ok)) checkWanted()

    // Process in index order so the consecutive-unused counter is exact.
    for (const r of results) {
      if (!r.ok) {
        if (knownUsed.has(r.i)) {
          // Known used from the cache — keep it, balance unknown (0), reset gap.
          // Its real balance is unknown, so the account total may be undercounted.
          statsByIndex.set(r.i, { balance: { confirmed: 0n, unconfirmed: 0n }, txCount: 1 })
          balanceIncomplete = true
          consecutiveUnused = 0
          continue
        }
        // When the failover client already produced a user-readable message
        // (rate-limit/network copy), pass it through untouched — prefixing it
        // with branch/index internals just adds noise to the error card.
        if (r.err instanceof Error && /coins are safe/i.test(r.err.message)) {
          throw r.err
        }
        const detail = r.err instanceof Error ? `: ${r.err.message}` : ''
        throw new Error(
          `Scan of ${account.chain} branch ${branch} could not reach any provider ` +
            `for index ${r.i}${detail}`,
        )
      }
      statsByIndex.set(r.i, r.stats)
      if (isUsed(r.stats)) consecutiveUnused = 0
      else consecutiveUnused++
    }

    index += batch.length

    // Stop only once we've both seen a full gap AND moved past any cache-seeded
    // used index (guards against a hole wider than the gap limit below it).
    if (consecutiveUnused >= GAP_LIMIT && index > seedCeiling) break
  }

  return { stats: statsByIndex, balanceIncomplete }
}

/**
 * Cheap change detector for background polling. Probes only the cache-known
 * used addresses plus each branch's next-unused address (a payment can only
 * land on an address the wallet has shown someone). Unchanged → the caller
 * reuses the previous AccountState untouched, costing a handful of requests
 * instead of a full gap walk — the difference between staying inside and
 * blowing through BlockCypher's ~100/hour DOGE budget.
 */
async function quickUnchanged(
  account: WatchAccountKeys,
  client: FailoverClient,
  prev: AccountState,
  checkWanted: BeforeRequest,
): Promise<boolean> {
  try {
    const cache = addrcache.get(account.xpubs.xpub)
    // Used already in the state being checked, which the saved map can be
    // ahead of: a scan stopped after its walk, or another window's, has saved
    // an address this state still offers as fresh. Held to the map, the check
    // called that unchanged, and the used address stayed on Receive (review
    // 2026-12-23).
    const known = new Set(prev.addresses.filter((a) => a.used).map((a) => `${a.branch}/${a.index}`))
    const probes: { branch: Branch; index: number }[] = [
      ...cache.receive.map((i) => ({ branch: 0 as Branch, index: i })),
      ...cache.change.map((i) => ({ branch: 1 as Branch, index: i })),
      { branch: 0, index: lowestUnused(cache.receive) },
      { branch: 1, index: lowestUnused(cache.change) },
    ]
    let confirmed = 0n
    let unconfirmed = 0n
    let frontierMoved = false
    // Probes run through the same bounded pool as full scans: sequential for
    // DOGE's budget, parallel for esplora — a background poll on a wallet with
    // many used addresses was taking seconds serially.
    const probeConcurrency = account.chain === 'doge' ? 1 : ESPLORA_CONCURRENCY
    await runPool(probes, probeConcurrency, async (p) => {
      checkWanted()
      const s = await client.getAddressStats(account.address(p.branch, p.index).address, checkWanted)
      confirmed += s.balance.confirmed
      unconfirmed += s.balance.unconfirmed
      if (!known.has(`${p.branch}/${p.index}`) && isUsed(s)) frontierMoved = true
    })
    return (
      !frontierMoved &&
      confirmed === prev.balance.confirmed &&
      unconfirmed === prev.balance.unconfirmed
    )
  } catch {
    // Any probe failure → report "changed" so the caller runs the full scan,
    // which has proper error handling and partial-failure flags (and which
    // ends at once when it was a stop: scanAccount's checkWanted).
    return false
  }
}

/** `state` with its confirmations counted from `tip`, when the chain has moved on. */
function atTip(state: AccountState, tip: number): AccountState {
  if (tip <= state.tipHeight) return state
  return {
    ...state,
    tipHeight: tip,
    txs: state.txs.map((t) => (t.height === null ? t : { ...t, confirmations: Math.max(0, tip - t.height + 1) })),
  }
}

/**
 * Scan an HD account into a full AccountState: balance, used addresses, fresh
 * receive/change, annotated utxos, and classified transaction history.
 *
 * With opts.quickCheckAgainst, a cheap change-detection pass runs first and,
 * when nothing changed, the previous state is returned as-is (same object), or
 * without its "balance may be higher" mark, which that pass settles.
 *
 * With opts.wanted, the scan asks before every request whether anyone still
 * wants its result: before each address, and through the FailoverClient before
 * a lookup's next try, its next page and its next funding transaction. Once
 * nobody does, it sends nothing more and ends with ScanStopped. The requests
 * already out, or waiting their turn in a provider's own queue (up to eight in
 * all), are let finish. A scan none of whose requests are left to send returns
 * its state: that work is done.
 */
export async function scanAccount(
  account: WatchAccountKeys,
  client: FailoverClient,
  opts?: {
    quickCheckAgainst?: AccountState
    /** whether the account is still the caller's when the scan ends (a removed Ledger account isn't): its address map is kept only then */
    persist?: () => boolean
    /** whether the result is still wanted: asked before every request; left out, nothing stops the scan */
    wanted?: () => boolean
  },
): Promise<AccountState> {
  // the unlock this scan belongs to, before anything is awaited
  const session = storeSession()
  // A restore starts in practice mode, and switching to real networks at once
  // left the practice scan running: 753 requests for the public test wallet,
  // to blockstream.info, whose hourly limit real Bitcoin's backup shares
  // (2026-12-22).
  // Once no, no for good: the two branches are walked side by side, and one
  // that asked again after the user came back would have gone on alone.
  let stopped = false
  const checkWanted: BeforeRequest = () => {
    if (!stopped && (opts?.wanted?.() ?? true)) return
    stopped = true
    throw new ScanStopped()
  }
  const held = opts?.quickCheckAgainst
  if (held !== undefined && (await quickUnchanged(account, client, held, checkWanted))) {
    // Every used address has just answered, and together they hold what is
    // shown: a balance marked as possibly low is whole after all. The mark
    // stood until the balance next moved, for days (review 2026-12-23).
    const prev = held.incomplete?.balance === true ? { ...held, incomplete: { ...held.incomplete, balance: false } } : held
    // Nothing moved, but blocks did: advance the confirmations from the tip
    // (cached for 10 minutes), or a payment that just confirmed showed
    // "1 conf" until the balance next changed (bug audit 2026-10-27, BM10).
    // Only while a payment still shows its count goes the tip out live: the
    // cache ages out at the 600 s poll cadence, so asking every time cost
    // Dogecoin one BlockCypher request per poll (review 2026-10-28).
    // Left meanwhile, the check is done and its answer stands: no tip is
    // asked for, and the last one known does.
    const shallow = prev.txs.some((t) => t.height !== null && t.confirmations < SHALLOW_CONFIRMATIONS)
    try {
      const tip = shallow ? await resolveTipHeight(account.chain, client, session, checkWanted) : cachedTip(account.chain)
      return tip === null ? prev : atTip(prev, tip)
    } catch {
      return prev
    }
  }

  // Dogecoin's coins are signed with their funding transactions, which the
  // device keeps (rawtxcache.ts): this scan's complete list of coins says
  // which are still needed. Taken before anything is read, so a transaction
  // kept meanwhile (another window's new coin) is never let go. The client
  // offers it (api.ts getClient), only on such a chain: imported here, the
  // cache would load with the first chunk, which this module is in.
  const pruneRawTxs = client.rawTxPruner?.(session)

  checkWanted()
  // Tip height: needed for confirmation math. Served from a short-lived cache
  // when fresh; falls back to the last known value if the live call fails, so
  // a busy provider degrades confirmations slightly instead of killing scans.
  const tipHeight = await resolveTipHeight(account.chain, client, session, checkWanted)

  const cache = addrcache.get(account.xpubs.xpub)

  // DOGE reads from BlockCypher (~100-200 req/hour free tier) and Bitcore (no
  // published budget), so scan it strictly sequentially (both providers also
  // self-throttle) and lean on the cache. Esplora chains parallelize a small
  // batch.
  //
  // Call budget (DOGE): cold empty account ~= GAP_LIMIT stats probes per branch
  // (~40 getAddressStats, no utxo/tx calls since nothing is used). Active
  // account ~= (used addresses) x (stats + utxos + txs) + ~GAP_LIMIT frontier
  // probes per branch. A small personal wallet stays well under the ceiling; a
  // warm scan touches only known-used addresses plus one bounded gap probe.
  const concurrency = account.chain === 'doge' ? 1 : ESPLORA_CONCURRENCY

  // Esplora chains walk both branches at once (peak = 2 x concurrency
  // requests, still polite); DOGE keeps them strictly sequential for the
  // BlockCypher budget.
  const scanReceive = () =>
    scanBranch(account, client, 0, cache.highestReceive, new Set(cache.receive), concurrency, checkWanted)
  const scanChange = () =>
    scanBranch(account, client, 1, cache.highestChange, new Set(cache.change), concurrency, checkWanted)
  let receiveScan: Awaited<ReturnType<typeof scanReceive>>
  let changeScan: Awaited<ReturnType<typeof scanChange>>
  if (concurrency === 1) {
    receiveScan = await scanReceive()
    changeScan = await scanChange()
  } else {
    ;[receiveScan, changeScan] = await Promise.all([scanReceive(), scanChange()]).catch((e: unknown) => {
      // One branch failed, so the scan has: the other went on by itself, up to
      // 92 requests for a result nobody reads (review 2026-12-23).
      stopped = true
      throw e
    })
  }
  const receiveStats = receiveScan.stats
  const changeStats = changeScan.stats
  const balanceIncomplete = receiveScan.balanceIncomplete || changeScan.balanceIncomplete

  const usedReceive = usedIndices(receiveStats)
  const usedChange = usedIndices(changeStats)

  // Persist discovered used indices so the next scan starts warm.
  // only into the store this scan started in (a lock or erase since: no write)
  if (storeSession() === session && (opts?.persist?.() ?? true)) addrcache.update(account.xpubs.xpub, { receive: usedReceive, change: usedChange })

  // Balance = sum over every used address on both branches.
  let confirmed = 0n
  let unconfirmed = 0n
  for (const i of usedReceive) {
    const s = receiveStats.get(i)!
    confirmed += s.balance.confirmed
    unconfirmed += s.balance.unconfirmed
  }
  for (const i of usedChange) {
    const s = changeStats.get(i)!
    confirmed += s.balance.confirmed
    unconfirmed += s.balance.unconfirmed
  }
  const balance: Balance = { confirmed, unconfirmed }

  // Fresh receive/change: lowest unused over scan ∪ pre-scan cache, with the
  // frontier capped near the cache's own frontier (see cappedLowestUnused —
  // `cache` was read before this scan's addrcache.update, which is the point).
  const nextReceiveIndex = cappedLowestUnused(usedReceive, cache.receive)
  const nextChangeIndex = cappedLowestUnused(usedChange, cache.change)
  const nextReceive: AccountAddressInfo = {
    address: account.address(0, nextReceiveIndex).address,
    branch: 0,
    index: nextReceiveIndex,
    used: false,
  }
  const nextChange: AccountAddressInfo = {
    address: account.address(1, nextChangeIndex).address,
    branch: 1,
    index: nextChangeIndex,
    used: false,
  }

  // Used addresses (both branches) plus the two fresh addresses, for the UI.
  const usedAddrs: { address: string; branch: Branch; index: number }[] = [
    ...usedReceive.map((i) => ({ address: account.address(0, i).address, branch: 0 as Branch, index: i })),
    ...usedChange.map((i) => ({ address: account.address(1, i).address, branch: 1 as Branch, index: i })),
  ]
  const addresses: AccountAddressInfo[] = [
    ...usedAddrs.map((a) => ({ address: a.address, branch: a.branch, index: a.index, used: true })),
    nextReceive,
    nextChange,
  ]

  // Union utxos and gather txs over the used addresses. A single-address
  // failure here is tolerated: partial balances/history are still useful, so we
  // skip that address rather than abort the whole scan.
  const utxos: AccountUtxo[] = []
  const rawByTxid = new Map<string, RawTxInfo>()
  let utxosIncomplete = false
  let historyIncomplete = false
  await runPool(usedAddrs, concurrency, async (a) => {
    checkWanted()
    // The two per-address reads are independent; esplora chains fetch them
    // together, DOGE (concurrency 1) keeps them serial for the budget.
    const fetchUtxos = async () => {
      try {
        // this scan's unlock, not the one a read finds when it starts: a form's
        // own scan, and a request already out, go on after an erase, and must
        // write nothing into the next wallet's store
        const us = await client.getAddressUtxos(a.address, session, checkWanted)
        for (const u of us) utxos.push({ ...u, address: a.address, branch: a.branch, index: a.index })
      } catch {
        checkWanted() // cut short by the stop, not missing
        // A used address whose utxos we couldn't fetch means the spendable set is
        // short — flag it so a MAX sweep can warn instead of underspending.
        utxosIncomplete = true
      }
    }
    const fetchTxs = async () => {
      try {
        const txs = await client.getAddressTxs(a.address, checkWanted)
        for (const t of txs) if (!rawByTxid.has(t.txid)) rawByTxid.set(t.txid, t)
      } catch {
        checkWanted()
        // History is non-critical; a missing address's txs only trims the list.
        // Said so: the received-coin alert reads a send of the account's own
        // missing from the list as one that left the network (final review
        // 2026-12-16), which a list cut short can't tell.
        historyIncomplete = true
      }
    }
    if (concurrency === 1) {
      await fetchUtxos()
      checkWanted()
      await fetchTxs()
    } else {
      await Promise.all([fetchUtxos(), fetchTxs()])
    }
  })

  // Every used address's coins listed: the device lets go of the funding
  // transactions no coin needs any more. A scan missing any address's coins
  // or balance lets go of nothing, and neither does one whose account is no
  // longer the caller's.
  if (pruneRawTxs !== undefined && !utxosIncomplete && !balanceIncomplete && (opts?.persist?.() ?? true)) {
    pruneRawTxs(utxos.map((u) => u.txid))
  }

  const rawTxs = [...rawByTxid.values()]
  const ours = new Set<string>(usedAddrs.map((a) => a.address))
  // A cached tip can trail a transaction the provider already shows in a
  // block: a confirmed payment read "0 confirmations" (BM10). The chain is at
  // least as high as anything in it.
  const tip = rawTxs.reduce((h, t) => (t.height !== null && t.height > h ? t.height : h), tipHeight)
  const txs: TxSummary[] = classifyTxs(rawTxs, ours, tip)

  return {
    balance,
    addresses,
    nextReceive,
    nextChange,
    utxos,
    txs,
    rawTxs,
    tipHeight: tip,
    incomplete: { balance: balanceIncomplete, utxos: utxosIncomplete, history: historyIncomplete },
  }
}
