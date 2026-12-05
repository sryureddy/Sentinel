/**
 * Mock Service Worker handlers for every backend endpoint the frontend uses. They mirror
 * the real API's status codes and error shapes (see backend/app/api/v1) so the UI can be
 * built and tested without a running backend.
 *
 * Paths start with `*` so they match regardless of VITE_API_BASE_URL.
 */
import { http, HttpResponse } from 'msw'

import type {
  LoginRequest,
  Token,
  Finding,
  FindingEvent,
  FindingEventList,
  FindingNoteCreate,
  FindingOwnerUpdate,
  FindingStatusUpdate,
  FindingList,
  FindingSummary,
  RepositoryTarget,
  Scan,
  ScanCreateRequest,
  ScanList,
  ScanStatus,
  TargetList,
  ValidationErrorResponse,
} from '../api/types.ts'
import { COMMENT_MAX_LENGTH, NOTE_MAX_LENGTH, OWNER_MAX_LENGTH } from '../findings/limits.ts'
import {
  findAccount,
  hasPermission,
  issueToken,
  MOCK_TOKEN_EXPIRES_IN,
  requiredPermission,
  userForRequest,
} from './auth.ts'
import {
  validateBranch,
  validateRepositoryLocation,
  validateTargetId,
} from '../targets/validation.ts'
import { db, nextUuid } from './data.ts'
import { ALLOWED_TRANSITIONS } from './lifecycle.ts'

const MAX_LIMIT = 200
const PROVIDERS = new Set(['github', 'gitlab', 'bitbucket', 'generic_git'])
/** Scanners registered by the backend (backend/app/scans/configuration.py). */
const KNOWN_SCANNERS = new Set(['git'])
const EXPOSURES = new Set(['local', 'internal', 'public'])
/** Polls after which a newly started mock scan reports running, then completed. */
function isFindingStatus(value: unknown): value is Finding['status'] {
  return typeof value === 'string' && Object.hasOwn(ALLOWED_TRANSITIONS, value)
}
const RUNNING_AFTER_POLLS = 1
const COMPLETED_AFTER_POLLS = 2

type Loc = (string | number)[]

function validationError(errors: { loc: Loc; msg: string; type?: string }[]) {
  const body: ValidationErrorResponse = {
    detail: errors.map(({ loc, msg, type = 'value_error' }) => ({ loc, msg, type })),
  }
  return HttpResponse.json(body, { status: 422 })
}

function detail(status: number, message: string) {
  return HttpResponse.json({ detail: message }, { status })
}

/** Parse limit/offset the way FastAPI does, returning a 422 response on invalid input. */
function pagination(url: URL) {
  const limit = Number(url.searchParams.get('limit') ?? 50)
  const offset = Number(url.searchParams.get('offset') ?? 0)
  const errors: { loc: Loc; msg: string }[] = []
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    errors.push({
      loc: ['query', 'limit'],
      msg: `Input should be between 1 and ${String(MAX_LIMIT)}`,
    })
  }
  if (!Number.isInteger(offset) || offset < 0) {
    errors.push({ loc: ['query', 'offset'], msg: 'Input should be greater than or equal to 0' })
  }
  return { limit, offset, error: errors.length > 0 ? validationError(errors) : null }
}

function advanceScan(scan: ScanStatus): ScanStatus {
  if (scan.status !== 'pending' && scan.status !== 'running') return scan
  const polls = (db.scanPolls.get(scan.scan_id) ?? 0) + 1
  db.scanPolls.set(scan.scan_id, polls)
  const now = new Date().toISOString()
  if (polls >= COMPLETED_AFTER_POLLS) {
    const count = db.findings.filter((f) => f.repository === scan.target_id).length
    Object.assign(scan, { status: 'completed', completed_at: now, finding_count: count })
  } else if (polls >= RUNNING_AFTER_POLLS) {
    Object.assign(scan, { status: 'running', started_at: scan.started_at ?? now })
  }
  return scan
}

// Findings: status changes, history, owner and notes

function recordEvent(
  finding: Finding,
  fields: Partial<FindingEvent> & Pick<FindingEvent, 'type'>,
): FindingEvent {
  const event: FindingEvent = {
    id: nextUuid('4'),
    finding_id: finding.id,
    actor: 'system',
    comment: null,
    from_status: null,
    to_status: null,
    from_owner: null,
    to_owner: null,
    created_at: new Date().toISOString(),
    ...fields,
  }
  db.events.push(event)
  return event
}

function findFinding(id: unknown): Finding | undefined {
  return db.findings.find((f) => f.id === id)
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

const findingDetailHandlers = [
  // Registered before /findings/:findingId so "summary" is not treated as an id.
  http.get('*/api/v1/findings/summary', ({ request }) => {
    const targetId = new URL(request.url).searchParams.get('target_id')
    const findings =
      targetId === null ? db.findings : db.findings.filter((f) => f.repository === targetId)
    // Like the backend, every severity and status is present, even when its count is 0.
    const bySeverity: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0 }
    const byStatus: Record<string, number> = Object.fromEntries(
      Object.keys(ALLOWED_TRANSITIONS).map((status) => [status, 0]),
    )
    const byTarget = new Map<string, number>()
    for (const finding of findings) {
      bySeverity[finding.severity] = (bySeverity[finding.severity] ?? 0) + 1
      byStatus[finding.status] = (byStatus[finding.status] ?? 0) + 1
      byTarget.set(finding.repository, (byTarget.get(finding.repository) ?? 0) + 1)
    }
    const body: FindingSummary = {
      total: findings.length,
      by_severity: bySeverity,
      by_status: byStatus,
      by_target: [...byTarget].map(([target_id, count]) => ({ target_id, count })),
    }
    return HttpResponse.json(body)
  }),

  http.get('*/api/v1/findings/:findingId', ({ params }) => {
    const finding = findFinding(params.findingId)
    return finding ? HttpResponse.json(finding) : detail(404, 'Finding not found')
  }),

  http.get('*/api/v1/findings/:findingId/events', ({ params }) => {
    const finding = findFinding(params.findingId)
    if (!finding) return detail(404, 'Finding not found')
    const body: FindingEventList = {
      items: db.events
        .filter((e) => e.finding_id === finding.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id)),
    }
    return HttpResponse.json(body)
  }),

  http.patch('*/api/v1/findings/:findingId/status', async ({ params, request }) => {
    const input = (await request.json()) as Partial<FindingStatusUpdate>
    const errors: { loc: Loc; msg: string }[] = []
    if (!isFindingStatus(input.status)) {
      errors.push({ loc: ['body', 'status'], msg: 'Input should be a valid finding status' })
    }
    const comment = optionalText(input.comment)
    if (comment !== null && comment.length > COMMENT_MAX_LENGTH) {
      errors.push({
        loc: ['body', 'comment'],
        msg: `String should have at most ${String(COMMENT_MAX_LENGTH)} characters`,
      })
    }
    if (errors.length > 0) return validationError(errors)

    const finding = findFinding(params.findingId)
    if (!finding) return detail(404, 'Finding not found')
    const next = input.status
    if (!isFindingStatus(next)) return validationError([])
    if (!ALLOWED_TRANSITIONS[finding.status].includes(next)) {
      return detail(409, `Cannot change status from ${finding.status} to ${next}`)
    }

    recordEvent(finding, {
      type: 'status_changed',
      from_status: finding.status,
      to_status: next,
      comment,
    })
    // allowed_transitions is read-only in the API type (computed by the backend).
    Object.assign(finding, {
      status: next,
      allowed_transitions: [...ALLOWED_TRANSITIONS[next]],
      updated_at: new Date().toISOString(),
    })
    return HttpResponse.json(finding)
  }),

  http.patch('*/api/v1/findings/:findingId/owner', async ({ params, request }) => {
    const input = (await request.json()) as Partial<FindingOwnerUpdate>
    if (input.owner !== null && typeof input.owner !== 'string') {
      return validationError([{ loc: ['body', 'owner'], msg: 'Field required' }])
    }
    const owner = optionalText(input.owner)
    if (owner !== null && owner.length > OWNER_MAX_LENGTH) {
      return validationError([
        {
          loc: ['body', 'owner'],
          msg: `String should have at most ${String(OWNER_MAX_LENGTH)} characters`,
        },
      ])
    }

    const finding = findFinding(params.findingId)
    if (!finding) return detail(404, 'Finding not found')
    const previous = finding.owner
    if (previous !== owner) {
      finding.owner = owner
      recordEvent(finding, { type: 'owner_changed', from_owner: previous, to_owner: owner })
      finding.updated_at = new Date().toISOString()
    }
    return HttpResponse.json(finding)
  }),

  http.post('*/api/v1/findings/:findingId/notes', async ({ params, request }) => {
    const input = (await request.json()) as Partial<FindingNoteCreate>
    const note = optionalText(input.note)
    if (note === null) {
      return validationError([
        { loc: ['body', 'note'], msg: 'String should have at least 1 character' },
      ])
    }
    if (note.length > NOTE_MAX_LENGTH) {
      return validationError([
        {
          loc: ['body', 'note'],
          msg: `String should have at most ${String(NOTE_MAX_LENGTH)} characters`,
        },
      ])
    }

    const finding = findFinding(params.findingId)
    if (!finding) return detail(404, 'Finding not found')
    return HttpResponse.json(recordEvent(finding, { type: 'note_added', comment: note }), {
      status: 201,
    })
  }),
]

// Authentication

const authHandlers = [
  /**
   * Runs before every other handler: answers 401/403 like the backend's auth dependencies,
   * otherwise returns nothing so the request continues to the endpoint handler.
   */
  http.all('*/api/v1/*', ({ request }) => {
    const required = requiredPermission(request.method, new URL(request.url).pathname)
    if (required === null) return undefined
    if (!request.headers.has('Authorization')) {
      return HttpResponse.json({ detail: 'Not authenticated' }, { status: 401 })
    }
    const user = userForRequest(request)
    if (user === null) {
      return HttpResponse.json(
        { detail: 'Invalid or expired authentication token' },
        { status: 401 },
      )
    }
    if (required !== 'authenticated' && !hasPermission(user.role, required)) {
      return detail(403, 'Insufficient permissions')
    }
    return undefined
  }),

  http.post('*/api/v1/auth/login', async ({ request }) => {
    const input = (await request.json()) as Partial<LoginRequest>
    const errors: { loc: Loc; msg: string }[] = []
    if (typeof input.email !== 'string' || input.email.trim().length < 3) {
      errors.push({ loc: ['body', 'email'], msg: 'String should have at least 3 characters' })
    }
    if (typeof input.password !== 'string' || input.password === '') {
      errors.push({ loc: ['body', 'password'], msg: 'String should have at least 1 character' })
    }
    if (errors.length > 0) return validationError(errors)

    const account = findAccount((input.email ?? '').trim().toLowerCase())
    if (!account || account.password !== input.password) {
      return HttpResponse.json({ detail: 'Invalid email or password' }, { status: 401 })
    }
    const body: Token = {
      access_token: issueToken(account.user.email),
      token_type: 'bearer',
      expires_in: MOCK_TOKEN_EXPIRES_IN,
    }
    return HttpResponse.json(body)
  }),

  http.get('*/api/v1/auth/me', ({ request }) => HttpResponse.json(userForRequest(request))),
]

export const handlers = [
  ...authHandlers,
  ...findingDetailHandlers,

  http.get('*/health', () => HttpResponse.json({ status: 'ok', database: 'connected' })),

  http.get('*/api/v1/version', () => HttpResponse.json({ api_version: 'v1' })),

  // Findings

  http.get('*/api/v1/findings', ({ request }) => {
    const url = new URL(request.url)
    const { limit, offset, error } = pagination(url)
    if (error) return error

    const filters = ['severity', 'status', 'source', 'repository'] as const
    const items = db.findings
      .filter((finding) =>
        filters.every((key) => {
          const value = url.searchParams.get(key)
          return value === null || finding[key] === value
        }),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))

    const body: FindingList = {
      items: items.slice(offset, offset + limit),
      total: items.length,
      limit,
      offset,
    }
    return HttpResponse.json(body)
  }),

  // Targets

  http.get('*/api/v1/targets', () => {
    const body: TargetList = { items: [...db.targets].sort((a, b) => a.id.localeCompare(b.id)) }
    return HttpResponse.json(body)
  }),

  http.post('*/api/v1/targets', async ({ request }) => {
    const input = (await request.json()) as Record<string, unknown>
    const text = (key: string) => (typeof input[key] === 'string' ? input[key].trim() : '')
    const errors: { loc: Loc; msg: string }[] = []
    const add = (field: string, message: string | undefined) => {
      if (message !== undefined)
        errors.push({ loc: ['body', field], msg: `Value error, ${message}` })
    }
    add('id', validateTargetId(text('id')))
    if (!PROVIDERS.has(text('provider'))) {
      errors.push({ loc: ['body', 'provider'], msg: 'Input should be a supported provider' })
    }
    add('url', validateRepositoryLocation(text('url')))
    if (input.default_branch !== undefined && input.default_branch !== null) {
      add(
        'default_branch',
        validateBranch(text('default_branch')) ??
          (text('default_branch') === '' ? 'default branch must not be empty' : undefined),
      )
    }
    const extra = Object.keys(input).filter(
      (key) => !['id', 'provider', 'url', 'default_branch'].includes(key),
    )
    for (const key of extra)
      errors.push({ loc: ['body', key], msg: 'Extra inputs are not permitted' })
    if (errors.length > 0) return validationError(errors)

    const created: RepositoryTarget = {
      id: text('id'),
      provider: text('provider') as RepositoryTarget['provider'],
      url: text('url'),
      default_branch: text('default_branch') === '' ? null : text('default_branch'),
    }
    if (db.targets.some((t) => t.id === created.id)) return detail(409, 'Target already exists')
    db.targets.push(created)
    return HttpResponse.json(created, {
      status: 201,
      headers: { Location: `/api/v1/targets/${created.id}` },
    })
  }),

  http.get('*/api/v1/targets/:targetId', ({ params }) => {
    const target = db.targets.find((t) => t.id === params.targetId)
    return target ? HttpResponse.json(target) : detail(404, 'Target not found')
  }),

  // Scans

  http.get('*/api/v1/scans', ({ request }) => {
    const url = new URL(request.url)
    const { limit, offset, error } = pagination(url)
    if (error) return error

    const targetId = url.searchParams.get('target_id')
    const status = url.searchParams.get('status')
    const items = db.scans
      .filter(
        (s) =>
          (targetId === null || s.target_id === targetId) &&
          (status === null || s.status === status),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))

    const body: ScanList = {
      items: items.slice(offset, offset + limit),
      total: items.length,
      limit,
      offset,
    }
    return HttpResponse.json(body)
  }),

  http.post('*/api/v1/scans', async ({ request }) => {
    const input = (await request.json()) as Partial<ScanCreateRequest>
    const errors: { loc: Loc; msg: string }[] = []
    if (typeof input.target_id !== 'string' || input.target_id === '') {
      errors.push({ loc: ['body', 'target_id'], msg: 'Field required' })
    }
    if (!Array.isArray(input.scanners) || input.scanners.length === 0) {
      errors.push({ loc: ['body', 'scanners'], msg: 'List should have at least 1 item' })
    }
    if (typeof input.exposure !== 'string' || !EXPOSURES.has(input.exposure)) {
      errors.push({
        loc: ['body', 'exposure'],
        msg: "Input should be 'local', 'internal' or 'public'",
      })
    }
    if (errors.length > 0) return validationError(errors)

    const targetId = input.target_id ?? ''
    if (!db.targets.some((t) => t.id === targetId)) return detail(404, 'Target not found')
    const unknown = (input.scanners ?? []).filter((name) => !KNOWN_SCANNERS.has(name))
    if (unknown.length > 0) return detail(422, `unknown scanner(s): ${unknown.join(', ')}`)

    const scan: ScanStatus = {
      scan_id: nextUuid('2'),
      execution_id: nextUuid('3'),
      target_id: targetId,
      status: 'pending',
      created_at: new Date().toISOString(),
      started_at: null,
      completed_at: null,
      failed_at: null,
      finding_count: 0,
      error: null,
    }
    db.scans.push(scan)

    const body: Scan = {
      scan_id: scan.scan_id,
      execution_id: scan.execution_id,
      target_id: scan.target_id,
      status: scan.status,
    }
    return HttpResponse.json(body, {
      status: 202,
      headers: { Location: `/api/v1/scans/${scan.scan_id}` },
    })
  }),

  http.get('*/api/v1/scans/:scanId', ({ params }) => {
    const scan = db.scans.find((s) => s.scan_id === params.scanId)
    return scan ? HttpResponse.json(advanceScan(scan)) : detail(404, 'Scan not found')
  }),
]
