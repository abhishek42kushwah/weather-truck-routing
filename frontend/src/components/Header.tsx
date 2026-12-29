import type { TripAnalysis } from '../api/types'
import { formatDateTime, formatWeight } from '../lib/format'

interface Props {
  view: 'plan' | 'history'
  analysis: TripAnalysis | undefined
  onNavigate: (view: 'plan' | 'history') => void
  onNewTrip: () => void
}

const NAV = [
  { view: 'plan', label: 'Planner' },
  { view: 'history', label: 'Trip History' },
] as const

export function Header({ view, analysis, onNavigate, onNewTrip }: Props) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 bg-ink-900 px-4 text-white">
      <div className="flex min-w-0 items-center gap-3">
        <img src="/favicon.svg" alt="" className="h-8 w-8" />
        <div className="hidden min-w-0 sm:block">
          <p className="text-sm font-semibold leading-tight">RouteSafe</p>
          <p className="text-[11px] leading-tight text-teal-200/80">Weather-aware truck routing</p>
        </div>
        <nav aria-label="Main" className="flex shrink-0 gap-1 sm:ml-3">
          {NAV.map((item) => (
            <button
              key={item.view}
              type="button"
              aria-current={view === item.view ? 'page' : undefined}
              onClick={() => onNavigate(item.view)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                view === item.view ? 'bg-white/15 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>
      {analysis && (
        <div className="hidden min-w-0 flex-1 items-center justify-center gap-2 text-xs text-slate-200 lg:flex">
          <span className="truncate font-medium">{analysis.request.origin.label.split(',')[0]}</span>
          <span aria-hidden>→</span>
          <span className="truncate font-medium">{analysis.request.destination.label.split(',')[0]}</span>
          <span className="text-slate-400">·</span>
          <span>Departs {formatDateTime(analysis.departure_utc, analysis.timezone)}</span>
          <span className="text-slate-400">·</span>
          <span>{formatWeight(analysis.request.load_lb)}</span>
        </div>
      )}
      <div className="flex items-center gap-3">
        {analysis && (
          <span className="hidden text-[11px] text-slate-300 xl:inline">
            Forecast: {analysis.forecast.provider}, issued {formatDateTime(analysis.forecast.generated_at, analysis.timezone, { weekday: false })}
          </span>
        )}
        {analysis && (
          <button
            type="button"
            onClick={onNewTrip}
            className="rounded-md bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20"
          >
            New trip
          </button>
        )}
      </div>
    </header>
  )
}
