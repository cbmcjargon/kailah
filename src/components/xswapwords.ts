// The words for a cross-chain swap, in one place: what its Activity row is
// called, the sentence that says where it stands, the steps its status
// display walks through, and the links that go with them.
//
// Contract:
//   xswapRowTitle(rec)            the title of the row of the payment a swap sent
//   xswapLate(rec) / xswapLateTitle(rec) / xswapLateNote(chainName, rec)
//                                 a swap the wallet couldn't find that is in the history all the same
//   xswapStatusLine(rec)          one sentence: where the swap stands, or how it ended
//   xswapSteps(rec)               Sent, Seen, Swapping, Paying out and the ending, each marked
//   xswapStale(rec, now)          unfinished, and sent more than 24 hours ago
//   xswapStaleNote(rec)           what to say then
//   xswapOld(rec, now)            unfinished, and sent 30 days ago or more
//   xswapOldNote()                what to say then, in place of the 24-hour note
//   xswapCloseLine(rec)           the progress screen's last line: it can be closed, and what goes on
//   xswapIncomingTitle(kind)      the title of a refund's or a payout's own row
//   xswapHeading(rec)             a transaction detail's heading: "Swap to Litecoin"
//   xswapPaidToLabel(state) / xswapReturnLabel(state) / xswapReturnNote(state)
//                                 the words of a detail's two address rows, in the right tense
//   xswapTracker(txid)            the swap network's public tracker, for a person to open
//   xswapOutLink(rec) / xswapRefundLink(rec)
//                                 an explorer page for the payout's or the refund's id, or null
//   xswapOutIdText(rec) / xswapRefundIdText(rec)
//                                 those ids as an explorer of their chain takes them
//   inFlightName(entry, ago)      how a send form names an earlier payment still on its way
//   landedAfter(entry, form)      what going on does, when an earlier payment went through after all
//
// Everything here is display. A title or a status line comes from the
// wallet's own record of the swap (xswaplog.ts), whose state the swap
// network's servers move on: a lying server can end a row with the wrong
// word, and nothing here makes an address trusted or feeds a send.
//
// Two endings are not the last word, and no sentence here says they are. A
// swap the wallet couldn't find (`lost`), or one the swap network finished
// with nothing paid (`none`), is still asked about, and its record moves on
// if the swap turns up after all: the signed payment stays valid for as long
// as its coins are unspent, so "never sent" can't be known from here. Only a
// record marked `final` is no longer asked about.
//
// Light on purpose: Activity rows load with the unlocked wallet, so this file
// imports the swap's fixed facts (xswapcfg.ts), its records (xswaplog.ts) and
// the wallet's two tables of names, and never the module that calls the swap
// network (CLAUDE.md, "First load is code-split"; check-contacts G7 walks the
// import graph).
//
// Screens say "swap network", and never "memo", "vault", "affiliate" or
// "instruction".

import { NETWORK_LABELS, isRealNetworkId } from '../lib/netprefs'
import { CHAINS } from '../lib/networks'
import { xswapAsset, xswapSource } from '../lib/xswapcfg'
import { xswapFinished } from '../lib/xswaplog'
import type { XSwapRecord, XSwapState } from '../lib/xswaplog'

/** An unfinished swap older than this gets the "much longer than usual" note. */
export const XSWAP_STALE_MS = 24 * 3600 * 1000

/**
 * An unfinished swap this old is asked about once at each unlock and no more
 * (lib/xswap.ts paceOf, which this file may not import: check-xswap L5c
 * holds the two to the same age).
 */
export const XSWAP_OLD_MS = 30 * 24 * 3600 * 1000

type Swap = Pick<XSwapRecord, 'from' | 'to' | 'state' | 'final'>

/** The coin to arrive, in the three ways a sentence needs it. A record's coin is always in the table (xswaplog.ts). */
function target(rec: Pick<XSwapRecord, 'to'>): { symbol: string; name: string; network: string } {
  const asset = xswapAsset(rec.to)
  if (asset === undefined) return { symbol: 'coins', name: 'another coin', network: 'other' }
  const network = isRealNetworkId(asset.network) ? NETWORK_LABELS[asset.network].name : asset.name
  return { symbol: asset.symbol, name: asset.name, network }
}

/** The title of the Activity row of the payment that started this swap. */
export function xswapRowTitle(rec: Swap): string {
  const { symbol } = target(rec)
  switch (rec.state) {
    case 'sent':
    case 'seen':
    case 'swapping':
    case 'paying':
      return `Swapping to ${symbol}`
    case 'paid':
      return `Swapped to ${symbol}`
    case 'refunded':
      return 'Swap returned'
    case 'part':
      return 'Swapped in part'
    case 'none':
      return 'Swap not paid out'
    case 'lost':
      return 'Swap not found'
  }
}

/**
 * A swap the wallet couldn't find (`lost`) is, by that word, one whose
 * payment no one could see half an hour after it was sent. An Activity row is
 * a payment a data service DOES show. So a row with a `lost` record is the
 * case xswaplog.ts warns of: the signed payment went out, or came back into
 * view, after the wallet called it not found (a data service that took it and
 * passed it on late, or dropped it for a while when fees rose). The status
 * check moves the record on once the swap network reports the swap; until it
 * does, "not found" and "most likely never went out" could both be false on
 * that row. So the row and its detail claim neither way: they say what the
 * wallet knows and point at the tracker.
 */
export function xswapLate(rec: Pick<XSwapRecord, 'state'>): boolean {
  return rec.state === 'lost'
}

/** The title of such a row: what it was, with no word on how it went. */
export function xswapLateTitle(rec: Pick<XSwapRecord, 'to'>): string {
  return `Swap to ${target(rec).symbol}`
}

/**
 * What the detail of such a row says. The wallet goes on asking about the
 * swap unless a later check confirmed "not found" (`final`), and the note
 * says which of the two is so.
 */
export function xswapLateNote(chainName: string, rec: Pick<XSwapRecord, 'final'>): string {
  const found = `More than half an hour after this swap was sent, neither the swap network nor the wallet’s ${chainName} data service had seen it, so the wallet marked it as not found. The payment is in your history all the same, so it may have gone through since.`
  return rec.final === true
    ? `${found} The wallet no longer checks this swap: the swap network’s tracker shows what became of it.`
    : `${found} The wallet keeps checking, and the swap network’s tracker shows where it stands.`
}

/**
 * Where the swap stands, in one sentence.
 *
 * `paying` names no coin: the record says only that the swap network has a
 * payment planned, and that is the state of a return on its way as much as of
 * a payout (xswap.ts readStatus). "Sending your LTC" would be wrong for a
 * swap that then ends "returned".
 */
export function xswapStatusLine(rec: Swap): string {
  const { symbol, network } = target(rec)
  const from = xswapSource(rec.from).symbol
  switch (rec.state) {
    case 'sent':
      return 'Sent. Waiting for the swap network to see it.'
    case 'seen':
      return 'Seen by the swap network. Waiting for confirmations.'
    case 'swapping':
      return 'Swapping.'
    case 'paying':
      return 'The swap network is paying out.'
    case 'paid':
      return `Paid to your ${network} address.`
    case 'refunded':
      return `The swap network couldn’t finish and returned your ${from}, less its fee.`
    case 'part':
      return `Part was paid in ${symbol}; the rest of your ${from} was returned.`
    case 'none':
      return 'The swap network finished without paying out. This happens when the amount doesn’t cover its fees.'
    case 'lost':
      // Never "nothing left your wallet" as a fact: the wallet looked and
      // found nothing, which is all it knows (see the header).
      return rec.final === true
        ? 'The wallet couldn’t find this swap on the network, and a later check found the same. It most likely never went out.'
        : 'The wallet couldn’t find this swap on the network. It most likely never went out, and the wallet keeps checking.'
  }
}

export interface XSwapStep {
  label: string
  /**
   * done: behind us. now: where an unfinished swap stands. todo: still to
   * come. ended: an ending that paid nothing (not paid out, not found).
   */
  mark: 'done' | 'now' | 'todo' | 'ended'
}

const STEPS: readonly { state: XSwapState; label: string }[] = [
  { state: 'sent', label: 'Sent' },
  { state: 'seen', label: 'Seen' },
  { state: 'swapping', label: 'Swapping' },
  { state: 'paying', label: 'Paying out' },
]

/**
 * The steps a status display shows, in order, ending with how the swap
 * ended (or "Paid", still to come). A swap that was returned shows no
 * "Swapping" or "Paying out" it may never have reached, and one the wallet
 * couldn't find shows that alone: not even "Sent" is known of it.
 */
export function xswapSteps(rec: Pick<XSwapRecord, 'state'>): XSwapStep[] {
  const done = (n: number): XSwapStep[] => STEPS.slice(0, n).map((s) => ({ label: s.label, mark: 'done' }))
  switch (rec.state) {
    case 'paid':
      return [...done(4), { label: 'Paid', mark: 'done' }]
    case 'part':
      return [...done(4), { label: 'Paid in part', mark: 'done' }]
    case 'refunded':
      return [...done(2), { label: 'Returned', mark: 'done' }]
    case 'none':
      return [...done(3), { label: 'Not paid out', mark: 'ended' }]
    case 'lost':
      return [{ label: 'Not found', mark: 'ended' }]
    default: {
      const at = STEPS.findIndex((s) => s.state === rec.state)
      return [
        ...STEPS.map((s, i): XSwapStep => ({ label: s.label, mark: i < at ? 'done' : i === at ? 'now' : 'todo' })),
        { label: 'Paid', mark: 'todo' },
      ]
    }
  }
}

/** Unfinished, and sent more than 24 hours ago by this device's clock. */
export function xswapStale(rec: Pick<XSwapRecord, 'state' | 'ts'>, now: number): boolean {
  return !xswapFinished(rec.state) && now - rec.ts > XSWAP_STALE_MS
}

/**
 * What to say of a swap that xswapStale, by where it stands. "Your coins wait
 * there until it carries on" is known to be true of one state only:
 *   sent      the swap network has not reported the payment at all, and it
 *             may not have confirmed on its own chain yet
 *   swapping  the swap network holds the coins and has not swapped them: if
 *             it has paused, they wait there
 *   seen, paying
 *             the wallet can't tell. `seen` is a payment the swap network
 *             has noticed and not yet accepted. `paying` is also what the
 *             record says of a payment the wallet could not match to this
 *             swap (xswap.ts readStatus counts a payout only to the wallet's
 *             own address, with this swap's id). So these say that much and
 *             point at the tracker, which the status display links beside
 *             the note.
 */
export function xswapStaleNote(rec: Pick<XSwapRecord, 'state'>): string {
  switch (rec.state) {
    case 'sent':
      return 'This is taking much longer than usual. The swap network hasn’t reported this payment yet: it may still be waiting to confirm, or the swap network may have paused. The wallet keeps checking.'
    case 'swapping':
      return 'This is taking much longer than usual. The swap network may have paused. Your coins wait there until it carries on, and the wallet keeps checking.'
    default:
      return 'This is taking much longer than usual, and the wallet can’t tell why. The swap network’s tracker shows where the swap stands. The wallet keeps checking.'
  }
}

/** Unfinished, and sent 30 days ago or more by this device's clock: asked about once at each unlock. */
export function xswapOld(rec: Pick<XSwapRecord, 'state' | 'ts'>, now: number): boolean {
  return !xswapFinished(rec.state) && now - rec.ts >= XSWAP_OLD_MS
}

/**
 * What to say of a swap that xswapOld, in place of the 24-hour note: that
 * note ends "the wallet keeps checking", which is no longer the whole truth.
 */
export function xswapOldNote(): string {
  return 'The wallet now checks this swap only when you unlock it. The swap network’s tracker shows where it stands.'
}

/**
 * The progress screen's last line, under the status line, by where the swap
 * stands. Only a swap still under way "carries on", and only a swap still
 * followed is checked again (xswaplog.ts followedXSwaps: the unfinished ones,
 * and `lost` or `none` until a later check settles them). A swap that was
 * paid or returned has ended, and its record is no longer checked, so the
 * line says neither (audit 2026-12-16, screens-2). A record not read yet is
 * a swap just sent.
 */
export function xswapCloseLine(rec: Pick<XSwapRecord, 'state' | 'final'> | undefined): string {
  if (rec !== undefined && xswapLate(rec)) return 'You can close this. If the swap turns up after all, Activity will show it.'
  if (rec === undefined || !xswapFinished(rec.state)) {
    return 'You can close this. The swap carries on, and Activity shows where it is. If the wallet locks, checking picks up when you unlock.'
  }
  if (rec.state === 'none' && rec.final !== true) {
    return 'You can close this. Activity keeps this swap’s record, and the wallet keeps checking it.'
  }
  return 'You can close this. Activity keeps this swap’s record.'
}

/**
 * The title of an incoming row whose id a swap's record names: what the swap
 * network returned on the source chain, or what it paid on a Bitcoin-style
 * destination. The id came from a status answer, so this is a label and no
 * more: it never makes the sender's address trusted.
 */
export function xswapIncomingTitle(kind: 'payout' | 'refund'): string {
  return kind === 'refund' ? 'Swap returned' : 'From your swap'
}

/** A transaction detail's heading for the payment that started a swap. */
export function xswapHeading(rec: Pick<XSwapRecord, 'to'>): string {
  return `Swap to ${target(rec).name}`
}

// A transaction detail's two address rows. They are read on a row the
// network shows, where a `lost` record means "sent after all, and how it
// ended isn't known here" (xswapLate): it gets the words of a swap still
// under way.
const underWay = (state: XSwapState): boolean => !xswapFinished(state) || state === 'lost'

/** The label of the row that shows the wallet's own address the swap pays: "Paid to" only once it was. */
export function xswapPaidToLabel(state: XSwapState): string {
  if (state === 'paid' || state === 'part') return 'Paid to'
  return underWay(state) ? 'To be paid to' : 'Was to be paid to'
}

/** The label of the row that shows where the swap network returns coins: "Returned to" only once it did. */
export function xswapReturnLabel(state: XSwapState): string {
  if (state === 'refunded' || state === 'part') return 'Returned to'
  return underWay(state) ? 'Returns to' : 'Return address'
}

/** The line above that address: whose it is, and that coins return there only if the swap can't finish. */
export function xswapReturnNote(state: XSwapState): string {
  return underWay(state) ? 'Only if the swap can’t finish · your own address' : 'Your own address'
}

/**
 * The swap network's public tracker page for a swap, by the id of the
 * payment that started it, in capitals as the network writes ids. A link a
 * person opens in a new tab: the wallet itself never asks this site anything.
 */
export function xswapTracker(txid: string): string {
  return `https://thorchain.net/tx/${encodeURIComponent(txid.toUpperCase())}`
}

const HEX_ID = /^[0-9a-fA-F]{64}$/

/**
 * The payout's id as an explorer of its chain takes it. The record keeps an
 * id as the swap network wrote it, in capitals; a hexadecimal id means the
 * same in either case, so it is shown the way its chain writes it (lowercase,
 * and "0x" first on a 0x network). A Solana id is base58, where capitals
 * matter: it is shown exactly as stored.
 */
export function xswapOutIdText(rec: Pick<XSwapRecord, 'to' | 'outId'>): string | null {
  if (rec.outId === undefined) return null
  const kind = xswapAsset(rec.to)?.kind
  if (kind === 'sol' || kind === undefined || !HEX_ID.test(rec.outId)) return rec.outId
  return kind === 'evm' ? `0x${rec.outId.toLowerCase()}` : rec.outId.toLowerCase()
}

/** The refund's id, on the source chain, the way that chain writes it. */
export function xswapRefundIdText(rec: Pick<XSwapRecord, 'refundId'>): string | null {
  if (rec.refundId === undefined) return null
  return HEX_ID.test(rec.refundId) ? rec.refundId.toLowerCase() : rec.refundId
}

/**
 * An explorer page for the payout, when the destination is Bitcoin, Dogecoin
 * or Litecoin (the explorers the wallet already links). Null for the other
 * networks in this version: their screens show the id with a copy button.
 */
export function xswapOutLink(rec: Pick<XSwapRecord, 'to' | 'outId'>): string | null {
  const asset = xswapAsset(rec.to)
  if (asset === undefined || asset.kind !== 'utxo' || rec.outId === undefined || !HEX_ID.test(rec.outId)) return null
  const chain = Object.values(CHAINS).find((c) => c.id === asset.network)
  return chain === undefined ? null : chain.explorerTx(rec.outId.toLowerCase())
}

/** An explorer page for the refund, which is always on the source chain. */
export function xswapRefundLink(rec: Pick<XSwapRecord, 'from' | 'refundId'>): string | null {
  if (rec.refundId === undefined || !HEX_ID.test(rec.refundId)) return null
  return CHAINS[rec.from].explorerTx(rec.refundId.toLowerCase())
}

/**
 * The last sentence of the notice that an earlier payment went through after
 * all (pending.ts EarlierSendLanded), by what the form does next; undefined
 * for the notice's own, "Sending again would pay a second time", which is
 * true of a send form after a send. A swap repeats no payment, and a send
 * repeats no swap (audit 2026-12-16, screens-7).
 */
export function landedAfter(entry: { swap?: true }, form: 'send' | 'swap'): string | undefined {
  if (form === 'swap') {
    return entry.swap === true
      ? 'Swapping again makes a second swap; only do that if you mean to.'
      : 'A swap doesn’t repeat that payment; go on only if you still want to swap.'
  }
  return entry.swap === true ? 'A new send doesn’t repeat that swap; go on only if you mean to make this payment.' : undefined
}

/**
 * How a message about a payment still on its way names it: "send from a
 * minute ago (to bc1qabcdef…)", or "swap from a minute ago". A swap is never
 * named by the address it paid: that is the swap network's address of the
 * hour, which means nothing to the person reading and must never look like
 * someone they pay.
 */
export function inFlightName(entry: { to: string; swap?: true }, ago: string): string {
  return entry.swap === true ? `swap from ${ago}` : `send from ${ago} (to ${entry.to.slice(0, 10)}…)`
}
