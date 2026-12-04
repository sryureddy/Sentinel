import { keepPreviousData } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { useFindings, useTargets } from '../api/queries.ts'
import type { Finding } from '../api/types.ts'
import { SeverityBadge, StatusBadge } from '../components/Badge.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { ErrorState } from '../components/ErrorState.tsx'
import { LoadingState } from '../components/LoadingState.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import {
  filtersFromSearchParams,
  filtersToQuery,
  filtersToSearchParams,
  hasActiveFilters,
  PAGE_SIZES,
  SEVERITIES,
  STATUSES,
  type FindingFilters,
} from '../findings/filters.ts'
import {
  formatDate,
  formatLocation,
  formatRiskScore,
  SEVERITY_LABELS,
  STATUS_LABELS,
} from '../findings/format.ts'

const SELECT_CLASS =
  'rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-fg focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'
const BUTTON_CLASS =
  'rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50'

interface FilterSelectProps {
  label: string
  value: string | undefined
  options: { value: string; label: string }[]
  onChange: (value: string | undefined) => void
}

function FilterSelect({ label, value, options, onChange }: FilterSelectProps) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted">
      {label}
      <select
        value={value ?? ''}
        onChange={(event) => {
          onChange(event.target.value === '' ? undefined : event.target.value)
        }}
        className={SELECT_CLASS}
      >
        <option value="">All</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function FindingsTable({ findings }: { findings: Finding[] }) {
  const navigate = useNavigate()

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="min-w-full divide-y divide-border text-sm">
        <caption className="sr-only">Findings</caption>
        <thead className="bg-surface-muted text-left text-xs font-medium tracking-wide text-muted uppercase">
          <tr>
            <th scope="col" className="px-4 py-3">
              Severity
            </th>
            <th scope="col" className="px-4 py-3 text-right">
              Risk score
            </th>
            <th scope="col" className="px-4 py-3">
              Location
            </th>
            <th scope="col" className="px-4 py-3">
              Target
            </th>
            <th scope="col" className="px-4 py-3">
              Status
            </th>
            <th scope="col" className="px-4 py-3">
              Discovered
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {findings.map((finding) => (
            <tr
              key={finding.id}
              onClick={() => {
                void navigate(`/findings/${finding.id}`)
              }}
              className="cursor-pointer hover:bg-surface-muted"
            >
              <td className="px-4 py-3 whitespace-nowrap">
                <SeverityBadge severity={finding.severity} />
              </td>
              <td className="px-4 py-3 text-right font-mono whitespace-nowrap tabular-nums">
                {formatRiskScore(finding.risk_score)}
              </td>
              <td className="max-w-xs px-4 py-3">
                {/* The link keeps rows reachable by keyboard and screen readers. */}
                <Link
                  to={`/findings/${finding.id}`}
                  className="font-mono break-all text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  {formatLocation(finding)}
                </Link>
              </td>
              <td className="px-4 py-3 whitespace-nowrap">{finding.repository}</td>
              <td className="px-4 py-3 whitespace-nowrap">
                <StatusBadge status={finding.status} />
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-muted">
                {formatDate(finding.created_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function FindingsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = filtersFromSearchParams(searchParams)
  const findings = useFindings(filtersToQuery(filters), { placeholderData: keepPreviousData })
  const targets = useTargets()

  function update(changes: Partial<FindingFilters>, { resetPage = true } = {}) {
    const next = { ...filters, ...changes, ...(resetPage ? { page: 1 } : {}) }
    setSearchParams(filtersToSearchParams(next))
  }

  const targetOptions = (targets.data?.items ?? []).map((target) => ({
    value: target.id,
    label: target.id,
  }))
  // Keep a target from the URL selectable even before (or without) the targets list.
  if (filters.target && !targetOptions.some((option) => option.value === filters.target)) {
    targetOptions.unshift({ value: filters.target, label: filters.target })
  }

  const data = findings.data
  const total = data?.total ?? 0
  const items = data?.items ?? []
  const firstItem = total === 0 ? 0 : (filters.page - 1) * filters.pageSize + 1
  const lastItem = Math.min(filters.page * filters.pageSize, total)
  const hasPrevious = filters.page > 1
  const hasNext = filters.page * filters.pageSize < total

  return (
    <>
      <PageHeader title="Findings" description="Secrets discovered across your targets." />

      <section aria-label="Filters" className="mb-4 flex flex-wrap items-end gap-3">
        <FilterSelect
          label="Severity"
          value={filters.severity}
          options={SEVERITIES.map((value) => ({ value, label: SEVERITY_LABELS[value] }))}
          onChange={(value) => {
            update({ severity: value as FindingFilters['severity'] })
          }}
        />
        <FilterSelect
          label="Status"
          value={filters.status}
          options={STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }))}
          onChange={(value) => {
            update({ status: value as FindingFilters['status'] })
          }}
        />
        <FilterSelect
          label="Target"
          value={filters.target}
          options={targetOptions}
          onChange={(value) => {
            update({ target: value })
          }}
        />
        {hasActiveFilters(filters) && (
          <button
            type="button"
            className={BUTTON_CLASS}
            onClick={() => {
              update({ severity: undefined, status: undefined, target: undefined })
            }}
          >
            Clear filters
          </button>
        )}
      </section>

      {findings.isPending ? (
        <LoadingState label="Loading findings…" />
      ) : findings.isError ? (
        <ErrorState
          title="Could not load findings"
          message={findings.error.message}
          onRetry={() => {
            void findings.refetch()
          }}
        />
      ) : total === 0 ? (
        hasActiveFilters(filters) ? (
          <EmptyState
            title="No findings match these filters"
            description="Try removing a filter to see more results."
            action={
              <button
                type="button"
                className={BUTTON_CLASS}
                onClick={() => {
                  update({ severity: undefined, status: undefined, target: undefined })
                }}
              >
                Clear filters
              </button>
            }
          />
        ) : (
          <EmptyState
            title="No findings yet"
            description="Findings from completed scans will appear here."
          />
        )
      ) : items.length === 0 ? (
        <EmptyState
          title="This page is empty"
          description="There are fewer results than this page number."
          action={
            <button
              type="button"
              className={BUTTON_CLASS}
              onClick={() => {
                update({ page: 1 }, { resetPage: false })
              }}
            >
              Go to first page
            </button>
          }
        />
      ) : (
        <div aria-busy={findings.isPlaceholderData}>
          <FindingsTable findings={items} />

          <nav
            aria-label="Pagination"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <p className="text-muted" aria-live="polite">
              Showing {firstItem}–{lastItem} of {total}
            </p>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-muted">
                Per page
                <select
                  value={filters.pageSize}
                  onChange={(event) => {
                    update({ pageSize: Number(event.target.value) })
                  }}
                  className={SELECT_CLASS}
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={BUTTON_CLASS}
                disabled={!hasPrevious}
                onClick={() => {
                  update({ page: filters.page - 1 }, { resetPage: false })
                }}
              >
                Previous
              </button>
              <button
                type="button"
                className={BUTTON_CLASS}
                disabled={!hasNext}
                onClick={() => {
                  update({ page: filters.page + 1 }, { resetPage: false })
                }}
              >
                Next
              </button>
            </div>
          </nav>
        </div>
      )}
    </>
  )
}
