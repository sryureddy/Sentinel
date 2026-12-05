/**
 * Scan history state kept in the URL, e.g. /scans?target=payments-service&status=failed&page=2.
 * `target` also pre-selects the target in the start-scan form (links from the Targets page).
 */
import type { ScanListParams } from '../api/queries.ts'
import type { ScanExecutionStatus } from '../api/types.ts'

export const SCAN_STATUSES = [
  'pending',
  'running',
  'completed',
  'failed',
] as const satisfies ScanExecutionStatus[]
export const SCAN_PAGE_SIZE = 20

export interface ScanFilters {
  target?: string
  status?: ScanExecutionStatus
  /** 1-based page number. */
  page: number
}

export function scanFiltersFromSearchParams(params: URLSearchParams): ScanFilters {
  const target = params.get('target')?.trim()
  const status = SCAN_STATUSES.find((value) => value === params.get('status'))
  const page = params.get('page') ?? ''
  return {
    target: target === undefined || target === '' ? undefined : target,
    status,
    page: /^\d+$/.test(page) && Number(page) >= 1 ? Number(page) : 1,
  }
}

export function scanFiltersToSearchParams(filters: ScanFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.target) params.set('target', filters.target)
  if (filters.status) params.set('status', filters.status)
  if (filters.page > 1) params.set('page', String(filters.page))
  return params
}

export function scanFiltersToQuery(filters: ScanFilters): ScanListParams {
  return {
    target_id: filters.target,
    status: filters.status,
    limit: SCAN_PAGE_SIZE,
    offset: (filters.page - 1) * SCAN_PAGE_SIZE,
  }
}
