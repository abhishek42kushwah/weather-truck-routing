import { describe, expect, it } from 'vitest'
import { defaultDeparture, mapServerErrors, toRequest, validateTripForm, type TripFormValues } from './validation'

const now = new Date('2027-01-05T10:00:00')
const valid: TripFormValues = {
  origin: { label: 'Chicago', lat: 41.88, lon: -87.63 },
  destination: { label: 'Denver', lat: 39.74, lon: -104.99 },
  date: '2027-01-05',
  time: '14:00',
  loadLb: '38000',
  interval: 25,
}

describe('validateTripForm', () => {
  it('accepts a complete trip', () => {
    expect(validateTripForm(valid, now)).toEqual({})
  })

  it('requires locations chosen from suggestions', () => {
    const errors = validateTripForm({ ...valid, origin: null, destination: null }, now)
    expect(errors.origin).toMatch(/origin/i)
    expect(errors.destination).toMatch(/destination/i)
  })

  it('rejects identical origin and destination', () => {
    expect(validateTripForm({ ...valid, destination: valid.origin }, now).destination).toMatch(/different/)
  })

  it.each([
    ['', /enter the load/i],
    ['0', /greater than 0/],
    ['-100', /greater than 0/],
    ['abc', /enter the load/i],
    ['200001', /at most/],
  ])('rejects load weight %j', (loadLb, message) => {
    expect(validateTripForm({ ...valid, loadLb }, now).loadLb).toMatch(message)
  })

  it('accepts boundary load weights', () => {
    expect(validateTripForm({ ...valid, loadLb: '1' }, now).loadLb).toBeUndefined()
    expect(validateTripForm({ ...valid, loadLb: '200000' }, now).loadLb).toBeUndefined()
  })

  it('rejects departures far in the past or beyond the forecast range', () => {
    expect(validateTripForm({ ...valid, date: '2027-01-03' }, now).date).toMatch(/future/)
    expect(validateTripForm({ ...valid, date: '2027-01-25' }, now).date).toMatch(/14 days/)
  })

  it('requires date and time', () => {
    const errors = validateTripForm({ ...valid, date: '', time: '' }, now)
    expect(errors.date).toBeDefined()
    expect(errors.time).toBeDefined()
  })
})

describe('request mapping', () => {
  it('builds the API payload with local wall-clock departure', () => {
    expect(toRequest(valid)).toEqual({
      origin: valid.origin,
      destination: valid.destination,
      departure_local: '2027-01-05T14:00',
      load_lb: 38000,
      interval_mi: 25,
    })
  })

  it('defaults departure to the next full hour', () => {
    expect(defaultDeparture(new Date('2027-01-05T10:20:00'))).toEqual({ date: '2027-01-05', time: '11:00' })
    expect(defaultDeparture(new Date('2027-01-05T23:40:00'))).toEqual({ date: '2027-01-06', time: '00:00' })
  })

  it('maps server field errors onto form fields', () => {
    expect(mapServerErrors({ departure: 'Past', load_lb: 'Bad', unknown: 'x' })).toEqual({ date: 'Past', loadLb: 'Bad' })
  })
})
