import { useState } from 'react'
import type { CheckpointInterval, TripAnalysisRequest } from '../api/types'
import {
  INTERVALS,
  defaultDeparture,
  toRequest,
  validateTripForm,
  type TripFormErrors,
  type TripFormValues,
} from '../lib/validation'
import { LocationAutocomplete } from './LocationAutocomplete'
import { Spinner } from './ui/Spinner'

interface Props {
  initial?: TripAnalysisRequest
  /** Whether changing the interval re-runs the trip at once. Off for saved trips, which must not be replaced silently. */
  rerunOnInterval?: boolean
  isPending: boolean
  serverErrors?: TripFormErrors
  onSubmit: (request: TripAnalysisRequest) => void
}

function initialValues(initial?: TripAnalysisRequest): TripFormValues {
  if (initial) {
    const [date = '', time = ''] = initial.departure_local.split('T')
    return {
      origin: initial.origin,
      destination: initial.destination,
      date,
      time: time.slice(0, 5),
      loadLb: String(initial.load_lb),
      interval: initial.interval_mi,
    }
  }
  return { origin: null, destination: null, ...defaultDeparture(), loadLb: '', interval: 25 }
}

const inputClass = (error?: string) =>
  `w-full rounded-lg border bg-white px-3 py-2 text-sm shadow-sm outline-none transition focus:ring-2 ${
    error ? 'border-red-400 focus:ring-red-200' : 'border-slate-300 focus:border-brand-500 focus:ring-brand-100'
  }`

export function TripForm({ initial, rerunOnInterval = true, isPending, serverErrors, onSubmit }: Props) {
  const [values, setValues] = useState<TripFormValues>(() => initialValues(initial))
  const [submitted, setSubmitted] = useState(false)
  const clientErrors = submitted ? validateTripForm(values) : {}
  const errors: TripFormErrors = { ...serverErrors, ...clientErrors }

  const update = <K extends keyof TripFormValues>(key: K, value: TripFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }))

  const submit = (next: TripFormValues) => {
    setSubmitted(true)
    if (Object.keys(validateTripForm(next)).length === 0) onSubmit(toRequest(next))
  }

  const changeInterval = (interval: CheckpointInterval) => {
    const next = { ...values, interval }
    setValues(next)
    // Re-run an existing analysis immediately at the new sampling interval.
    if (initial && rerunOnInterval && !isPending) submit(next)
  }

  return (
    <form
      noValidate
      aria-label="Trip details"
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        submit(values)
      }}
    >
      <LocationAutocomplete
        label="Origin"
        marker="origin"
        placeholder="City, address or place"
        value={values.origin}
        onChange={(p) => update('origin', p)}
        error={errors.origin}
      />
      <LocationAutocomplete
        label="Destination"
        marker="destination"
        placeholder="City, address or place"
        value={values.destination}
        onChange={(p) => update('destination', p)}
        error={errors.destination}
      />

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="departure-date" className="mb-1 block text-xs font-medium text-slate-600">
            Departure date
          </label>
          <input
            id="departure-date"
            type="date"
            className={inputClass(errors.date)}
            value={values.date}
            aria-invalid={Boolean(errors.date)}
            onChange={(e) => update('date', e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="departure-time" className="mb-1 block text-xs font-medium text-slate-600">
            Departure time
          </label>
          <input
            id="departure-time"
            type="time"
            step={60}
            className={inputClass(errors.time)}
            value={values.time}
            aria-invalid={Boolean(errors.time)}
            onChange={(e) => update('time', e.target.value)}
          />
        </div>
      </div>
      {(errors.date || errors.time) && <p className="-mt-1 text-xs text-red-600">{errors.date ?? errors.time}</p>}
      <p className="-mt-1 text-[11px] text-slate-500">Local time at the origin.</p>

      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <div>
          <label htmlFor="load-weight" className="mb-1 block text-xs font-medium text-slate-600">
            Load weight
          </label>
          <div className="relative">
            <input
              id="load-weight"
              type="number"
              inputMode="numeric"
              min={1}
              step={100}
              placeholder="e.g. 38000"
              className={`${inputClass(errors.loadLb)} pr-9`}
              value={values.loadLb}
              aria-invalid={Boolean(errors.loadLb)}
              aria-describedby={errors.loadLb ? 'load-weight-error' : undefined}
              onChange={(e) => update('loadLb', e.target.value)}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
              lb
            </span>
          </div>
        </div>
        <fieldset>
          <legend className="mb-1 block text-xs font-medium text-slate-600">Checkpoint every</legend>
          <div className="flex rounded-lg border border-slate-300 bg-white p-0.5 shadow-sm">
            {INTERVALS.map((mi) => (
              <button
                key={mi}
                type="button"
                aria-pressed={values.interval === mi}
                onClick={() => changeInterval(mi)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                  values.interval === mi ? 'bg-ink-800 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {mi} mi
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      {errors.loadLb && (
        <p id="load-weight-error" className="-mt-1 text-xs text-red-600">
          {errors.loadLb}
        </p>
      )}

      <button
        type="submit"
        disabled={isPending}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-70"
      >
        {isPending ? (
          <>
            <Spinner /> Analyzing routes &amp; forecasts…
          </>
        ) : (
          'Find safest route'
        )}
      </button>
    </form>
  )
}
