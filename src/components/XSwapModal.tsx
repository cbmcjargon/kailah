// The swap screen: Bitcoin, Dogecoin or Litecoin into another coin this wallet
// holds, through the swap network (lib/xswap.ts). This is the ONE file that
// value-imports that module; the dashboard reaches the screen through lazy(),
// so the module, and the transaction builder with it, load only when a swap
// is opened (CLAUDE.md, "First load is code-split").
//
// Steps, one union as in SendModal and SolSwapModal:
//   form           which coin and how much; a live quote, held to the wallet's rules
//   preparing      the in-flight check, the fee name's record (before the scan, which
//                  costs the coin's data service), a fresh scan, then every check of
//                  prepareXSwap
//   prepare-error  what stopped it, in the words of the module that stopped it
//   review         what was signed, with both addresses in full
//   broadcasting   record, then send (sendXSwap)
//   failed         refused outright (nothing sent); unclear (Retry, same bytes);
//                  or stopped by the wallet before this try went out (a new
//                  review is the way on, never Retry)
//   progress       where the swap stands, read live from its record
//
// What this screen holds to:
//   - A swap pays one of the wallet's OWN addresses, handed in by the dashboard
//     for the networks it shows. There is no address field here, no contact
//     picker and nothing to save as a contact. A network the wallet shows
//     whose engine hasn't loaded (or couldn't) has no address yet: the form
//     says so, and sends the user to Settings only for one Settings hides.
//   - A quote is advice. The form holds every quote to checkQuote and
//     checkPrices, so a refusal (the cap, the least amount, the cost limits, a
//     missing price) shows before Continue. prepareXSwap asks again, with fresh
//     prices and both servers, and decides.
//   - What the swap module, the builder and the broadcast say is shown as they
//     say it. This screen adds no "nothing was sent" of its own: only they know.
//   - Retry after an unclear failure hands sendXSwap the SAME prepared swap: the
//     same signed bytes, which can't pay twice. Once a send has gone out
//     cleanly it is never called again for that swap.
//   - A swap's change returns to the address it was sent from, which is also
//     where the swap network would return the coins. So the review says that,
//     and never the send form's line about where change goes.
//   - A review runs out XSWAP_REVIEW_MAX_AGE_MS after the wallet began
//     preparing it (PreparedXSwap.goodUntil): the swap network's address moves
//     on and a quote goes stale. Part of that minute is spent preparing, so
//     the review counts down the time really left and never names a figure of
//     its own. At zero Confirm is disabled; a press that beats the count, and
//     Back from a review that has run out, go back to the form with a note and
//     a fresh quote.
//   - A screen reader hears that time: the review takes the focus when it
//     arrives, a live region beside the countdown says three things of it,
//     each once (reviewSays), and at zero the focus moves to Back. Preparing
//     and sending are status regions. On the form, one live region says the
//     verdict once each time it changes kind (nextFormSaid), Continue names
//     what keeps it off, and the rate warning is no alert there: the form's
//     quote refreshes, and an alert would be spoken again at every change.
// Words: "swap network" (named once, in the notice) and "Kailah fee". The
// screen never uses the technical words for the note a swap carries or for
// the address it pays.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { AccountKeys, AccountState, ChainConfig, FeeOption } from '../lib/types'
import type { ChunkEngine } from '../lib/netprefs'
import type { Pending } from '../lib/pending'
import type { PreparedXSwap, QuoteView, XSwapFee, XSwapMarket } from '../lib/xswap'
import type { XSwapAsset, XSwapFrom } from '../lib/xswapcfg'
import { getClient } from '../lib/api'
import { scanAccount } from '../lib/scanner'
import { formatCoin, formatUsd, readTypedAmount } from '../lib/format'
import { ENGINE_NETWORKS } from '../lib/netprefs'
import { agoText, EarlierSendLanded, ledgerGate, utxoInFlightBlock, type LedgerGate } from '../lib/pending'
import { storeSession } from '../lib/securestore'
import { UtxoBroadcastError } from '../lib/utxosend'
import {
  checkPrices,
  checkQuote,
  prepareXSwap,
  sendXSwap,
  xswapMarket,
  xswapNameCheck,
  xswapQuote,
  xswapReviewAge,
  XSWAP_WHY,
} from '../lib/xswap'
import { isXSwapFrom, xswapAsset, xswapFee, XSWAP_FEE_BPS, XSWAP_REVIEW_MAX_AGE_MS } from '../lib/xswapcfg'
import Modal from './Modal'
import CopyButton from './CopyButton'
import PrepareError from './PrepareError'
import XSwapStatus from './XSwapStatus'
import { IconBack, IconWarning, Spinner } from './Icons'
import { coinsToUsd, errMessage } from './ui'
import { useXSwap } from './useXSwaps'
import { inFlightName, landedAfter, xswapCloseLine } from './xswapwords'

interface XSwapModalProps {
  chain: ChainConfig
  /** this coin's seed account: a swap is signed here, never on a device */
  account: AccountKeys
  /** last successful scan; the swap scans again on Continue for freshness */
  accountState: AccountState | null
  /** the wallet's own prices by symbol: advice for the form (prepareXSwap asks for fresh ones) */
  prices: Record<string, number>
  /** the wallet's own address on each real network it shows, by network id; the only places a swap can pay */
  ownAddresses: Partial<Record<string, string>>
  /**
   * the real networks the wallet shows (Settings › Networks shown), by id,
   * whether or not it holds their address yet: with `engines`, this tells a
   * network the user hid from one whose engine hasn't loaded
   */
  shownNetworks: readonly string[]
  /** where each engine's chunk stands: a network it serves has no address here until it has loaded */
  engines: XSwapEngines
  onClose: () => void
  /** called once the swap's payment is accepted, so the dashboard can re-scan */
  onSent: () => void
}

type Step =
  | { kind: 'form' }
  | { kind: 'preparing' }
  | { kind: 'prepare-error'; message: string; landed?: Pending }
  | { kind: 'review'; prepared: PreparedXSwap }
  | { kind: 'broadcasting'; prepared: PreparedXSwap }
  /**
   * `definite`: the network refused the first try, so nothing was sent.
   * `retry`: no clear answer, so the same bytes may be sent again. Neither:
   * the wallet stopped before this try went out. `earlier`: a try before
   * this one had no clear answer, so it may still have gone through.
   */
  | { kind: 'failed'; prepared: PreparedXSwap; message: string; definite: boolean; retry: boolean; earlier: boolean }
  | { kind: 'progress'; prepared: PreparedXSwap; txid: string }

/** An engine chunk the dashboard loads (the 0x networks, Solana, TRON): loaded, still loading, or failed to load. */
export type EngineLoad = 'loaded' | 'loading' | 'failed'
export type XSwapEngines = Readonly<Record<ChunkEngine, EngineLoad>>

/** Which coins the swap network can pay out right now: asked when the screen opens. */
type Market = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; market: XSwapMarket }

/** A quote on the form, with the question it answers. */
interface FormQuote {
  toId: string
  amount: bigint
  view: QuoteView
  /** when it arrived, ms */
  at: number
}

/** Kailah's fee as the form's reads state it: the wallet's own constants (xswapcfg.ts) and nothing else. */
const FEE: XSwapFee = xswapFee()

/**
 * The form's quote is asked again this often while the form is open and the
 * page visible, so the figures stay current while the user decides. A refresh
 * keeps the quote on screen until the new one lands; one that fails leaves it
 * there, unless it is older than QUOTE_STALE_MS.
 */
const QUOTE_REFRESH_MS = 20_000
const QUOTE_STALE_MS = 50_000

/** Confirm sends a review only while it has this long left; the module refuses one past XSWAP_REVIEW_MAX_AGE_MS. */
const REVIEW_MARGIN_MS = 3_000

/**
 * How long Confirm will still send this review, in ms: until REVIEW_MARGIN_MS
 * before it runs out (`goodUntil`), so a press is never raced by the module's
 * own refusal. Zero once that has passed, and zero for a review the clock
 * puts before its own start or past the module's limit: the clock was moved
 * since, the module refuses such a review, and so must the screen.
 */
export function reviewLeftMs(prepared: Pick<PreparedXSwap, 'at' | 'goodUntil'>, now: number): number {
  if (!(xswapReviewAge(prepared, now) <= XSWAP_REVIEW_MAX_AGE_MS)) return 0
  return Math.max(0, prepared.goodUntil - REVIEW_MARGIN_MS - now)
}

/** What the review says once it has run out: on screen, and once in its live region. */
const REVIEW_RAN_OUT = 'This review has run out, because swap prices move. Go back for a fresh quote.'

/** The review's live region says once that time is short when this much is left. */
const REVIEW_WARN_MS = 15_000

/** The words that announce a review stay in its live region this long, then go, so no old figure stays there. */
const REVIEW_SAID_MS = 5_000

/**
 * What the review's live region holds with `left` ms to go (reviewLeftMs),
 * for a review that arrived with `arrival` seconds: three announcements,
 * each said once, and nothing between them. A screen reader speaks the
 * region each time its words change, and the line beside it that counts
 * every second is never spoken (role timer), so a review that runs out does
 * not do so unheard (audit 2026-12-16, screens-3). In order: the review has
 * arrived, with its seconds, for REVIEW_SAID_MS; then nothing; then, under
 * REVIEW_WARN_MS, that time is short; then that it has run out.
 */
export function reviewSays(left: number, arrival: number): string {
  if (left === 0) return REVIEW_RAN_OUT
  if (left < REVIEW_WARN_MS) return `Less than ${REVIEW_WARN_MS / 1000} seconds are left to confirm this swap.`
  if (left > arrival * 1000 - REVIEW_SAID_MS) return `The review is ready. It can be confirmed for another ${arrival} seconds.`
  return ''
}

/**
 * The review's time left, counted down in whole seconds. It keeps its own
 * clock, so a second passing re-renders this one line and not the review
 * around it; the review is told once, when the time has run out, and
 * disables Confirm. The seconds are rounded up, so the line never reads zero
 * while Confirm still works. Beside the line, a live region of its own says
 * what a screen reader should hear of the time (reviewSays): it is in the
 * page, empty, before it is given words, since words that arrive with the
 * region itself may not be spoken.
 */
export function ReviewCountdown({
  prepared,
  onRunOut,
}: {
  prepared: Pick<PreparedXSwap, 'at' | 'goodUntil'>
  onRunOut: () => void
}) {
  const [left, setLeft] = useState(() => reviewLeftMs(prepared, Date.now()))
  // the seconds the review arrived with, as its first announcement gives them
  const [arrival] = useState(() => Math.ceil(left / 1000))
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => setSpeaking(true), [])
  const onRunOutRef = useRef(onRunOut)
  onRunOutRef.current = onRunOut
  useEffect(() => {
    let timer: number | null = null
    const tick = (): void => {
      const ms = reviewLeftMs(prepared, Date.now())
      setLeft(ms)
      if (ms === 0) {
        timer = null
        onRunOutRef.current()
        return
      }
      // wake when the number on screen is next due to change
      timer = window.setTimeout(tick, ms % 1000 === 0 ? 1000 : ms % 1000)
    }
    tick()
    return () => {
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [prepared])
  return (
    <>
      {left > 0 ? (
        <p className="text-tertiary tnum" role="timer">
          This review is good for another {Math.ceil(left / 1000)} s.
        </p>
      ) : (
        <p className="text-tertiary">{REVIEW_RAN_OUT}</p>
      )}
      <p className="visually-hidden" role="status" aria-live="polite">
        {speaking ? reviewSays(left, arrival) : ''}
      </p>
    </>
  )
}

/**
 * The form's quote is asked again every 20 seconds, and each answer differs
 * by a hair. The form's "I've seen the difference" stays ticked while the
 * difference is no more than this much worse than the one that was ticked
 * (basis points: half a percentage point); past that the form asks again.
 * The review's own tick is for exactly the swap it shows.
 */
const ACK_SLACK_BPS = 50

/**
 * What the form's live region holds: the kind of verdict it last spoke of
 * ('' for none; for a refusal or an error, which one: its words with their
 * figures left out), and its words.
 */
export interface FormSaid {
  kind: string
  text: string
}

const NOTHING_SAID: FormSaid = { kind: '', text: '' }

/** A refusal's or an error's words without their figures, which a refresh or a price can move. */
const withoutFigures = (text: string): string => text.replace(/\d[\d.,]*/g, '#')

/**
 * The form's verdict as its live region says it: a kind, and its words. A
 * quote is said without its figures, which move at every refresh; a
 * refusal or an error in the swap module's own words. Nothing while a quote
 * is asked for, or before there is one.
 */
export function formVerdictSaid(a: {
  loading: boolean
  error: string | null
  refused: string | null
  ok: boolean
  warn: boolean
}): FormSaid {
  if (a.loading) return NOTHING_SAID
  if (a.error !== null) return { kind: `error: ${withoutFigures(a.error)}`, text: a.error }
  if (a.refused !== null) return { kind: `refused: ${withoutFigures(a.refused)}`, text: a.refused }
  if (!a.ok) return NOTHING_SAID
  return a.warn
    ? { kind: 'warn', text: 'A quote is ready, with a warning about its rate. Read the warning, and tick its box to go on.' }
    : { kind: 'ready', text: 'A quote is ready. Its figures are under You receive.' }
}

/**
 * The form's live region's next words, given the verdict now (audit
 * 2026-12-16, screens-6). A verdict of a new kind is said: a quote, a quote
 * with the rate warning, or another refusal or error. The same kind is not
 * said again, and when only its figures moved (a refusal's sum after a
 * refresh) the old words leave the region unsaid, so nothing out of date
 * stays there for a screen reader to find. Nothing (an edit, a quote being
 * asked for) empties it, so the next verdict is said even when it is of the
 * same kind as the last.
 */
export function nextFormSaid(prev: FormSaid, now: FormSaid): FormSaid {
  if (now.kind !== prev.kind) return now
  if (now.text !== prev.text && prev.text !== '') return { kind: prev.kind, text: '' }
  return prev
}

/** On the form and on the review, word for word; the figure comes from the constant. */
const FEE_SENTENCE = `Includes a ${XSWAP_FEE_BPS / 100}% Kailah fee, collected by the swap network.`

/** The review's notice, the owner's words, kept as one paragraph. */
const NOTICE =
  'This swap goes through THORChain, a separate network that Kailah does not run. Your coins leave this wallet when you send. The network pays you on the other chain, usually within a few minutes. If it cannot finish, it returns your coins, less network fees. If the network stops, your coins can wait there until it starts again: in May 2026 it was robbed of about $10.7M and stopped for over five weeks.'

/** A plain number of the coin, for the "type it like this" hint: an amount a swap could be. */
const EXAMPLE: Readonly<Record<XSwapFrom, string>> = { btc: '0.002', doge: '500', ltc: '1.5' }

/**
 * Why several coins at once are left out, by the swap network's reason; one
 * coin alone gets the module's own sentence. "Them" is the coins, so these
 * go by how many coins there are.
 */
const WHY_SEVERAL: Readonly<Record<string, string>> = {
  [XSWAP_WHY.paused]: 'The swap network has paused them for now.',
  [XSWAP_WHY.notTraded]: "The swap network isn't trading them right now.",
  [XSWAP_WHY.noFit]: "These coins can't be swapped to from this wallet right now.",
}

/**
 * A coin the swap module left out because the wallet holds no address on its
 * network. That is the user's choice only for a network they hid (`hidden`).
 * A network the wallet shows has no address while its engine is still
 * loading (`loading`), or after the engine failed to load (`failed`).
 * `asking`: the address arrived after the list was asked for, so the list is
 * asked for again and nothing is said of the coin meanwhile. If that answer
 * doesn't come, the list it would have replaced is not kept (listOutdated):
 * the screen shows why the list couldn't be had, with Try again.
 */
type NoAddress = 'hidden' | 'loading' | 'failed' | 'asking'

/**
 * The wallet's own reasons for a coin with no address: for one network, then
 * for several. These speak of networks, so they go by how many networks the
 * coins are on, not how many coins: TRX and USDT on TRON are one network.
 * `hidden` speaks of the setting, never of what the dashboard shows: a
 * Ledger account still shows on a network Settings hides, and a swap never
 * pays one, so its coins are left out all the same.
 */
const NO_ADDRESS_LINE: Readonly<Record<'loading' | 'failed' | 'hidden', readonly [string, string]>> = {
  loading: ['The wallet is still loading that network.', 'The wallet is still loading their networks.'],
  failed: [
    "The wallet couldn't load that network. Reload the page.",
    "The wallet couldn't load their networks. Reload the page.",
  ],
  hidden: [
    'That network is hidden in Settings, under Networks shown; show it there to swap to its coins.',
    'Their networks are hidden in Settings, under Networks shown; show them there to swap to their coins.',
  ],
}

function noAddress(
  network: string,
  shown: readonly string[],
  engines: XSwapEngines,
  own: Partial<Record<string, string>>,
): NoAddress {
  if (!shown.includes(network)) return 'hidden'
  const engine = (Object.keys(ENGINE_NETWORKS) as ChunkEngine[]).find((e) => ENGINE_NETWORKS[e].real.includes(network))
  if (engine !== undefined && engines[engine] === 'failed') return 'failed'
  return own[network] === undefined ? 'loading' : 'asking'
}

/**
 * One calm line for each reason a coin is left out of the list, the coins
 * that share a reason named together. `shown`, `engines` and `own` are what
 * the dashboard handed in (shownNetworks, engines, ownAddresses): they tell
 * a network the user hid from one the wallet hasn't loaded.
 */
export function leftOut(
  market: XSwapMarket,
  shown: readonly string[],
  engines: XSwapEngines,
  own: Partial<Record<string, string>>,
): string[] {
  // by reason: the swap network's own sentence, or the wallet's own word for a coin with no address
  const groups = new Map<string, { name: string; network: string }[]>()
  for (const o of market.offered) {
    if (o.reason === undefined) continue
    const asset = xswapAsset(o.id)
    if (asset === undefined) continue
    const key = o.reason === XSWAP_WHY.notShown ? noAddress(asset.network, shown, engines, own) : o.reason
    if (key === 'asking') continue
    groups.set(key, [...(groups.get(key) ?? []), { name: asset.name, network: asset.network }])
  }
  // what the swap network says comes first, then what the wallet hasn't
  // loaded; what Settings hides is the user's own choice, and last
  const rank = (key: string): number => (key === 'hidden' ? 2 : key === 'loading' || key === 'failed' ? 1 : 0)
  return [...groups]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, coins]) => {
      // true of every coin at once: naming them all says nothing more
      if (key === XSWAP_WHY.sourcePaused || key === XSWAP_WHY.off) return key
      const names = coins.map((c) => c.name).join(', ')
      if (key === 'loading' || key === 'failed' || key === 'hidden') {
        const networks = new Set(coins.map((c) => c.network)).size
        return `Not listed: ${names}. ${NO_ADDRESS_LINE[key][networks === 1 ? 0 : 1]}`
      }
      return `Not available right now: ${names}. ${coins.length === 1 ? key : (WHY_SEVERAL[key] ?? key)}`
    })
}

/**
 * Whether `market` left a coin out for want of an address the wallet holds
 * now (`own`): the list was asked for before that address arrived. leftOut
 * says nothing of such a coin (`asking`) while a fresh list is on its way, so
 * when that fresh list can't be had this one is not kept on screen: it would
 * leave the coin out with no word and no way to ask again.
 */
export function listOutdated(market: XSwapMarket, own: Partial<Record<string, string>>): boolean {
  return market.offered.some((o) => {
    if (o.reason !== XSWAP_WHY.notShown) return false
    const network = xswapAsset(o.id)?.network
    return network !== undefined && own[network] !== undefined
  })
}

/** An amount in the swap network's units: 1e8 to the coin whatever the coin, USDT included. */
const units8 = (v: bigint): string => formatCoin(v, 8)

/** Micro-dollars in words, for display alone. */
const usd = (micro: bigint): string => formatUsd(Number(micro) / 1e6)

/** Basis points as a percent, for display alone: 83 is "0.83". */
const percent = (bps: number): string => String(bps / 100)

/** The swap network's own time estimate in whole minutes, or null when it gave none. */
function minutesText(seconds: number): string | null {
  if (!(seconds > 0)) return null
  const n = Math.max(1, Math.round(seconds / 60))
  return n === 1 ? '1 minute' : `${n} minutes`
}

/** The wallet's own fastest fee estimate, per byte; 0n when the list is empty (the swap module refuses that). */
const fastest = (options: FeeOption[]): bigint => options.reduce((best, o) => (o.rate > best ? o.rate : best), 0n)

export default function XSwapModal(props: XSwapModalProps) {
  // Bitcoin, Dogecoin and Litecoin start a swap, and the dashboard offers it nowhere else
  if (!isXSwapFrom(props.chain.id)) {
    return (
      <Modal title="Swap" onClose={props.onClose}>
        <div className="stack">
          <p className="text-secondary">Swaps aren&rsquo;t available from this network.</p>
          <button type="button" className="btn btn-secondary" onClick={props.onClose}>
            Close
          </button>
        </div>
      </Modal>
    )
  }
  return <XSwapScreen {...props} from={props.chain.id} />
}

function XSwapScreen({
  chain,
  from,
  account,
  accountState,
  prices,
  ownAddresses,
  shownNetworks,
  engines,
  onClose,
  onSent,
}: XSwapModalProps & { from: XSwapFrom }) {
  const [step, setStep] = useState<Step>({ kind: 'form' })
  const [market, setMarket] = useState<Market>({ kind: 'loading' })
  const [marketReload, setMarketReload] = useState(0)
  const [toId, setToId] = useState('')
  const [amountStr, setAmountStr] = useState('')
  const [quote, setQuote] = useState<FormQuote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const quoteSeqRef = useRef(0)
  // bumped to ask for a fresh quote: after a refusal, a failure or an expired review
  const [requote, setRequote] = useState(0)
  // the review outlived its minute and was sent back for a fresh quote
  const [expiredNote, setExpiredNote] = useState(false)
  // the prepared swap whose time ran out while its review was on screen: that object and no other
  const [ranOut, setRanOut] = useState<PreparedXSwap | null>(null)

  const client = useMemo(() => getClient(chain), [chain])

  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  // ---- what can be swapped to ----------------------------------------------
  // The dashboard hands in a new object on every render; what the wallet holds
  // changes only when an address does, so that is what the question hangs on.
  const ownRef = useRef(ownAddresses)
  ownRef.current = ownAddresses
  const haveKey = Object.keys(ownAddresses)
    .sort()
    .map((id) => `${id}=${ownAddresses[id] ?? ''}`)
    .join('|')
  useEffect(() => {
    let alive = true
    xswapMarket(from, ownRef.current, FEE)
      .then((answer) => {
        if (alive) setMarket({ kind: 'ready', market: answer })
      })
      .catch((e: unknown) => {
        if (!alive) return
        // A list already on screen stays (prepareXSwap checks every coin again
        // anyway), unless it was asked for before an address the wallet now
        // holds: that one goes, and the error shows with Try again. The coin
        // and the amount typed are the screen's own state, and stay.
        const own = ownRef.current
        setMarket((prev) =>
          prev.kind === 'ready' && !listOutdated(prev.market, own) ? prev : { kind: 'error', message: errMessage(e) },
        )
      })
    return () => {
      alive = false
    }
  }, [from, haveKey, marketReload])

  const offered = useMemo<XSwapAsset[]>(() => {
    if (market.kind !== 'ready') return []
    return market.market.offered.flatMap((o) => {
      const asset = o.reason === undefined ? xswapAsset(o.id) : undefined
      return asset === undefined ? [] : [asset]
    })
  }, [market])
  // Why the others are left out. The networks shown and where each engine
  // stands come in as new values on every render, so the lines hang on what
  // they say; the addresses, on haveKey, as the question does.
  const shownKey = shownNetworks.join('|')
  const { evm: evmLoad, sol: solLoad, tron: tronLoad } = engines
  const whyNot = useMemo(
    () =>
      market.kind === 'ready'
        ? leftOut(market.market, shownKey.split('|'), { evm: evmLoad, sol: solLoad, tron: tronLoad }, ownRef.current)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [market, haveKey, shownKey, evmLoad, solLoad, tronLoad],
  )
  // The user picks the coin: none is chosen for them, and one that stops
  // being offered is un-chosen rather than swapped for another.
  const to = offered.find((a) => a.id === toId)

  // ---- form validation -----------------------------------------------------
  const fmt = (v: bigint) => `${formatCoin(v, chain.decimals)} ${chain.ticker}`
  const price = chain.priceSymbol !== undefined ? prices[chain.priceSymbol] : undefined

  // A swap spends CONFIRMED coins only, so that is what "Available" counts,
  // the way the builder does. A card restored from its last snapshot, or a
  // scan that couldn't read every coin, has no full coin list (statecache.ts):
  // the confirmed balance stands in then, nothing is refused on it, and the
  // fresh scan on Continue has the last word.
  const coinsKnown = accountState !== null && accountState.incomplete?.utxos !== true
  const sum = (confirmed: boolean): bigint =>
    (accountState?.utxos ?? []).filter((u) => (u.confirmed !== false) === confirmed).reduce((acc, u) => acc + u.value, 0n)
  const positive = (v: bigint): bigint => (v > 0n ? v : 0n)
  const available =
    accountState === null ? null : coinsKnown ? sum(true) : positive(accountState.balance.confirmed)
  const confirming =
    accountState === null ? 0n : coinsKnown ? sum(false) : positive(accountState.balance.unconfirmed)

  const typed = readTypedAmount(amountStr, chain.decimals, chain.ticker, EXAMPLE[from])
  const parsedAmount = typed.amount
  let amountError = typed.error
  const overAvailable = coinsKnown && parsedAmount !== null && available !== null && parsedAmount > available
  if (overAvailable && amountError === null) {
    amountError =
      confirming > 0n
        ? `Only ${fmt(available ?? 0n)} is confirmed so far. Coins that are still confirming can't be swapped yet.`
        : `You only have ${fmt(available ?? 0n)}`
  }
  const usdHint = parsedAmount !== null && price !== undefined ? coinsToUsd(parsedAmount, chain.decimals, price) : null

  // Live quote, debounced; a sequence guard keeps stale replies from landing.
  // The sequence moves on first, so a quote still in flight for an amount or
  // a coin that was since changed can't land on the form. A refresh
  // (refreshTick, same coin and amount) keeps the shown quote until its
  // replacement lands. No address is sent with a form quote.
  const quoteKeyRef = useRef('')
  const quoteRef = useRef<FormQuote | null>(null)
  quoteRef.current = quote
  const [refreshTick, setRefreshTick] = useState(0)
  useEffect(() => {
    const seq = ++quoteSeqRef.current
    const key = `${amountStr}|${to?.id ?? ''}|${requote}|${overAvailable}`
    const isRefresh = key === quoteKeyRef.current
    quoteKeyRef.current = key
    if (!isRefresh) {
      setQuote(null)
      setQuoteError(null)
    }
    if (parsedAmount === null || to === undefined || overAvailable) {
      setQuoteLoading(false)
      return
    }
    if (!isRefresh) setQuoteLoading(true)
    const amount = parsedAmount
    const target = to
    const timer = setTimeout(
      () => {
        xswapQuote(from, target, amount, FEE, prices)
          .then((view) => {
            if (aliveRef.current && quoteSeqRef.current === seq) {
              setQuote({ toId: target.id, amount, view, at: Date.now() })
              setQuoteError(null)
              setQuoteLoading(false)
            }
          })
          .catch((e: unknown) => {
            if (!aliveRef.current || quoteSeqRef.current !== seq) return
            const shown = quoteRef.current
            if (isRefresh && shown !== null && Date.now() - shown.at < QUOTE_STALE_MS) return
            setQuote(null)
            setQuoteError(errMessage(e))
            setQuoteLoading(false)
          })
      },
      isRefresh ? 0 : 600,
    )
    return () => clearTimeout(timer)
    // parsedAmount is derived from amountStr, and `to` from its id; comparing
    // those avoids re-running on unrelated renders while tracking every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amountStr, to?.id, from, requote, refreshTick, overAvailable])

  // Refresh while the form shows a quote, or the error the last ask for one
  // ended in, and the page is visible: a hidden tab or the review screen asks
  // the swap network nothing. An error is asked again on the same beat, for
  // the coin and amount it was asked for, so the form comes back by itself
  // once the network answers: with no edit it never asked again (audit
  // 2026-12-16, screens-4). An edit clears the error and asks at once.
  const hasQuote = quote !== null
  const hasQuoteError = quoteError !== null
  useEffect(() => {
    if (step.kind !== 'form' || (!hasQuote && !hasQuoteError)) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setRefreshTick((n) => n + 1)
    }, QUOTE_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [step.kind, hasQuote, hasQuoteError])

  // Every quote against the wallet's rules and its OWN prices, before
  // Continue: this is how the cap, the least amount, the cost limits and a
  // missing price reach the form, each in the module's words with its figure.
  // `refundCost` is what the swap network would keep of a return right now.
  // Judged again on every refresh (refreshTick): a quote also runs out.
  const refundCost = market.kind === 'ready' ? market.market.refundCost : null
  const verdict = useMemo(() => {
    const target = quote !== null ? xswapAsset(quote.toId) : undefined
    if (quote === null || target === undefined || refundCost === null) return null
    try {
      const { minimum, costBps } = checkQuote({
        from,
        amount: quote.amount,
        quote: quote.view,
        fee: FEE,
        outboundFee: refundCost,
        now: Date.now(),
        prices,
      })
      const priced = checkPrices({ from, to: target, amount: quote.amount, minimum, expected: quote.view.expected, prices })
      return { ok: true as const, to: target, minimum, costBps, priced }
    } catch (e) {
      return { ok: false as const, message: errMessage(e) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote, refundCost, prices, from, refreshTick])

  // The expected payout is more than 3% under what is sent, by the wallet's
  // own prices: the swap goes on only once the user has said so, on the form
  // and again on the review (the swap prepared is a new quote, so the review's
  // tick is its own and starts empty). On a small swap this is usually the
  // swap network's fixed payout fee, so the words say what it is and don't
  // cry wolf.
  //
  // The form's tick is for a coin, an amount and the difference shown then:
  // it survives the 20-second refreshes while the difference stays within
  // ACK_SLACK_BPS of it, and going back from the review keeps it.
  const [formAck, setFormAck] = useState<{ key: string; gapBps: number } | null>(null)
  // the prepared swap whose warning was ticked on the review: that object and no other
  const [reviewAck, setReviewAck] = useState<PreparedXSwap | null>(null)
  // On the form the warning is a group named by its headline, not an alert:
  // the form's quote is asked again every 20 seconds, its figures move, and
  // an alert is spoken again, whole and at once, at each change. The form's
  // live region says once that it shows (audit 2026-12-16, screens-6). The
  // review, which doesn't change, keeps it an alert.
  const rateWarning = (
    gap: { inUsdMicro: bigint; outUsdMicro: bigint; gapBps: number },
    symbol: string,
    acked: boolean,
    onAck: (on: boolean) => void,
    onForm?: { head: string; tick: string },
  ) => (
    <div className="warning-box" role={onForm === undefined ? 'alert' : 'group'} aria-labelledby={onForm?.head}>
      <IconWarning size={20} />
      <div>
        <strong id={onForm?.head}>You&rsquo;d receive about {(gap.gapBps / 100).toFixed(1)}% less than you send</strong>
        <p>
          About {usd(gap.outUsdMicro)} of {symbol} for {usd(gap.inUsdMicro)} of {chain.ticker}, by the
          wallet&rsquo;s own prices, after the swap network&rsquo;s fees and Kailah&rsquo;s. On a small swap
          most of the difference is the swap network&rsquo;s fixed fee for paying out, and a larger amount
          loses a smaller share. If the amount isn&rsquo;t small, try again in a few minutes: the rate may be
          off.
        </p>
        <label className="lookalike-ack">
          <input type="checkbox" checked={acked} onChange={(e) => onAck(e.target.checked)} />
          <span id={onForm?.tick}>I&rsquo;ve seen the difference and want to swap at this rate</span>
        </label>
      </div>
    </div>
  )
  const formAckKey = quote !== null ? `${quote.toId}:${quote.amount}` : ''
  const formGapBps = verdict !== null && verdict.ok ? verdict.priced.gapBps : null
  const formWarn = verdict !== null && verdict.ok && verdict.priced.warn
  const formAcked =
    formAck !== null && formGapBps !== null && formAck.key === formAckKey && formGapBps <= formAck.gapBps + ACK_SLACK_BPS
  const reviewWarn = step.kind === 'review' && step.prepared.prices.warn
  const reviewAcked = step.kind === 'review' && reviewAck === step.prepared
  const reviewRanOut = step.kind === 'review' && ranOut === step.prepared

  // A review takes the focus when it arrives: the Continue that was pressed
  // is gone, and focus would fall to the page, where a screen reader says
  // nothing of the review. At run-out Back takes it, the way on the review
  // then names, since Confirm can't be pressed (audit 2026-12-16, screens-3).
  const reviewTopRef = useRef<HTMLParagraphElement>(null)
  const reviewBackRef = useRef<HTMLButtonElement>(null)
  const reviewing = step.kind === 'review' ? step.prepared : null
  useEffect(() => {
    if (reviewing !== null) reviewTopRef.current?.focus()
  }, [reviewing])
  useEffect(() => {
    if (reviewRanOut) reviewBackRef.current?.focus()
  }, [reviewRanOut])

  // only the quote for what the form says now, and only one the rules accept
  const canContinue =
    to !== undefined &&
    parsedAmount !== null &&
    amountError === null &&
    quote !== null &&
    !quoteLoading &&
    quote.toId === to.id &&
    quote.amount === parsedAmount &&
    verdict !== null &&
    verdict.ok &&
    (!formWarn || formAcked)

  // For a screen reader (audit 2026-12-16, screens-6): the form's verdict,
  // said once each time it changes kind, in one live region that stays in
  // the form; and what keeps Continue off, as the visible words that say so.
  const formId = useId()
  const ids = { why: `${formId}-why`, amount: `${formId}-amount`, warn: `${formId}-warn`, tick: `${formId}-tick` }
  const verdictNow = formVerdictSaid({
    loading: quoteLoading,
    error: quoteError,
    refused: quote !== null && verdict !== null && !verdict.ok ? verdict.message : null,
    ok: quote !== null && verdict !== null && verdict.ok,
    warn: formWarn,
  })
  const [formSaid, setFormSaid] = useState<FormSaid>(NOTHING_SAID)
  useEffect(() => {
    setFormSaid((prev) => nextFormSaid(prev, verdictNow))
    // the verdict's kind and words are what it hangs on; the object is new at every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verdictNow.kind, verdictNow.text])
  const continueWhy = canContinue
    ? undefined
    : amountError !== null
      ? ids.amount
      : formWarn && !formAcked
        ? `${ids.warn} ${ids.tick}`
        : ids.why

  // ---- step transitions ----------------------------------------------------
  // what the last Continue asked for, so "Send again anyway" prepares the same swap
  const askedRef = useRef<{ to: XSwapAsset; amount: bigint } | null>(null)

  const startPrepare = (target: XSwapAsset, amount: bigint) => {
    askedRef.current = { to: target, amount }
    setExpiredNote(false)
    // The wallet's own address for this coin, read now and kept in the
    // prepared swap: a scan that lands later can't move it under the review.
    const toAddress = ownRef.current[target.network]
    if (toAddress === undefined) {
      setStep({ kind: 'prepare-error', message: XSWAP_WHY.notShown })
      return
    }
    setStep({ kind: 'preparing' })
    // the unlock this swap belongs to, taken before anything is asked
    const session = storeSession()
    // One payment in flight at a time, exactly as a send: an attempt from the
    // last half hour that the network doesn't report yet could still land
    // beside this one, and spends coins no scan can see. A swap is signed by
    // the seed account, so it waits for that account's attempts.
    // The gate comes first (pending.ts LedgerGate): a payment another window
    // records after it is one this check and the scan never saw, and the
    // swap's first try refuses on it at Confirm.
    let gate: LedgerGate | null = null
    ledgerGate('utxo', chain.id, 'seed')
      .then((g) => {
        gate = g
        return utxoInFlightBlock(chain.id, (txid) => client.txSeen(txid), 'seed')
      })
      .then((block) => {
        if (block !== null) {
          const p = block.entry
          const name = inFlightName(p, agoText(p.ts))
          if (block.reason === 'landed') {
            // a swap repeats no payment: the notice says what going on does here
            throw new EarlierSendLanded(p, `Your ${name} on ${chain.name}`, landedAfter(p, 'swap'))
          }
          throw new Error(
            block.reason === 'pending'
              ? `A ${name} may still be on its way on ${chain.name}. Wait for it to show up, or for half an hour, before swapping — sending now could pay twice.`
              : `Couldn't check whether your ${name} went through on ${chain.name}. Try again in a moment — sending without knowing could pay twice.`,
          )
        }
        // The fee name's record next, from both servers as prepare reads it:
        // a record on hold stops the swap here, before the scan below spends
        // the coin's data service (Dogecoin's allows about a hundred requests
        // an hour). Prepare reads the record again for itself.
        return xswapNameCheck(FEE)
      })
      .then(() => {
        // Always build from a FRESH scan, never a cached one (see SendModal):
        // if the scan fails we fail closed.
        return scanAccount(account, client)
      })
      .then(async (state) => {
        if (!aliveRef.current || gate === null) return
        try {
          // the wallet's own rate: Dogecoin's fixed one, else its fastest estimate
          const ownFeeRate = chain.fixedFeeRate ?? fastest(await client.getFeeOptions())
          if (!aliveRef.current) return
          const prepared = await prepareXSwap({
            chain,
            to: target,
            toAddress,
            amount,
            utxos: state.utxos,
            keyFor: (u) => account.address(u.branch, u.index),
            ownFeeRate,
            fee: xswapFee(),
            session,
            gate,
          })
          if (aliveRef.current) setStep({ kind: 'review', prepared })
        } catch (e) {
          // With some coins unreadable (a data service busy, or BlockCypher's
          // budget spent), "not enough funds" isn't true. Say what is, in the
          // send form's words for it (bug audit 2026-10-27, BM5).
          const message =
            state.incomplete?.utxos === true && /^Insufficient funds/.test(errMessage(e))
              ? "Couldn't load every coin in the wallet just now — a network data service is busy or at its hourly limit — so this swap can't be built yet. Your coins are safe; try again in a few minutes. It can take up to an hour."
              : errMessage(e)
          if (aliveRef.current) setStep({ kind: 'prepare-error', message })
        }
      })
      .catch((e: unknown) => {
        if (aliveRef.current) {
          setStep({
            kind: 'prepare-error',
            message: errMessage(e),
            landed: e instanceof EarlierSendLanded ? e.entry : undefined,
          })
        }
      })
  }

  const handleContinue = () => {
    if (!canContinue || to === undefined || parsedAmount === null) return
    startPrepare(to, parsedAmount)
  }

  // Record, then send: both inside sendXSwap, so neither waits on this screen
  // staying open. `again`: a Retry, which passes the SAME prepared swap.
  const handleSend = (prepared: PreparedXSwap, again: boolean) => {
    setStep({ kind: 'broadcasting', prepared })
    sendXSwap(prepared, client, chain)
      .then((txid) => {
        onSent()
        if (aliveRef.current) setStep({ kind: 'progress', prepared, txid })
      })
      .catch((e: unknown) => {
        if (!aliveRef.current) return
        const broadcast = e instanceof UtxoBroadcastError
        setStep({
          kind: 'failed',
          prepared,
          message: errMessage(e),
          definite: broadcast && e.definite,
          retry: broadcast && !e.definite,
          earlier: again,
        })
      })
  }

  const backForFreshQuote = () => {
    setStep({ kind: 'form' })
    setRequote((n) => n + 1)
  }

  // Confirm on the review. A review left open too long is not sent: it goes
  // back to the form with a note and a fresh quote (sendXSwap would refuse it
  // a moment later anyway; this way the user lands where they can go on).
  // The countdown disables Confirm when the time runs out; the clock is read
  // again here because a press can come before the countdown's next tick.
  const handleConfirm = (prepared: PreparedXSwap) => {
    if (reviewLeftMs(prepared, Date.now()) === 0) {
      setExpiredNote(true)
      backForFreshQuote()
      return
    }
    handleSend(prepared, false)
  }

  // Back from the review: the form's quote sat still meanwhile, so it is asked
  // again at once, and stays on screen until the new one lands. Back from a
  // review whose time has run out is the way on that its countdown names, so
  // it goes where a late Confirm goes: to a fresh quote, with the note.
  const handleReviewBack = (prepared: PreparedXSwap) => {
    if (reviewLeftMs(prepared, Date.now()) === 0) {
      setExpiredNote(true)
      backForFreshQuote()
      return
    }
    setStep({ kind: 'form' })
    setRefreshTick((n) => n + 1)
  }

  // "Send again anyway", once the user has been told an earlier payment went
  // through after all: prepare the same swap again, from the start.
  const handlePrepareAgain = () => {
    const asked = askedRef.current
    if (asked === null) backForFreshQuote()
    else startPrepare(asked.to, asked.amount)
  }

  const handleMarketRetry = () => {
    setMarket({ kind: 'loading' })
    setMarketReload((n) => n + 1)
  }

  // The swap's own record, read live: the status check moves it on while this
  // screen (or any other) is open.
  const record = useXSwap(chain.id, step.kind === 'progress' ? step.txid : '')

  const broadcasting = step.kind === 'broadcasting'
  const quoteMinutes = quote !== null ? minutesText(quote.view.seconds) : null

  return (
    <Modal title={`Swap ${chain.ticker}`} onClose={onClose} canDismiss={!broadcasting}>
      {step.kind === 'form' && market.kind === 'loading' && (
        <div className="modal-state">
          <Spinner size={28} />
          <p>Asking the swap network what it can swap to…</p>
        </div>
      )}

      {step.kind === 'form' && market.kind === 'error' && (
        <div className="stack">
          <p className="text-secondary">{market.message}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleMarketRetry}>
              Try again
            </button>
          </div>
        </div>
      )}

      {step.kind === 'form' && market.kind === 'ready' && offered.length === 0 && (
        <div className="stack">
          <p className="text-secondary">There is nothing to swap {chain.name} to right now.</p>
          {whyNot.map((line) => (
            <p key={line} className="text-tertiary">
              {line}
            </p>
          ))}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      )}

      {step.kind === 'form' && market.kind === 'ready' && offered.length > 0 && (
        <form
          className="stack"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            handleContinue()
          }}
        >
          <p className="text-secondary">
            Swap {chain.name} for another coin in this wallet. It is paid to your own address on that
            coin&rsquo;s network; the review shows the address in full.
          </p>

          <label className="field">
            <span className="field-label">Swap to</span>
            <select className="input select" value={to?.id ?? ''} onChange={(e) => setToId(e.target.value)}>
              <option value="" disabled>
                Choose a coin
              </option>
              {offered.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {whyNot.map((line) => (
              <span key={line} className="field-hint">
                {line}
              </span>
            ))}
          </label>

          <label className="field">
            <span className="field-label">You send</span>
            <div className="amount-row">
              <input
                type="text"
                inputMode="decimal"
                className={`input amount-input ${amountError !== null ? 'input-invalid' : ''}`}
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                autoComplete="off"
                placeholder={`0.0 ${chain.ticker}`}
              />
            </div>
            {amountError !== null && (
              <span className="field-hint field-hint-error" id={ids.amount}>
                {amountError}
              </span>
            )}
            {usdHint !== null && amountError === null && (
              <span className="field-hint">≈ {formatUsd(usdHint)}</span>
            )}
            {available !== null && (
              <span className="field-hint tnum">
                Available: {fmt(available)}
                {confirming > 0n && (
                  <>
                    . Another {fmt(confirming)} is still confirming, and a swap can only spend confirmed
                    coins.
                  </>
                )}
              </span>
            )}
          </label>

          <div className="field">
            <span className="field-label">You receive</span>
            {quoteLoading ? (
              <div className="field-hint" id={ids.why}>
                <Spinner size={14} /> Asking the swap network…
              </div>
            ) : quoteError !== null ? (
              <span className="field-hint field-hint-error" id={ids.why}>
                {quoteError}
              </span>
            ) : quote !== null && verdict !== null && !verdict.ok ? (
              <span className="field-hint field-hint-error" id={ids.why}>
                {verdict.message}
              </span>
            ) : quote !== null && verdict !== null && verdict.ok ? (
              <>
                <div className="balance-main tnum xswap-receive">
                  ≈ {units8(quote.view.expected)} <span className="balance-ticker">{verdict.to.symbol}</span>
                  <span className="text-tertiary xswap-receive-usd">≈ {usd(verdict.priced.outUsdMicro)}</span>
                </div>
                <span className="field-hint tnum">
                  At least {units8(verdict.minimum)} {verdict.to.symbol}. If the swap network can&rsquo;t reach that,
                  it returns your {chain.ticker}, less its fee.
                </span>
                <span className="field-hint">
                  Swap fees about {percent(verdict.costBps)}%. {FEE_SENTENCE} The {chain.name} network fee comes on
                  top; the review shows it.
                </span>
                {quoteMinutes !== null && <span className="field-hint">Usually about {quoteMinutes}.</span>}
              </>
            ) : (
              <span className="field-hint" id={ids.why}>
                {to === undefined ? 'Choose a coin and enter an amount to see a quote.' : 'Enter an amount to see a quote.'}
              </span>
            )}
          </div>
          <p className="visually-hidden" role="status" aria-live="polite">
            {formSaid.text}
          </p>

          {formWarn &&
            verdict !== null &&
            verdict.ok &&
            rateWarning(
              verdict.priced,
              verdict.to.symbol,
              formAcked,
              (on) => setFormAck(on ? { key: formAckKey, gapBps: verdict.priced.gapBps } : null),
              { head: ids.warn, tick: ids.tick },
            )}

          {expiredNote && (
            <p className="text-tertiary" role="status">
              That review had run out: a review is good for less than a minute, because swap prices move.
              Nothing was sent. Here is a fresh quote; check it and continue.
            </p>
          )}

          <button type="submit" className="btn btn-primary" disabled={!canContinue} aria-describedby={continueWhy}>
            Continue
          </button>
        </form>
      )}

      {step.kind === 'preparing' && (
        <div className="modal-state" role="status">
          <Spinner size={28} />
          <p>Preparing and checking the swap…</p>
          <p className="text-tertiary">
            The wallet scans your coins afresh, asks the swap network where it takes payments, holds a new
            quote to its own prices, and reads back the transaction it built before showing you the review.
          </p>
        </div>
      )}

      {step.kind === 'prepare-error' && (
        <PrepareError
          title="Couldn’t prepare this swap"
          message={step.message}
          landed={step.landed}
          onBack={backForFreshQuote}
          onSendAgain={handlePrepareAgain}
          againLabel="Swap anyway"
        />
      )}

      {step.kind === 'review' && (
        <div className="stack">
          <p className="text-secondary" ref={reviewTopRef} tabIndex={-1}>
            Check everything — a swap cannot be reversed once it is sent. A review runs out, because swap
            prices move; the wallet then gets a fresh quote first.
          </p>
          <dl className="review-list">
            <div className="review-row">
              <dt>You send</dt>
              <dd className="tnum">
                {fmt(step.prepared.built.amount)}
                <span className="text-tertiary"> · ≈ {usd(step.prepared.prices.inUsdMicro)}</span>
              </dd>
            </div>
            <div className="review-row">
              <dt>You receive at least</dt>
              <dd className="review-to">
                <span className="tnum">
                  {units8(step.prepared.minimum)} {step.prepared.to.symbol}
                </span>
                <span className="text-tertiary">
                  If the swap network can&rsquo;t reach that figure, it returns your {chain.ticker}, less its fee.
                </span>
              </dd>
            </div>
            <div className="review-row">
              <dt>Expected</dt>
              <dd className="tnum">
                about {units8(step.prepared.expected)} {step.prepared.to.symbol}
                <span className="text-tertiary"> · ≈ {usd(step.prepared.prices.outUsdMicro)}</span>
              </dd>
            </div>
            <div className="review-row">
              <dt>Kailah fee ({XSWAP_FEE_BPS / 100}%)</dt>
              <dd className="tnum">
                {units8(step.prepared.fees.affiliate)} {step.prepared.to.symbol}
              </dd>
            </div>
            <div className="review-row">
              <dt>Swap network fees</dt>
              <dd className="tnum">
                {units8(step.prepared.fees.outbound + step.prepared.fees.liquidity)} {step.prepared.to.symbol}
              </dd>
            </div>
            <div className="review-row">
              <dt>{chain.name} network fee</dt>
              <dd className="tnum">
                {fmt(step.prepared.built.fee)}
                <span className="text-tertiary"> · {step.prepared.built.vbytes} vB</span>
              </dd>
            </div>
            <div className="review-row">
              <dt>Swap fees</dt>
              <dd className="tnum">
                {percent(step.prepared.costBps)}%
                <span className="text-tertiary"> · the Kailah fee and the swap network fees</span>
              </dd>
            </div>
            <div className="review-row">
              <dt>Paid to</dt>
              <dd className="review-to">
                <span>{step.prepared.to.name} · your own address</span>
                <span className="mono review-addr">{step.prepared.toAddress}</span>
              </dd>
            </div>
            <div className="review-row">
              <dt>If it can&rsquo;t finish</dt>
              <dd className="review-to">
                <span>Your {chain.ticker} returns to</span>
                <span className="mono review-addr">{step.prepared.built.refundAddress}</span>
                <span className="text-tertiary">
                  (your own address), less the swap network&rsquo;s fee for sending it back: about{' '}
                  {fmt(step.prepared.refundCost)} now, more if fees rise first.
                </span>
              </dd>
            </div>
            <div className="review-row">
              <dt>Time</dt>
              <dd>
                {minutesText(step.prepared.seconds) !== null
                  ? `About ${minutesText(step.prepared.seconds)}, sometimes much longer`
                  : 'A few minutes, sometimes much longer'}
              </dd>
            </div>
          </dl>
          <p className="text-tertiary">{FEE_SENTENCE}</p>
          <p className="text-secondary xswap-notice">{NOTICE}</p>
          {step.prepared.built.change > 0n && (
            <p className="text-tertiary">
              Change of {fmt(step.prepared.built.change)} from this payment returns to the address it was sent
              from, the one shown above.
            </p>
          )}
          {reviewWarn &&
            rateWarning(step.prepared.prices, step.prepared.to.symbol, reviewAcked, (on) =>
              setReviewAck(on ? step.prepared : null),
            )}
          <ReviewCountdown prepared={step.prepared} onRunOut={() => setRanOut(step.prepared)} />
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-ghost"
              ref={reviewBackRef}
              onClick={() => handleReviewBack(step.prepared)}
            >
              <IconBack size={16} />
              Back
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={reviewRanOut || (reviewWarn && !reviewAcked)}
              onClick={() => handleConfirm(step.prepared)}
            >
              Confirm swap
            </button>
          </div>
        </div>
      )}

      {step.kind === 'broadcasting' && (
        <div className="modal-state" role="status">
          <Spinner size={28} />
          <p>Broadcasting…</p>
          <p className="text-tertiary">Don&rsquo;t close this window.</p>
        </div>
      )}

      {step.kind === 'failed' && (
        <div className="stack">
          <div className="warning-box" role="alert">
            <IconWarning size={20} />
            <div>
              <strong>
                {step.definite
                  ? 'The network refused it'
                  : step.retry
                    ? 'Broadcast failed'
                    : step.earlier
                      ? 'Couldn’t send it again'
                      : 'Couldn’t send this swap'}
              </strong>
              <p>{step.message}</p>
              {step.retry && (
                <p>
                  If the network took it before the error, the swap can still go through. Retry re-sends
                  this same transaction, which can&rsquo;t pay twice. Before any new send or swap, the wallet
                  checks whether this one went through and tells you if it did.
                </p>
              )}
              {!step.retry && step.earlier && (
                <p>
                  An earlier try may still have gone through. Before any new send or swap, the wallet checks
                  whether it did and tells you.
                </p>
              )}
            </div>
          </div>
          <div className="btn-row">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
            {step.retry ? (
              <button type="button" className="btn btn-primary" onClick={() => handleSend(step.prepared, true)}>
                Retry
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={backForFreshQuote}>
                <IconBack size={16} />
                Review again
              </button>
            )}
          </div>
        </div>
      )}

      {step.kind === 'progress' && (
        <div className="stack">
          <p className="text-secondary tnum">
            Your swap of {fmt(step.prepared.built.amount)} to {step.prepared.to.name}.
          </p>
          {record !== undefined ? (
            <XSwapStatus record={record} />
          ) : (
            <p className="text-secondary" role="status">
              Sent. Activity shows where the swap is.
            </p>
          )}
          <div className="address-block">
            <div className="mono address-full">{step.txid}</div>
            <CopyButton text={step.txid} label="Copy transaction id" withText />
          </div>
          <p className="text-secondary">{xswapCloseLine(record)}</p>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      )}
    </Modal>
  )
}
