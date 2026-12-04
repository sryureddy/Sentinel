import { describe, expect, it } from 'vitest'

import { ApiError, apiErrorFromResponse, isApiError, kindForStatus } from './errors.ts'

describe('kindForStatus', () => {
  it.each([
    [400, 'validation'],
    [422, 'validation'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [500, 'server'],
    [503, 'server'],
    [418, 'unknown'],
  ] as const)('maps %i to %s', (status, kind) => {
    expect(kindForStatus(status)).toBe(kind)
  })
})

describe('apiErrorFromResponse', () => {
  it('parses FastAPI validation errors into field errors', () => {
    const error = apiErrorFromResponse(422, {
      detail: [
        { loc: ['body', 'url'], msg: 'Field required', type: 'missing' },
        { loc: ['body', 'options', 'scan_history'], msg: 'Input should be a boolean', type: 'x' },
        { loc: ['query', 'limit'], msg: 'Too large', type: 'x' },
      ],
    })

    expect(error.kind).toBe('validation')
    expect(error.status).toBe(422)
    expect(error.fieldErrors).toEqual([
      { field: 'url', message: 'Field required' },
      { field: 'options.scan_history', message: 'Input should be a boolean' },
      { field: 'limit', message: 'Too large' },
    ])
    expect(error.fieldError('url')).toBe('Field required')
    expect(error.fieldError('id')).toBeUndefined()
    expect(error.message).toBe('Some of the information provided is invalid.')
  })

  it('ignores malformed validation entries', () => {
    const error = apiErrorFromResponse(422, { detail: [null, { msg: 1 }, { loc: 'x', msg: 'y' }] })

    expect(error.fieldErrors).toEqual([])
  })

  it('uses the backend detail message for 4xx errors', () => {
    expect(apiErrorFromResponse(409, { detail: 'Target already exists' }).message).toBe(
      'Target already exists',
    )
    expect(apiErrorFromResponse(404, { detail: 'Scan not found' }).kind).toBe('not_found')
  })

  it('falls back to a default message when there is no detail', () => {
    expect(apiErrorFromResponse(404, undefined).message).toBe('The requested item was not found.')
    expect(apiErrorFromResponse(409, { detail: '  ' }).message).toBe(
      'This conflicts with an existing item.',
    )
  })

  it('never exposes server error text for 5xx responses', () => {
    const error = apiErrorFromResponse(500, { detail: 'psycopg2.OperationalError: password=x' })

    expect(error.kind).toBe('server')
    expect(error.message).toBe('The server is temporarily unavailable. Please try again.')
    expect(error.message).not.toContain('psycopg2')
  })
})

describe('ApiError', () => {
  it('creates network errors without a status', () => {
    const error = ApiError.network()

    expect(error.kind).toBe('network')
    expect(error.status).toBeNull()
    expect(isApiError(error)).toBe(true)
    expect(isApiError(new Error('x'))).toBe(false)
    expect(error).toBeInstanceOf(Error)
  })
})
