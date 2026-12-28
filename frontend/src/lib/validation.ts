import type { CheckpointInterval, Place, TripAnalysisRequest } from '../api/types'

export const MAX_LOAD_LB = 200_000
export const MAX_DAYS_AHEAD = 14
export const INTERVALS: readonly CheckpointInterval[] = [10, 25, 50]

export interface TripFormValues {
  origin: Place | null
  destination: Place | null
  date: string // YYYY-MM-DD
  time: string // HH:MM
  loadLb: string
  interval: CheckpointInterval
}

export type TripFormErrors = Partial<Record<'origin' | 'destination' | 'date' | 'time' | 'loadLb', string>>

/**
 * Client-side checks for fast feedback. The server re-validates everything and is the
 * authority on departure time, because it interprets it in the origin's timezone.
 */
export function validateTripForm(values: TripFormValues, now: Date = new Date()): TripFormErrors {
  const errors: TripFormErrors = {}
  if (!values.origin) errors.origin = 'Choose an origin from the suggestions.'
  if (!values.destination) errors.destination = 'Choose a destination from the suggestions.'
  if (
    values.origin &&
    values.destination &&
    Math.abs(values.origin.lat - values.destination.lat) < 1e-4 &&
    Math.abs(values.origin.lon - values.destination.lon) < 1e-4
  ) {
    errors.destination = 'Destination must be different from the origin.'
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) errors.date = 'Enter a departure date.'
  if (!/^\d{2}:\d{2}$/.test(values.time)) errors.time = 'Enter a departure time.'
  if (!errors.date && !errors.time) {
    // Compared against the browser clock with a day of slack either way, since the origin
    // may be in a different timezone than the user.
    const departure = new Date(`${values.date}T${values.time}:00`)
    const dayMs = 86_400_000
    if (Number.isNaN(departure.getTime())) errors.date = 'Enter a valid date.'
    else if (departure.getTime() < now.getTime() - dayMs) errors.date = 'Departure must be in the future.'
    else if (departure.getTime() > now.getTime() + MAX_DAYS_AHEAD * dayMs)
      errors.date = `Forecasts are available up to ${MAX_DAYS_AHEAD} days ahead.`
  }

  const load = values.loadLb.trim() === '' ? NaN : Number(values.loadLb)
  if (Number.isNaN(load)) errors.loadLb = 'Enter the load weight in pounds.'
  else if (load <= 0) errors.loadLb = 'Load weight must be greater than 0 lb.'
  else if (load > MAX_LOAD_LB) errors.loadLb = `Load weight must be at most ${MAX_LOAD_LB.toLocaleString('en-US')} lb.`

  return errors
}

export function toRequest(values: TripFormValues): TripAnalysisRequest {
  if (!values.origin || !values.destination) throw new Error('validated form required')
  return {
    origin: values.origin,
    destination: values.destination,
    departure_local: `${values.date}T${values.time}`,
    load_lb: Number(values.loadLb),
    interval_mi: values.interval,
  }
}

/** Next full hour in the browser's local time, as date/time input strings. */
export function defaultDeparture(now: Date = new Date()): { date: string; time: string } {
  const d = new Date(now)
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:00` }
}

/** Maps server field names to form field names. */
export function mapServerErrors(fields: Record<string, string>): TripFormErrors {
  const map: Record<string, keyof TripFormErrors> = {
    origin: 'origin',
    destination: 'destination',
    departure_local: 'date',
    departure: 'date',
    load_lb: 'loadLb',
  }
  const out: TripFormErrors = {}
  for (const [k, v] of Object.entries(fields)) {
    const key = map[k]
    if (key) out[key] = v
  }
  return out
}
