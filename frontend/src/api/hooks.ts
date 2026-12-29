import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import type { TripAnalysis, TripAnalysisRequest, TripHistoryRequest } from './types'

export const queryKeys = {
  trip: (id: string) => ['trip', id] as const,
  heatmap: (id: string) => ['heatmap', id] as const,
  history: (request: TripHistoryRequest) => ['history', request] as const,
  geocode: (q: string) => ['geocode', q] as const,
  assistant: ['assistant'] as const,
  reverse: (lat: number, lon: number) => ['reverse', lat, lon] as const,
}

export function useAnalyzeTrip() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (payload: TripAnalysisRequest) => api.analyzeTrip(payload),
    onSuccess: (analysis: TripAnalysis) => client.setQueryData(queryKeys.trip(analysis.id), analysis),
  })
}

export function useTrip(id: string | null) {
  return useQuery({
    queryKey: queryKeys.trip(id ?? ''),
    queryFn: ({ signal }) => api.getTrip(id!, signal),
    enabled: Boolean(id),
    staleTime: Infinity, // an analysis is an immutable snapshot
  })
}

export function useHeatmap(id: string | null) {
  return useQuery({
    queryKey: queryKeys.heatmap(id ?? ''),
    queryFn: ({ signal }) => api.getHeatmap(id!, signal),
    enabled: Boolean(id),
    staleTime: Infinity, // never swap in a newer forecast behind the user's back
  })
}

export function useTripHistory(request: TripHistoryRequest, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.history(request),
    queryFn: ({ signal }) => api.getHistory(request, signal),
    enabled,
    placeholderData: keepPreviousData, // the table stays put while a filter or page loads
  })
}

export function useGeocode(query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: queryKeys.geocode(q.toLowerCase()),
    queryFn: ({ signal }) => api.geocode(q, signal),
    enabled: q.length >= 3,
    staleTime: 60 * 60 * 1000,
    placeholderData: (prev) => prev,
  })
}

export function useReverseGeocode(lat: number, lon: number) {
  return useQuery({
    queryKey: queryKeys.reverse(lat, lon),
    queryFn: ({ signal }) => api.reverseGeocode(lat, lon, signal),
    staleTime: Infinity,
    retry: false,
  })
}

export function useAssistantStatus() {
  return useQuery({
    queryKey: queryKeys.assistant,
    queryFn: ({ signal }) => api.assistantStatus(signal),
    staleTime: 5 * 60 * 1000,
  })
}
