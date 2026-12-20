// Cross-chain swap engine — Bitcoin, Dogecoin or Litecoin into another coin
// the wallet holds, through the swap network (THORChain). The one new module
// that talks to that network; its two servers are named in xswapcfg.ts
// (XSWAP_SERVERS) and nowhere here.
//
// A swap is ONE ordinary transaction: it pays the swap network's address of
// the hour (a "vault") and carries an instruction (a "memo") in an OP_RETURN.
// The network then pays the other coin to the address the instruction names,
// or returns the coins to the address of the first coin spent. Nothing is
// signed by anyone but this wallet, so everything that could go wrong is in
// what the wallet itself writes into that transaction.
//
// SECURITY CORE — the servers are asked, never obeyed:
//   1. WHERE the coins go. Both servers (two operators) must answer the vault
//      list and the address list, and BOTH address lists must name the same
//      vault key for the source chain. That key is paid only if both vault
//      lists show it once, as an active vault, AND the address this wallet
//      derives from the key itself (vaultAddress) is the address every one of
//      those answers shows. The wallet pays its own derivation, never a
//      string from a server. One answer missing, or any difference, and
//      nothing is built (pickVault). Why both must NAME the key: the vault
//      list goes on showing a vault the network has flagged compromised or
//      insolvent as active, and only an honest address list leaves it out, so
//      one server alone could otherwise steer a swap to such a vault. The
//      network moves its choice between the active vaults every few blocks,
//      so two honest servers a block apart can name different ones. Then,
//      and only then, both are asked the address list of ONE named block,
//      the higher of their two heights, and the swap goes on only if both
//      answer for that block with the same key (prepareXSwap). The network's
//      settings are read as well: a pause of payouts on either chain, which
//      the address list doesn't show, refuses, and so does a flag against
//      the vault itself (payoutsPaused, vaultFlagged). The limit of all
//      this, stated plainly: both operators lying alike would defeat it,
//      which is why the cap per swap is low (xswapcfg.ts).
//   2. WHAT the instruction says. The wallet writes it from its own values
//      (buildMemo): the coin, by a text it proves lands on exactly the
//      intended pool under the network's own matching rule (resolveAsset);
//      the destination, which is this wallet's own address; the limit the
//      swap is held to; that it runs in ONE piece; Kailah's fee name and
//      rate. A quote's instruction is never copied.
//   3. HOW MUCH comes back. A quote is advice. What binds is the limit the
//      wallet writes into the instruction, and the limit is not what
//      arrives: the network tests what the swap made, less its fee for
//      paying out, against the limit, and only THEN takes Kailah's fee from
//      the whole. So the wallet works out two figures itself (swapLimit,
//      leastPayout). The limit is set so that the least the swap can pay,
//      once both fees are off, is the quoted amount less 1%. That least is
//      the "at least" the screens show and the record keeps, and it must be
//      worth 90% of what is sent by the wallet's own prices, so a lying
//      quote can't set it near zero. A quote worth more than 105% of what
//      is sent is refused as well: the limit written from it could not be
//      met (checkQuote, checkPrices). The swap is written as one piece, so
//      it is all or nothing: it pays at least that figure, or the network
//      returns the coins, less its refund fee. Both figures allow for the
//      payout fee doubling between the quote and the swap, and no further.
//   4. THE BYTES. After txbuild.buildSwapTx has built and checked the
//      transaction, prepareXSwap decodes the signed bytes again and compares
//      them with its own plan: the vault and the amount at output 0, change
//      only to the address of the first coin spent (one of this wallet's own),
//      the instruction character for character and field by field, final
//      sequences, locktime 0, the fee inside its bound.
// Before a swap the fee name's own record is read too, from BOTH servers
// (checkFeeName): it must be the name's, owned by the address the wallet has
// written down (xswapcfg.ts), pay the address written down and no other, and
// stay registered for a week past the higher of the two heights. A name the
// network doesn't know, or one that has run out, makes it return every swap
// that carries it, less its fee; a name that has changed hands, or been
// pointed elsewhere, would pay the fee to someone else.
//
// Contract:
//   vaultAddress(from, pubKey)              the address of a vault key, derived here
//   pickVault(from, to, vaults, inbound)    rule 1; throws unless every answer agrees
//   payoutsPaused(settings, chain) / vaultFlagged(settings, pubKey)
//                                           rule 1's reading of the network's settings
//   readPools / resolveAsset / encodeLimit / buildMemo / parseMemo
//                                           rule 2, all pure
//   readQuote / swapLimit / leastPayout / checkQuote / checkPrices
//                                           rule 3 and the limits, all pure
//   checkFeeName(records, heights, fee)     the fee name's record, as each server gives it
//   swapFeeRate / readStatus                pure
//   xswapMarket(from, have, fee)            which coins can be swapped to now
//   xswapQuote(from, to, amount, fee)       the form's quote (no address is sent)
//   xswapNameCheck(fee)                     the fee name's record from both servers, as
//                                           prepare reads it: the screen asks it before its scan
//   prepareXSwap(...)                       every check, then the signed transaction; it
//                                           carries the form's ledger gate (pending.ts),
//                                           taken before the form's in-flight check
//   xswapReviewAge(prepared, now)           a review's age; one from the future is too old
//   sendXSwap(prepared, client, chain)      record, then broadcast; a later try re-sends
//                                           the same bytes inside XSWAP_RETRY_MAX_AGE_MS
//   pollXSwaps(deps, session)               moves the records on from the network's status,
//                                           each row at its own pace: { changed, next }
// Errors: XSwapUnavailable (the servers can't be reached or don't agree: try
// later), XSwapRefused (a rule refused this swap), and the builder's and the
// broadcast's own (txbuild.ts, utxosend.ts), all with words a person can read.
// The ledger's own refusals (pending.ts NotSent: AnotherTryRecorded,
// RecordNotStored, LOCKED_BEFORE_SEND) never reach a screen as they are:
// sendXSwap puts them in its own words (ledgerRefusal), which never say "not
// sent" of a try that may be out.
//
// Amounts: bigint everywhere. The network states every amount in 1e8 units
// whatever the coin (USDT with its 6 decimals included), and this module
// keeps them so. Bitcoin, Dogecoin and Litecoin have 8 decimals, so on the
// sending side those are the chain's own smallest units. A price becomes
// micro-dollars before it meets an amount; a float appears only as a percent
// for display.
//
// Requests: plain GETs with no header of the wallet's own (no permission
// request from the browser first), never answered from the browser's cache, a
// 15 s deadline each (a timer of the wallet's own where the browser has no
// AbortSignal.timeout). The vault check asks both servers every time, and so
// do the reads of the fee name's record, the network's height and its
// settings (the settings need one answer, the others both). Every other read
// asks the first and turns to the second only when the first gave no usable
// answer: none at all, a server error (5xx), "too many requests"
// (429), or a refusal (4xx) that isn't the network's own. The network's own
// refusal is JSON with a numeric code and a message, and it stands as the
// answer. A 4xx in any other dress comes from something in front of the
// network (a gateway, a proxy), and one server saying its copy of the chain
// is behind says nothing about the question: both count as no answer. A
// status read goes on to the second server past a refusal too, since the
// two can differ on a transaction id, and whenever the first says "never
// seen" or "finished, nothing paid" of a swap old enough for that to end its
// record: those two count only when both servers say them (statusOf). It
// goes on as well for a swap the network has shown that is an hour old,
// when the first says it is still under way or never seen: the reading
// furthest along then moves the row, so a first server that lags can't
// hold it back.
//
// Read from the network's source and measured live on 2026-12-08 (the
// recorded answers are the fixtures of scripts/check-xswap.mjs):
//   - A vault key is bech32 "thorpub…": five amino bytes (eb5ae98721) and a
//     33-byte compressed secp256k1 key. Its address is P2WPKH on Bitcoin and
//     Litecoin and P2PKH on Dogecoin. All 27 addresses of the nine listed
//     vaults derived correctly.
//   - The address list names one active vault per chain and the choice moves;
//     a quote named another active vault in the same minute. So the quote's
//     address is never compared with ours.
//   - A halted pool still reads "Available": both flags are read.
//   - A quote answered 200 for an amount under its own recommended minimum,
//     so the wallet applies that minimum itself.
//   - The fee the quote itemizes ran 49.998 to 50.009 bps of the swap on
//     full-size quotes and 48.8 on a tiny one (rounding): hence the tolerance.
//   - Status: with a fee, the first payout listed is the fee's own transfer
//     (chain THOR, an id of 64 zeros). The payout is picked by chain, address
//     and note, never by position. Stages not reached are absent, not false.
//     Both servers take the transaction id in either case and answer it in
//     capitals.
//   - A quote asked with the pool's full name answers for that pool and
//     `fees.asset` repeats it (27 of 27 quotes): a quote that names another
//     pool is refused as unreadable. Its own instruction names the coin by
//     ticker alone ("TRON.USDT"), with a limit of 0, and is never used.
//   - The network's order, from its source and 98 recorded swaps: the limit
//     is tested against what the swap made less the payout fee; Kailah's fee
//     (rounded half up, on everything the swap made) and the payout fee come
//     off after. A payout in a coin the pool list gives 1 to 7 decimals is
//     cut DOWN to that many (6 for USDT, USDC and TRX).
//   - A quote asked for one piece (streaming_quantity=1) is answered for one
//     piece: its own instruction ends "/1/1" and streaming_swap_blocks is 0.
//     Where the network would have split the swap in four, the one-piece
//     quote's price cost was 57 bps against 21 (Bitcoin to SOL, both servers
//     alike, asked 2026-12-09 02:28 UTC).
//   - Which active vault the address list names is worked out afresh for
//     every block: it moved at 18 of 358 block steps read, and through all
//     five active vaults within 24 minutes. Asked at the same moment the two
//     servers named different keys in 1 round of 60, a block apart; asked
//     for one named block ("?height=") they agreed in 44 of 44. A server
//     that hasn't reached the block named answers 500 (2026-12-09).
//   - The settings list is one object, a number under each name. A halt is
//     in force from the block height written there (1: always), so "above 0"
//     is the cautious reading of the payout pauses and of no other key: one
//     setting runs the other way, and one value is past what a JavaScript
//     number holds exactly. Only named keys are read. The list also holds
//     names one letter off the real ones (HALTETHSIGNING, HALTBTCHAIN), which
//     mean nothing.
//   - A name the network has no record of answers 400, code 3, "THORName
//     doesn't exist". A name that has run out answers 200 with a record that
//     has no owner, no expiry and no addresses. With no payout coin chosen
//     the record's `preferred_asset` reads "." and the fee is paid in the
//     network's own coin, on every swap, to the one address the record lists
//     for the network's own chain (2026-12-09).
//
// The owner's first real swaps (2026-12-17 and 18) showed this exact layout
// seen and paid from all three coins, with a change output and an instruction
// under 76 bytes (a direct push), returns from Bitcoin and Dogecoin at input
// 0's address less the network's fee, and SOL and TRX paid to never-used
// addresses. Not yet tried: a deposit with no change output, a swap into a
// token (buildMemo fills its instruction to 80 bytes, pushed with
// OP_PUSHDATA1), and USDT paid to a never-used TRON address.

import { bech32 } from '@scure/base'
import { p2pkh, p2wpkh } from '@scure/btc-signer'
import { addressKey, isAddressOn, type AddressKind } from './addrcheck'
import { CHAINS } from './networks'
import {
  AnotherTryRecorded,
  LOCKED_BEFORE_SEND,
  NotSent,
  RecordNotStored,
  UTXO_TTL_MS,
  dropPending,
  ledgerGate,
  markPendingSent,
  pendingUtxo,
  recordPending,
} from './pending'
import type { LedgerGate } from './pending'
import { fetchPrices } from './prices'
import { storeSession, withFreshSecure } from './securestore'
import { buildSwapTx, decodeSwapTx, swapCoins } from './txbuild'
import type { AccountUtxo, BuiltSwapTx, ChainConfig, DerivedKey, FailoverClient } from './types'
import { UtxoBroadcastError, broadcastUtxo } from './utxosend'
import {
  XSWAP_ASSETS,
  XSWAP_CAP_USD,
  XSWAP_FEE_BPS,
  XSWAP_MAX_COST_BPS,
  XSWAP_NAME_MARGIN_BLOCKS,
  XSWAP_NETWORK_DUST,
  XSWAP_PRICE_CEILING_BPS,
  XSWAP_PRICE_FLOOR_BPS,
  XSWAP_REFUND_COST_BPS,
  XSWAP_REVIEW_MAX_AGE_MS,
  XSWAP_REVIEW_MIN_LEFT_MS,
  XSWAP_SERVERS,
  XSWAP_SLIPPAGE_BPS,
  XSWAP_WARN_GAP_BPS,
  isXSwapFrom,
  xswapAsset,
  xswapSource,
  type XSwapAsset,
  type XSwapFee,
  type XSwapFrom,
} from './xswapcfg'
import {
  XSWAPS_NEWER,
  XSWAP_UNREADABLE,
  dropXSwap,
  findXSwap,
  followedXSwaps,
  recordXSwap,
  reopenXSwap,
  syncXSwaps,
  updateXSwap,
  xswapFinished,
  xswapUnreadable,
  xswapsStored,
  xswapsWritable,
  type XSwapRecord,
  type XSwapState,
} from './xswaplog'

// ---------------------------------------------------------------------------
// Errors and words.

const CANT_CONFIRM = "Can't confirm where to send this swap right now. Nothing was sent."
const UNREACHABLE = "Couldn't reach the swap network right now. Nothing was sent; try again in a few minutes."
const UNREADABLE =
  "The swap network gave an answer the wallet couldn't read. Nothing was sent; try again in a few minutes."
const NOT_ON = "Swaps to other coins aren't switched on in this version of the wallet."
// True of every way the record can fail: a name that is missing or running
// out would send the swap back, one that pays another address would let it
// through and pay a stranger. The words claim neither.
const NAME_HOLD = "Swaps are on hold: the wallet can't confirm its fee record on the swap network. Nothing was sent."
const PAUSED = (name: string): string => `The swap network has paused ${name} for now. Nothing was sent; try again later.`
const SLOW = 'The swap network is answering slowly. Nothing was sent. Try again.'
const NO_FIT = "This coin can't be swapped to from this wallet right now."
const NO_MINIMUM = 'This swap would have no minimum to receive, so the wallet stopped. Nothing was sent.'
const PAYS_NOTHING = 'After fees this swap would pay nothing. Swap a larger amount.'
const NOT_AS_REVIEWED = (what: string): string =>
  `Internal error: the swap transaction that was built is not the one that was reviewed (${what}). Nothing was sent.`

/** The servers can't be reached, or don't agree: nothing is wrong with the swap itself, so try later. */
export class XSwapUnavailable extends Error {
  constructor(message: string = UNREACHABLE) {
    super(message)
    this.name = 'XSwapUnavailable'
  }
}

/** One of the wallet's rules refused this swap; the message says which, with the figure. */
export class XSwapRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'XSwapRefused'
  }
}

/**
 * Why a coin isn't offered right now (XSwapMarket's `reason`): one sentence
 * each, so a screen can show it as it is or group the coins that share one.
 */
export const XSWAP_WHY = {
  off: NOT_ON,
  notShown: "This wallet isn't showing that network.",
  paused: 'The swap network has paused it for now.',
  sourcePaused: 'The swap network has paused swaps from this coin for now.',
  notTraded: "The swap network isn't trading it right now.",
  noFit: NO_FIT,
} as const

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** A whole number as the network writes amounts: a string of digits. Anything else is null. */
function units(v: unknown): bigint | null {
  return typeof v === 'string' && /^\d{1,30}$/.test(v) ? BigInt(v) : null
}

/** 1e8 units as a decimal, trailing zeros trimmed (format.ts formatCoin, which this module may not import). */
function coins(v: bigint): string {
  const whole = (v / 100_000_000n).toString()
  const frac = (v % 100_000_000n).toString().padStart(8, '0').replace(/0+$/, '')
  return frac.length > 0 ? `${whole}.${frac}` : whole
}

/** Micro-dollars as "12.34". */
function dollars(micro: bigint): string {
  const cents = micro / 10_000n
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`
}

/** Basis points as a percent: 500 is "5", 50 is "0.5". */
function percent(bps: number): string {
  return String(bps / 100)
}

const max = (a: bigint, b: bigint): bigint => (a > b ? a : b)
const min = (a: bigint, b: bigint): bigint => (a < b ? a : b)

// ---------------------------------------------------------------------------
// 1. Where the coins go.

/** What comes before the key in a "thorpub" string: amino's tag for a secp256k1 public key. */
const AMINO_SECP256K1 = [0xeb, 0x5a, 0xe9, 0x87, 0x21]

/**
 * The address a vault key controls on the source chain, derived here: P2WPKH
 * on Bitcoin and Litecoin, P2PKH (version 0x1e) on Dogecoin, as the network
 * derives it. Throws XSwapUnavailable for anything that isn't a vault key.
 */
export function vaultAddress(from: XSwapFrom, pubKey: string): string {
  try {
    if (typeof pubKey !== 'string' || !isXSwapFrom(from)) throw new Error('not a key')
    const decoded = bech32.decode(pubKey as `${string}1${string}`, 120)
    if (decoded.prefix !== 'thorpub') throw new Error('not a key')
    const bytes = bech32.fromWords(decoded.words)
    if (bytes.length !== AMINO_SECP256K1.length + 33) throw new Error('not a key')
    if (!AMINO_SECP256K1.every((b, i) => bytes[i] === b)) throw new Error('not a key')
    const key = bytes.subarray(AMINO_SECP256K1.length)
    if (key[0] !== 0x02 && key[0] !== 0x03) throw new Error('not a key')
    const network = CHAINS[from].network
    // both refuse a key that isn't a point on the curve
    const address = (from === 'doge' ? p2pkh(key, network) : p2wpkh(key, network)).address
    if (typeof address !== 'string' || address === '') throw new Error('not a key')
    return address
  } catch {
    throw new XSwapUnavailable(CANT_CONFIRM)
  }
}

export interface VaultPick {
  /** the vault's key, as every server names it */
  pubKey: string
  /** this wallet's own derivation from that key: the only address a swap pays */
  address: string
  /** the network's fee rate for the source chain, per byte: the smallest any server gave */
  gasRate: bigint
  /** what the network keeps of a refund on the source chain, source units: the largest any server gave */
  outboundFee: bigint
  /** a deposit under this is ignored by the network, source units: the largest any server gave */
  dust: bigint
}

/** The one row a server's address list has for a chain. */
function inboundRow(list: unknown, chain: string): Record<string, unknown> {
  if (!Array.isArray(list)) throw new XSwapUnavailable(CANT_CONFIRM)
  const rows = list.filter((r): r is Record<string, unknown> => isObj(r) && r.chain === chain)
  if (rows.length !== 1) throw new XSwapUnavailable(CANT_CONFIRM)
  return rows[0]!
}

/** Whether a chain's row says swaps are running: true, false (stopped), or null when it doesn't say. */
function rowOpen(row: Record<string, unknown>): boolean | null {
  const flags = [row.halted, row.global_trading_paused, row.chain_trading_paused]
  if (!flags.every((f) => typeof f === 'boolean')) return null
  return flags.every((f) => f === false)
}

/** Whether a vault list shows `pubKey` exactly once, as an active vault, with `address` as its one address on `chain`. */
function activeIn(list: unknown, pubKey: string, chain: string, address: string): boolean {
  if (!Array.isArray(list)) return false
  const same = list.filter((v) => isObj(v) && v.pub_key === pubKey)
  if (same.length !== 1) return false
  const vault = same[0] as Record<string, unknown>
  if (vault.status !== 'ActiveVault' || !Array.isArray(vault.addresses)) return false
  const shown = vault.addresses.filter((a) => isObj(a) && a.chain === chain)
  return shown.length === 1 && (shown[0] as Record<string, unknown>).address === address
}

/**
 * The servers each named a vault that passes every test, and not the same
 * one. The network moves its choice between the active vaults every few
 * blocks, so this is what two honest servers a block apart look like, and it
 * is the one refusal of pickVault that a second look can settle: prepareXSwap
 * asks both for one named block. To any other caller it is the plain "can't
 * confirm".
 */
class VaultsDiffer extends XSwapUnavailable {
  constructor() {
    super(CANT_CONFIRM)
  }
}

/**
 * The vault a swap from `from` pays, or a throw. `vaults[i]` and `inbound[i]`
 * are server i's parsed answers to the vault list and the address list (null:
 * that server gave none).
 *
 * Accepted only when: every server answered both; no server reports the
 * source chain or the destination's chain halted or paused; EVERY server's
 * address list names the same key for the source chain; this wallet's own
 * derivation from that key is the address beside it in each of those lists;
 * and every vault list shows the key exactly once, as an ActiveVault, with
 * that address.
 *
 * A stop is judged first, and one server's word is enough for it: asking
 * again changes nothing about a stop. The key must be NAMED by every server,
 * not merely listed as active by it, because a vault the network has flagged
 * as compromised or insolvent stays "active" in the vault list and is only
 * left out of an honest address list.
 *
 * The figures are the cautious reading of every server's row: the largest
 * refund cost and dust limit (either can only refuse a swap, or raise a
 * figure shown) and the smallest fee rate (which can only lower the miner
 * fee, and never under the wallet's own).
 */
export function pickVault(from: XSwapFrom, to: XSwapAsset, vaults: unknown[], inbound: unknown[]): VaultPick {
  if (!Array.isArray(vaults) || !Array.isArray(inbound)) throw new XSwapUnavailable(CANT_CONFIRM)
  if (vaults.length < 2 || vaults.length !== inbound.length) throw new XSwapUnavailable(CANT_CONFIRM)
  const source = xswapSource(from)

  for (const list of inbound) {
    for (const [row, name] of [
      [inboundRow(list, source.chain), source.name],
      [inboundRow(list, to.chain), to.name],
    ] as const) {
      const open = rowOpen(row)
      if (open === null) throw new XSwapUnavailable(CANT_CONFIRM)
      if (!open) throw new XSwapUnavailable(PAUSED(name))
    }
  }

  // the key each server names, each held to the wallet's own sum and to every vault list
  const keys = inbound.map((list) => {
    const row = inboundRow(list, source.chain)
    const pubKey = row.pub_key
    if (typeof pubKey !== 'string') throw new XSwapUnavailable(CANT_CONFIRM)
    const address = vaultAddress(from, pubKey)
    if (row.address !== address) throw new XSwapUnavailable(CANT_CONFIRM)
    if (!vaults.every((list) => activeIn(list, pubKey, source.chain, address))) throw new XSwapUnavailable(CANT_CONFIRM)
    return pubKey
  })
  const pubKey = keys[0]!
  if (keys.some((key) => key !== pubKey)) throw new VaultsDiffer()

  let gasRate: bigint | null = null
  let outboundFee = 0n
  let dust = 0n
  for (const list of inbound) {
    const row = inboundRow(list, source.chain)
    const rate = units(row.gas_rate)
    const refund = units(row.outbound_fee)
    const least = units(row.dust_threshold)
    if (rate === null || refund === null || least === null) throw new XSwapUnavailable(CANT_CONFIRM)
    if (gasRate === null || rate < gasRate) gasRate = rate
    outboundFee = max(outboundFee, refund)
    dust = max(dust, least)
  }
  if (gasRate === null) throw new XSwapUnavailable(CANT_CONFIRM)
  return { pubKey, address: vaultAddress(from, pubKey), gasRate, outboundFee, dust }
}

/**
 * Whether a setting is in force as far as this wallet reads it: there, and
 * above 0. A name that is absent is a setting nobody made. One that is there
 * and isn't a number is read as in force, the cautious way: the two functions
 * below can only refuse a swap.
 */
function settingOn(value: unknown): boolean {
  if (value === undefined) return false
  if (typeof value === 'number') return value > 0
  const written = units(value)
  return written === null || written > 0n
}

/** The servers' settings lists that are lists at all; none is "couldn't reach". */
function settingsRead(settings: unknown[]): Record<string, unknown>[] {
  const read = Array.isArray(settings) ? settings.filter(isObj) : []
  if (read.length === 0) throw new XSwapUnavailable(UNREACHABLE)
  return read
}

/**
 * Whether the network has stopped paying out on `chain` (its own name for
 * one: "BTC", "TRON"), by any server's settings list. `settings[i]` is server
 * i's parsed answer, null where it gave none; with no list at all this throws
 * XSwapUnavailable.
 *
 * A swap needs payouts on two chains: the destination's for the payout, and
 * the source's for a refund. A pause of them is a setting ("signing" halted
 * for everything or for one chain; "outbound", which the network's next
 * version adds, likewise) and the address list's flags don't carry it, so a
 * swap sent during one sits in the network until the pause ends. The trading
 * and chain halts are NOT read here: the address list states those with the
 * block-height test the network itself applies. Exactly four names are
 * looked up, so the look-alikes in the live list match nothing.
 *
 * One server's settings are enough to go on, and one server's pause is
 * enough to refuse: this is about whether a swap would wait, not about where
 * its coins go, and a server that wanted to stop swaps could simply not
 * answer.
 */
export function payoutsPaused(settings: unknown[], chain: string): boolean {
  const names = ['HALTSIGNING', `HALTSIGNING${chain}`, 'HALTOUTBOUND', `HALTOUTBOUND${chain}`]
  return settingsRead(settings).some((list) => names.some((name) => settingOn(list[name])))
}

/**
 * Whether any server's settings flag the vault `pubKey` itself: marked
 * compromised, or halted for insolvency on any chain. An honest address list
 * no longer names such a vault, and pickVault needs both lists to name the
 * key, so this is a second lock on the same door: it costs nothing once the
 * settings are in hand. The network writes the key in capitals in these
 * names.
 */
export function vaultFlagged(settings: unknown[], pubKey: string): boolean {
  const key = pubKey.toUpperCase()
  const insolvent = `SOLVENCYHALTVAULT-${key}-`
  return settingsRead(settings).some(
    (list) =>
      settingOn(list[`COMPROMISEDVAULT-${key}`]) ||
      Object.keys(list).some((name) => name.startsWith(insolvent) && settingOn(list[name])),
  )
}

// ---------------------------------------------------------------------------
// 2. What the instruction says.

export interface PoolInfo {
  /** the pool id, as the network writes it: "BTC.BTC", "TRON.USDT-TR7N…" */
  asset: string
  status: string
  /** trading_halted: a halted pool still reads "Available" */
  halted: boolean
  /** its depth in the network's own coin: on a tie of names the deepest pool wins */
  rune: bigint
}

/**
 * The pool list, whole. Throws XSwapUnavailable if a single row can't be
 * read: the matching rule looks at every pool, so a list with a row left out
 * could hide the one pool a text would also land on.
 */
export function readPools(answer: unknown): PoolInfo[] {
  if (!Array.isArray(answer) || answer.length === 0) throw new XSwapUnavailable(UNREADABLE)
  return answer.map((p) => {
    if (!isObj(p)) throw new XSwapUnavailable(UNREADABLE)
    const rune = units(p.balance_rune)
    if (
      typeof p.asset !== 'string' ||
      p.asset === '' ||
      typeof p.status !== 'string' ||
      typeof p.trading_halted !== 'boolean' ||
      rune === null
    ) {
      throw new XSwapUnavailable(UNREADABLE)
    }
    return { asset: p.asset, status: p.status, halted: p.trading_halted, rune }
  })
}

/** The network's one-letter codes for the coins this wallet can be paid in (exact and case-sensitive there). */
const SHORT_CODES: ReadonlyMap<string, string> = new Map(
  XSWAP_ASSETS.filter((a) => a.short !== undefined).map((a) => [a.short as string, a.pool]),
)

/** CHAIN.TICKER, with at most one "-" and what follows it. The first separator must be the ".". */
const ASSET_TEXT = /^([A-Z0-9]+)\.([A-Z0-9]+)(?:-([A-Z0-9]*))?$/

/**
 * Every pool the network's loose matching would consider for a name: same
 * chain, same ticker, and (when the name has something after its "-") a last
 * part that ends with it, capitals or not.
 */
function candidates(name: string, pools: PoolInfo[]): PoolInfo[] {
  const m = ASSET_TEXT.exec(name)
  if (m === null) return []
  const [, chain, ticker, tail] = m
  const suffix = (tail ?? '').toLowerCase()
  return pools.filter((p) => {
    const asset = p.asset.toUpperCase()
    const dot = asset.indexOf('.')
    if (dot < 1 || asset.slice(0, dot) !== chain) return false
    const parts = asset.slice(dot + 1).split('-')
    if (parts[0] !== ticker) return false
    return suffix === '' || parts[parts.length - 1]!.toLowerCase().endsWith(suffix)
  })
}

/** A one-letter code spelled out, anything else in capitals (the network reads names without case). */
function fullName(text: string): string {
  return SHORT_CODES.get(text) ?? text.toUpperCase()
}

/**
 * The pool the network would take `text` to mean, by its own rule (its
 * fuzzyAssetMatch, read 2026-12-08): the pool of exactly that name if it
 * exists with anything in it; otherwise, among the pools of the same chain
 * and ticker whose contract ends with the text's ending, the deepest one, a
 * tie going to the later pool. A pool's status plays no part: a staged pool
 * can win. Null when nothing matches, or when the text is no name this
 * wallet would write.
 */
export function resolveAsset(text: string, pools: PoolInfo[]): string | null {
  if (typeof text !== 'string' || !Array.isArray(pools)) return null
  const name = fullName(text)
  if (!ASSET_TEXT.test(name)) return null
  if (pools.some((p) => p.asset === name && p.rune > 0n)) return name
  let winner: PoolInfo | null = null
  for (const p of candidates(name, pools)) {
    if (winner === null || winner.rune <= p.rune) winner = p
  }
  return winner === null ? null : winner.asset
}

/**
 * The limit as the instruction writes it, in at most `maxChars` characters:
 * the plain number when it fits, otherwise mantissa "e" exponent, cut DOWN to
 * as many leading digits as fit and never fewer than five. `value` is what
 * the text says, which is what the network will hold the swap to. Never 0.
 * Throws XSwapRefused when it can't be written in that room.
 */
export function encodeLimit(limit: bigint, maxChars: number): { text: string; value: bigint } {
  if (typeof limit !== 'bigint' || limit <= 0n) {
    throw new XSwapRefused(NO_MINIMUM)
  }
  const plain = limit.toString()
  if (Number.isInteger(maxChars) && plain.length <= maxChars) return { text: plain, value: limit }
  if (Number.isInteger(maxChars)) {
    for (let kept = Math.min(plain.length - 1, maxChars); kept >= 5; kept--) {
      const exponent = plain.length - kept
      const text = `${plain.slice(0, kept)}e${exponent}`
      if (text.length <= maxChars) return { text, value: BigInt(plain.slice(0, kept)) * 10n ** BigInt(exponent) }
    }
  }
  throw new XSwapRefused(NO_FIT)
}

/** Kailah's fee: the name and rate an instruction carries, and what the name's record must say (xswapcfg.ts). */
export type { XSwapFee } from './xswapcfg'

const MEMO_MAX = 80
/**
 * How the swap is to run, as the instruction and the quote both say it: one
 * piece a block, ONE piece in all. A quantity of 0 would leave the number of
 * pieces to the network.
 */
const MEMO_INTERVAL = '1'
const MEMO_QUANTITY = '1'
/** A token is named by at least this much of the end of its contract. */
const SUFFIX_MIN = 6
const FEE_NAME = /^[a-z0-9+_-]{1,30}$/
/** An address as an instruction can carry it: letters and digits only (":" and "/" would split the fields). */
const MEMO_ADDRESS = /^[0-9A-Za-z]{1,90}$/

/** An address on the swap network's own chain as a name's record writes one: bech32 "thor1…" in lowercase, 20 bytes. */
function thorAddress(v: unknown): boolean {
  if (typeof v !== 'string' || v !== v.toLowerCase()) return false
  try {
    const decoded = bech32.decode(v as `${string}1${string}`, 90)
    return decoded.prefix === 'thor' && bech32.fromWords(decoded.words).length === 20
  } catch {
    return false
  }
}

/** A pool id as a name's record states the coin it is paid in. */
const PAYOUT_ASSET = /^[A-Z0-9]{2,10}\.[A-Z0-9.-]{1,80}$/

/**
 * A fee a swap can be built with: a name and a rate the instruction can
 * carry, the two addresses the name's record is held to, and a payout coin
 * with its address or neither. Without all of it nothing here builds, quotes
 * or lists a swap: a fee with a name and no record to hold it to is how a
 * swap would come to pay a stranger.
 */
function feeOk(fee: XSwapFee): boolean {
  return (
    isObj(fee) &&
    typeof fee.name === 'string' &&
    FEE_NAME.test(fee.name) &&
    Number.isInteger(fee.bps) &&
    fee.bps >= 1 &&
    fee.bps <= 1000 &&
    thorAddress(fee.owner) &&
    thorAddress(fee.pays) &&
    typeof fee.asset === 'string' &&
    typeof fee.assetPays === 'string' &&
    (fee.asset === '' ? fee.assetPays === '' : PAYOUT_ASSET.test(fee.asset) && MEMO_ADDRESS.test(fee.assetPays))
  )
}

/**
 * The instruction for a swap: "=:ASSET:DESTINATION:LIMIT/1/1:NAME:RATE",
 * printable ASCII, 80 bytes at most, written from the wallet's own values.
 *
 * ASSET is the network's one-letter code for a chain's own coin. A token is
 * CHAIN.TICKER-ENDING, where ENDING is the end of its contract as the pool
 * list writes it: six characters at least, and as many more as the 80 bytes
 * leave once the limit is written (the plain number when that fits beside
 * a six-character ending, the short form otherwise). Either way the text
 * must land on exactly the intended pool by the network's rule, with no
 * other pool it could ever mean; otherwise this throws XSwapRefused, as it
 * does when the instruction can't fit.
 *
 * "/1/1" asks for the swap in ONE piece. Left to itself ("/1/0") the network
 * may split a swap over several blocks, and a split swap can end part paid
 * and part returned, with no least amount that holds for it. One piece is
 * all or nothing. `limit` comes back as written, which can be a little under
 * what was asked; the least payout is worked out from that (leastPayout).
 */
export function buildMemo(a: {
  to: XSwapAsset
  pools: PoolInfo[]
  destination: string
  limit: bigint
  fee: XSwapFee
}): { memo: string; limit: bigint } {
  const { to, pools, destination, fee } = a
  if (!feeOk(fee)) throw new XSwapRefused(NOT_ON)
  if (
    typeof destination !== 'string' ||
    !MEMO_ADDRESS.test(destination) ||
    !isAddressOn(to.kind, to.network, destination)
  ) {
    throw new XSwapRefused(`That isn't one of this wallet's ${to.name} addresses, so the wallet stopped. Nothing was sent.`)
  }
  // "=:" asset ":" destination ":" limit "/1/1" ":" name ":" rate
  const fixed = 2 + 1 + destination.length + 1 + 4 + 1 + fee.name.length + 1 + String(fee.bps).length
  const room = MEMO_MAX - fixed

  let asset: string
  let limit: { text: string; value: bigint }
  if (to.short !== undefined) {
    asset = to.short
    limit = encodeLimit(a.limit, room - asset.length)
  } else {
    const dash = to.pool.indexOf('-')
    if (dash < 0) throw new XSwapRefused(NO_FIT)
    const head = to.pool.slice(0, dash + 1)
    const contract = to.pool.slice(dash + 1)
    limit = encodeLimit(a.limit, room - head.length - Math.min(SUFFIX_MIN, contract.length))
    const ending = Math.min(contract.length, room - head.length - limit.text.length)
    asset = head + contract.slice(contract.length - ending)
  }

  // the wallet's own text, read the way the network will read it
  const meant = candidates(fullName(asset), pools)
  if (resolveAsset(asset, pools) !== to.pool || meant.length !== 1 || meant[0]!.asset !== to.pool) {
    throw new XSwapRefused(
      `The wallet couldn't name ${to.name} to the swap network without a chance of it being taken for another coin, so it stopped. Nothing was sent.`,
    )
  }

  const memo = `=:${asset}:${destination}:${limit.text}/${MEMO_INTERVAL}/${MEMO_QUANTITY}:${fee.name}:${fee.bps}`
  const back = parseMemo(memo)
  if (
    memo.length > MEMO_MAX ||
    back === null ||
    back.asset !== asset ||
    back.destination !== destination ||
    back.limit !== limit.value ||
    back.interval !== MEMO_INTERVAL ||
    back.quantity !== MEMO_QUANTITY ||
    back.name !== fee.name ||
    back.bps !== fee.bps
  ) {
    throw new XSwapRefused(NO_FIT)
  }
  return { memo, limit: limit.value }
}

const MEMO_SHAPE =
  /^=:([A-Za-z0-9.-]{1,60}):([0-9A-Za-z]{1,90}):(\d{1,30})(?:e(\d{1,2}))?\/(\d{1,4})\/(\d{1,4}):([a-z0-9+_-]{1,30}):(\d{1,4})$/

/**
 * An instruction of the wallet's own form, field by field; null for anything
 * else (another shape, another character, more than 80 bytes). `limit` is
 * the number the text stands for, short form included.
 */
export function parseMemo(
  memo: string,
): { asset: string; destination: string; limit: bigint; interval: string; quantity: string; name: string; bps: number } | null {
  if (typeof memo !== 'string' || memo.length > MEMO_MAX) return null
  const m = MEMO_SHAPE.exec(memo)
  if (m === null) return null
  const exponent = m[4] === undefined ? 0 : Number(m[4])
  if (exponent > 30) return null
  return {
    asset: m[1]!,
    destination: m[2]!,
    limit: BigInt(m[3]!) * 10n ** BigInt(exponent),
    interval: m[5]!,
    quantity: m[6]!,
    name: m[7]!,
    bps: Number(m[8]),
  }
}

// ---------------------------------------------------------------------------
// 3. How much comes back, and the limits.

export interface QuoteView {
  /** the pool the quote is for, as the network names it (the quote's `fees.asset`) */
  asset: string
  /** what the network expects to pay out, after every fee: 1e8 units of the target coin */
  expected: bigint
  /** the fees inside that figure, 1e8 units of the target coin */
  fees: { affiliate: bigint; outbound: bigint; liquidity: bigint; total: bigint }
  /** the network's recommended least amount to send, source units */
  minIn: bigint
  /** the source chain's dust limit, source units */
  dust: bigint
  /** the network's fee rate for the source chain, per byte */
  gasRate: bigint
  /** when the quote runs out: unix SECONDS, as the network gives it */
  expiry: number
  /** the network's own estimate of the whole swap, seconds */
  seconds: number
}

/** A quote's figures. Throws XSwapUnavailable when any of them is missing or isn't a number. */
export function readQuote(answer: unknown): QuoteView {
  if (!isObj(answer) || !isObj(answer.fees)) throw new XSwapUnavailable(UNREADABLE)
  const asset = answer.fees.asset
  const expected = units(answer.expected_amount_out)
  const affiliate = units(answer.fees.affiliate)
  const outbound = units(answer.fees.outbound)
  const liquidity = units(answer.fees.liquidity)
  const total = units(answer.fees.total)
  const minIn = units(answer.recommended_min_amount_in)
  const dust = units(answer.dust_threshold)
  const gasRate = units(answer.recommended_gas_rate)
  const expiry = answer.expiry
  const seconds = answer.total_swap_seconds
  if (
    typeof asset !== 'string' ||
    asset === '' ||
    expected === null ||
    affiliate === null ||
    outbound === null ||
    liquidity === null ||
    total === null ||
    minIn === null ||
    dust === null ||
    gasRate === null ||
    typeof expiry !== 'number' ||
    !Number.isSafeInteger(expiry) ||
    expiry <= 0 ||
    typeof seconds !== 'number' ||
    !Number.isSafeInteger(seconds) ||
    seconds < 0
  ) {
    throw new XSwapUnavailable(UNREADABLE)
  }
  return { asset, expected, fees: { affiliate, outbound, liquidity, total }, minIn, dust, gasRate, expiry, seconds }
}

/**
 * How many times the quoted payout fee the two figures below allow for. The
 * network takes that fee at the rate of the block the swap runs in, not the
 * quote's. With room for twice the quoted fee, the least payout holds unless
 * the fee more than doubles between the quote and the swap.
 */
const PAYOUT_FEE_PAD = 2n
const BPS = 10_000n

function figuresOk(amount: bigint, outbound: bigint, bps: number): boolean {
  return (
    typeof amount === 'bigint' &&
    amount > 0n &&
    typeof outbound === 'bigint' &&
    outbound >= 0n &&
    Number.isInteger(bps) &&
    bps >= 1 &&
    bps <= 1000
  )
}

/**
 * The limit to write into the instruction, for a quote that expects
 * `expected` after every fee and itemizes `outbound` as its payout fee.
 *
 * The network does not hold the PAYOUT to the limit. It tests what the swap
 * made, less the payout fee, against it, and only then takes Kailah's fee
 * (`bps` of everything the swap made, rounded half up). A limit of "the quote
 * less 1%" would therefore let through a swap that pays 1% less and Kailah's
 * fee less again. This is the smallest limit under which the least payout
 * (leastPayout) is still the quote less XSWAP_SLIPPAGE_BPS: that amount with
 * the fee put back on top, rounded up. Throws XSwapRefused for figures that
 * are no quote's.
 */
export function swapLimit(a: { expected: bigint; outbound: bigint; bps: number }): bigint {
  if (!isObj(a) || !figuresOk(a.expected, a.outbound, a.bps)) throw new XSwapRefused(NO_MINIMUM)
  const rate = BigInt(a.bps)
  const least = (a.expected * (BPS - BigInt(XSWAP_SLIPPAGE_BPS))) / BPS
  const before = BPS * least + rate * PAYOUT_FEE_PAD * a.outbound
  // rounded up: one unit short here could be one unit short in what arrives
  return (before + (BPS - rate) - 1n) / (BPS - rate)
}

/**
 * The least a swap in one piece can pay when its instruction carries `limit`
 * (the limit as WRITTEN: encodeLimit may have cut it down). It is the payout
 * of a swap that passes the network's test with nothing to spare, when the
 * payout fee has grown to PAYOUT_FEE_PAD times the quoted `outbound`: the
 * limit, less Kailah's fee on everything the swap made (rounded against the
 * user here, where the network rounds half up), cut DOWN to the `step` the
 * network pays the coin in (XSwapAsset.step). A swap that would pay less
 * fails the test, and the network returns the coins. 0 when nothing would be
 * left. Throws XSwapRefused for figures that are no swap's.
 */
export function leastPayout(a: { limit: bigint; outbound: bigint; bps: number; step: bigint }): bigint {
  if (!isObj(a) || !figuresOk(a.limit, a.outbound, a.bps) || typeof a.step !== 'bigint' || a.step < 1n) {
    throw new XSwapRefused(NO_MINIMUM)
  }
  const rate = BigInt(a.bps)
  const left = a.limit * (BPS - rate) - rate * PAYOUT_FEE_PAD * a.outbound
  if (left <= 0n) return 0n
  const least = left / BPS
  return least - (least % a.step)
}

/** A quote is used only while it has this long left. */
const QUOTE_MARGIN_S = 60

/** A price in micro-dollars, or null when there isn't a usable one. */
function microPrice(prices: Record<string, number>, symbol: string): bigint | null {
  const p = isObj(prices) ? prices[symbol] : undefined
  if (typeof p !== 'number' || !Number.isFinite(p) || !(p > 0)) return null
  const micro = BigInt(Math.round(p * 1e6))
  return micro > 0n ? micro : null
}

/**
 * The least a swap may send: more than the network's dust limit, by the
 * wallet's own figure for it and by the one handed in, whichever is larger,
 * and no less than the network's recommended minimum. The wallet's own
 * figure is what holds when every answer says 0.
 */
function leastIn(from: XSwapFrom, dust: bigint, minIn: bigint): bigint {
  return max(max(XSWAP_NETWORK_DUST[from], dust) + 1n, minIn)
}

/** Why a coin can't be swapped now, when the least the swap network takes is worth more than the cap (tooSmall). */
const LEAST_OVER_CAP = `the least the swap network would take is worth more than the $${XSWAP_CAP_USD} this wallet allows per swap`

/**
 * The refusal of an amount that is too small, where `words` name the amount
 * to swap instead, `least`. That figure comes from a server, and nothing
 * stops a server from naming one no swap could ever reach. So when the
 * wallet's own price puts `least` above the cap per swap, the figure is not
 * passed on as advice: the refusal says the coin can't be swapped for now,
 * which is all that is known, and `why` says what puts it there. That is the
 * swap network's least amount unless the caller names another cause: the
 * refund rule's own figure is the wallet's, from the network's fee for
 * returning a swap (audit 2026-12-16, core-1). Without prices the words
 * stand as they are.
 */
function tooSmall(
  from: XSwapFrom,
  least: bigint,
  prices: Record<string, number> | undefined,
  words: string,
  why: string = LEAST_OVER_CAP,
): Error {
  const source = xswapSource(from)
  const price = prices === undefined ? null : microPrice(prices, source.priceSymbol)
  if (price !== null && (least * price) / 100_000_000n > BigInt(XSWAP_CAP_USD) * 1_000_000n) {
    return new XSwapUnavailable(`${source.name} can't be swapped right now: ${why}. Nothing was sent; try again later.`)
  }
  return new XSwapRefused(words)
}

/**
 * A quote held to the wallet's rules, in the order a person would want to
 * hear of them: still in date; its fees add up and Kailah's is the rate the
 * wallet states; the amount is no less than the network takes; a refund
 * wouldn't be eaten by its own cost; the whole cost is within the limit.
 * Returns the `limit` to write into the instruction (swapLimit), the
 * `minimum` a swap with that limit can pay (leastPayout: the quoted amount
 * less XSWAP_SLIPPAGE_BPS, cut to the coin's step; the form's "at least"),
 * and the cost in basis points: the quote's total fees against the payout
 * with those fees put back. That is the wallet's own sum. An instruction
 * that has to write the limit shorter pays a little less at the least, so
 * prepareXSwap works `minimum` out again from the limit as written.
 * The network's `total_bps` is not read: on the recorded quotes it was the
 * same total over a larger figure (the payout fee and Kailah's fee counted
 * in once more), so it reads a little lower: 82 where this says 83, 210
 * where this says 214 (2026-12-08). Throws XSwapRefused, or XSwapUnavailable
 * for a quote out of date. `now` is this device's clock in ms, and
 * `outboundFee` the source chain's (what a refund would cost).
 *
 * The least amount is never under the network's dust limit as the wallet
 * itself holds it (XSWAP_NETWORK_DUST), whatever the quote says. With
 * `prices` (the wallet's own, by symbol), a refusal that would tell the user
 * to swap an amount worth more than the cap says instead that the coin can't
 * be swapped for now (tooSmall).
 */
export function checkQuote(a: {
  from: XSwapFrom
  amount: bigint
  quote: QuoteView
  fee: XSwapFee
  outboundFee: bigint
  now: number
  prices?: Record<string, number>
}): { limit: bigint; minimum: bigint; costBps: number } {
  const { amount, quote, fee, outboundFee } = a
  const ticker = CHAINS[a.from].ticker
  if (!feeOk(fee)) throw new XSwapRefused(NOT_ON)
  if (typeof amount !== 'bigint' || amount <= 0n) throw new XSwapRefused('Enter an amount to swap.')
  if (!(a.now <= (quote.expiry - QUOTE_MARGIN_S) * 1000)) {
    throw new XSwapUnavailable(
      "The swap network's quote is out of date (or this device's clock is wrong). Nothing was sent; try again.",
    )
  }

  const { affiliate, outbound, liquidity, total } = quote.fees
  if (total !== affiliate + outbound + liquidity) {
    throw new XSwapRefused("The swap network's quote doesn't add up, so the wallet stopped. Nothing was sent.")
  }
  // Kailah's fee is the rate of everything the swap makes before the payout
  // fee and the fee itself come off. Compared ×10,000, so nothing is rounded.
  const swapped = quote.expected + outbound + affiliate
  const want = swapped * BigInt(fee.bps)
  const off = affiliate * 10_000n > want ? affiliate * 10_000n - want : want - affiliate * 10_000n
  if (off > max(want / 50n, 20_000n)) {
    throw new XSwapRefused(
      `The swap network's quote doesn't show Kailah's ${percent(fee.bps)}% fee as it should, so the wallet stopped. Nothing was sent.`,
    )
  }

  const least = leastIn(a.from, quote.dust, quote.minIn)
  if (amount < least) {
    throw tooSmall(a.from, least, a.prices, `The least you can swap right now is ${coins(least)} ${ticker}.`)
  }
  if (outboundFee * 10_000n > amount * BigInt(XSWAP_REFUND_COST_BPS)) {
    const enough = (outboundFee * 10_000n + BigInt(XSWAP_REFUND_COST_BPS) - 1n) / BigInt(XSWAP_REFUND_COST_BPS)
    throw tooSmall(
      a.from,
      enough,
      a.prices,
      `If this swap couldn't finish, the swap network would keep about ${coins(outboundFee)} ${ticker} of what it returns, ` +
        `more than ${percent(XSWAP_REFUND_COST_BPS)}% of this amount. Swap at least ${coins(enough)} ${ticker}.`,
      // over the cap, the cause is this rule and the network's fee for a return, not its least amount
      `if a swap couldn't finish, the swap network would keep about ${coins(outboundFee)} ${ticker} of what it returns. ` +
        `The wallet only swaps an amount this is at most ${percent(XSWAP_REFUND_COST_BPS)}% of, and that would be more than the $${XSWAP_CAP_USD} it allows per swap`,
    )
  }
  const gross = quote.expected + total
  if (gross <= 0n || total * 10_000n > gross * BigInt(XSWAP_MAX_COST_BPS)) {
    const cost = gross > 0n ? `${percent(Number((total * 10_000n) / gross))}%` : 'all'
    throw new XSwapRefused(
      `This swap would lose ${cost} of its value to fees, more than the ${percent(XSWAP_MAX_COST_BPS)}% the wallet allows. A larger amount loses less.`,
    )
  }
  if (quote.expected <= 0n) throw new XSwapRefused(PAYS_NOTHING)
  // the coin the quote says it is for: its row has the step the network pays it in
  const to = XSWAP_ASSETS.find((x) => x.pool === quote.asset)
  if (to === undefined) throw new XSwapUnavailable(UNREADABLE)
  const limit = swapLimit({ expected: quote.expected, outbound, bps: fee.bps })
  const minimum = limit > 0n ? leastPayout({ limit, outbound, bps: fee.bps, step: to.step }) : 0n
  if (minimum <= 0n) throw new XSwapRefused(PAYS_NOTHING)
  return { limit, minimum, costBps: Number((total * 10_000n) / gross) }
}

const NO_PRICE = (symbol: string): string =>
  `The wallet couldn't get a price for ${symbol} right now, and it doesn't swap without one. Try again in a minute.`

/** What `amount` of a source coin is worth in micro-dollars; refuses without a price, and above the cap. */
function capped(from: XSwapFrom, amount: bigint, prices: Record<string, number>): { price: bigint; usdMicro: bigint } {
  const source = xswapSource(from)
  const price = microPrice(prices, source.priceSymbol)
  if (price === null) throw new XSwapRefused(NO_PRICE(source.symbol))
  const usdMicro = (amount * price) / 100_000_000n
  if (usdMicro > BigInt(XSWAP_CAP_USD) * 1_000_000n) {
    // rounded UP to the cent: a swap a fraction of a cent over the cap must not read as "about $500.00"
    throw new XSwapRefused(`Most per swap is $${XSWAP_CAP_USD} for now. This would be about $${dollars(usdMicro + 9_999n)}.`)
  }
  return { price, usdMicro }
}

/**
 * A swap against the wallet's OWN prices (`prices` as prices.ts gives them,
 * by symbol). Refuses (XSwapRefused) when either price is missing, when the
 * amount is over XSWAP_CAP_USD, when `minimum` (the least the swap can pay,
 * leastPayout) is worth less than XSWAP_PRICE_FLOOR_BPS of what is sent, and
 * when the expected payout is worth more than XSWAP_PRICE_CEILING_BPS of it.
 * The floor is what stops a lying quote from setting a minimum near zero.
 * The ceiling stops the opposite lie: the limit is written from the quote,
 * so a quote that promises too much writes a limit no swap can meet, and the
 * coins come back less the network's refund fee and the miner fee. A quote
 * more than XSWAP_WARN_GAP_BPS worse than the prices only sets `warn`: the
 * screen asks before going on. `gapBps` is how far the expected payout is
 * below what is sent (negative: above), for display.
 */
export function checkPrices(a: {
  from: XSwapFrom
  to: XSwapAsset
  amount: bigint
  minimum: bigint
  expected: bigint
  prices: Record<string, number>
}): { inUsdMicro: bigint; outUsdMicro: bigint; gapBps: number; warn: boolean } {
  const { to, amount, minimum, expected, prices } = a
  const { price: inPrice, usdMicro: inUsdMicro } = capped(a.from, amount, prices)
  const outPrice = microPrice(prices, to.priceSymbol)
  if (outPrice === null) throw new XSwapRefused(NO_PRICE(to.symbol))
  // both sides in micro-dollars × 1e8: nothing is rounded before the comparison
  const sent = amount * inPrice
  const least = minimum * outPrice
  const likely = expected * outPrice
  if (sent <= 0n || least * 10_000n < sent * BigInt(XSWAP_PRICE_FLOOR_BPS)) {
    throw new XSwapRefused(
      `The least this swap could pay is worth under ${percent(XSWAP_PRICE_FLOOR_BPS)}% of what you'd send, by the wallet's own prices, so the wallet stopped. Nothing was sent.`,
    )
  }
  if (likely * 10_000n > sent * BigInt(XSWAP_PRICE_CEILING_BPS)) {
    throw new XSwapRefused(
      `The swap network's quote is worth about $${dollars(likely / 100_000_000n)} for the $${dollars(inUsdMicro)} you'd send, by the wallet's own prices: ` +
        `more than ${percent(XSWAP_PRICE_CEILING_BPS)}% of it. A quote that far above the market is more likely wrong than generous, ` +
        'and a swap built on it could come back less a fee, so the wallet stopped. Nothing was sent; try again in a few minutes.',
    )
  }
  return {
    inUsdMicro,
    outUsdMicro: likely / 100_000_000n,
    gapBps: Number(((sent - likely) * 10_000n) / sent),
    warn: (sent - likely) * 10_000n > sent * BigInt(XSWAP_WARN_GAP_BPS),
  }
}

/** A 0x address is the same address in any capitals; every other kind is compared as written. */
const HEX_ADDRESS = /^0x[0-9a-fA-F]{40}$/

/**
 * The fee name's record, as EVERY server's name lookup answers it, against
 * the network's block height as every server gives it: `records[i]` and
 * `heights[i]` are server i's, null where it gave no answer. `fee` says what
 * the record must be (xswapcfg.ts). All of this must hold, or it throws:
 *
 *   - every server answered both reads. One that didn't is "couldn't reach",
 *     not "on hold": nothing is known about the name;
 *   - every height is a height. The HIGHEST is used: a server that is
 *     behind, or says it is, would make a name about to run out look good;
 *   - EVERY record is the name's, and its owner is `fee.owner` exactly. Only
 *     the owner can change a live record, and a name that lapsed and was
 *     registered again by someone else has another owner;
 *   - it lists exactly ONE address on the network's own chain, `fee.pays`:
 *     that is where the fee is paid, and the owner's field says nothing
 *     about it;
 *   - its payout coin is what `fee` says. None (`fee.asset` empty): the
 *     record must show none ("." is how the network prints that), since
 *     with one set the fee goes to an address on that coin's chain instead.
 *     One: the record must name it, and list exactly one address on its
 *     chain, `fee.assetPays`;
 *   - the record that runs out FIRST still stays registered more than
 *     XSWAP_NAME_MARGIN_BLOCKS past the highest height.
 *
 * The two records need not be equal as a whole: the balance the network
 * holds for the name changes from block to block. A record that fails is
 * "on hold" (XSwapUnavailable): a swap carrying a name the network doesn't
 * honour is returned, less its fee, and one carrying a name that pays
 * someone else completes and pays them.
 */
export function checkFeeName(records: unknown[], heights: unknown[], fee: XSwapFee): void {
  if (!feeOk(fee)) throw new XSwapRefused(NOT_ON)
  const servers = XSWAP_SERVERS.length
  if (!Array.isArray(records) || !Array.isArray(heights) || records.length !== servers || heights.length !== servers) {
    throw new XSwapUnavailable(UNREACHABLE)
  }
  if ([...records, ...heights].some((v) => v === null || v === undefined)) throw new XSwapUnavailable(UNREACHABLE)

  let height = 0
  for (const h of heights) {
    if (typeof h !== 'number' || !Number.isSafeInteger(h) || h <= 0) throw new XSwapUnavailable(UNREADABLE)
    if (h > height) height = h
  }

  let ends: number | null = null
  for (const record of records) {
    if (!isObj(record) || typeof record.name !== 'string' || record.name.toLowerCase() !== fee.name) {
      throw new XSwapUnavailable(NAME_HOLD)
    }
    if (record.owner !== fee.owner || !Array.isArray(record.aliases)) throw new XSwapUnavailable(NAME_HOLD)
    const on = (chain: string): string[] => {
      const found: string[] = []
      for (const alias of record.aliases as unknown[]) {
        if (!isObj(alias) || typeof alias.chain !== 'string' || typeof alias.address !== 'string') {
          throw new XSwapUnavailable(NAME_HOLD)
        }
        if (alias.chain === chain) found.push(alias.address)
      }
      return found
    }
    const own = on('THOR')
    if (own.length !== 1 || own[0] !== fee.pays) throw new XSwapUnavailable(NAME_HOLD)
    if (fee.asset === '') {
      if (record.preferred_asset !== '.' && record.preferred_asset !== '') throw new XSwapUnavailable(NAME_HOLD)
    } else {
      const paid = on(fee.asset.split('.')[0]!)
      const same =
        paid.length === 1 &&
        (HEX_ADDRESS.test(paid[0]!) && HEX_ADDRESS.test(fee.assetPays)
          ? paid[0]!.toLowerCase() === fee.assetPays.toLowerCase()
          : paid[0] === fee.assetPays)
      if (record.preferred_asset !== fee.asset || !same) throw new XSwapUnavailable(NAME_HOLD)
    }
    const expires =
      typeof record.expire_block_height === 'string' && /^\d{1,15}$/.test(record.expire_block_height)
        ? Number(record.expire_block_height)
        : record.expire_block_height
    if (typeof expires !== 'number' || !Number.isSafeInteger(expires)) throw new XSwapUnavailable(NAME_HOLD)
    if (ends === null || expires < ends) ends = expires
  }
  if (ends === null || !(ends > height + XSWAP_NAME_MARGIN_BLOCKS)) throw new XSwapUnavailable(NAME_HOLD)
}

/** No transaction of the wallet's pays more than this per byte on Bitcoin or Litecoin, whatever a server says. */
const FEE_RATE_CEILING = 1000n

/**
 * The fee rate a swap's transaction pays. Bitcoin and Litecoin: the higher of
 * the wallet's own fastest estimate (`ours`) and the swap network's figure,
 * but never more than three times ours and never above 1000 per byte. A
 * deposit that waits can meet a vault that has moved on, so the network's
 * figure may raise the rate; it may not run away with it. Dogecoin: ours. The
 * network's figure there is hundreds of times the relay minimum, it acts on
 * deposits only once they are in a block, and Dogecoin's blocks have room.
 */
export function swapFeeRate(from: XSwapFrom, ours: bigint, network: bigint): bigint {
  if (typeof ours !== 'bigint' || ours < 1n) {
    throw new XSwapRefused("The wallet couldn't work out a network fee for this swap. Try again in a minute.")
  }
  if (from === 'doge') return ours
  const asked = typeof network === 'bigint' && network > ours ? network : ours
  const bound = ours * 3n < FEE_RATE_CEILING ? ours * 3n : FEE_RATE_CEILING
  return asked < bound ? asked : bound
}

/** The share of a swap's amount its own transaction fee may take; the builder refuses above it. */
const MINER_FEE_MAX_BPS = 500n

// ---------------------------------------------------------------------------
// Status.

const ZERO_ID = /^0{64}$/
const OUT_ID = /^[0-9A-Za-z]{32,100}$/
const REFUND_ID = /^[0-9a-fA-F]{64}$/

/** A list of payouts as a status answer gives it: absent is empty; anything else must be a list of rows. */
function rowsOf(v: unknown): Record<string, unknown>[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || !v.every(isObj)) throw new XSwapUnavailable(UNREADABLE)
  return v as Record<string, unknown>[]
}

function sameAddress(kind: AddressKind, a: unknown, b: string): boolean {
  return typeof a === 'string' && a !== '' && addressKey(kind, a) === addressKey(kind, b)
}

/**
 * Where a swap stands, from the network's status answer for its transaction.
 * Null: the network doesn't know the transaction (no `tx`, and nothing
 * observed). Otherwise the state, by rule and never by position:
 *
 *   seen      known, and the deposit not yet final for the network
 *   swapping  the swap is still under way
 *   paying    payouts are planned and fewer have gone out; or one that went
 *             out is not ours to recognize (below)
 *   paid / refunded / part
 *             every planned payout has gone out, and each is either the
 *             payout (on the destination chain, to OUR address, noted
 *             "OUT:" and our transaction id) or the refund (on the source
 *             chain, to the address our first coin came from, noted
 *             "REFUND:" and our id). Only payouts: paid. Only refunds:
 *             refunded. Both: part
 *   none      the swap is finished and nothing is planned or paid
 *
 * The fee's own transfer (chain THOR, or an id of 64 zeros) is no payout and
 * is left out before anything is counted. A payout to another address or
 * with another note never finishes a swap: it stays `paying`. Ids and notes
 * are compared without regard to capitals (the network writes them in
 * capitals). A stage that is absent has not been reached; it is never read
 * as "false". Of the whole answer only the state and the two ids are
 * returned, each id only when it is made of letters and digits.
 *
 * Throws XSwapUnavailable for an answer that isn't a status at all, or is
 * about another transaction.
 */
export function readStatus(
  answer: unknown,
  rec: Pick<XSwapRecord, 'txid' | 'to' | 'toAddress' | 'refundAddress' | 'from'>,
): { state: XSwapState; outId?: string; refundId?: string } | null {
  if (!isObj(answer)) throw new XSwapUnavailable(UNREADABLE)
  const ours = rec.txid.toUpperCase()
  const stages = isObj(answer.stages) ? answer.stages : {}
  const stage = (name: string): Record<string, unknown> => {
    const s = stages[name]
    return isObj(s) ? s : {}
  }

  if (answer.tx === undefined) {
    if (stage('inbound_observed').completed !== true) return null
  } else if (!isObj(answer.tx) || typeof answer.tx.id !== 'string' || answer.tx.id.toUpperCase() !== ours) {
    throw new XSwapUnavailable(UNREADABLE)
  }

  if (stage('inbound_finalised').completed !== true) return { state: 'seen' }
  if (stage('swap_status').pending === true) return { state: 'swapping' }

  const real = (o: Record<string, unknown>): boolean => o.chain !== 'THOR'
  const planned = rowsOf(answer.planned_out_txs).filter(real)
  const outs = rowsOf(answer.out_txs).filter((o) => real(o) && !(typeof o.id === 'string' && ZERO_ID.test(o.id)))
  if (outs.length < planned.length) return { state: 'paying' }

  if (outs.length > 0) {
    const target = xswapAsset(rec.to)
    const sourceChain = xswapSource(rec.from).chain
    let outId: string | undefined
    let refundId: string | undefined
    let paid = false
    let refunded = false
    for (const o of outs) {
      const note = typeof o.memo === 'string' ? o.memo.toUpperCase() : ''
      const id = typeof o.id === 'string' ? o.id : ''
      if (
        target !== undefined &&
        o.chain === target.chain &&
        note === `OUT:${ours}` &&
        sameAddress(target.kind, o.to_address, rec.toAddress)
      ) {
        if (!paid && OUT_ID.test(id)) outId = id
        paid = true
      } else if (
        o.chain === sourceChain &&
        note === `REFUND:${ours}` &&
        sameAddress('utxo', o.to_address, rec.refundAddress)
      ) {
        if (!refunded && REFUND_ID.test(id)) refundId = id
        refunded = true
      } else {
        // not ours to recognize: it never finishes the swap
        return { state: 'paying' }
      }
    }
    return {
      state: paid && refunded ? 'part' : paid ? 'paid' : 'refunded',
      ...(outId !== undefined && { outId }),
      ...(refundId !== undefined && { refundId }),
    }
  }

  if (stage('swap_finalised').completed === true) return { state: 'none' }
  return { state: 'seen' }
}

// ---------------------------------------------------------------------------
// The network.

const DEADLINE_MS = 15_000

const PATH = {
  inbound: '/thorchain/inbound_addresses',
  vaults: '/thorchain/vaults/asgard',
  pools: '/thorchain/pools',
  quote: '/thorchain/quote/swap',
  name: '/thorchain/thorname/',
  height: '/thorchain/lastblock/BTC',
  mimir: '/thorchain/mimir',
  status: '/thorchain/tx/status/',
} as const

type Reply =
  | { kind: 'ok'; body: unknown }
  /** the network's own refusal: a 4xx (not 429) whose body is its JSON, with a numeric code and this message */
  | { kind: 'no'; status: number; code: number; said: string }
  /**
   * no usable answer: none at all, a server error (5xx), "too many requests"
   * (429), a 200 that isn't JSON, a 4xx that isn't the network's own refusal,
   * or a server saying its own copy of the chain is behind
   */
  | { kind: 'silent' }

const SILENT: Reply = { kind: 'silent' }

/** A server's refusal to quote because ITS copy of the chain is behind: about that server, not about the swap. */
const STALE_SERVER = /refusing quote on node with stale state/i

/**
 * A deadline for one request: the signal to hand it, and `done` to call once
 * its body has been read. A browser without AbortSignal.timeout (older
 * Safari) gets a timer of the wallet's own, since a request that never ends
 * would hold up everything queued behind it. That timer is cleared only by
 * `done`: stopped when the headers arrive, it would leave the reading of a
 * body that never ends without any limit.
 */
function deadline(ms: number): { signal: AbortSignal | undefined; done: () => void } {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(ms), done: () => undefined }
  }
  if (typeof AbortController === 'undefined') return { signal: undefined, done: () => undefined }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  return { signal: controller.signal, done: () => clearTimeout(timer) }
}

/** One GET to one server. Never throws. */
async function getOne(base: string, path: string): Promise<Reply> {
  let status: number
  let text: string
  const limit = deadline(DEADLINE_MS)
  try {
    const res = await fetch(base + path, {
      // the vault of an hour ago is the wrong vault: never an answer the browser kept
      cache: 'no-store',
      // on the request and on reading its body
      signal: limit.signal,
    })
    status = res.status
    text = await res.text()
  } catch {
    return SILENT
  } finally {
    limit.done()
  }
  let body: unknown
  let json = true
  try {
    body = JSON.parse(text)
  } catch {
    json = false
  }
  if (status === 200) return json ? { kind: 'ok', body } : SILENT
  if (status === 429 || status < 400 || status >= 500) return SILENT
  // A 4xx is the network's answer only in the network's own form. Anything
  // else (a gateway's page, a proxy's "bad request", a body cut short) is
  // something between the wallet and the network failing, and the other
  // server may well answer.
  if (!json || !isObj(body) || typeof body.code !== 'number' || typeof body.message !== 'string') return SILENT
  if (STALE_SERVER.test(body.message)) return SILENT
  return { kind: 'no', status, code: body.code, said: body.message }
}

/** A server gave the network's own refusal; `said` is its text, never shown as it is. */
class ServerSaidNo extends XSwapUnavailable {
  readonly said: string
  constructor(said: string) {
    super(UNREADABLE)
    this.said = said
  }
}

/**
 * One read: the first server, and the second only when the first gave no
 * usable answer. The network's own refusal ends the read (ServerSaidNo)
 * unless `pastRefusals` is set: then the next server is asked all the same,
 * and a read every server refused ends like one nobody answered.
 */
async function ask(path: string, pastRefusals = false): Promise<unknown> {
  for (const server of XSWAP_SERVERS) {
    const reply = await getOne(server.base, path)
    if (reply.kind === 'ok') return reply.body
    if (reply.kind === 'no' && !pastRefusals) throw new ServerSaidNo(reply.said)
  }
  throw new XSwapUnavailable(UNREACHABLE)
}

/** The same read from EVERY server at once: each server's reply as it came. */
async function replies(path: string): Promise<Reply[]> {
  return Promise.all(XSWAP_SERVERS.map((server) => getOne(server.base, path)))
}

/** The same read from EVERY server at once: one answer each, null where there was none. */
async function askEach(path: string): Promise<unknown[]> {
  return (await replies(path)).map((reply) => (reply.kind === 'ok' ? reply.body : null))
}

/** The network's words for a name it has no record of (HTTP 400, code 3, from both servers, 2026-12-09). */
const NO_SUCH_NAME = /THORName doesn't exist/i

/**
 * Every server's record of the fee name, as checkFeeName takes them. "The
 * network has no such name" is an answer, and not the same one as silence:
 * it is handed on as a record with nothing in it, which checkFeeName puts on
 * hold, where a server that said nothing usable is null, "couldn't reach".
 * Any other refusal says nothing about the name and counts as silence.
 */
async function nameRecords(name: string): Promise<unknown[]> {
  return (await replies(PATH.name + encodeURIComponent(name))).map((reply) => {
    if (reply.kind === 'ok') return reply.body
    const none = reply.kind === 'no' && reply.status === 400 && reply.code === 3 && NO_SUCH_NAME.test(reply.said)
    return none ? {} : null
  })
}

/** A server that hasn't reached the block asked about is asked again after this long, this many times in all. */
const BLOCK_WAIT_MS = 1_500
const BLOCK_TRIES = 3

/**
 * Every server's address list as of ONE block, `height`: null where a server
 * gave none. A server that hasn't reached the block yet answers with a server
 * error, which reads as silence here, so it is asked again a little later; a
 * block is about six seconds. The network's own refusal won't change, and is
 * not asked twice.
 */
async function inboundAt(height: number): Promise<unknown[]> {
  return Promise.all(
    XSWAP_SERVERS.map(async (server) => {
      for (let tries = 1; ; tries++) {
        const reply = await getOne(server.base, `${PATH.inbound}?height=${height}`)
        if (reply.kind === 'ok') return reply.body
        if (reply.kind === 'no' || tries >= BLOCK_TRIES) return null
        await new Promise<void>((resolve) => {
          setTimeout(resolve, BLOCK_WAIT_MS)
        })
      }
    }),
  )
}

/**
 * The network's refusal of a quote, in the wallet's words. The three it was
 * seen to give (2026-12-08): an amount under its minimum, with the figure;
 * an amount under the chain's dust limit; trading halted.
 */
function quoteRefusal(said: string, from: XSwapFrom, prices?: Record<string, number>): Error {
  const ticker = CHAINS[from].ticker
  const least = /recommended_min_amount_in:\s*(\d{1,30})/.exec(said)
  if (least !== null) {
    const figure = BigInt(least[1]!)
    return tooSmall(from, figure, prices, `The least you can swap right now is ${coins(figure)} ${ticker}.`)
  }
  if (/less than dust threshold/i.test(said)) {
    return new XSwapRefused('That is less than the swap network takes. Swap a larger amount.')
  }
  if (/trading is halted/i.test(said)) {
    return new XSwapUnavailable('The swap network has paused this swap for now. Nothing was sent; try again later.')
  }
  // any other refusal: its words were never recorded, so they are not guessed at
  return new XSwapUnavailable(
    "The swap network couldn't price this swap right now. Nothing was sent; try again in a few minutes.",
  )
}

/** The coin as the wallet's own table has it; a row that differs from the table's is refused. */
function tableAsset(from: XSwapFrom, to: XSwapAsset): XSwapAsset {
  const row = isObj(to) ? xswapAsset(to.id) : undefined
  if (
    row === undefined ||
    row.id === from ||
    row.pool !== to.pool ||
    row.chain !== to.chain ||
    row.kind !== to.kind ||
    row.network !== to.network ||
    row.short !== to.short ||
    row.priceSymbol !== to.priceSymbol
  ) {
    throw new XSwapRefused("That isn't a coin this wallet can swap to from here.")
  }
  return row
}

/**
 * One quote, for a swap in one piece (as the instruction will ask for it, so
 * the amount quoted is the amount one piece makes). With `destination` the
 * network checks the address too, and the answer carries its own instruction.
 * The answer must say it is for the pool asked about: figures for another
 * coin, read in this one's units, are no quote for this swap. `prices` are
 * for the wording of one refusal only (tooSmall).
 */
async function quoteFor(
  from: XSwapFrom,
  to: XSwapAsset,
  amount: bigint,
  fee: XSwapFee,
  destination?: string,
  prices?: Record<string, number>,
): Promise<{ view: QuoteView; answer: Record<string, unknown> }> {
  if (!feeOk(fee)) throw new XSwapRefused(NOT_ON)
  if (typeof amount !== 'bigint' || amount <= 0n) throw new XSwapRefused('Enter an amount to swap.')
  const query =
    `?from_asset=${encodeURIComponent(xswapSource(from).pool)}` +
    `&to_asset=${encodeURIComponent(to.pool)}` +
    `&amount=${amount}` +
    (destination !== undefined ? `&destination=${encodeURIComponent(destination)}` : '') +
    `&streaming_interval=${MEMO_INTERVAL}&streaming_quantity=${MEMO_QUANTITY}` +
    `&affiliate=${encodeURIComponent(fee.name)}&affiliate_bps=${fee.bps}`
  let answer: unknown
  try {
    answer = await ask(PATH.quote + query)
  } catch (e) {
    throw e instanceof ServerSaidNo ? quoteRefusal(e.said, from, prices) : e
  }
  const view = readQuote(answer)
  if (view.asset !== to.pool) throw new XSwapUnavailable(UNREADABLE)
  return { view, answer: answer as Record<string, unknown> }
}

// ---------------------------------------------------------------------------
// The form.

export interface XSwapMarket {
  /** one entry per coin in XSWAP_ASSETS except the source; `reason` (one of XSWAP_WHY) when it can't be offered now */
  offered: { id: string; reason?: string }[]
  /**
   * What the network would keep of a refund on the source chain right now
   * (its payout fee there, source units), so the form can apply checkQuote's
   * refund-cost rule before Continue; 0n when the list didn't say. Advice for
   * the form only: prepareXSwap takes the figure from the vault check.
   */
  refundCost: bigint
}

/** A limit as long as any the cap allows: if the instruction fits with this, it fits with every real one. */
const PROBE_LIMIT = 10n ** 13n

/** Whether a pool can't be swapped through right now: not listed once, not available, or halted. */
function poolClosed(pools: PoolInfo[], pool: string): boolean {
  const found = pools.filter((p) => p.asset === pool)
  return found.length !== 1 || found[0]!.status !== 'Available' || found[0]!.halted
}

/**
 * Which coins a swap from `from` can pay out right now. `have` is the
 * wallet's own address per network id, for the networks it shows: a coin
 * whose network is hidden (or not loaded) isn't offered. One server's word is
 * enough here, since this only decides what the form lists; prepareXSwap asks
 * both before anything is signed. The network's settings are read as there
 * (payoutsPaused), so a coin whose payouts are paused is marked paused on the
 * form and not first on the review. Throws XSwapUnavailable when the network
 * can't be read.
 */
export async function xswapMarket(
  from: XSwapFrom,
  have: Partial<Record<string, string>>,
  fee: XSwapFee,
): Promise<XSwapMarket> {
  const others = XSWAP_ASSETS.filter((a) => a.id !== from)
  if (!feeOk(fee) || fee.bps !== XSWAP_FEE_BPS) {
    return { offered: others.map((a) => ({ id: a.id, reason: XSWAP_WHY.off })), refundCost: 0n }
  }
  const source = xswapSource(from)
  const [poolsAnswer, inbound, settingsAnswer] = await Promise.all([ask(PATH.pools), ask(PATH.inbound), ask(PATH.mimir)])
  const pools = readPools(poolsAnswer)
  if (!Array.isArray(inbound) || !isObj(settingsAnswer)) throw new XSwapUnavailable(UNREADABLE)
  const settings = [settingsAnswer]
  /** true: running; false: halted or paused; null: the list doesn't say */
  const open = (chain: string): boolean | null => {
    const rows = inbound.filter((r): r is Record<string, unknown> => isObj(r) && r.chain === chain)
    return rows.length === 1 ? rowOpen(rows[0]!) : null
  }
  // a refund is a payout on the source chain, so a pause of payouts there stops swaps from this coin
  const sourceOpen = open(source.chain) === true && !poolClosed(pools, source.pool) && !payoutsPaused(settings, source.chain)
  const sourceRows = inbound.filter((r): r is Record<string, unknown> => isObj(r) && r.chain === source.chain)
  const refundCost = (sourceRows.length === 1 ? units(sourceRows[0]!.outbound_fee) : null) ?? 0n

  const why = (to: XSwapAsset): string | undefined => {
    const address = isObj(have) ? have[to.network] : undefined
    if (typeof address !== 'string' || !isAddressOn(to.kind, to.network, address)) return XSWAP_WHY.notShown
    if (!sourceOpen) return XSWAP_WHY.sourcePaused
    const state = open(to.chain)
    const pool = pools.filter((p) => p.asset === to.pool)
    if (state === null || pool.length !== 1 || pool[0]!.status !== 'Available') return XSWAP_WHY.notTraded
    if (!state || pool[0]!.halted || payoutsPaused(settings, to.chain)) return XSWAP_WHY.paused
    try {
      buildMemo({ to, pools, destination: address, limit: PROBE_LIMIT, fee })
    } catch {
      return XSWAP_WHY.noFit
    }
    return undefined
  }
  return {
    offered: others.map((to) => {
      const reason = why(to)
      return reason === undefined ? { id: to.id } : { id: to.id, reason }
    }),
    refundCost,
  }
}

/**
 * A quote for the form: what `amount` of the source coin would pay out in
 * `to`, with Kailah's fee in it. No address is sent. The figures are advice
 * for the screen (which holds them to checkQuote and checkPrices itself);
 * prepareXSwap asks again, with the address, before anything is signed.
 * `prices`, when the screen has them, are for the wording of one refusal
 * (tooSmall).
 */
export async function xswapQuote(
  from: XSwapFrom,
  to: XSwapAsset,
  amount: bigint,
  fee: XSwapFee,
  prices?: Record<string, number>,
): Promise<QuoteView> {
  return (await quoteFor(from, tableAsset(from, to), amount, fee, undefined, prices)).view
}

// ---------------------------------------------------------------------------
// Prepare: every check, then the signed transaction.

export interface PreparedXSwap {
  from: XSwapFrom
  to: XSwapAsset
  /** the wallet's own address the swap pays */
  toAddress: string
  /** the signed transaction; `toAddress` in it is the vault */
  built: BuiltSwapTx
  /** what the quote expects to arrive: 1e8 units of the target, as the next two are */
  expected: bigint
  /** the limit the instruction carries, as written into it; the network tests it before Kailah's fee comes off, so it is NOT what arrives */
  limit: bigint
  /** the least the swap can pay under that limit (leastPayout): the "at least" a screen shows and the record keeps */
  minimum: bigint
  fees: QuoteView['fees']
  costBps: number
  /** what the network would keep of a refund: the source chain's payout fee, source units */
  refundCost: bigint
  prices: { inUsdMicro: bigint; outUsdMicro: bigint; gapBps: number; warn: boolean }
  /** the network's own time estimate */
  seconds: number
  /**
   * When the wallet began asking where to send the swap (ms), the last thing
   * it asks: a review's age counts from here, not from when it reached the
   * screen, because this is how old the vault check is.
   */
  at: number
  /** when the review runs out (ms): `at` + XSWAP_REVIEW_MAX_AGE_MS, for a screen to count down to */
  goodUntil: number
  /** the unlock it belongs to */
  session: number
  /** where its form's in-flight check began (pending.ts LedgerGate): a first try, and a `lost` row's reopen, record under it */
  gate: LedgerGate
}

/**
 * A review's age in ms, by this device's clock at `now`. A review that `now`
 * puts before its own start (the clock has been set back since) has no age
 * that can be told, and it reads as older than any limit: Infinity. So
 * "at most a minute old" is `xswapReviewAge(p, Date.now()) <=
 * XSWAP_REVIEW_MAX_AGE_MS`, and a clock set back can't keep a review alive.
 */
export function xswapReviewAge(p: Pick<PreparedXSwap, 'at'>, now: number): number {
  const age = now - p.at
  return age >= 0 ? age : Infinity
}

/**
 * The wallet's own prices, or none when the price service hasn't answered
 * within the time one request to the swap network gets. The price read has
 * no deadline of its own, and "Continue" must not wait on it for ever: with
 * no price the swap is refused in the usual words, and a second try asks
 * again.
 */
async function pricesInTime(symbols: string[]): Promise<Record<string, number>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Record<string, number>>((resolve) => {
    timer = setTimeout(() => resolve({}), DEADLINE_MS)
  })
  try {
    return await Promise.race([fetchPrices(symbols), late])
  } finally {
    clearTimeout(timer)
  }
}

/** The network's current block height, from its last-block answer. */
function heightOf(answer: unknown): number {
  const rows = Array.isArray(answer) ? answer : []
  for (const row of rows) {
    if (isObj(row) && typeof row.thorchain === 'number' && Number.isSafeInteger(row.thorchain) && row.thorchain > 0) {
      return row.thorchain
    }
  }
  throw new XSwapUnavailable(UNREADABLE)
}

/** Every server's height: null where a server gave no answer. An answer that is no height throws. */
async function heightsNow(): Promise<(number | null)[]> {
  return (await askEach(PATH.height)).map((answer) => (answer === null ? null : heightOf(answer)))
}

/**
 * The fee name's record, read as prepareXSwap reads it: both servers' records
 * and both heights, held to `fee` by checkFeeName, and nothing else asked.
 * The swap screen asks this after its in-flight check and BEFORE its fresh
 * scan, so a record on hold stops a swap before the scan spends the coin's
 * data service (a full walk of the account's addresses; Dogecoin's service
 * allows about a hundred requests an hour, for everything the wallet asks
 * it), and pressing Continue again costs no scan either (audit 2026-12-16,
 * core-2). Resolves when the record passes; throws what checkFeeName throws
 * ("on hold", "couldn't reach"), or XSwapRefused when swaps are off.
 * prepareXSwap still reads the record for itself.
 */
export async function xswapNameCheck(fee: XSwapFee): Promise<void> {
  if (!feeOk(fee) || fee.bps !== XSWAP_FEE_BPS) throw new XSwapRefused(NOT_ON)
  const [records, heights] = await Promise.all([nameRecords(fee.name), heightsNow()])
  checkFeeName(records, heights, fee)
}

/**
 * The signed bytes against the plan, read back with the builder's decoder
 * and compared here, field by field, with what THIS module decided. The
 * builder has checked its own work; this is the swap's check of the builder.
 */
function assertAsReviewed(a: {
  chain: ChainConfig
  built: BuiltSwapTx
  utxos: AccountUtxo[]
  keyFor: (u: AccountUtxo) => DerivedKey
  vault: string
  amount: bigint
  memo: string
  asset: string
  toAddress: string
  limit: bigint
  fee: XSwapFee
  maxFee: bigint
}): void {
  const { chain, built } = a
  const differs = (what: string): never => {
    throw new XSwapRefused(NOT_AS_REVIEWED(what))
  }
  let d: ReturnType<typeof decodeSwapTx>
  try {
    d = decodeSwapTx(chain, built.hex)
  } catch {
    return differs('unreadable')
  }
  if (d.txid !== built.txid || !/^[0-9a-f]{64}$/.test(d.txid)) differs('id')
  if (d.version !== chain.txVersion) differs('version')
  if (d.locktime !== 0) differs('locktime')

  // the coins spent: ours, confirmed, each once, never signalling a replacement.
  // Read from the builder's own list (a coin a data service names twice is
  // one coin there, and unconfirmed if either copy says so), so this check
  // and the builder can't disagree about which coins there are.
  const byOutpoint = new Map(swapCoins(a.utxos).map((u) => [`${u.txid}:${u.vout}`, u]))
  const spent = new Set<string>()
  let paidIn = 0n
  if (d.inputs.length === 0) differs('coins spent')
  for (const input of d.inputs) {
    const outpoint = `${input.prevTxid}:${input.prevVout}`
    const coin = byOutpoint.get(outpoint)
    if (coin === undefined || coin.confirmed === false || spent.has(outpoint)) return differs('coins spent')
    if (input.sequence !== 0xffffffff) differs('sequence')
    spent.add(outpoint)
    paidIn += coin.value
  }
  // the first coin's address is where the network would send a refund: it
  // must be one this wallet holds the key of
  const first = byOutpoint.get(`${d.inputs[0]!.prevTxid}:${d.inputs[0]!.prevVout}`)!
  if (built.refundAddress !== first.address || a.keyFor(first).address !== first.address) differs('refund address')
  if (!isAddressOn('utxo', chain.id, first.address) || first.address === a.vault) differs('refund address')

  if (built.toAddress !== a.vault || built.amount !== a.amount) differs('payment')
  if (d.vault.address !== a.vault || d.vault.value !== a.amount) differs('payment')
  if (d.outputCount !== (d.change === null ? 2 : 3)) differs('outputs')
  const change = d.change === null ? 0n : d.change.value
  if (d.change !== null && (d.change.address !== first.address || change <= 0n)) differs('change')
  if (built.change !== change) differs('change')

  if (d.memo === null || d.memo !== a.memo || built.memo !== a.memo) differs('note to the swap network')
  const said = parseMemo(d.memo ?? '')
  if (
    said === null ||
    said.asset !== a.asset ||
    said.destination !== a.toAddress ||
    said.limit !== a.limit ||
    said.interval !== MEMO_INTERVAL ||
    said.quantity !== MEMO_QUANTITY ||
    said.name !== a.fee.name ||
    said.bps !== a.fee.bps
  ) {
    differs('note to the swap network')
  }

  const fee = paidIn - a.amount - change
  if (fee !== built.fee || fee < 0n || fee > a.maxFee) differs('network fee')
}

/**
 * Everything between "Continue" and the review screen. In order: the feature
 * is on (`fee` is the caller's: this never reads XSWAP_NAME, so a test can
 * pass a recorded name); the destination is an address on the coin's
 * network; fresh prices for both coins, and the cap. Then, asked together:
 * the pools, both trading; the fee name's record and the network's height,
 * from both servers; the network's settings, and no pause of payouts on
 * either chain. Then a quote WITH the destination (so the network checks the
 * address too). Then, LAST of everything asked, where to send the swap: both
 * servers' vault and address lists and the vault they agree on. After that
 * only the wallet's own work: the quote's rules; the instruction; the least
 * the swap can pay under the limit as written; the price floor and ceiling;
 * the least amount once more; the fee rate; the signed transaction; and the
 * bytes read back against the plan.
 *
 * The order is for the review's clock. A review is good for
 * XSWAP_REVIEW_MAX_AGE_MS because the vault moves on, so its age is counted
 * from just before the vault is asked about (`at`), and nothing slow may come
 * after that: a quote that took ten seconds must not be ten seconds of a
 * vault check growing old unseen. If the servers were so slow all the same
 * that fewer than XSWAP_REVIEW_MIN_LEFT_MS would be left to read the review
 * in, there is no review.
 *
 * When the two servers each name a good vault and not the same one, they are
 * a block apart (see pickVault's VaultsDiffer). Both are then asked for the
 * address list of ONE block, the higher of the two heights read above, and
 * only the same key from both, for that block, is paid; its flags and
 * figures come from those two answers. The lower height won't do: the server
 * that is ahead would be vouching for a block it has already left. A server
 * that never reaches the block, or names another key for it, ends in "can't
 * confirm".
 *
 * `utxos` are a fresh scan's coins and `ownFeeRate` the wallet's own fastest
 * estimate; `session` is storeSession() from before the scan, and the
 * prepared swap is no use to another unlock. Throws XSwapUnavailable,
 * XSwapRefused, or the builder's own error; nothing is sent or recorded here.
 */
export async function prepareXSwap(a: {
  chain: ChainConfig
  to: XSwapAsset
  toAddress: string
  amount: bigint
  utxos: AccountUtxo[]
  keyFor: (u: AccountUtxo) => DerivedKey
  ownFeeRate: bigint
  fee: XSwapFee
  session: number
  gate: LedgerGate
}): Promise<PreparedXSwap> {
  const { chain, toAddress, amount, fee } = a
  if (!feeOk(fee) || fee.bps !== XSWAP_FEE_BPS) throw new XSwapRefused(NOT_ON)
  // the wallet's own config for the chain, the one the vault's address was derived with
  if (!isObj(chain) || !isXSwapFrom(chain.id) || chain !== CHAINS[chain.id] || !chain.mainnet) {
    throw new XSwapRefused("Swaps aren't available from this network.")
  }
  const from: XSwapFrom = chain.id
  const source = xswapSource(from)
  const to = tableAsset(from, a.to)
  if (typeof amount !== 'bigint' || amount <= 0n) throw new XSwapRefused('Enter an amount to swap.')
  if (storeSession() !== a.session) {
    throw new XSwapRefused('The wallet has been locked since this swap was started. Start the swap again.')
  }
  if (!isObj(a.gate) || a.gate.of !== 'utxo' || a.gate.chainId !== from || a.gate.account !== 'seed') {
    throw new XSwapRefused(NOT_AS_REVIEWED('network'))
  }
  if (typeof toAddress !== 'string' || !isAddressOn(to.kind, to.network, toAddress)) {
    throw new XSwapRefused(`That isn't one of this wallet's ${to.name} addresses, so the wallet stopped. Nothing was sent.`)
  }

  const prices = await pricesInTime([source.priceSymbol, to.priceSymbol])
  capped(from, amount, prices)
  if (microPrice(prices, to.priceSymbol) === null) throw new XSwapRefused(NO_PRICE(to.symbol))

  // asked together, judged in order
  const poolsAsked = ask(PATH.pools)
  const namesAsked = nameRecords(fee.name)
  const heightsAsked = heightsNow()
  const settingsAsked = askEach(PATH.mimir)
  for (const later of [namesAsked, heightsAsked, settingsAsked]) later.catch(() => undefined)

  const pools = readPools(await poolsAsked)
  if (poolClosed(pools, source.pool)) throw new XSwapUnavailable(PAUSED(source.name))
  if (poolClosed(pools, to.pool)) throw new XSwapUnavailable(PAUSED(to.name))

  const heights = await heightsAsked
  checkFeeName(await namesAsked, heights, fee)

  // a refund is a payout on the source chain, so a pause there counts as much as one on the destination's
  const settings = await settingsAsked
  if (payoutsPaused(settings, source.chain)) throw new XSwapUnavailable(PAUSED(source.name))
  if (payoutsPaused(settings, to.chain)) throw new XSwapUnavailable(PAUSED(to.name))

  const { view: quote, answer: quoted } = await quoteFor(from, to, amount, fee, toAddress, prices)

  // The review's clock starts here, and the vault is the last thing asked.
  const at = Date.now()
  const [vaults, inbound] = await Promise.all([askEach(PATH.vaults), askEach(PATH.inbound)])
  let pick: VaultPick
  try {
    pick = pickVault(from, to, vaults, inbound)
  } catch (e) {
    if (!(e instanceof VaultsDiffer)) throw e
    // both heights are there: checkFeeName has just required them
    const higher = heights.reduce<number>((top, h) => (h !== null && h > top ? h : top), 0)
    pick = pickVault(from, to, vaults, await inboundAt(higher))
  }
  if (vaultFlagged(settings, pick.pubKey)) throw new XSwapUnavailable(CANT_CONFIRM)

  // Nothing more is asked from here on.
  const { limit: asked, costBps } = checkQuote({
    from,
    amount,
    quote,
    fee,
    outboundFee: pick.outboundFee,
    now: Date.now(),
    prices,
  })
  // The network wrote an instruction of its own for this quote. Ours is the
  // one signed; theirs must at least be for the same address.
  if (quoted.memo !== undefined) {
    const theirs = typeof quoted.memo === 'string' ? quoted.memo.split('|')[0]!.split(':')[2] : undefined
    if (theirs === undefined || !sameAddress(to.kind, theirs.split('/')[0], toAddress)) {
      throw new XSwapUnavailable(UNREADABLE)
    }
  }

  const { memo, limit } = buildMemo({ to, pools, destination: toAddress, limit: asked, fee })
  const asset = parseMemo(memo)!.asset
  // from the limit as WRITTEN: an instruction short of room writes it lower, and the least payout follows it down
  const minimum = leastPayout({ limit, outbound: quote.fees.outbound, bps: fee.bps, step: to.step })
  if (minimum <= 0n) throw new XSwapRefused(PAYS_NOTHING)
  const priced = checkPrices({ from, to, amount, minimum, expected: quote.expected, prices })

  // The least amount once more, just before anything is signed: checkQuote
  // held the amount to the quote's dust figure, which is one server's word,
  // and this holds it to the largest that any server's address list gave.
  // A deposit under the network's dust limit is never credited and never
  // returned.
  const least = leastIn(from, max(quote.dust, pick.dust), quote.minIn)
  if (amount < least) {
    throw tooSmall(from, least, prices, `The least you can swap right now is ${coins(least)} ${CHAINS[from].ticker}.`)
  }

  // The smaller of the two figures the network gave: either may raise the
  // rate above the wallet's own (swapFeeRate bounds how far), and with the
  // smaller one deciding, no single answer can raise it alone.
  const feeRate = swapFeeRate(from, a.ownFeeRate, min(pick.gasRate, quote.gasRate))
  const maxFee = (amount * MINER_FEE_MAX_BPS) / 10_000n
  const built = buildSwapTx({
    chain,
    utxos: a.utxos,
    keyFor: a.keyFor,
    vaultAddress: pick.address,
    amount,
    memo,
    feeRate,
    maxFee,
  })
  assertAsReviewed({
    chain,
    built,
    utxos: a.utxos,
    keyFor: a.keyFor,
    vault: pick.address,
    amount,
    memo,
    asset,
    toAddress,
    limit,
    fee,
    maxFee,
  })
  if (storeSession() !== a.session) {
    throw new XSwapRefused('The wallet has been locked since this swap was started. Start the swap again.')
  }

  const age = xswapReviewAge({ at }, Date.now())
  if (age === Infinity) {
    throw new XSwapUnavailable("This device's clock changed while the swap was being prepared. Nothing was sent. Try again.")
  }
  if (XSWAP_REVIEW_MAX_AGE_MS - age < XSWAP_REVIEW_MIN_LEFT_MS) throw new XSwapUnavailable(SLOW)

  return {
    from,
    to,
    toAddress,
    built,
    expected: quote.expected,
    limit,
    minimum,
    fees: quote.fees,
    costBps,
    refundCost: pick.outboundFee,
    prices: priced,
    seconds: quote.seconds,
    at,
    goodUntil: at + XSWAP_REVIEW_MAX_AGE_MS,
    session: a.session,
    gate: a.gate,
  }
}

// ---------------------------------------------------------------------------
// Send.

/**
 * A try after the first sends the same bytes again only while the review
 * that built them is this young. Past it the wallet can no longer say the
 * bytes are worth sending (the address they pay rotates, the minimum was
 * priced then), and a Retry pressed half an hour on went out minutes before
 * the status check called the swap not found (found by test, 2026-12-08).
 */
export const XSWAP_RETRY_MAX_AGE_MS = 600_000

/**
 * The sends under way in this window, by coin and transaction id: promises
 * only, each gone when its send ends. sendXSwap joins a second call to the
 * first, and the status check never calls a swap not found while it is here.
 */
const sending = new Map<string, Promise<string>>()

const swapKey = (from: string, txid: string): string => `${from}:${txid.toLowerCase()}`

const LOCKED = 'The wallet has been locked since this swap was prepared, so it stopped before sending it. Start the swap again.'
const REVIEW_TOO_OLD = 'This review is more than a minute old, and swap prices move. Nothing was sent; review the swap again.'
const NOT_STORED =
  "This browser wouldn't let the wallet save a record of this swap, so it stopped before sending it. Nothing was sent."
const NOT_KEPT =
  "The wallet couldn't confirm that its record of this swap was saved, so it stopped before sending it. Nothing was sent; review the swap again."
const RETRY_TOO_OLD =
  "This review is over ten minutes old, so the wallet won't send it again. If the first try reached the network, the swap carries on and Activity will show it. If it didn't, nothing has left your wallet, and you can start a new swap once the wallet can tell, which takes up to half an hour."
const NOT_FOUND_BEFORE =
  "The wallet couldn't find this swap on the network earlier, and this review is too old to send it again. Review the swap again to send it. If it did go out after all, the swap network's tracker shows where it stands."
const NOT_PUT_BACK =
  "The wallet couldn't bring its record of this swap up to date, so it didn't send it again. An earlier try may have gone through: the swap network's tracker shows where it stands."
const PAID_MEANWHILE =
  "Another payment from this wallet was started recently and may spend the same coins. The swap wasn't sent; review it again."
/**
 * The same refusal for a later try of a swap already handed out (a `lost`
 * row reviewed again, or any later try held as a first try is): it speaks
 * of this try alone and claims nothing of the earlier one, which may still
 * go out (no screen says "not sent" of a `lost` row).
 */
const PAID_MEANWHILE_LOST =
  "Another payment from this wallet was started recently and may spend the same coins, so the wallet didn't send this swap again. Review the swap again to send it. If it did go out after all, the swap network's tracker shows where it stands."

/** A later try whose earlier one the coin's data service couldn't be asked about (see sendOnce). */
const EARLIER_UNKNOWN =
  "The wallet couldn't ask the network whether an earlier try of this swap went out, so it didn't send it again. Try again in a few minutes. If it did go out, the swap network's tracker shows where it stands."
/** The in-flight ledger's record of a first try didn't reach storage (pending.ts RecordNotStored). */
const LEDGER_NOT_STORED =
  "This browser wouldn't let the wallet save its record of this payment, which keeps a swap whose answer gets lost from being paid twice, so it stopped before sending it. Nothing was sent; review the swap again in a moment."
/** The same for a later try: it speaks of this try alone. */
const LEDGER_NOT_STORED_AGAIN =
  "This browser wouldn't let the wallet save its record of this try, so the wallet didn't send this swap again. Review the swap again in a moment. If an earlier try did go out, the swap network's tracker shows where it stands."
/** Any other refusal the ledger makes before anything is recorded or sent (pending.ts NotSent). */
const LEDGER_STOPPED =
  "The wallet stopped before sending this swap. Nothing was sent; review the swap again."
const LEDGER_STOPPED_AGAIN =
  "The wallet stopped before sending this swap again. Review the swap again to send it. If an earlier try did go out, the swap network's tracker shows where it stands."

/**
 * A refusal the in-flight ledger made before anything was recorded or sent
 * (pending.ts NotSent, and LOCKED_BEFORE_SEND however it is thrown), in the
 * swap's own words; undefined for anything else, which may have left the
 * bytes out there. A first try may say nothing was sent (its record is taken
 * back); a later try speaks of itself alone.
 */
function ledgerRefusal(e: unknown, later: boolean): XSwapRefused | XSwapUnavailable | undefined {
  if (e instanceof Error && e.message === LOCKED_BEFORE_SEND) return new XSwapRefused(LOCKED)
  if (e instanceof AnotherTryRecorded) return new XSwapRefused(later ? PAID_MEANWHILE_LOST : PAID_MEANWHILE)
  if (e instanceof RecordNotStored) return new XSwapUnavailable(later ? LEDGER_NOT_STORED_AGAIN : LEDGER_NOT_STORED)
  if (e instanceof NotSent) return new XSwapRefused(later ? LEDGER_STOPPED_AGAIN : LEDGER_STOPPED)
  return undefined
}

/**
 * This transaction's entry in the in-flight ledger, with the ledger read
 * again from storage first: another window may have sent these bytes, and a
 * try re-dates the entry. pending.ts has no call that only reads again, so
 * this uses the store's own re-read, as each of the ledger's checks does.
 */
async function ledgerEntry(chainId: string, txid: string) {
  return withFreshSecure('pending', () => pendingUtxo(chainId).find((entry) => entry.txid.toLowerCase() === txid.toLowerCase()))
}

/**
 * Whether a try of the seed account on this chain other than `txid` (the
 * swap's own bytes never count against it) may have started since the swap
 * form's in-flight check, or since this swap's own last try. It is asked
 * before every try: a first try, and every later one (sendOnce), whose
 * gate this swap's own records have moved. Two readings, either enough:
 *
 * - The ledger's stamp for the seed account on this coin moved since the
 *   form's gate (pending.ts LedgerGate, taken before that check and the scan
 *   the swap was built from): a try was recorded since, by another window
 *   during the review, even one a further Continue has dropped again because
 *   the network shows it (review 2026-12-11).
 * - The ledger, read again from storage, holds such a try from the last
 *   UTXO_TTL_MS. The form's check dropped or held back every one, so one
 *   still there was started since or came back flagged after that check (a
 *   broadcast that then ended with no clear answer). This reading is what
 *   sees a try from a window of an older build, which writes no stamp.
 *
 * Its coins may be this swap's, and nothing has scanned since, so a try
 * counts whether or not the network shows it, and the network is not asked.
 * The first try's broadcast then records under the same gate (utxosend.ts),
 * which closes the moments between this check and that write. A Ledger
 * account's tries spend other coins and don't count, though one that storage
 * refused in another window can still move the seed account's stamp: that
 * window's merge dates every other window's stamp on the coin past its own
 * (pending.ts mergeLedger), which refuses this once, with nothing sent. An
 * entry from an older build names no account and counts, as in every
 * in-flight check (pending.ts).
 */
async function otherTryLately(p: PreparedXSwap, chainId: string, txid: string): Promise<boolean> {
  const now = await ledgerGate('utxo', chainId, 'seed')
  if (now.last !== null && now.last !== p.gate.last) return true
  return withFreshSecure('pending', () => {
    const at = Date.now()
    return pendingUtxo(chainId).some(
      (entry) =>
        (entry.account === undefined || entry.account === 'seed') &&
        entry.txid.toLowerCase() !== txid.toLowerCase() &&
        at - entry.ts < UTXO_TTL_MS,
    )
  })
}

/** The row a prepared swap is recorded as. Everything in it was signed; only `ts` is the caller's. */
function rowOf(p: PreparedXSwap, ts: number): XSwapRecord {
  return {
    from: p.from,
    txid: p.built.txid,
    ts,
    amount: p.built.amount,
    to: p.to.id,
    toAddress: p.toAddress,
    expected: p.expected,
    minimum: p.minimum,
    memo: p.built.memo,
    vault: p.built.toAddress,
    refundAddress: p.built.refundAddress,
    state: 'sent',
  }
}

/** recordXSwap, with its refusal in this module's own error. The store's words claim nothing about what was sent. */
function record(p: PreparedXSwap, ts: number): void {
  try {
    recordXSwap(rowOf(p, ts), p.session)
  } catch (e) {
    throw new XSwapRefused(e instanceof Error ? e.message : NOT_PUT_BACK)
  }
}

/**
 * Once a try has gone out, or may have: the swap must still have its row,
 * and the row must not say "not found". Another window's write can cross a
 * new record and take it off the disk again, after it was stored and read
 * back (xswaplog.ts takes no lock across windows), and another window's
 * status check can have called the swap not found while these bytes were on
 * their way. Either would leave a swap that is out with nothing following
 * it. If the row can't be put right now (the wallet locked, a newer version
 * wrote the list), the next try of these bytes does it from the in-flight
 * ledger's entry.
 */
async function keepRecord(p: PreparedXSwap, ts: number): Promise<void> {
  try {
    await syncXSwaps()
    if (storeSession() !== p.session) return
    const row = findXSwap(p.from, p.built.txid)
    if (row === undefined) recordXSwap(rowOf(p, ts), p.session)
    else if (row.state === 'lost') await reopenXSwap(p.from, p.built.txid, p.session)
  } catch {
    // nothing more can be done from here
  }
}

/**
 * Record the swap, then broadcast it. Resolves the signed transaction's id
 * (never the data service's answer to the broadcast). Throws XSwapRefused, or
 * utxosend's UtxoBroadcastError. `client` is the coin's own data service: it
 * sends the bytes, and it is asked whether it shows them.
 *
 * A FIRST try is one with no record and no entry in the in-flight ledger.
 * Its review may be XSWAP_REVIEW_MAX_AGE_MS old at most (the address paid
 * rotates and a quote goes stale), and the ledger, read again, may hold no
 * other try of the seed account started since the form's in-flight check
 * (otherTryLately: the ledger's stamp moved since the form's gate, or a try
 * from the last half hour is still on it; one started during the review may
 * spend the same coins). The broadcast's own record is then made under that
 * gate, so a try recorded in between refuses it too, before anything is
 * recorded in the ledger or sent; the swap's record is taken back. Two
 * windows writing the ledger in the same moment can still lose one write
 * (pending.ts says why), and a try from a window of an older build, which
 * writes no stamp, is seen only while its entry is on the ledger.
 *
 * The record is
 * written, confirmed stored and read back from storage BEFORE the bytes go
 * out: a browser that can't keep the record gets no swap, and at that point
 * nothing has been sent. A definite refusal of that broadcast takes the
 * record back. Only a first try is ever told "nothing was sent".
 *
 * Every other call is a LATER try of the same bytes: Retry with the same
 * prepared swap, or a fresh review that built the very same transaction. It
 * is known by the record being there, or, when another window's write has
 * taken the record off the disk, by the ledger's entry (the record is then
 * put back from the prepared swap). A later try is written to the ledger
 * flagged before it goes out, so a refusal reads as being about this try and
 * the record stays: the earlier try going through is a reason a node gives.
 * Like every ledger write, that write starts from a fresh read of storage
 * (pending.ts), so it keeps the tries other windows recorded since.
 *
 * Every later try is held as a first try is (otherTryLately, then its
 * flagged entry and its broadcast recorded under the gate the prepared swap
 * carries, refused in words that claim nothing of the earlier try). This
 * swap's own records move that gate, so a Retry of the same prepared swap
 * is refused only when another try was recorded since its own last one, or
 * one from the last half hour is on the ledger (a payment whose entry came
 * back flagged counts, as it does for a first try), or, rarely, another
 * window whose ledger write storage refused dated the stamp anew (pending.ts
 * mergeLedger; a refused try of any account on the coin can lead to that);
 * a fresh review carries the gate its form took. An own entry older than
 * UTXO_TTL_MS, kept flagged because a form's check couldn't ask about it,
 * would let the gate pass the write (pending.ts recordPending), so the
 * coin's data service is asked first: not shown, the entry is dropped, as
 * that check drops it; shown, it stays (the bytes are out, and a scan sees
 * what they spend); no answer refuses as "try later". What else it does
 * depends on where the record stands:
 *
 *   sent      the same bytes go out again while the review is at most
 *             XSWAP_RETRY_MAX_AGE_MS old; after that it is refused, in words
 *             that claim nothing, and the record stays
 *   lost      (the status check could not find the swap) a review at most
 *             XSWAP_REVIEW_MAX_AGE_MS old, which is a fresh review that
 *             built the same bytes, sends once its flagged entry is on the
 *             ledger and the record is back to `sent`; an older one is
 *             refused, and so is one with another try, the row left `lost`
 *   any other the swap network has reported this swap. One swap server's
 *             word is not enough to touch the ledger, so the coin's data
 *             service is asked once: if it shows the transaction, the
 *             ledger's flag is cleared and the id returned. If it doesn't,
 *             or can't tell, the bytes go out again inside the ten minutes
 *             (held as above: with an own entry past the half hour, "can't
 *             tell" refuses), and past them the id is returned with the
 *             ledger left alone.
 *
 * A list a newer version of the wallet wrote, or a row for this very
 * transaction that this build can't read, refuses the call before anything
 * else, in the store's words, which claim nothing about what was sent.
 *
 * One send per transaction at a time: a call made while another for the same
 * swap is under way (Confirm pressed twice) joins it and gets its outcome.
 * Run side by side, the second found the first one's record in memory before
 * storage had answered for it and broadcast at once: with a browser that
 * refused the write, a swap went out while the first call reported "nothing
 * was sent" and took the record back (found by test, 2026-12-08).
 */
export async function sendXSwap(
  p: PreparedXSwap,
  client: Pick<FailoverClient, 'broadcast' | 'txSeen'>,
  chain: ChainConfig,
): Promise<string> {
  const key = swapKey(p.from, p.built.txid)
  let run = sending.get(key)
  if (run === undefined) {
    run = sendOnce(p, client, chain).finally(() => {
      sending.delete(key)
    })
    sending.set(key, run)
  }
  return run
}

async function sendOnce(
  p: PreparedXSwap,
  client: Pick<FailoverClient, 'broadcast' | 'txSeen'>,
  chain: ChainConfig,
): Promise<string> {
  if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
  if (chain.id !== p.from || chain !== CHAINS[p.from]) throw new XSwapRefused(NOT_AS_REVIEWED('network'))
  // the bytes about to go out are still the ones that were reviewed
  let d: ReturnType<typeof decodeSwapTx>
  try {
    d = decodeSwapTx(chain, p.built.hex)
  } catch {
    throw new XSwapRefused(NOT_AS_REVIEWED('unreadable'))
  }
  if (
    d.txid !== p.built.txid ||
    d.vault.address !== p.built.toAddress ||
    d.vault.value !== p.built.amount ||
    d.memo === null ||
    d.memo !== p.built.memo ||
    parseMemo(d.memo)?.destination !== p.toAddress ||
    // the limit as written: `minimum` is what arrives at the least, a lower figure
    parseMemo(d.memo)?.limit !== p.limit
  ) {
    throw new XSwapRefused(NOT_AS_REVIEWED('bytes'))
  }
  const txid = p.built.txid
  // a review dated in the future (the clock was set back) is too old for every rule below
  const age = (): number => xswapReviewAge(p, Date.now())

  await syncXSwaps()
  if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
  // Neither says "nothing was sent": this build can't tell what a row it
  // can't read stands for, and a Retry lands here as well as a first try.
  if (!xswapsWritable()) throw new XSwapRefused(XSWAPS_NEWER)
  if (xswapUnreadable(p.from, txid)) throw new XSwapRefused(XSWAP_UNREADABLE)
  let row = findXSwap(p.from, txid)

  if (row === undefined) {
    const entry = await ledgerEntry(chain.id, txid)
    if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
    if (entry?.swap === true) {
      // These bytes were sent as a swap before and the record has gone. It is
      // put back, dated by the try the ledger remembers, and this call is a
      // later try: told "nothing was sent", the user would start a second
      // swap beside one that may be out.
      const now = Date.now()
      record(p, entry.ts > 0 && entry.ts <= now ? entry.ts : now)
      row = findXSwap(p.from, txid)
      if (row === undefined) throw new XSwapRefused(NOT_PUT_BACK)
    }
  }

  if (row === undefined) {
    // The first try.
    if (!(age() <= XSWAP_REVIEW_MAX_AGE_MS)) throw new XSwapRefused(REVIEW_TOO_OLD)
    // One payment in flight at a time, as at the form: a try another window
    // started during the review may spend the coins this swap was built from.
    // otherTryLately asks the ledger's stamp and its entries; the broadcast's
    // own record below is made under the same gate.
    const others = await otherTryLately(p, chain.id, txid)
    if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
    if (others) throw new XSwapRefused(PAID_MEANWHILE)
    const ts = Date.now()
    record(p, ts)
    if (!(await xswapsStored())) {
      await dropXSwap(p.from, txid, p.session)
      throw new XSwapRefused(NOT_STORED)
    }
    // Stored is not enough: a write of another window that began before this
    // one can land after it and cover it. What storage holds now decides.
    await syncXSwaps()
    if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
    if (findXSwap(p.from, txid) === undefined) throw new XSwapRefused(NOT_KEPT)
    try {
      // The id resolved is the signed transaction's, checked above, never the
      // data service's answer: the record and the swap network know it by that.
      await broadcastUtxo(client, chain, p.built, { account: 'seed', swap: true, gate: p.gate })
      await keepRecord(p, ts)
      return txid
    } catch (e) {
      // Stopped before anything was in the ledger or sent: another try
      // recorded since the gate, a lock, or a record storage didn't keep
      // (pending.ts takes it back out). After a lock nothing may be written,
      // so the record can't be taken back then: it stays `sent` until the
      // status check finds nothing, and a fresh review that builds these
      // bytes again is held as a first try is.
      const refusal = ledgerRefusal(e, false)
      if (refusal !== undefined) {
        await dropXSwap(p.from, txid, p.session)
        throw refusal
      }
      // Refused outright: nothing was sent, so there is no swap to follow.
      // Any other failure may have left the bytes out there.
      if (e instanceof UtxoBroadcastError && e.definite) await dropXSwap(p.from, txid, p.session)
      else await keepRecord(p, ts)
      throw e
    }
  }

  // Asked of the coin's data service at most once in this call: undefined
  // until asked, null when it couldn't tell.
  let seen: boolean | null | undefined
  if (row.state === 'lost') {
    // The status check could not find this swap. The chain doesn't enforce
    // that ending: the bytes are valid for as long as their coins are
    // unspent. A fresh review that built them again has checked the address
    // and the price again, so it may send them; the row goes back to `sent`
    // before they go out, since nothing follows a swap to a payout from "not
    // found".
    if (!(age() <= XSWAP_REVIEW_MAX_AGE_MS)) throw new XSwapRefused(NOT_FOUND_BEFORE)
  } else if (row.state !== 'sent') {
    // The swap network has reported this swap, which is one server's word.
    // Only the coin's own data service showing the transaction clears the
    // ledger's flag: a swap server that made the report up would otherwise
    // free the wallet to spend again beside a try that may still land.
    try {
      seen = (await client.txSeen(txid)) === true
    } catch {
      seen = null
    }
    if (seen === true) {
      // Like every ledger write, clearing the flag starts from a fresh read
      // of storage (pending.ts), so it keeps what other windows recorded.
      const flagged = await withFreshSecure('pending', () =>
        pendingUtxo(chain.id).filter((entry) => entry.txid.toLowerCase() === txid.toLowerCase()),
      )
      if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
      for (const entry of flagged) await markPendingSent(entry)
      return txid
    }
    if (!(age() <= XSWAP_RETRY_MAX_AGE_MS)) return txid
  } else if (!(age() <= XSWAP_RETRY_MAX_AGE_MS)) {
    throw new XSwapRefused(RETRY_TOO_OLD)
  }

  // A later try of the same bytes is held as a first try is: no other try
  // recorded since the gate, and none from the last half hour, then its own
  // entry recorded under that gate. The gate is the one this prepared swap
  // carries, and this swap's own records move it (every one of them is made
  // under it), so a Retry of the same prepared swap is refused only when
  // another try has been recorded since its own last one, or one from the
  // last half hour is on the ledger. While its entry is on the ledger no
  // other window's send form gets past its in-flight check, so that happens
  // only when the network showed these bytes (they are out, and the words
  // claim nothing), something got past the check, or a payment cleared
  // before the swap's first try came back flagged (its broadcast then got
  // no clear answer; its coins were in the scan, so that refusal guards
  // nothing, and it is rare). Rarely, too, another window whose ledger
  // write storage refused dates the stamp anew (pending.ts mergeLedger),
  // which refuses a Retry the same way, with nothing sent. A fresh
  // review that built the bytes again carries the gate its form took. Until
  // the merge review (2026-12-11) a later try was held only for a `lost` row,
  // and a fresh review of a `sent` row went out unchecked; a rule that
  // waived the check while the swap's own entry was under half an hour old
  // was then found to depend on the device's clock. The stamp doesn't.
  const others = await otherTryLately(p, chain.id, txid)
  if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
  if (others) throw new XSwapRefused(PAID_MEANWHILE_LOST)
  const mine = await ledgerEntry(chain.id, txid)
  if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
  if (mine !== undefined && !(Date.now() - mine.ts < UTXO_TTL_MS)) {
    // An entry of these bytes older than the half hour, flagged and kept
    // because a form's check couldn't ask about it. On the ledger it would
    // let the gate pass this try's write (pending.ts recordPending: a later
    // try of bytes on record is never refused), though it held nobody back.
    // So the coin's data service is asked, as that check would: shown, the
    // bytes are out and any scan since sees what they spend, so it stays;
    // not shown, it is dropped first, as the check drops it; no answer
    // refuses, in words that claim nothing of the earlier try. The check
    // above has already compared the stamp; this closes the moments between.
    if (seen === undefined) {
      try {
        seen = (await client.txSeen(txid)) === true
      } catch {
        seen = null
      }
    }
    if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
    if (seen === null) throw new XSwapUnavailable(EARLIER_UNKNOWN)
    if (seen === false) await dropPending(mine)
  }

  // It goes on the ledger as a try of its own, flagged, before it goes out,
  // whatever has become of the first one's entry (unflagged after a clean
  // send, gone once the user was told it "went through after all"):
  // utxosend then reads a refusal as being about THIS try, keeps the entry
  // and says the first may still have gone through, where it would drop the
  // entry and say "Nothing was sent" of a swap that may be out. A try that
  // goes out cleanly, or that the network already has, clears the flag
  // there. The entry is dated now, and the status check counts its half hour
  // from that (pollXSwaps). Like every ledger write it starts from a fresh
  // read of storage (pending.ts), so it keeps the tries other windows
  // recorded since. It is written under the gate, so a try recorded since
  // the check above refuses it there; for a `lost` row that is before the
  // row is reopened, so a refusal leaves it `lost`.
  if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
  try {
    await recordPending(
      { kind: 'utxo', chainId: chain.id, txid, to: p.built.toAddress, ts: Date.now(), account: 'seed', swap: true, failed: true },
      { gate: p.gate },
    )
  } catch (e) {
    // nothing recorded or sent (a record storage didn't keep is taken back
    // out); a `lost` row stays `lost`
    throw ledgerRefusal(e, true) ?? e
  }
  if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
  // The flagged entry stays if the row can't be reopened: nothing went out,
  // and it holds the account's sends for half an hour, then is asked about
  // like any other.
  if (row.state === 'lost' && !(await reopenXSwap(p.from, txid, p.session))) {
    if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
    throw new XSwapRefused(xswapsWritable() ? NOT_PUT_BACK : XSWAPS_NEWER)
  }
  if (storeSession() !== p.session) throw new XSwapRefused(LOCKED)
  try {
    // the signed transaction's id, as on a first try; recorded under the gate
    // too, which keeps the gate in step with this swap's own stamps
    await broadcastUtxo(client, chain, p.built, { account: 'seed', swap: true, gate: p.gate })
    return txid
  } catch (e) {
    throw ledgerRefusal(e, true) ?? e
  } finally {
    await keepRecord(p, row.ts)
  }
}

// ---------------------------------------------------------------------------
// Follow.

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** "Finished, nothing paid" is believed only of a swap this old. */
const NONE_AFTER_MS = HOUR_MS
/** The coin's data service must say "never seen" twice, this far apart, before a swap is called not found. */
const UNSEEN_CONFIRM_MS = 10 * MINUTE_MS
/**
 * A swap called not found, or finished with nothing paid, is followed until
 * a check made this long after it was recorded still says the same. Two
 * weeks is how long a Bitcoin node keeps a transaction that hasn't been
 * mined, by default, and Litecoin's and Dogecoin's defaults are no longer:
 * past it, bytes nobody sends again are not waiting anywhere.
 */
const FINAL_AFTER_MS = 14 * DAY_MS
/** How many swaps one call asks about: an unlock with many rows spreads its first checks over several calls. */
const ROWS_PER_CALL = 4
/** How soon the next call is wanted when rows are still waiting for their turn. */
const SPREAD_MS = 5_000

type Status = { state: XSwapState; outId?: string; refundId?: string }
/** One server's status answer, read: where the swap stands, "never seen" (a shape of its own), or null for no usable answer. */
type Reading = Status | 'never' | null

const isStatus = (r: Reading): r is Status => r !== null && r !== 'never'
/** The two endings a later answer may still replace: a followed row in either is asked about by another rule. */
const leavable = (row: XSwapRecord): boolean => row.state === 'lost' || row.state === 'none'
const sameStatus = (a: Status, b: Status): boolean => a.state === b.state && a.outId === b.outId && a.refundId === b.refundId

function reading(reply: Reply, row: XSwapRecord): Reading {
  if (reply.kind !== 'ok') return null
  const answer = reply.body
  try {
    const status = readStatus(answer, row)
    if (status !== null) return status
  } catch {
    // not a status, or about another transaction: no answer
    return null
  }
  // "never seen" has a shape of its own; anything else is no answer
  const observed = isObj(answer) && isObj(answer.stages) ? answer.stages.inbound_observed : undefined
  return isObj(observed) ? 'never' : null
}

/**
 * A swap's status as the servers give it, one reading each in their order
 * (the list is shorter when a later server wasn't asked).
 *
 * A server that shows the swap under way or paid out is believed alone, as
 * it always was: one such reading moves the row (moveOn takes the one
 * furthest along). "Never seen" and "finished, nothing paid" are different:
 * each can end a row, and a server that lags or lies says them easily. They
 * count only when EVERY server says so, so the next server is asked whenever
 * one of them could matter (a `sent` row half an hour old, a row an hour
 * old), and after a server that gave no usable answer. A row already called
 * not found, or finished with nothing paid, moves only on what every server
 * agrees: all are asked at once.
 *
 * A row the network has shown (seen, swapping or paying) that is an hour old
 * goes on to the next server, too, when the first says "never seen" or that
 * the swap is still under way: a first server that lags, or lies, would
 * otherwise hold the row there for as long as it answers, with the next one
 * showing it paid and never asked (audit 2026-12-16, core-4). A young swap,
 * and one still `sent`, asks the first server alone as before.
 */
async function statusOf(row: XSwapRecord, now: number): Promise<Reading[]> {
  const path = PATH.status + row.txid
  if (leavable(row)) return (await replies(path)).map((reply) => reading(reply, row))
  const age = now - row.ts
  const behind = row.state !== 'sent' && age >= NONE_AFTER_MS
  const out: Reading[] = []
  for (const server of XSWAP_SERVERS) {
    const r = reading(await getOne(server.base, path), row)
    out.push(r)
    if (r === null) continue
    if (r === 'never' ? row.state === 'sent' && age >= UTXO_TTL_MS : r.state === 'none' && age >= NONE_AFTER_MS) continue
    if (behind && (r === 'never' || !xswapFinished(r.state))) continue
    break
  }
  return out
}

/** How far along a status is, by the store's order (xswaplog.ts, "States, in order"): its four stages, then every ending. */
const STAGES: readonly XSwapState[] = ['sent', 'seen', 'swapping', 'paying']
const along = (state: XSwapState): number => (xswapFinished(state) ? STAGES.length : STAGES.indexOf(state))

/**
 * How long after one check of a row the next is due, by the row's own age:
 * a swap is watched closely while it is likely to move and then less and
 * less, so a row that never ends costs next to nothing, and one new swap
 * doesn't set the pace for every old row (it did: a three-day-old row was
 * asked about every 30 seconds for an hour after any new swap). A negative
 * age, from a clock set back, counts as zero. Infinity: not again in this
 * unlock.
 */
function paceOf(row: XSwapRecord, now: number): number {
  // called not found, or finished with nothing paid: once per unlock and every six hours
  if (leavable(row)) return 6 * HOUR_MS
  const age = Math.max(0, now - row.ts)
  if (age < HOUR_MS) return 30_000
  if (age < DAY_MS) return 5 * MINUTE_MS
  if (age < 7 * DAY_MS) return 30 * MINUTE_MS
  if (age < 30 * DAY_MS) return 6 * HOUR_MS
  return Infinity
}

/**
 * When a row is next due: at once if this unlock hasn't asked about it yet
 * (`last` undefined), and at once if it says it did at a time still to come:
 * the clock has been set back since, and waiting for it to catch up could
 * leave a new swap unwatched for as long as the clock was moved.
 */
function dueAt(row: XSwapRecord, last: number | undefined, now: number): number {
  if (last === undefined || last > now) return -Infinity
  let at = last + paceOf(row, now)
  // the confirming ask of the coin's data service comes ten minutes after the first "never seen", at any age
  if (row.state === 'sent' && row.unseenAt !== undefined) {
    const confirm = row.unseenAt + UNSEEN_CONFIRM_MS
    if (confirm > last) at = Math.min(at, confirm)
  }
  return at
}

/**
 * What one unlock remembers of its checks: when each followed row was last
 * asked about, and when a coin's data service last couldn't tell. It may be
 * forgotten at a lock, since every unlock asks about each row once anyway,
 * and it must never pass from one wallet to the next: it is kept under the
 * unlock it was made in and thrown away when another is found. What has to
 * outlast a lock is on the row itself (xswaplog.ts: unseenAt, shown, final).
 */
interface Followed {
  session: number
  asked: Map<string, number>
  unsure: Map<string, number>
}
let followed: Followed | null = null

function followedIn(session: number): Followed {
  if (followed === null || followed.session !== session) followed = { session, asked: new Map(), unsure: new Map() }
  return followed
}

type FollowDeps = { txSeen: (from: XSwapFrom, txid: string) => Promise<boolean>; now?: () => number }

/** The coin's own data service on one transaction: true (it shows it), false (never seen), null (couldn't tell). */
async function serviceSeen(deps: FollowDeps, row: XSwapRecord): Promise<boolean | null> {
  try {
    const seen = await deps.txSeen(row.from, row.txid)
    return seen === true ? true : seen === false ? false : null
  } catch {
    return null
  }
}

/**
 * A `sent` row, half an hour old, that every swap server says it has never
 * seen. That is also the honest answer for a deposit still waiting for its
 * first block (the swap network reads deposits from blocks only, and about
 * one Bitcoin block in twenty takes over half an hour), so the row is called
 * not found (`lost`) only when all of this holds:
 *
 *   - no send of this swap is under way in this window, asked here and again
 *     in the same turn as the write (updateXSwap's `unless`);
 *   - the in-flight ledger, read again from storage, holds no try of this
 *     transaction from the last half hour. Every try re-dates its entry, so
 *     this counts from the LAST try, where the row's own time is the first;
 *   - the coin's data service has said "never seen" twice, ten minutes or
 *     more apart. The first time is kept on the row (unseenAt), so a lock in
 *     between doesn't start the count again, and any other answer clears it.
 *
 * The data service is the scarce one (Dogecoin's allows about a hundred
 * requests an hour, for everything the wallet asks it), so it is asked as
 * little as that rule needs: never while the ledger still holds a recent try,
 * never again once it has shown the transaction (`shown` on the row, kept
 * across unlocks: such a row can only wait for the swap network), and ten
 * minutes after a "never seen". After "couldn't tell" it waits ten minutes on
 * the row's first day and a day after it, but that wait is the unlock's
 * memory (Followed.unsure), not the row's: it holds within one unlock, and
 * each unlock may ask once more.
 *
 * A `lost` row never comes here. Until the data service has shown its
 * deposit, moveOn asks about one at each of the row's checks while both swap
 * servers agree where the swap stands (and, two weeks on, while both still
 * say "never seen"), with no wait after "couldn't tell": a wait there would
 * keep a swap both servers call paid marked not found for up to a day.
 */
async function unseen(
  row: XSwapRecord,
  deps: FollowDeps,
  session: number,
  now: () => number,
  memory: Followed,
): Promise<XSwapRecord | null> {
  const key = swapKey(row.from, row.txid)
  if (row.shown === true || sending.has(key)) return null
  const triedLately = async (): Promise<boolean> => {
    const entry = await ledgerEntry(row.from, row.txid)
    return entry !== undefined && now() - entry.ts < UTXO_TTL_MS
  }
  if (await triedLately()) return null
  // a lock (or an erase and another wallet's unlock) during that re-read: ask nothing about this swap
  if (storeSession() !== session) return null

  const at = now()
  // a first "never seen" dated in the future (the clock was set back) counts as none
  const first = row.unseenAt === undefined || row.unseenAt > at
  if (!first && at - (row.unseenAt as number) < UNSEEN_CONFIRM_MS) return null
  const unsure = memory.unsure.get(key)
  const wait = Math.max(0, at - row.ts) < DAY_MS ? UNSEEN_CONFIRM_MS : DAY_MS
  if (unsure !== undefined && at >= unsure && at - unsure < wait) return null

  const seen = await serviceSeen(deps, row)
  if (storeSession() !== session) return null
  if (seen === null) {
    memory.unsure.set(key, now())
    if (row.unseenAt !== undefined) await updateXSwap(row.from, row.txid, { unseenAt: null }, session)
    return null
  }
  if (seen) {
    await updateXSwap(row.from, row.txid, { shown: true, unseenAt: null }, session)
    return null
  }
  if (first) {
    await updateXSwap(row.from, row.txid, { unseenAt: now() }, session)
    return null
  }
  // the data service's answer took a moment, and another window may have sent meanwhile
  if (await triedLately()) return null
  return updateXSwap(row.from, row.txid, { state: 'lost' }, session, { unless: () => sending.has(key) })
}

/**
 * Move one row on from its readings. Resolves the row as it now stands when
 * something was written (a note alone counts), null when nothing was.
 */
async function moveOn(
  row: XSwapRecord,
  readings: Reading[],
  deps: FollowDeps,
  session: number,
  now: () => number,
  memory: Followed,
): Promise<XSwapRecord | null> {
  const age = now() - row.ts
  const every = readings.length === XSWAP_SERVERS.length
  const statuses = readings.filter(isStatus)
  // what every server says, when all answered and none differs
  const agreed = every && statuses.length === readings.length && statuses.every((s) => sameStatus(s, statuses[0])) ? statuses[0] : null
  const neverSeen = every && readings.every((r) => r === 'never')

  if (row.state === 'none') {
    // Out of "finished, nothing paid" only on a payout or a refund both
    // servers show alike (the store allows no other move from here).
    if (agreed === null) return null
    if (agreed.state !== 'none') return updateXSwap(row.from, row.txid, agreed, session)
    return age >= FINAL_AFTER_MS ? updateXSwap(row.from, row.txid, { final: true }, session) : null
  }

  if (row.state === 'lost') {
    if (neverSeen) {
      // Still not found. Two weeks on, with the coin's own network saying so
      // once more, the row is settled for good and no longer asked about.
      if (!(age >= FINAL_AFTER_MS) || row.shown === true) return null
      const seen = await serviceSeen(deps, row)
      if (storeSession() !== session || seen === null) return null
      return updateXSwap(row.from, row.txid, seen ? { shown: true } : { final: true }, session)
    }
    // Out of "not found" only when both swap servers agree where the swap
    // stands AND the coin's own data service shows the deposit: a swap can't
    // have run on a transaction its own chain has never seen, so swap servers
    // that made a swap up get nowhere without it.
    if (agreed === null) return null
    if (row.shown !== true && (await serviceSeen(deps, row)) !== true) return null
    if (storeSession() !== session) return null
    const to: Status = agreed.state === 'none' && !(age >= NONE_AFTER_MS) ? { state: 'swapping' } : agreed
    return updateXSwap(row.from, row.txid, { ...to, shown: true }, session)
  }

  // An unfinished row. A server that shows the swap under way or paid out
  // moves it: the reading furthest along, the servers' order between two
  // alike. The store refuses a move back, so a server behind the row moves
  // nothing.
  let shows: Status | undefined
  for (const s of statuses) if (s.state !== 'none' && (shows === undefined || along(s.state) > along(shows.state))) shows = s
  if (shows !== undefined) return updateXSwap(row.from, row.txid, shows, session)
  if (statuses.length > 0) {
    // "Finished, nothing paid" ends a row only from every server, and only
    // for a swap an hour old. Short of that it says the network has the
    // deposit and no more: the row reads as swapping.
    const none = every && statuses.length === readings.length && age >= NONE_AFTER_MS
    return updateXSwap(row.from, row.txid, { state: none ? 'none' : 'swapping' }, session)
  }
  if (!neverSeen || row.state !== 'sent' || !(age >= UTXO_TTL_MS)) return null
  return unseen(row, deps, session, now, memory)
}

/**
 * Ask the network where the wallet's swaps stand and move their records on.
 * Resolves `changed`, the records whose state changed, as they now are, and
 * `next`: how many milliseconds until a row is due again, or null when none
 * will be in this unlock (nothing is followed, or every followed row is one
 * asked about once per unlock and has been). The caller only keeps time: it
 * calls again after `next`, whenever the list changes, and at every unlock.
 *
 * Followed rows are the unfinished ones and those called not found (`lost`)
 * or finished with nothing paid (`none`) that are not yet final: both of
 * those endings can turn out wrong, so both can still be left (moveOn).
 * Each row is paced by its own age (paceOf), each unlock asks about each row
 * once, and one call asks about ROWS_PER_CALL rows at most, those waiting
 * longest first and the newest first among them.
 *
 * `deps.txSeen` is the coin's own data service: true, false, or a throw for
 * "couldn't tell" (the caller throws for a network the wallet hides, which
 * is therefore never asked: its row waits). See `unseen` for how little it
 * is asked. One swap's failure never stops the others, and an answer that
 * didn't come changes nothing. Writes carry `session`, so an answer that
 * arrives after a lock lands nowhere. A list a newer version of the wallet
 * wrote takes no write, so nothing is asked about it.
 *
 * One swap server alone can end a row as paid or refunded with the wrong
 * word, as it always could (the destination card's own scan shows what
 * arrived). It can't call a swap not found or finished with nothing paid,
 * can't move a row out of either, can't hold a row an hour old back while
 * the other shows it further along (statusOf), and nothing here writes to
 * the in-flight ledger at all.
 */
export async function pollXSwaps(
  deps: FollowDeps,
  session: number,
): Promise<{ changed: XSwapRecord[]; next: number | null }> {
  const now = deps.now ?? Date.now
  const changed: XSwapRecord[] = []
  if (storeSession() !== session) return { changed, next: null }
  await syncXSwaps()
  if (storeSession() !== session || !xswapsWritable()) return { changed, next: null }
  const memory = followedIn(session)
  const keyOf = (row: XSwapRecord): string => swapKey(row.from, row.txid)

  const started = now()
  const due = followedXSwaps()
    .filter((row) => dueAt(row, memory.asked.get(keyOf(row)), started) <= started)
    // Longest waiting first, so that many young rows can't keep an old one
    // from its turn; rows not yet asked about in this unlock come before all
    // others, in the list's own order, which is newest first.
    .sort((a, b) => (memory.asked.get(keyOf(a)) ?? -Infinity) - (memory.asked.get(keyOf(b)) ?? -Infinity))
    .slice(0, ROWS_PER_CALL)
  for (const row of due) memory.asked.set(keyOf(row), started)
  // the swap servers are asked about these rows side by side: one that never answers holds up nobody else
  const readings = await Promise.all(due.map((row) => statusOf(row, started)))

  for (const [i, row] of due.entries()) {
    if (storeSession() !== session) break
    try {
      const after = await moveOn(row, readings[i], deps, session, now, memory)
      if (after !== null && after.state !== row.state) changed.push(after)
    } catch {
      // this swap's answer couldn't be used: its next check asks again
    }
  }

  if (storeSession() !== session) return { changed, next: null }
  const ended = now()
  let soonest = Infinity
  for (const row of followedXSwaps()) soonest = Math.min(soonest, dueAt(row, memory.asked.get(keyOf(row)), ended))
  return { changed, next: soonest === Infinity ? null : Math.max(SPREAD_MS, soonest - ended) }
}
