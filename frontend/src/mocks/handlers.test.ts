/** The mock API must behave like the backend so UI work against it carries over. */
import { describe, expect, it } from 'vitest'

import { config } from '../config.ts'
import { authHeaders } from './auth.ts'

const BASE = `${config.apiBaseUrl}/api/v1`

async function get(path: string) {
  const response = await fetch(`${BASE}${path}`, { headers: authHeaders() })
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

async function post(path: string, body: unknown) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  })
  return {
    status: response.status,
    headers: response.headers,
    body: (await response.json()) as Record<string, unknown>,
  }
}

describe('mock findings API', () => {
  it('paginates and reports the filtered total', async () => {
    const { status, body } = await get('/findings?limit=2&offset=1')

    expect(status).toBe(200)
    expect(body).toMatchObject({ total: 7, limit: 2, offset: 1 })
    expect(body.items).toHaveLength(2)
  })

  it('summarizes every severity and status, optionally for one target', async () => {
    const all = await get('/findings/summary')
    expect(all.status).toBe(200)
    expect(all.body.total).toBe(7)

    const { body } = await get('/findings/summary?target_id=infra-terraform')
    expect(body).toEqual({
      total: 3,
      by_severity: { critical: 1, high: 1, medium: 0, low: 1 },
      by_status: { discovered: 1, confirmed: 0, false_positive: 1, remediated: 1 },
      by_target: [{ target_id: 'infra-terraform', count: 3 }],
    })
  })

  it('filters by repository and status', async () => {
    const { body } = await get('/findings?repository=infra-terraform&status=discovered')

    expect(body.total).toBe(1)
  })

  it.each(['limit=0', 'limit=201', 'offset=-1'])('rejects %s with 422', async (query) => {
    expect((await get(`/findings?${query}`)).status).toBe(422)
  })

  it('returns 404 for unknown findings', async () => {
    expect(await get('/findings/unknown')).toEqual({
      status: 404,
      body: { detail: 'Finding not found' },
    })
  })
})

describe('mock targets API', () => {
  it('creates a target with 201', async () => {
    const { status, body } = await post('/targets', {
      id: 'svc',
      provider: 'gitlab',
      url: 'https://gitlab.com/a/svc.git',
    })

    expect(status).toBe(201)
    expect(body).toEqual({
      id: 'svc',
      provider: 'gitlab',
      url: 'https://gitlab.com/a/svc.git',
      default_branch: null,
    })
    expect((await get('/targets/svc')).status).toBe(200)
  })

  it('rejects duplicates with 409', async () => {
    const { status, body } = await post('/targets', {
      id: 'payments-service',
      provider: 'github',
      url: 'https://github.com/a/b',
    })

    expect(status).toBe(409)
    expect(body).toEqual({ detail: 'Target already exists' })
  })

  it('rejects invalid input and credentials in URLs with 422', async () => {
    const { status, body } = await post('/targets', {
      id: '-bad',
      provider: 'svn',
      url: 'https://token@github.com/a/b',
    })

    expect(status).toBe(422)
    const fields = (body.detail as { loc: string[] }[]).map((d) => d.loc.join('.'))
    expect(fields).toEqual(['body.id', 'body.provider', 'body.url'])
  })
})

describe('mock scans API', () => {
  it('accepts a scan with 202 and a Location header', async () => {
    const { status, headers, body } = await post('/scans', {
      target_id: 'local-sandbox',
      scanners: ['git'],
      exposure: 'local',
      high_impact_resource: false,
    })

    expect(status).toBe(202)
    expect(body.status).toBe('pending')
    expect(headers.get('Location')).toBe(`/api/v1/scans/${String(body.scan_id)}`)
  })

  it('progresses a new scan through running to completed', async () => {
    const { body } = await post('/scans', {
      target_id: 'infra-terraform',
      scanners: ['git'],
      exposure: 'public',
      high_impact_resource: true,
    })
    const id = String(body.scan_id)

    expect((await get(`/scans/${id}`)).body.status).toBe('running')
    const done = (await get(`/scans/${id}`)).body
    expect(done.status).toBe('completed')
    expect(done.finding_count).toBe(3)
    expect(done.completed_at).not.toBeNull()
  })

  it('returns 404 for unknown targets and scans', async () => {
    const start = await post('/scans', {
      target_id: 'nope',
      scanners: ['git'],
      exposure: 'local',
      high_impact_resource: false,
    })

    expect(start.status).toBe(404)
    expect((await get('/scans/unknown')).status).toBe(404)
  })

  it('validates the scan request', async () => {
    const { status } = await post('/scans', { target_id: '', scanners: [], exposure: 'x' })

    expect(status).toBe(422)
  })

  it('filters scan history by target', async () => {
    const { body } = await get('/scans?target_id=payments-service')

    expect(body.total).toBe(1)
  })
})

describe('mock data isolation', () => {
  it('starts every test from the seed data', async () => {
    expect((await get('/targets')).body.items).toHaveLength(3)
  })
})
