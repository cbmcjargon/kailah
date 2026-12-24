// How long background polls leave a UTXO account alone after its scan
// failed. Kept out of App.tsx so the rule can be tested (check-failover K).
//
// A scan with no earlier result to compare against is a full gap walk, about
// 41 lookups for a new account. When one failed, every 60 s poll sent the
// whole walk again, quietly, at a service that was already refusing: the
// practice Bitcoin card of a new wallet kept testnet4's free services busy
// (review 2026-10-28). Now each failure in a row doubles the wait, from one
// minute to ten. A success clears it, and a refresh the user asks for (or a
// mode change, an unlock) never waits: only background polls do.

/** The wait after the 1st, 2nd, 3rd … failure in a row; the last one repeats. */
export const POLL_BACKOFF_MS: readonly number[] = [60_000, 120_000, 240_000, 480_000, 600_000]

export interface PollBackoff {
  /** failed scans in a row */
  failures: number
  /** no background poll before this time (ms) */
  retryAt: number
}

/** The backoff after one more failed scan at `now`. */
export function afterScanFailure(prev: PollBackoff | undefined, now: number): PollBackoff {
  const failures = (prev?.failures ?? 0) + 1
  const wait = POLL_BACKOFF_MS[Math.min(failures, POLL_BACKOFF_MS.length) - 1]!
  return { failures, retryAt: now + wait }
}

/**
 * Whether a background poll may scan the account now. A wait with more left
 * than the longest there is was set before the device's clock was put back,
 * and is over: put back an hour, it held the account's checks, and the alert
 * of a payment with them, for the hour (review 2026-12-23).
 */
export function pollDue(backoff: PollBackoff | undefined, now: number): boolean {
  return backoff === undefined || now >= backoff.retryAt || backoff.retryAt - now > Math.max(...POLL_BACKOFF_MS)
}

/**
 * How long a background poll leaves an EVM, Solana or TRON refresh alone once
 * it has started. A poll that replaced a refresh under way threw its work
 * away, so behind a service slower than the 60 s cadence no refresh ever
 * finished, and each one added requests to a struggling service (review
 * 2026-10-30). Every lookup has its own deadline, so a refresh ends well
 * before this; the limit only stops one that never settles from ending the
 * polls for good. A refresh the user asks for replaces it at any time.
 */
export const REFRESH_MAX_MS = 180_000

/**
 * Whether a background poll may start a refresh, given when the last one
 * started (undefined: it finished). One dated ahead of now started before the
 * device's clock was put back: how long ago can't be told, and a poll that
 * replaces it costs less than one held until the clock has caught up.
 */
export function pollMayStart(startedAt: number | undefined, now: number): boolean {
  return startedAt === undefined || now < startedAt || now - startedAt >= REFRESH_MAX_MS
}

/**
 * Whether a UTXO scan under way is still worth finishing (scanAccount's
 * `wanted`). Not once its result will be thrown away (not `current`): after a
 * lock, an erase, or its Ledger account's removal (a lock left a scan that was
 * reading coins and history, or a Ledger account's, running to its end). Nor
 * once its network has been hidden (not `shown`), which Settings says is not
 * checked at all. Nor once the user has left its mode: a restore starts in
 * practice mode, and switching to real networks left the practice scan
 * running, up to hundreds of requests beside the real one's (2026-12-22).
 * Coming back to the mode, or showing the network again, scans it again.
 *
 * A mode change alone doesn't stop one where requests are `scarce`:
 * Dogecoin's, and a real Bitcoin or Litecoin scan that a backup is answering.
 * What it has asked already counts against an hourly limit, and a finished
 * scan makes the next one a quick one, where a stopped one is asked all over.
 */
export function scanStillWanted(scan: {
  current: boolean
  shown: boolean
  inMode: boolean
  scarce: boolean
}): boolean {
  return scan.current && scan.shown && (scan.inMode || scan.scarce)
}

/** A scan that missed some coins or some history is scanned in full again this often, not on every poll. */
export const PARTIAL_RESCAN_MS = 10 * 60 * 1000

/**
 * Whether a background poll of a UTXO account should scan in full rather
 * than quick-check against what is shown. A quick pass that finds the
 * balance unchanged hands the shown scan back as it is, missing coins and
 * all (review 2026-10-28), and missing history too: then the "Received"
 * alert, which no short list may move, waited for the balance to move
 * (review of round 2, 2026-12-16). A real scan, never a restored snapshot,
 * gets one every PARTIAL_RESCAN_MS. Dogecoin stays quick whatever this says
 * (the caller's budgetChain: BlockCypher's hourly budget). A last full scan
 * dated ahead of now was made before the device's clock was put back, and
 * one is due: put back an hour, it held a payment's row and its "Received"
 * for that hour (review 2026-12-24).
 */
export function partialRescanDue(
  shown: { snapshot?: true; incomplete?: { utxos: boolean; history?: boolean } } | undefined,
  lastFullScanAt: number | undefined,
  now: number,
): boolean {
  if (shown === undefined || shown.snapshot === true) return false
  if (shown.incomplete?.utxos !== true && shown.incomplete?.history !== true) return false
  const since = now - (lastFullScanAt ?? 0)
  return since < 0 || since >= PARTIAL_RESCAN_MS
}
