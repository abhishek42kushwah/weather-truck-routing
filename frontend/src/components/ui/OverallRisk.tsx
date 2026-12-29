import type { TripSummary } from '../../api/types'
import { RiskBadge } from './RiskBadge'

/** Worst level on the recommended route, or why there is none. */
export function OverallRisk({ trip }: { trip: TripSummary }) {
  if (trip.status === 'no_safe_route') {
    return (
      <span className="whitespace-nowrap rounded-md bg-purple-100 px-1.5 py-0.5 text-[11px] font-semibold text-purple-900 ring-1 ring-purple-700/40 ring-inset">
        No safe route
      </span>
    )
  }
  return <RiskBadge level={trip.risk_level} unavailableLabel="Unknown" />
}
