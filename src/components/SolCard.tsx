import type { SolChainConfig, SolTx, SolUiState } from '../lib/sol'
import { formatSol, formatSolUsdc } from '../lib/sol'
import { evmToUsd } from '../lib/units'
import { formatUsd, shortAddress } from '../lib/format'
import type { PricePoint } from '../lib/types'
import Sparkline from './Sparkline'
import CopyButton from './CopyButton'
import { IconArrowDown, IconArrowUp, IconCard, IconExternal, IconRefresh, IconSwap, Spinner } from './Icons'
import ContactName from './ContactName'

interface SolCardProps {
  chain: SolChainConfig
  address: string
  state: SolUiState
  price: number | undefined
  usdcPrice: number | undefined
  history: PricePoint[] | undefined
  onRefresh: () => void
  onReceive: () => void
  onSend: () => void
  onBuy: () => void
  onSwap: () => void
  onStake: () => void
  onTxClick: (tx: SolTx) => void
}

export default function SolCard({
  chain,
  address,
  state,
  price,
  usdcPrice,
  history,
  onRefresh,
  onReceive,
  onSend,
  onBuy,
  onSwap,
  onStake,
  onTxClick,
}: SolCardProps) {
  const { balance, usdcBalance, stakeAccounts, txs, lookupFailed, loading, error } = state
  const stakedTotal = stakeAccounts.reduce((sum, a) => sum + a.lamports, 0n)
  // An account that holds or has done anything gets the Activity block, even
  // with no rows: the servers keep only a few days, so an empty list there is
  // not "nothing ever happened", and the explorer link is how to see the rest.
  const hasFunds = (balance ?? 0n) > 0n || (usdcBalance ?? 0n) > 0n || stakedTotal > 0n
  const usd =
    balance !== null && price !== undefined && chain.mainnet
      ? evmToUsd(balance, chain.decimals, price)
      : null
  const usdcUsd =
    usdcBalance !== null && usdcPrice !== undefined && chain.mainnet
      ? evmToUsd(usdcBalance, chain.usdc.decimals, usdcPrice)
      : null

  return (
    <section
      className="card chain-card"
      style={{ borderLeft: `3px solid ${chain.color}` }}
      aria-label={`${chain.name} account`}
    >
      <div className="chain-card-head">
        <div className="chain-id">
          <span
            className="chain-chip"
            style={{ backgroundColor: `${chain.color}24`, color: chain.color }}
          >
            SOL
          </span>
          <span className="chain-name">{chain.name}</span>
        </div>
        <div className="chain-head-right">
          {chain.mainnet && history !== undefined && history.length > 1 && (
            <Sparkline history={history} color={chain.color} />
          )}
          <button
            type="button"
            className="icon-btn icon-btn-small"
            onClick={onRefresh}
            aria-label={`Refresh ${chain.name} balance`}
            disabled={loading}
          >
            {loading ? <Spinner size={16} /> : <IconRefresh size={16} />}
          </button>
        </div>
      </div>

      <div className="chain-balance">
        {balance === null && loading ? (
          <>
            <div className="skeleton skeleton-balance" />
            <div className="skeleton skeleton-caption" />
          </>
        ) : balance === null ? (
          <div className="balance-main text-secondary">—</div>
        ) : (
          <>
            <div className="balance-main">
              {formatSol(balance)} <span className="balance-ticker">SOL</span>
            </div>
            {usd !== null && <div className="balance-usd">{formatUsd(usd)}</div>}
            {usdcBalance !== null && usdcBalance > 0n && (
              <div className="balance-pending">
                {formatSolUsdc(chain, usdcBalance)} {chain.usdc.symbol}
                {usdcUsd !== null ? ` (${formatUsd(usdcUsd)})` : ''}
              </div>
            )}
            {balance === 0n && (usdcBalance ?? 0n) === 0n && stakedTotal === 0n && (
              <p className="zero-state">Nothing here yet — tap Receive to get your address.</p>
            )}
          </>
        )}
      </div>

      {error !== null && !loading && (
        <div className="chain-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-ghost btn-small" onClick={onRefresh}>
            Retry
          </button>
        </div>
      )}

      {lookupFailed === true && !loading && (
        <p className="zero-state" role="status">
          {/* the SOL alone: staked SOL or USDC may be what couldn't be read, and is then missing here */}
          Some activity couldn&rsquo;t load just now; the wallet will try again. The SOL balance above
          isn&rsquo;t affected.
        </p>
      )}

      <div className="chain-address">
        {/* a practice key's address is valid on the real network too, and real
            coins sent to it show nowhere in this wallet (audit 2026-12-16) */}
        {!chain.mainnet && <span className="chain-address-label text-tertiary">Practice address</span>}
        <span className="mono text-secondary" title={address}>
          {shortAddress(address)}
        </span>
        <CopyButton
          text={address}
          label={chain.mainnet ? `Copy ${chain.name} address` : 'Copy practice address (test coins only)'}
        />
      </div>

      {balance !== null && (
        <button type="button" className="stake-row" onClick={onStake}>
          <span>
            {stakedTotal > 0n ? (
              // the stakes this wallet made: another wallet's for the same
              // phrase aren't read (audit 2026-12-16, r2money2-4)
              <>
                <span className="tnum">{formatSol(stakedTotal)}</span> SOL staked in Kailah
              </>
            ) : (
              'Stake SOL'
            )}
          </span>
          <span className="stake-row-hint">
            {stakedTotal > 0n ? 'Manage' : 'Earn network rewards'}
          </span>
        </button>
      )}

      <div className="btn-row">
        <button type="button" className="btn btn-secondary" onClick={onBuy}>
          <IconCard size={17} />
          {chain.mainnet ? 'Buy' : 'Get coins'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onReceive}>
          <IconArrowDown size={17} />
          Receive
        </button>
        {chain.mainnet && (
          <button type="button" className="btn btn-secondary" onClick={onSwap}>
            <IconSwap size={17} />
            Swap
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={onSend}>
          <IconArrowUp size={17} />
          Send
        </button>
      </div>

      {(txs.length > 0 || hasFunds) && (
        <div className="chain-activity">
          <h3 className="chain-activity-label">Activity</h3>
          {txs.length > 0 && (
            <div className="tx-list">
              {txs.slice(0, 3).map((t) => (
                <button
                  key={t.signature}
                  type="button"
                  className="tx-row"
                  onClick={() => onTxClick(t)}
                >
                  <span className={`tx-icon tx-icon-${t.swap ? 'self' : t.direction}`} aria-hidden="true">
                    {t.swap ? (
                      <IconSwap size={14} />
                    ) : t.direction === 'in' ? (
                      <IconArrowDown size={14} />
                    ) : (
                      <IconArrowUp size={14} />
                    )}
                  </span>
                  <div className="tx-main">
                    <span className="tx-title">
                      {t.failed
                        ? 'Failed'
                        : t.swap
                          ? t.amount < 0n
                            ? `Swapped SOL → ${chain.usdc.symbol}`
                            : `Swapped ${chain.usdc.symbol} → SOL`
                          : t.direction === 'in'
                            ? 'Received'
                            : t.direction === 'out'
                              ? 'Sent'
                              : 'Self'}
                    </span>
                    <span className="tx-sub">
                      {!t.swap && t.direction === 'out' && (
                        <ContactName chainId={chain.id} address={t.counterparty} prefix="to " />
                      )}
                      {t.swap &&
                        (t.amount < 0n
                          ? `${formatSol(-t.amount)} SOL · `
                          : `${formatSolUsdc(chain, -t.usdcAmount)} ${chain.usdc.symbol} · `)}
                      {t.time !== null ? new Date(t.time * 1000).toLocaleDateString() : ''}
                    </span>
                  </div>
                  {t.swap ? (
                    // what the swap brought in; what it took is on the line above
                    <span className="tx-amount tnum tx-amount-in">
                      {t.amount < 0n
                        ? `+${formatSolUsdc(chain, t.usdcAmount)} ${chain.usdc.symbol}`
                        : `+${formatSol(t.amount)} SOL`}
                    </span>
                  ) : t.usdcAmount !== 0n ? (
                    <span className={`tx-amount tnum ${t.usdcAmount > 0n ? 'tx-amount-in' : ''}`}>
                      {t.usdcAmount > 0n ? '+' : ''}
                      {formatSolUsdc(chain, t.usdcAmount)} {chain.usdc.symbol}
                    </span>
                  ) : (
                    <span className={`tx-amount tnum ${t.amount > 0n ? 'tx-amount-in' : ''}`}>
                      {t.amount > 0n ? '+' : ''}
                      {formatSol(t.amount)} SOL
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          <p className="activity-note">
            {txs.length > 0
              ? 'Older activity may be missing here.'
              : 'No recent activity. Earlier activity isn\u2019t listed here.'}{' '}
            <a href={chain.explorerAddr(address)} target="_blank" rel="noopener noreferrer">
              See all of it on the explorer
              <IconExternal size={12} />
            </a>
          </p>
        </div>
      )}
    </section>
  )
}
