import { Suspense, lazy, useEffect, useState } from 'react'
import { Toaster } from 'react-hot-toast'
import { useAnalyzeTrip, useHeatmap, useTrip } from './api/hooks'
import { ApiError } from './api/client'
import type { TripAnalysis, TripAnalysisRequest } from './api/types'
import { RouteSafeAssistant } from './components/assistant/RouteSafeAssistant'
import { CheckpointDetails } from './components/CheckpointDetails'
import { CheckpointList } from './components/CheckpointList'
import { EmptyState } from './components/EmptyState'
import { ForecastPanel } from './components/ForecastPanel'
import { Header } from './components/Header'
import { RecommendationPanel } from './components/RecommendationPanel'
import { RouteCard } from './components/RouteCard'
import { TripForm } from './components/TripForm'
import { SavedAnalysisBanner } from './components/SavedAnalysisBanner'
import { SavedForecastNotice } from './components/SavedForecastNotice'
import { TripHistory } from './components/TripHistory'
import { Spinner } from './components/ui/Spinner'
import { addHours } from './lib/format'
import { dismissError, showError } from './lib/toast'
import { isHistoryUrl, readTripIdFromUrl, writeHistoryToUrl, writeTripIdToUrl } from './lib/url'
import { mapServerErrors, type TripFormErrors } from './lib/validation'
import { rememberTrip } from './store/knownTrips'
import { useTripStore } from './store/tripStore'

/** Errors the form shows next to its own inputs; everything else goes to a toast. */
function formErrors(error: Error | null): TripFormErrors | undefined {
  const fields = error instanceof ApiError ? mapServerErrors(error.fieldErrors()) : {}
  return Object.keys(fields).length > 0 ? fields : undefined
}

const RouteMap = lazy(() => import('./components/map/RouteMap').then((m) => ({ default: m.RouteMap })))

function defaultRouteId(analysis: TripAnalysis): string | null {
  return analysis.recommendation.route_id ?? analysis.routes[0]?.id ?? null
}

/** The heatmap covers the 48 hours after departure; once they are over there is no forecast left to show. */
function hasUpcomingForecast(analysis: TripAnalysis): boolean {
  return new Date(addHours(analysis.departure_utc, 48)).getTime() > Date.now()
}

export default function App() {
  const view = useTripStore((s) => s.view)
  const setView = useTripStore((s) => s.setView)
  const liveAnalysisId = useTripStore((s) => s.liveAnalysisId)
  const setLiveAnalysis = useTripStore((s) => s.setLiveAnalysis)
  const analysisId = useTripStore((s) => s.analysisId)
  const setAnalysis = useTripStore((s) => s.setAnalysis)
  const selectedRouteId = useTripStore((s) => s.selectedRouteId)
  const selectRoute = useTripStore((s) => s.selectRoute)
  const selectedCheckpoint = useTripStore((s) => s.selectedCheckpoint)
  const selectCheckpoint = useTripStore((s) => s.selectCheckpoint)
  const [formKey, setFormKey] = useState(0)
  const [currentForecastFor, setCurrentForecastFor] = useState<string | null>(null)

  const analyze = useAnalyzeTrip()
  const resetAnalyze = analyze.reset

  // Restore a shared/bookmarked analysis from ?trip=<id>, and follow browser navigation.
  useEffect(() => {
    const sync = () => {
      if (isHistoryUrl()) return setView('history') // the trip behind it stays as it is
      setView('plan')
      resetAnalyze()
      dismissError()
      setAnalysis(readTripIdFromUrl())
    }
    sync()
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [setView, setAnalysis, resetAnalyze])

  const trip = useTrip(analysisId)
  // Only the checkpoint weather is stored. For a saved trip the heatmap would be a newer forecast,
  // so it is loaded only on request and labelled as such.
  const isSaved = analysisId !== null && analysisId !== liveAnalysisId
  const showHeatmap = !isSaved || currentForecastFor === analysisId
  const heatmap = useHeatmap(trip.data && showHeatmap ? analysisId : null)
  // Per-call callbacks are dropped by reset(), so leaving a trip abandons its pending re-analysis.
  const submitTrip = (req: TripAnalysisRequest) => {
    dismissError()
    analyze.mutate(req, {
      onSuccess: (result) => {
        setLiveAnalysis(result.id)
        setAnalysis(result.id, defaultRouteId(result))
        // If the user went to Trip History meanwhile, leave them there.
        if (useTripStore.getState().view === 'plan') writeTripIdToUrl(result.id)
      },
      onError: (error) => {
        if (!formErrors(error)) showError(error, { onRetry: () => submitTrip(req) })
      },
    })
  }

  const { error: tripError, refetch: refetchTrip } = trip
  useEffect(() => {
    if (!tripError) return
    const missing = tripError instanceof ApiError && tripError.status === 404
    showError(tripError, {
      title: 'Could not load this trip',
      message: missing ? 'The link may be incorrect, or the trip no longer exists.' : undefined,
      onRetry: () => void refetchTrip(),
    })
  }, [tripError, refetchTrip])

  const analysis = trip.data
  const loadedId = analysis?.id
  useEffect(() => {
    if (loadedId) rememberTrip(loadedId)
  }, [loadedId])
  useEffect(() => {
    if (analysis && !selectedRouteId) selectRoute(defaultRouteId(analysis) ?? '')
  }, [analysis, selectedRouteId, selectRoute])

  const selectedRoute = analysis?.routes.find((r) => r.id === selectedRouteId)
  const checkpoint =
    selectedRoute && selectedCheckpoint?.routeId === selectedRoute.id
      ? selectedRoute.checkpoints.find((c) => c.index === selectedCheckpoint.index)
      : undefined

  const newTrip = () => {
    setAnalysis(null)
    writeTripIdToUrl(null)
    analyze.reset()
    dismissError()
    setFormKey((k) => k + 1)
  }

  const navigate = (next: 'plan' | 'history') => {
    if (next === view) return
    dismissError()
    setView(next)
    if (next === 'history') writeHistoryToUrl()
    else writeTripIdToUrl(analysisId)
  }

  const openSaved = (id: string) => {
    analyze.reset() // a pending analysis must not replace the trip being opened
    dismissError()
    setLiveAnalysis(null)
    setCurrentForecastFor(null)
    setAnalysis(id)
    setView('plan')
    writeTripIdToUrl(id)
  }

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      <Toaster
        position="top-right"
        containerStyle={{ top: 72 }} // below the header, so "New trip" stays clickable
      />
      <Header view={view} analysis={view === 'plan' ? analysis : undefined} onNavigate={navigate} onNewTrip={newTrip} />
      {view === 'history' && <TripHistory onOpen={openSaved} onPlan={() => navigate('plan')} />}
      {/* Hidden rather than unmounted, so the map isn't built again on every visit to Trip History. */}
      <div className={view === 'plan' ? 'flex flex-1 flex-col lg:min-h-0 lg:flex-row' : 'hidden'}>
        <aside className="order-2 w-full shrink-0 space-y-4 border-slate-200 bg-slate-50 p-4 pb-24 lg:order-1 lg:pb-4 lg:w-[420px] lg:overflow-y-auto lg:border-r">
          {analysis && isSaved && <SavedAnalysisBanner analysis={analysis} onBack={() => navigate('history')} />}
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h1 className="mb-3 text-sm font-semibold text-slate-900">Plan a trip</h1>
            <TripForm
              key={`${formKey}-${analysis?.id ?? 'new'}`}
              initial={analysis?.request}
              rerunOnInterval={!isSaved}
              isPending={analyze.isPending}
              serverErrors={formErrors(analyze.error)}
              onSubmit={submitTrip}
            />
          </section>

          {trip.isLoading && (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Spinner /> Loading trip…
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
                  provider={analysis.forecast.provider}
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
            <div className="border-b border-slate-200 bg-slate-50 p-3 lg:absolute lg:right-20 lg:bottom-3 lg:z-[1000] lg:w-[620px] lg:max-w-[calc(100%-5.75rem)] lg:border-0 lg:bg-transparent lg:p-0">
              {showHeatmap ? (
                <ForecastPanel
                  heatmap={heatmap.data}
                  isLoading={heatmap.isFetching}
                  error={heatmap.error}
                  onRetry={() => void heatmap.refetch()}
                  timeZone={analysis.timezone}
                  departureUtc={analysis.departure_utc}
                  notOriginalFetchedAt={isSaved ? heatmap.dataUpdatedAt : undefined}
                />
              ) : (
                <SavedForecastNotice
                  onShowCurrent={hasUpcomingForecast(analysis) ? () => setCurrentForecastFor(analysis.id) : undefined}
                />
              )}
            </div>
          )}
        </main>
      </div>
      <RouteSafeAssistant analysis={analysis} routeId={selectedRouteId} />
    </div>
  )
}
