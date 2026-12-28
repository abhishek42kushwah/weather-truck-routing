import type { TripAnalysis } from '../api/types'

export function RecommendationPanel({ analysis }: { analysis: TripAnalysis }) {
  const { recommendation, notices, routes } = analysis
  const recommended = routes.find((r) => r.id === recommendation.route_id)
  const ok = recommendation.status === 'recommended'

  return (
    <section
      aria-label="Recommendation"
      className={`rounded-xl border p-4 ${ok ? 'border-brand-500/40 bg-brand-50' : 'border-red-300 bg-red-50'}`}
    >
      <p className={`text-[11px] font-semibold uppercase tracking-wide ${ok ? 'text-brand-700' : 'text-red-700'}`}>
        {ok ? 'Recommended route' : recommendation.status === 'no_safe_route' ? 'No safe route' : 'Cannot recommend'}
      </p>
      <h2 className="mt-0.5 text-base font-semibold text-slate-900">
        {ok && recommended ? `${recommended.name} · ${recommended.label}` : recommendation.message}
      </h2>
      {recommendation.reasons.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-slate-700">
          {recommendation.reasons.map((reason) => (
            <li key={reason} className="flex gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" aria-hidden />
              {reason}
            </li>
          ))}
        </ul>
      )}
      {recommendation.excluded.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {recommendation.excluded.map((ex) => (
            <li key={ex.route_id} className="text-red-800">
              <span className="font-semibold">Route {ex.route_id}:</span> {ex.reason}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-slate-500">
        Ranked by fewest Severe miles, then fewest High miles, lowest average risk, and shortest travel time.
      </p>
      {notices.map((n) => (
        <p key={n} className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900 ring-1 ring-amber-300/60">
          {n}
        </p>
      ))}
    </section>
  )
}
