import { create } from 'zustand'
import type { WeatherLayer } from '../api/types'
import { isHistoryUrl } from '../lib/url'

export type HeatLayerChoice = WeatherLayer | 'off'

interface SelectedCheckpoint {
  routeId: string
  index: number
}

interface TripUiState {
  view: 'plan' | 'history'
  analysisId: string | null
  /** The trip analyzed in this session. Any other trip on screen is a saved one. */
  liveAnalysisId: string | null
  selectedRouteId: string | null
  selectedCheckpoint: SelectedCheckpoint | null
  forecastHour: number
  heatLayer: HeatLayerChoice
  setView: (view: 'plan' | 'history') => void
  setLiveAnalysis: (id: string | null) => void
  setAnalysis: (id: string | null, defaultRouteId?: string | null) => void
  selectRoute: (routeId: string) => void
  selectCheckpoint: (cp: SelectedCheckpoint | null) => void
  setForecastHour: (hour: number) => void
  setHeatLayer: (layer: HeatLayerChoice) => void
}

export const useTripStore = create<TripUiState>((set) => ({
  view: isHistoryUrl() ? 'history' : 'plan',
  analysisId: null,
  liveAnalysisId: null,
  selectedRouteId: null,
  selectedCheckpoint: null,
  forecastHour: 0,
  heatLayer: 'wind',
  setView: (view) => set({ view }),
  setLiveAnalysis: (id) => set({ liveAnalysisId: id }),
  setAnalysis: (id, defaultRouteId = null) =>
    set({ analysisId: id, selectedRouteId: defaultRouteId, selectedCheckpoint: null, forecastHour: 0 }),
  selectRoute: (routeId) =>
    set((s) => (s.selectedRouteId === routeId ? s : { selectedRouteId: routeId, selectedCheckpoint: null })),
  selectCheckpoint: (cp) => set(cp ? { selectedCheckpoint: cp, selectedRouteId: cp.routeId } : { selectedCheckpoint: null }),
  setForecastHour: (hour) => set({ forecastHour: hour }),
  setHeatLayer: (layer) => set({ heatLayer: layer }),
}))
