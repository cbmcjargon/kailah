import type { ChainConfig, TxSummary } from '../lib/types'
import { formatCoin, formatUsd, shortAddress } from '../lib/format'
import { xswapAsset, xswapSource } from '../lib/xswapcfg'
import Modal from './Modal'
import CopyButton from './CopyButton'
import { IconBolt, IconExternal } from './Icons'
import { absoluteTime, coinsToUsd } from './ui'
import ContactName from './ContactName'
import XSwapStatus from './XSwapStatus'
import { useXSwap, useXSwapByOut } from './useXSwaps'
import {
  xswapHeading,
  xswapIncomingTitle,
  xswapLate,
  xswapLateNote,
  xswapPaidToLabel,
  xswapReturnLabel,
  xswapReturnNote,
  xswapTracker,
} from './xswapwords'

interface TxDetailModalProps {
  chain: ChainConfig
  tx: TxSummary
  price: number | undefined
  onClose: () => void
  /** present only when tx.bumpable — opens the RBF flow */
  onBump?: () => void
}

export default function TxDetailModal({ chain, tx, price, onClose, onBump }: TxDetailModalProps) {
  const abs = tx.amount < 0n ? -tx.amount : tx.amount
  const sign = tx.amount > 0n ? '+' : tx.amount < 0n ? '−' : ''
  const unknown = tx.partial === true
  // The payment that started a cross-chain swap, by the wallet's own record
  // of it (xswaplog.ts). What it paid is the swap network's address of the
  // hour: shown short and never offered to copy, because a plain payment to
  // it carries no note for the swap network and would be lost. No contact
  // name and no Speed up either: the swap network follows this exact
  // transaction, and a replacement has another id.
  const swap = useXSwap(chain.id, tx.txid)
  // What the swap network returned, or paid out on this chain. The record
  // names the id on the swap network's word, so this is a label and no
  // more: the sender's address is not trusted for it, and not offered to copy.
  const fromSwap = useXSwapByOut(chain.id, tx.txid)
  const incoming = swap === undefined && !unknown && tx.direction === 'in' ? fromSwap : undefined
  const swapTo = swap === undefined ? undefined : xswapAsset(swap.to)
  const baseHeading = unknown
    ? 'Too large to read in full'
    : tx.direction === 'in'
      ? 'Received'
      : tx.direction === 'out'
        ? 'Sent'
        : 'Sent to self'
  const heading =
    swap !== undefined ? xswapHeading(swap) : incoming !== undefined ? xswapIncomingTitle(incoming.kind) : baseHeading
  const cpLabel = tx.direction === 'in' ? 'From' : tx.direction === 'out' ? 'To' : 'Address'
  const fmt = (v: bigint) => `${formatCoin(v, chain.decimals)} ${chain.ticker}`

  return (
    <Modal title="Transaction" onClose={onClose}>
      <div className="stack">
        <div className="tx-detail-hero">
          {unknown ? (
            <span className="tx-amount tx-detail-amount text-tertiary">Amount unknown</span>
          ) : (
            <span className={`tx-amount tnum tx-amount-${tx.direction} tx-detail-amount`}>
              {sign}
              {fmt(abs)}
            </span>
          )}
          <span className="text-secondary">{heading}</span>
          {incoming !== undefined && (
            <p className="text-tertiary">
              {incoming.kind === 'refund'
                ? `The swap network returned this from your swap to ${xswapAsset(incoming.record.to)?.name ?? 'another coin'}.`
                : `The swap network paid this for your swap from ${xswapSource(incoming.record.from).name}.`}
            </p>
          )}
          {unknown && (
            <p className="text-tertiary">
              The network data service sent only part of this transaction, so the wallet can&rsquo;t
              tell how much it moved. The explorer shows all of it.
            </p>
          )}
          {price !== undefined && abs > 0n && !unknown && (
            <span className="text-tertiary tnum">
              {formatUsd(coinsToUsd(abs, chain.decimals, price))}
            </span>
          )}
        </div>

        {swap !== undefined &&
          (xswapLate(swap) ? (
            // the record says "not found", and here the payment is: say what is known, and where to look
            <div className="chain-note" role="status">
              <span>{xswapLateNote(chain.name, swap)}</span>
              <a
                className="btn btn-ghost btn-small"
                href={xswapTracker(swap.txid)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Track it
                <IconExternal size={15} />
              </a>
            </div>
          ) : (
            <XSwapStatus record={swap} />
          ))}

        <dl className="review-list">
          <div className="review-row">
            {/* a swap has two: the swap's own is above, this is the payment on its chain */}
            <dt>{swap !== undefined ? `${chain.name} payment` : 'Status'}</dt>
            <dd>
              {tx.pending ? (
                <span className="tx-badge tx-badge-pending">Pending</span>
              ) : (
                <span className="tnum">
                  {tx.confirmations >= 100 ? '100+' : tx.confirmations} confirmations
                </span>
              )}
            </dd>
          </div>
          {tx.fee !== null && (
            <div className="review-row">
              {/* an incoming payment's fee was the sender's, not yours (BL2) */}
              <dt className="wraps">{tx.direction === 'in' ? 'Network fee (paid by the sender)' : 'Network fee'}</dt>
              <dd className="tnum">{fmt(tx.fee)}</dd>
            </div>
          )}
          {swap !== undefined && (
            <>
              <div className="review-row">
                <dt>{xswapPaidToLabel(swap.state)}</dt>
                <dd className="review-to">
                  <span className="text-tertiary">
                    {swapTo !== undefined ? `${swapTo.name} · your own address` : 'Your own address'}
                  </span>
                  <span className="mono review-addr">{swap.toAddress}</span>
                </dd>
              </div>
              <div className="review-row">
                <dt>At least</dt>
                <dd className="tnum">
                  {formatCoin(swap.minimum, 8)}
                  {swapTo !== undefined && ` ${swapTo.symbol}`}
                </dd>
              </div>
              <div className="review-row">
                <dt>Sent to</dt>
                <dd className="review-to">
                  <span>the swap network&rsquo;s address</span>
                  <span className="mono text-tertiary">{shortAddress(swap.vault)}</span>
                </dd>
              </div>
              <div className="review-row">
                <dt>{xswapReturnLabel(swap.state)}</dt>
                <dd className="review-to">
                  <span className="text-tertiary">{xswapReturnNote(swap.state)}</span>
                  <span className="mono review-addr">{swap.refundAddress}</span>
                </dd>
              </div>
            </>
          )}
          {incoming !== undefined && tx.counterparty !== null && (
            <div className="review-row">
              <dt>From</dt>
              <dd className="review-to">
                <span>the swap network</span>
                <span className="mono text-tertiary">{shortAddress(tx.counterparty)}</span>
              </dd>
            </div>
          )}
          {tx.counterparty !== null && !unknown && swap === undefined && incoming === undefined && (
            <div className="review-row">
              <dt>{cpLabel}</dt>
              <dd className="tx-detail-cp">
                {tx.direction === 'out' && (
                  <ContactName chainId={chain.id} address={tx.counterparty} className="review-contact" />
                )}
                <span className="mono" title={tx.counterparty}>
                  {shortAddress(tx.counterparty)}
                </span>
                <CopyButton text={tx.counterparty} label={`Copy ${cpLabel.toLowerCase()} address`} />
              </dd>
            </div>
          )}
          <div className="review-row">
            <dt>Time</dt>
            <dd>{absoluteTime(tx.time)}</dd>
          </div>
          <div className="review-row">
            <dt>Transaction ID</dt>
            <dd className="tx-detail-cp">
              <span className="mono" title={tx.txid}>
                {shortAddress(tx.txid)}
              </span>
              <CopyButton text={tx.txid} label="Copy transaction id" />
            </dd>
          </div>
        </dl>

        {tx.bumpable && onBump && swap === undefined && (
          <button type="button" className="btn btn-secondary" onClick={onBump}>
            <IconBolt size={17} />
            Speed up (higher fee)
          </button>
        )}

        <a
          className="btn btn-ghost"
          href={chain.explorerTx(tx.txid)}
          target="_blank"
          rel="noopener noreferrer"
        >
          View on explorer
          <IconExternal size={15} />
        </a>
      </div>
    </Modal>
  )
}
