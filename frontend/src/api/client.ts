/**
 * The single typed client for all backend calls.
 *
 * Built on `openapi-fetch` with the generated `paths` type, so URLs, parameters, request
 * bodies and responses are all checked against the backend contract.
 */
import createClient, { type Client, type Middleware } from 'openapi-fetch'

import { config } from '../config.ts'
import { getAccessToken, handleUnauthorized } from './auth.ts'
import { ApiError, apiErrorFromResponse } from './errors.ts'
import type { paths } from './schema.d.ts'

export type ApiClient = Client<paths>

const LOGIN_PATH = '/api/v1/auth/login'

export interface ApiClientOptions {
  baseUrl?: string
  getToken?: () => string | null
  onUnauthorized?: () => void
}

/**
 * Create a client. The type parameter defaults to the generated `paths`; it can be set to a
 * hand-written paths type for endpoints that are agreed but not yet in the backend.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- mirrors openapi-fetch's constraint
export function createApiClient<P extends {} = paths>({
  baseUrl = config.apiBaseUrl,
  getToken = getAccessToken,
  onUnauthorized = handleUnauthorized,
}: ApiClientOptions = {}): Client<P> {
  const client = createClient<P>({
    baseUrl,
    // Resolve fetch per request so test/mocking interceptors installed later are honoured.
    fetch: (request) => globalThis.fetch(request),
  })

  const middleware: Middleware = {
    onRequest({ request }) {
      const token = getToken()
      if (token !== null && token !== '') {
        request.headers.set('Authorization', `Bearer ${token}`)
      }
      return request
    },
    onResponse({ request, response }) {
      // A failed sign-in is a wrong password, not an expired session.
      if (response.status === 401 && !new URL(request.url).pathname.endsWith(LOGIN_PATH)) {
        onUnauthorized()
      }
      return response
    },
  }
  client.use(middleware)

  return client
}

/** Shared client used by the query hooks. */
export const api: ApiClient = createApiClient()

interface FetchResult<T> {
  data?: T
  error?: unknown
  response: Response
}

/**
 * Await an `api.GET/POST/...` call and return its data, or throw an {@link ApiError}.
 *
 *   const finding = await unwrap(api.GET('/api/v1/findings/{finding_id}', { params }))
 */
export async function unwrap<T>(call: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>
  try {
    result = await call
  } catch (error) {
    // Let cancellations (e.g. a query unmounting) propagate unchanged.
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw ApiError.network()
  }

  if (!result.response.ok || result.error !== undefined) {
    throw apiErrorFromResponse(result.response.status, result.error)
  }
  return result.data as T
}
