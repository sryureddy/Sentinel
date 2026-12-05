import type { FindingCountParams } from '../api/queries.ts'
import type { FindingStatus, FindingSummary, Severity } from '../api/types.ts'
import {
  DEFAULT_PAGE_SIZE,
  filtersToSearchParams,
  SEVERITIES,
  STATUSES,
  type FindingFilters,
} from '../findings/filters.ts'
import {
  SEVERITY_BAR_CLASSES,
  SEVERITY_LABELS,
  STATUS_BAR_CLASSES,
  STATUS_LABELS,
} from '../findings/format.ts'

/** Findings still needing attention. */
export const OPEN_STATUSES = ['discovered', 'confirmed'] as const satisfies FindingStatus[]
/** Findings that need no further action. */
export const RESOLVED_STATUSES = ['remediated', 'false_positive'] as const satisfies FindingStatus[]
export const URGENT_SEVERITIES = ['critical', 'high'] as const satisfies Severity[]

/**
 * The findings list filters by one severity and one status at a time, so "open critical or
 * high" is the sum of one server-side count per combination.
 */
export const OPEN_URGENT_FILTERS: readonly FindingCountParams[] = URGENT_SEVERITIES.flatMap(
  (severity) => OPEN_STATUSES.map((status) => ({ severity, status })),
)

/** Targets shown in the "by target" chart; the rest are summarized in a note. */
export const MAX_TARGET_BARS = 8

export interface ChartBar {
  key: string
  label: string
  value: number
  /** Findings list filtered to this bar. */
  to: string
  barClass: string
}

/** Link to the findings list with the given filters. */
export function findingsLink(filters: Pick<FindingFilters, 'severity' | 'status' | 'target'>) {
  const query = filtersToSearchParams({
    ...filters,
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
  }).toString()
  return query === '' ? '/findings' : `/findings?${query}`
}

export function severityBars(summary: FindingSummary): ChartBar[] {
  return SEVERITIES.map((severity) => ({
    key: severity,
    label: SEVERITY_LABELS[severity],
    value: summary.by_severity[severity] ?? 0,
    to: findingsLink({ severity }),
    barClass: SEVERITY_BAR_CLASSES[severity],
  }))
}

export function statusBars(summary: FindingSummary): ChartBar[] {
  return STATUSES.map((status) => ({
    key: status,
    label: STATUS_LABELS[status],
    value: summary.by_status[status] ?? 0,
    to: findingsLink({ status }),
    barClass: STATUS_BAR_CLASSES[status],
  }))
}

/** Targets with the most findings first (ties alphabetically), limited to `MAX_TARGET_BARS`. */
export function targetBars(summary: FindingSummary): ChartBar[] {
  return [...summary.by_target]
    .sort((a, b) => b.count - a.count || a.target_id.localeCompare(b.target_id))
    .slice(0, MAX_TARGET_BARS)
    .map(({ target_id, count }) => ({
      key: target_id,
      label: target_id,
      value: count,
      to: findingsLink({ target: target_id }),
      barClass: 'bg-accent',
    }))
}

export function resolvedCount(summary: FindingSummary): number {
  return RESOLVED_STATUSES.reduce((sum, status) => sum + (summary.by_status[status] ?? 0), 0)
}

export function pluralFindings(count: number): string {
  return `${String(count)} ${count === 1 ? 'finding' : 'findings'}`
}
