import { Suspense, lazy, useMemo } from 'react'
import { useTrip } from '../api/hooks'
import type { TripSummary } from '../api/types'
import { LOCAL_TIME_ZONE, formatDateTime, formatWeight } from '../lib/format'
import { pairTrips } from '../lib/historyMap'
import { useHistoryControls } from '../store/historyControls'
import { OverallRisk } from './ui/OverallRisk'
import { Spinner } from './ui/Spinner'

const HistoryMap = lazy(() => import('./map/HistoryMap').then((m) => ({ default: m.HistoryMap })))

const select = (selectedId: string | null) => useHistoryControls.setState({ selectedId })
const stepClass =
  'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-40'

interface Props {
  trips: TripSummary[]
  busy: boolean
  onOpen: (tripId: string) => void
}

/** The trips on the current page of Trip History, on a map. Only the selected trip's routes are loaded. */
export function TripHistoryMap({ trips, busy, onOpen }: Props) {
  const selectedId = useHistoryControls((s) => s.selectedId)
  const at = trips.findIndex((t) => t.id === selectedId) // -1 when the trip is on another page
  const trip = trips[at]
  const saved = useTrip(trip?.id ?? null)
  const pairs = useMemo(() => pairTrips(trips), [trips])
  const sharing = pairs.find((p) => p.trips.some((t) => t.id === trip?.id))?.trips.length ?? 0

  return (
    <div aria-busy={busy} className={`grid gap-3 transition lg:grid-cols-[1fr_20rem] ${busy ? 'opacity-50' : ''}`}>
      <div className="relative isolate h-[50vh] min-h-[320px] overflow-hidden rounded-xl border border-slate-200 shadow-sm lg:h-[calc(100dvh-22rem)] lg:min-h-[420px]">
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center text-slate-400">
              <Spinner className="h-6 w-6" />
            </div>
          }
        >
          <HistoryMap pairs={pairs} selected={trip} analysis={trip && saved.data} onSelect={select} />
        </Suspense>
      </div>

      <section aria-label="Selected trip" className="self-start rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
        {trip ? (
          <>
            <h2 className="font-semibold text-slate-900">
              {trip.origin} → {trip.destination}
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-xs text-slate-700">
              <Item label="Departure">{formatDateTime(trip.departure_utc, trip.timezone, { weekday: false, year: true })}</Item>
              <Item label="Analyzed">{formatDateTime(trip.created_at, LOCAL_TIME_ZONE, { weekday: false, year: true })}</Item>
              <Item label="Load">{formatWeight(trip.load_lb)}</Item>
              <Item label="Overall risk">
                <OverallRisk trip={trip} />
              </Item>
            </dl>
            <p className="mt-3 text-xs text-slate-500">
              {saved.error ? (
                <span role="alert" className="text-red-600">
                  Could not load the saved route.{' '}
                  <button type="button" onClick={() => void saved.refetch()} className="font-semibold underline">
                    Try again
                  </button>
                </span>
              ) : !saved.data ? (
                'Loading the saved route…'
              ) : trip.recommended_route ? (
                `Showing the saved Route ${trip.recommended_route.id} · ${trip.recommended_route.label}.`
              ) : (
                'No route was recommended, so all of them are shown.'
              )}
            </p>
            {sharing > 1 && (
              <p className="mt-1 text-xs text-slate-500">
                {sharing} trips on this page join these places. Click a pin again for the next one.
              </p>
            )}
            <button
              type="button"
              onClick={() => onOpen(trip.id)}
              className="mt-4 w-full rounded-lg bg-ink-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-ink-900"
            >
              View Analysis
            </button>
          </>
        ) : (
          <p className="text-slate-600">
            Select a trip on the map, or step through them here. Dashed lines join each trip’s start and end; they are
            not the road route. Their color is the overall risk, the most serious one where trips overlap.
          </p>
        )}
        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-600">
          <button type="button" className={stepClass} disabled={at <= 0} onClick={() => select(trips[at - 1]!.id)}>
            Previous trip
          </button>
          {trip && (
            <button type="button" onClick={() => select(null)} className="font-semibold text-brand-700 underline">
              Show all
            </button>
          )}
          <button type="button" className={stepClass} disabled={at >= trips.length - 1} onClick={() => select(trips[at + 1]!.id)}>
            Next trip
          </button>
        </div>
      </section>
    </div>
  )
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  )
}
