// USD spot prices via Coinbase's public API. Response shape (verified live):
//   GET https://api.coinbase.com/v2/prices/{SYM}-USD/spot
//   -> { "data": { "amount": "64690.715", "base": "BTC", "currency": "USD" } }
//
// Plus fetchPriceHistory: ~7d USD series for the sparklines, from CoinGecko
// (keyless, CORS-open) with a Coinbase-candles fallback.

import type { PricePoint } from './types'

interface CacheEntry {
  price: number
  /** When it was read, by the device's clock (Date.now). */
  fetchedAt: number
  /** When it was read, by the page's monotonic clock; null where there is none. */
  fetchedPerf: number | null
}

const CACHE_TTL_MS = 60_000

const cache = new Map<string, CacheEntry>()

/** The page's monotonic clock in ms (performance.now), or null where it has none. */
function monotonicNow(): number | null {
  try {
    if (typeof performance === 'undefined' || typeof performance.now !== 'function') return null
    const t = performance.now()
    return Number.isFinite(t) ? t : null
  } catch {
    return null
  }
}

/**
 * Whether a cached read is still under `ttl` old. Both ages must be at least
 * zero and under `ttl`: the one by the device's clock and the one by the
 * monotonic clock. The monotonic age catches a device clock changed since
 * the read (set back, or set right after running ahead: a price read "in the
 * future" is not kept until the clock catches up with it). The device-clock
 * age catches sleep, during which the monotonic clock may pause. Where there
 * is no monotonic clock, the device's clock alone decides. Any age that
 * can't be told is stale.
 */
function stillFresh(fetchedAt: number, fetchedPerf: number | null, ttl: number): boolean {
  const wall = Date.now() - fetchedAt
  if (!(wall >= 0 && wall < ttl)) return false
  if (fetchedPerf === null) return true
  const now = monotonicNow()
  if (now === null) return true
  const mono = now - fetchedPerf
  return mono >= 0 && mono < ttl
}

interface CoinbaseSpotResponse {
  data?: { amount?: string }
}

/**
 * Fetch USD spot prices for the given symbols (e.g. ['BTC', 'DOGE']).
 * Fetches run in parallel with a 60-second in-memory cache. Any symbol that
 * fails to fetch or parse is simply omitted from the result — never throws.
 */
export async function fetchPrices(symbols: string[]): Promise<Record<string, number>> {
  const result: Record<string, number> = {}
  await Promise.all(
    symbols.map(async (symbol) => {
      const cached = cache.get(symbol)
      // Under a minute old by both clocks (stillFresh): an age below zero
      // means a clock was set back, stale and never fresh.
      if (cached && stillFresh(cached.fetchedAt, cached.fetchedPerf, CACHE_TTL_MS)) {
        result[symbol] = cached.price
        return
      }
      try {
        const res = await fetch(
          `https://api.coinbase.com/v2/prices/${encodeURIComponent(symbol)}-USD/spot`,
        )
        if (!res.ok) return
        const json = (await res.json()) as CoinbaseSpotResponse
        const price = Number(json.data?.amount)
        if (!Number.isFinite(price) || price <= 0) return
        cache.set(symbol, { price, fetchedAt: Date.now(), fetchedPerf: monotonicNow() })
        result[symbol] = price
      } catch {
        // network/parse failure -> omit this symbol
      }
    }),
  )
  return result
}

// ===========================================================================
// fetchPriceHistory — ~7 days of USD points for a compact sparkline
// ===========================================================================

const HISTORY_CACHE_TTL_MS = 10 * 60_000 // 10 minutes
const SPARKLINE_MAX_POINTS = 48
const SEVEN_DAYS_SEC = 7 * 24 * 60 * 60

/**
 * Wallet symbol -> CoinGecko coin id. Every symbol a card draws a sparkline
 * for needs one here or below (SolCard: SOL; the BNB card: BNB; check-amounts
 * G); a symbol in neither gets no history and its card no sparkline.
 */
const COINGECKO_ID: Record<string, string> = {
  BTC: 'bitcoin',
  DOGE: 'dogecoin',
  LTC: 'litecoin',
  USDC: 'usd-coin',
  ETH: 'ethereum',
  SOL: 'solana',
  BNB: 'binancecoin',
}

/**
 * Wallet symbol -> Coinbase Exchange product id (fallback source). BNB and
 * USDC have CoinGecko alone: Coinbase Exchange quotes USDC in no USD product
 * (its product list of 2026-12-22 has USDC against AUD, BRL, CAD, EUR, GBP,
 * INR and SGD only), so the USDC-USD fallback answered 404 every time.
 */
const COINBASE_PRODUCT: Record<string, string> = {
  BTC: 'BTC-USD',
  DOGE: 'DOGE-USD',
  LTC: 'LTC-USD',
  ETH: 'ETH-USD',
  SOL: 'SOL-USD',
}

interface HistoryCacheEntry {
  points: PricePoint[]
  /** As CacheEntry's: by the device's clock, and by the monotonic one. */
  fetchedAt: number
  fetchedPerf: number | null
}

const historyCache = new Map<string, HistoryCacheEntry>()

interface CoinGeckoMarketChart {
  prices?: [number, number][]
}

/**
 * ~7 days of daily-ish USD price points for one symbol, oldest-first.
 * CoinGecko is primary; on any failure a Coinbase 6-hour-candle series is
 * tried, for a coin COINBASE_PRODUCT names. Result is downsampled to <= 48
 * points for a compact sparkline. Never
 * throws — returns [] if both sources fail (and does not cache the empty
 * result, so the next call retries). Successful results are cached 10 minutes.
 */
export async function fetchPriceHistory(symbol: string): Promise<PricePoint[]> {
  const cached = historyCache.get(symbol)
  // Under ten minutes old by both clocks, as for spot prices (stillFresh)
  if (cached && stillFresh(cached.fetchedAt, cached.fetchedPerf, HISTORY_CACHE_TTL_MS)) {
    return cached.points
  }

  let points = await fetchFromCoinGecko(symbol)
  if (points.length === 0) points = await fetchFromCoinbase(symbol)
  if (points.length === 0) return []

  const compact = downsample(points, SPARKLINE_MAX_POINTS)
  historyCache.set(symbol, { points: compact, fetchedAt: Date.now(), fetchedPerf: monotonicNow() })
  return compact
}

async function fetchFromCoinGecko(symbol: string): Promise<PricePoint[]> {
  const id = COINGECKO_ID[symbol]
  if (!id) return []
  try {
    const res = await fetch(
      `https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=7`,
    )
    if (!res.ok) return []
    const json = (await res.json()) as CoinGeckoMarketChart
    const rows = json.prices ?? []
    const points: PricePoint[] = []
    for (const row of rows) {
      const ms = row[0]
      const usd = row[1]
      if (!Number.isFinite(ms) || !Number.isFinite(usd) || usd <= 0) continue
      points.push({ t: Math.floor(ms / 1000), p: usd })
    }
    return points
  } catch {
    return []
  }
}

async function fetchFromCoinbase(symbol: string): Promise<PricePoint[]> {
  const product = COINBASE_PRODUCT[symbol]
  if (!product) return []
  try {
    // granularity 21600s = 6h candles; rows are [t, low, high, open, close, vol]
    // and arrive newest-first.
    const res = await fetch(
      `https://api.exchange.coinbase.com/products/${product}/candles?granularity=21600`,
    )
    if (!res.ok) return []
    const rows = (await res.json()) as number[][]
    if (!Array.isArray(rows)) return []
    const cutoff = Math.floor(Date.now() / 1000) - SEVEN_DAYS_SEC
    const points: PricePoint[] = []
    for (const row of rows) {
      const t = row[0]
      const close = row[4]
      if (!Number.isFinite(t) || !Number.isFinite(close) || close <= 0) continue
      if (t < cutoff) continue // keep the last ~7 days only
      points.push({ t, p: close })
    }
    // Coinbase returns newest-first; sparklines want oldest-first.
    points.sort((a, b) => a.t - b.t)
    return points
  } catch {
    return []
  }
}

/** Keep at most `max` points, always preserving the newest one. */
function downsample(points: PricePoint[], max: number): PricePoint[] {
  if (points.length <= max) return points
  const step = Math.ceil(points.length / max)
  const out: PricePoint[] = []
  for (let i = 0; i < points.length; i += step) out.push(points[i])
  const last = points[points.length - 1]
  if (out.length === 0 || out[out.length - 1].t !== last.t) out.push(last)
  return out
}
