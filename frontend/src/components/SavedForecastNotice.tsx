/** Takes the forecast panel's place for a saved trip: the corridor heatmap isn't part of what is saved. */
export function SavedForecastNotice({ onShowCurrent }: { onShowCurrent?: () => void }) {
  return (
    <section aria-label="Weather forecast" className="rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Corridor forecast</h2>
      <p className="mt-1 text-xs text-slate-600">
        The original heatmap isn’t available: only the weather at each checkpoint is saved with a trip. Select a
        checkpoint to see its original values.
      </p>
      {onShowCurrent && (
        <button type="button" onClick={onShowCurrent} className="mt-2 text-xs font-semibold text-brand-700 underline">
          Show the current forecast instead
        </button>
      )}
    </section>
  )
}
