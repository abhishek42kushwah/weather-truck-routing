import type { Checkpoint, RouteOption } from '../api/types'

/**
 * Where the truck is expected to be `hoursAfterDeparture` into the trip, interpolated
 * between checkpoints by their scheduled elapsed time. Null before departure or after arrival.
 */
export function truckPositionAt(route: RouteOption, hoursAfterDeparture: number): [number, number] | null {
  const t = hoursAfterDeparture * 3600
  const cps = route.checkpoints
  const last = cps[cps.length - 1]
  if (!last || t < 0 || t > last.elapsed_s) return null
  for (let i = 1; i < cps.length; i++) {
    const a = cps[i - 1] as Checkpoint
    const b = cps[i] as Checkpoint
    if (t <= b.elapsed_s) {
      const span = b.elapsed_s - a.elapsed_s
      const f = span > 0 ? (t - a.elapsed_s) / span : 0
      return [a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f]
    }
  }
  return [last.lat, last.lon]
}

/**
 * Trip time at a forecast frame. Frames sit on whole hours, so the first one starts up to an
 * hour before departure; until then the truck is still at the origin.
 */
export function hoursIntoTrip(departureUtc: string, frameStartUtc: string | undefined, frame: number): number {
  const lead = frameStartUtc ? (Date.parse(departureUtc) - Date.parse(frameStartUtc)) / 3_600_000 : 0
  return Math.max(0, frame - lead)
}

/** Point roughly `fraction` of the way along a route's drawn geometry (for map labels). */
export function pointAlong(route: RouteOption, fraction: number): [number, number] | null {
  const seg = route.segments[Math.min(route.segments.length - 1, Math.floor(route.segments.length * fraction))]
  if (!seg) return null
  return seg.coords[Math.floor(seg.coords.length / 2)] ?? null
}
