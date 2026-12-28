import { Suspense, lazy, useEffect, useState } from 'react'
import { useAnalyzeTrip, useHeatmap, useTrip } from './api/hooks'
import { ApiError } from './api/client'
import type { TripAnalysis } from './api/types'
import { CheckpointDetails } from './components/CheckpointDetails'
import { CheckpointList } from './components/CheckpointList'
import { EmptyState } from './components/EmptyState'
import { ForecastPanel } from './components/ForecastPanel'
import { Header } from './components/Header'
import { RecommendationPanel } from './components/RecommendationPanel'
import { RouteCard } from './components/RouteCard'
import { TripForm } from './components/TripForm'
import { Spinner } from './components/ui/Spinner'
import { readTripIdFromUrl, writeTripIdToUrl } from './lib/url'
import { mapServerErrors } from './lib/validation'
import { useTripStore } from './store/tripStore'

const RouteMap = lazy(() => import('./components/map/RouteMap').then((m) => ({ default: m.RouteMap })))

function defaultRouteId(analysis: TripAnalysis): string | null {
  return analysis.recommendation.route_id ?? analysis.routes[0]?.id ?? null
}

export default function App() {
  const analysisId = useTripStore((s) => s.analysisId)
  const setAnalysis = useTripStore((s) => s.setAnalysis)
  const selectedRouteId = useTripStore((s) => s.selectedRouteId)
  const selectRoute = useTripStore((s) => s.selectRoute)
  const selectedCheckpoint = useTripStore((s) => s.selectedCheckpoint)
  const selectCheckpoint = useTripStore((s) => s.selectCheckpoint)
  const [formKey, setFormKey] = useState(0)

  // Restore a shared/bookmarked analysis from ?trip=<id>, and follow browser navigation.
  useEffect(() => {
    const sync = () => setAnalysis(readTripIdFromUrl())
    sync()
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [setAnalysis])

  const trip = useTrip(analysisId)
  const heatmap = useHeatmap(trip.data ? analysisId : null)
  const analyze = useAnalyzeTrip((analysis) => {
    setAnalysis(analysis.id, defaultRouteId(analysis))
    writeTripIdToUrl(analysis.id)
  })

  const analysis = trip.data
  useEffect(() => {
    if (analysis && !selectedRouteId) selectRoute(defaultRouteId(analysis) ?? '')
  }, [analysis, selectedRouteId, selectRoute])

  const analyzeError = analyze.error instanceof ApiError ? analyze.error : null
  const serverFieldErrors = analyzeError ? mapServerErrors(analyzeError.fieldErrors()) : undefined
  const hasFieldErrors = serverFieldErrors && Object.keys(serverFieldErrors).length > 0
  const selectedRoute = analysis?.routes.find((r) => r.id === selectedRouteId)
  const checkpoint =
    selectedRoute && selectedCheckpoint?.routeId === selectedRoute.id
      ? selectedRoute.checkpoints.find((c) => c.index === selectedCheckpoint.index)
      : undefined

  const newTrip = () => {
    setAnalysis(null)
    writeTripIdToUrl(null)
    analyze.reset()
    setFormKey((k) => k + 1)
  }

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      <Header analysis={analysis} onNewTrip={newTrip} />
      <div className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        <aside className="order-2 w-full shrink-0 space-y-4 border-slate-200 bg-slate-50 p-4 lg:order-1 lg:w-[420px] lg:overflow-y-auto lg:border-r">
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h1 className="mb-3 text-sm font-semibold text-slate-900">Plan a trip</h1>
            <TripForm
              key={`${formKey}-${analysis?.id ?? 'new'}`}
              initial={analysis?.request}
              isPending={analyze.isPending}
              serverErrors={hasFieldErrors ? serverFieldErrors : undefined}
              onSubmit={(req) => analyze.mutate(req)}
            />
            {analyze.error && !hasFieldErrors && (
              <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 ring-1 ring-red-200">
                {analyze.error.message}
              </p>
            )}
          </section>

          {trip.isLoading && (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Spinner /> Loading trip…
            </p>
          )}
          {trip.error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 ring-1 ring-red-200">
              Could not load this trip: {trip.error.message}
            </p>
          )}

          {!analysis && !trip.isLoading && <EmptyState />}

          {analysis && (
            <>
              <RecommendationPanel analysis={analysis} />
              <section aria-label="Route options" className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Route options ({analysis.routes.length})
                </h2>
                {analysis.routes.map((route) => (
                  <RouteCard
                    key={route.id}
                    route={route}
                    timeZone={analysis.timezone}
                    recommendedId={analysis.recommendation.route_id}
                    selected={route.id === selectedRouteId}
                    onSelect={() => selectRoute(route.id)}
                  />
                ))}
              </section>
              {selectedRoute && checkpoint && (
                <CheckpointDetails
                  route={selectedRoute}
                  checkpoint={checkpoint}
                  timeZone={analysis.timezone}
                  onClose={() => selectCheckpoint(null)}
                />
              )}
              {selectedRoute && <CheckpointList route={selectedRoute} timeZone={analysis.timezone} />}
            </>
          )}
        </aside>

        <main className="relative order-1 flex flex-1 flex-col lg:order-2">
          <div className="relative h-[55vh] min-h-[320px] lg:h-auto lg:flex-1">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-slate-400">
                  <Spinner className="h-6 w-6" />
                </div>
              }
            >
              <RouteMap analysis={analysis} heatmap={heatmap.data} />
            </Suspense>
            {analyze.isPending && (
              <div className="absolute inset-0 z-[1000] flex items-center justify-center bg-white/40 backdrop-blur-[1px]">
                <div className="flex items-center gap-2 rounded-lg bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-lg">
                  <Spinner /> Generating routes and sampling forecasts at each checkpoint…
                </div>
              </div>
            )}
          </div>
          {analysis && (
            <div className="border-b border-slate-200 bg-slate-50 p-3 lg:absolute lg:bottom-3 lg:right-3 lg:z-[1000] lg:w-[620px] lg:border-0 lg:bg-transparent lg:p-0">
              <ForecastPanel
                heatmap={heatmap.data}
                isLoading={heatmap.isLoading}
                error={heatmap.error}
                timeZone={analysis.timezone}
                departureUtc={analysis.departure_utc}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
