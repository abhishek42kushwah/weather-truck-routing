import type { RouteOption } from '../api/types'
import { formatDateTime, formatDuration, formatMiles, formatNumber } from '../lib/format'
import { RISK_LEVELS, RISK_STYLES, UNAVAILABLE_STYLE, routeBadge } from '../lib/risk'
import { RiskBadge } from './ui/RiskBadge'

interface Props {
  route: RouteOption
  timeZone: string
  recommendedId: string | null
  selected: boolean
  onSelect: () => void
}

const BADGE = {
  recommended: { text: 'Recommended', cls: 'bg-brand-600 text-white' },
  unsafe: { text: 'Unsafe · No Travel', cls: 'bg-purple-800 text-white' },
  incomplete: { text: 'Incomplete forecast', cls: 'bg-slate-500 text-white' },
} as const

export function RiskMilesBar({ route }: { route: RouteOption }) {
  const total = route.distance_mi || 1
  const parts = [
    ...RISK_LEVELS.map((level) => ({ key: level, miles: route.risk.miles[level], color: RISK_STYLES[level].color })),
    { key: 'No data', miles: route.risk.unavailable_miles, color: UNAVAILABLE_STYLE.color },
  ].filter((p) => p.miles > 0)
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200" role="img" aria-label="Risk miles breakdown">
      {parts.map((p) => (
        <div
          key={p.key}
          title={`${p.key}: ${formatMiles(p.miles, 1)}`}
          style={{ width: `${(p.miles / total) * 100}%`, background: p.color }}
        />
      ))}
    </div>
  )
}

export function RouteCard({ route, timeZone, recommendedId, selected, onSelect }: Props) {
  const badge = routeBadge(route, recommendedId)
  const { miles } = route.risk
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`w-full rounded-xl border bg-white p-3.5 text-left shadow-sm transition hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
        selected ? 'border-ink-800 ring-1 ring-ink-800' : 'border-slate-200'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-ink-800 text-xs font-bold text-white">
              {route.id}
            </span>
            <span className="truncate text-sm font-semibold text-slate-900">{route.label}</span>
          </div>
          {route.major_roads.length > 0 && (
            <p className="mt-1 truncate text-xs text-slate-500">via {route.major_roads.join(', ')}</p>
          )}
        </div>
        {badge && (
          <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${BADGE[badge].cls}`}>
            {BADGE[badge].text}
          </span>
        )}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt className="text-slate-500">Distance</dt>
          <dd className="font-semibold text-slate-900">{formatMiles(route.distance_mi)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Drive time</dt>
          <dd className="font-semibold text-slate-900">{formatDuration(route.duration_s)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Arrival</dt>
          <dd className="font-semibold text-slate-900">{formatDateTime(route.arrival_utc, timeZone, { weekday: false })}</dd>
        </div>
      </dl>

      <div className="mt-3">
        <RiskMilesBar route={route} />
      </div>
      <dl className="mt-2 grid grid-cols-4 gap-2 text-xs">
        <div>
          <dt className="text-slate-500">Severe</dt>
          <dd className="font-semibold text-red-700">{formatMiles(miles.Severe, 1)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">High</dt>
          <dd className="font-semibold text-orange-700">{formatMiles(miles.High, 1)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Avg risk</dt>
          <dd className="font-semibold text-slate-900">
            {route.risk.average_risk == null ? '—' : formatNumber(route.risk.average_risk, 2)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Worst</dt>
          <dd>
            <RiskBadge level={route.risk.max_level} />
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-[11px] text-slate-500">
        {route.checkpoint_count} checkpoints · Low {formatMiles(miles.Low)} · Moderate {formatMiles(miles.Moderate)}
        {miles['No Travel'] > 0 && ` · No Travel ${formatMiles(miles['No Travel'], 1)}`}
        {route.risk.unavailable_miles > 0 && ` · No forecast ${formatMiles(route.risk.unavailable_miles)}`}
      </p>
    </button>
  )
}
