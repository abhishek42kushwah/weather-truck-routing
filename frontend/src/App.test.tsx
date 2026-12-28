import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useTripStore } from './store/tripStore'
import { analysis } from './test/fixtures'
import { jsonResponse, renderWithQuery } from './test/render'

vi.mock('./components/map/RouteMap', () => ({ RouteMap: () => <div data-testid="map" /> }))

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  useTripStore.setState({ analysisId: null, selectedRouteId: null, selectedCheckpoint: null, forecastHour: 0 })
})
afterEach(() => vi.restoreAllMocks())

describe('App', () => {
  it('loads a shared trip from the URL and selects the recommended route', async () => {
    const trip = analysis()
    window.history.replaceState(null, '', `/?trip=${trip.id}`)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('/heatmap/') ? jsonResponse({ error: { code: 'x', message: 'down', details: {} } }, 502) : jsonResponse({ data: trip }),
    )
    renderWithQuery(<App />)
    expect(screen.getByText(/loading trip/i)).toBeInTheDocument()
    expect(await screen.findByText(/Route A · Fastest truck route/)).toBeInTheDocument()
    await waitFor(() => expect(useTripStore.getState().selectedRouteId).toBe('A'))
    expect(screen.getByRole('button', { name: /fastest truck route/i, pressed: true })).toBeInTheDocument()
  })

  it('shows the no-safe-route state', async () => {
    const trip = analysis({
      recommendation: { status: 'no_safe_route', route_id: null, message: 'No safe route is available.', reasons: [], ranking: [], excluded: [{ route_id: 'A', reason: 'Unsafe: No Travel conditions at 1 checkpoint.' }] },
    })
    window.history.replaceState(null, '', `/?trip=${trip.id}`)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ data: trip }))
    renderWithQuery(<App />)
    expect(await screen.findByText('No safe route is available.')).toBeInTheDocument()
    expect(screen.getByText(/Unsafe: No Travel conditions/)).toBeInTheDocument()
  })

  it('surfaces upstream failures from the analysis request', async () => {
    const trip = analysis()
    window.history.replaceState(null, '', `/?trip=${trip.id}`)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ data: trip }))
    renderWithQuery(<App />)
    await screen.findByText(/Route A · Fastest truck route/)

    fetchMock.mockResolvedValue(
      jsonResponse({ error: { code: 'upstream_unavailable', message: 'Valhalla routing: request timed out', details: {} } }, 502),
    )
    // Re-submit the pre-filled form; pin the clock so the fixture's departure passes client validation.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T08:00:00') })
    await userEvent.click(screen.getByRole('button', { name: /find safest route/i }))
    vi.useRealTimers()
    expect(await screen.findByRole('alert')).toHaveTextContent('Valhalla routing: request timed out')
  })

  it('shows a load error for unknown trips', async () => {
    window.history.replaceState(null, '', '/?trip=7b0c0d1e-1111-4a5b-9c9d-000000000000')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ error: { code: 'not_found', message: 'Not found.', details: {} } }, 404))
    renderWithQuery(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load this trip/i)
  })
})
