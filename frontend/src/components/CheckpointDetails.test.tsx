import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkpoint, route } from '../test/fixtures'
import { jsonResponse, renderWithQuery } from '../test/render'
import { CheckpointDetails } from './CheckpointDetails'

afterEach(() => vi.restoreAllMocks())

describe('CheckpointDetails', () => {
  it('shows location, distance, ETA, weather values and both risk levels', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ data: { label: 'Rockford, Illinois' } }))
    renderWithQuery(<CheckpointDetails route={route()} checkpoint={checkpoint()} timeZone="America/Chicago" provider="MET Norway" onClose={() => {}} />)

    expect(await screen.findByText('Rockford, Illinois')).toBeInTheDocument()
    expect(screen.getByText('25.0 mi')).toBeInTheDocument()
    expect(screen.getByText(/· MET Norway$/)).toBeInTheDocument()
    expect(screen.getByText(/Jan 5, 9:30 AM CST/)).toBeInTheDocument()
    expect(screen.getByText(/47\.3 mph/)).toBeInTheDocument()
    expect(screen.getByText('0.120 in/hr')).toBeInTheDocument()
    expect(screen.getByText('0.000 in/hr')).toBeInTheDocument()
    expect(screen.getByText('Weather risk').nextElementSibling?.textContent).toContain('Severe')
    expect(screen.getByText('Load-adjusted risk').nextElementSibling?.textContent).toContain('No Travel')
    expect(screen.getByText(/load over 30,000 lb/)).toBeInTheDocument()
  })

  it('explains unavailable forecasts instead of showing values', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ data: { label: null } }))
    const cp = checkpoint({ status: 'unavailable', unavailable_reason: 'beyond_forecast_horizon', weather: null, risk: null })
    renderWithQuery(<CheckpointDetails route={route()} checkpoint={cp} timeZone="UTC" provider="Open-Meteo" onClose={() => {}} />)
    expect(screen.getByText(/beyond the forecast horizon/i)).toBeInTheDocument()
    expect(screen.getByText(/not eligible for recommendation/i)).toBeInTheDocument()
    expect(screen.queryByText(/mph/)).not.toBeInTheDocument()
  })
})
