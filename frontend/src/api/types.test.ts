/**
 * Contract checks against the generated API types. These are enforced by `tsc`
 * (`npm run typecheck` / `npm run build`): if the backend contract changes in a way the
 * frontend relies on, this file stops compiling.
 */
import { describe, expectTypeOf, it } from 'vitest'

import type { ApiPath, Finding, FindingList, RepositoryTarget, Severity } from './types.ts'

describe('generated API types', () => {
  it('describe the findings endpoints', () => {
    expectTypeOf<'/api/v1/findings'>().toExtend<ApiPath>()
    expectTypeOf<'/api/v1/findings/{finding_id}'>().toExtend<ApiPath>()
    expectTypeOf<FindingList['items']>().toEqualTypeOf<Finding[]>()
  })

  it('describe a finding without secret material', () => {
    expectTypeOf<Finding>().toHaveProperty('severity')
    expectTypeOf<Finding>().toHaveProperty('risk_score')
    expectTypeOf<Finding>().not.toHaveProperty('fingerprint')
    expectTypeOf<Finding>().not.toHaveProperty('secret')
  })

  it('describe severities as a closed set', () => {
    expectTypeOf<Severity>().toEqualTypeOf<'low' | 'medium' | 'high' | 'critical'>()
  })

  it('describe the targets and scans endpoints', () => {
    expectTypeOf<'/api/v1/targets'>().toExtend<ApiPath>()
    expectTypeOf<'/api/v1/scans'>().toExtend<ApiPath>()
    expectTypeOf<RepositoryTarget>().toHaveProperty('url')
  })
})
