import type { FindingStatus } from '../api/types.ts'

/**
 * Copy of the backend lifecycle rules (backend/app/findings/lifecycle.py) so the mock API
 * answers like the real one. The UI itself never uses this: it shows the
 * `allowed_transitions` returned by the API.
 */
export const ALLOWED_TRANSITIONS: Record<FindingStatus, readonly FindingStatus[]> = {
  discovered: ['confirmed', 'false_positive', 'remediated'],
  confirmed: ['false_positive', 'remediated'],
  false_positive: ['confirmed'],
  remediated: [],
}
