// BlockCypher ProviderApi implementation: Dogecoin mainnet (beside Bitcore,
// which borrows its raw transactions) and Litecoin mainnet (the last backup,
// behind litecoinspace.org and Bitcore).
//
// BUDGET WARNING: the free tier allows only ~100-200 requests per HOUR (not per
// second) per IP, shared by every chain it serves — every call here is
// precious. Requests to the host queue behind ONE 500ms gate shared by all
// instances, legacy (p2pkh) funding txs' raw hex is fetched at most once each
// per device (rawtxcache.ts; segwit needs none), and history paging is capped. Callers should cache
// aggressively on top of this; Litecoin reaches it only while its primary is
// failing (ProviderApi.backupOnly).
//
// Endpoint shapes verified live (2026-07-20):
//   /addrs/{a}/balance                      -> { balance, unconfirmed_balance,
//                                                n_tx, unconfirmed_n_tx, final_n_tx }
//   /addrs/{a}?unspentOnly=true&includeScript=true&limit=2000
//                                           -> { txrefs?, unconfirmed_txrefs? }
//   /addrs/{a}/full?limit=50[&before=H]     -> { hasMore?, txs:[...] }
//   /txs/{hash}?includeHex=true             -> { hash, hex }
//   {base} (chain root)                     -> { name, height, hash,
//                                                high/medium/low_fee_per_kb }
//                                                (LTC fees verified 2026-10-26)
//   POST /txs/push {"tx": hex}              -> { tx:{ hash } }; errors {"error"}

import type {
  Balance,
  BeforeRequest,
  ChainConfig,
  ChainId,
  FeeOption,
  ProviderApi,
  ProviderSpec,
  RawTxInfo,
  Utxo,
  XpubApi,
} from './types'
import { namesTx, toRate } from './esplora'
import { cachedRawTx, rememberRawTx } from './rawtxcache'

// ---------------------------------------------------------------------------
// Wire shapes

interface BcBalance {
  balance: number
  unconfirmed_balance: number
  n_tx?: number
  unconfirmed_n_tx?: number
  final_n_tx?: number
}

interface BcTxref {
  tx_hash: string
  tx_output_n: number
  value: number
}

interface BcAddressUnspent {
  txrefs?: BcTxref[]
  unconfirmed_txrefs?: BcTxref[]
}

interface BcInput {
  prev_hash?: string
  output_index?: number
  output_value?: number
  addresses?: string[] | null
  sequence?: number
}

interface BcOutput {
  value: number
  addresses?: string[] | null
  script?: string
}

interface BcFullTx {
  hash: string
  /** how many inputs and outputs the transaction really has (the lists may be cut short) */
  vin_sz?: number
  vout_sz?: number
  block_height?: number
  confirmed?: string
  received?: string
  fees?: number
  inputs: BcInput[]
  outputs: BcOutput[]
}

interface BcAddressFull {
  hasMore?: boolean
  txs?: BcFullTx[]
}

interface BcTxHex {
  hash: string
  hex?: string
}

interface BcChainInfo {
  height: number
  /** smallest units per 1000 bytes */
  high_fee_per_kb?: number
  medium_fee_per_kb?: number
  low_fee_per_kb?: number
}

interface BcPushResult {
  tx?: { hash?: string }
}

// Space every request to the host >= 500ms apart, across all chains' instances.
const MIN_REQUEST_GAP_MS = 500
// Dogecoin does not implement BIP125 replace-by-fee; Litecoin does.
const NO_BIP125: ReadonlySet<ChainId> = new Set<ChainId>(['doge'])
// Cap history paging: two /full pages (~100 txs) is plenty for a personal
// wallet and bounds free-tier spend.
const MAX_TX_PAGES = 2
// Inputs and outputs served per transaction. BlockCypher's default is 20, so
// an exchange's batch payout lost the output paying us and read "Received 0
// DOGE" (bug audit 2026-10-27, BM7). A transaction with more than this is
// marked partial: its amount is shown as unknown, never as a wrong number.
const TX_IO_LIMIT = 500

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// One queue per host: callers take turns, so concurrent requests (a Litecoin
// failover scan, a Dogecoin poll) never fire together and blow the per-second
// limit, and Dogecoin and Litecoin spend the same budget at one pace. No turn
// waits longer than the gap itself: with the device's clock put back 30 minutes
// while the wallet was open, every request waited that much longer, and a
// payment left half an hour after its Confirm (2.9.3).
const lastRequestAt = new Map<string, number>()
const queues = new Map<string, Promise<void>>()

function throttle(host: string): Promise<void> {
  const turn = (queues.get(host) ?? Promise.resolve()).then(async () => {
    const wait = Math.min(MIN_REQUEST_GAP_MS, (lastRequestAt.get(host) ?? 0) + MIN_REQUEST_GAP_MS - Date.now())
    if (wait > 0) await sleep(wait)
    lastRequestAt.set(host, Date.now())
  })
  queues.set(host, turn)
  return turn
}

/** BlockCypher uses block_height -1 for unconfirmed txs. */
function heightOrNull(h: number | undefined): number | null {
  return typeof h === 'number' && h > 0 ? h : null
}

/** ISO-8601 timestamp -> unix seconds, or null. */
function isoToSeconds(iso: string | undefined): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
}

export class BlockcypherProvider implements ProviderApi {
  readonly providerName = 'blockcypher'
  // No account (xpub) endpoint on the free tier — keep the seam open.
  readonly xpub: XpubApi | undefined = undefined
  readonly backupOnly: boolean
  readonly budgetLimited = true

  private readonly base: string
  private readonly host: string
  private readonly chain: ChainConfig

  constructor(spec: ProviderSpec, chain: ChainConfig) {
    this.chain = chain
    this.base = spec.base
    this.host = new URL(spec.base).host
    this.backupOnly = spec.backupOnly === true
  }

  private async getJson<T>(path: string): Promise<T> {
    await throttle(this.host)
    // Hard deadline so an unreachable BlockCypher fails over in seconds
    // instead of stalling the scan for the browser's connect timeout.
    const signal =
      typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
        ? AbortSignal.timeout(15_000)
        : undefined
    // The browser keeps no copy: the path names the wallet's addresses, and
    // its own cache, on disk in the clear, outlasts a lock and an erase
    // (audit 2026-12-16, r2storage-1).
    const res = await fetch(this.base + path, { cache: 'no-store', signal })
    const text = await res.text()
    if (!res.ok) {
      // BlockCypher error bodies are usually {"error":"..."}; surface the reason.
      let reason = text.trim().slice(0, 200)
      try {
        const parsed = JSON.parse(text) as { error?: string }
        if (parsed.error) reason = parsed.error
      } catch {
        // keep raw body text
      }
      throw Object.assign(
        new Error(reason ? `blockcypher: ${reason}` : `blockcypher API error (HTTP ${res.status})`),
        // an explicit not-found, which txSeen reads as "not seen"
        res.status === 404 ? { notFound: true } : {},
      )
    }
    return JSON.parse(text) as T
  }

  async txSeen(txid: string): Promise<boolean> {
    try {
      const tx = await this.getJson<{ hash?: unknown } | null>(`/txs/${encodeURIComponent(txid)}?limit=1&instart=0&outstart=0`)
      // a 200 counts only when it holds the transaction itself (review 2026-12-24)
      if (!namesTx(tx?.hash, txid)) throw new Error('blockcypher: malformed response (transaction)')
      return true
    } catch (e) {
      if ((e as { notFound?: unknown } | null)?.notFound === true) return false
      throw e
    }
  }

  // -------------------------------------------------------------------------
  // AddressApi

  async getAddressStats(address: string): Promise<{ balance: Balance; txCount: number }> {
    const info = await this.getJson<BcBalance>(
      `/addrs/${encodeURIComponent(address)}/balance`,
    )
    // BlockCypher returns balances as JSON numbers. Above ~90M DOGE (koinu >
    // Number.MAX_SAFE_INTEGER) precision would be lost — irrelevant for a
    // personal wallet.
    const txCount =
      info.final_n_tx ?? (info.n_tx ?? 0) + (info.unconfirmed_n_tx ?? 0)
    return {
      balance: {
        confirmed: BigInt(info.balance),
        unconfirmed: BigInt(info.unconfirmed_balance),
      },
      txCount,
    }
  }

  async getAddressUtxos(address: string, session?: number, before?: BeforeRequest): Promise<Utxo[]> {
    const info = await this.getJson<BcAddressUnspent>(
      `/addrs/${encodeURIComponent(address)}?unspentOnly=true&includeScript=true&limit=2000`,
    )
    // Include unconfirmed so the wallet can spend its own pending change;
    // tag confirmed vs mempool so RBF bumps can keep their extras confirmed.
    const refs = [
      ...(info.txrefs ?? []).map((r) => ({ r, confirmed: true })),
      ...(info.unconfirmed_txrefs ?? []).map((r) => ({ r, confirmed: false })),
    ]
    const utxos: Utxo[] = refs.map(({ r, confirmed }) => ({
      txid: r.tx_hash,
      vout: r.tx_output_n,
      value: BigInt(r.value),
      confirmed,
    }))

    // Legacy (p2pkh) signing needs each funding tx's full raw hex. Fetch each
    // DISTINCT txid once per device (rawtxcache.ts keeps the bytes once they
    // hash to their txid, encrypted, across unlocks), through the throttle, to
    // conserve the hourly budget. Segwit signing only needs the prevout amount
    // (as in esplora.ts).
    if (this.chain.addressType === 'p2wpkh') return utxos
    for (const txid of [...new Set(utxos.map((u) => u.txid))]) {
      if (cachedRawTx(txid) !== undefined) continue
      before?.()
      const tx = await this.getJson<BcTxHex>(`/txs/${encodeURIComponent(txid)}?includeHex=true`)
      if (!tx.hex) {
        throw new Error(`blockcypher did not return raw hex for tx ${txid}`)
      }
      // kept on the device only for a scan that said which unlock it began in (AddressApi)
      if (!rememberRawTx(txid, tx.hex, session === undefined ? undefined : { session, chain: this.chain.id })) {
        throw new Error(`blockcypher returned bytes that are not tx ${txid}`)
      }
    }
    for (const u of utxos) u.rawTxHex = cachedRawTx(u.txid)
    return utxos
  }

  async getAddressTxs(address: string, before?: BeforeRequest): Promise<RawTxInfo[]> {
    const enc = encodeURIComponent(address)
    const collected = new Map<string, RawTxInfo>()
    let below: number | undefined

    for (let page = 0; page < MAX_TX_PAGES; page += 1) {
      if (page > 0) before?.()
      const q = below !== undefined ? `&before=${below}` : ''
      const info = await this.getJson<BcAddressFull>(`/addrs/${enc}/full?limit=50&txlimit=${TX_IO_LIMIT}${q}`)
      const txs = info.txs ?? []
      for (const t of txs) {
        if (!collected.has(t.hash)) collected.set(t.hash, toRawTxInfo(t, !NO_BIP125.has(this.chain.id)))
      }
      if (!info.hasMore || txs.length === 0) break
      // `before` is exclusive (returns txs strictly below this height); seed the
      // next page from the lowest confirmed height we've seen.
      const heights = txs
        .map((t) => t.block_height)
        .filter((h): h is number => typeof h === 'number' && h > 0)
      if (heights.length === 0) break
      below = Math.min(...heights)
    }

    return [...collected.values()]
  }

  async getRawTxHex(txid: string): Promise<string> {
    const cached = cachedRawTx(txid)
    if (cached !== undefined) return cached
    const tx = await this.getJson<BcTxHex>(`/txs/${encodeURIComponent(txid)}?includeHex=true`)
    if (!tx.hex) throw new Error(`blockcypher did not return raw hex for tx ${txid}`)
    // kept in memory only if they hash to the txid (a legacy tx; segwit bytes
    // never do): asked on a scan's behalf (Bitcore's), it can't know which
    // unlock asked, so the scan keeps them on the device (rawtxcache.ts)
    rememberRawTx(txid, tx.hex)
    return tx.hex
  }

  async getTipHeight(): Promise<number> {
    // The chain root (base with no sub-path) returns { height, ... }.
    const info = await this.getJson<BcChainInfo>('')
    return info.height
  }

  async getFeeOptions(): Promise<FeeOption[]> {
    // DOGE: no fee-estimation call — the chain config carries a flat rate.
    const fixed = this.chain.fixedFeeRate
    if (fixed !== undefined) return [{ label: 'Standard', eta: '~1 min', rate: fixed }]
    // LTC: the chain root's per-1000-byte estimates, as per-vbyte rates with
    // the same rounding, floor and cap as esplora's.
    const info = await this.getJson<BcChainInfo>('')
    const perVb = (perKb: number | undefined): bigint => {
      if (typeof perKb !== 'number' || !(perKb > 0)) {
        throw new Error(`blockcypher returned no fee estimate for ${this.chain.name}`)
      }
      return toRate(perKb / 1000)
    }
    return [
      { label: 'Fast', eta: '~10 min', rate: perVb(info.high_fee_per_kb) },
      { label: 'Normal', eta: '~30 min', rate: perVb(info.medium_fee_per_kb) },
      { label: 'Slow', eta: '~1 hour', rate: perVb(info.low_fee_per_kb) },
    ]
  }

  async broadcast(txHex: string): Promise<string> {
    await throttle(this.host)
    // A deadline like esplora's: a push that never answers must end, not
    // hold the "Broadcasting…" screen forever (bug audit 2026-10-27, BL4).
    // A timed-out broadcast is ambiguous, and the in-flight ledger treats it
    // so (utxosend.ts).
    const res = await fetch(`${this.base}/txs/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tx: txHex }),
      ...(typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal && { signal: AbortSignal.timeout(20_000) }),
      cache: 'no-store',
    })
    // fetch's TypeError (network) is left to propagate so api.ts can tell a
    // never-sent broadcast from a node rejection.
    const text = await res.text()
    if (!res.ok) {
      let message = text.trim()
      try {
        const parsed = JSON.parse(text) as { error?: unknown } | null
        if (typeof parsed?.error === 'string' && parsed.error !== '') message = parsed.error
      } catch {
        // keep raw body text
      }
      // Bounded, as the others' are: the failure card shows it. The fee a
      // replacement must beat stands past the cut once the node names a
      // transaction, so it is kept on its own (review 2026-12-24).
      const floor = /less fees than conflicting txs;\s*\d{1,12}(?:\.\d{1,12})?\s*<\s*\d{1,12}(?:\.\d{1,12})?(?![\d.])/i.exec(message)
      if (message.length > 300) message = floor !== null ? `insufficient fee, rejecting replacement; ${floor[0]}` : message.slice(0, 300)
      throw new Error(message || `Broadcast failed (HTTP ${res.status})`)
    }
    let hash: unknown
    try {
      hash = (JSON.parse(text) as BcPushResult | null)?.tx?.hash
    } catch {
      hash = undefined
    }
    if (typeof hash !== 'string' || hash === '') throw new Error('Broadcast response did not include a transaction hash')
    return hash
  }
}

// ---------------------------------------------------------------------------
// BlockCypher /full tx -> normalized RawTxInfo

function toRawTxInfo(t: BcFullTx, bip125: boolean): RawTxInfo {
  return {
    txid: t.hash,
    height: heightOrNull(t.block_height),
    time: isoToSeconds(t.confirmed) ?? isoToSeconds(t.received),
    fee: typeof t.fees === 'number' ? BigInt(t.fees) : null,
    inputs: t.inputs.map((i) => ({
      address: i.addresses?.[0] ?? null,
      value: BigInt(i.output_value ?? 0),
      prevTxid: i.prev_hash ?? null,
      // output_index 0 is valid — only a missing field maps to null.
      prevVout: typeof i.output_index === 'number' ? i.output_index : null,
    })),
    outputs: t.outputs.map((o) => ({
      address: o.addresses?.[0] ?? null,
      value: BigInt(o.value),
    })),
    // BIP125: any input with sequence < 0xfffffffe signals replaceability
    // (never on Dogecoin, which doesn't implement it).
    rbfSignaled:
      bip125 && t.inputs.some((i) => typeof i.sequence === 'number' && i.sequence < 0xfffffffe),
    ...(((t.vin_sz ?? 0) > t.inputs.length || (t.vout_sz ?? 0) > t.outputs.length) && { partial: true as const }),
  }
}
