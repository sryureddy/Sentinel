import { keepPreviousData } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { useScans, useTargets } from '../api/queries.ts'
import type { ScanStatus } from '../api/types.ts'
import { ScanStatusBadge } from '../components/Badge.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { ErrorState } from '../components/ErrorState.tsx'
import { LoadingState } from '../components/LoadingState.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { buttonClass, primaryButtonClass, selectClass } from '../components/styles.ts'
import { formatDateTime } from '../findings/events.ts'
import {
  SCAN_PAGE_SIZE,
  SCAN_STATUSES,
  scanFiltersFromSearchParams,
  scanFiltersToQuery,
  scanFiltersToSearchParams,
  type ScanFilters,
} from '../scans/filters.ts'
import { formatDuration, SCAN_STATUS_LABELS, scanEndedAt } from '../scans/format.ts'
import { StartScanForm } from '../scans/StartScanForm.tsx'

/** How often the history refreshes while any listed scan is still in progress. */
const ACTIVE_REFRESH_MS = 5000

function isActive(scan: ScanStatus) {
  return scan.status === 'pending' || scan.status === 'running'
}

function ScanTable({ scans }: { scans: ScanStatus[] }) {
  const navigate = useNavigate()
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="min-w-full divide-y divide-border text-sm">
        <caption className="sr-only">Scan history</caption>
        <thead className="bg-surface-muted text-left text-xs font-medium tracking-wide text-muted uppercase">
          <tr>
            <th scope="col" className="px-4 py-3">
              Status
            </th>
            <th scope="col" className="px-4 py-3">
              Target
            </th>
            <th scope="col" className="px-4 py-3">
              Started
            </th>
            <th scope="col" className="px-4 py-3">
              Duration
            </th>
            <th scope="col" className="px-4 py-3 text-right">
              Findings
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {scans.map((scan) => (
            <tr
              key={scan.scan_id}
              onClick={() => {
                void navigate(`/scans/${scan.scan_id}`)
              }}
              className="cursor-pointer hover:bg-surface-muted"
            >
              <td className="px-4 py-3 whitespace-nowrap">
                <ScanStatusBadge status={scan.status} />
              </td>
              <td className="px-4 py-3 whitespace-nowrap">
                {/* The link keeps rows reachable by keyboard and screen readers. */}
                <Link
                  to={`/scans/${scan.scan_id}`}
                  aria-label={`Scan of ${scan.target_id} (${SCAN_STATUS_LABELS[scan.status]})`}
                  className="text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                  {scan.target_id}
                </Link>
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-muted">
                {formatDateTime(scan.started_at ?? scan.created_at)}
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-muted">
                {formatDuration(scan.started_at, scanEndedAt(scan)) ?? '—'}
              </td>
              <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                {scan.status === 'completed' ? scan.finding_count : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ScansPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = scanFiltersFromSearchParams(searchParams)
  // Arriving from a target's "Start scan" link opens the form with that target selected.
  const [formOpen, setFormOpen] = useState(filters.target !== undefined)
  const targets = useTargets()
  const scans = useScans(scanFiltersToQuery(filters), {
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data?.items.some(isActive) ? ACTIVE_REFRESH_MS : false,
  })

  function update(changes: Partial<ScanFilters>, { resetPage = true } = {}) {
    setSearchParams(
      scanFiltersToSearchParams({ ...filters, ...changes, ...(resetPage ? { page: 1 } : {}) }),
    )
  }

  const targetOptions = (targets.data?.items ?? []).map((target) => target.id)
  if (filters.target && !targetOptions.includes(filters.target))
    targetOptions.unshift(filters.target)

  const total = scans.data?.total ?? 0
  const items = scans.data?.items ?? []
  const firstItem = total === 0 ? 0 : (filters.page - 1) * SCAN_PAGE_SIZE + 1
  const lastItem = Math.min(filters.page * SCAN_PAGE_SIZE, total)
  const filtered = filters.target !== undefined || filters.status !== undefined

  return (
    <>
      <PageHeader
        title="Scans"
        description="Start scans and review their history."
        actions={
          formOpen ? undefined : (
            <button
              type="button"
              onClick={() => {
                setFormOpen(true)
              }}
              className={primaryButtonClass}
            >
              Start scan
            </button>
          )
        }
      />

      {formOpen && (
        <StartScanForm
          initialTarget={filters.target}
          onCancel={() => {
            setFormOpen(false)
          }}
        />
      )}

      <section aria-label="Filters" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Target
          <select
            value={filters.target ?? ''}
            onChange={(event) => {
              update({ target: event.target.value === '' ? undefined : event.target.value })
            }}
            className={selectClass}
          >
            <option value="">All</option>
            {targetOptions.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Status
          <select
            value={filters.status ?? ''}
            onChange={(event) => {
              const value = SCAN_STATUSES.find((status) => status === event.target.value)
              update({ status: value })
            }}
            className={selectClass}
          >
            <option value="">All</option>
            {SCAN_STATUSES.map((status) => (
              <option key={status} value={status}>
                {SCAN_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        {filtered && (
          <button
            type="button"
            className={buttonClass}
            onClick={() => {
              update({ target: undefined, status: undefined })
            }}
          >
            Clear filters
          </button>
        )}
      </section>

      {scans.isPending ? (
        <LoadingState label="Loading scans…" />
      ) : scans.isError ? (
        <ErrorState
          title="Could not load scans"
          message={scans.error.message}
          onRetry={() => {
            void scans.refetch()
          }}
        />
      ) : total === 0 ? (
        <EmptyState
          title={filtered ? 'No scans match these filters' : 'No scans yet'}
          description={
            filtered ? 'Try removing a filter.' : 'Start a scan to look for exposed secrets.'
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="This page is empty"
          description="There are fewer results than this page number."
          action={
            <button
              type="button"
              className={buttonClass}
              onClick={() => {
                update({ page: 1 }, { resetPage: false })
              }}
            >
              Go to first page
            </button>
          }
        />
      ) : (
        <div aria-busy={scans.isPlaceholderData}>
          <ScanTable scans={items} />
          <nav
            aria-label="Pagination"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <p className="text-muted">
              Showing {firstItem}–{lastItem} of {total}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className={buttonClass}
                disabled={filters.page <= 1}
                onClick={() => {
                  update({ page: filters.page - 1 }, { resetPage: false })
                }}
              >
                Previous
              </button>
              <button
                type="button"
                className={buttonClass}
                disabled={filters.page * SCAN_PAGE_SIZE >= total}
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
