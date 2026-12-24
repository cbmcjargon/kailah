// Payment alerts for the account-model engines (EVM, Solana, TRON): which
// part of a balance that grew is a payment to announce. Kept out of App.tsx
// so the rules can be tested (check-amounts D5).
//
//   - Each asset that grew alerts once, measured from the last balance
//     alerted or shown, so two refreshes in flight can't both announce one
//     payment (bug audit 2026-10-27, BL18).
//   - The wallet's own swap, stake withdrawal or reward claim says before it
//     goes out what it may credit (expectCredit). Up to that much growth on
//     that asset, within OWN_CREDIT_MS, is silent; the rest is a payment. A
//     blanket two-minute quiet window per chain swallowed, for good, a real
//     payment that arrived beside a swap; and said only after a success, a
//     swap whose broadcast answer was lost and that landed anyway alerted as
//     "Received" (review 2026-10-28).
//
// The UTXO accounts (Bitcoin, Litecoin, Dogecoin) have a rule of their own at
// the end of this file, utxoReceived (check-scanner S13).

import type { AccountState } from './types'

/** How long an own action's credit is expected: past a Solana blockhash's life, and a few polls. */
export const OWN_CREDIT_MS = 2 * 60_000
/** Headroom on an expected credit: a swap can fill a little above its quote. */
const OWN_CREDIT_SLACK_BPS = 500n

export interface AlertBook {
  /** the balance last alerted or seen, per `${chain}:${asset}` */
  alerted: Partial<Record<string, bigint>>
  /** what the wallet's own actions may still credit, per `${chain}:${asset}` */
  credits: Partial<Record<string, { upTo: bigint; until: number }>>
}

export function newAlertBook(): AlertBook {
  return { alerted: {}, credits: {} }
}

/**
 * Whether an own action's credit is still expected. One with more left than
 * OWN_CREDIT_MS was set before the device's clock was put back, and is over:
 * it went on silencing payments of that asset until the clock had caught up
 * (review 2026-12-24).
 */
function creditOpen(credit: { until: number }, now: number): boolean {
  return now < credit.until && credit.until - now <= OWN_CREDIT_MS
}

/** The wallet's own action may credit about `amount` of `key`'s asset within OWN_CREDIT_MS. */
export function expectCredit(book: AlertBook, key: string, amount: bigint, now: number): void {
  if (amount <= 0n) return
  const cur = book.credits[key]
  const left = cur !== undefined && creditOpen(cur, now) ? cur.upTo : 0n
  book.credits[key] = { upTo: left + amount + (amount * OWN_CREDIT_SLACK_BPS) / 10_000n, until: now + OWN_CREDIT_MS }
}

/** How much of a new balance to announce as received; null for nothing. */
export function receivedAmount(
  book: AlertBook,
  key: string,
  shown: bigint | null,
  balance: bigint | null,
  now: number,
): bigint | null {
  if (balance === null) return null
  const from = book.alerted[key] ?? shown
  book.alerted[key] = balance
  if (from === null || balance <= from) return null
  let growth = balance - from
  const credit = book.credits[key]
  if (credit !== undefined && creditOpen(credit, now)) {
    const own = credit.upTo < growth ? credit.upTo : growth
    credit.upTo -= own
    growth -= own
  }
  return growth > 0n ? growth : null
}

// ---------------------------------------------------------------------------
// UTXO accounts (Bitcoin, Litecoin, Dogecoin)
//
// A scan counts a pending send of the account's own as spent until it
// confirms. One that leaves the network instead (expired after two weeks,
// pushed out in a fee spike, or replaced by another payment of the same
// coins) gives its coins back, and the next scan's balance is up by what it
// took. Read from the balance alone, that alerted "Received" for the user's
// own payment that had failed (audit 2026-12-16, utxo-5). So the growth
// announced is the balance's, less what the account's own pending sends that
// left the list gave back, net of what new pending sends of its own took
// meanwhile: a Speed up's replacement spends the coins of the send it
// replaced. It is never more than the balance grew.

/** What the alert reads of a complete UTXO scan. */
export type UtxoScan = Pick<AccountState, 'balance' | 'txs'> & Partial<Pick<AccountState, 'incomplete'>>

/**
 * How much of a UTXO account's growth since its last complete scan to
 * announce as received; null for nothing, and for the first scan (`prev`
 * undefined).
 */
/**
 * What the next alert is measured from once `next` is shown: the last scan
 * whose history came back whole. One whose history came back short is no
 * baseline (its list can't tell a send of ours that left from a row the read
 * lost) unless there is none yet: then it stands in until a complete scan
 * comes, so the first payment after a short unlock scan is still announced.
 * What that costs: such a scan can lack a pending send of ours only if the
 * history of every address of ours it touches failed to read, and only if
 * that send then leaves the network before a complete scan are its coins
 * coming back announced (review of round 2, 2026-12-16).
 */
export function utxoAlertBaseline(prev: UtxoScan | undefined, next: UtxoScan): UtxoScan | undefined {
  if (next.incomplete?.history !== true) return next
  return prev ?? next
}

export function utxoReceived(prev: UtxoScan | undefined, next: UtxoScan): bigint | null {
  if (prev === undefined) return null
  // a list an address's history is missing from can't tell a send of ours
  // that left the network from one the read lost: nothing is announced, and
  // the caller keeps the last complete list to measure the next scan by
  if (next.incomplete?.history === true) return null
  const total = (s: UtxoScan) => s.balance.confirmed + s.balance.unconfirmed
  const growth = total(next) - total(prev)
  if (growth <= 0n) return null
  const listed = (s: UtxoScan) => new Set(s.txs.map((t) => t.txid))
  const before = listed(prev)
  const now = listed(next)
  let gaveBack = 0n
  for (const t of prev.txs) {
    if (!t.pending || now.has(t.txid)) continue
    // a row the data service served in part: what it took can't be told
    if (t.partial === true) return null
    if (t.amount < 0n) gaveBack -= t.amount
  }
  for (const t of next.txs) {
    if (t.pending && t.partial !== true && t.amount < 0n && !before.has(t.txid)) gaveBack += t.amount
  }
  const got = gaveBack > 0n ? growth - gaveBack : growth
  return got > 0n ? got : null
}
