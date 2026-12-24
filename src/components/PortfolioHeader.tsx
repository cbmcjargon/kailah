import { formatUsd } from '../lib/format'

export interface PortfolioSegment {
  id: string
  label: string
  color: string
  usd: number
}

interface PortfolioHeaderProps {
  /** one entry per account or network with an asset whose price AND balance have loaded; [] → show "—" */
  segments: PortfolioSegment[]
  /** some networks are hidden (not scanned), so the total covers the shown ones only */
  partial?: boolean
  /** shown networks with something the total leaves out, or may: a balance or price that hasn't loaded (or failed to) */
  notCounted?: number
  /** and those, none of the above, with a figure that couldn't be read again: it counts as last read, and may be too low or too high */
  outOfDate?: number
}

/**
 * Total USD across the real-money accounts, with a slim allocation bar —
 * one colored band per asset, width proportional to its share — and a legend
 * for the assets that actually hold value. Pure display: the dashboard
 * computes the numbers.
 */
export default function PortfolioHeader({ segments, partial = false, notCounted = 0, outOfDate = 0 }: PortfolioHeaderProps) {
  const total = segments.reduce((acc, s) => acc + s.usd, 0)
  const nonzero = segments.filter((s) => s.usd > 0.005)
  // a network that didn't load is said, never summed as if it held nothing
  // (audit 2026-12-16), and the hidden ones stay said beside it (final review).
  // "Fully": what was read of it is in the total (review 2026-12-23). An old
  // figure is never said to be short: with a stake taken out since, it is too high
  const named = notCounted + outOfDate
  const what = outOfDate === 0 ? 'not fully counted' : notCounted === 0 ? 'may be out of date' : 'not fully counted or out of date'
  const label =
    named === 0 && !partial
      ? 'Total balance'
      : [
          notCounted > 0 ? 'Total so far' : 'Total',
          ...(partial ? ['shown networks'] : []),
          ...(named > 0 ? [`${named} ${named === 1 ? 'network' : 'networks'} ${what}`] : []),
        ].join(' · ')

  return (
    <div className="portfolio-header">
      <div className="portfolio-topline">
        <span className="portfolio-label">{label}</span>
        <span className="portfolio-total tnum">
          {segments.length === 0 ? '—' : formatUsd(total)}
        </span>
      </div>
      {total > 0 && nonzero.length > 0 && (
        <>
          <div className="portfolio-bar" role="img" aria-label="Portfolio allocation">
            {nonzero.map((s) => (
              <span
                key={s.id}
                className="portfolio-bar-seg"
                style={{ width: `${(s.usd / total) * 100}%`, backgroundColor: s.color }}
                title={`${s.label}: ${formatUsd(s.usd)}`}
              />
            ))}
          </div>
          <div className="portfolio-legend">
            {nonzero.map((s) => (
              <span key={s.id} className="portfolio-legend-item">
                <span className="portfolio-dot" style={{ backgroundColor: s.color }} />
                {s.label}
                <span className="tnum text-secondary">{formatUsd(s.usd)}</span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
