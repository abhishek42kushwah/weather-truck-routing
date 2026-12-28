import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { useTripStore } from '../store/tripStore'
import { heatmap } from '../test/fixtures'
import { ForecastPanel } from './ForecastPanel'

const props = { isLoading: false, error: null, timeZone: 'America/Chicago', departureUtc: '2027-01-05T15:00:00+00:00' }

beforeEach(() => useTripStore.setState({ forecastHour: 0, heatLayer: 'wind' }))

describe('ForecastPanel', () => {
  it('slider covers 0–48 hours and updates the forecast time', () => {
    render(<ForecastPanel {...props} heatmap={heatmap()} />)
    const slider = screen.getByRole('slider', { name: /forecast hour/i })
    expect(slider).toHaveAttribute('min', '0')
    expect(slider).toHaveAttribute('max', '48')
    fireEvent.change(slider, { target: { value: '12' } })
    expect(useTripStore.getState().forecastHour).toBe(12)
    expect(screen.getByText('T+12h')).toBeInTheDocument()
    expect(screen.getByText(/Jan 5, 9:00 PM CST/)).toBeInTheDocument()
  })

  it('clamps to the hours the provider actually returned', () => {
    render(<ForecastPanel {...props} heatmap={heatmap({ hours: 31 })} />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '48' } })
    expect(useTripStore.getState().forecastHour).toBe(30)
    expect(screen.getByText(/ends at T\+30h/)).toBeInTheDocument()
  })

  it('switches layers and shows the matching legend', async () => {
    render(<ForecastPanel {...props} heatmap={heatmap()} />)
    expect(screen.getByText(/≥ 55 mph/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Rain' }))
    expect(useTripStore.getState().heatLayer).toBe('rain')
    expect(screen.getByText(/> 1.00 in\/hr/)).toBeInTheDocument()
  })

  it('reports heatmap errors', () => {
    render(<ForecastPanel {...props} heatmap={undefined} error={new Error('Open-Meteo weather: request timed out')} />)
    expect(screen.getByText(/heatmap unavailable: open-meteo weather/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /play/i })).toBeDisabled()
  })
})
