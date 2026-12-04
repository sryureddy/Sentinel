import { waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '../mocks/server.ts'
import { renderQueryHook } from '../test/render.tsx'
import { ApiError } from './errors.ts'
import {
  isScanFinished,
  queryKeys,
  useFinding,
  useFindings,
  useRegisterTarget,
  useScan,
  useScans,
  useStartScan,
  useTarget,
  useTargets,
} from './queries.ts'
import { shouldRetry } from './queryClient.ts'

describe('findings hooks', () => {
  it('lists findings with filters', async () => {
    const { result } = renderQueryHook(() => useFindings({ severity: 'critical' }))

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true)
    })
    expect(result.current.data?.items.every((f) => f.severity === 'critical')).toBe(true)
    expect(result.current.data?.total).toBe(2)
  })

  it('loads a single finding', async () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const { result } = renderQueryHook(() => useFinding(id))

    await waitFor(() => {
      expect(result.current.data?.id).toBe(id)
    })
  })

  it('exposes 404 as an ApiError', async () => {
    const { result } = renderQueryHook(() => useFinding('missing'))

    await waitFor(() => {
      expect(result.current.isError).toBe(true)
    })
    expect(result.current.error).toBeInstanceOf(ApiError)
    expect(result.current.error?.kind).toBe('not_found')
  })

  it('does not fetch with an empty id', () => {
    const { result } = renderQueryHook(() => useFinding(''))

    expect(result.current.fetchStatus).toBe('idle')
  })
})

describe('targets hooks', () => {
  it('lists and loads targets', async () => {
    const list = renderQueryHook(() => useTargets())
    const single = renderQueryHook(() => useTarget('payments-service'))

    await waitFor(() => {
      expect(list.result.current.data?.items.length).toBe(3)
      expect(single.result.current.data?.provider).toBe('github')
    })
  })

  it('registers a target and refreshes the list', async () => {
    const { result, queryClient } = renderQueryHook(() => ({
      list: useTargets(),
      register: useRegisterTarget(),
    }))
    await waitFor(() => {
      expect(result.current.list.data?.items).toHaveLength(3)
    })

    await result.current.register.mutateAsync({
      id: 'new-repo',
      provider: 'github',
      url: 'https://github.com/acme/new-repo.git',
    })

    await waitFor(() => {
      expect(result.current.list.data?.items).toHaveLength(4)
    })
    expect(queryClient.getQueryState(queryKeys.targets.list())?.isInvalidated).toBe(false)
  })

  it('reports duplicate targets as a conflict', async () => {
    const { result } = renderQueryHook(() => useRegisterTarget())

    const error = (await result.current
      .mutateAsync({ id: 'payments-service', provider: 'github', url: 'https://github.com/a/b' })
      .catch((e: unknown) => e)) as ApiError

    expect(error.kind).toBe('conflict')
    expect(error.message).toBe('Target already exists')
  })
})

describe('scans hooks', () => {
  it('lists scans filtered by status', async () => {
    const { result } = renderQueryHook(() => useScans({ status: 'failed' }))

    await waitFor(() => {
      expect(result.current.data?.total).toBe(1)
    })
    expect(result.current.data?.items[0]?.error).toBe('scanner execution failed')
  })

  it('starts a scan and polls it until it finishes', async () => {
    const start = renderQueryHook(() => useStartScan())
    const scan = await start.result.current.mutateAsync({
      target_id: 'payments-service',
      scanners: ['git'],
      exposure: 'internal',
      high_impact_resource: false,
    })
    expect(scan.status).toBe('pending')

    const { result } = renderQueryHook(() =>
      useScan(scan.scan_id, {
        refetchInterval: (query) => (isScanFinished(query.state.data) ? false : 10),
      }),
    )

    await waitFor(() => {
      expect(result.current.data?.status).toBe('completed')
    })
    expect(result.current.data?.finding_count).toBe(3)
  })

  it('reports an unknown target when starting a scan', async () => {
    const { result } = renderQueryHook(() => useStartScan())

    const error = (await result.current
      .mutateAsync({
        target_id: 'nope',
        scanners: ['git'],
        exposure: 'internal',
        high_impact_resource: false,
      })
      .catch((e: unknown) => e)) as ApiError

    expect(error.kind).toBe('not_found')
  })

  it('surfaces server errors', async () => {
    server.use(http.get('*/api/v1/scans', () => HttpResponse.json({}, { status: 500 })))
    const { result } = renderQueryHook(() => useScans())

    await waitFor(() => {
      expect(result.current.error?.kind).toBe('server')
    })
  })
})

describe('retry policy', () => {
  it('retries network and server errors up to twice', () => {
    expect(shouldRetry(0, ApiError.network())).toBe(true)
    expect(shouldRetry(1, new ApiError('server', { status: 503 }))).toBe(true)
    expect(shouldRetry(2, new ApiError('server', { status: 503 }))).toBe(false)
  })

  it('does not retry client errors or unknown failures', () => {
    expect(shouldRetry(0, new ApiError('not_found', { status: 404 }))).toBe(false)
    expect(shouldRetry(0, new ApiError('unauthorized', { status: 401 }))).toBe(false)
    expect(shouldRetry(0, new Error('boom'))).toBe(false)
  })
})

describe('isScanFinished', () => {
  it.each([
    ['pending', false],
    ['running', false],
    ['completed', true],
    ['failed', true],
  ] as const)('%s -> %s', (status, finished) => {
    expect(isScanFinished({ status })).toBe(finished)
  })

  it('treats a missing scan as unfinished', () => {
    expect(isScanFinished(undefined)).toBe(false)
  })
})
