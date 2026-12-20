import type { ChainConfig, TxSummary } from '../lib/types'
import { formatCoin, formatUsd } from '../lib/format'
import { IconArrowDown, IconArrowUp, IconSwap } from './Icons'
import { coinsToUsd, relativeTime } from './ui'
import ContactName from './ContactName'
import { useXSwap, useXSwapByOut } from './useXSwaps'
import { xswapIncomingTitle, xswapLate, xswapLateTitle, xswapRowTitle } from './xswapwords'

interface TxRowProps {
  chain: ChainConfig
  tx: TxSummary
  price: number | undefined
  onClick: () => void
}

export default function TxRow({ chain, tx, price, onClick }: TxRowProps) {
  const abs = tx.amount < 0n ? -tx.amount : tx.amount
  const sign = tx.amount > 0n ? '+' : tx.amount < 0n ? '−' : ''
  // served in part by the data service: no direction or amount to show
  const unknown = tx.partial === true
  // A cross-chain swap is one ordinary payment on its own chain: only the
  // wallet's own record (xswaplog.ts) says this row started one. Its other
  // side is the swap network's address of the hour, so the row shows no
  // contact name and is never called "Sent to" anyone.
  const swap = useXSwap(chain.id, tx.txid)
  // What the swap network sent back or paid out arrives as an ordinary
  // incoming payment. The record names its id, on the swap network's word:
  // a label, and nothing that makes the sender's address trusted.
  const fromSwap = useXSwapByOut(chain.id, tx.txid)
  const incoming = swap === undefined && !unknown && tx.direction === 'in' ? fromSwap : undefined
  const title =
    swap !== undefined
      ? xswapLate(swap)
        ? xswapLateTitle(swap)
        : xswapRowTitle(swap)
      : unknown
        ? 'Transaction'
        : incoming !== undefined
          ? xswapIncomingTitle(incoming.kind)
          : tx.direction === 'in'
            ? 'Received'
            : tx.direction === 'out'
              ? 'Sent'
              : 'Sent to self'
  const showUsd = price !== undefined && abs > 0n && !unknown

  return (
    <button type="button" className="tx-row" onClick={onClick}>
      <span className={`tx-icon tx-icon-${unknown || swap !== undefined ? 'self' : tx.direction}`} aria-hidden="true">
        {unknown || swap !== undefined ? (
          <IconSwap size={16} />
        ) : tx.direction === 'in' ? (
          <IconArrowDown size={16} />
        ) : tx.direction === 'out' ? (
          <IconArrowUp size={16} />
        ) : (
          <IconSwap size={16} />
        )}
      </span>

      <div className="tx-main">
        <span className="tx-title">{title}</span>
        <span className="tx-sub">
          {tx.pending ? (
            <span className="tx-badge tx-badge-pending">Pending</span>
          ) : (
            <>
              {!unknown && swap === undefined && tx.direction === 'out' && (
                <ContactName chainId={chain.id} address={tx.counterparty} prefix="to " />
              )}
              <span>{relativeTime(tx.time)}</span>
              {tx.confirmations > 0 && tx.confirmations < 6 && (
                <span className="tx-badge">{tx.confirmations} conf</span>
              )}
            </>
          )}
        </span>
      </div>

      <div className="tx-amounts">
        {unknown ? (
          <span className="tx-amount text-tertiary">Amount unknown</span>
        ) : (
          <span className={`tx-amount tnum tx-amount-${tx.direction}`}>
            {sign}
            {formatCoin(abs, chain.decimals)} {chain.ticker}
          </span>
        )}
        {showUsd && (
          <span className="tx-usd tnum">{formatUsd(coinsToUsd(abs, chain.decimals, price))}</span>
        )}
      </div>
    </button>
  )
}
