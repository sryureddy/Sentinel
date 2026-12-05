import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'

import { useFinding } from '../api/queries.ts'
import type { Finding } from '../api/types.ts'
import { SeverityBadge, StatusBadge } from '../components/Badge.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { ErrorState } from '../components/ErrorState.tsx'
import { LoadingState } from '../components/LoadingState.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { ActivityTimeline } from '../findings/ActivityTimeline.tsx'
import { formatDateTime } from '../findings/events.ts'
import { NoteForm, OwnerForm, StatusForm } from '../findings/FindingActions.tsx'
import { formatLocation, formatRiskScore } from '../findings/format.ts'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-muted uppercase">{label}</dt>
      <dd className="mt-1 text-sm">{children}</dd>
    </div>
  )
}

function FindingSummary({ finding }: { finding: Finding }) {
  return (
    <section aria-label="Summary" className="rounded-lg border border-border bg-surface p-4">
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Severity">
          <SeverityBadge severity={finding.severity} />
        </Field>
        <Field label="Risk score">
          <span className="font-mono tabular-nums">{formatRiskScore(finding.risk_score)}</span>
        </Field>
        <Field label="Status">
          <StatusBadge status={finding.status} />
        </Field>
        <Field label="Location">
          <span className="font-mono break-all">{formatLocation(finding)}</span>
        </Field>
        <Field label="Target">
          <Link
            to={`/findings?target=${encodeURIComponent(finding.repository)}`}
            className="text-accent hover:underline"
          >
            {finding.repository}
          </Link>
        </Field>
        <Field label="Owner">
          {finding.owner ?? <span className="text-muted">Unassigned</span>}
        </Field>
        <Field label="Source">{finding.source}</Field>
        <Field label="Detection confidence">{Math.round(finding.confidence * 100)}%</Field>
        <Field label="Discovered">{formatDateTime(finding.created_at)}</Field>
      </dl>
    </section>
  )
}

const backLink = (
  <nav aria-label="Breadcrumb" className="mb-4 text-sm">
    <Link to="/findings" className="text-accent hover:underline">
      ← Back to findings
    </Link>
  </nav>
)

export function FindingDetailPage() {
  const { findingId = '' } = useParams()
  const finding = useFinding(findingId)

  if (finding.isPending) {
    return (
      <>
        {backLink}
        <LoadingState label="Loading finding…" />
      </>
    )
  }

  if (finding.isError) {
    return (
      <>
        {backLink}
        {finding.error.kind === 'not_found' ? (
          <EmptyState
            title="Finding not found"
            description="It may have been removed, or the link is incorrect."
          />
        ) : (
          <ErrorState
            title="Could not load this finding"
            message={finding.error.message}
            onRetry={() => {
              void finding.refetch()
            }}
          />
        )}
      </>
    )
  }

  const data = finding.data
  return (
    <>
      {backLink}
      <PageHeader title={formatLocation(data)} description={`Finding in ${data.repository}`} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <FindingSummary finding={data} />
          <ActivityTimeline findingId={data.id} />
        </div>
        <div className="space-y-4">
          <StatusForm finding={data} />
          <OwnerForm finding={data} />
          <NoteForm finding={data} />
        </div>
      </div>
    </>
  )
}
