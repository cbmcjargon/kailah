// When the wallet's price feed gave a price, and whether that is recent
// enough for a check that leans on it (audit 2026-12-16, engines-6).
//
// fetchPrices (prices.ts) leaves out a symbol it couldn't read, and App keeps
// the last value it had, so without a stamp a price could be hours old with
// nothing saying so. App stamps each price it is given, by the device's clock
// and by the page's monotonic clock (performance.now), which a change of the
// device's clock doesn't move.
//
//   priceStampNow(): PriceStamp                              — both clocks now
//   priceFresh(stamp, maxAgeMs, now?): boolean               — under maxAgeMs old by both

/** When the price feed gave a price. */
export interface PriceStamp {
  /** Date.now() then */
  at: number
  /** performance.now() then; null where the page has no monotonic clock */
  mono: number | null
}

export function priceStampNow(): PriceStamp {
  let mono: number | null = null
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      const t = performance.now()
      if (Number.isFinite(t)) mono = t
    }
  } catch {
    // no monotonic clock: the device's clock alone decides
  }
  return { at: Date.now(), mono }
}

/**
 * Whether a price stamped `stamp` is under `maxAgeMs` old. Its age by the
 * device's clock must be at least zero and under the limit (below zero, the
 * clock was set back since and nothing tells the price's age), and so must
 * its age by the monotonic clock when both readings have one: that catches a
 * device clock set back by less than the time since, and the device's age
 * catches sleep, during which the monotonic clock may pause. No stamp, no
 * fresh price.
 */
export function priceFresh(stamp: PriceStamp | undefined, maxAgeMs: number, now: PriceStamp = priceStampNow()): boolean {
  if (stamp === undefined) return false
  const wall = now.at - stamp.at
  if (!(wall >= 0 && wall < maxAgeMs)) return false
  if (stamp.mono === null || now.mono === null) return true
  const mono = now.mono - stamp.mono
  return mono >= 0 && mono < maxAgeMs
}
