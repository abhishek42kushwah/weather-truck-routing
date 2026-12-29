import type { RiskLevel, RouteOption, TripAnalysis, TripSummary } from '../api/types'
import { RISK_STYLES, UNAVAILABLE_STYLE } from './risk'

/** Trips between the same two places, drawn as one line because they would cover each other. */
export interface TripPair {
  key: string
  trips: TripSummary[]
  color: string
}

type TripRisk = RiskLevel | 'Unknown'

// Unknown outranks Low, so a green line always means every trip under it was Low.
const SEVERITY: readonly TripRisk[] = ['Low', 'Unknown', 'Moderate', 'High', 'Severe', 'No Travel']

function tripRisk(trip: TripSummary): TripRisk {
  return trip.status === 'no_safe_route' ? 'No Travel' : (trip.risk_level ?? 'Unknown')
}

export function pairTrips(trips: TripSummary[]): TripPair[] {
  const pairs = new Map<string, TripSummary[]>()
  for (const trip of trips) {
    const key = [...trip.origin_position, ...trip.destination_position].map((n) => n.toFixed(2)).join()
    pairs.set(key, [...(pairs.get(key) ?? []), trip])
  }
  return [...pairs].map(([key, group]) => {
    const worst = group.map(tripRisk).reduce((a, b) => (SEVERITY.indexOf(b) > SEVERITY.indexOf(a) ? b : a))
    return { key, trips: group, color: worst === 'Unknown' ? UNAVAILABLE_STYLE.color : RISK_STYLES[worst].color }
  })
}

/** The trip a click on a pair selects: its first, then the next one on each further click. */
export function nextInPair(pair: TripPair, selectedId: string | null): string {
  const at = pair.trips.findIndex((t) => t.id === selectedId)
  return pair.trips[(at + 1) % pair.trips.length]!.id
}

/** The saved recommended route, or every route when none was recommended. */
export function routesToDraw(analysis: TripAnalysis): RouteOption[] {
  const recommended = analysis.routes.filter((r) => r.id === analysis.recommendation.route_id)
  return recommended.length > 0 ? recommended : analysis.routes
}
