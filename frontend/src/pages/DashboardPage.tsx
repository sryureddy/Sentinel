import { Link } from 'react-router'

import { useFindingCounts, useFindingSummary, useScans } from '../api/queries.ts'
import type { ScanStatus } from '../api/types.ts'
import { ScanStatusBadge } from '../components/Badge.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { ErrorState } from '../components/ErrorState.tsx'
import { LoadingState } from '../components/LoadingState.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { primaryButtonClass } from '../components/styles.ts'
import { BarChart } from '../dashboard/BarChart.tsx'
import {
  findingsLink,
  MAX_TARGET_BARS,
  OPEN_URGENT_FILTERS,
  pluralFindings,
  resolvedCount,
  severityBars,
  statusBars,
  targetBars,
} from '../dashboard/summary.ts'
import { formatDateTime } from '../findings/events.ts'
import { SCAN_STATUS_LABELS } from '../scans/format.ts'

const RECENT_SCAN_COUNT = 5

const LINK_CLASS =
  'text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

function StatTile({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <dt className="text-sm font-medium text-muted">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{value}</dd>
      <dd className="mt-1 text-xs text-muted">{hint}</dd>
    </div>
  )
}

function RecentScans({ scans }: { scans: ScanStatus[] }) {
  return (
    <section
      aria-labelledby="recent-scans"
      className="rounded-lg border border-border bg-surface p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="recent-scans" className="text-sm font-semibold">
          Recent scans
        </h2>
        <Link to="/scans" className={`text-sm ${LINK_CLASS}`}>
          View all scans
        </Link>
      </div>
      <ul className="divide-y divide-border">
        {scans.map((scan) => (
          <li
            key={scan.scan_id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm"
          >
            <div className="flex min-w-0 items-center gap-3">
              <ScanStatusBadge status={scan.status} />
              <Link
                to={`/scans/${scan.scan_id}`}
                aria-label={`Scan of ${scan.target_id} (${SCAN_STATUS_LABELS[scan.status]})`}
                className={`truncate ${LINK_CLASS}`}
              >
                {scan.target_id}
              </Link>
            </div>
            <div className="flex items-center gap-4 text-muted">
              {scan.status === 'completed' && <span>{pluralFindings(scan.finding_count)}</span>}
              <span>{formatDateTime(scan.started_at ?? scan.created_at)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function DashboardPage() {
  const summary = useFindingSummary()
  const urgent = useFindingCounts(OPEN_URGENT_FILTERS)
  const scans = useScans({ limit: RECENT_SCAN_COUNT })

  const header = (
    <PageHeader
      title="Dashboard"
      description="An overview of secret exposure across your targets."
    />
  )

  if (summary.isPending || scans.isPending || urgent.isPending) {
    return (
      <>
        {header}
        <LoadingState label="Loading dashboard…" />
      </>
    )
  }

  if (summary.isError || scans.isError || urgent.isError) {
    const error = summary.error ?? scans.error
    return (
      <>
        {header}
        <ErrorState
          title="Could not load the dashboard"
          message={error?.message ?? 'Something went wrong. Please try again.'}
          onRetry={() => {
            void summary.refetch()
            void scans.refetch()
            void urgent.refetch()
          }}
        />
      </>
    )
  }

  if (scans.data.total === 0 && summary.data.total === 0) {
    return (
      <>
        {header}
        <EmptyState
          title="No scans yet"
          description="Run a scan to see an overview of your findings here."
          action={
            <Link to="/scans" className={primaryButtonClass}>
              Start a scan
            </Link>
          }
        />
      </>
    )
  }

  const openUrgent = urgent.totals.reduce<number>((sum, total) => sum + (total ?? 0), 0)
  const targets = targetBars(summary.data)
  const hiddenTargets = summary.data.by_target.length - targets.length

  return (
    <>
      {header}

      <section aria-label="Summary" className="mb-6">
        <dl className="grid gap-4 sm:grid-cols-3">
          <StatTile
            label="Total findings"
            value={summary.data.total}
            hint="Across all targets and statuses"
          />
          <StatTile
            label="Open critical/high"
            value={openUrgent}
            hint="Critical or high, still discovered or confirmed"
          />
          <StatTile
            label="Resolved"
            value={resolvedCount(summary.data)}
            hint="Remediated or marked false positive"
          />
        </dl>
      </section>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <BarChart title="Findings by severity" bars={severityBars(summary.data)} />
        <BarChart title="Findings by status" bars={statusBars(summary.data)} />
        <BarChart
          title="Findings by target"
          bars={targets}
          footer={
            hiddenTargets > 0 ? (
              <>
                Top {MAX_TARGET_BARS} targets shown; {hiddenTargets} more on the{' '}
                <Link to={findingsLink({})} className={LINK_CLASS}>
                  findings page
                </Link>
                .
              </>
            ) : undefined
          }
        />
      </div>

      {scans.data.items.length > 0 ? (
        <RecentScans scans={scans.data.items} />
      ) : (
        <EmptyState title="No scans yet" description="Findings were recorded without a scan." />
      )}
    </>
  )
}
