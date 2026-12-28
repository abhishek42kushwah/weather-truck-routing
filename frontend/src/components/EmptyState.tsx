export function EmptyState() {
  return (
    <section className="rounded-xl border border-dashed border-slate-300 bg-white/60 p-4 text-sm text-slate-600">
      <h2 className="font-semibold text-slate-800">How routes are scored</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs">
        <li>Up to three truck routes are generated for your trip.</li>
        <li>Weather is forecast at each checkpoint for the hour your truck is expected to arrive there.</li>
        <li>Wind, rain and snow are classified Low → No Travel; heavy loads raise wind risk.</li>
        <li>
          The recommended route has the fewest Severe miles, then fewest High miles, lowest average risk, and shortest
          time. Routes with No Travel conditions are never recommended.
        </li>
      </ol>
    </section>
  )
}
