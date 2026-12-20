// The wallet's own record of the cross-chain swaps it has sent.
//
// Contract:
//   xswaps(): XSwapRecord[]                   — every record, newest first
//   xswapsFor(from) / unfinishedXSwaps()      — the same, filtered, for display
//   followedXSwaps()                          — the rows a status check asks
//                                               about (see "Followed")
//   findXSwap(from, txid)                     — the record of one transaction
//   xswapUnreadable(from, txid): boolean      — storage holds a row for it
//                                               that this build can't read
//   xswapFinished(state): boolean
//   recordXSwap(row, session): void           — BEFORE the broadcast. Throws
//                                               when the wallet has locked
//                                               since `session`, the row
//                                               isn't a valid record, or the
//                                               list can't take it
//   updateXSwap(from, txid, change, session, opts?)
//                                             — a move the table under
//                                               "Moves" allows, and the
//                                               status check's own notes
//   reopenXSwap(from, txid, session)          — `lost` back to `sent`, for
//                                               sendXSwap alone
//   dropXSwap(from, txid, session)            — the first broadcast was
//                                               refused: nothing was sent
//   xswapsWritable(): boolean                 — false for a list a newer
//                                               version of the wallet wrote
//   syncXSwaps(): Promise<void>               — another window may have written
//   xswapsStored(): Promise<boolean>          — the last write reached storage
//   mergeXSwaps(base, mine, fresh)            — the secure store's merge for a
//                                               window whose write storage
//                                               refused (registered here)
//   onXSwapsChange(listener) / xswapsRevision()   — for the UI to re-read
//
// Why it exists: on its own chain a swap is a payment to an address nobody
// has heard of. Only this record says it was a swap, which coin was to
// arrive, at which of the wallet's addresses and how much at least. Activity
// names the row from it, the status check picks up from it after a lock
// (the row holds all it needs: the coin and the transaction id), and it is
// how a screen tells a swap's transaction from an ordinary payment before it
// offers Speed up (the swap network follows one transaction id, so a swap's
// is never replaced).
//
// Trust: DISPLAY state, exactly as a history answer is. It never makes an
// address trusted (the lookalike check trusts only sentlog.ts and the contact
// book, and a swap's deposit address is kept out of the send log), and it
// never feeds a send. What was signed (amount, instruction, the address paid,
// destination, minimum, refund address) is fixed when the row is written and
// no later write can touch it. A status answer moves a row along the table
// under "Moves" and nothing else: never back to an earlier stage, never out
// of `paid`, `refunded` or `part`, and of everything an answer holds only the
// state and two transaction ids are kept, each id only if it is made of
// letters and digits and only with the state it belongs to. So a lying status
// server can end a row with the wrong word. It can't rewrite what the wallet
// signed, and the destination card's own scan shows what arrived.
//
// States, in order:
//   sent      recorded and broadcast (or about to be)
//   seen      the swap network has seen the deposit
//   swapping  it is being swapped
//   paying    the payout (or refund) is planned and not yet sent
// and then an ending:
//   paid      paid out in full; outId is the payout on the destination chain
//   refunded  returned, less the network's fees; refundId is on the source chain
//   part      part paid and the rest returned; both ids
//   none      the network finished and plans to pay nothing
//   lost      the wallet could not find the deposit: neither the swap network
//             nor the coin's own data service had seen it. Only a row still
//             `sent` can be marked so: one the swap network has seen did get
//             there
// How long a swap has waited is worked out from `ts` when it is shown;
// nothing about waiting is stored.
//
// Moves. The store judges a move by the two states alone. Every rule about
// time, and about who must have said what before a row moves, is the status
// check's (pollXSwaps in xswap.ts):
//   sent                    to any other state
//   seen, swapping, paying  to a later stage or an ending, never to `lost`
//   lost                    to seen, swapping, paying, paid, refunded, part
//                           or none
//   none                    to paid, refunded or part
//   paid, refunded, part    nowhere: the network reported them, and they
//                           are frozen
// `lost` and `none` can be left because both are read from something that
// was missing, and what is missing can turn up. `lost` is the one ending the
// chain itself doesn't enforce: the signed bytes stay valid until their coins
// are spent another way, and a node keeps an unconfirmed Bitcoin or Litecoin
// transaction for two weeks by default, so a deposit nobody could find after
// half an hour can still be mined days later. While both were final, a row
// marked `lost` two minutes after a clean send stayed `lost` for good and was
// never asked about again (review 2026-12-08). Whether a swap the network
// ended with nothing paid can still be returned later was not settled, so
// `none` may move to an ending that pays. No status answer puts a row back to
// `sent`. reopenXSwap is the one way there, for sendXSwap alone: a fresh
// review that built the same bytes is about to send them again, and the row
// must not go on saying the swap can't be found.
//
// Followed. The status check asks about every row that can still change: the
// unfinished ones, and a `lost` or `none` row until it is `final`
// (followedXSwaps). The check marks such a row `final` only after it has
// asked again at least 14 days after the swap was recorded and heard the
// same, never by age alone, so a wallet that stayed closed through those days
// still asks once. Here that takes a write of its own: `final` is accepted
// only for a row that already is `lost` or `none`, never in the write that
// makes it so. A row that is no longer followed is frozen: no state, id or
// note of it changes again.
//
// Bookkeeping. Three optional fields belong to the status check and to
// nobody else. They are never shown as facts, never make anything trusted
// and never feed a send:
//   unseenAt  when the coin's own data service first said it has never seen
//             the deposit (`lost` takes two such answers some minutes
//             apart). Kept only on a row still `sent`
//   shown     true once that service has shown the deposit: it is then never
//             asked about this row again
//   final     true on a `lost` or `none` row that a later check confirmed
// A build that doesn't know a field writes a row it can read back without
// it. So each of the three is safe to lose: the cost is one more question to
// a server, never a wrong ending. A field added later must be as safe.
//
// Storage: the encrypted secure store ('xswaps' → kailah.sec.xswaps):
// ciphertext while locked, keyed to this seed, removed by erase with every
// other kailah.sec.* blob. Like the send log it does not follow the recovery
// phrase to another device: there a past swap shows as an ordinary payment.
// Shape { v: 1, list }, a row's fields as in XSwapRecord with amounts as
// decimal strings. Every row is checked again on the way back in. One that
// fails is neither shown nor followed, and neither is a second row for the
// same transaction. The parsed list hangs off the store's own object (a
// WeakMap), so a lock or an erase drops it with that object.
//
// Rows this build can't read. The blob opens only with this wallet's key, so
// a row that fails the check was written by another build of the wallet: a
// later one that knows a coin or a state this one doesn't, in a tab opened
// after an update while this tab stayed open. Writing the list back without
// such a row erased a swap that was under way (review 2026-12-08). So the row
// is carried: kept exactly as stored and written by every write, after this
// build's own rows, outside XSWAP_KEEP, up to CARRY_MAX of them. It is filed
// under its coin and transaction id when those two read. An entry without
// them can't be told from rubbish and is dropped, and a row this build CAN
// read for the same transaction stands in its place. This build never sends
// a transaction whose row it can't read (xswapUnreadable; recordXSwap
// refuses it): it took that for "no record", told a Retry that nothing was
// sent, and a fresh review of the same bytes wrote a new row over the other
// build's.
//
// A newer list. This build writes v 1, and a later one should too: new
// fields are optional, and the rule above covers rows. Should a later build
// raise `v` all the same, this one shows what it can read of that list and
// writes NOTHING: record, update, reopen and drop all refuse (xswapsWritable,
// XSWAPS_NEWER). Before this rule a v 2 list read as empty, and the next swap
// wrote v 1 over it.
//
// Sessions: every write carries the storeSession() its caller took when the
// swap was prepared (or the status check began), and writes nothing once the
// wallet has locked, been erased or been unlocked again. A status answer
// arrives after a network wait: without this it could land in the next
// wallet's store.
//
// Windows: a write built on an old copy drops what another window added.
// So updateXSwap, reopenXSwap and dropXSwap bring this window up to date
// first, and read again if this window itself wrote while they were reading
// (upToDate: a swap confirmed in the middle of a status check). recordXSwap
// answers at once (the row is in place, or it has thrown), so it can't wait
// for storage: its caller runs syncXSwaps() just before it. A window whose
// write storage refused (quota full) still reads storage, and puts its own
// unsaved changes back on top (mergeXSwaps: a row both windows wrote moves
// on only by the table under "Moves"; this window's `lost` overrides nothing
// the other wrote since, and the other's `final`, when that is all it
// changed, gives way to what this window read since), as the in-flight
// ledger and the contact book do. Without that, the store
// kept that window's own copy: it never saw a row another window wrote
// since, and its next write that landed erased the row, so a swap recorded
// meanwhile left the list and the status check stopped following it
// (2026-12-16). There is no lock across windows (Web Locks) in this version,
// so two windows whose writes cross within the moment one encryption takes
// can still lose one of the two changes. A lost step or note is asked for
// again by the next status check; a lost new row is put back by sendXSwap,
// which knows the swap from the in-flight ledger.
//
// Size: every followed row is kept, however old, because a swap that can
// still change must never fall off; the other rows fill what is left of
// XSWAP_KEEP, newest first.
//
// Engines: like contacts.ts this module judges addresses through
// addrcheck.ts and takes the coin table from xswapcfg.ts, so reading it for
// an Activity row loads no engine, no transaction builder and nothing that
// calls a network.

import { isAddressOn } from './addrcheck'
import { refreshSecure, secureGet, securePersisted, secureSet, setSecureMerge, storeSession } from './securestore'
import { isXSwapFrom, xswapAsset, type XSwapFrom } from './xswapcfg'

/** Rows kept once followed ones are counted; a personal wallet takes years to fill it. */
export const XSWAP_KEEP = 100

/** How many rows this build can't read it carries for the build that can. */
const CARRY_MAX = 100

export type XSwapState = 'sent' | 'seen' | 'swapping' | 'paying' | 'paid' | 'refunded' | 'part' | 'none' | 'lost'

const FINISHED = 4
/** The four stages in their order; the five endings share the top rank. */
const RANK: Readonly<Record<XSwapState, number>> = {
  sent: 0,
  seen: 1,
  swapping: 2,
  paying: 3,
  paid: FINISHED,
  refunded: FINISHED,
  part: FINISHED,
  none: FINISHED,
  lost: FINISHED,
}

function isState(v: unknown): v is XSwapState {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(RANK, v)
}

/**
 * Whether a swap in this state has ended, for display. `lost` and `none` are
 * endings a later answer may still replace: the status check goes by
 * followedXSwaps(), not by this.
 */
export function xswapFinished(state: XSwapState): boolean {
  return RANK[state] === FINISHED
}

/** The two endings read from something missing: a later answer may replace them. */
const leavable = (state: XSwapState): boolean => state === 'lost' || state === 'none'

/** The table under "Moves" in the header: whether a row in one state may be put in another. */
function mayMove(from: XSwapState, to: XSwapState): boolean {
  if (from === to) return false
  switch (from) {
    case 'sent':
      return true
    case 'seen':
    case 'swapping':
    case 'paying':
      return to !== 'lost' && RANK[to] > RANK[from]
    case 'lost':
      return to !== 'sent'
    case 'none':
      return to === 'paid' || to === 'refunded' || to === 'part'
    default:
      // paid, refunded, part: what the network reported stays
      return false
  }
}

export interface XSwapRecord {
  from: XSwapFrom
  /** the deposit's transaction id on the source chain, lowercase: the id the swap network tracks */
  txid: string
  /** when it was sent, ms on this device's clock */
  ts: number
  /** source smallest units: what the swap network's address was paid */
  amount: bigint
  /** the coin to arrive: an XSwapAsset id */
  to: string
  /** the wallet's own address it is to arrive at */
  toAddress: string
  /** quoted, and the least the user was told to expect: 1e8 units of the target, whatever the coin */
  expected: bigint
  minimum: bigint
  /** the instruction, exactly as signed */
  memo: string
  /** the swap network's address the deposit paid */
  vault: string
  /** input 0's address: where the network sends a refund */
  refundAddress: string
  state: XSwapState
  /** the payout's id on the destination chain, as the network wrote it (`paid`, `part`) */
  outId?: string
  /** the refund's id on the source chain, as the network wrote it, capitals included (`refunded`, `part`) */
  refundId?: string
  /** the status check's note: when the coin's data service first said "never seen", ms; a `sent` row only */
  unseenAt?: number
  /** the status check's note: the coin's data service has shown the deposit */
  shown?: true
  /** the status check's note: a later check confirmed this `lost` or `none`, and the row is frozen */
  final?: true
}

/**
 * What updateXSwap may be asked to change. A state is judged by the table
 * under "Moves"; the two ids count only in the write that moves the row to
 * the state they belong to; the rest are the status check's notes
 * (`unseenAt`: a time, or null to clear it).
 */
export interface XSwapChange {
  state?: XSwapState
  outId?: string
  refundId?: string
  unseenAt?: number | null
  shown?: true
  final?: true
}

const NAME = 'xswaps'
const TXID = /^[0-9a-f]{64}$/
/** a whole number above zero, written the one way */
const UNITS = /^[1-9]\d{0,29}$/
/** a swap instruction as the chain carries it: "=:" and on, printable ASCII, 80 bytes at most */
const MEMO = /^=:[\x20-\x7e]{0,78}$/
// The two ids come from a status answer and become explorer links: only
// letters and digits get through. A source chain's id is 64 hex; a
// destination's is hex on most chains and base58 on Solana.
const REFUND_ID = /^[0-9a-fA-F]{64}$/
const OUT_ID = /^[0-9A-Za-z]{32,100}$/
// What a row this build can't read is filed under. The two fields are held to
// a shape and a length, no more: the coin may be one this build has never
// heard of, with ids written another way.
const CARRY_FROM = /^[a-z0-9-]{1,32}$/
const CARRY_TXID = /^[0-9A-Za-z]{1,128}$/

/** One row as stored: XSwapRecord with its bigints as decimal strings. */
type StoredRow = Omit<XSwapRecord, 'from' | 'amount' | 'expected' | 'minimum' | 'state'> & {
  from: string
  amount: string
  expected: string
  minimum: string
  state: string
}

const keyOf = (from: string, txid: string): string => `${from}:${txid}`
const newestFirst = (a: XSwapRecord, b: XSwapRecord): number => b.ts - a.ts
const carriesOut = (state: XSwapState): boolean => state === 'paid' || state === 'part'
const carriesRefund = (state: XSwapState): boolean => state === 'refunded' || state === 'part'
/** a moment on this device's clock, as `ts` and `unseenAt` hold one */
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0

function toStored(r: XSwapRecord): StoredRow {
  return {
    from: r.from,
    txid: r.txid,
    ts: r.ts,
    amount: r.amount.toString(),
    to: r.to,
    toAddress: r.toAddress,
    expected: r.expected.toString(),
    minimum: r.minimum.toString(),
    memo: r.memo,
    vault: r.vault,
    refundAddress: r.refundAddress,
    state: r.state,
    ...(r.outId !== undefined && { outId: r.outId }),
    ...(r.refundId !== undefined && { refundId: r.refundId }),
    ...(r.unseenAt !== undefined && { unseenAt: r.unseenAt }),
    ...(r.shown === true && { shown: true as const }),
    ...(r.final === true && { final: true as const }),
  }
}

function units(v: unknown): bigint | null {
  return typeof v === 'string' && UNITS.test(v) ? BigInt(v) : null
}

/** One stored row back as a record, or null for anything not exactly right. */
function fromStored(v: unknown): XSwapRecord | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Partial<Record<keyof XSwapRecord, unknown>>
  if (typeof r.from !== 'string' || !isXSwapFrom(r.from)) return null
  if (typeof r.txid !== 'string' || !TXID.test(r.txid)) return null
  if (!isTime(r.ts)) return null
  const amount = units(r.amount)
  const expected = units(r.expected)
  const minimum = units(r.minimum)
  if (amount === null || expected === null || minimum === null) return null
  // a coin the table knows, other than the one sent, arriving at an address that is one on its network
  if (typeof r.to !== 'string') return null
  const asset = xswapAsset(r.to)
  if (asset === undefined || asset.id === r.from) return null
  if (typeof r.toAddress !== 'string' || !isAddressOn(asset.kind, asset.network, r.toAddress)) return null
  if (typeof r.memo !== 'string' || !MEMO.test(r.memo)) return null
  if (typeof r.vault !== 'string' || !isAddressOn('utxo', r.from, r.vault)) return null
  if (typeof r.refundAddress !== 'string' || !isAddressOn('utxo', r.from, r.refundAddress)) return null
  if (!isState(r.state)) return null
  // an id that isn't one spoils the row; a good one stays only with an ending that has it
  if (r.outId !== undefined && !(typeof r.outId === 'string' && OUT_ID.test(r.outId))) return null
  if (r.refundId !== undefined && !(typeof r.refundId === 'string' && REFUND_ID.test(r.refundId))) return null
  // The three notes never spoil a row: one that isn't right, or sits on a
  // state it has no meaning for, is left out, which costs one more check.
  return {
    from: r.from,
    txid: r.txid,
    ts: r.ts,
    amount,
    to: asset.id,
    toAddress: r.toAddress,
    expected,
    minimum,
    memo: r.memo,
    vault: r.vault,
    refundAddress: r.refundAddress,
    state: r.state,
    ...(r.outId !== undefined && carriesOut(r.state) && { outId: r.outId }),
    ...(r.refundId !== undefined && carriesRefund(r.state) && { refundId: r.refundId }),
    ...(isTime(r.unseenAt) && r.state === 'sent' && { unseenAt: r.unseenAt }),
    ...(r.shown === true && { shown: true as const }),
    ...(r.final === true && leavable(r.state) && { final: true as const }),
  }
}

/**
 * A caller's row held to the rules a stored one is, or null. Amounts must be
 * bigints: no number gets in. The status check's notes don't come in with a
 * new record: only updateXSwap writes them.
 */
function checked(row: XSwapRecord): XSwapRecord | null {
  if (!row || typeof row !== 'object') return null
  if (typeof row.amount !== 'bigint' || typeof row.expected !== 'bigint' || typeof row.minimum !== 'bigint') return null
  const clean = fromStored(toStored(row))
  if (clean === null) return null
  delete clean.unseenAt
  delete clean.shown
  delete clean.final
  return clean
}

/**
 * What a row this build can't read is filed under: its coin and transaction
 * id, or null when those two don't read. A 64-character hex id is filed in
 * lowercase, as this build's own rows are, so the two kinds of row meet on
 * one key; any other id is kept as written (a Solana id is case-sensitive).
 */
function carryKey(v: unknown): string | null {
  if (!v || typeof v !== 'object') return null
  const { from, txid } = v as { from?: unknown; txid?: unknown }
  if (typeof from !== 'string' || !CARRY_FROM.test(from)) return null
  if (typeof txid !== 'string' || !CARRY_TXID.test(txid)) return null
  return keyOf(from, REFUND_ID.test(txid) ? txid.toLowerCase() : txid)
}

interface Parsed {
  /** newest first */
  list: XSwapRecord[]
  byKey: Map<string, XSwapRecord>
  /** the rows this build can't read, exactly as stored, in stored order: see "Rows this build can't read" */
  carried: Map<string, unknown>
  /** false for a list a newer version of the wallet wrote: shown, never written */
  writable: boolean
  /** differs for every object the store has handed back */
  revision: number
}

// The parsed list and its index, kept for as long as the store keeps the
// object they were read from, and no longer: a lock or an erase clears the
// store's mirror, and these go with it.
const parsedOf = new WeakMap<object, Parsed>()
const EMPTY: Parsed = { list: [], byKey: new Map(), carried: new Map(), writable: true, revision: 0 }
let revisions = 0
const listeners = new Set<() => void>()

/** A stored value's version and list, as written; nothing of a value that is no object. */
function shapeOf(raw: unknown): { v?: unknown; list?: unknown } {
  return raw !== null && typeof raw === 'object' ? (raw as { v?: unknown; list?: unknown }) : {}
}

/** A list a newer version of the wallet wrote: its `v` is above this build's. */
function newerList(raw: unknown): boolean {
  const { v } = shapeOf(raw)
  return typeof v === 'number' && v > 1
}

function load(): Parsed {
  const raw = secureGet(NAME)
  if (raw === null || typeof raw !== 'object') return EMPTY
  const known = parsedOf.get(raw)
  if (known !== undefined) return known
  const parsed: Parsed = { ...readList(raw), revision: ++revisions }
  parsedOf.set(raw, parsed)
  return parsed
}

/**
 * Any stored value read as this build reads the list, with nothing kept and
 * nothing counted: load() reads the mirror through it, and mergeXSwaps the
 * three copies it is given. Something that is no list reads as no record
 * (and may be written over), as it always has; a list a newer version
 * wrote is read as far as this build can, and is not writable.
 */
function readList(raw: unknown): Omit<Parsed, 'revision'> {
  const list: XSwapRecord[] = []
  const byKey = new Map<string, XSwapRecord>()
  const unread = new Map<string, unknown>()
  const { v, list: stored } = shapeOf(raw)
  const newer = newerList(raw)
  if ((v === 1 || newer) && Array.isArray(stored)) {
    for (const entry of stored) {
      const r = fromStored(entry)
      if (r === null) {
        const key = carryKey(entry)
        if (key !== null && !unread.has(key)) unread.set(key, entry)
        continue
      }
      const key = keyOf(r.from, r.txid)
      // one transaction, one row: the first stands
      if (byKey.has(key)) continue
      byKey.set(key, r)
      list.push(r)
    }
  }
  // a row this build can read stands in place of one it can't, wherever the two sat in the list
  const carried = new Map<string, unknown>()
  for (const [key, entry] of unread) {
    if (carried.size >= CARRY_MAX) break
    if (!byKey.has(key)) carried.set(key, entry)
  }
  list.sort(newestFirst)
  return { list, byKey, carried, writable: !newer }
}

/** The row of one transaction in a parsed list. The id is matched without case: the swap network writes capitals. */
function rowOf(parsed: Parsed, from: string, txid: string): XSwapRecord | undefined {
  if (typeof from !== 'string' || typeof txid !== 'string') return undefined
  return parsed.byKey.get(keyOf(from, txid.toLowerCase()))
}

/** Whether a parsed list carries a row it couldn't read for this transaction. */
function carriedIn(parsed: Parsed, from: string, txid: string): boolean {
  if (typeof from !== 'string' || typeof txid !== 'string') return false
  return parsed.carried.has(keyOf(from, txid)) || parsed.carried.has(keyOf(from, txid.toLowerCase()))
}

// Readers get copies: a caller that changes one changes nothing here.
const copy = (r: XSwapRecord): XSwapRecord => ({ ...r })

/** Every swap this device has recorded, newest first. */
export function xswaps(): XSwapRecord[] {
  return load().list.map(copy)
}

/** The swaps sent from one coin, newest first. */
export function xswapsFor(from: XSwapFrom): XSwapRecord[] {
  return load()
    .list.filter((r) => r.from === from)
    .map(copy)
}

/**
 * The record of this transaction, if it was a swap. `from` is any chain id:
 * a chain no swap starts from simply has none. "None" can also mean a row
 * this build can't read: whoever is about to send asks xswapUnreadable too.
 */
export function findXSwap(from: string, txid: string): XSwapRecord | undefined {
  const row = rowOf(load(), from, txid)
  return row === undefined ? undefined : copy(row)
}

/**
 * Whether storage holds a row for this transaction that this build can't
 * read (another build of the wallet wrote it). Such a swap is not shown and
 * not followed here, and must not be sent from here: findXSwap says "no
 * record" of it, which is not the same as nothing having been sent.
 */
export function xswapUnreadable(from: string, txid: string): boolean {
  return carriedIn(load(), from, txid)
}

/** The swaps that haven't ended, for display. The status check asks about more: followedXSwaps(). */
export function unfinishedXSwaps(): XSwapRecord[] {
  return load()
    .list.filter((r) => !xswapFinished(r.state))
    .map(copy)
}

/** Whether the status check still asks about a row: it hasn't ended, or its `lost` or `none` isn't `final` yet. */
const followed = (r: XSwapRecord): boolean => !xswapFinished(r.state) || (leavable(r.state) && r.final !== true)

/**
 * The swaps a status check asks about, newest first: every unfinished one,
 * and every `lost` or `none` one that no later check has confirmed (`final`).
 */
export function followedXSwaps(): XSwapRecord[] {
  return load().list.filter(followed).map(copy)
}

/**
 * Whether this build may write the list: false when the stored one was
 * written by a newer version of the wallet (its `v` is above this build's).
 * Every write then refuses, and XSWAPS_NEWER is what to tell the user. True
 * while the wallet is locked or nothing is stored: a write is then stopped,
 * or not, by its session.
 */
export function xswapsWritable(): boolean {
  return load().writable
}

/**
 * What is kept, newest first: every followed row, and the newest of the
 * others while the whole list stays within XSWAP_KEEP. A plain cut at
 * XSWAP_KEEP could drop a swap that can still change.
 */
function pruned(list: XSwapRecord[]): XSwapRecord[] {
  const sorted = [...list].sort(newestFirst)
  let room = XSWAP_KEEP - sorted.filter(followed).length
  const out: XSwapRecord[] = []
  for (const r of sorted) {
    if (followed(r)) out.push(r)
    else if (room > 0) {
      out.push(r)
      room -= 1
    }
  }
  return out
}

const notify = (): void => {
  for (const listener of [...listeners]) listener()
}

/** How many times this window has written the list: a count, nothing of the list itself. */
let written = 0

/**
 * Replace the stored list with these rows, pruned, followed by every carried
 * row as it was read. `parsed` is the list the rows were built from. False,
 * with nothing written, when a newer version of the wallet wrote that list:
 * the one place that rule is applied, so no writer can pass it by.
 */
function write(parsed: Parsed, list: XSwapRecord[]): boolean {
  if (!parsed.writable) return false
  written += 1
  secureSet(NAME, { v: 1, list: [...pruned(list).map(toStored), ...parsed.carried.values()] })
  notify()
  return true
}

const REREAD_TRIES = 5

/**
 * Re-read the list from storage, for a write that is about to build on it.
 *
 * The store's re-read takes a moment to decrypt, and then puts what it read
 * into the mirror even if this window wrote in that moment: the older copy
 * covers the write, and a change built on that copy takes the row off the
 * disk as well. A swap recorded while a status update was re-reading vanished
 * that way under test (2026-12-08), after xswapsStored() had said true. So
 * read again whenever a write of this window crossed the read: the second
 * read waits for that write to land first.
 *
 * False when no clean read came (writes kept crossing): the caller then
 * changes nothing, and the next status check asks again.
 */
async function upToDate(): Promise<boolean> {
  for (let tries = 0; tries < REREAD_TRIES; tries++) {
    const before = written
    await refreshSecure(NAME)
    if (written === before) return true
  }
  return false
}

const NOT_RECORDED_LOCKED =
  'The wallet has been locked since this swap was prepared, so it stopped before sending it. Start the swap again.'
const NOT_RECORDED_INVALID = "The wallet couldn't keep a record of this swap, so it stopped before sending it."

/**
 * What to tell the user when the list was written by a newer version of the
 * wallet (xswapsWritable). The words cover both ways there: another window
 * running newer code, and a release that was taken back.
 */
export const XSWAPS_NEWER =
  'Your swaps were saved by a newer version of the wallet. Reload this window; if this stays, update the wallet.'

/**
 * What to tell the user when the list holds a row for this very swap that
 * this build can't read (xswapUnreadable). It claims nothing about whether
 * the swap went out: this build can't tell.
 */
export const XSWAP_UNREADABLE =
  "Another version of the wallet saved this swap's record, and this one can't read it. Reload this window; if this stays, update the wallet."

/**
 * Record a swap, BEFORE its transaction is broadcast: a swap the wallet
 * can't record is not sent. `session` is storeSession() from when the swap
 * was prepared. Throws, having written nothing, when the wallet has locked
 * (or been erased, or unlocked again) since, when the row is not a valid
 * record, when a newer version of the wallet wrote the list (XSWAPS_NEWER),
 * and when the list holds a row for this transaction that this build can't
 * read (XSWAP_UNREADABLE): a second row would take the first one's place.
 *
 * A transaction already recorded keeps its row exactly as it is, and nothing
 * is written: a Retry sends the same bytes, so there is nothing new to say,
 * and by then the status check may have moved the row on. That holds for a
 * row that has ended too. Whoever sends looks at the row first (findXSwap),
 * and puts a `lost` one back to `sent` through reopenXSwap.
 */
export function recordXSwap(row: XSwapRecord, session: number): void {
  if (storeSession() !== session) throw new Error(NOT_RECORDED_LOCKED)
  const clean = checked(row)
  if (clean === null) throw new Error(NOT_RECORDED_INVALID)
  const parsed = load()
  if (!parsed.writable) throw new Error(XSWAPS_NEWER)
  if (carriedIn(parsed, clean.from, clean.txid)) throw new Error(XSWAP_UNREADABLE)
  if (rowOf(parsed, clean.from, clean.txid) === undefined) write(parsed, [clean, ...parsed.list])
}

/**
 * The row with a change applied, or null when nothing of it may be: the row
 * is frozen (`paid`, `refunded`, `part`, or `final`: the status check no
 * longer follows it, and it takes no note either), the state asked for is no
 * state, the move isn't in the table, or nothing would differ.
 *
 * The state decides. A move the table refuses refuses the whole change, notes
 * included, and a state equal to the row's own asks for no move. The rest is
 * taken where it has a meaning and left out where it has none, as an id that
 * isn't letters and digits always was: an id counts only in the write that
 * moves the row to a state that carries it; `unseenAt` only on a row that is
 * `sent` once the change is made, and it goes when the row leaves `sent`;
 * `final` only on a row that already was `lost` or `none`, so the answer that
 * ends a row can never also freeze it. Nothing that was signed is looked at.
 */
function changedRow(row: XSwapRecord, change: XSwapChange): XSwapRecord | null {
  if (!change || typeof change !== 'object') return null
  if (!followed(row)) return null
  const to = change.state
  if (to !== undefined && !isState(to)) return null
  const next: XSwapRecord = { ...row }
  const moves = to !== undefined && to !== row.state
  if (moves) {
    if (!mayMove(row.state, to)) return null
    next.state = to
    delete next.unseenAt
    if (carriesOut(to) && typeof change.outId === 'string' && OUT_ID.test(change.outId)) next.outId = change.outId
    if (carriesRefund(to) && typeof change.refundId === 'string' && REFUND_ID.test(change.refundId)) {
      next.refundId = change.refundId
    }
  }
  if (next.state === 'sent') {
    if (change.unseenAt === null) delete next.unseenAt
    else if (isTime(change.unseenAt)) next.unseenAt = change.unseenAt
  }
  if (change.shown === true) next.shown = true
  if (change.final === true && !moves && leavable(row.state)) next.final = true
  const differs =
    next.state !== row.state ||
    next.outId !== row.outId ||
    next.refundId !== row.refundId ||
    next.unseenAt !== row.unseenAt ||
    next.shown !== row.shown ||
    next.final !== row.final
  return differs ? next : null
}

/**
 * Change a swap's row from a status check: a move the table under "Moves"
 * allows, and the check's own notes (see changedRow for what counts).
 * `session` is storeSession() from before the answer was asked for.
 *
 * Resolves the row as it now stands when something was written, and null when
 * nothing was: the wallet has locked since, a newer version of the wallet
 * wrote the list, the row is gone, the change is none the store allows, or
 * `unless` said so. A stale window or a lying server can't move a row back,
 * out of `paid`, `refunded` or `part`, or out of a `final` ending.
 *
 * `opts.unless` is asked once, when everything else has passed, in the same
 * turn as the write, with nothing awaited between the two: what it says is
 * true of the moment the row changes. The status check passes "a send of
 * this swap is under way in this window" with `lost`. The re-read above takes
 * a moment, and a test made before it speaks for a moment that has passed.
 * A throw from it cancels the write as well, and reaches the caller.
 */
export async function updateXSwap(
  from: XSwapFrom,
  txid: string,
  change: XSwapChange,
  session: number,
  opts?: { unless?: () => boolean },
): Promise<XSwapRecord | null> {
  if (storeSession() !== session) return null
  // another window may have moved this row, or added one, since this one read
  if (!(await upToDate()) || storeSession() !== session) return null
  const parsed = load()
  if (!parsed.writable) return null
  const row = rowOf(parsed, from, txid)
  if (row === undefined) return null
  const next = changedRow(row, change)
  if (next === null) return null
  if (opts?.unless !== undefined && opts.unless()) return null
  write(parsed, parsed.list.map((r) => (r === row ? next : r)))
  return copy(next)
}

/**
 * Put a `lost` row back to `sent`: the swap is about to be sent again. For
 * sendXSwap alone, when a fresh review has built the very bytes of a swap the
 * wallet had marked as not found; no status answer comes this way. Whatever
 * the row said of a first "never seen" goes with `lost` (unseenAt lives on a
 * `sent` row only), so the status check starts its count again.
 *
 * Resolves true when this call made the row `sent`. False, with nothing
 * written, when the wallet has locked since `session`, a newer version of the
 * wallet wrote the list, or the row is gone, is not `lost`, or is `final`.
 */
export async function reopenXSwap(from: XSwapFrom, txid: string, session: number): Promise<boolean> {
  if (storeSession() !== session) return false
  if (!(await upToDate()) || storeSession() !== session) return false
  const parsed = load()
  const row = rowOf(parsed, from, txid)
  if (row === undefined || row.state !== 'lost' || row.final === true) return false
  const next: XSwapRecord = { ...row, state: 'sent' }
  return write(parsed, parsed.list.map((r) => (r === row ? next : r)))
}

/**
 * Forget a swap whose first broadcast the network refused outright: nothing
 * was sent, so there is nothing to follow. Only a row still `sent` goes: once
 * the swap network has seen the deposit, the row is the record of a real
 * swap, whatever a later broadcast answer says. Quietly does nothing when the
 * wallet has locked since `session`, and when a newer version of the wallet
 * wrote the list.
 */
export async function dropXSwap(from: XSwapFrom, txid: string, session: number): Promise<void> {
  if (storeSession() !== session) return
  if (!(await upToDate()) || storeSession() !== session) return
  const parsed = load()
  const row = rowOf(parsed, from, txid)
  if (row === undefined || row.state !== 'sent') return
  write(parsed, parsed.list.filter((r) => r !== row))
}

/**
 * Bring this window's copy up to date with storage: another window of the
 * wallet may have recorded a swap or moved one on. Run it before
 * recordXSwap, and before reading the rows a status check will ask about.
 */
export async function syncXSwaps(): Promise<void> {
  await upToDate()
}

/** Whether two rows say the same, as this build reads them: every field, the notes included. */
const sameRow = (a: XSwapRecord, b: XSwapRecord): boolean => JSON.stringify(toStored(a)) === JSON.stringify(toStored(b))

/**
 * Whether storage's row is the one this window last saw with `final` added
 * and nothing else: another window's status check settled the `lost` or
 * `none` for good, having heard the same once more two weeks on, and changed
 * nothing more. That check couldn't read what this window has read of the
 * row since, its write refused: a deposit the coin's data service now shows,
 * the swap found under way or paid out (both swap servers agreeing, as
 * leaving `lost` or `none` needs), or a send of these very bytes about to go
 * out again (reopenXSwap). It never settles a row that says any of those, so
 * this window's row stands over that `final` (mergeXSwaps), as it would over
 * an unchanged row, and so does this window's removal of the row (a prune
 * of one it read as ended: kept, the `final` ended the swap as not found,
 * though both swap servers had shown its payout here; final verification
 * of the swap list's merge, 2026-12-17). A `final` that came with that
 * window's own move (a `none` it read itself, then settled) is judged by
 * the table (onward).
 */
function settledSince(before: XSwapRecord, stored: XSwapRecord): boolean {
  if (stored.final !== true || before.final === true) return false
  const unsettled: XSwapRecord = { ...stored }
  delete unsettled.final
  return sameRow(before, unsettled)
}

/**
 * Storage's row moved on to this window's reading, or null when storage's
 * row stands: where the merge judges a row both copies changed. Only a move
 * the table under "Moves" allows, made as the status check's own write would
 * make it (changedRow): a row no longer followed takes nothing, an id comes
 * only with the state it belongs to, `unseenAt` goes with `sent`, and
 * `final` never comes in the write that moves a row. What was signed, and
 * every other field, is storage's row's; `shown` stays if either copy has
 * it. (Another window's `final` and nothing else is not judged here:
 * settledSince.)
 *
 * Never `lost`, though the table allows it from `sent`: unlike every other
 * reading it is drawn from what was missing (no try of the swap lately,
 * nothing seen), and the other window's write may be what changed that, its
 * own record or reopen of the swap before a try, or a "shown". So storage's
 * row stands, and the status check says `lost` again if it still holds (nor
 * does a `lost` undo another window's removal: putBack).
 */
function onward(theirs: XSwapRecord, mine: XSwapRecord): XSwapRecord | null {
  if (mine.state === 'lost' || !mayMove(theirs.state, mine.state)) return null
  return changedRow(theirs, { state: mine.state, outId: mine.outId, refundId: mine.refundId, shown: mine.shown })
}

/**
 * Whether a row this window changed, which storage no longer holds, goes
 * back as this window has it (mergeXSwaps). Another window takes a row off
 * the disk by dropping it while it is `sent` there (dropXSwap: its own first
 * broadcast was refused outright), or by pruning it past XSWAP_KEEP once it
 * no longer follows it: a swap it has ended, or one it settled for good. Two
 * writes that cross can cover a row as well (no lock across windows). What
 * the row was when this window last saw it there says which can have been:
 *   - `seen`, `swapping` or `paying`: the swap network had the deposit, so
 *     no window drops such a row, and it left only when another window ended
 *     the swap (paid, refunded, part, or nothing paid and settled) and pruned
 *     it. Nothing this window read before then moves it back: it stays off;
 *   - `sent`, `lost` or `none`: a drop, a crossing write, a prune of a row
 *     settled for good (from what was missing, as this window may have read
 *     since: settledSince), or a prune after another window ended the swap.
 *     It goes back, so a swap still going on keeps its row, unless this
 *     window's own reading is drawn from what was missing: a `final`, or a
 *     `lost` it made over a row that wasn't `lost` there (a drop, of a row
 *     still `sent`, says nothing went out either). A row `lost` there,
 *     settled for good or not, no window drops, so this window's `lost` of
 *     it comes back, followed until a check settles it again. All this
 *     holds when the row this window last saw there was already settled
 *     for good, and a merge left this window's reading over it
 *     (settledSince): refused then, a swap found under way, or about to be
 *     sent again, left the list once the other window pruned the settled
 *     row, and was no longer followed (final verification of the swap
 *     list's merge, 2026-12-17). Should the
 *     other window have ended the swap and pruned the row (the list full,
 *     the row among its oldest), the row shows this window's earlier reading
 *     until the next status answer moves it on, if it is still followed.
 */
function putBack(before: XSwapRecord, mine: XSwapRecord): boolean {
  if (!(before.state === 'sent' || leavable(before.state))) return false
  return mine.final !== true && (mine.state !== 'lost' || before.state === 'lost')
}

/**
 * A fresh copy of the list with this window's unsaved changes put back on
 * top: the secure store's merge for a window whose write storage refused
 * (quota full), registered below as the in-flight ledger and the contact
 * book register theirs (setSecureMerge). Without it the store kept that
 * window's own copy: it never saw a row another window wrote since, and its
 * next write that landed erased that row, so a swap recorded meanwhile left
 * the list and the status check stopped following it (2026-12-16).
 *
 * `base` is what storage held when this window last saw it, `mine` this
 * window's copy, `fresh` what storage holds now. Pure, and no value of the
 * three makes it throw. A row is found in each copy as the store finds one
 * (its coin and transaction id, the id without case), and what comes out
 * keeps every rule of the store:
 *   - a row this window added goes in, unless storage has that swap as
 *     well: then the reading further along by the table stands, and neither
 *     row moves back (onward: this window's `lost` stands over nothing);
 *   - a row this window changed replaces storage's when storage's is still
 *     the one this window last saw, or is that row settled for good and
 *     nothing more (settledSince: such a `final` was decided without what
 *     this window has read since). When another window changed it otherwise,
 *     this window's state is taken onto storage's row only by a move the
 *     table allows, and never as `lost` (onward), and otherwise storage's
 *     row stands. What was signed is never rewritten, no state comes out
 *     that neither copy holds, and a note that doesn't come through costs
 *     one more question, as ever. A row this window changed that storage no
 *     longer holds goes back as this window has it only when it was `sent`,
 *     `lost` or `none` there (settled for good or not) and this window's
 *     reading is no `final`, nor a `lost` of its own over a row that
 *     wasn't `lost` there (putBack): a row
 *     `seen`, `swapping` or `paying` there left only when another window
 *     ended the swap and pruned it, and stays off, while a swap that was
 *     going on keeps its row. Only where
 *     another window ended a `sent`, `lost` or `none` swap and pruned it
 *     does a row come back at this window's own reading, until the next
 *     status answer;
 *   - a row this window removed (pruned past XSWAP_KEEP, or dropped) leaves
 *     only when storage's row is still the one this window last saw, or is
 *     that row settled for good and nothing more (settledSince). This
 *     window prunes only a row it no longer follows (often in the very
 *     write that settled it, so storage's older copy may still be followed)
 *     and drops only one still `sent`; a row another window has changed
 *     since, followed again included, stays as that window left it;
 *   - everything else is as storage has it: other windows' rows, moves and
 *     removals, and the rows this build can't read, which stand exactly as
 *     stored, in place of any row of this window's for the same swap (as
 *     recordXSwap refuses to record one over them).
 * A list a newer version of the wallet wrote comes back exactly as stored:
 * it is shown and written by nothing. Storage holding no list, or something
 * that is no list, reads as no record, as it always has (readList), with
 * this window's changes on top. A `mine` that is not a list this build
 * wrote, or holds no change, has nothing to put back: storage's copy comes
 * back as it is. What comes out still holds changes storage lacks, so
 * xswapsStored() says false until a write lands.
 */
export function mergeXSwaps(base: unknown, mine: unknown, fresh: unknown): unknown {
  if (newerList(fresh)) return fresh
  const own = shapeOf(mine)
  if (own.v !== 1 || !Array.isArray(own.list)) return fresh
  const was = readList(base).byKey
  const now = readList(mine).byKey
  const theirs = readList(fresh)
  const rows = new Map(theirs.byKey)
  let changes = 0
  for (const [key, row] of now) {
    const before = was.get(key)
    if (before !== undefined && sameRow(before, row)) continue // unchanged here
    changes += 1
    if (theirs.carried.has(key)) continue // a row this build can't read stands
    const stored = rows.get(key)
    let next: XSwapRecord | null
    if (stored !== undefined) {
      // storage holds it as this window last saw it, or only settled it for good since: this window's row
      const theirsAsSeen = before !== undefined && (sameRow(stored, before) || settledSince(before, stored))
      // written there otherwise: by the table
      next = theirsAsSeen ? row : onward(stored, row)
    } else {
      // added here: it goes in; taken away there meanwhile: back only as putBack says
      next = before === undefined || putBack(before, row) ? row : null
    }
    if (next !== null) rows.set(key, next)
  }
  for (const [key, before] of was) {
    if (now.has(key)) continue
    changes += 1
    const stored = rows.get(key)
    // untouched since, or only settled for good there since, it goes as this window let it go; another window's change stands
    if (stored !== undefined && (sameRow(stored, before) || settledSince(before, stored))) rows.delete(key)
  }
  if (changes === 0) return fresh
  return { v: 1, list: [...[...rows.values()].sort(newestFirst).map(toStored), ...theirs.carried.values()] }
}

setSecureMerge(NAME, mergeXSwaps)

/**
 * Whether the newest write of the list reached storage, once it has been
 * tried: false when the browser refused it (quota full, storage disabled) or
 * the wallet is locked. A swap is broadcast only after this says true: a row
 * that exists in memory alone is gone at the next lock, and the swap with no
 * record would read as a payment to a stranger.
 */
export async function xswapsStored(): Promise<boolean> {
  return securePersisted(NAME)
}

/** Tell the UI when this window changes the list. Returns the unsubscribe. */
export function onXSwapsChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Changes whenever the list a read would return may have changed: with every
 * write, lock and unlock, and with every re-read from storage (another
 * window's write included; a re-read that found nothing new moves it too).
 * Steady between two reads of the same list, and zero while there is nothing
 * to read: locked, or no swap recorded yet.
 */
export function xswapsRevision(): number {
  return load().revision
}
