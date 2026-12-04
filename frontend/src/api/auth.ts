/**
 * In-memory access-token store and the single place where 401 responses are handled.
 *
 * The token is deliberately kept in memory only (never localStorage), so it is not exposed
 * to other scripts on the page and is cleared when the tab closes. Login/session handling
 * (#74) sets the token and registers the unauthorized handler.
 */

type Listener = () => void

let accessToken: string | null = null
const listeners = new Set<Listener>()
let unauthorizedHandler: (() => void) | null = null

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token
  listeners.forEach((listener) => {
    listener()
  })
}

export function clearAccessToken(): void {
  setAccessToken(null)
}

/** Subscribe to token changes; returns an unsubscribe function. */
export function subscribeToAccessToken(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Register what happens when the API answers 401 (e.g. redirect to login). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

/** Called by the API client for every 401 response. */
export function handleUnauthorized(): void {
  clearAccessToken()
  unauthorizedHandler?.()
}
