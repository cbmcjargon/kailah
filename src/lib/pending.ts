// In-flight send ledger — the persisted half of the double-pay guard.
//
// A broadcast that fails ambiguously (timeout after the node accepted it, a
// lying RPC) may still land. Inside the send modal the retry logic already
// knows that; this ledger makes the wallet remember it after the modal is
// closed, the app reloaded, or the device locked. Every attempt is recorded
// BEFORE it goes out, in the encrypted secure store (sends require unlock).
//
//   EVM:    a recorded tx still sitting unconfirmed in the mempool blocks any
//           new send on that chain (one in flight at a time) unless the new
//           send is an explicit same-nonce retry, which replaces it at a
//           higher fee. EVERY attempt at a nonce stays recorded (a retry
//           never erases the attempt it replaces: that one may be the one
//           that lands — audit 2026-10-26, H1). A tx the network reports
//           as unknown is forgotten only once it is old enough that an
//           honest node would have shown it (M2); a confirmed one, and every
//           other attempt at its nonce, is dropped. An attempt dated more
//           than that grace ahead of the clock (recorded while it ran fast)
//           is dated now at the next check (audit 2026-12-16).
//   Solana: a signature from the last ~90 s that the network does not report
//           yet could still land (its blockhash is still valid) — refuse to
//           send again until it is seen or expires. An attempt dated more
//           than the 5-minute hard limit ahead of the clock is dated now at
//           the next check (audit 2026-12-16).
//   TRON:   a transaction is valid until its own expiration (the node sets
//           ~60 s; the wallet refuses anything over 10 min), and TRON has no
//           nonce, so a rebuilt send would land beside a first attempt whose
//           answer was lost — refuse to send again while an attempt is
//           unseen and unexpired (audit 2026-10-26, H2). The hold is measured
//           on THIS device's clock (bug audit 2026-10-27, BM3: a clock running
//           fast used to drop the entry the moment it was written). An attempt
//           dated more than the longest hold ahead of the clock is dated now
//           at the next check, its hold with it (review 2026-12-24).
//   UTXO:   a signed transaction stays valid until its inputs are spent, so
//           one the network does not report yet could still land for a long
//           time; refuse to send again while an attempt from the last 30
//           minutes is unseen (audit 2026-10-26, M1). A retry of the SAME
//           bytes is always safe (same txid). An attempt dated more than 30
//           minutes ahead of the clock (recorded while it ran fast) is dated
//           now at the next check (audit 2026-12-16, utxo-3). A swap's
//           deposit is one of these and is held the same way; its entry is
//           marked `swap`, and `to` is then the swap network's address, not
//           a person the user paid (utxosend.ts keeps it out of the send log).
//
// After a failed broadcast (bug audit 2026-10-27, BH1). An attempt whose
// broadcast got no definite answer is marked `failed`. If the network later
// reports it, the next send is refused with EarlierSendLanded — it went
// through after all, and a new send would pay a second time — until the user
// says to send again anyway. Failed entries are kept up to FAILED_KEEP_MS so
// a retry hours later is still caught; outside its window a failed attempt
// the network never saw is forgotten (it isn't coming). An attempt that went
// out cleanly is dropped silently once seen. A definite rejection (the node
// validated it and refused) drops the entry at once — but not a rejection of
// a resend: it is about the resend, not the first try, which may be the very
// reason ("already spent", "balance too low"). That record stays failed; a
// resend that goes out cleanly clears the flag (markPendingSent; review
// 2026-10-28).
//
// Every check re-reads the ledger from storage first: another unlocked
// window of the wallet may have written to it (bug audit 2026-10-27, BM11).
//
// Every write about an entry belongs to the wallet the entry was recorded
// (or read) under. A broadcast that settles after the user erased the wallet
// and unlocked another one writes nothing: the next wallet's ledger held the
// first one's transaction and payee (review 2026-12-09). The same wallet
// locked and unlocked meanwhile is still the same wallet, and its late
// "failed" mark lands.
//
// Every write reads the ledger again from storage first, then changes and
// writes it with nothing awaited in between (withFreshSecure). Written from
// this window's copy alone, a write put back a ledger older than another
// window's write and erased that window's entries, and their holds with them
// (review 2026-12-11). The new ciphertext reaches storage a moment after the
// write (it is encrypted first), so two windows writing in that same moment
// can still lose one of the two; there is no lock across windows.
//
// A send recorded during a review (review 2026-12-11). A send form's
// in-flight check runs before the scan its transaction is built from, and
// drops every entry the network shows. A payment another window recorded
// after that check spends coins the review may spend too, and a later check
// anywhere can drop its entry before this form's Confirm; on Bitcoin and
// Litecoin the Confirm's transaction could then replace that payment. So the
// ledger keeps, per chain and account, the stamp of the newest try recorded
// (LastTry: recordPending writes it; no check, drop or dismissal clears it).
// The form takes a gate (ledgerGate) before its check, and its Confirm
// records under that gate: a stamp the gate didn't see refuses the Confirm
// (AnotherTryRecorded) before anything is recorded or sent. The gate
// compares stamps, not clock times, so a clock set back or forward between
// the two moments neither hides a try nor keeps holding sends back. Stamps
// are items of their own kind in the same list, so an older build reads past
// them: it knows four kinds, lists none of these, and ages them out half an
// hour after their date.
//
// A record is on the disk before its bytes go out (review 2026-12-11). The
// store writes in the background, so recordPending used to return while the
// record was still being encrypted: a write storage refused (quota full), or
// one the store dropped because it locked meanwhile, left nothing on disk,
// and the send went out anyway. recordPending now waits for the write and,
// if it didn't land, refuses with nothing sent (RecordNotStored, or
// LOCKED_BEFORE_SEND) and takes the record back out. Two exceptions: the
// store-locked mode Shell's openCaches falls back to when the store can't
// open (the ledger lives in memory on purpose, and sends still work), and a
// record of bytes already on the ledger (a Retry of the same transaction),
// which that earlier record covers.
//
// A window whose ledger write storage refused still reads storage before
// every decision and write, and puts its own unsaved changes back on top of
// what it reads (mergeLedger; review 2026-12-11). Kept as it was, its copy
// hid every send other windows recorded since (its gate and in-flight
// checks missed them), and its next write that landed erased them. Other
// windows never saw the stamps it couldn't save, so theirs can be dated at
// or before one of those (a clock set back, or stamps already ahead of the
// clock): the merge dates them past it, or they would pass its gates unseen
// (review 2026-12-14). The new date can reach storage with this window's
// next write that lands; at most it refuses a review another window already
// had open, once, with nothing sent, and that form's next Continue passes. A
// swap's Retry takes a gate too, so one can be refused the same way (xswap.ts).

import {
  secureGet,
  securePersisted,
  secureSet,
  setSecureMerge,
  storeSession,
  storeWallet,
  withFreshSecure,
} from './securestore'

interface PendingCommon {
  ts: number
  /** the broadcast got no definite answer: if the network shows it later, say so before any new send */
  failed?: true
}

export interface PendingEvm extends PendingCommon {
  kind: 'evm'
  chainId: number
  nonce: number
  hash: string
  to: string
  /** the attempt's fee fields (decimal strings), so a same-nonce retry can outbid it */
  maxFeePerGas?: string
  maxPriorityFeePerGas?: string
}

export interface PendingSol extends PendingCommon {
  kind: 'sol'
  chainId: string
  signature: string
  /** the recipient, for the "it went through" notice (absent on swaps and stake actions) */
  to?: string
  /** the blockhash's last valid block height, from the RPC at prepare time */
  lastValidBlockHeight?: number
}

export interface PendingUtxo extends PendingCommon {
  kind: 'utxo'
  chainId: string
  txid: string
  to: string
  /**
   * The account that sent it ('seed', or a Ledger account's record id): its
   * coins are its own, so it holds back only that account's sends (bug
   * audit 2026-10-27, BL47). Older entries have none and hold back all.
   */
  account?: string
  /** a swap's deposit: no Speed up, and its vault is never a trusted address */
  swap?: true
}

/** A recorded attempt that concerns `account` (an entry with no account concerns every one). */
function forAccount(account: string | undefined) {
  return (p: PendingUtxo) => account === undefined || p.account === undefined || p.account === account
}

export interface PendingTron extends PendingCommon {
  kind: 'tron'
  chainId: string
  txid: string
  to: string
  /** the transaction's own expiration (unix ms, the node's clock), from the verified bytes */
  expiration: number
  /** when the hold ends on THIS device's clock (absent on entries from older builds) */
  holdUntil?: number
}

export type Pending = PendingEvm | PendingSol | PendingUtxo | PendingTron

const NAME = 'pending'
const EVM_TTL_MS = 24 * 3600 * 1000
/**
 * An attempt the network says it has never seen is forgotten only after
 * this long: a node that accepted it shows it within seconds, so a younger
 * "unknown" may be a lying or lagging node, and blocks like "pending".
 */
export const EVM_UNKNOWN_GRACE_MS = 10 * 60_000
/** A same-nonce replacement must outbid the attempt it replaces by this much (basis points). */
export const EVM_REPLACE_BUMP_BPS = 1_000n
/**
 * Solana blockhashes expire after ~60-90 s. An entry is held at least this
 * long by the local clock, then until the RPC's block height passes the
 * blockhash's last valid height (audit 2026-10-26, M7: the wall clock alone
 * is a guess under slow block production), and never beyond SOL_TTL_HARD_MS.
 */
export const SOL_TTL_MS = 90_000
export const SOL_TTL_HARD_MS = 5 * 60_000
/** A UTXO tx the network hasn't reported within this long was almost surely never accepted. */
export const UTXO_TTL_MS = 30 * 60_000
/** The longest a TRON attempt holds the next one: ten minutes of its own window at most, and tron.ts's half-minute margin. */
export const TRON_HOLD_MAX_MS = 10 * 60_000 + 30_000
/** How long a failed attempt is remembered, so one that lands is reported even to a late retry. */
export const FAILED_KEEP_MS = 24 * 3600 * 1000

function ttlOf(p: Pending): number {
  const base =
    p.kind === 'tron'
      ? (p.holdUntil ?? p.expiration) - p.ts
      : p.kind === 'evm'
        ? EVM_TTL_MS
        : p.kind === 'sol'
          ? SOL_TTL_HARD_MS
          : UTXO_TTL_MS
  return p.failed === true ? Math.max(base, FAILED_KEEP_MS) : base
}

/**
 * TRON: how long ago the transaction's own window closed; below zero while
 * the chain can still take it. Its expiration is never dated anew. One
 * further off than any hold lasts says a clock was wrong, and says nothing.
 */
const tronClosedFor = (p: PendingTron, now: number): number =>
  p.expiration - now <= TRON_HOLD_MAX_MS ? now - p.expiration : Number.POSITIVE_INFINITY

/** Whether a TRON attempt can still land, by this device's clock: its hold, or the transaction's own window. */
export const tronMayLand = (p: PendingTron, now = Date.now()): boolean =>
  now < (p.holdUntil ?? p.expiration) || tronClosedFor(p, now) < 0

function retained(p: Pending, now: number): boolean {
  if (now - p.ts < ttlOf(p)) return true
  // a clock put back by days for one check, and right again at the next, left
  // `ts` days old, and the record went while the payment could still land
  return p.kind === 'tron' && tronClosedFor(p, now) < (p.failed === true ? FAILED_KEEP_MS : 0)
}

/**
 * The stamp of the newest try recorded for one chain and account, an item of
 * its own kind in the ledger's list (see the header). recordPending writes
 * it, and it is never aged out: a gate compares it however old it is. A try
 * is stamped with the later of the clock and the chain's newest stamp + 1 ms,
 * so every try changes what the gates of its chain and account see, whatever
 * the clock did meanwhile. Only the merge of a window whose write storage
 * refused can give it a later date (mergeLedger): a try always moves the
 * stamp, but a stamp that moved isn't always a new try.
 */
interface LastTry {
  kind: 'lasttry'
  /** the kind of entry the try recorded */
  of: Pending['kind']
  chainId: string | number
  /** absent when the try named no account: it concerns every account */
  account?: string
  ts: number
}

const ENTRY_KINDS: ReadonlySet<unknown> = new Set<Pending['kind']>(['evm', 'sol', 'utxo', 'tron'])

function isEntry(x: unknown): x is Pending {
  return typeof x === 'object' && x !== null && ENTRY_KINDS.has((x as { kind?: unknown }).kind)
}

function isLastTry(x: unknown): x is LastTry {
  return typeof x === 'object' && x !== null && (x as { kind?: unknown }).kind === 'lasttry'
}

/**
 * Whether an item stays on the ledger. An entry ages by its own rules; a
 * stamp never does; an item of a kind this build doesn't know (a newer
 * build's) is kept as long as an older build keeps one: half an hour from
 * its date, a day if flagged failed.
 */
function retainedItem(x: unknown, now: number): boolean {
  if (isLastTry(x)) return true
  if (isEntry(x)) return retained(x, now)
  const o = (typeof x === 'object' && x !== null ? x : {}) as { ts?: unknown; failed?: unknown }
  const ts = typeof o.ts === 'number' ? o.ts : Number.NaN
  return now - ts < (o.failed === true ? FAILED_KEEP_MS : UTXO_TTL_MS)
}

/** The wallet each entry object was recorded or read under (memory only, never persisted). */
const walletOf = new WeakMap<Pending, string | null>()

/** Whether a write about `p` still concerns the unlocked wallet. */
function ours(p: Pending): boolean {
  const w = walletOf.get(p)
  return w === undefined || w === storeWallet()
}

/** Every item on the ledger as this window holds it: entries, stamps, and any a newer build wrote. */
function readItems(): readonly unknown[] {
  const v = secureGet(NAME)
  if (!Array.isArray(v)) return []
  for (const p of v) if (isEntry(p) && !walletOf.has(p)) walletOf.set(p, storeWallet())
  return v
}

function readAll(): Pending[] {
  return readItems().filter(isEntry)
}

function writeItems(items: readonly unknown[]): void {
  const now = Date.now()
  secureSet(
    NAME,
    items.filter((x) => retainedItem(x, now)),
  )
}

/**
 * Which item this is in any copy of the ledger: an entry by its transaction
 * (as samePending tells them apart), a stamp by what it is about, anything
 * else (a newer build's) by its whole text.
 */
function itemKey(x: unknown): string {
  if (isEntry(x)) {
    if (x.kind === 'evm') return JSON.stringify(['evm', x.chainId, x.hash])
    return JSON.stringify(x.kind === 'sol' ? ['sol', x.signature] : [x.kind, x.txid])
  }
  if (isLastTry(x)) return JSON.stringify(['lasttry', x.of, x.chainId, x.account ?? null])
  return JSON.stringify(['item', x])
}

/** The newest stamp among `items` for one kind of entry on one chain, whatever its account; -Infinity if there is none. */
function newestStamp(items: Iterable<unknown>, of: Pending['kind'], chainId: string | number): number {
  let newest = Number.NEGATIVE_INFINITY
  for (const q of items) if (isLastTry(q) && q.of === of && q.chainId === chainId && q.ts > newest) newest = q.ts
  return newest
}

/**
 * A fresh copy of the ledger with this window's unsaved changes put back on
 * top (the securestore merge for a window whose write storage refused).
 * `base` is what storage held when this window last saw it, `mine` this
 * window's copy, `fresh` what storage holds now. An item this window added
 * or changed replaces the fresh copy's, except a stamp another window wrote
 * since `base`: that one stands, dated past every stamp this window has for
 * its chain, as recordPending would have dated it had the other window seen
 * them. So a try another window recorded changes what this window's gates
 * see, whatever the clocks did. An item this window removed goes, unless
 * another window changed it meanwhile: its change stands, and the next
 * check settles the item again. Everything else is as storage has it, other
 * windows' new items and removals included.
 */
export function mergeLedger(base: unknown, mine: unknown, fresh: unknown): unknown[] {
  const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])
  const byKey = (v: unknown) => new Map(list(v).map((x) => [itemKey(x), x]))
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const was = byKey(base)
  const now = byKey(mine)
  let out = list(fresh).map((x) => {
    if (!isLastTry(x) || same(was.get(itemKey(x)), x)) return x
    const newest = newestStamp(now.values(), x.of, x.chainId)
    return x.ts > newest ? x : { ...x, ts: newest + 1 }
  })
  for (const [k, x] of now) {
    if (was.has(k) && same(was.get(k), x)) continue // unchanged here
    const i = out.findIndex((q) => itemKey(q) === k)
    const theirs = i >= 0 ? out[i] : undefined
    if (isLastTry(x) && isLastTry(theirs) && theirs.ts > x.ts) continue // another window's (above)
    if (i >= 0) out[i] = x
    else out.push(x)
  }
  for (const [k, x] of was) {
    if (now.has(k)) continue
    out = out.filter((q) => !(itemKey(q) === k && same(q, x)))
  }
  return out
}

setSecureMerge(NAME, mergeLedger)

/**
 * Change the ledger: read it again from storage, then change it and write it
 * with nothing awaited in between (see the header). `change` returns the new
 * list, or null to write nothing; if it throws, nothing is written.
 */
function update(change: (items: readonly unknown[]) => readonly unknown[] | null): Promise<void> {
  return withFreshSecure(NAME, () => {
    const next = change(readItems())
    if (next !== null) writeItems(next)
  })
}

/** What a gate or a stamp is about: one kind of entry, on one chain, for one account (or every one). */
interface TryKey {
  of: Pending['kind']
  chainId: string | number
  account?: string
}

function accountOf(p: Pending): string | undefined {
  return p.kind === 'utxo' ? p.account : undefined
}

/** The newest stamp that concerns `key` (a stamp with no account concerns every one), or null. */
function lastTryOf(items: readonly unknown[], key: TryKey): number | null {
  let newest: number | null = null
  for (const q of items) {
    if (!isLastTry(q) || q.of !== key.of || q.chainId !== key.chainId) continue
    if (key.account !== undefined && q.account !== undefined && q.account !== key.account) continue
    if (newest === null || q.ts > newest) newest = q.ts
  }
  return newest
}

/**
 * Where a send form's in-flight check began: the newest try on record for
 * its chain and account, read from storage before the check (ledgerGate).
 * The form hands it to its Confirm's recordPending, which refuses the try if
 * another has been recorded since. A handle: a try recorded under it moves
 * it past that try, so a form's own earlier try never refuses its next one.
 * A later try of bytes the ledger already holds is never refused (see
 * recordPending), and moves the gate too.
 */
export interface LedgerGate extends Readonly<TryKey> {
  last: number | null
}

/** Take a send form's gate, just before its in-flight check (see LedgerGate). */
export function ledgerGate(of: Pending['kind'], chainId: string | number, account?: string): Promise<LedgerGate> {
  const key: TryKey = { of, chainId, ...(account !== undefined && { account }) }
  return withFreshSecure(NAME, () => ({ ...key, last: lastTryOf(readItems(), key) }))
}

/**
 * A try refused before its bytes went out, with its record taken back: a
 * form shows it as "Not sent" and goes back to the start of its review
 * (Continue checks again), never to a Retry of the same try. Of bytes the
 * form had already handed out with no clear answer (a Retry whose record
 * is gone), its words claim nothing of that earlier try, which may be out
 * (Speed up's AGAIN_REFUSED, and the send form's since audit 2026-12-16).
 */
export class NotSent extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NotSent'
  }
}

/**
 * A Confirm refused because a try its form's gate didn't see is on record
 * for the same chain and account. Nothing was recorded or sent. The words
 * say no more than the record does: when the other send began is unknown.
 */
export class AnotherTryRecorded extends NotSent {
  constructor(of?: Pending['kind']) {
    super(
      of === 'evm'
        ? "This payment wasn't sent: the wallet has recorded another send from this account that this payment wasn't checked against, and the two could take the same place in line on the network, so only one would go through. Go back and continue again, and the wallet will check that send first."
        : "This payment wasn't sent: the wallet has recorded another send from this account that this payment wasn't checked against, and the two could spend the same coins, so only one would go through. Go back and continue again, and the wallet will check that send first.",
    )
    this.name = 'AnotherTryRecorded'
  }
}

/**
 * A try refused because its record didn't reach storage (the browser
 * refused the write): without it, a send whose answer got lost could be
 * paid again from another window or after a reload. Nothing was sent.
 */
export class RecordNotStored extends NotSent {
  constructor() {
    super(
      "This wasn't sent: the wallet couldn't save its record of it on this device (the browser refused to store it). That record is what keeps a send whose answer gets lost from being paid twice, so nothing was sent this time. Try again in a moment.",
    )
    this.name = 'RecordNotStored'
  }
}

/** Why a send was refused because the store locked (or another wallet unlocked) while its record was being read or stored. */
export const LOCKED_BEFORE_SEND = 'The wallet was locked before this went out, so nothing was sent.'

/**
 * Record an attempt, before it goes out, and stamp it as its chain's and
 * account's newest try. With `gate` (a form's try: its first, or the send
 * form's Retry): refused with AnotherTryRecorded, before anything is
 * written, if a try the gate didn't see is on record. Not so when the
 * ledger already holds this very try (the same bytes): that is a later try
 * of something already handed out, which spends nothing its first try
 * didn't, and every send recorded since passed an in-flight check that saw
 * its record. Refusing it blocked a safe retry and said "wasn't sent" of a
 * try that may be out (Speed up's Back, then Replace at the same fee;
 * review 2026-12-11). Once its record is gone (it landed and was
 * dismissed, or aged out unseen), the gate refuses it again: a send
 * recorded since may spend its coins, and on Bitcoin and Litecoin the try
 * could replace it (the send form's Retry, audit 2026-12-16, utxo-1).
 * Throws, too, if the store was locked or another wallet unlocked while the
 * ledger was being read: nothing is recorded, so nothing may be sent.
 *
 * Returns once the record is on the disk (see the header): if its write
 * didn't land, the record is taken back out and the try refused
 * (RecordNotStored; LOCKED_BEFORE_SEND if the store locked meanwhile). Not
 * in the store-locked mode (no wallet unlocked when this began: the ledger
 * is memory-only on purpose), and not for bytes already on record.
 */
export async function recordPending(p: Pending, opts: { gate?: LedgerGate } = {}): Promise<void> {
  if (!ours(p)) return
  const wallet = storeWallet()
  const session = storeSession()
  const { gate } = opts
  let existed = false
  await update((items) => {
    if (storeWallet() !== wallet) throw new NotSent(LOCKED_BEFORE_SEND)
    // this very try (the same bytes) already on record: a later try of it
    existed = items.some((q) => isEntry(q) && samePending(q, p))
    if (gate !== undefined) {
      if (gate.of !== p.kind || gate.chainId !== p.chainId || gate.account !== accountOf(p)) {
        throw new NotSent('This send was checked for another network or account than the one it pays from, so nothing was sent.')
      }
      // no stamp now is no refusal: an older build ages stamps out after half an hour
      const last = lastTryOf(items, gate)
      if (!existed && last !== null && last !== gate.last) throw new AnotherTryRecorded(gate.of)
    }
    walletOf.set(p, wallet)
    const account = accountOf(p)
    const stamp: LastTry = {
      kind: 'lasttry',
      of: p.kind,
      chainId: p.chainId,
      ...(account !== undefined && { account }),
      ts: Math.max(Date.now(), newestStamp(items, p.kind, p.chainId) + 1),
    }
    const next = [
      ...items.filter(
        (q) =>
          !(isEntry(q) && samePending(q, p)) &&
          !(isLastTry(q) && q.of === stamp.of && q.chainId === stamp.chainId && q.account === stamp.account),
      ),
      p,
      stamp,
    ]
    if (gate !== undefined) gate.last = lastTryOf(next, gate)
    return next
  })
  if (wallet === null || existed) return
  const stored = await securePersisted(NAME)
  if (storeSession() !== session || storeWallet() !== wallet) throw new NotSent(LOCKED_BEFORE_SEND)
  if (stored) return
  // Nothing goes out, so nothing may hold sends back: the record comes out
  // again (its stamp stays; one more stamp refuses at most a review that
  // began before it, which then checks again).
  await dropPending(p).catch(() => undefined)
  throw new RecordNotStored()
}

export async function dropPending(p: Pending): Promise<void> {
  await update((items) => (ours(p) ? items.filter((q) => !(isEntry(q) && samePending(q, p))) : null))
}

/**
 * The broadcast of `p` got no definite answer: keep it, flagged, so that if
 * the network shows it later the next send says so instead of paying again.
 */
export async function markPendingFailed(p: Pending): Promise<void> {
  await update((items) => {
    if (!ours(p)) return null
    const found = items.some((q) => isEntry(q) && samePending(q, p))
    return found
      ? items.map((q) => (isEntry(q) && samePending(q, p) ? ({ ...q, failed: true } as Pending) : q))
      : [...items, { ...p, failed: true } as Pending]
  })
}

/**
 * A resend of `p` went out cleanly, or the network shows it: the person has
 * been told it was sent, so it is an ordinary attempt again (seen → dropped
 * without a word). Left `failed`, the next send said it "went through after
 * all" (review 2026-10-28).
 */
export async function markPendingSent(p: Pending): Promise<void> {
  await update((items) => {
    if (!ours(p)) return null
    return items.map((q) => {
      if (!isEntry(q) || !samePending(q, p) || q.failed !== true) return q
      const { failed: _failed, ...rest } = q
      return rest as Pending
    })
  })
}

function samePending(a: Pending, b: Pending): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'evm') return a.chainId === (b as PendingEvm).chainId && a.hash === (b as PendingEvm).hash
  if (a.kind === 'sol') return a.signature === (b as PendingSol).signature
  return a.txid === (b as PendingUtxo | PendingTron).txid
}

export function pendingEvm(chainId: number): PendingEvm[] {
  const now = Date.now()
  return readAll().filter((p): p is PendingEvm => p.kind === 'evm' && p.chainId === chainId && retained(p, now))
}

export function pendingSol(chainId: string): PendingSol[] {
  const now = Date.now()
  return readAll().filter((p): p is PendingSol => p.kind === 'sol' && p.chainId === chainId && retained(p, now))
}

export function pendingTron(chainId: string): PendingTron[] {
  const now = Date.now()
  return readAll().filter((p): p is PendingTron => p.kind === 'tron' && p.chainId === chainId && retained(p, now))
}

export function pendingUtxo(chainId: string): PendingUtxo[] {
  const now = Date.now()
  return readAll().filter((p): p is PendingUtxo => p.kind === 'utxo' && p.chainId === chainId && retained(p, now))
}

/** Where a recorded EVM attempt stands, as the network reports it. */
export type EvmAttemptStatus = 'pending' | 'mined' | 'reverted' | 'unknown-to-network' | 'unreachable'

/** A recorded attempt that blocks a new send, and why. */
export interface InFlightBlock<P extends Pending> {
  entry: P
  /**
   * 'pending': it may still land. 'unreachable': the network couldn't be
   * asked. 'mined': the attempt a same-nonce retry meant to replace has
   * already gone through, so there is nothing to re-send. 'reverted': that
   * attempt reached the chain but failed there (the nonce is used, nothing
   * was paid). 'landed': an attempt whose broadcast had failed went through
   * after all — a new send would pay a second time.
   */
  reason: 'pending' | 'unreachable' | 'mined' | 'reverted' | 'landed'
}

/** How a landed attempt's notice ends unless the form says otherwise: true of a send form after a send. */
const PAY_TWICE = 'Sending again would pay a second time — only do that if you mean to make another payment.'

/**
 * An earlier attempt whose broadcast had failed went through after all.
 * Thrown by every prepare; the send forms offer "Send again anyway", which
 * dismisses it (dismissLanded) and prepares again. `after` is the notice's
 * last sentence, what going on would do: by default that a new send would
 * pay a second time. A form whose next step repeats no payment says what it
 * does instead (xswapwords.ts landedAfter: the swap screen, and a send form
 * after a swap; audit 2026-12-16, screens-7).
 */
export class EarlierSendLanded extends Error {
  readonly entry: Pending
  constructor(entry: Pending, what: string, after: string = PAY_TWICE) {
    super(`${what} went through after all, although its broadcast reported an error. ${after}`)
    this.name = 'EarlierSendLanded'
    this.entry = entry
  }
}

/** The user has seen that a failed attempt landed and wants to send again: forget it (and, for EVM, its nonce's other attempts). */
export async function dismissLanded(p: Pending): Promise<void> {
  if (p.kind !== 'evm') return dropPending(p)
  await update((items) =>
    ours(p) ? items.filter((q) => !(isEntry(q) && q.kind === 'evm' && q.chainId === p.chainId && q.nonce === p.nonce)) : null,
  )
}

/**
 * Resolve this chain's recorded EVM attempts against the network, nonce by
 * nonce. One attempt mined (or reverted) → that nonce is settled: every
 * attempt at it is dropped (a retry at the same nonce can't land beside it)
 * — unless the mined one's broadcast had failed, which is reported as
 * 'landed' first. An attempt the network says it has never seen is dropped
 * only once it is older than EVM_UNKNOWN_GRACE_MS; younger, it blocks like a
 * pending one (a node that took it would show it, so "unknown" may be a
 * lying or lagging node). Not being able to ask blocks too: "couldn't check"
 * is never "safe to send". An attempt dated more than the grace ahead of the
 * clock is dated now first (redateAhead).
 *
 * A same-nonce retry (`reuseNonce`) is not blocked by the attempts it
 * replaces — unless one of them has mined or reverted, which is reported so
 * the caller can say what happened instead of sending anything.
 */
export async function evmInFlightBlock(
  chainId: number,
  reuseNonce: number | undefined,
  status: (hash: string) => Promise<EvmAttemptStatus>,
): Promise<InFlightBlock<PendingEvm> | null> {
  await redateAhead('evm', chainId, EVM_UNKNOWN_GRACE_MS)
  const entries = await withFreshSecure(NAME, () => pendingEvm(chainId))
  const now = Date.now()
  const byNonce = new Map<number, PendingEvm[]>()
  for (const p of entries) byNonce.set(p.nonce, [...(byNonce.get(p.nonce) ?? []), p])
  for (const [nonce, attempts] of byNonce) {
    const resolved: { p: PendingEvm; s: EvmAttemptStatus }[] = []
    for (const p of attempts) {
      resolved.push({ p, s: await status(p.hash).catch((): EvmAttemptStatus => 'unreachable') })
    }
    const mined = resolved.find((r) => r.s === 'mined')
    const settled = mined ?? resolved.find((r) => r.s === 'reverted')
    if (settled !== undefined) {
      if (reuseNonce === nonce) {
        for (const r of resolved) await dropPending(r.p)
        return { entry: settled.p, reason: settled.s === 'mined' ? 'mined' : 'reverted' }
      }
      if (mined !== undefined && mined.p.failed === true) return { entry: mined.p, reason: 'landed' }
      for (const r of resolved) await dropPending(r.p)
      continue
    }
    if (reuseNonce === nonce) continue // the retry replaces these; they stay recorded until settled
    for (const r of resolved) {
      if (r.s === 'unknown-to-network') {
        if (now - r.p.ts >= EVM_UNKNOWN_GRACE_MS) {
          await dropPending(r.p)
          continue
        }
        return { entry: r.p, reason: 'pending' }
      }
      return { entry: r.p, reason: r.s === 'pending' ? 'pending' : 'unreachable' }
    }
  }
  return null
}

/**
 * The fees a same-nonce retry must at least pay to replace the recorded
 * attempts at that nonce: the highest of theirs, bumped by
 * EVM_REPLACE_BUMP_BPS (nodes refuse a replacement that doesn't outbid by
 * ~10 %, and a refused "replacement" is no replacement at all).
 */
export function evmReplacementFloor(
  chainId: number,
  nonce: number,
): { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | null {
  let maxFee = -1n
  let maxPrio = -1n
  for (const p of pendingEvm(chainId)) {
    if (p.nonce !== nonce) continue
    const fee = BigInt(p.maxFeePerGas ?? '0')
    const prio = BigInt(p.maxPriorityFeePerGas ?? '0')
    if (fee > maxFee) maxFee = fee
    if (prio > maxPrio) maxPrio = prio
  }
  if (maxFee < 0n) return null
  const bump = (v: bigint) => (v * (10_000n + EVM_REPLACE_BUMP_BPS) + 9_999n) / 10_000n
  return { maxFeePerGas: bump(maxFee), maxPriorityFeePerGas: bump(maxPrio) }
}

/**
 * A lookup that asked several servers and got both answers: at least one
 * shows the transaction, at least one doesn't. Inside an attempt's window
 * that settles nothing (one server may lag, or lie). Outside it, it does:
 * see seenBlock.
 */
export class SeenBySome extends Error {}

/**
 * Seen-or-not entries. Inside its window (`blocking`): seen → dropped, or
 * 'landed' if its broadcast had failed; unseen → blocks; a failed lookup
 * blocks. Outside its window: a clean attempt is forgotten without asking; a
 * failed one is asked about once more — seen → 'landed', unseen → forgotten
 * (it isn't coming), lookup failure → kept for the next check, and this send
 * is let by, but not on TRON: there one service is asked one question, so one
 * lost answer brought up the review of a second payment with nothing said of
 * a first that had landed (review 2026-12-25).
 *
 * Outside its window, servers that disagree (SeenBySome) count as seen. The
 * attempt can no longer land, so the only question left is whether it did,
 * and a server that prunes after a few hours answers "never seen" for a
 * payment that went through: one Solana server did for 11 of 24 asks about a
 * confirmed, 16-hour-old transaction (2026-11-18), and the late retry this
 * record exists for went ahead without a word. A server that wrongly shows
 * it costs a notice to dismiss; believing the one that doesn't can pay twice.
 */
async function seenBlock<P extends Pending>(
  entries: P[],
  idOf: (p: P) => string,
  seen: (id: string) => Promise<boolean>,
  blocking: (p: P) => boolean,
): Promise<InFlightBlock<P> | null> {
  for (const p of entries) {
    const inWindow = blocking(p)
    if (!inWindow && p.failed !== true) {
      await dropPending(p)
      continue
    }
    let wasSeen: boolean
    try {
      wasSeen = await seen(idOf(p))
    } catch (e) {
      if (inWindow || p.kind === 'tron') return { entry: p, reason: 'unreachable' }
      // only a failed attempt is asked about out here (see above)
      if (e instanceof SeenBySome) return { entry: p, reason: 'landed' }
      continue
    }
    if (wasSeen) {
      if (p.failed === true) return { entry: p, reason: 'landed' }
      await dropPending(p)
      continue
    }
    if (inWindow) return { entry: p, reason: 'pending' }
    await dropPending(p)
  }
  return null
}

/**
 * Same for Solana. An attempt whose blockhash the chain has moved past
 * (block height from `blockHeight`, asked once) can no longer land, at any
 * age; one the chain hasn't moved past, or whose height lookup failed, holds
 * up to SOL_TTL_HARD_MS. Without a recorded height, the clock alone decides
 * (SOL_TTL_MS). A "height" far beyond what the chain could have
 * produced since the attempt is not a block height (a slot, say — publicnode
 * answers getBlockHeight with the slot, bug audit 2026-10-27, BM2) and is
 * treated as unknown. An attempt dated more than SOL_TTL_HARD_MS ahead of
 * the clock is dated now first (redateAhead).
 */
export async function solInFlightBlock(
  chainId: string,
  seen: (signature: string) => Promise<boolean>,
  blockHeight?: () => Promise<number>,
): Promise<InFlightBlock<PendingSol> | null> {
  await redateAhead('sol', chainId, SOL_TTL_HARD_MS)
  const entries = await withFreshSecure(NAME, () => pendingSol(chainId))
  const now = Date.now()
  let height: number | null | undefined // undefined: not asked yet; null: couldn't ask
  const inWindow = new Map<string, boolean>()
  for (const p of entries) {
    const age = now - p.ts
    let holds: boolean
    if (age >= SOL_TTL_HARD_MS) holds = false
    else if (p.lastValidBlockHeight === undefined) holds = age < SOL_TTL_MS
    else {
      // the chain's height decides for every entry, young ones too: an
      // attempt whose blockhash had lapsed before it went out can't land,
      // and held the next send back 90 s (bug audit 2026-10-27, BM17)
      if (height === undefined) height = await (blockHeight?.().catch(() => null) ?? Promise.resolve(null))
      const plausible = height !== null && height - p.lastValidBlockHeight <= (age / 1000) * 5 + 50_000
      holds = !(plausible && height !== null && height > p.lastValidBlockHeight)
    }
    inWindow.set(p.signature, holds)
  }
  return seenBlock(entries, (p) => p.signature, seen, (p) => inWindow.get(p.signature) === true)
}

/**
 * Same for TRON; an entry stops blocking when its hold (this device's clock)
 * or, on older entries, its expiration passes. An entry dated more than the
 * longest hold ahead of the clock is dated now first (redateAhead). The
 * transaction's own expiration, which is never dated anew, holds as well: a
 * clock put back for a moment, and right again at the next check, left the
 * hold in the past while the first payment could still land (review
 * 2026-12-24). One further off than any hold lasts says a clock was wrong,
 * and holds nothing.
 */
export async function tronInFlightBlock(
  chainId: string,
  seen: (txid: string) => Promise<boolean>,
): Promise<InFlightBlock<PendingTron> | null> {
  await redateAhead('tron', chainId, TRON_HOLD_MAX_MS)
  const entries = await withFreshSecure(NAME, () => pendingTron(chainId))
  const now = Date.now()
  return seenBlock(entries, (p) => p.txid, seen, (p) => tronMayLand(p, now))
}

/**
 * Before a check of a chain's attempts (audit 2026-12-16): an entry dated
 * more than `window` ahead of this device's clock was recorded while the
 * clock ran fast, and the clock has since been set right. Its age read as
 * below zero, so it held the next send until the clock caught up (a week
 * fast, a week on hold, with nothing to dismiss), and it stayed on the
 * ledger as long:
 *   UTXO (utxo-3): "from the last half hour" (UTXO_TTL_MS) held every send
 *     on its account, and Speed up;
 *   Solana: neither the hard limit (SOL_TTL_HARD_MS) nor the chain's height
 *     ended the hold, as a height read against an age below zero looked
 *     like no block height at all and was set aside;
 *   EVM: an attempt the network has never seen stayed younger than its
 *     grace (EVM_UNKNOWN_GRACE_MS), and read as still waiting;
 *   TRON: the date its hold ends (holdUntil) was as far ahead (review
 *     2026-12-24).
 * Its true age can't be below zero, so it is dated now and written back: it
 * holds one window more at most, and nothing is dropped unseen. TRON's hold
 * keeps its length, counted from now: that covers what was left of the
 * transaction's own window whenever it was recorded. An entry less than a
 * window ahead keeps its date, and stamps keep theirs (gates compare them,
 * never the clock).
 */
async function redateAhead(of: Pending['kind'], chainId: string | number, window: number): Promise<void> {
  await update((items) => {
    const now = Date.now()
    const ahead = (q: unknown): q is Pending =>
      isEntry(q) && q.kind === of && q.chainId === chainId && q.ts - now > window
    const datedNow = (q: Pending): Pending =>
      q.kind === 'tron' && q.holdUntil !== undefined
        ? { ...q, ts: now, holdUntil: now + Math.min(q.holdUntil - q.ts, window) }
        : { ...q, ts: now }
    return items.some(ahead) ? items.map((q) => (ahead(q) ? datedNow(q) : q)) : null
  })
}

/**
 * Same for the UTXO chains, with the provider's "is this txid known" as the
 * lookup. Holds a send back for at most UTXO_TTL_MS from an attempt's date,
 * once a date more than that ahead of the clock is made now
 * (redateAhead).
 */
export async function utxoInFlightBlock(
  chainId: string,
  seen: (txid: string) => Promise<boolean>,
  account?: string,
): Promise<InFlightBlock<PendingUtxo> | null> {
  await redateAhead('utxo', chainId, UTXO_TTL_MS)
  const entries = await withFreshSecure(NAME, () => pendingUtxo(chainId).filter(forAccount(account)))
  const now = Date.now()
  return seenBlock(entries, (p) => p.txid, seen, (p) => now - p.ts < UTXO_TTL_MS)
}

/**
 * Before a Speed up (bug audit 2026-10-27, BH5): a recorded UTXO attempt on
 * this chain, other than the transaction being replaced, that the network
 * doesn't show yet. A scan can't see what such an attempt spends, so a
 * replacement built now could take the same coin and cancel it. Attempts
 * the network shows are in the scan and don't block; nothing is dropped
 * here (the next send's check does that, and reports a landed one). A date
 * more than a window ahead of the clock is made now first, as for a send
 * (redateAhead).
 */
export async function utxoUnseenBlock(
  chainId: string,
  seen: (txid: string) => Promise<boolean>,
  replacing: string,
  account?: string,
): Promise<InFlightBlock<PendingUtxo> | null> {
  await redateAhead('utxo', chainId, UTXO_TTL_MS)
  const entries = await withFreshSecure(NAME, () => pendingUtxo(chainId).filter(forAccount(account)))
  const now = Date.now()
  for (const p of entries) {
    if (p.txid === replacing || now - p.ts >= UTXO_TTL_MS) continue
    let wasSeen: boolean
    try {
      wasSeen = await seen(p.txid)
    } catch {
      return { entry: p, reason: 'unreachable' }
    }
    if (!wasSeen) return { entry: p, reason: 'pending' }
  }
  return null
}

/** "a moment ago" / "3 minutes ago" / "2 hours ago" for user-facing refusals. */
export function agoText(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 60) return 'a moment ago'
  const m = Math.round(s / 60)
  if (m < 90) return m === 1 ? 'a minute ago' : `${m} minutes ago`
  const h = Math.round(m / 60)
  return h === 1 ? 'an hour ago' : `${h} hours ago`
}
