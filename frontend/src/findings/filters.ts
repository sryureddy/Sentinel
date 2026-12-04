/**
 * Findings list state kept in the URL query string, so filters and the current page
 * survive reloads and can be shared as links.
 *
 *   /findings?severity=critical&status=discovered&target=payments-service&page=2&size=25
 */
import type { FindingListParams } from '../api/queries.ts'
import type { FindingStatus, Severity } from '../api/types.ts'

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const satisfies Severity[]
export const STATUSES = [
  'discovered',
  'confirmed',
  'false_positive',
  'remediated',
] as const satisfies FindingStatus[]
export const PAGE_SIZES = [10, 25, 50] as const
export const DEFAULT_PAGE_SIZE: (typeof PAGE_SIZES)[number] = 25

export interface FindingFilters {
  severity?: Severity
  status?: FindingStatus
  /** Target id; maps to the API's `repository` filter. */
  target?: string
  /** 1-based page number. */
  page: number
  pageSize: number
}

function oneOf<T extends string>(values: readonly T[], value: string | null): T | undefined {
  return values.find((candidate) => candidate === value)
}

function positiveInt(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value)) return undefined
  const parsed = Number(value)
  return parsed >= 1 ? parsed : undefined
}

/** Read filters from the URL, ignoring unknown or invalid values. */
export function filtersFromSearchParams(params: URLSearchParams): FindingFilters {
  const size = positiveInt(params.get('size'))
  const target = params.get('target')?.trim()
  return {
    severity: oneOf(SEVERITIES, params.get('severity')),
    status: oneOf(STATUSES, params.get('status')),
    target: target === undefined || target === '' ? undefined : target,
    page: positiveInt(params.get('page')) ?? 1,
    pageSize: PAGE_SIZES.find((option) => option === size) ?? DEFAULT_PAGE_SIZE,
  }
}

/** Write filters to the URL, leaving out defaults to keep links short. */
export function filtersToSearchParams(filters: FindingFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.severity) params.set('severity', filters.severity)
  if (filters.status) params.set('status', filters.status)
  if (filters.target) params.set('target', filters.target)
  if (filters.page > 1) params.set('page', String(filters.page))
  if (filters.pageSize !== DEFAULT_PAGE_SIZE) params.set('size', String(filters.pageSize))
  return params
}

/** Server-side query for the current filters and page. */
export function filtersToQuery(filters: FindingFilters): FindingListParams {
  return {
    severity: filters.severity,
    status: filters.status,
    repository: filters.target,
    limit: filters.pageSize,
    offset: (filters.page - 1) * filters.pageSize,
  }
}

export function hasActiveFilters(filters: FindingFilters): boolean {
  return Boolean(filters.severity ?? filters.status ?? filters.target)
}
