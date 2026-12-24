// api.ts — getClient(chain): a FailoverClient over the chain's ordered
// ProviderApi list (types.ts / networks.ts). Providers are tried in order; the
// last-good one is remembered and tried first next time. BTC mainnet and
// Dogecoin (BlockCypher + Bitcore) have a genuine second provider, Litecoin
// two backup-only ones (Bitcore, then BlockCypher; ProviderApi.backupOnly),
// and BTC mainnet and testnet4 one each (blockstream.info, about 700 requests
// an hour for both, of which testnet4 is sent at most its share:
// ProviderApi.hourlyAllowance). Dogecoin also has a source of raw
// transactions alone, behind BlockCypher (SoChain, sochain.ts;
// ProviderApi.rawOnly).

import type {
  AccountUtxo,
  BeforeRequest,
  ChainConfig,
  ChainId,
  FailoverClient,
  FeeOption,
  ProviderApi,
  RawTxInfo,
  Utxo,
} from './types'
import { EsploraProvider } from './esplora'
import { BlockcypherProvider } from './blockcypher'
import { BitcoreProvider } from './bitcore'
import { SochainProvider } from './sochain'
import { readProviderPref, writeProviderPref } from './providerpref'
import { rawTxPruner } from './rawtxcache'
import { storeSession } from './securestore'

// Shell.tsx clears it on erase from providerpref.ts directly (keeping the
// providers out of the first-load chunk); re-exported for callers of api.ts.
export { clearProviderPref } from './providerpref'

/**
 * When each request went out to a provider with an hourly allowance
 * (ProviderApi.hourlyAllowance), by the device's clock. Kept per provider,
 * not per client, so two clients over one provider (Bitcore's borrowed raw
 * transactions) spend one allowance; in memory, so a reload, or another
 * window of the wallet, starts its own count.
 */
const sentAt = new WeakMap<ProviderApi, number[]>()
const HOUR_MS = 3_600_000

/**
 * The requests sent to `p` in the hour before `now`. One dated ahead of the
 * clock went out while the clock ran fast, or before it was set back, and
 * counts no more. So a clock change can free an allowance early (the
 * service's own cap still answers for itself). Set back by less than a
 * request's age, the clock holds that request by as much longer: under an
 * hour more.
 */
function sentThisHour(p: ProviderApi, now: number): number[] {
  const recent = (sentAt.get(p) ?? []).filter((t) => t <= now && now - t < HOUR_MS)
  sentAt.set(p, recent)
  return recent
}

/** Whether `p` has had its hourly allowance (never, for a provider without one). */
function allowanceSpent(p: ProviderApi, now: number): boolean {
  return p.hourlyAllowance !== undefined && sentThisHour(p, now).length >= p.hourlyAllowance
}

/** Count one request about to go out to `p`, if it has an allowance. */
function countSent(p: ProviderApi, now: number): void {
  if (p.hourlyAllowance !== undefined) sentThisHour(p, now).push(now)
}

/** A read that wasn't sent, or not to its end: the provider has had its hourly allowance. */
class AllowanceSpent extends Error {
  constructor(p: ProviderApi) {
    super(`${p.providerName}: its hourly allowance is used up`)
    this.name = 'AllowanceSpent'
  }
}

/** What a read asks of run(), beside its provider call. */
interface ReadOptions {
  /** the caller's own question, asked before every request: it throws once nobody wants the answer */
  before?: BeforeRequest
  /** a raw transaction: a raw-only source may answer it */
  rawTx?: boolean
  /** counted against an hourly allowance and never refused for it: the double-pay guard's question */
  always?: boolean
}

/**
 * Build the ProviderApi list for a chain from its ordered `providers` spec.
 * `kind` selects the implementation; primary is first. Bitcore has no raw
 * transaction endpoint, so it borrows the other providers' for the funding
 * txs a legacy chain signs with: through a FailoverClient of their own, in
 * their order and under the same rules (Dogecoin: BlockCypher, then, once
 * BlockCypher has failed the request or is cooling down, SoChain, a source
 * of raw transactions alone; its 429 is final, as BlockCypher's is). They
 * used to be tried in a plain loop, with no cooldown: every coin asked a
 * BlockCypher that had spent its hour again.
 */
export function buildProviders(chain: ChainConfig): ProviderApi[] {
  const providers: ProviderApi[] = []
  let rawClient: FailoverClient | undefined
  const rawHexElsewhere = (txid: string, before?: BeforeRequest): Promise<string> => {
    rawClient ??= createFailoverClient(providers.filter((p) => !(p instanceof BitcoreProvider)))
    return rawClient.getRawTxHex(txid, before)
  }
  for (const spec of chain.providers) {
    providers.push(
      spec.kind === 'esplora'
        ? new EsploraProvider(spec, chain)
        : spec.kind === 'blockcypher'
          ? new BlockcypherProvider(spec, chain)
          : spec.kind === 'sochain'
            ? new SochainProvider(spec, chain)
            : new BitcoreProvider(spec, chain, rawHexElsewhere),
    )
  }
  return providers
}

class FailoverClientImpl implements FailoverClient {
  private readonly providers: ProviderApi[]
  private readonly persistKey: string | undefined
  /** index of the provider that served the last successful call */
  private activeIndex = 0

  constructor(providers: ProviderApi[], persistKey?: string, tuning?: FailoverTuning) {
    if (providers.length === 0) throw new Error('FailoverClient requires at least one provider')
    this.providers = providers
    this.persistKey = persistKey
    this.backoffMs = tuning?.backoffMs ?? FailoverClientImpl.BACKOFF_MS
    this.maxWaitMs = tuning?.maxWaitMs ?? FailoverClientImpl.MAX_WAIT_MS
    if (persistKey !== undefined) {
      const preferred = readProviderPref(persistKey)
      if (preferred !== null) {
        // a backup is never the starting provider, even if an older build saved it
        const i = providers.findIndex((p) => p.providerName === preferred && p.backupOnly !== true)
        if (i >= 0) this.activeIndex = i
      }
    }
  }

  activeProvider(): string {
    return this.providers[this.activeIndex]?.providerName ?? 'none'
  }

  hasXpubApi(): boolean {
    // Whether the CURRENT healthy provider supports account queries. None do
    // today, so scanner.ts always takes the per-address path — but the seam is
    // preserved so a future Blockbook backend just works.
    return this.providers[this.activeIndex]?.xpub !== undefined
  }

  /**
   * Per-provider cooldown after a network-level failure (timeout / no HTTP
   * response). Without it, every concurrent scanner request re-tries a
   * black-holed provider and each pays the full request timeout — the live
   * mempool.space outage (2026-08-01) turned every Bitcoin refresh into
   * minutes of stalls. Cooled-down providers are skipped while the cooldown
   * lasts, but always remain as last resort so a chain with one regular
   * provider (Litecoin, testnet4) still gets attempted.
   */
  private static readonly DOWN_COOLDOWN_MS = 60_000
  private downUntil: number[] = []

  /**
   * A rate limit is not an outage. A testnet4 scan used to fail with
   * "Couldn't reach the network data service" (live 2026-10-25): under scan
   * load mempool.space answers some lookups with 429 (CORS-less, so a browser
   * sees only "Load failed") and lets others hang, and its backup
   * mempool.emzy.de rate-limits harder still. Every push-back sent the scan
   * to the other provider, which was refusing too.
   *
   * Push-back from a burstLimited provider pauses that provider for EVERY
   * request, for backoffMs[strikes] (strikes reset on its next success).
   * Push-back is a visible 429 (`rateLimited`), or a network-level failure
   * from a provider that answered within RECENT_OK_MS. A timeout counts only
   * once per request: a second one means the host is down. Requests go to a
   * provider that isn't paused, or wait for the earliest pause to end, within
   * maxWaitMs and MAX_ATTEMPTS. A provider that hasn't answered recently and
   * fails at network level is down, as before (DOWN_COOLDOWN_MS).
   */
  private static readonly RECENT_OK_MS = 30_000
  private static readonly BACKOFF_MS: readonly number[] = [1_500, 4_000, 8_000]
  private static readonly MAX_WAIT_MS = 30_000
  private static readonly MAX_ATTEMPTS = 8
  private readonly backoffMs: readonly number[]
  private readonly maxWaitMs: number
  private lastOkAt: number[] = []
  private pauseUntil: number[] = []
  private strikes: number[] = []

  /**
   * One-time startup probe: ask every provider's tip endpoint at once and
   * start on the first IN THE CONFIGURED ORDER that answers. Without this, a
   * first load during a primary outage sends the whole initial scan burst
   * into a dead host and the user stares at a skeleton while timeouts drain
   * (live incident 2026-08-01). It used to start on whichever answered
   * FIRST, which made the fastest host the daily driver over the configured
   * order (bug audit 2026-10-27, BL8): blockstream.info, listed last for its
   * 700-requests-an-hour cap, could win. All fail → keep the order as it is;
   * run()'s failover handles the rest.
   */
  private probePromise: Promise<void> | null = null

  private ensureProbed(): Promise<void> {
    this.probePromise ??= (async () => {
      // A chain with one regular provider (LTC, testnet4) has no choice to
      // make — skip the probe entirely; a backup is never asked (BlockCypher's
      // hourly budget: every request counts). Dogecoin asks BlockCypher and
      // Bitcore: one tip request each per page load.
      const regular = this.providers.map((_, i) => i).filter((i) => !this.isBackup(i))
      if (regular.length < 2) return
      const session = storeSession()
      const answered = regular.map(async (i) => {
        try {
          const p = this.providers[i]!
          const tip = await Promise.race([
            p.getTipHeight(),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('probe timeout')), 3_500)),
          ])
          if (typeof tip !== 'number' || tip <= 0) return false
          this.lastOkAt[i] = Date.now()
          return true
        } catch {
          return false
        }
      })
      for (const [k, i] of regular.entries()) {
        if (!(await answered[k]!)) continue
        if (i !== this.activeIndex && this.persistKey !== undefined && storeSession() === session) {
          writeProviderPref(this.persistKey, this.providers[i]!.providerName)
        }
        this.activeIndex = i
        return
      }
    })()
    return this.probePromise
  }

  private isBackup(i: number): boolean {
    // a raw-only source is always a backup, whatever it says
    return this.providers[i]?.backupOnly === true || this.isRawOnly(i)
  }

  private isRawOnly(i: number): boolean {
    return this.providers[i]?.rawOnly === true
  }

  /** whether the last answer came from a backup (the regular providers were failing) */
  private lastFromBackup = false

  onBackup(): boolean {
    return this.lastFromBackup
  }

  /**
   * When a provider's pause ends, or 0 once it is over. None is longer than
   * the longest backoff, so one that would end later than that was dated
   * before the device's clock was put back, and is over: it stood until the
   * clock caught up, and every lookup failed meanwhile (2.9.3). A success
   * never ends a pause: with eight lookups out, one that succeeds would end
   * it for the other seven.
   */
  private pauseEnd(i: number, now: number): number {
    const until = this.pauseUntil[i] ?? 0
    return until > now && until - now <= Math.max(...this.backoffMs) ? until : 0
  }

  /** Whether a provider is cooling down after an outage; one dated too far ahead is over, as for a pause. */
  private isCooling(i: number, now: number): boolean {
    const left = (this.downUntil[i] ?? 0) - now
    return left > 0 && left <= FailoverClientImpl.DOWN_COOLDOWN_MS
  }

  /** Active provider first, then healthy rest, then cooled-down last. */
  private order(): number[] {
    const now = Date.now()
    const all = this.providers.map((_, i) => i)
    const ranked = [this.activeIndex, ...all.filter((i) => i !== this.activeIndex)]
    const healthy = ranked.filter((i) => !this.isCooling(i, now))
    const cooling = ranked.filter((i) => this.isCooling(i, now))
    return [...healthy, ...cooling]
  }

  /** A failure with no HTTP response — the kind worth a cooldown. */
  private static isNetworkLevel(err: unknown): boolean {
    if (err instanceof TypeError) return true
    const msg = err instanceof Error ? err.message : String(err)
    return /timed? ?out|abort|load failed|failed to fetch|networkerror/i.test(msg)
  }

  /** A deadline or abort: the host hung rather than refused. */
  private static isTimeout(err: unknown): boolean {
    const name = err instanceof Error ? err.name : ''
    const msg = err instanceof Error ? err.message : String(err)
    return name === 'TimeoutError' || name === 'AbortError' || /timed? ?out|abort/i.test(msg)
  }

  /** Push-back from a burstLimited provider: pause it for every request. */
  private pause(i: number): void {
    // Concurrent requests caught in one burst all report it; count it once.
    const now = Date.now()
    if (this.pauseEnd(i, now) > 0) return
    const strike = this.strikes[i] ?? 0
    this.strikes[i] = strike + 1
    const delay = this.backoffMs[Math.min(strike, this.backoffMs.length - 1)] ?? 0
    this.pauseUntil[i] = now + delay
  }

  /**
   * Run an idempotent read across providers with failover. A provider that
   * answers with an error (5xx and, conservatively, 4xx too; reads are
   * side-effect-free) or is down is skipped for the rest of this request. One
   * that pushes back (see BACKOFF_MS) is paused and retried once the pause
   * ends, unless another provider is free first. Remembers the provider that
   * succeeds as the new active one.
   */
  private async run<T>(
    label: string,
    op: (p: ProviderApi, before: BeforeRequest) => Promise<T>,
    { before, rawTx = false, always = false }: ReadOptions = {},
  ): Promise<T> {
    const session = storeSession()
    await this.ensureProbed()
    let lastErr: unknown
    let allowanceOut = false // a provider was passed over, or cut short, for its hourly allowance
    let hourOut = false // one with a budget of its own (ProviderApi.budgetLimited) failed as it does once that is spent
    let answered = false // a service gave this lookup an HTTP answer, whatever it said
    const giveUpAt = Date.now() + this.maxWaitMs
    const done = new Set<number>() // answered with an error, or down: not retried in this request
    const timedOut = new Set<number>()
    for (let attempts = 0; attempts < FailoverClientImpl.MAX_ATTEMPTS; ) {
      // Nobody waits for the answer any more: nothing more goes out for it,
      // to no provider and after no pause. Eight lookups of a stopped scan
      // went on asking a refusing mempool.space 40 times over 30 s (review
      // 2026-12-23).
      before?.()
      const now = Date.now()
      // a raw-only source is asked for raw transactions and nothing else
      const candidates = this.order().filter((i) => !done.has(i) && (rawTx || !this.isRawOnly(i)))
      if (candidates.length === 0) break
      // With the backup's allowance spent, a host that failed within the last
      // minute isn't asked again for every lookup: a scan of 70 used addresses
      // waited out its 10 s deadline for over three minutes. Once its cooldown
      // ends it is asked first, as ever.
      if (allowanceOut && candidates.every((c) => this.isCooling(c, now))) break
      // A backup steps in only once no regular provider can serve this
      // request (each has failed it or is cooling down); one that is merely
      // paused for a rate limit is waited for instead.
      const regularLeft = candidates.some((c) => !this.isBackup(c) && !this.isCooling(c, now))
      const eligible = regularLeft ? candidates.filter((c) => !this.isBackup(c)) : candidates
      const i = eligible.find((c) => this.pauseEnd(c, now) === 0)
      // A provider with an hourly budget (BlockCypher) isn't spent to dodge
      // the active provider's brief pause: wait for the pause instead (bug
      // audit 2026-10-27, BM6).
      const a = this.activeIndex
      const activeWake = this.pauseEnd(a, now)
      if (
        i !== undefined &&
        i !== a &&
        this.providers[i]?.budgetLimited === true &&
        eligible.includes(a) &&
        activeWake > now &&
        activeWake <= giveUpAt
      ) {
        await new Promise((r) => setTimeout(r, activeWake - now))
        continue
      }
      if (i === undefined) {
        const wake = Math.min(...eligible.map((c) => this.pauseEnd(c, now)))
        if (wake > giveUpAt) break
        await new Promise((r) => setTimeout(r, wake - now))
        continue
      }
      const provider = this.providers[i]
      // A provider that has had its hourly allowance from this page load is
      // passed over: final for this read, and nothing goes out to it. One
      // restore of the public test wallet's practice account sent
      // blockstream.info 753 requests in 25 s while mempool.space was down
      // (2026-12-22), past its 700 or so an hour, which real Bitcoin's backup
      // shares.
      if (!always && allowanceSpent(provider, now)) {
        lastErr = new AllowanceSpent(provider)
        allowanceOut = true
        done.add(i)
        continue
      }
      attempts++
      countSent(provider, now)
      // the same three steps for each request this lookup makes after its first
      const beforeNext = (): void => {
        before?.()
        const at = Date.now()
        if (!always && allowanceSpent(provider, at)) {
          allowanceOut = true
          throw new AllowanceSpent(provider)
        }
        countSent(provider, at)
      }
      try {
        const result = await op(provider, beforeNext)
        // a raw transaction from a raw-only source says nothing of the chain's data services
        if (!this.isRawOnly(i)) this.lastFromBackup = this.isBackup(i)
        if (!this.isBackup(i)) {
          // a backup's success is never remembered: the next request tries
          // the regular providers first again. Nor is anything written once
          // the wallet has locked or been erased since (bug audit BL9).
          if (this.activeIndex !== i && this.persistKey !== undefined && storeSession() === session) {
            writeProviderPref(this.persistKey, provider.providerName)
          }
          this.activeIndex = i
        }
        this.downUntil[i] = 0
        this.lastOkAt[i] = Date.now()
        this.strikes[i] = 0
        return result
      } catch (err) {
        lastErr = err
        const burst = provider.burstLimited === true
        const visible429 = (err as { rateLimited?: unknown } | null)?.rateLimited === true
        const networkLevel = FailoverClientImpl.isNetworkLevel(err)
        // by the kind of error, never its words: a 504 whose page says
        // "timeout" is an answer too
        const silent = err instanceof TypeError || /^(?:Timeout|Abort)Error$/.test(err instanceof Error ? err.name : '')
        if (!silent || visible429) answered = true
        // An answer dated ahead came before the clock was put back: by more
        // than this, it says nothing of now. Clocks are put right by a second
        // or two all the time, and an answer just before that is a recent one.
        const recentlyOk = Math.abs(Date.now() - (this.lastOkAt[i] ?? -Infinity)) < FailoverClientImpl.RECENT_OK_MS
        const timeout = networkLevel && FailoverClientImpl.isTimeout(err)
        // A spent hour answers at once, with a 429 the browser may show only
        // as a failed request: never as a timeout, and not to a device that is
        // offline, whose every request fails so.
        const refused = networkLevel && !timeout && globalThis.navigator?.onLine !== false
        if (provider.budgetLimited === true && (visible429 || refused)) hourOut = true
        // A visible 429 is push-back from any provider (Bitcore's limiter
        // answers 429 with CORS: it was handled as an outage and sent the
        // scan to BlockCypher's budget; bug audit 2026-10-27, BM6) except
        // one with an hourly budget, where a 429 means the hour is spent; a
        // bare network error counts only from a burst-limited one.
        const pushBack =
          (visible429 && provider.budgetLimited !== true) ||
          (burst && networkLevel && recentlyOk && !(timeout && timedOut.has(i)))
        if (pushBack) {
          if (timeout) timedOut.add(i)
          this.pause(i)
          continue
        }
        if (networkLevel) this.downUntil[i] = Date.now() + FailoverClientImpl.DOWN_COOLDOWN_MS
        done.add(i)
      }
    }
    // a lookup nobody waits for any more has been stopped, it has not failed
    before?.()
    // The wallet's own limit, not the service's: "in a few minutes" would be
    // wrong, since the count falls as the hour goes by.
    if (allowanceOut) {
      throw new Error(
        `Couldn't reach the network data service, and its backup has had all the requests this wallet sends it ` +
          `in an hour. Your coins are safe; try again later (it can take up to an hour).`,
      )
    }
    // Network-level failures ("Load failed" / "Failed to fetch" / timeouts)
    // are also what a CORS-less rate-limit response looks like from a browser —
    // BlockCypher's 429s carry no CORS headers. Say something a human can act on.
    const detail = lastErr instanceof Error ? lastErr.message : String(lastErr)
    // No error at all: it waited out other requests' pauses until its time was
    // up, and asked nobody (the clock put forward meanwhile does that). Nor is
    // a web page an answer: it is what stands before the service saying it is
    // down or busy, and a card showed its source (2.9.3). Sent as a success it
    // is no JSON, which each browser says in words of its own.
    const networky =
      lastErr === undefined ||
      lastErr instanceof SyntaxError ||
      (lastErr as { rateLimited?: unknown } | null)?.rateLimited === true ||
      /load failed|failed to fetch|networkerror|timed? ?out|abort|malformed response|<(?:!doctype|html|head|body)\b/i.test(detail) ||
      // a page needn't open with one of those: "<h1>Service Unavailable</h1>"
      /^(?:[\w.-]+: )?</.test(detail)
    // A spent hour is said whatever the service asked after it answered: with
    // BlockCypher's gone, Dogecoin's card showed Bitcore's error page.
    if (!networky && !hourOut) throw new Error(`All providers failed for ${label}: ${detail}`)
    // Not one service answered. With Wi-Fi on and no internet behind it, that
    // is what every request does, at once, and so does BlockCypher's spent
    // hour (its 429 carries no CORS headers): the wallet can't tell the two
    // apart, so it names the connection first, which the person can check
    // (review 2026-12-24: it blamed the hour alone).
    if (!answered && lastErr !== undefined) {
      throw new Error(
        `Couldn't reach the network data service. Check your internet connection and try again. If the connection works, ` +
          `the service may be ${hourOut ? 'busy or at its hourly limit, which can take up to an hour to clear' : 'busy: try again in a few minutes'}. ` +
          `Your coins are safe.`,
      )
    }
    // BlockCypher's hour comes back when the hour is over, not in a few
    // minutes (2.9.3): the words the send and swap forms have for it.
    throw new Error(
      `Couldn't reach the network data service — it may be busy or ${hourOut ? 'at its hourly limit' : 'rate-limited'}. ` +
        `Your coins are safe; try again in a few minutes.${hourOut ? ' It can take up to an hour.' : ''}`,
    )
  }

  getAddressStats(address: string, before?: BeforeRequest) {
    return this.run('getAddressStats', (p, next) => p.getAddressStats(address, next), { before })
  }

  getAddressUtxos(address: string, session?: number, before?: BeforeRequest): Promise<Utxo[]> {
    return this.run('getAddressUtxos', (p, next) => p.getAddressUtxos(address, session, next), { before })
  }

  getAddressTxs(address: string, before?: BeforeRequest): Promise<RawTxInfo[]> {
    return this.run('getAddressTxs', (p, next) => p.getAddressTxs(address, next), { before })
  }

  getRawTxHex(txid: string, before?: BeforeRequest): Promise<string> {
    return this.run('getRawTxHex', (p) => p.getRawTxHex(txid), { rawTx: true, before })
  }

  getTxOutspends(txid: string): Promise<{ spent: boolean; txid: string | null; confirmed: boolean }[]> {
    return this.run('getTxOutspends', (p) => {
      if (p.getTxOutspends === undefined) throw new Error(`${p.providerName}: outspends unsupported`)
      return p.getTxOutspends(txid)
    })
  }

  getTxFee(txid: string): Promise<bigint | null> {
    return this.run('getTxFee', (p) => {
      if (p.getTxFee === undefined) throw new Error(`${p.providerName}: tx fee lookup unsupported`)
      return p.getTxFee(txid)
    })
  }

  getTipHeight(before?: BeforeRequest): Promise<number> {
    return this.run('getTipHeight', (p) => p.getTipHeight(), { before })
  }

  txSeen(txid: string): Promise<boolean> {
    // never refused for an allowance: unanswered, a retry can't learn that
    // the first try went through after all (review 2026-12-23)
    return this.run('txSeen', (p) => p.txSeen(txid), { always: true })
  }

  getFeeOptions(before?: BeforeRequest): Promise<FeeOption[]> {
    return this.run('getFeeOptions', (p, next) => p.getFeeOptions(next), { before })
  }

  /**
   * Broadcast is NOT a blind read-style failover: double-sending a signed tx to
   * two backends is harmless on-chain (same txid) but a rejection from the first
   * node is authoritative and must be shown, not masked by a second attempt.
   *
   * Rule: try the active provider; if it returns ANY HTTP response — success or
   * error — stop there. Only a CLEAR network failure (fetch rejects with a
   * TypeError: DNS/connection/CORS, so nothing ever reached a node) is safe to
   * retry on the next provider.
   */
  async broadcast(txHex: string): Promise<string> {
    let lastNetworkErr: unknown
    for (const i of this.order()) {
      if (this.isRawOnly(i)) continue
      const provider = this.providers[i]
      try {
        // counted against an hourly allowance, never refused for it: a send
        // is the user's own, and rare
        countSent(provider, Date.now())
        const txid = await provider.broadcast(txHex)
        if (!this.isBackup(i)) this.activeIndex = i
        return txid
      } catch (err) {
        if (err instanceof TypeError) {
          // Network/CORS: the request never reached a node — safe to try next.
          lastNetworkErr = err
          continue
        }
        // An HTTP response came back (even a rejection). Surface it; do NOT
        // fail over — the tx may already be in the first node's mempool.
        // After an earlier provider's network error it proves nothing about
        // that provider, which may have taken the bytes before its answer
        // was lost: say so, and broadcastUtxo keeps the record (review
        // 2026-10-28; a 429 here used to read as "nothing was sent").
        if (lastNetworkErr !== undefined && err instanceof Error) {
          throw Object.assign(err, { afterNetworkError: true })
        }
        throw err
      }
    }
    const detail = lastNetworkErr instanceof Error ? lastNetworkErr.message : String(lastNetworkErr)
    throw new Error(`Broadcast failed: could not reach any provider (${detail})`)
  }

  // -- Account (xpub) surface -------------------------------------------------
  // No configured provider implements XpubApi today. scanner.ts checks
  // hasXpubApi() (false) and never calls these; they throw clearly if it does.

  scanXpub: FailoverClient['scanXpub'] = async (xpub: string) => {
    const provider = this.providers.find((p) => p.xpub !== undefined)
    if (!provider || !provider.xpub) {
      throw new Error(
        'Account (xpub) queries are not supported by any provider for this chain; ' +
          'use per-address scanning.',
      )
    }
    return provider.xpub.scanXpub(xpub)
  }

  getXpubUtxos: FailoverClient['getXpubUtxos'] = async (xpub: string): Promise<AccountUtxo[]> => {
    const provider = this.providers.find((p) => p.xpub !== undefined)
    if (!provider || !provider.xpub) {
      throw new Error(
        'Account (xpub) queries are not supported by any provider for this chain; ' +
          'use per-address scanning.',
      )
    }
    return provider.xpub.getXpubUtxos(xpub)
  }
}

/**
 * Construct a FailoverClient from an explicit provider list. Used by getClient
 * and by tests that want to force a specific ordering (e.g. bad-first failover).
 * `tuning` shortens the rate-limit backoff for tests.
 */
export function createFailoverClient(
  providers: ProviderApi[],
  persistKey?: string,
  tuning?: FailoverTuning,
): FailoverClient {
  return new FailoverClientImpl(providers, persistKey, tuning)
}

/** Rate-limit timing overrides (tests only). */
export interface FailoverTuning {
  /** pause after the 1st, 2nd, 3rd+ push-back in a row */
  backoffMs?: readonly number[]
  /** longest one request waits for paused providers before giving up */
  maxWaitMs?: number
}

const clients = new Map<ChainId, FailoverClient>()

/** Return the FailoverClient for a chain, constructing it once per chain id. */
export function getClient(chain: ChainConfig): FailoverClient {
  const existing = clients.get(chain.id)
  if (existing) return existing
  const client = createFailoverClient(buildProviders(chain), chain.id)
  // a chain signed with its funding transactions keeps them on the device;
  // a complete scan of its coins says which it still needs (rawtxcache.ts)
  if (chain.addressType === 'p2pkh') client.rawTxPruner = (session) => rawTxPruner(chain.id, session)
  clients.set(chain.id, client)
  return client
}
