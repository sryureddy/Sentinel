import { describe, expect, it } from 'vitest'

import {
  DEFAULT_PAGE_SIZE,
  filtersFromSearchParams,
  filtersToQuery,
  filtersToSearchParams,
  hasActiveFilters,
} from './filters.ts'
import { formatDate, formatLocation, formatRiskScore } from './format.ts'

const parse = (query: string) => filtersFromSearchParams(new URLSearchParams(query))

describe('filtersFromSearchParams', () => {
  it('uses defaults for an empty query', () => {
    expect(parse('')).toEqual({
      severity: undefined,
      status: undefined,
      target: undefined,
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
    })
  })

  it('reads valid values', () => {
    expect(parse('severity=high&status=false_positive&target=repo-a&page=3&size=10')).toEqual({
      severity: 'high',
      status: 'false_positive',
      target: 'repo-a',
      page: 3,
      pageSize: 10,
    })
  })

  it.each([
    ['severity=urgent', 'severity', undefined],
    ['status=open', 'status', undefined],
    ['target=%20%20', 'target', undefined],
    ['page=0', 'page', 1],
    ['page=-2', 'page', 1],
    ['page=1.5', 'page', 1],
    ['page=x', 'page', 1],
    ['size=7', 'pageSize', DEFAULT_PAGE_SIZE],
    ['size=1000', 'pageSize', DEFAULT_PAGE_SIZE],
  ] as const)('ignores invalid %s', (query, key, expected) => {
    expect(parse(query)[key]).toBe(expected)
  })
})

describe('filtersToSearchParams', () => {
  it('omits defaults', () => {
    expect(filtersToSearchParams(parse('')).toString()).toBe('')
  })

  it('round-trips through the URL', () => {
    const filters = parse('severity=critical&status=confirmed&target=t1&page=4&size=50')

    expect(filtersFromSearchParams(filtersToSearchParams(filters))).toEqual(filters)
  })
})

describe('filtersToQuery', () => {
  it('maps the page to limit/offset and target to repository', () => {
    expect(filtersToQuery(parse('target=svc&page=3&size=10&severity=low'))).toEqual({
      severity: 'low',
      status: undefined,
      repository: 'svc',
      limit: 10,
      offset: 20,
    })
  })
})

describe('hasActiveFilters', () => {
  it('ignores pagination', () => {
    expect(hasActiveFilters(parse('page=2&size=10'))).toBe(false)
    expect(hasActiveFilters(parse('status=remediated'))).toBe(true)
  })
})

describe('formatting', () => {
  it('formats locations', () => {
    expect(formatLocation({ file_path: 'a/b.py', line_number: 3 })).toBe('a/b.py:3')
    expect(formatLocation({ file_path: 'a/b.py', line_number: null })).toBe('a/b.py')
    expect(formatLocation({ file_path: null, line_number: null })).toBe('—')
  })

  it('formats risk scores', () => {
    expect(formatRiskScore(62)).toBe('62.0')
    expect(formatRiskScore(87.456)).toBe('87.5')
    expect(formatRiskScore(null)).toBe('—')
  })

  it('formats dates and tolerates invalid input', () => {
    expect(formatDate('2026-11-30T09:00:00Z')).toMatch(/2026/)
    expect(formatDate('not a date')).toBe('—')
  })
})
