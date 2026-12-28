import type { Checkpoint, Heatmap, RouteOption, Thresholds, TripAnalysis } from '../api/types'

export const thresholds: Thresholds = {
  wind_mph: { moderate: 25, high: 35, severe: 45, no_travel: 55, no_travel_inclusive: true },
  rain_in_hr: { moderate: 0.1, high: 0.25, severe: 0.5, no_travel: 1, no_travel_inclusive: false },
  snow_in_hr: { moderate: 0.5, high: 1, severe: 2, no_travel: 3, no_travel_inclusive: false },
}

export function checkpoint(overrides: Partial<Checkpoint> = {}): Checkpoint {
  return {
    index: 1,
    lat: 41.9,
    lon: -89.0,
    distance_mi: 25,
    elapsed_s: 1800,
    eta_utc: '2027-01-05T15:30:00+00:00',
    coverage_mi: [12.5, 37.5],
    status: 'ok',
    unavailable_reason: null,
    weather: { wind_mph: 47.25, gust_mph: 60.1, rain_in_hr: 0.12, snow_in_hr: 0, valid_hour_utc: '2027-01-05T16:00:00+00:00' },
    risk: {
      wind: 'Severe',
      rain: 'Moderate',
      snow: 'Low',
      weather: 'Severe',
      load_adjusted_wind: 'No Travel',
      overall: 'No Travel',
      overall_score: 4,
      load_rule: 'Wind 45–54 mph with load over 30,000 lb → No Travel',
      drivers: ['wind'],
    },
    ...overrides,
  }
}

export function route(overrides: Partial<RouteOption> = {}): RouteOption {
  return {
    id: 'A',
    name: 'Route A',
    label: 'Fastest truck route',
    source: 'primary',
    distance_mi: 100,
    duration_s: 6000,
    arrival_utc: '2027-01-05T16:40:00+00:00',
    major_roads: ['I 80'],
    bbox: [
      [41.8, -89.5],
      [41.9, -87.6],
    ],
    risk: {
      status: 'ok',
      miles: { Low: 60, Moderate: 20, High: 15, Severe: 5, 'No Travel': 0 },
      unavailable_miles: 0,
      average_risk: 0.65,
      max_level: 'Severe',
      no_travel_checkpoints: [],
      unavailable_checkpoints: [],
    },
    checkpoint_count: 3,
    checkpoints: [
      checkpoint({ index: 0, distance_mi: 0, elapsed_s: 0, lat: 41.0, lon: -88.0 }),
      checkpoint({ index: 1, distance_mi: 50, elapsed_s: 3000, lat: 42.0, lon: -88.0 }),
      checkpoint({ index: 2, distance_mi: 100, elapsed_s: 6000, lat: 43.0, lon: -88.0 }),
    ],
    segments: [{ checkpoint: 0, level: 'Low', coords: [[41, -88], [42, -88]] }],
    rank: 1,
    ...overrides,
  }
}

export function analysis(overrides: Partial<TripAnalysis> = {}): TripAnalysis {
  return {
    id: '7b0c0d1e-1111-4a5b-9c9d-123456789abc',
    created_at: '2027-01-05T12:00:00+00:00',
    request: {
      origin: { label: 'Chicago, Illinois', lat: 41.88, lon: -87.63 },
      destination: { label: 'Denver, Colorado', lat: 39.74, lon: -104.99 },
      departure_local: '2027-01-05T09:00',
      load_lb: 35000,
      interval_mi: 25,
    },
    timezone: 'America/Chicago',
    departure_utc: '2027-01-05T15:00:00+00:00',
    forecast: { provider: 'Open-Meteo', generated_at: '2027-01-05T12:00:00+00:00', horizon_end_utc: '2027-01-19T00:00:00+00:00' },
    routes: [route()],
    recommendation: { status: 'recommended', route_id: 'A', message: 'Route A is recommended.', reasons: ['Only route.'], ranking: ['A'], excluded: [] },
    notices: [],
    thresholds,
    ...overrides,
  }
}

export function heatmap(overrides: Partial<Heatmap> = {}): Heatmap {
  return {
    start_utc: '2027-01-05T15:00:00+00:00',
    hours: 49,
    requested_hours: 49,
    spacing_mi: 20,
    points: [
      [41, -88],
      [42, -88],
      [43, -88],
    ],
    layers: {
      wind: [Array(49).fill(0), Array(49).fill(30), Array(49).fill(56)],
      rain: [Array(49).fill(0.3), Array(49).fill(null), Array(49).fill(1.0)],
      snow: [Array(49).fill(0), Array(49).fill(0), Array(49).fill(0)],
    },
    units: { wind: 'mph', rain: 'in/hr', snow: 'in/hr' },
    thresholds,
    provider: 'Open-Meteo',
    ...overrides,
  }
}
