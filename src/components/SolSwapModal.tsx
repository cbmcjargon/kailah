import { useEffect, useRef, useState } from 'react'
import type { SolChainConfig, SolKey, SolUiState } from '../lib/sol'
import {
  formatSol,
  formatSolUsdc,
  rebroadcastSol,
  SOL_REVIEW_FRESH_MS,
  SolBroadcastError,
  SolExpiredError,
  SOL_LANDED_FAILED,
  settleSolAttempt,
} from '../lib/sol'
import type { MarketGap, PreparedSwap, SwapDirection, SwapQuote } from '../lib/solswap'
import {
  broadcastSwap,
  getSwapQuote,
  MARKET_GAP_WARN_PCT,
  prepareSwap,
  routeLabels,
  swapMarketGap,
  swapMarketPrice,
  swapRate,
  SWAP_SLIPPAGE_BPS,
  SWAP_SOL_FLOOR,
  swapFeeBpsFor,
  swapSolShort,
} from '../lib/solswap'
import { evmToUsd } from '../lib/units'
import { formatTypedAmount, formatUsd, readTypedAmount } from '../lib/format'
import Modal from './Modal'
import CopyButton from './CopyButton'
import { IconBack, IconCheck, IconExternal, IconWarning, Spinner } from './Icons'
import { errMessage } from './ui'
import { EarlierSendLanded, NotSent, type Pending } from '../lib/pending'
import type { PriceStamp } from '../lib/pricestamp'
import PrepareError from './PrepareError'

interface SolSwapModalProps {
  chain: SolChainConfig
  solKey: SolKey
  state: SolUiState
  price: number | undefined
  usdcPrice: number | undefined
  /** when the price feed gave each price: the market check takes only recent ones */
  priceStamp: PriceStamp | undefined
  usdcPriceStamp: PriceStamp | undefined
  onClose: () => void
  onSwapped: () => void
  /** what this swap may credit, said before it goes out (it can land though its answer is lost) */
  onOwnCredit: (asset: string, amount: bigint) => void
}

type Step =
  | { kind: 'form' }
  | { kind: 'preparing' }
  | { kind: 'prepare-error'; message: string; landed?: Pending; title?: string }
  | { kind: 'review'; prepared: PreparedSwap; at: number }
  | { kind: 'broadcasting' }
  | { kind: 'success'; signature: string; prepared: PreparedSwap }
  | { kind: 'failed'; message: string; signature?: string; signed?: string; prepared: PreparedSwap }

/**
 * SOL kept back on a MAX swap so fees, a priority fee and a possible first
 * USDC account fit: what MAX fills in should go through. A typed amount is
 * held only to what a swap surely needs (swapSolShort).
 */
const MAX_SWAP_SOL_RESERVE = 5_000_000n

/**
 * The form's quote is fetched again this often while the form is open and
 * the page visible, so the rate shown stays current while the user decides.
 * A refresh keeps the quote on screen until the new one lands; one that
 * fails leaves it there, unless it is older than QUOTE_STALE_MS.
 */
const QUOTE_REFRESH_MS = 20_000
const QUOTE_STALE_MS = 50_000

export default function SolSwapModal({
  chain,
  solKey,
  state,
  price,
  usdcPrice,
  priceStamp,
  usdcPriceStamp,
  onClose,
  onSwapped,
  onOwnCredit,
}: SolSwapModalProps) {
  const [step, setStep] = useState<Step>({ kind: 'form' })
  const [direction, setDirection] = useState<SwapDirection>('sol-to-usdc')
  const [amountStr, setAmountStr] = useState('')
  const [quote, setQuote] = useState<SwapQuote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const quoteSeqRef = useRef(0)
  // bumped to fetch a fresh route: after a failed test run, the same quote
  // would rebuild the same failing route for up to 30 s
  const [requote, setRequote] = useState(0)
  // the reviewed quote outlived its blockhash and was fetched again (BM17)
  const [expiredNote, setExpiredNote] = useState(false)

  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  const solToUsdc = direction === 'sol-to-usdc'
  const inDecimals = solToUsdc ? 9 : chain.usdc.decimals
  const inSymbol = solToUsdc ? 'SOL' : chain.usdc.symbol
  const outSymbol = solToUsdc ? chain.usdc.symbol : 'SOL'
  const fmtIn = (v: bigint) => (solToUsdc ? formatSol(v) : formatSolUsdc(chain, v))
  const fmtOut = (v: bigint) => (solToUsdc ? formatSolUsdc(chain, v) : formatSol(v))
  // USDC that couldn't be read is not known, whatever was read before: over an
  // old 0 the form refused every amount (review 2026-12-23)
  const usdcKnown = state.usdcUnread === true ? null : state.usdcBalance
  const inBalance = solToUsdc ? state.balance : usdcKnown

  const typed = readTypedAmount(amountStr, inDecimals, inSymbol, '0.25')
  const parsedAmount = typed.amount
  let amountError = typed.error
  const overBalance =
    parsedAmount !== null && inBalance !== null && parsedAmount > inBalance
  if (overBalance && amountError === null) {
    amountError = `You only have ${fmtIn(inBalance ?? 0n)} ${inSymbol}`
  }
  // The SOL the swap itself needs, checked here: the network refused an
  // amount it couldn't cover only in simulation, in raw words (bug audit
  // 2026-10-27, BM21).
  const solShort =
    parsedAmount !== null && state.balance !== null && swapSolShort(direction, parsedAmount, state.balance)
  if (solShort && amountError === null) {
    amountError = solToUsdc
      ? `A swap needs about ${formatSol(SWAP_SOL_FLOOR)} SOL beside the amount, for the network fee and a temporary account deposit (returned in the same swap): you can swap up to about ${formatSol(
          (state.balance ?? 0n) > SWAP_SOL_FLOOR ? (state.balance ?? 0n) - SWAP_SOL_FLOOR : 0n,
        )} SOL.`
      : `A swap to SOL needs about ${formatSol(SWAP_SOL_FLOOR)} SOL on hand for the network fee and a temporary account deposit (returned in the same swap).`
  }

  // Live quote, debounced; a sequence guard keeps stale replies from landing.
  // The sequence moves on first, so a quote still in flight for an amount
  // that was since cleared or refused can't land on the form (bug audit
  // 2026-10-27, BM20). A refresh (refreshTick, same amount and direction)
  // keeps the shown quote until its replacement lands. An amount the balance
  // didn't cover, or whose SOL was short, is asked about once a balance that
  // covers it has been read: the form stood still until the amount was typed
  // again (review 2026-12-24).
  const quoteKeyRef = useRef('')
  const quoteRef = useRef<SwapQuote | null>(null)
  quoteRef.current = quote
  const [refreshTick, setRefreshTick] = useState(0)
  useEffect(() => {
    const seq = ++quoteSeqRef.current
    const key = `${amountStr}|${direction}|${requote}|${overBalance || solShort}`
    const isRefresh = key === quoteKeyRef.current
    quoteKeyRef.current = key
    if (!isRefresh) {
      setQuote(null)
      setQuoteError(null)
    }
    if (parsedAmount === null || overBalance || solShort) {
      setQuoteLoading(false)
      return
    }
    if (!isRefresh) setQuoteLoading(true)
    const timer = setTimeout(
      () => {
        getSwapQuote(chain, direction, parsedAmount, solKey.address)
          .then((q) => {
            if (aliveRef.current && quoteSeqRef.current === seq) {
              setQuote(q)
              setQuoteError(null)
              setQuoteLoading(false)
            }
          })
          .catch((e: unknown) => {
            if (!aliveRef.current || quoteSeqRef.current !== seq) return
            const shown = quoteRef.current
            if (isRefresh && shown !== null && Date.now() - shown.builtAt < QUOTE_STALE_MS) return
            setQuote(null)
            setQuoteError(errMessage(e))
            setQuoteLoading(false)
          })
      },
      isRefresh ? 0 : 600,
    )
    return () => clearTimeout(timer)
    // parsedAmount is derived from amountStr; comparing the string avoids
    // re-running on unrelated renders while still tracking every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amountStr, direction, chain, requote, refreshTick, overBalance, solShort])

  // Refresh only while the form shows a quote, or the error its last ask
  // ended in, and the page is visible: a hidden tab or the review screen asks
  // Jupiter nothing. A failed quote is asked again on the same beat, so it is
  // no dead end (audit 2026-12-16; the cross-chain form does the same).
  const hasQuote = quote !== null
  const hasQuoteError = quoteError !== null
  useEffect(() => {
    if (step.kind !== 'form' || !(hasQuote || hasQuoteError)) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setRefreshTick((n) => n + 1)
    }, QUOTE_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [step.kind, hasQuote, hasQuoteError])

  const usdHint =
    parsedAmount !== null && (solToUsdc ? price : usdcPrice) !== undefined
      ? evmToUsd(parsedAmount, inDecimals, (solToUsdc ? price : usdcPrice) ?? 0)
      : null
  // The quote against the wallet's OWN price feed. The gate proves the route
  // does what the quote says; nothing else says whether the quote itself is
  // fair, and a swap service quoting well under market would otherwise look
  // honest all the way to the review screen (audit 2026-10-26, M8). The
  // review checks again: a stale quote is rebuilt, and a failed route is
  // re-routed, after the form's check, so the route prepared can differ.
  // Only prices the feed gave in the last two minutes count: against an
  // older one the check could pass a bad quote, or flag every fair one, once
  // the market had moved. Without them both screens say the check couldn't
  // run (audit 2026-12-16, engines-6).
  const solMarket = swapMarketPrice(price, priceStamp)
  const usdcMarket = swapMarketPrice(usdcPrice, usdcPriceStamp)
  const gapOf = (d: SwapDirection, inAmount: bigint, outAmount: bigint) => {
    const gap = swapMarketGap(d, inAmount, outAmount, solMarket, usdcMarket, chain.usdc.decimals)
    return gap !== null && gap.pct > MARKET_GAP_WARN_PCT ? gap : null
  }
  const unpriced = [solMarket === undefined ? 'SOL' : null, usdcMarket === undefined ? chain.usdc.symbol : null]
    .filter((s): s is string => s !== null)
  // "a SOL price", "SOL or USDC prices"
  const unpricedText = unpriced.length === 1 ? `a ${unpriced[0]} price` : `${unpriced.join(' or ')} prices`
  const marketUnchecked = (next: 'continue' | 'confirm') =>
    unpriced.length > 0 && (
      <p className="text-tertiary" role="status">
        This quote couldn&rsquo;t be checked against the market: the wallet&rsquo;s price feed
        hasn&rsquo;t given {unpricedText} in the last two minutes. Compare the rate with another
        source before you {next}.
      </p>
    )
  const ackKey = (d: SwapDirection, inAmount: bigint, outAmount: bigint) => `${d}:${inAmount}:${outAmount}`
  // A swap's own direction names its sides — on the review and after it, the
  // form's toggle may say otherwise (BM20).
  const sides = (d: SwapDirection) => {
    const fromSol = d === 'sol-to-usdc'
    return {
      fromSol,
      inSymbol: fromSol ? 'SOL' : chain.usdc.symbol,
      outSymbol: fromSol ? chain.usdc.symbol : 'SOL',
      fmtIn: (v: bigint) => (fromSol ? formatSol(v) : formatSolUsdc(chain, v)),
      fmtOut: (v: bigint) => (fromSol ? formatSolUsdc(chain, v) : formatSol(v)),
    }
  }
  const rs = sides(
    step.kind === 'review' || step.kind === 'success' || step.kind === 'failed' ? step.prepared.direction : direction,
  )
  const outPrice = solToUsdc ? usdcPrice : price
  const outUsd =
    quote !== null && outPrice !== undefined
      ? evmToUsd(quote.outAmount, solToUsdc ? chain.usdc.decimals : 9, outPrice)
      : null
  // one acknowledgement per quote shown, so going back from the review keeps
  // the form's (each route's amounts are their own key)
  const [rateAcks, setRateAcks] = useState<ReadonlySet<string>>(() => new Set())
  const setRateAck = (key: string, on: boolean) =>
    setRateAcks((prev) => {
      const next = new Set(prev)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })
  const badRate = quote !== null ? gapOf(quote.direction, quote.inAmount, quote.outAmount) : null
  const rateAcked = quote !== null && rateAcks.has(ackKey(quote.direction, quote.inAmount, quote.outAmount))
  const reviewGap =
    step.kind === 'review' ? gapOf(step.prepared.direction, step.prepared.inAmount, step.prepared.outAmount) : null
  const reviewAcked =
    step.kind === 'review' &&
    rateAcks.has(ackKey(step.prepared.direction, step.prepared.inAmount, step.prepared.outAmount))
  // An alert on the review, which never changes; on the form, where the quote
  // refreshes every 20 s and moves its figures, a group named by its headline,
  // so a screen reader doesn't read the whole box again at every refresh.
  const rateWarning = (gap: MarketGap, acked: boolean, key: string, d: SwapDirection, onReview: boolean) => (
    <div
      className="warning-box"
      role={onReview ? 'alert' : 'group'}
      aria-label={onReview ? undefined : `This quote is ${gap.pct.toFixed(1)}% below the market price`}
    >
      <IconWarning size={20} />
      <div>
        <strong>This quote is {gap.pct.toFixed(1)}% below the market price</strong>
        <p>
          You would get about {formatUsd(gap.outUsd)} of {sides(d).outSymbol} for {formatUsd(gap.inUsd)} of{' '}
          {sides(d).inSymbol}, by the wallet&rsquo;s own price feed. A route can lag the market for a
          moment, but a gap this size usually means the quote is wrong. Try again in a minute
          before accepting it.
        </p>
        <label className="lookalike-ack">
          <input
            type="checkbox"
            checked={acked}
            onChange={(e) => setRateAck(key, e.target.checked)}
          />
          <span>I understand I&rsquo;d be swapping below the market price</span>
        </label>
      </div>
    </div>
  )

  const handleMax = () => {
    if (inBalance === null) return
    const max = solToUsdc
      ? inBalance > MAX_SWAP_SOL_RESERVE
        ? inBalance - MAX_SWAP_SOL_RESERVE
        : 0n
      : inBalance
    setAmountStr(formatTypedAmount(max, inDecimals))
  }

  const handleContinue = () => {
    // only the quote for what the form says now (BM20)
    if (quote === null || quote.direction !== direction || quote.inAmount !== parsedAmount) return
    setExpiredNote(false)
    setStep({ kind: 'preparing' })
    prepareSwap(chain, solKey.address, quote)
      .then((prepared) => {
        if (aliveRef.current) setStep({ kind: 'review', prepared, at: Date.now() })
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

  const handleBroadcast = (prepared: PreparedSwap) => {
    setStep({ kind: 'broadcasting' })
    onOwnCredit(prepared.direction === 'sol-to-usdc' ? chain.usdc.symbol : 'SOL', prepared.outAmount)
    broadcastSwap(solKey, prepared)
      .then((signature) => {
        onSwapped()
        if (aliveRef.current) setStep({ kind: 'success', signature, prepared })
      })
      .catch((e: unknown) => {
        if (!aliveRef.current) return
        if (e instanceof NotSent) {
          // refused before anything went out (storage wouldn't keep its
          // record, say), its record taken back: back to the form for a
          // fresh quote. Never the failed screen, which is for a swap that
          // may have gone out (audit 2026-12-16, engines-5).
          setStep({ kind: 'prepare-error', title: 'Not sent', message: e.message })
          return
        }
        setStep({
          kind: 'failed',
          message: errMessage(e),
          prepared,
          ...(e instanceof SolBroadcastError && { signature: e.signature, signed: e.signed }),
        })
      })
  }

  // Send the SAME signed bytes again: harmless if the first try landed, the
  // only safe retry while its blockhash is still valid (a fresh quote would
  // be a second swap).
  const handleResend = (failed: { signature?: string; signed?: string; prepared: PreparedSwap }) => {
    if (failed.signature === undefined || failed.signed === undefined) return
    const { signature, signed, prepared } = failed
    setStep({ kind: 'broadcasting' })
    rebroadcastSol(chain, signature, signed)
      .then(() => {
        onSwapped()
        if (aliveRef.current) setStep({ kind: 'success', signature, prepared })
      })
      .catch((e) => {
        if (!aliveRef.current) return
        if (e instanceof SolExpiredError) {
          setStep({ kind: 'failed', message: e.message, prepared })
        } else {
          setStep({ kind: 'failed', message: errMessage(e), prepared, signature, signed })
        }
      })
  }

  // A failed broadcast may still land for ~a minute (its blockhash stays
  // valid), and a fresh-quoted retry would be a SECOND swap, not a
  // replacement. Check whether the first attempt is on the network before
  // returning to the form.
  const [retryChecking, setRetryChecking] = useState(false)
  const handleRetryAfterFailure = (failed: { signature?: string; prepared: PreparedSwap }) => {
    if (failed.signature === undefined) {
      setStep({ kind: 'form' })
      return
    }
    const signature = failed.signature
    setRetryChecking(true)
    settleSolAttempt(chain, signature)
      .then((status) => {
        if (!aliveRef.current) return
        if (status === 'ok') {
          onSwapped()
          setStep({ kind: 'success', signature, prepared: failed.prepared })
        } else if (status === 'failed') {
          // it landed but failed there: not a success (BL25)
          onSwapped()
          setStep({ ...failed, kind: 'failed', message: SOL_LANDED_FAILED, signature: undefined, signed: undefined })
        } else {
          setStep({ kind: 'form' })
        }
      })
      .catch(() => {
        if (aliveRef.current) setStep({ kind: 'form' })
      })
      .finally(() => {
        if (aliveRef.current) setRetryChecking(false)
      })
  }

  const broadcasting = step.kind === 'broadcasting'
  const highImpact = quote !== null && quote.priceImpactPct > 1
  // "1 SOL ≈ 182.31 USDC", to the cent, Kailah's fee included
  const rateText = (d: SwapDirection, inAmount: bigint, outAmount: bigint): string | null => {
    const rate = swapRate(d, inAmount, outAmount)
    if (rate === null) return null
    const cent = 10n ** BigInt(Math.max(0, chain.usdc.decimals - 2))
    return formatSolUsdc(chain, rate - (rate % cent))
  }
  const quoteRate = quote !== null ? rateText(quote.direction, quote.inAmount, quote.outAmount) : null
  const quoteRoute = quote !== null ? routeLabels(quote.build) : []
  // Kailah's fee is a line of its own on every swap, there before any quote
  // (the review has the same row): the rate this wallet pays, none for the
  // fee wallet itself, and about how much once a quote is in.
  const feeBps = swapFeeBpsFor(chain, solKey.address)
  const feeLine =
    feeBps > 0
      ? `Includes a ${feeBps / 100}% Kailah fee, paid in USDC${
          quote !== null && quote.feeBps > 0 ? ` (≈ ${formatSolUsdc(chain, quote.estimatedFee)} USDC)` : ''
        }.`
      : 'No Kailah fee: this is the fee wallet.'

  return (
    <Modal title="Swap" onClose={onClose} canDismiss={!broadcasting}>
      {step.kind === 'form' && (
        <form
          className="stack"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            handleContinue()
          }}
        >
          <div className="field">
            <span className="field-label" id="swap-direction-label">
              Direction
            </span>
            <div className="fee-pills" role="group" aria-labelledby="swap-direction-label">
              <button
                type="button"
                aria-pressed={solToUsdc}
                className={`fee-pill ${solToUsdc ? 'is-selected' : ''}`}
                onClick={() => {
                  setDirection('sol-to-usdc')
                  setAmountStr('')
                }}
              >
                <span className="fee-pill-label">SOL → {chain.usdc.symbol}</span>
                <span className="fee-pill-eta tnum">
                  {state.balance !== null ? `${formatSol(state.balance)} SOL` : '—'}
                </span>
              </button>
              <button
                type="button"
                aria-pressed={!solToUsdc}
                className={`fee-pill ${!solToUsdc ? 'is-selected' : ''}`}
                onClick={() => {
                  setDirection('usdc-to-sol')
                  setAmountStr('')
                }}
              >
                <span className="fee-pill-label">{chain.usdc.symbol} → SOL</span>
                <span className="fee-pill-eta tnum">
                  {usdcKnown !== null ? `${formatSolUsdc(chain, usdcKnown)} ${chain.usdc.symbol}` : '—'}
                </span>
              </button>
            </div>
          </div>

          <label className="field">
            <span className="field-label">You pay</span>
            <div className="amount-row">
              <input
                type="text"
                inputMode="decimal"
                className={`input amount-input ${amountError !== null ? 'input-invalid' : ''}`}
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                autoComplete="off"
                placeholder={`0.0 ${inSymbol}`}
              />
              <button type="button" className="max-toggle" disabled={inBalance === null} onClick={handleMax}>
                MAX
              </button>
            </div>
            {amountError !== null && (
              <span className="field-hint field-hint-error">{amountError}</span>
            )}
            {usdHint !== null && amountError === null && (
              <span className="field-hint">≈ {formatUsd(usdHint)}</span>
            )}
          </label>

          <div className="field">
            <span className="field-label">You receive</span>
            {quoteLoading ? (
              <div className="field-hint">
                <Spinner size={14} /> Getting the best route…
              </div>
            ) : quoteError !== null ? (
              <span className="field-hint field-hint-error">{quoteError}</span>
            ) : quote !== null ? (
              <>
                <div className="balance-main tnum" style={{ fontSize: '1.3rem' }}>
                  ≈ {fmtOut(quote.outAmount)} <span className="balance-ticker">{outSymbol}</span>
                  {outUsd !== null && (
                    <span className="text-tertiary" style={{ fontSize: '0.85rem', marginLeft: 8 }}>
                      ≈ {formatUsd(outUsd)}
                    </span>
                  )}
                </div>
                {quoteRate !== null && (
                  <span className="field-hint tnum">
                    1 SOL ≈ {quoteRate} {chain.usdc.symbol}
                    {quoteRoute.length > 0 && <> · via {quoteRoute.join(' → ')}</>}
                  </span>
                )}
                <span className="field-hint">
                  At least {fmtOut(quote.minOutAmount)} {outSymbol} after slippage (
                  {SWAP_SLIPPAGE_BPS / 100}%). Routed by Jupiter across Solana exchanges; the quote
                  refreshes every {QUOTE_REFRESH_MS / 1000} seconds.
                </span>
              </>
            ) : (
              <span className="field-hint">Enter an amount to see a live quote.</span>
            )}
            <span className="field-hint">{feeLine}</span>
          </div>

          {highImpact && (
            <div className="warning-box" role="group" aria-label="Large price impact">
              <IconWarning size={20} />
              <div>
                <strong>Large price impact</strong>
                <p>
                  This swap moves the market price by {quote.priceImpactPct.toFixed(2)}% — you
                  get a noticeably worse rate. Consider a smaller amount.
                </p>
              </div>
            </div>
          )}

          {badRate !== null &&
            quote !== null &&
            rateWarning(badRate, rateAcked, ackKey(quote.direction, quote.inAmount, quote.outAmount), quote.direction, false)}
          {quote !== null && marketUnchecked('continue')}

          {expiredNote && (
            <p className="text-tertiary">
              The quote you reviewed expired before you confirmed it, so here is a fresh one. Check it
              and continue.
            </p>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={quote === null || quoteLoading || amountError !== null || (badRate !== null && !rateAcked)}
          >
            Continue
          </button>
        </form>
      )}

      {step.kind === 'preparing' && (
        <div className="modal-state">
          <Spinner size={28} />
          <p>Building and safety-checking the swap…</p>
          <p className="text-tertiary">
            The wallet simulates the exact transaction and signs it only if the outcome matches
            the quote.
          </p>
        </div>
      )}

      {step.kind === 'prepare-error' && (
        <PrepareError
          title={step.title ?? 'Swap not signed'}
          message={step.message}
          landed={step.landed}
          onBack={() => {
            setStep({ kind: 'form' })
            setRequote((n) => n + 1)
          }}
          onSendAgain={() => {
            // The notice stands over the form: with the quote gone meanwhile
            // (a balance read since that no longer covers the amount, say)
            // there is nothing to go on with, and the form says why. The
            // button did nothing (review 2026-12-24).
            setStep({ kind: 'form' })
            handleContinue()
          }}
        />
      )}

      {step.kind === 'review' && (
        <div className="stack">
          <p className="text-secondary">
            Verified by simulation — this is what the transaction actually does to your account.
          </p>
          <dl className="review-list">
            <div className="review-row">
              <dt>You pay</dt>
              <dd className="tnum">
                {rs.fmtIn(step.prepared.inAmount)} {rs.inSymbol}
              </dd>
            </div>
            <div className="review-row">
              <dt>You receive</dt>
              <dd className="tnum">
                {rs.fromSol
                  ? `${formatSolUsdc(chain, step.prepared.simulatedUsdcDelta)} ${rs.outSymbol}`
                  : `${formatSol(step.prepared.simulatedSolDelta)} ${rs.outSymbol}`}
              </dd>
            </div>
            <div className="review-row">
              <dt>Guaranteed minimum</dt>
              <dd className="tnum">
                {rs.fmtOut(step.prepared.minOutAmount)} {rs.outSymbol}
              </dd>
            </div>
            {rateText(step.prepared.direction, step.prepared.inAmount, step.prepared.outAmount) !== null && (
              <div className="review-row">
                <dt>Rate</dt>
                <dd className="tnum">
                  1 SOL ≈ {rateText(step.prepared.direction, step.prepared.inAmount, step.prepared.outAmount)}{' '}
                  {chain.usdc.symbol}
                </dd>
              </div>
            )}
            {step.prepared.route.length > 0 && (
              <div className="review-row">
                <dt>Route</dt>
                <dd>{step.prepared.route.join(' → ')}</dd>
              </div>
            )}
            <div className="review-row">
              <dt>
                Kailah fee
                {step.prepared.swapFeeBps > 0 ? ` (${step.prepared.swapFeeBps / 100}%)` : ''}
              </dt>
              <dd className="tnum">
                {step.prepared.swapFeeBps > 0
                  ? `${formatSolUsdc(chain, step.prepared.swapFee)} USDC`
                  : 'None (fee wallet)'}
              </dd>
            </div>
            <div className="review-row">
              <dt>Network fee</dt>
              <dd className="tnum">{formatSol(step.prepared.feeLamports)} SOL</dd>
            </div>
            {step.prepared.accountDepositLamports > 0n && (
              <div className="review-row">
                <dt className="wraps">USDC account deposit (one-time)</dt>
                <dd className="tnum">{formatSol(step.prepared.accountDepositLamports)} SOL</dd>
              </div>
            )}
          </dl>
          {step.prepared.accountDepositLamports > 0n && (
            <p className="text-tertiary">
              This is your first USDC on Solana, so the swap also opens your USDC account: a deposit
              the network requires, paid once in SOL.
            </p>
          )}
          {step.prepared.swapFeeBps > 0 && (
            <p className="text-tertiary">
              Kailah keeps {step.prepared.swapFeeBps / 100}% of each swap, paid in USDC; Jupiter
              charges no fee. The amounts above already include it.
            </p>
          )}
          <p className="text-tertiary">
            Rates move with the market; if the price shifts beyond the slippage limit before the
            transaction lands, it fails safely and nothing is exchanged.
          </p>
          {step.prepared.simplerRoute && (
            <p className="text-tertiary">
              Jupiter&rsquo;s best route was too large to fit in one Solana transaction, so this is a
              simpler route through fewer exchanges. The amounts above are for it.
            </p>
          )}
          {step.prepared.reroutedAround !== null && (
            <p className="text-tertiary">
              Jupiter&rsquo;s first route failed its test run at {step.prepared.reroutedAround}, so
              this is a fresh route around it. The amounts above are for the fresh route.
            </p>
          )}
          {reviewGap !== null &&
            rateWarning(
              reviewGap,
              reviewAcked,
              ackKey(step.prepared.direction, step.prepared.inAmount, step.prepared.outAmount),
              step.prepared.direction,
              true,
            )}
          {marketUnchecked('confirm')}
          <div className="btn-row">
            <button type="button" className="btn btn-ghost" onClick={() => setStep({ kind: 'form' })}>
              <IconBack size={16} />
              Back
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={reviewGap !== null && !reviewAcked}
              onClick={() => {
                // a review left open past its blockhash gets a fresh quote first (BM17)
                if (Date.now() - step.at > SOL_REVIEW_FRESH_MS) {
                  setExpiredNote(true)
                  setStep({ kind: 'form' })
                  setRequote((n) => n + 1)
                  return
                }
                handleBroadcast(step.prepared)
              }}
            >
              Confirm swap
            </button>
          </div>
        </div>
      )}

      {step.kind === 'broadcasting' && (
        <div className="modal-state">
          <Spinner size={28} />
          <p>Broadcasting…</p>
          <p className="text-tertiary">Don&rsquo;t close this window.</p>
        </div>
      )}

      {step.kind === 'success' && (
        <div className="stack success-body">
          <div className="success-badge">
            <IconCheck size={26} />
          </div>
          <h3 className="state-title">Swapped</h3>
          <p className="text-secondary tnum">
            {rs.fmtIn(step.prepared.inAmount)} {rs.inSymbol} → at least{' '}
            {rs.fmtOut(step.prepared.minOutAmount)} {rs.outSymbol}. Balances update once the
            transaction confirms.
          </p>
          <div className="address-block">
            <div className="mono address-full">{step.signature}</div>
            <CopyButton text={step.signature} label="Copy transaction signature" withText />
          </div>
          <a
            className="btn btn-secondary"
            href={chain.explorerTx(step.signature)}
            target="_blank"
            rel="noopener noreferrer"
          >
            View on explorer
            <IconExternal size={15} />
          </a>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      )}

      {step.kind === 'failed' && (
        <div className="stack">
          <div className="warning-box" role="alert">
            <IconWarning size={20} />
            <div>
              <strong>Swap not completed</strong>
              <p>{step.message}</p>
              {step.signed !== undefined && (
                <p>
                  If the network took it before the error, it can still go through for about a
                  minute. &ldquo;Send again&rdquo; re-sends this same transaction, which can&rsquo;t
                  execute twice. Before any new swap, the wallet checks whether this one went
                  through and tells you if it did.
                </p>
              )}
            </div>
          </div>
          <div className="btn-row">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
            <button
              type="button"
              className={step.signed !== undefined ? 'btn btn-secondary' : 'btn btn-primary'}
              disabled={retryChecking}
              onClick={() => handleRetryAfterFailure(step)}
            >
              <IconBack size={16} />
              {retryChecking ? 'Checking…' : 'Back'}
            </button>
            {step.signed !== undefined && (
              <button type="button" className="btn btn-primary" onClick={() => handleResend(step)}>
                Send again
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
