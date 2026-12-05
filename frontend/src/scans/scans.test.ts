import { describe, expect, it } from 'vitest'

import {
  scanFiltersFromSearchParams,
  scanFiltersToQuery,
  scanFiltersToSearchParams,
} from './filters.ts'
import { formatDuration, scanEndedAt } from './format.ts'

const parse = (query: string) => scanFiltersFromSearchParams(new URLSearchParams(query))

describe('scan filters', () => {
  it('reads valid values and ignores invalid ones', () => {
    expect(parse('target=svc&status=failed&page=3')).toEqual({
      target: 'svc',
      status: 'failed',
      page: 3,
    })
    expect(parse('target=%20&status=done&page=0')).toEqual({
      target: undefined,
      status: undefined,
      page: 1,
    })
  })

  it('round-trips through the URL, omitting defaults', () => {
    expect(scanFiltersToSearchParams(parse('')).toString()).toBe('')
    const filters = parse('target=a&status=running&page=2')
    expect(scanFiltersFromSearchParams(scanFiltersToSearchParams(filters))).toEqual(filters)
  })

  it('maps to the API query', () => {
    expect(scanFiltersToQuery(parse('target=a&status=pending&page=3'))).toEqual({
      target_id: 'a',
      status: 'pending',
      limit: 20,
      offset: 40,
    })
  })
})

describe('formatDuration', () => {
  it.each([
    ['2026-01-01T00:00:00Z', '2026-01-01T00:00:42Z', '42s'],
    ['2026-01-01T00:00:00Z', '2026-01-01T00:02:05Z', '2m 05s'],
    ['2026-01-01T00:00:00Z', '2026-01-01T01:03:00Z', '1h 03m'],
  ])('%s -> %s = %s', (start, end, expected) => {
    expect(formatDuration(start, end)).toBe(expected)
  })

  it('returns null when unknown or invalid', () => {
    expect(formatDuration(null, '2026-01-01T00:00:00Z')).toBeNull()
    expect(formatDuration('2026-01-01T00:00:00Z', null)).toBeNull()
    expect(formatDuration('2026-01-01T00:01:00Z', '2026-01-01T00:00:00Z')).toBeNull()
    expect(formatDuration('x', 'y')).toBeNull()
  })

  it('uses whichever end time exists', () => {
    expect(scanEndedAt({ completed_at: 'a', failed_at: null })).toBe('a')
    expect(scanEndedAt({ completed_at: null, failed_at: 'b' })).toBe('b')
  })
})
