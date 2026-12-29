import type { ReactNode } from 'react'
import { useTripHistory } from '../api/hooks'
import type { HistoryRisk, TripHistoryRequest, TripSummary } from '../api/types'
import { LOCAL_TIME_ZONE, formatDateTime, formatWeight } from '../lib/format'
import { useDebouncedValue } from '../lib/useDebouncedValue'
import { NO_FILTERS, useHistoryControls } from '../store/historyControls'
import { useKnownTrips } from '../store/knownTrips'
import { TripHistoryMap } from './TripHistoryMap'
import { OverallRisk } from './ui/OverallRisk'

const PAGE_SIZE = 10
const setControls = useHistoryControls.setState

const RISK_OPTIONS: { value: HistoryRisk; label: string }[] = [
  { value: 'Low', label: 'Low' },
  { value: 'Moderate', label: 'Moderate' },
  { value: 'High', label: 'High' },
  { value: 'Severe', label: 'Severe' },
  { value: 'no_safe_route', label: 'No safe route' },
  { value: 'insufficient_data', label: 'Unknown (missing forecast)' },
]

const fieldClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100'
const buttonClass =
  'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-40'

const COLUMNS = ['Trip ID', 'Origin', 'Destination', 'Departure', 'Load', 'Recommended route', 'Overall risk', 'Analyzed']

interface Props {
  onOpen: (tripId: string) => void
  onPlan: () => void
}

export function TripHistory({ onOpen, onPlan }: Props) {
  const tripIds = useKnownTrips((s) => s.ids)
  const { filters, sort, page, layout } = useHistoryControls()
  const search = useDebouncedValue(filters.search.trim(), 300)

  const change = (next: Partial<typeof NO_FILTERS>) =>
    setControls((s) => ({ filters: { ...s.filters, ...next }, page: 1 }))

  const badRange = Boolean(filters.from && filters.to && filters.from > filters.to)
  const filtered = Object.values(filters).some(Boolean)
  const history = useTripHistory(
    {
      trip_ids: tripIds,
      search,
      analyzed_from: filters.from || null,
      analyzed_to: filters.to || null,
      timezone: LOCAL_TIME_ZONE,
      risk: filters.risk,
      recommended_route: filters.route,
      sort,
      page,
      page_size: PAGE_SIZE,
    },
    tripIds.length > 0 && !badRange,
  )
  const data = history.data
  const noTrips = tripIds.length === 0 || (data?.count === 0 && !filtered && !history.isPlaceholderData)

  let content: ReactNode
  if (noTrips) {
    content = (
      <Message title="No trips yet">
        <p>Trips you analyze or open in this browser appear here.</p>
        <button type="button" onClick={onPlan} className="mt-3 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          Plan a trip
        </button>
      </Message>
    )
  } else if (history.error) {
    content = (
      <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-8 text-center text-sm text-red-900">
        <h2 className="font-semibold">Could not load your trips</h2>
        <p className="mt-1">{history.error.message}</p>
        <button type="button" onClick={() => void history.refetch()} disabled={history.isFetching} className={`${buttonClass} mt-3`}>
          Try again
        </button>
      </div>
    )
  } else if (!data) {
    content = badRange ? null : <Skeleton />
  } else if (data.count === 0) {
    content = (
      <Message title="No matching trips">
        <button type="button" onClick={() => change(NO_FILTERS)} className={`${buttonClass} mt-2`}>
          Clear filters
        </button>
      </Message>
    )
  } else {
    content = (
      <>
        {layout === 'map' ? (
          <TripHistoryMap trips={data.results} busy={history.isPlaceholderData} onOpen={onOpen} />
        ) : (
          <TripTable trips={data.results} busy={history.isPlaceholderData} onOpen={onOpen} />
        )}
        <nav aria-label="Pages" className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-600">
          <p role="status">
            {(data.page - 1) * PAGE_SIZE + 1}–{(data.page - 1) * PAGE_SIZE + data.results.length} of {data.count} trips
          </p>
          <div className="flex items-center gap-2">
            <button type="button" className={buttonClass} disabled={data.page <= 1 || history.isPlaceholderData} onClick={() => setControls({ page: data.page - 1 })}>
              Previous
            </button>
            <span>
              Page {data.page} of {data.pages}
            </span>
            <button type="button" className={buttonClass} disabled={data.page >= data.pages || history.isPlaceholderData} onClick={() => setControls({ page: data.page + 1 })}>
              Next
            </button>
          </div>
        </nav>
      </>
    )
  }

  return (
    <main className="flex-1 bg-slate-50 lg:min-h-0 lg:overflow-y-auto">
      <div className="mx-auto max-w-7xl p-4 pb-24 sm:p-6 sm:pb-24">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-semibold text-slate-900">Trip History</h1>
          {!noTrips && (
            <div role="group" aria-label="Layout" className="flex rounded-lg bg-slate-200/70 p-0.5">
              {(['list', 'map'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={layout === l}
                  onClick={() => setControls({ layout: l })}
                  className={`rounded-md px-3 py-1 text-xs font-semibold capitalize transition ${
                    layout === l ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="mt-0.5 text-sm text-slate-600">
          Trips analyzed or opened in this browser. Each one opens as it was originally saved.
        </p>

        {!noTrips && (
          <form
            role="search"
            aria-label="Filter trips"
            onSubmit={(e) => e.preventDefault()}
            className="my-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_1fr_auto] lg:items-end"
          >
            <Field label="Origin or destination" className="col-span-2 lg:col-span-1">
              <input type="search" maxLength={100} placeholder="e.g. Dallas" className={fieldClass} value={filters.search} onChange={(e) => change({ search: e.target.value })} />
            </Field>
            <Field label="Analyzed from">
              <input type="date" className={fieldClass} max={filters.to || undefined} aria-invalid={badRange} value={filters.from} onChange={(e) => change({ from: e.target.value })} />
            </Field>
            <Field label="Analyzed to">
              <input type="date" className={fieldClass} min={filters.from || undefined} aria-invalid={badRange} value={filters.to} onChange={(e) => change({ to: e.target.value })} />
            </Field>
            <Field label="Overall risk">
              <select className={fieldClass} value={filters.risk} onChange={(e) => change({ risk: e.target.value as HistoryRisk | '' })}>
                <option value="">All</option>
                {RISK_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Recommended">
              <select className={fieldClass} value={filters.route} onChange={(e) => change({ route: e.target.value })}>
                <option value="">All</option>
                {['A', 'B', 'C'].map((id) => (
                  <option key={id} value={id}>
                    Route {id}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sort by">
              <select
                className={fieldClass}
                value={sort}
                onChange={(e) => setControls({ sort: e.target.value as TripHistoryRequest['sort'], page: 1 })}
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </Field>
            <button type="button" className={`${buttonClass} self-end py-2.5`} disabled={!filtered} onClick={() => change(NO_FILTERS)}>
              Clear
            </button>
            {badRange && (
              <p role="alert" className="col-span-full text-xs text-red-600">
                The end date must not be before the start date.
              </p>
            )}
          </form>
        )}
        {noTrips ? <div className="mt-4">{content}</div> : content}
      </div>
    </main>
  )
}

function Field({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block min-w-0 text-xs font-medium text-slate-600 ${className}`}>
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  )
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-600">
      <h2 className="font-semibold text-slate-800">{title}</h2>
      {children}
    </div>
  )
}

function Skeleton() {
  return (
    <div role="status" className="space-y-px overflow-hidden rounded-xl border border-slate-200 bg-white">
      <span className="sr-only">Loading trips…</span>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} aria-hidden className="flex animate-pulse items-center gap-4 p-4 motion-reduce:animate-none">
          <div className="h-4 flex-1 rounded bg-slate-200" />
          <div className="h-4 flex-1 rounded bg-slate-200" />
          <div className="h-4 w-20 rounded bg-slate-200" />
        </div>
      ))}
    </div>
  )
}

/** A table on large screens. Below that each row becomes a card with its own field labels. */
function TripTable({ trips, busy, onOpen }: { trips: TripSummary[]; busy: boolean; onOpen: (id: string) => void }) {
  return (
    <table aria-label="Analyzed trips" aria-busy={busy} className={`block w-full text-left text-sm transition lg:table lg:overflow-hidden lg:rounded-xl lg:bg-white lg:shadow-sm lg:ring-1 lg:ring-slate-200 ${busy ? 'opacity-50' : ''}`}>
      <thead className="hidden bg-slate-100 text-xs text-slate-600 lg:table-header-group">
        <tr>
          {COLUMNS.map((c) => (
            <th key={c} scope="col" className="px-3 py-2.5 font-semibold">
              {c}
            </th>
          ))}
          <th scope="col">
            <span className="sr-only">Action</span>
          </th>
        </tr>
      </thead>
      <tbody className="block space-y-3 lg:table-row-group lg:divide-y lg:divide-slate-100">
        {trips.map((trip) => (
          <tr key={trip.id} className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:table-row lg:border-0 lg:p-0 lg:shadow-none lg:hover:bg-slate-50">
            <Cell label={COLUMNS[0]!}>
              <span title={trip.id} className="font-mono text-xs text-slate-500">
                {trip.id.slice(0, 8)}
              </span>
            </Cell>
            <Cell label={COLUMNS[1]!} className="order-first font-medium text-slate-900 lg:order-none">
              <Place label={trip.origin} />
            </Cell>
            <Cell label={COLUMNS[2]!} className="order-first font-medium text-slate-900 lg:order-none">
              <Place label={trip.destination} />
            </Cell>
            <Cell label={COLUMNS[3]!}>{formatDateTime(trip.departure_utc, trip.timezone, { weekday: false, year: true })}</Cell>
            <Cell label={COLUMNS[4]!}>
              <span className="whitespace-nowrap">{formatWeight(trip.load_lb)}</span>
            </Cell>
            <Cell label={COLUMNS[5]!}>
              {trip.recommended_route ? `Route ${trip.recommended_route.id} · ${trip.recommended_route.label}` : 'None'}
            </Cell>
            <Cell label={COLUMNS[6]!}>
              <OverallRisk trip={trip} />
            </Cell>
            <Cell label={COLUMNS[7]!}>{formatDateTime(trip.created_at, LOCAL_TIME_ZONE, { weekday: false, year: true })}</Cell>
            <td className="col-span-2 lg:px-3 lg:py-3 lg:text-right">
              <button
                type="button"
                onClick={() => onOpen(trip.id)}
                aria-label={`View analysis: ${trip.origin} to ${trip.destination}`}
                className="w-full whitespace-nowrap rounded-lg bg-ink-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-ink-900 lg:w-auto"
              >
                View Analysis
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Cell({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <td className={`min-w-0 text-slate-700 lg:px-3 lg:py-3 ${className}`}>
      <span aria-hidden className="mb-0.5 block text-[11px] font-normal text-slate-500 lg:hidden">
        {label}
      </span>
      {children}
    </td>
  )
}

function Place({ label }: { label: string }) {
  return (
    <span title={label} className="line-clamp-2">
      {label}
    </span>
  )
}
