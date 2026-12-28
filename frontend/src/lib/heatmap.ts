import type { Band, Heatmap, RiskLevel, Thresholds, WeatherLayer } from '../api/types'
import { RISK_LEVELS, RISK_STYLES } from './risk'

const BAND_KEY: Record<WeatherLayer, keyof Thresholds> = {
  wind: 'wind_mph',
  rain: 'rain_in_hr',
  snow: 'snow_in_hr',
}

export function bandFor(layer: WeatherLayer, thresholds: Thresholds): Band {
  return thresholds[BAND_KEY[layer]]
}

/**
 * Display-only banding of a raw weather value using the threshold table served by the API
 * (the backend risk engine remains the authority for checkpoint risk).
 */
export function levelFor(value: number, band: Band): RiskLevel {
  const noTravel = band.no_travel_inclusive ? value >= band.no_travel : value > band.no_travel
  if (noTravel) return 'No Travel'
  if (value >= band.severe) return 'Severe'
  if (value >= band.high) return 'High'
  if (value >= band.moderate) return 'Moderate'
  return 'Low'
}

export interface HeatPoint {
  lat: number
  lon: number
  rgb: [number, number, number]
  alpha: number
}

/** Opacity grows with severity so calm areas recede and hazards stand out. */
const LEVEL_ALPHA: Record<RiskLevel, [number, number]> = {
  Low: [0, 0.22],
  Moderate: [0.4, 0.55],
  High: [0.55, 0.7],
  Severe: [0.7, 0.82],
  'No Travel': [0.85, 0.85],
}

export function intensityInBand(value: number, level: RiskLevel, band: Band): number {
  const edges: Record<RiskLevel, [number, number]> = {
    Low: [0, band.moderate],
    Moderate: [band.moderate, band.high],
    High: [band.high, band.severe],
    Severe: [band.severe, band.no_travel],
    'No Travel': [band.no_travel, band.no_travel],
  }
  const [lo, hi] = edges[level]
  return hi > lo ? Math.min(1, Math.max(0, (value - lo) / (hi - lo))) : 1
}

export function buildFrame(heatmap: Heatmap, layer: WeatherLayer, hour: number): HeatPoint[] {
  const band = bandFor(layer, heatmap.thresholds)
  const values = heatmap.layers[layer]
  const out: HeatPoint[] = []
  heatmap.points.forEach(([lat, lon], i) => {
    const value = values[i]?.[hour]
    if (value == null || value <= 0) return
    const level = levelFor(value, band)
    const [a0, a1] = LEVEL_ALPHA[level]
    const alpha = a0 + (a1 - a0) * intensityInBand(value, level, band)
    if (alpha < 0.02) return
    out.push({ lat, lon, rgb: RISK_STYLES[level].rgb, alpha })
  })
  return out
}

/** Highest level present in a frame, for the slider's at-a-glance summary. */
export function frameMaxLevel(heatmap: Heatmap, layer: WeatherLayer, hour: number): RiskLevel | null {
  const band = bandFor(layer, heatmap.thresholds)
  let max = -1
  for (const series of heatmap.layers[layer]) {
    const v = series[hour]
    if (v == null) continue
    max = Math.max(max, RISK_LEVELS.indexOf(levelFor(v, band)))
  }
  return max >= 0 ? (RISK_LEVELS[max] ?? null) : null
}

export function legendStops(layer: WeatherLayer, thresholds: Thresholds): { level: RiskLevel; range: string }[] {
  const b = bandFor(layer, thresholds)
  const unit = layer === 'wind' ? 'mph' : 'in/hr'
  const f = (v: number) => (layer === 'wind' ? String(v) : v.toFixed(2))
  return [
    { level: 'Low', range: `< ${f(b.moderate)}` },
    { level: 'Moderate', range: `${f(b.moderate)}–${f(b.high)}` },
    { level: 'High', range: `${f(b.high)}–${f(b.severe)}` },
    { level: 'Severe', range: `${f(b.severe)}–${f(b.no_travel)}` },
    { level: 'No Travel', range: `${b.no_travel_inclusive ? '≥' : '>'} ${f(b.no_travel)} ${unit}` },
  ]
}
