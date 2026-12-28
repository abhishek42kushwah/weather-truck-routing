import { describe, expect, it } from 'vitest'
import { heatmap, thresholds } from '../test/fixtures'
import { buildFrame, frameMaxLevel, legendStops, levelFor } from './heatmap'

describe('levelFor', () => {
  it.each([
    [24.99, 'Low'],
    [25, 'Moderate'],
    [35, 'High'],
    [45, 'Severe'],
    [54.99, 'Severe'],
    [55, 'No Travel'],
  ])('wind %d mph → %s', (v, level) => {
    expect(levelFor(v, thresholds.wind_mph)).toBe(level)
  })

  it.each([
    [0.09, 'Low'],
    [0.1, 'Moderate'],
    [0.25, 'High'],
    [0.5, 'Severe'],
    [1.0, 'Severe'],
    [1.01, 'No Travel'],
  ])('rain %d in/hr → %s', (v, level) => {
    expect(levelFor(v, thresholds.rain_in_hr)).toBe(level)
  })

  it('snow exactly 3.0 in/hr is Severe, above is No Travel', () => {
    expect(levelFor(3.0, thresholds.snow_in_hr)).toBe('Severe')
    expect(levelFor(3.01, thresholds.snow_in_hr)).toBe('No Travel')
  })
})

describe('buildFrame', () => {
  it('skips zero and missing values and colours by band', () => {
    const wind = buildFrame(heatmap(), 'wind', 0)
    expect(wind).toHaveLength(2) // first point is calm (0 mph)
    expect(wind[1]?.alpha).toBeGreaterThan(wind[0]!.alpha) // No Travel is more opaque than Moderate

    const rain = buildFrame(heatmap(), 'rain', 0)
    expect(rain).toHaveLength(2) // null value at point 2 is skipped, not treated as dry
  })

  it('reports the peak level for an hour', () => {
    expect(frameMaxLevel(heatmap(), 'wind', 10)).toBe('No Travel')
    expect(frameMaxLevel(heatmap(), 'snow', 10)).toBe('Low')
  })
})

describe('legendStops', () => {
  it('describes inclusive and exclusive No Travel bounds', () => {
    expect(legendStops('wind', thresholds).at(-1)?.range).toBe('≥ 55 mph')
    expect(legendStops('rain', thresholds).at(-1)?.range).toBe('> 1.00 in/hr')
  })
})
