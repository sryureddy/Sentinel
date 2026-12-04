import { setupServer } from 'msw/node'

import { handlers } from './handlers.ts'

/** Request interception for tests (Node). Started in src/test/setup.ts. */
export const server = setupServer(...handlers)
