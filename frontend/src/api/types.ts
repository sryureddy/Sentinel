/**
 * Friendly names for backend API types, derived from the generated `schema.d.ts`.
 *
 * Import API types from here rather than from `schema.d.ts` directly. If the backend
 * renames or removes a schema, these aliases stop compiling, so `npm run typecheck` and
 * the build fail instead of the app breaking at runtime.
 */
import type { components, operations, paths } from './schema.d.ts'

export type { components, operations, paths }

type Schemas = components['schemas']

// Findings
export type Finding = Schemas['FindingResponse']
export type FindingList = Schemas['FindingListResponse']
export type FindingSource = Schemas['FindingSource']
export type FindingStatus = Schemas['FindingStatus']
export type Severity = Schemas['Severity']
export type FindingSummary = Schemas['FindingSummaryResponse']
export type FindingStatusUpdate = Schemas['FindingStatusUpdateRequest']
export type FindingOwnerUpdate = Schemas['FindingOwnerUpdateRequest']
export type FindingNoteCreate = Schemas['FindingNoteCreateRequest']

// Finding history
export type FindingEvent = Schemas['FindingEventResponse']
export type FindingEventList = Schemas['FindingEventListResponse']
export type FindingEventType = Schemas['FindingEventType']

// Targets
export type RepositoryTarget = Schemas['RepositoryTarget']
export type RepositoryProvider = Schemas['RepositoryProvider']
export type TargetList = Schemas['TargetListResponse']

// Scans
export type ScanCreateRequest = Schemas['ScanCreateRequest']
export type ScanOptions = Schemas['ScanOptions']
export type Scan = Schemas['ScanResponse']
export type ScanStatus = Schemas['ScanStatusResponse']
export type ScanList = Schemas['ScanListResponse']
export type ScanExecutionStatus = Schemas['ScanExecutionStatus']
export type ExposureLevel = Schemas['ExposureLevel']

// Authentication
export type LoginRequest = Schemas['LoginRequest']
export type Token = Schemas['TokenResponse']
export type User = Schemas['UserResponse']

// Errors
export type ValidationErrorResponse = Schemas['HTTPValidationError']

/** All API paths, e.g. `'/api/v1/findings'`. */
export type ApiPath = keyof paths
