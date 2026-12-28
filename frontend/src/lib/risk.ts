import type { RiskLevel, RouteOption } from '../api/types'

/** Severity order used by the backend risk engine (Low → No Travel). */
export const RISK_LEVELS: readonly RiskLevel[] = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

export interface RiskStyle {
  color: string // map stroke / marker fill
  rgb: [number, number, number]
  badge: string // Tailwind classes for chips
}

export const RISK_STYLES: Record<RiskLevel, RiskStyle> = {
  Low: { color: '#16a34a', rgb: [22, 163, 74], badge: 'bg-emerald-50 text-emerald-800 ring-emerald-600/25' },
  Moderate: { color: '#eab308', rgb: [234, 179, 8], badge: 'bg-yellow-50 text-yellow-800 ring-yellow-600/30' },
  High: { color: '#f97316', rgb: [249, 115, 22], badge: 'bg-orange-50 text-orange-800 ring-orange-600/30' },
  Severe: { color: '#dc2626', rgb: [220, 38, 38], badge: 'bg-red-50 text-red-800 ring-red-600/30' },
  'No Travel': { color: '#6b21a8', rgb: [107, 33, 168], badge: 'bg-purple-100 text-purple-900 ring-purple-700/40' },
}

export const UNAVAILABLE_STYLE: RiskStyle = {
  color: '#94a3b8',
  rgb: [148, 163, 184],
  badge: 'bg-slate-100 text-slate-600 ring-slate-500/25',
}

export function riskStyle(level: RiskLevel | null | undefined): RiskStyle {
  return level ? RISK_STYLES[level] : UNAVAILABLE_STYLE
}

export type RouteBadge = 'recommended' | 'unsafe' | 'incomplete' | null

export function routeBadge(route: RouteOption, recommendedId: string | null): RouteBadge {
  if (route.risk.status === 'no_travel') return 'unsafe'
  if (route.risk.status === 'incomplete') return 'incomplete'
  return route.id === recommendedId ? 'recommended' : null
}

export const UNAVAILABLE_REASON_TEXT: Record<string, string> = {
  beyond_forecast_horizon: 'Arrival is beyond the forecast horizon',
  forecast_missing: 'Forecast data missing for this hour',
}
