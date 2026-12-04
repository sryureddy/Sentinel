import { QueryClient } from '@tanstack/react-query'

import { isApiError } from './errors.ts'

const MAX_RETRIES = 2

/** Retry only failures that may succeed on a second attempt (network and 5xx). */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (!isApiError(error)) return false
  return (error.kind === 'network' || error.kind === 'server') && failureCount < MAX_RETRIES
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: shouldRetry,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: false,
      },
    },
  })
}
