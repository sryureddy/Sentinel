import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'

import { type ChartBar, pluralFindings } from './summary.ts'

interface BarChartProps {
  title: string
  bars: ChartBar[]
  /** Shown instead of bars when there are none. */
  emptyText?: string
  footer?: ReactNode
}

/**
 * Horizontal bar chart in plain HTML. Every bar is a link to the matching findings list, so
 * the chart is usable by keyboard and screen reader, not only by pointer.
 */
export function BarChart({ title, bars, emptyText = 'No findings.', footer }: BarChartProps) {
  const headingId = useId()
  const max = Math.max(0, ...bars.map((bar) => bar.value))

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col rounded-lg border border-border bg-surface p-4"
    >
      <h2 id={headingId} className="mb-3 text-sm font-semibold">
        {title}
      </h2>
      {bars.length === 0 ? (
        <p className="text-sm text-muted">{emptyText}</p>
      ) : (
        <ul className="space-y-1">
          {bars.map((bar) => {
            // Keep a sliver visible for small non-zero values.
            const width = max === 0 || bar.value === 0 ? 0 : Math.max(3, (bar.value / max) * 100)
            return (
              <li key={bar.key}>
                <Link
                  to={bar.to}
                  aria-label={`${bar.label}: ${pluralFindings(bar.value)}`}
                  className="grid grid-cols-[minmax(0,8rem)_1fr_2.5rem] items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  <span className="truncate" title={bar.label}>
                    {bar.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-2.5 overflow-hidden rounded-full bg-surface-muted"
                  >
                    <span
                      className={`block h-full rounded-full ${bar.barClass}`}
                      style={{ width: `${String(width)}%` }}
                    />
                  </span>
                  <span className="text-right tabular-nums">{bar.value}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {footer !== undefined && <div className="mt-3 text-xs text-muted">{footer}</div>}
    </section>
  )
}
