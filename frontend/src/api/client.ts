import { searchPlacesDirect, withPlaceFallback } from './placeFallback'
import type {
  ApiErrorBody,
  AssistantChatReply,
  AssistantChatRequest,
  AssistantStatus,
  Heatmap,
  Place,
  TripAnalysis,
  TripAnalysisRequest,
  TripHistoryPage,
  TripHistoryRequest,
} from './types'

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown>

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }

  /** Flattens DRF-style field errors ({field: [msg]} or nested) into {field: "msg"}. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [field, value] of Object.entries(this.details)) {
      const first = Array.isArray(value) ? value[0] : value
      if (typeof first === 'string') out[field] = first
      else if (first && typeof first === 'object') out[field] = Object.values(first).flat().join(' ')
    }
    return out
  }
}

async function request<T>(path: string, init?: RequestInit & { signal?: AbortSignal }): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...init?.headers },
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError(0, 'network_error', 'Cannot reach the server. Check your connection and try again.')
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = (body as ApiErrorBody | null)?.error
    throw new ApiError(
      response.status,
      error?.code ?? 'http_error',
      error?.message ?? `Request failed (HTTP ${response.status}).`,
      error?.details ?? {},
    )
  }
  return (body as { data: T }).data
}

const isServerFailure = (error: unknown) => error instanceof ApiError && error.status >= 500

export const api = {
  analyzeTrip: (payload: TripAnalysisRequest) =>
    request<TripAnalysis>('/api/trips/analyze/', { method: 'POST', body: JSON.stringify(payload) }),
  getTrip: (id: string, signal?: AbortSignal) => request<TripAnalysis>(`/api/trips/${id}/`, { signal }),
  getHistory: (payload: TripHistoryRequest, signal?: AbortSignal) =>
    request<TripHistoryPage>('/api/trips/history/', { method: 'POST', body: JSON.stringify(payload), signal }),
  getHeatmap: (id: string, signal?: AbortSignal) => request<Heatmap>(`/api/trips/${id}/heatmap/`, { signal }),
  geocode: (q: string, signal?: AbortSignal) =>
    withPlaceFallback(
      () => request<Place[]>(`/api/geocode/?q=${encodeURIComponent(q)}`, { signal }),
      () => searchPlacesDirect(q, signal),
      isServerFailure,
      signal,
    ),
  reverseGeocode: (lat: number, lon: number, signal?: AbortSignal) =>
    request<{ label: string | null }>(`/api/geocode/reverse/?lat=${lat}&lon=${lon}`, { signal }),
  assistantStatus: (signal?: AbortSignal) => request<AssistantStatus>('/api/assistant/', { signal }),
  askAssistant: (payload: AssistantChatRequest, signal?: AbortSignal) =>
    request<AssistantChatReply>('/api/assistant/chat/', { method: 'POST', body: JSON.stringify(payload), signal }),
}
