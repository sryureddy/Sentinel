/**
 * Mock Service Worker handlers for every backend endpoint the frontend uses. They mirror
 * the real API's status codes and error shapes (see backend/app/api/v1) so the UI can be
 * built and tested without a running backend.
 *
 * Paths start with `*` so they match regardless of VITE_API_BASE_URL.
 */
import { http, HttpResponse } from 'msw'

import type {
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

const MAX_LIMIT = 200
const TARGET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const PROVIDERS = new Set(['github', 'gitlab', 'bitbucket', 'generic_git'])
const EXPOSURES = new Set(['local', 'internal', 'public'])
/** Polls after which a newly started mock scan reports running, then completed. */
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

export const handlers = [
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

  http.get('*/api/v1/findings/:findingId', ({ params }) => {
    const finding = db.findings.find((f) => f.id === params.findingId)
    return finding ? HttpResponse.json(finding) : detail(404, 'Finding not found')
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
