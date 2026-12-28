import { create } from 'zustand'
import type { WeatherLayer } from '../api/types'

export type HeatLayerChoice = WeatherLayer | 'off'

interface SelectedCheckpoint {
  routeId: string
  index: number
}

interface TripUiState {
  analysisId: string | null
  selectedRouteId: string | null
  selectedCheckpoint: SelectedCheckpoint | null
  forecastHour: number
  heatLayer: HeatLayerChoice
  setAnalysis: (id: string | null, defaultRouteId?: string | null) => void
  selectRoute: (routeId: string) => void
  selectCheckpoint: (cp: SelectedCheckpoint | null) => void
  setForecastHour: (hour: number) => void
  setHeatLayer: (layer: HeatLayerChoice) => void
}

export const useTripStore = create<TripUiState>((set) => ({
  analysisId: null,
  selectedRouteId: null,
  selectedCheckpoint: null,
  forecastHour: 0,
  heatLayer: 'wind',
  setAnalysis: (id, defaultRouteId = null) =>
    set({ analysisId: id, selectedRouteId: defaultRouteId, selectedCheckpoint: null, forecastHour: 0 }),
  selectRoute: (routeId) =>
    set((s) => (s.selectedRouteId === routeId ? s : { selectedRouteId: routeId, selectedCheckpoint: null })),
  selectCheckpoint: (cp) => set(cp ? { selectedCheckpoint: cp, selectedRouteId: cp.routeId } : { selectedCheckpoint: null }),
  setForecastHour: (hour) => set({ forecastHour: hour }),
  setHeatLayer: (layer) => set({ heatLayer: layer }),
}))
