import { useReverseGeocode } from '../api/hooks'
import type { Checkpoint, RouteOption } from '../api/types'
import { formatDateTime, formatDuration, formatMiles, formatNumber } from '../lib/format'
import { UNAVAILABLE_REASON_TEXT } from '../lib/risk'
import { RiskBadge } from './ui/RiskBadge'

interface Props {
  route: RouteOption
  checkpoint: Checkpoint
  timeZone: string
  provider: string // who supplied this trip's weather
  onClose: () => void
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-900">{children}</dd>
    </div>
  )
}

export function CheckpointDetails({ route, checkpoint: cp, timeZone, provider, onClose }: Props) {
  const place = useReverseGeocode(cp.lat, cp.lon)
  const w = cp.weather
  const r = cp.risk
  return (
    <section aria-label="Checkpoint details" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {route.name} · Checkpoint #{cp.index}
          </p>
          <h3 className="text-sm font-semibold text-slate-900">
            {place.data?.label ?? (place.isLoading ? 'Locating…' : 'Unnamed location')}
          </h3>
          <p className="font-mono text-[11px] text-slate-500">
            {cp.lat.toFixed(4)}, {cp.lon.toFixed(4)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          aria-label="Close checkpoint details"
        >
          ✕
        </button>
      </div>

      <dl className="mt-3 divide-y divide-slate-100 text-xs">
        <Row label="Distance from origin">{formatMiles(cp.distance_mi, 1)}</Row>
        <Row label="Estimated arrival">
          {formatDateTime(cp.eta_utc, timeZone)}
          <span className="block text-[11px] font-normal text-slate-500">+{formatDuration(cp.elapsed_s)} after departure</span>
        </Row>
        {w ? (
          <>
            <Row label="Wind (sustained)">
              {formatNumber(w.wind_mph, 1)} mph
              {w.gust_mph != null && (
                <span className="font-normal text-slate-500"> · gusts {formatNumber(w.gust_mph, 0)}</span>
              )}
            </Row>
            <Row label="Rain intensity">{formatNumber(w.rain_in_hr, 3)} in/hr</Row>
            <Row label="Snow intensity">{formatNumber(w.snow_in_hr, 3)} in/hr</Row>
          </>
        ) : (
          <Row label="Forecast">
            <span className="text-slate-600">{UNAVAILABLE_REASON_TEXT[cp.unavailable_reason ?? ''] ?? 'Unavailable'}</span>
          </Row>
        )}
      </dl>

      {r ? (
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-slate-50 p-2">
            <p className="text-slate-500">Weather risk</p>
            <div className="mt-1">
              <RiskBadge level={r.weather} size="md" />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Wind {r.wind} · Rain {r.rain} · Snow {r.snow}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2">
            <p className="text-slate-500">Load-adjusted risk</p>
            <div className="mt-1">
              <RiskBadge level={r.overall} size="md" />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {r.load_rule ?? `No load rule applies at ${formatNumber(w?.wind_mph ?? 0, 0)} mph wind.`}
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-3 rounded-md bg-slate-100 px-2 py-1.5 text-xs text-slate-600">
          Risk cannot be assessed without a forecast; this route is not eligible for recommendation.
        </p>
      )}
      {w && (
        <p className="mt-2 text-[11px] text-slate-400">
          Forecast hour ending {formatDateTime(w.valid_hour_utc, timeZone, { weekday: false })} · {provider}
        </p>
      )}
    </section>
  )
}
