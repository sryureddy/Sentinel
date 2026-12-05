/**
 * Consistent error type for every failed API call.
 *
 * Messages are safe to show to users: backend `detail` strings are used for 4xx responses,
 * while 5xx and network failures get generic messages so server internals never surface.
 */

export type ApiErrorKind =
  | 'validation' // 400 / 422
  | 'unauthorized' // 401
  | 'forbidden' // 403
  | 'not_found' // 404
  | 'conflict' // 409
  | 'server' // 5xx
  | 'network' // request never got a response
  | 'unknown' // any other status

export interface FieldError {
  /** Dotted path of the invalid field without its location prefix, e.g. `url` or `options.scan_history`. */
  field: string
  message: string
}

const DEFAULT_MESSAGES: Record<ApiErrorKind, string> = {
  validation: 'Some of the information provided is invalid.',
  unauthorized: 'Your session has expired. Please sign in again.',
  forbidden: 'You do not have permission to do that.',
  not_found: 'The requested item was not found.',
  conflict: 'This conflicts with an existing item.',
  server: 'The server is temporarily unavailable. Please try again.',
  network: 'Could not reach the server. Check your connection and try again.',
  unknown: 'Something went wrong. Please try again.',
}

const LOCATION_PREFIXES = new Set(['body', 'query', 'path', 'header', 'cookie'])

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  /** HTTP status, or null for network errors. */
  readonly status: number | null
  readonly fieldErrors: FieldError[]

  constructor(
    kind: ApiErrorKind,
    options: { status?: number | null; message?: string; fieldErrors?: FieldError[] } = {},
  ) {
    super(options.message ?? DEFAULT_MESSAGES[kind])
    this.name = 'ApiError'
    this.kind = kind
    this.status = options.status ?? null
    this.fieldErrors = options.fieldErrors ?? []
  }

  static network(): ApiError {
    return new ApiError('network')
  }

  /** Message for a given field, if the server rejected it. */
  fieldError(field: string): string | undefined {
    return this.fieldErrors.find((error) => error.field === field)?.message
  }
}

export function kindForStatus(status: number): ApiErrorKind {
  if (status === 400 || status === 422) return 'validation'
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status >= 500) return 'server'
  return 'unknown'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Pydantic prefixes custom errors with "Value error, "; show users just the sentence. */
function cleanMessage(message: string): string {
  const text = message.replace(/^Value error,\s*/, '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function parseFieldErrors(detail: unknown[]): FieldError[] {
  return detail.flatMap((item) => {
    if (!isRecord(item) || typeof item.msg !== 'string' || !Array.isArray(item.loc)) return []
    const path = item.loc.map(String)
    const field = (LOCATION_PREFIXES.has(path[0] ?? '') ? path.slice(1) : path).join('.')
    return [{ field, message: cleanMessage(item.msg) }]
  })
}

/** Build an ApiError from a non-2xx response status and its parsed body. */
export function apiErrorFromResponse(status: number, body: unknown): ApiError {
  const kind = kindForStatus(status)
  const detail = isRecord(body) ? body.detail : undefined

  // Never surface server-side error text.
  if (kind === 'server' || kind === 'unknown') {
    return new ApiError(kind, { status })
  }

  if (Array.isArray(detail)) {
    return new ApiError(kind, { status, fieldErrors: parseFieldErrors(detail) })
  }

  if (typeof detail === 'string' && detail.trim() !== '') {
    return new ApiError(kind, { status, message: detail })
  }

  return new ApiError(kind, { status })
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}
