import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'

import { isScanFinished, useScan } from '../api/queries.ts'
import { ScanStatusBadge } from '../components/Badge.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { ErrorState } from '../components/ErrorState.tsx'
import { LoadingState } from '../components/LoadingState.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { formatDateTime } from '../findings/events.ts'
import { formatDuration, scanEndedAt } from '../scans/format.ts'

/** Poll interval while the scan is pending or running. */
export const SCAN_POLL_MS = 2000

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-muted uppercase">{label}</dt>
      <dd className="mt-1 text-sm">{children}</dd>
    </div>
  )
}

const backLink = (
  <nav aria-label="Breadcrumb" className="mb-4 text-sm">
    <Link to="/scans" className="text-accent hover:underline">
      ← Back to scans
    </Link>
  </nav>
)

export function ScanDetailPage() {
  const { scanId = '' } = useParams()
  const scan = useScan(scanId, {
    // Keep polling until the scan reaches a final state.
    refetchInterval: (query) => (isScanFinished(query.state.data) ? false : SCAN_POLL_MS),
  })

  if (scan.isPending) {
    return (
      <>
        {backLink}
        <LoadingState label="Loading scan…" />
      </>
    )
  }

  if (scan.isError) {
    return (
      <>
        {backLink}
        {scan.error.kind === 'not_found' ? (
          <EmptyState title="Scan not found" description="The link may be incorrect." />
        ) : (
          <ErrorState
            title="Could not load this scan"
            message={scan.error.message}
            onRetry={() => {
              void scan.refetch()
            }}
          />
        )}
      </>
    )
  }

  const data = scan.data
  const finished = isScanFinished(data)
  const targetFindings = `/findings?target=${encodeURIComponent(data.target_id)}`
  const duration = formatDuration(data.started_at, scanEndedAt(data))

  return (
    <>
      {backLink}
      <PageHeader title={`Scan of ${data.target_id}`} description={`Scan ${data.scan_id}`} />

      <p role="status" aria-live="polite" className="mb-4 text-sm text-muted">
        {data.status === 'pending' && 'Waiting to start… this page updates automatically.'}
        {data.status === 'running' && 'Scanning… this page updates automatically.'}
        {data.status === 'completed' &&
          `Scan completed with ${String(data.finding_count)} finding${data.finding_count === 1 ? '' : 's'}.`}
        {data.status === 'failed' && 'Scan failed.'}
      </p>

      {data.status === 'failed' && data.error !== null && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm"
        >
          <p className="font-medium text-danger">Error</p>
          <p className="mt-1">{data.error}</p>
        </div>
      )}

      <section aria-label="Scan details" className="rounded-lg border border-border bg-surface p-4">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Status">
            <ScanStatusBadge status={data.status} />
          </Field>
          <Field label="Target">{data.target_id}</Field>
          <Field label="Findings">{data.status === 'completed' ? data.finding_count : '—'}</Field>
          <Field label="Created">{formatDateTime(data.created_at)}</Field>
          <Field label="Started">
            {data.started_at === null ? '—' : formatDateTime(data.started_at)}
          </Field>
          <Field label={data.status === 'failed' ? 'Failed' : 'Completed'}>
            {finished ? formatDateTime(scanEndedAt(data) ?? data.created_at) : '—'}
          </Field>
          <Field label="Duration">{duration ?? '—'}</Field>
        </dl>
      </section>

      {data.status === 'completed' && (
        <p className="mt-4 text-sm">
          <Link to={targetFindings} className="text-accent hover:underline">
            View findings for {data.target_id}
          </Link>
        </p>
      )}
    </>
  )
}
