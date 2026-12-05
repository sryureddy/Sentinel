import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'

import { clearAccessToken, setAccessToken, setUnauthorizedHandler } from '../api/auth.ts'
import { MOCK_TOKENS, resetMockSessions } from '../mocks/auth.ts'
import { resetMockDb } from '../mocks/data.ts'
import { server } from '../mocks/server.ts'

// Every API call in tests is served by the mock handlers; unknown requests fail the test.
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' })
})

// Tests run signed in as an admin unless they clear the token or render signed out.
beforeEach(() => {
  setAccessToken(MOCK_TOKENS.admin)
})

afterEach(() => {
  cleanup()
  server.resetHandlers()
  resetMockDb()
  resetMockSessions()
  clearAccessToken()
  setUnauthorizedHandler(null)
})

afterAll(() => {
  server.close()
})
