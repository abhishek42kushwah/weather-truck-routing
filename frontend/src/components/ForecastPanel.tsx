import { useEffect, useState } from 'react'
import type { Heatmap, WeatherLayer } from '../api/types'
import { LOCAL_TIME_ZONE, addHours, formatDateTime } from '../lib/format'
import { frameMaxLevel, legendStops } from '../lib/heatmap'
import { RISK_STYLES } from '../lib/risk'
import { useTripStore, type HeatLayerChoice } from '../store/tripStore'
import { RiskBadge } from './ui/RiskBadge'
import { Spinner } from './ui/Spinner'

const LAYERS: { id: HeatLayerChoice; label: string }[] = [
  { id: 'wind', label: 'Wind' },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snow' },
  { id: 'off', label: 'Off' },
]

const MAX_HOUR = 48
const PLAY_STEP_MS = 450

interface Props {
  heatmap: Heatmap | undefined
  isLoading: boolean
  error: Error | null
  onRetry?: () => void
  timeZone: string
  departureUtc: string
  /** Set when a saved trip shows a forecast that is newer than its analysis. */
  notOriginalFetchedAt?: number
}

export function ForecastPanel({ heatmap, isLoading, error, onRetry, timeZone, departureUtc, notOriginalFetchedAt }: Props) {
  const hour = useTripStore((s) => s.forecastHour)
  const setHour = useTripStore((s) => s.setForecastHour)
  const layer = useTripStore((s) => s.heatLayer)
  const setLayer = useTripStore((s) => s.setHeatLayer)
  const [playing, setPlaying] = useState(false)
  const availableHours = heatmap ? heatmap.hours - 1 : MAX_HOUR

  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => {
      const next = useTripStore.getState().forecastHour + 1
      if (next > availableHours) setPlaying(false)
      else setHour(next)
    }, PLAY_STEP_MS)
    return () => clearInterval(id)
  }, [playing, availableHours, setHour])

  const frameStart = heatmap?.start_utc ?? departureUtc
  const activeLayer: WeatherLayer | null = layer === 'off' ? null : layer
  const peak = heatmap && activeLayer ? frameMaxLevel(heatmap, activeLayer, hour) : null

  return (
    <section aria-label="Weather forecast" className="rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Corridor forecast</h2>
          {isLoading && <Spinner className="h-3.5 w-3.5 text-slate-400" />}
        </div>
        <div className="flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Weather layer">
          {LAYERS.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={layer === l.id}
              onClick={() => setLayer(l.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                layer === l.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {notOriginalFetchedAt !== undefined && (
        <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900 ring-1 ring-amber-300/60">
          <strong>Not the original forecast.</strong>{' '}
          {notOriginalFetchedAt > 0 &&
            `Fetched ${formatDateTime(new Date(notOriginalFetchedAt).toISOString(), LOCAL_TIME_ZONE, { weekday: false })}. `}
          The saved routes, checkpoints and risk levels don’t use it.
        </p>
      )}

      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (!playing && hour >= availableHours) setHour(0)
            setPlaying((p) => !p)
          }}
          disabled={!heatmap}
          aria-label={playing ? 'Pause forecast animation' : 'Play forecast animation'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-800 text-white transition hover:bg-ink-900 disabled:opacity-40"
        >
          {playing ? '❚❚' : '▶'}
        </button>
        <div className="min-w-0 flex-1">
          <input
            type="range"
            className="forecast-slider"
            min={0}
            max={MAX_HOUR}
            step={1}
            value={hour}
            aria-label="Forecast hour after departure"
            aria-valuetext={`${hour} hours after departure`}
            onChange={(e) => setHour(Math.min(Number(e.target.value), availableHours))}
          />
          <div className="mt-0.5 flex justify-between text-[10px] text-slate-400">
            <span>Departure</span>
            <span>+12h</span>
            <span>+24h</span>
            <span>+36h</span>
            <span>+48h</span>
          </div>
        </div>
        <div className="w-40 shrink-0 text-right">
          <p className="text-sm font-semibold text-slate-900">T+{hour}h</p>
          <p className="text-[11px] text-slate-500">{formatDateTime(addHours(frameStart, hour), timeZone)}</p>
        </div>
      </div>

      {error ? (
        <p role="status" className="mt-2 text-xs text-red-600">
          Heatmap unavailable: {error.message}{' '}
          {onRetry && (
            <button type="button" onClick={onRetry} disabled={isLoading} className="font-semibold underline">
              Retry
            </button>
          )}
        </p>
      ) : (
        activeLayer &&
        heatmap && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
            {legendStops(activeLayer, heatmap.thresholds).map((stop) => (
              <span key={stop.level} className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: RISK_STYLES[stop.level].color }} aria-hidden />
                {stop.level} {stop.range}
              </span>
            ))}
            {peak && (
              <span className="ml-auto inline-flex items-center gap-1">
                Peak in corridor: <RiskBadge level={peak} />
              </span>
            )}
          </div>
        )
      )}
      {heatmap && heatmap.hours < heatmap.requested_hours && (
        <p className="mt-1 text-[11px] text-amber-700">
          Forecast data ends at T+{heatmap.hours - 1}h (provider horizon).
        </p>
      )}
      {heatmap && (
        <p className="mt-1 text-[10px] text-slate-400">
          {heatmap.points.length} point forecasts every ~{Math.round(heatmap.spacing_mi)} mi across the corridor · {heatmap.provider}.
          Weather intensity only — load rules apply to checkpoint risk.
        </p>
      )}
    </section>
  )
}
