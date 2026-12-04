import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'

import { clearAccessToken, setUnauthorizedHandler } from '../api/auth.ts'
import { resetMockDb } from '../mocks/data.ts'
import { server } from '../mocks/server.ts'

// Every API call in tests is served by the mock handlers; unknown requests fail the test.
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' })
})

afterEach(() => {
  cleanup()
  server.resetHandlers()
  resetMockDb()
  clearAccessToken()
  setUnauthorizedHandler(null)
})

afterAll(() => {
  server.close()
})
