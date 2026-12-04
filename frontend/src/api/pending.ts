/**
 * PENDING API CONTRACT: finding status changes, history, owner and notes.
 *
 * These endpoints are proposed for #59 (status transitions + audit trail) and #62 (owner +
 * remediation notes) but do not exist in the backend yet, so they are not in the generated
 * `schema.d.ts`. They are written here in the same shape openapi-typescript generates and
 * served by the mock API until the backend ships them.
 *
 * When #59 and #62 merge: run `npm run generate:api`, switch these hooks to the generated
 * `paths` and `api` client, and delete this file. Any contract differences then show up as
 * type errors.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { createApiClient, unwrap } from './client.ts'
import type { ApiError } from './errors.ts'
import { queryKeys } from './queries.ts'
import type { Finding, FindingStatus } from './types.ts'

/** A finding as returned by the detail endpoint once #59/#62 land. */
export interface FindingDetail extends Finding {
  /** Team or person responsible for remediation (#62). */
  owner: string | null
  /** Statuses this finding may move to next, from the backend lifecycle rules (#59). */
  allowed_transitions: FindingStatus[]
}

/**
 * What the UI works with. Until #59/#62 ship, the real backend omits `owner` and
 * `allowed_transitions`; `allowed_transitions: null` means status changes are not
 * available yet, so the page degrades instead of failing.
 */
export type FindingDetailView = Omit<FindingDetail, 'owner' | 'allowed_transitions'> & {
  owner: string | null
  allowed_transitions: FindingStatus[] | null
}

function toView(finding: Partial<Pick<FindingDetail, 'owner' | 'allowed_transitions'>> & Finding) {
  return {
    ...finding,
    owner: finding.owner ?? null,
    allowed_transitions: Array.isArray(finding.allowed_transitions)
      ? finding.allowed_transitions
      : null,
  } satisfies FindingDetailView
}

export type FindingEventType = 'status_changed' | 'owner_changed' | 'note_added'

export interface FindingEvent {
  id: string
  finding_id: string
  type: FindingEventType
  /** Who made the change; "system" until authentication exists. */
  actor: string
  /** Status change comment, or the note text for `note_added`. */
  comment: string | null
  from_status: FindingStatus | null
  to_status: FindingStatus | null
  from_owner: string | null
  to_owner: string | null
  created_at: string
}

export interface FindingEventList {
  /** Newest first. */
  items: FindingEvent[]
}

export interface StatusChangeRequest {
  status: FindingStatus
  comment?: string | null
}

export interface OwnerChangeRequest {
  /** `null` (or an empty string) clears the owner. */
  owner: string | null
}

export interface NoteRequest {
  note: string
}

export const OWNER_MAX_LENGTH = 100
export const COMMENT_MAX_LENGTH = 1000
export const NOTE_MAX_LENGTH = 2000

interface Json<T> {
  headers: Record<string, unknown>
  content: { 'application/json': T }
}
type ErrorResponse = Json<{ detail?: unknown }>
interface FindingIdPath {
  query?: never
  header?: never
  path: { finding_id: string }
  cookie?: never
}
interface NoOtherMethods {
  parameters: { query?: never; header?: never; path?: never; cookie?: never }
  put?: never
  delete?: never
  options?: never
  head?: never
  trace?: never
}

/** Proposed endpoints in openapi-typescript's `paths` format. */
export interface PendingPaths {
  '/api/v1/findings/{finding_id}': NoOtherMethods & {
    get: {
      parameters: FindingIdPath
      requestBody?: never
      responses: { 200: Json<FindingDetail>; 404: ErrorResponse }
    }
    post?: never
    patch?: never
  }
  '/api/v1/findings/{finding_id}/status': NoOtherMethods & {
    get?: never
    post?: never
    patch: {
      parameters: FindingIdPath
      requestBody: { content: { 'application/json': StatusChangeRequest } }
      responses: {
        200: Json<FindingDetail>
        404: ErrorResponse
        409: ErrorResponse
        422: ErrorResponse
      }
    }
  }
  '/api/v1/findings/{finding_id}/owner': NoOtherMethods & {
    get?: never
    post?: never
    patch: {
      parameters: FindingIdPath
      requestBody: { content: { 'application/json': OwnerChangeRequest } }
      responses: { 200: Json<FindingDetail>; 404: ErrorResponse; 422: ErrorResponse }
    }
  }
  '/api/v1/findings/{finding_id}/notes': NoOtherMethods & {
    get?: never
    patch?: never
    post: {
      parameters: FindingIdPath
      requestBody: { content: { 'application/json': NoteRequest } }
      responses: { 201: Json<FindingEvent>; 404: ErrorResponse; 422: ErrorResponse }
    }
  }
  '/api/v1/findings/{finding_id}/events': NoOtherMethods & {
    get: {
      parameters: FindingIdPath
      requestBody?: never
      responses: { 200: Json<FindingEventList>; 404: ErrorResponse }
    }
    post?: never
    patch?: never
  }
}

/** Same base URL, auth header and 401 handling as the main client. */
const pendingApi = createApiClient<PendingPaths>()

export const pendingQueryKeys = {
  detail: (findingId: string) => [...queryKeys.findings.detail(findingId), 'full'] as const,
  events: (findingId: string) => [...queryKeys.findings.detail(findingId), 'events'] as const,
}

const path = (findingId: string) => ({ params: { path: { finding_id: findingId } } })

export function useFindingDetail(findingId: string) {
  return useQuery<FindingDetailView, ApiError>({
    queryKey: pendingQueryKeys.detail(findingId),
    queryFn: async ({ signal }) =>
      toView(
        await unwrap(
          pendingApi.GET('/api/v1/findings/{finding_id}', { ...path(findingId), signal }),
        ),
      ),
    enabled: findingId !== '',
  })
}

export function useFindingEvents(findingId: string) {
  return useQuery<FindingEventList, ApiError>({
    queryKey: pendingQueryKeys.events(findingId),
    queryFn: ({ signal }) =>
      unwrap(
        pendingApi.GET('/api/v1/findings/{finding_id}/events', { ...path(findingId), signal }),
      ),
    enabled: findingId !== '',
  })
}

/** After any change: refresh this finding, its history and every findings list. */
function useRefreshFinding(findingId: string) {
  const queryClient = useQueryClient()
  return async (updated?: FindingDetail) => {
    if (updated) queryClient.setQueryData(pendingQueryKeys.detail(findingId), toView(updated))
    await queryClient.invalidateQueries({ queryKey: queryKeys.findings.all })
  }
}

export function useChangeFindingStatus(findingId: string) {
  const refresh = useRefreshFinding(findingId)
  return useMutation<FindingDetail, ApiError, StatusChangeRequest>({
    mutationFn: (body) =>
      unwrap(
        pendingApi.PATCH('/api/v1/findings/{finding_id}/status', { ...path(findingId), body }),
      ),
    onSuccess: (finding) => refresh(finding),
  })
}

export function useChangeFindingOwner(findingId: string) {
  const refresh = useRefreshFinding(findingId)
  return useMutation<FindingDetail, ApiError, OwnerChangeRequest>({
    mutationFn: (body) =>
      unwrap(pendingApi.PATCH('/api/v1/findings/{finding_id}/owner', { ...path(findingId), body })),
    onSuccess: (finding) => refresh(finding),
  })
}

export function useAddFindingNote(findingId: string) {
  const refresh = useRefreshFinding(findingId)
  return useMutation<FindingEvent, ApiError, NoteRequest>({
    mutationFn: (body) =>
      unwrap(pendingApi.POST('/api/v1/findings/{finding_id}/notes', { ...path(findingId), body })),
    onSuccess: () => refresh(),
  })
}
