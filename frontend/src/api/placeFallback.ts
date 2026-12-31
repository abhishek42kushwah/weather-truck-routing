import type { Place } from './types'

/**
 * Backup place search, straight from the browser to Open-Meteo (free, no key).
 *
 * Free hosts share one outgoing IP between many apps, and public geocoders often refuse it. The
 * visitor's own connection is not affected. Used after our server's search has failed, or first when
 * the build sets VITE_PLACE_SEARCH=browser (for hosts where the server's search is known to fail).
 * Finds cities and towns, not street addresses. Not Photon: it answers 403 to our deployed site.
 */
const SEARCH_URL = 'https://geocoding-api.open-meteo.com/v1/search'
const MAX_RESULTS = 6
const TIMEOUT_MS = 8000
/** After a server failure, skip the server this long so each search doesn't wait for it to fail. */
const SERVER_RETRY_MS = 5 * 60 * 1000

interface OpenMeteoPlace {
  name: string
  latitude: number
  longitude: number
  admin1?: string
  admin2?: string
  country?: string
}

let skipServerUntil = 0

export function resetPlaceFallback() {
  skipServerUntil = 0
}

/** Runs `server`, then `direct` if `isServerFailure` accepts the error. Browser-first builds do the reverse. */
export async function withPlaceFallback(
  server: () => Promise<Place[]>,
  direct: () => Promise<Place[]>,
  isServerFailure: (error: unknown) => boolean,
  signal?: AbortSignal,
): Promise<Place[]> {
  if (import.meta.env.VITE_PLACE_SEARCH === 'browser' || Date.now() < skipServerUntil) {
    try {
      return await direct()
    } catch {
      signal?.throwIfAborted()
      return server()
    }
  }
  try {
    return await server()
  } catch (error) {
    if (!isServerFailure(error)) throw error
    try {
      const result = await direct()
      skipServerUntil = Date.now() + SERVER_RETRY_MS
      return result
    } catch {
      signal?.throwIfAborted()
      throw error // the server's message is the one written for users
    }
  }
}

async function openMeteo(name: string, signal: AbortSignal): Promise<OpenMeteoPlace[]> {
  const params = new URLSearchParams({ name, count: String(MAX_RESULTS), language: 'en', format: 'json' })
  const response = await fetch(`${SEARCH_URL}?${params}`, { signal })
  if (!response.ok) throw new Error(`Open-Meteo place search answered HTTP ${response.status}`)
  return ((await response.json()) as { results?: OpenMeteoPlace[] }).results ?? []
}

export async function searchPlacesDirect(query: string, signal?: AbortSignal): Promise<Place[]> {
  const q = query.trim().replace(/\s+/g, ' ')
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const either = signal ? AbortSignal.any([signal, timeout]) : timeout
  let found = await openMeteo(q, either)
  // Open-Meteo needs a comma before the region: "dallas texas" finds nothing, "dallas, texas" does.
  if (found.length === 0 && q.includes(' ') && !q.includes(',')) {
    found = await openMeteo(q.replace(/ (\S+)$/, ', $1'), either)
  }
  const byLabel = new Map<string, Place>()
  for (const p of found) {
    // The district tells apart villages that share a name within one state.
    const label = [...new Set([p.name, p.admin2, p.admin1, p.country].filter(Boolean))].join(', ')
    if (!byLabel.has(label)) byLabel.set(label, { label, lat: p.latitude, lon: p.longitude })
  }
  return [...byLabel.values()]
}
