export interface LoginLocationState {
  /** Where to go after signing in. */
  from?: string
  reason?: 'expired' | 'signed_out'
}

/** Only allow same-app paths as a post-login destination (prevents open redirects). */
export function safeRedirect(from: unknown): string {
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/'
}
