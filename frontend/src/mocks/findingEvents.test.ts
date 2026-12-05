/** Mock implementation of finding status changes, history, owner and notes. */
import { describe, expect, it } from 'vitest'

import { config } from '../config.ts'
import { authHeaders } from './auth.ts'
import { describeEvent } from '../findings/events.ts'
import type { FindingEvent } from '../api/types.ts'

const FINDING = `${config.apiBaseUrl}/api/v1/findings/00000000-0000-4000-8000-000000000001`

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(`${FINDING}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

async function events() {
  return (await call('GET', '/events')).body.items as FindingEvent[]
}

describe('finding history endpoints (mock)', () => {
  it('includes owner and allowed transitions in the detail response', async () => {
    const { body } = await call('GET', '')

    expect(body.owner).toBeNull()
    expect(body.allowed_transitions).toEqual(['confirmed', 'false_positive', 'remediated'])
  })

  it('applies a valid transition and records it', async () => {
    const { status, body } = await call('PATCH', '/status', {
      status: 'confirmed',
      comment: ' ok ',
    })

    expect(status).toBe(200)
    expect(body.status).toBe('confirmed')
    expect(body.allowed_transitions).toEqual(['false_positive', 'remediated'])
    expect(await events()).toMatchObject([
      { type: 'status_changed', from_status: 'discovered', to_status: 'confirmed', comment: 'ok' },
    ])
  })

  it('rejects invalid transitions with 409 and changes nothing', async () => {
    await call('PATCH', '/status', { status: 'remediated' })

    const { status, body } = await call('PATCH', '/status', { status: 'confirmed' })

    expect(status).toBe(409)
    expect(body.detail).toBe('Cannot change status from remediated to confirmed')
    expect(await events()).toHaveLength(1)
  })

  it('validates status requests', async () => {
    expect((await call('PATCH', '/status', { status: 'open' })).status).toBe(422)
    expect(
      (await call('PATCH', '/status', { status: 'confirmed', comment: 'x'.repeat(2001) })).status,
    ).toBe(422)
  })

  it('sets, keeps and clears the owner, recording only real changes', async () => {
    expect((await call('PATCH', '/owner', { owner: ' team-a ' })).body.owner).toBe('team-a')
    await call('PATCH', '/owner', { owner: 'team-a' })
    expect((await call('PATCH', '/owner', { owner: null })).body.owner).toBeNull()

    expect((await events()).map(describeEvent)).toEqual([
      'Owner team-a removed',
      'Owner set to team-a',
    ])
  })

  it('adds notes and validates them', async () => {
    const created = await call('POST', '/notes', { note: 'Rotation scheduled' })

    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      type: 'note_added',
      comment: 'Rotation scheduled',
      actor: 'system',
    })
    expect((await call('POST', '/notes', { note: '  ' })).status).toBe(422)
    expect((await call('POST', '/notes', { note: 'x'.repeat(2001) })).status).toBe(422)
  })

  it('returns 404 for unknown findings', async () => {
    const response = await fetch(`${config.apiBaseUrl}/api/v1/findings/nope/events`, {
      headers: authHeaders(),
    })

    expect(response.status).toBe(404)
  })
})

describe('describeEvent', () => {
  const base: FindingEvent = {
    id: 'e',
    finding_id: 'f',
    type: 'owner_changed',
    actor: 'system',
    comment: null,
    from_status: null,
    to_status: null,
    from_owner: null,
    to_owner: null,
    created_at: '2026-01-01T00:00:00Z',
  }

  it.each([
    [{ to_owner: 'a' }, 'Owner set to a'],
    [{ from_owner: 'a', to_owner: 'b' }, 'Owner changed from a to b'],
    [{ from_owner: 'a' }, 'Owner a removed'],
    [{}, 'Owner cleared'],
    [{ type: 'note_added' }, 'Note added'],
    [
      { type: 'status_changed', from_status: 'confirmed', to_status: 'false_positive' },
      'Status changed from Confirmed to False positive',
    ],
  ] as const)('%o -> %s', (fields, text) => {
    expect(describeEvent({ ...base, ...fields })).toBe(text)
  })
})
