import { create } from 'zustand'
import type { HistoryRisk, TripHistoryRequest } from '../api/types'

export const NO_FILTERS = { search: '', from: '', to: '', risk: '' as HistoryRisk | '', route: '' }

interface HistoryControls {
  filters: typeof NO_FILTERS
  sort: TripHistoryRequest['sort']
  page: number
  layout: 'list' | 'map'
  selectedId: string | null // trip highlighted on the map
}

/** Outlives the Trip History page, so coming back from a trip finds the same filters and page. */
export const useHistoryControls = create<HistoryControls>(() => ({
  filters: NO_FILTERS,
  sort: 'newest',
  page: 1,
  layout: 'list',
  selectedId: null,
}))
