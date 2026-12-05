import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { server } from '../mocks/server.ts'
import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
  setUnauthorizedHandler,
  subscribeToAccessToken,
} from './auth.ts'
import { api, createApiClient, unwrap } from './client.ts'
import { ApiError } from './errors.ts'

function captureAuthorization() {
  const seen: (string | null)[] = []
  server.use(
    http.get('*/api/v1/version', ({ request }) => {
      seen.push(request.headers.get('Authorization'))
      return HttpResponse.json({ api_version: 'v1' })
    }),
  )
  return seen
}

describe('api client', () => {
  it('returns typed data for successful calls', async () => {
    const list = await unwrap(api.GET('/api/v1/findings', { params: { query: { limit: 2 } } }))

    expect(list.items).toHaveLength(2)
    expect(list.total).toBeGreaterThan(2)
    expect(list.limit).toBe(2)
  })

  it('uses the configured base URL', async () => {
    const urls: string[] = []
    server.use(
      http.get('*/api/v1/version', ({ request }) => {
        urls.push(request.url)
        return HttpResponse.json({ api_version: 'v1' })
      }),
    )

    await unwrap(createApiClient({ baseUrl: 'https://api.example.test' }).GET('/api/v1/version'))

    expect(urls).toEqual(['https://api.example.test/api/v1/version'])
  })

  it('does not send Authorization without a token', async () => {
    clearAccessToken()
    const seen = captureAuthorization()

    await unwrap(api.GET('/api/v1/version'))

    expect(seen).toEqual([null])
  })

  it('attaches a bearer token when one exists', async () => {
    const seen = captureAuthorization()
    setAccessToken('token-123')

    await unwrap(api.GET('/api/v1/version'))

    expect(seen).toEqual(['Bearer token-123'])
  })

  it('handles 401 in one place: clears the token and notifies the handler', async () => {
    server.use(
      http.get('*/api/v1/version', () =>
        HttpResponse.json({ detail: 'Not authenticated' }, { status: 401 }),
      ),
    )
    const onUnauthorized = vi.fn()
    setUnauthorizedHandler(onUnauthorized)
    setAccessToken('expired-token')

    const error = await unwrap(api.GET('/api/v1/version')).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).kind).toBe('unauthorized')
    expect(onUnauthorized).toHaveBeenCalledOnce()
    expect(getAccessToken()).toBeNull()
  })

  it.each([
    [404, { detail: 'Finding not found' }, 'not_found', 'Finding not found'],
    [409, { detail: 'Target already exists' }, 'conflict', 'Target already exists'],
    [
      503,
      { detail: 'db down' },
      'server',
      'The server is temporarily unavailable. Please try again.',
    ],
  ] as const)('maps %i responses to ApiError', async (status, body, kind, message) => {
    server.use(http.get('*/api/v1/version', () => HttpResponse.json(body, { status })))

    await expect(unwrap(api.GET('/api/v1/version'))).rejects.toMatchObject({
      kind,
      status,
      message,
    })
  })

  it('maps validation errors with field details', async () => {
    const error = (await unwrap(
      api.POST('/api/v1/targets', {
        body: { id: 'bad id!', provider: 'github', url: 'https://github.com/o/r' },
      }),
    ).catch((e: unknown) => e)) as ApiError

    expect(error.kind).toBe('validation')
    expect(error.fieldError('id')).toBeDefined()
  })

  it('maps network failures to a network ApiError', async () => {
    server.use(http.get('*/api/v1/version', () => HttpResponse.error()))

    await expect(unwrap(api.GET('/api/v1/version'))).rejects.toMatchObject({
      kind: 'network',
      status: null,
    })
  })
})

describe('access token store', () => {
  it('notifies subscribers of changes', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeToAccessToken(listener)

    setAccessToken('a')
    unsubscribe()
    setAccessToken('b')

    expect(listener).toHaveBeenCalledOnce()
  })
})
