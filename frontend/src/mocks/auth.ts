/**
 * Mock authentication mirroring the backend (backend/app/auth): bearer tokens, users with
 * roles, and the role -> permission matrix from backend/app/auth/roles.py.
 *
 * Demo accounts for `npm run dev:mock` (fake credentials, mock mode only):
 *   admin@sentinel.dev / sentinel-admin
 *   analyst@sentinel.dev / sentinel-analyst
 *   viewer@sentinel.dev / sentinel-viewer
 */
import type { User } from '../api/types.ts'

export type Role = 'admin' | 'analyst' | 'viewer'
export type Permission =
  'read' | 'scans:start' | 'findings:triage' | 'targets:manage' | 'users:manage'

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  viewer: ['read'],
  analyst: ['read', 'scans:start', 'findings:triage'],
  admin: ['read', 'scans:start', 'findings:triage', 'targets:manage', 'users:manage'],
}

interface MockAccount {
  user: User
  password: string
}

function account(n: number, role: Role): MockAccount {
  return {
    user: {
      id: `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      email: `${role}@sentinel.dev`,
      role,
      is_active: true,
    },
    password: `sentinel-${role}`,
  }
}

export const MOCK_ACCOUNTS: Record<Role, MockAccount> = {
  admin: account(1, 'admin'),
  analyst: account(2, 'analyst'),
  viewer: account(3, 'viewer'),
}

/** Long-lived tokens for tests, one per role. */
export const MOCK_TOKENS: Record<Role, string> = {
  admin: 'mock-token-admin',
  analyst: 'mock-token-analyst',
  viewer: 'mock-token-viewer',
}

export const MOCK_TOKEN_EXPIRES_IN = 3600

/** token -> user email */
const sessions = new Map<string, string>()
let issued = 0

export function resetMockSessions(): void {
  sessions.clear()
  issued = 0
  for (const role of Object.keys(MOCK_TOKENS) as Role[]) {
    sessions.set(MOCK_TOKENS[role], MOCK_ACCOUNTS[role].user.email)
  }
}
resetMockSessions()

export function findAccount(email: string): MockAccount | undefined {
  return Object.values(MOCK_ACCOUNTS).find((a) => a.user.email === email)
}

export function issueToken(email: string): string {
  issued += 1
  const token = `mock-session-${String(issued)}`
  sessions.set(token, email)
  return token
}

/** Make a token invalid, as if it had expired. */
export function expireToken(token: string): void {
  sessions.delete(token)
}

export function userForRequest(request: Request): User | null {
  const header = request.headers.get('Authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : ''
  const email = sessions.get(token)
  return email === undefined ? null : (findAccount(email)?.user ?? null)
}

export function hasPermission(role: string, permission: Permission): boolean {
  return (
    (ROLE_PERMISSIONS[role as Role] as readonly Permission[] | undefined)?.includes(permission) ??
    false
  )
}

/** Permission required by a request, `'authenticated'` for any signed-in user, or null if public. */
export function requiredPermission(
  method: string,
  pathname: string,
): Permission | 'authenticated' | null {
  const path = pathname.replace(/^.*\/api\/v1/, '')
  if (path === '/version' || path === '/auth/login' || path === '/auth/register') return null
  if (path === '/auth/me') return 'authenticated'
  if (path.startsWith('/users')) return 'users:manage'
  if (method === 'GET') return 'read'
  if (method === 'POST' && path === '/targets') return 'targets:manage'
  if (method === 'POST' && path === '/scans') return 'scans:start'
  if (path.startsWith('/findings/')) return 'findings:triage'
  return 'read'
}

/** `Authorization` header for raw `fetch` calls in tests. */
export function authHeaders(role: Role = 'admin'): Record<string, string> {
  return { Authorization: `Bearer ${MOCK_TOKENS[role]}` }
}
