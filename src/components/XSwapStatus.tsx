// Where one cross-chain swap stands: its steps, a sentence, and how it ended.
//
// Shown by the swap screen after sending and by the transaction detail of
// the payment that started the swap. It reads nothing itself: the caller
// hands it the wallet's own record (xswaplog.ts), which the status check
// moves on while the wallet is open. Display only, like the record: the two
// ids it shows came from the swap network's status answer, so they are
// offered to look up and to copy, and nothing here is an address to pay.
//
// Light: it loads with the transaction detail, so it imports the record's
// module and the words (xswapwords.ts), never the module that calls the swap
// network.

import { shortAddress } from '../lib/format'
import type { XSwapRecord } from '../lib/xswaplog'
import CopyButton from './CopyButton'
import { IconCheck, IconExternal } from './Icons'
import {
  xswapOld,
  xswapOldNote,
  xswapOutIdText,
  xswapOutLink,
  xswapRefundIdText,
  xswapRefundLink,
  xswapStale,
  xswapStaleNote,
  xswapStatusLine,
  xswapSteps,
  xswapTracker,
} from './xswapwords'
import type { XSwapStep } from './xswapwords'

interface XSwapStatusProps {
  record: XSwapRecord
  /** this device's clock in ms, for the notes on a swap that is taking long; the moment of rendering when absent */
  now?: number
}

/** A step's mark in words, for a screen reader: the colours and the tick say it to the eye. */
const MARK_WORDS: Readonly<Record<XSwapStep['mark'], string>> = {
  done: 'done',
  now: 'in progress',
  todo: 'not yet',
  ended: 'how it ended',
}

/** One transaction id of the swap's ending: short, a link where the wallet knows an explorer for it, and a copy button. */
function IdRow({ label, id, link, copyLabel }: { label: string; id: string; link: string | null; copyLabel: string }) {
  return (
    <div className="review-row">
      <dt>{label}</dt>
      <dd className="tx-detail-cp">
        {link !== null ? (
          <a className="mono" href={link} target="_blank" rel="noopener noreferrer" title={id}>
            {shortAddress(id)}
          </a>
        ) : (
          <span className="mono" title={id}>
            {shortAddress(id)}
          </span>
        )}
        <CopyButton text={id} label={copyLabel} />
      </dd>
    </div>
  )
}

export default function XSwapStatus({ record, now }: XSwapStatusProps) {
  const steps = xswapSteps(record)
  const stale = xswapStale(record, now ?? Date.now())
  // a month on, the wallet asks about the swap only at an unlock, and says so in place of the day-old note
  const old = xswapOld(record, now ?? Date.now())
  const outId = xswapOutIdText(record)
  const refundId = xswapRefundIdText(record)

  return (
    <div className="stack xswap-status">
      <div className="tx-sub xswap-steps" role="list" aria-label="Swap progress">
        {steps.map((s) => (
          <span
            key={s.label}
            role="listitem"
            className={
              s.mark === 'now' ? 'tx-badge tx-badge-pending' : s.mark === 'todo' ? 'tx-badge xswap-step-todo' : 'tx-badge'
            }
            aria-current={s.mark === 'now' ? 'step' : undefined}
            aria-label={`${s.label}: ${MARK_WORDS[s.mark]}`}
          >
            {s.mark === 'done' && (
              <>
                <IconCheck size={11} />
                &nbsp;
              </>
            )}
            {s.label}
          </span>
        ))}
      </div>

      <p className="text-secondary" role="status">
        {xswapStatusLine(record)}
      </p>

      {stale && (
        <div className="chain-note" role="status">
          <span>{old ? xswapOldNote() : xswapStaleNote(record)}</span>
          <a
            className="btn btn-ghost btn-small"
            href={xswapTracker(record.txid)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Track it
            <IconExternal size={15} />
          </a>
        </div>
      )}

      {(outId !== null || refundId !== null) && (
        <dl className="review-list">
          {outId !== null && (
            <IdRow label="Payout ID" id={outId} link={xswapOutLink(record)} copyLabel="Copy the payout’s transaction id" />
          )}
          {refundId !== null && (
            <IdRow
              label="Return ID"
              id={refundId}
              link={xswapRefundLink(record)}
              copyLabel="Copy the return’s transaction id"
            />
          )}
        </dl>
      )}
    </div>
  )
}
