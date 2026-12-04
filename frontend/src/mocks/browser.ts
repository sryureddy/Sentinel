import { setupWorker } from 'msw/browser'

import { handlers } from './handlers.ts'

/** Service worker used when the app runs with VITE_API_MOCKING=true. */
export const worker = setupWorker(...handlers)
