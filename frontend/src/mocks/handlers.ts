/**
 * Mock Service Worker handlers for every backend endpoint the frontend uses. They mirror
 * the real API's status codes and error shapes (see backend/app/api/v1) so the UI can be
 * built and tested without a running backend.
 *
 * Paths start with `*` so they match regardless of VITE_API_BASE_URL.
 */
import { http, HttpResponse } from 'msw'

import {
  COMMENT_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  OWNER_MAX_LENGTH,
  type FindingDetail,
  type FindingEvent,
  type FindingEventList,
  type NoteRequest,
  type OwnerChangeRequest,
  type StatusChangeRequest,
} from '../api/pending.ts'
import type {
  Finding,
  FindingList,
  RepositoryTarget,
  Scan,
  ScanCreateRequest,
  ScanList,
  ScanStatus,
  TargetList,
  ValidationErrorResponse,
} from '../api/types.ts'
import { db, nextUuid } from './data.ts'
import { ALLOWED_TRANSITIONS } from './lifecycle.ts'

const MAX_LIMIT = 200
const TARGET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const PROVIDERS = new Set(['github', 'gitlab', 'bitbucket', 'generic_git'])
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

// Findings: pending contract for #59/#62 (see src/api/pending.ts)

function toDetail(finding: Finding): FindingDetail {
  return {
    ...finding,
    owner: db.owners.get(finding.id) ?? null,
    allowed_transitions: [...ALLOWED_TRANSITIONS[finding.status]],
  }
}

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
  http.get('*/api/v1/findings/:findingId', ({ params }) => {
    const finding = findFinding(params.findingId)
    return finding ? HttpResponse.json(toDetail(finding)) : detail(404, 'Finding not found')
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
    const input = (await request.json()) as Partial<StatusChangeRequest>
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
    finding.status = next
    finding.updated_at = new Date().toISOString()
    return HttpResponse.json(toDetail(finding))
  }),

  http.patch('*/api/v1/findings/:findingId/owner', async ({ params, request }) => {
    const input = (await request.json()) as Partial<OwnerChangeRequest>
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
    const previous = db.owners.get(finding.id) ?? null
    if (previous !== owner) {
      if (owner === null) db.owners.delete(finding.id)
      else db.owners.set(finding.id, owner)
      recordEvent(finding, { type: 'owner_changed', from_owner: previous, to_owner: owner })
      finding.updated_at = new Date().toISOString()
    }
    return HttpResponse.json(toDetail(finding))
  }),

  http.post('*/api/v1/findings/:findingId/notes', async ({ params, request }) => {
    const input = (await request.json()) as Partial<NoteRequest>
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

export const handlers = [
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
    const input = (await request.json()) as Partial<RepositoryTarget>
    const errors: { loc: Loc; msg: string }[] = []
    if (typeof input.id !== 'string' || !TARGET_ID_PATTERN.test(input.id)) {
      errors.push({ loc: ['body', 'id'], msg: 'Value error, invalid target id' })
    }
    if (typeof input.provider !== 'string' || !PROVIDERS.has(input.provider)) {
      errors.push({ loc: ['body', 'provider'], msg: 'Input should be a supported provider' })
    }
    if (typeof input.url !== 'string' || input.url.trim() === '') {
      errors.push({ loc: ['body', 'url'], msg: 'Field required' })
    } else if (/^https?:\/\/[^/]*@/i.test(input.url)) {
      errors.push({
        loc: ['body', 'url'],
        msg: 'Value error, repository URL must not contain credentials',
      })
    }
    if (errors.length > 0) return validationError(errors)

    const target = input as RepositoryTarget
    if (db.targets.some((t) => t.id === target.id)) return detail(409, 'Target already exists')

    const created: RepositoryTarget = {
      id: target.id,
      provider: target.provider,
      url: target.url,
      default_branch: target.default_branch ?? null,
    }
    db.targets.push(created)
    return HttpResponse.json(created, { status: 201 })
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
