/**
 * TanStack Query hooks for every backend endpoint. Components use these hooks instead of
 * calling the client directly, so caching, invalidation and errors behave the same
 * everywhere. Failed calls reject with an `ApiError`.
 */
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from '@tanstack/react-query'

import { api, unwrap } from './client.ts'
import type { ApiError } from './errors.ts'
import type { paths } from './schema.d.ts'
import type {
  Finding,
  FindingEvent,
  FindingEventList,
  FindingList,
  FindingNoteCreate,
  FindingOwnerUpdate,
  FindingStatusUpdate,
  FindingSummary,
  RepositoryTarget,
  Scan,
  ScanCreateRequest,
  ScanList,
  ScanStatus,
  TargetList,
  User,
} from './types.ts'

// Parameter types come from API paths (not operation ids) so they stay stable if the
// backend renames operations.
export type FindingListParams = NonNullable<paths['/api/v1/findings']['get']['parameters']['query']>
export type ScanListParams = NonNullable<paths['/api/v1/scans']['get']['parameters']['query']>

type QueryOptions<T> = Omit<UseQueryOptions<T, ApiError>, 'queryKey' | 'queryFn'>

export const queryKeys = {
  findings: {
    all: ['findings'] as const,
    list: (params: FindingListParams) => ['findings', 'list', params] as const,
    detail: (findingId: string) => ['findings', 'detail', findingId] as const,
    events: (findingId: string) => ['findings', 'detail', findingId, 'events'] as const,
    summary: () => ['findings', 'summary'] as const,
  },
  auth: {
    me: () => ['auth', 'me'] as const,
  },
  targets: {
    all: ['targets'] as const,
    list: () => ['targets', 'list'] as const,
    detail: (targetId: string) => ['targets', 'detail', targetId] as const,
  },
  scans: {
    all: ['scans'] as const,
    list: (params: ScanListParams) => ['scans', 'list', params] as const,
    detail: (scanId: string) => ['scans', 'detail', scanId] as const,
  },
}

// Findings

export function useFindings(
  params: FindingListParams = {},
  options: QueryOptions<FindingList> = {},
) {
  return useQuery<FindingList, ApiError>({
    queryKey: queryKeys.findings.list(params),
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/findings', { params: { query: params }, signal })),
    ...options,
  })
}

export function useFinding(findingId: string, options: QueryOptions<Finding> = {}) {
  return useQuery<Finding, ApiError>({
    queryKey: queryKeys.findings.detail(findingId),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/findings/{finding_id}', {
          params: { path: { finding_id: findingId } },
          signal,
        }),
      ),
    enabled: findingId !== '',
    ...options,
  })
}

const findingPath = (findingId: string) => ({ params: { path: { finding_id: findingId } } })

export function useFindingEvents(findingId: string, options: QueryOptions<FindingEventList> = {}) {
  return useQuery<FindingEventList, ApiError>({
    queryKey: queryKeys.findings.events(findingId),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/findings/{finding_id}/events', { ...findingPath(findingId), signal }),
      ),
    enabled: findingId !== '',
    ...options,
  })
}

export function useFindingSummary(options: QueryOptions<FindingSummary> = {}) {
  return useQuery<FindingSummary, ApiError>({
    queryKey: queryKeys.findings.summary(),
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/findings/summary', { signal })),
    ...options,
  })
}

export type FindingCountParams = Omit<FindingListParams, 'limit' | 'offset'>

/**
 * Server-side counts of findings matching each filter set. Each query asks for one item and
 * reads the list's `total`, so the counting happens in the database, not the browser.
 */
export function useFindingCounts(filters: readonly FindingCountParams[]) {
  return useQueries({
    queries: filters.map((params) => {
      const query: FindingListParams = { ...params, limit: 1, offset: 0 }
      return {
        queryKey: queryKeys.findings.list(query),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          unwrap(api.GET('/api/v1/findings', { params: { query }, signal })),
      }
    }),
    combine: (results) => ({
      totals: results.map((result) => result.data?.total),
      isPending: results.some((result) => result.isPending),
      isError: results.some((result) => result.isError),
      refetch: () => Promise.all(results.map((result) => result.refetch())),
    }),
  })
}

/** After a change: store the updated finding and refresh its history, lists and summary. */
function useRefreshFinding(findingId: string) {
  const queryClient = useQueryClient()
  return async (updated?: Finding) => {
    if (updated) queryClient.setQueryData(queryKeys.findings.detail(findingId), updated)
    await queryClient.invalidateQueries({ queryKey: queryKeys.findings.all })
  }
}

export function useChangeFindingStatus(findingId: string) {
  const refresh = useRefreshFinding(findingId)
  return useMutation<Finding, ApiError, FindingStatusUpdate>({
    mutationFn: (body) =>
      unwrap(
        api.PATCH('/api/v1/findings/{finding_id}/status', { ...findingPath(findingId), body }),
      ),
    onSuccess: (finding) => refresh(finding),
  })
}

export function useChangeFindingOwner(findingId: string) {
  const refresh = useRefreshFinding(findingId)
  return useMutation<Finding, ApiError, FindingOwnerUpdate>({
    mutationFn: (body) =>
      unwrap(api.PATCH('/api/v1/findings/{finding_id}/owner', { ...findingPath(findingId), body })),
    onSuccess: (finding) => refresh(finding),
  })
}

export function useAddFindingNote(findingId: string) {
  const refresh = useRefreshFinding(findingId)
  return useMutation<FindingEvent, ApiError, FindingNoteCreate>({
    mutationFn: (body) =>
      unwrap(api.POST('/api/v1/findings/{finding_id}/notes', { ...findingPath(findingId), body })),
    onSuccess: () => refresh(),
  })
}

// Targets

export function useTargets(options: QueryOptions<TargetList> = {}) {
  return useQuery<TargetList, ApiError>({
    queryKey: queryKeys.targets.list(),
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/targets', { signal })),
    ...options,
  })
}

export function useTarget(targetId: string, options: QueryOptions<RepositoryTarget> = {}) {
  return useQuery<RepositoryTarget, ApiError>({
    queryKey: queryKeys.targets.detail(targetId),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/targets/{target_id}', {
          params: { path: { target_id: targetId } },
          signal,
        }),
      ),
    enabled: targetId !== '',
    ...options,
  })
}

export function useRegisterTarget() {
  const queryClient = useQueryClient()
  return useMutation<RepositoryTarget, ApiError, RepositoryTarget>({
    mutationFn: (target) => unwrap(api.POST('/api/v1/targets', { body: target })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.targets.all }),
  })
}

// Scans

export function useScans(params: ScanListParams = {}, options: QueryOptions<ScanList> = {}) {
  return useQuery<ScanList, ApiError>({
    queryKey: queryKeys.scans.list(params),
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/scans', { params: { query: params }, signal })),
    ...options,
  })
}

/** Scan status. Pass `refetchInterval` in options to poll until the scan finishes. */
export function useScan(scanId: string, options: QueryOptions<ScanStatus> = {}) {
  return useQuery<ScanStatus, ApiError>({
    queryKey: queryKeys.scans.detail(scanId),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/scans/{scan_id}', {
          params: { path: { scan_id: scanId } },
          signal,
        }),
      ),
    enabled: scanId !== '',
    ...options,
  })
}

export function useStartScan() {
  const queryClient = useQueryClient()
  return useMutation<Scan, ApiError, ScanCreateRequest>({
    mutationFn: (request) => unwrap(api.POST('/api/v1/scans', { body: request })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.scans.all }),
  })
}

/** True once a scan has reached a final state; useful as a polling stop condition. */
export function isScanFinished(scan: Pick<ScanStatus, 'status'> | undefined): boolean {
  return scan?.status === 'completed' || scan?.status === 'failed'
}

// Authentication

/** The signed-in user. Fails with an `unauthorized` ApiError without a valid token. */
export async function fetchCurrentUser(signal?: AbortSignal): Promise<User> {
  return unwrap(api.GET('/api/v1/auth/me', { signal }))
}
