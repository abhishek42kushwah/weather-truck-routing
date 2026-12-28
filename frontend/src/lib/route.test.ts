import { describe, expect, it } from 'vitest'
import { route } from '../test/fixtures'
import { hoursIntoTrip, truckPositionAt } from './route'

describe('truckPositionAt', () => {
  const r = route() // checkpoints at t=0 (41,-88), 3000s (42,-88), 6000s (43,-88)

  it('interpolates between checkpoints by elapsed time', () => {
    expect(truckPositionAt(r, 0)).toEqual([41, -88])
    expect(truckPositionAt(r, 1500 / 3600)?.[0]).toBeCloseTo(41.5)
    expect(truckPositionAt(r, 4500 / 3600)?.[0]).toBeCloseTo(42.5)
  })

  it('returns null after arrival or before departure', () => {
    expect(truckPositionAt(r, 2)).toBeNull()
    expect(truckPositionAt(r, -1)).toBeNull()
  })
})

describe('hoursIntoTrip', () => {
  it('measures from departure, not from the whole-hour frame start', () => {
    const at = (frame: number) => hoursIntoTrip('2027-01-05T14:45:00+00:00', '2027-01-05T14:00:00+00:00', frame)
    expect(at(5)).toBeCloseTo(4.25)
    expect(at(0)).toBe(0) // still at the origin before departing
    expect(hoursIntoTrip('2027-01-05T14:45:00+00:00', undefined, 3)).toBe(3)
  })
})
