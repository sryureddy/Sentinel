import { useState, type SyntheticEvent } from 'react'
import { useNavigate } from 'react-router'

import { useStartScan, useTargets } from '../api/queries.ts'
import type { ExposureLevel } from '../api/types.ts'
import { buttonClass, primaryButtonClass, selectClass } from '../components/styles.ts'
import { EXPOSURE_OPTIONS, SCANNERS } from './format.ts'

interface StartScanFormProps {
  /** Target to pre-select, e.g. from /scans?target=<id>. */
  initialTarget?: string
  onCancel: () => void
}

interface FormErrors {
  target?: string
  scanners?: string
}

export function StartScanForm({ initialTarget, onCancel }: StartScanFormProps) {
  const navigate = useNavigate()
  const targets = useTargets()
  const mutation = useStartScan()
  const [targetId, setTargetId] = useState(initialTarget ?? '')
  const [scanners, setScanners] = useState<string[]>(SCANNERS.map((scanner) => scanner.id))
  const [scanHistory, setScanHistory] = useState(false)
  const [exposure, setExposure] = useState<ExposureLevel>('internal')
  const [highImpact, setHighImpact] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})

  const targetOptions = (targets.data?.items ?? []).map((target) => target.id)
  if (targetId !== '' && !targetOptions.includes(targetId)) targetOptions.unshift(targetId)

  const apiError = mutation.error
  const apiMessage =
    apiError === null
      ? null
      : apiError.kind === 'not_found'
        ? 'This target no longer exists. Choose another target.'
        : (apiError.fieldError('target_id') ??
          apiError.fieldError('scanners') ??
          apiError.fieldError('options.scan_history') ??
          apiError.message)

  function submit(event: SyntheticEvent) {
    event.preventDefault()
    const next: FormErrors = {}
    if (targetId === '') next.target = 'Choose a target.'
    if (scanners.length === 0) next.scanners = 'Choose at least one scanner.'
    setErrors(next)
    if (next.target !== undefined || next.scanners !== undefined) return

    mutation.mutate(
      {
        target_id: targetId,
        scanners,
        options: { scan_history: scanHistory },
        exposure,
        high_impact_resource: highImpact,
      },
      {
        onSuccess: (scan) => {
          void navigate(`/scans/${scan.scan_id}`)
        },
      },
    )
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label="Start a scan"
      className="mb-6 space-y-4 rounded-lg border border-border bg-surface p-4"
    >
      <h2 className="text-sm font-semibold">Start a scan</h2>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor="scan-target" className="font-medium">
            Target
          </label>
          <select
            id="scan-target"
            value={targetId}
            onChange={(event) => {
              setTargetId(event.target.value)
              mutation.reset()
            }}
            aria-invalid={errors.target !== undefined}
            aria-describedby={errors.target !== undefined ? 'scan-target-error' : undefined}
            className={`${selectClass} w-full`}
          >
            <option value="">{targets.isPending ? 'Loading targets…' : 'Choose a target…'}</option>
            {targetOptions.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
          {errors.target !== undefined && (
            <p id="scan-target-error" className="text-danger">
              {errors.target}
            </p>
          )}
          {targets.isSuccess && targets.data.items.length === 0 && (
            <p className="text-muted">Add a target on the Targets page first.</p>
          )}
        </div>

        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor="scan-exposure" className="font-medium">
            Exposure
          </label>
          <select
            id="scan-exposure"
            value={exposure}
            onChange={(event) => {
              setExposure(event.target.value as ExposureLevel)
            }}
            aria-describedby="scan-exposure-hint"
            className={`${selectClass} w-full`}
          >
            {EXPOSURE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}: {option.hint}
              </option>
            ))}
          </select>
          <p id="scan-exposure-hint" className="text-xs text-muted">
            How widely the repository is exposed; used for risk scoring.
          </p>
        </div>
      </div>

      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium">Scanners</legend>
        {SCANNERS.map((scanner) => (
          <label key={scanner.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={scanners.includes(scanner.id)}
              onChange={(event) => {
                setScanners((current) =>
                  event.target.checked
                    ? [...current, scanner.id]
                    : current.filter((id) => id !== scanner.id),
                )
              }}
            />
            {scanner.label}
          </label>
        ))}
        {errors.scanners !== undefined && <p className="text-danger">{errors.scanners}</p>}
      </fieldset>

      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium">Options</legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={scanHistory}
            onChange={(event) => {
              setScanHistory(event.target.checked)
            }}
          />
          Scan the full commit history (slower)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={highImpact}
            onChange={(event) => {
              setHighImpact(event.target.checked)
            }}
          />
          Target can reach high-impact resources (raises risk scores)
        </label>
      </fieldset>

      {apiMessage !== null && (
        <p role="alert" className="text-sm text-danger">
          {apiMessage}
        </p>
      )}

      <div className="flex gap-2">
        <button type="submit" disabled={mutation.isPending} className={primaryButtonClass}>
          {mutation.isPending ? 'Starting…' : 'Start scan'}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass}>
          Cancel
        </button>
      </div>
    </form>
  )
}
