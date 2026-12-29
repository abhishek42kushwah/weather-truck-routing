import type { TripAnalysis } from '../api/types'
import { LOCAL_TIME_ZONE, formatDateTime } from '../lib/format'

export function SavedAnalysisBanner({ analysis, onBack }: { analysis: TripAnalysis; onBack: () => void }) {
  return (
    <section aria-label="Saved analysis" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Saved analysis</p>
      <p className="mt-0.5 text-sm font-semibold">
        Analyzed <time dateTime={analysis.created_at}>{formatDateTime(analysis.created_at, LOCAL_TIME_ZONE, { year: true })}</time>
      </p>
      <p className="mt-1 text-xs">
        Routes, weather, risk levels and the recommendation are shown as they were saved. They don’t reflect current
        conditions.
      </p>
      <button type="button" onClick={onBack} className="mt-2 text-xs font-semibold text-amber-900 underline">
        Open Trip History
      </button>
    </section>
  )
}
