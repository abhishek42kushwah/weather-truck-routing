// Contracts mirrored from the Django API (backend/routing/services/trip_analysis.py, heatmap.py).

export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel'
export type CheckpointInterval = 10 | 25 | 50
export type WeatherLayer = 'wind' | 'rain' | 'snow'

export interface Place {
  label: string
  lat: number
  lon: number
}

export interface TripAnalysisRequest {
  origin: Place
  destination: Place
  departure_local: string // YYYY-MM-DDTHH:MM, wall-clock at origin
  load_lb: number
  interval_mi: CheckpointInterval
}

export interface CheckpointRisk {
  wind: RiskLevel
  rain: RiskLevel
  snow: RiskLevel
  weather: RiskLevel
  load_adjusted_wind: RiskLevel
  overall: RiskLevel
  overall_score: number
  load_rule: string | null
  drivers: WeatherLayer[]
}

export interface CheckpointWeather {
  wind_mph: number
  gust_mph: number | null
  rain_in_hr: number
  snow_in_hr: number
  valid_hour_utc: string
}

export interface Checkpoint {
  index: number
  lat: number
  lon: number
  distance_mi: number
  elapsed_s: number
  eta_utc: string
  coverage_mi: [number, number]
  status: 'ok' | 'unavailable'
  unavailable_reason: 'beyond_forecast_horizon' | 'forecast_missing' | null
  weather: CheckpointWeather | null
  risk: CheckpointRisk | null
}

export type RouteStatus = 'ok' | 'no_travel' | 'incomplete'

export interface RouteSegment {
  checkpoint: number
  level: RiskLevel | null
  coords: [number, number][]
}

export interface RouteRiskSummary {
  status: RouteStatus
  miles: Record<RiskLevel, number>
  unavailable_miles: number
  average_risk: number | null
  max_level: RiskLevel | null
  no_travel_checkpoints: number[]
  unavailable_checkpoints: number[]
}

export interface RouteOption {
  id: string
  name: string
  label: string
  source: string
  distance_mi: number
  duration_s: number
  arrival_utc: string
  major_roads: string[]
  bbox: [[number, number], [number, number]]
  risk: RouteRiskSummary
  checkpoint_count: number
  checkpoints: Checkpoint[]
  segments: RouteSegment[]
  rank: number | null
}

export type RecommendationStatus = 'recommended' | 'no_safe_route' | 'insufficient_data'

export interface Recommendation {
  status: RecommendationStatus
  route_id: string | null
  message: string
  reasons: string[]
  ranking: string[]
  excluded: { route_id: string; reason: string }[]
}

export interface Band {
  moderate: number
  high: number
  severe: number
  no_travel: number
  no_travel_inclusive: boolean
}

export interface Thresholds {
  wind_mph: Band
  rain_in_hr: Band
  snow_in_hr: Band
}

export interface TripAnalysis {
  id: string
  created_at: string
  request: TripAnalysisRequest
  timezone: string
  departure_utc: string
  forecast: { provider: string; generated_at: string; horizon_end_utc: string }
  routes: RouteOption[]
  recommendation: Recommendation
  notices: string[]
  thresholds: Thresholds
}

export interface Heatmap {
  start_utc: string
  hours: number
  requested_hours: number
  spacing_mi: number
  points: [number, number][]
  layers: Record<WeatherLayer, (number | null)[][]> // [point][hour]
  units: Record<WeatherLayer, string>
  thresholds: Thresholds
  provider: string
}

export type HistoryRisk = Exclude<RiskLevel, 'No Travel'> | 'no_safe_route' | 'insufficient_data'

export interface TripHistoryRequest {
  trip_ids: string[] // the trips this browser knows; the server returns nothing else
  search: string
  analyzed_from: string | null // YYYY-MM-DD in `timezone`
  analyzed_to: string | null
  timezone: string
  risk: HistoryRisk | ''
  recommended_route: string
  sort: 'newest' | 'oldest'
  page: number
  page_size: number
}

export interface TripSummary {
  id: string
  created_at: string
  origin: string
  destination: string
  origin_position: [number, number] // lat, lon
  destination_position: [number, number]
  departure_utc: string
  timezone: string
  load_lb: number
  status: RecommendationStatus
  recommended_route: { id: string; label: string } | null
  risk_level: RiskLevel | null // worst level on the recommended route
}

export interface TripHistoryPage {
  results: TripSummary[]
  count: number
  page: number
  pages: number
}

export interface AssistantChatRequest {
  message: string
  trip_id: string | null
  route_id: string // the route on screen, so "its wind" can be understood
  conversation: string // opaque token from the previous reply
}

export interface AssistantChatReply {
  reply: string // Markdown
  conversation: string
  conversation_expired: boolean // earlier messages were too old to use
  trip_id: string | null
  trip_context_used: boolean
  provider: string
}

export interface AssistantStatus {
  available: boolean
  max_message_length: number
}

export interface ApiErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> }
}
