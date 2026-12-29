import { describe, expect, it } from 'vitest'
import type { TripSummary } from '../api/types'
import { analysis, route } from '../test/fixtures'
import { nextInPair, pairTrips, routesToDraw } from './historyMap'
import { RISK_STYLES, UNAVAILABLE_STYLE } from './risk'

const trip = (id: string, overrides: Partial<TripSummary> = {}) =>
  ({ id, status: 'recommended', risk_level: 'Low', origin_position: [35, -100], destination_position: [36, -100], ...overrides }) as TripSummary
const unknown = { status: 'insufficient_data', risk_level: null } as const

describe('pairTrips', () => {
  it('joins trips between the same places and colors them by the most serious risk', () => {
    const pairs = pairTrips([trip('a'), trip('b', { risk_level: 'High' }), trip('c', { origin_position: [40, -90] })])
    expect(pairs.map((p) => p.trips.map((t) => t.id))).toEqual([['a', 'b'], ['c']])
    expect(pairs.map((p) => p.color)).toEqual([RISK_STYLES.High.color, RISK_STYLES.Low.color])
  })

  it('never shows an unknown or unsafe trip as low risk', () => {
    expect(pairTrips([trip('a'), trip('b', unknown)])[0]!.color).toBe(UNAVAILABLE_STYLE.color)
    expect(pairTrips([trip('a', { status: 'no_safe_route', risk_level: null })])[0]!.color).toBe(RISK_STYLES['No Travel'].color)
  })

  it('keeps the return trip separate', () => {
    expect(pairTrips([trip('a'), trip('b', { origin_position: [36, -100], destination_position: [35, -100] })])).toHaveLength(2)
  })
})

it('steps through the trips of a pair on repeated clicks', () => {
  const [pair] = pairTrips([trip('a'), trip('b')])
  expect([null, 'a', 'b', 'elsewhere'].map((id) => nextInPair(pair!, id))).toEqual(['a', 'b', 'a', 'a'])
})

it('draws the recommended route, or all when none was recommended', () => {
  const routes = [route(), route({ id: 'B' })]
  const trip = analysis({ routes })
  expect(routesToDraw(trip).map((r) => r.id)).toEqual(['A'])
  expect(routesToDraw({ ...trip, recommendation: { ...trip.recommendation, route_id: null } })).toHaveLength(2)
})
