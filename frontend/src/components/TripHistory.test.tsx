import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { TripHistoryRequest, TripSummary } from '../api/types'
import { LOCAL_TIME_ZONE, formatDateTime } from '../lib/format'
import { useHistoryControls } from '../store/historyControls'
import { rememberTrip, useKnownTrips } from '../store/knownTrips'
import { useTripStore } from '../store/tripStore'
import { analysis, heatmap, route } from '../test/fixtures'
import { jsonResponse, renderWithQuery } from '../test/render'
import type { HistoryMap } from './map/HistoryMap'

const mapMounts = vi.hoisted(() => vi.fn())
vi.mock('./map/RouteMap', async () => {
  const { useEffect } = await import('react')
  return {
    RouteMap: () => {
      useEffect(() => mapMounts(), [])
      return <div data-testid="map" />
    },
  }
})

vi.mock('./map/HistoryMap', () => ({
  HistoryMap: ({ pairs, analysis: drawn, onSelect }: ComponentProps<typeof HistoryMap>) => (
    <div data-testid="history-map" data-drawn={drawn?.id}>
      {pairs.map((p) => (
        <button key={p.key} type="button" onClick={() => onSelect(p.trips[0]!.id)}>
          pin {p.trips[0]!.origin}
        </button>
      ))}
    </div>
  ),
}))

const saved = analysis({ routes: [route(), route({ id: 'B', name: 'Route B' }), route({ id: 'C', name: 'Route C' })] })

const summary = (overrides: Partial<TripSummary> = {}): TripSummary => ({
  id: saved.id,
  created_at: saved.created_at,
  origin: 'Chicago, Illinois',
  destination: 'Denver, Colorado',
  origin_position: [41.88, -87.63],
  destination_position: [39.74, -104.99],
  departure_utc: saved.departure_utc,
  timezone: saved.timezone,
  load_lb: 35000,
  status: 'recommended',
  recommended_route: { id: 'A', label: 'Fastest truck route' },
  risk_level: 'Severe',
  ...overrides,
})

const page = (results: TripSummary[], extra = {}) => ({ data: { results, count: results.length, page: 1, pages: 1, ...extra } })

/** Mocks the API; returns the history requests and every URL called. */
function mockApi(history: (body: TripHistoryRequest) => Response | Promise<Response> = () => jsonResponse(page([summary()]))) {
  const requests: TripHistoryRequest[] = []
  const urls: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    urls.push(url)
    if (url.includes('/history/')) {
      const body = JSON.parse(String(init?.body)) as TripHistoryRequest
      requests.push(body)
      return history(body)
    }
    if (url.includes('/heatmap/')) return jsonResponse({ data: heatmap() })
    if (url.includes('/geocode/')) return jsonResponse({ data: { label: null } })
    return jsonResponse({ data: saved })
  })
  return { requests, urls }
}

function openHistory(ids = [saved.id]) {
  ids.forEach(rememberTrip)
  window.history.replaceState(null, '', '/?view=history')
  useTripStore.setState({ view: 'history' })
  return renderWithQuery(<App />)
}

const last = <T,>(items: T[]) => items[items.length - 1]

beforeEach(() => {
  localStorage.clear()
  mapMounts.mockClear()
  useKnownTrips.setState({ ids: [] })
  useHistoryControls.setState(useHistoryControls.getInitialState(), true)
  useTripStore.setState({ view: 'plan', analysisId: null, liveAnalysisId: null, selectedRouteId: null, selectedCheckpoint: null, forecastHour: 0 })
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Trip History', () => {
  it('opens from the main navigation and lists saved trips', async () => {
    const { requests } = mockApi()
    rememberTrip(saved.id)
    renderWithQuery(<App />)
    await userEvent.click(screen.getByRole('button', { name: 'Trip History' }))
    const table = await screen.findByRole('table')
    for (const text of ['7b0c0d1e', 'Chicago, Illinois', 'Denver, Colorado', 'Jan 5, 2027, 9:00 AM CST', '35,000 lb', 'Route A · Fastest truck route', 'Severe']) {
      expect(within(table).getByText(text)).toBeInTheDocument()
    }
    expect(window.location.search).toBe('?view=history')
    expect(requests[0]).toMatchObject({ trip_ids: [saved.id], sort: 'newest', page: 1, timezone: LOCAL_TIME_ZONE })
  })

  it('shows a skeleton while loading', async () => {
    let finish: (r: Response) => void = () => {}
    mockApi(() => new Promise((resolve) => (finish = resolve)))
    openHistory()
    expect(screen.getByText('Loading trips…')).toBeInTheDocument()
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    finish(jsonResponse(page([summary()])))
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.queryByText('Loading trips…')).not.toBeInTheDocument()
  })

  it('shows trips without a recommendation as such, never as low risk', async () => {
    const none = { recommended_route: null, risk_level: null }
    mockApi(() =>
      jsonResponse(page([summary({ ...none, status: 'no_safe_route' }), summary({ ...none, id: 'x', status: 'insufficient_data' })])),
    )
    openHistory()
    const table = await screen.findByRole('table')
    expect(within(table).getByText('No safe route')).toBeInTheDocument()
    expect(within(table).getByText('Unknown')).toBeInTheDocument()
    expect(within(table).getAllByText('None')).toHaveLength(2)
  })

  it('debounces the search and sends every filter to the server', async () => {
    const { requests } = mockApi()
    openHistory()
    await screen.findByRole('table')
    await userEvent.type(screen.getByLabelText('Origin or destination'), 'denver')
    await waitFor(() => expect(last(requests)?.search).toBe('denver'))
    expect(requests.map((r) => r.search)).toEqual(['', 'denver'])
    await userEvent.type(screen.getByLabelText('Analyzed from'), '2027-01-01')
    await userEvent.type(screen.getByLabelText('Analyzed to'), '2027-01-31')
    await userEvent.selectOptions(screen.getByLabelText('Overall risk'), 'no_safe_route')
    await userEvent.selectOptions(screen.getByLabelText('Recommended'), 'B')
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'oldest')
    await waitFor(() =>
      expect(last(requests)).toMatchObject({
        search: 'denver', analyzed_from: '2027-01-01', analyzed_to: '2027-01-31', risk: 'no_safe_route', recommended_route: 'B', sort: 'oldest', page: 1,
      }),
    )
  })

  it('explains an impossible date range instead of requesting it', async () => {
    const { requests } = mockApi()
    openHistory()
    await screen.findByRole('table')
    await userEvent.type(screen.getByLabelText('Analyzed from'), '2027-02-01')
    await userEvent.type(screen.getByLabelText('Analyzed to'), '2027-01-01')
    expect(screen.getByRole('alert')).toHaveTextContent('end date must not be before')
    expect(requests.some((r) => r.analyzed_to)).toBe(false)
  })

  it('pages through results and returns to page 1 when a filter changes', async () => {
    const { requests } = mockApi((r) => jsonResponse(page([summary()], { count: 21, pages: 3, page: r.page })))
    openHistory()
    await screen.findByText('Page 1 of 3')
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Overall risk'), 'High')
    await screen.findByText('Page 1 of 3')
    expect(last(requests)).toMatchObject({ page: 1, risk: 'High' })
  })

  it('recovers from an error with Try again', async () => {
    let fail = true
    mockApi(() => (fail ? jsonResponse({ error: { code: 'internal_error', message: 'Server trouble', details: {} } }, 500) : jsonResponse(page([summary()]))))
    openHistory()
    expect(await screen.findByRole('alert')).toHaveTextContent('Server trouble')
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })

  it('has an empty state for no trips, without asking the server', () => {
    const { requests } = mockApi()
    openHistory([])
    expect(screen.getByText('No trips yet')).toBeInTheDocument()
    expect(requests).toHaveLength(0)
  })

  it('distinguishes no matches from no trips', async () => {
    mockApi((r) => jsonResponse(page(r.risk ? [] : [summary()])))
    openHistory()
    await screen.findByRole('table')
    await userEvent.selectOptions(screen.getByLabelText('Overall risk'), 'Low')
    expect(await screen.findByText('No matching trips')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })

  it('stacks rows into labelled cards on small screens', async () => {
    mockApi()
    openHistory()
    const table = await screen.findByRole('table')
    // jsdom applies no CSS; the real layout is checked in a browser.
    expect(table.querySelector('thead')).toHaveClass('hidden', 'lg:table-header-group')
    expect(table.querySelector('tbody tr')).toHaveClass('grid', 'lg:table-row')
    expect(within(table).getByText('Overall risk', { selector: 'span' })).toHaveClass('lg:hidden')
  })
})

describe('Trip History map', () => {
  const other = summary({ id: '7b0c0d1e-1111-4a5b-9c9d-000000000002', origin: 'Reno, Nevada', origin_position: [39.5, -119.8], status: 'no_safe_route', recommended_route: null, risk_level: null })
  const card = () => screen.getByRole('region', { name: 'Selected trip' })
  const openMap = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'map' }))
    await screen.findByTestId('history-map')
  }

  it('shows the same page of trips and loads routes only for the selected one', async () => {
    const { requests, urls } = mockApi(() => jsonResponse(page([summary(), other], { count: 12, pages: 2 })))
    openHistory()
    await openMap()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    expect(requests).toHaveLength(1)
    expect(urls.some((u) => u.endsWith(`/trips/${saved.id}/`))).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: 'pin Chicago, Illinois' }))
    expect(card()).toHaveTextContent('Chicago, Illinois → Denver, Colorado')
    expect(card()).toHaveTextContent('35,000 lb')
    expect(await within(card()).findByText(/Showing the saved Route A/)).toBeInTheDocument()
    expect(screen.getByTestId('history-map')).toHaveAttribute('data-drawn', saved.id)
    expect(urls.filter((u) => /\/trips\/[0-9a-f-]{36}\/$/.test(u))).toHaveLength(1)
    expect(urls.some((u) => u.includes('/heatmap/'))).toBe(false)
  })

  it('can be used without the map, and opens the saved analysis', async () => {
    mockApi(() => jsonResponse(page([summary(), other])))
    openHistory()
    await openMap()
    await userEvent.click(screen.getByRole('button', { name: 'Next trip' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next trip' }))
    expect(card()).toHaveTextContent('Reno, Nevada')
    expect(within(card()).getByText('No safe route')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next trip' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Previous trip' }))
    await userEvent.click(within(card()).getByRole('button', { name: 'View Analysis' }))
    expect(await screen.findByRole('region', { name: 'Saved analysis' })).toBeInTheDocument()
    // Coming back finds the map and the selection again.
    await userEvent.click(screen.getByRole('button', { name: 'Open Trip History' }))
    await screen.findByTestId('history-map')
    expect(card()).toHaveTextContent('Chicago, Illinois')
  })

  it('reports a route that cannot be loaded and retries it', async () => {
    mockApi()
    const answer = vi.mocked(fetch).getMockImplementation()!
    let fail = true
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      fail && String(input).endsWith(`/trips/${saved.id}/`)
        ? jsonResponse({ error: { code: 'internal_error', message: 'x', details: {} } }, 500)
        : answer(input, init),
    )
    openHistory()
    await openMap()
    await userEvent.click(screen.getByRole('button', { name: 'Next trip' }))
    expect(await within(card()).findByRole('alert')).toHaveTextContent('Could not load the saved route')
    fail = false
    await userEvent.click(within(card()).getByRole('button', { name: 'Try again' }))
    expect(await within(card()).findByText(/Showing the saved Route A/)).toBeInTheDocument()
  })
})

describe('Saved analysis', () => {
  const openSaved = async () => {
    await userEvent.click(await screen.findByRole('button', { name: /view analysis/i }))
    return screen.findByRole('region', { name: 'Saved analysis' })
  }

  it('shows the original analysis with its timestamp and no newer weather', async () => {
    const { urls } = mockApi()
    openHistory()
    const banner = await openSaved()
    expect(banner).toHaveTextContent(`Analyzed ${formatDateTime(saved.created_at, LOCAL_TIME_ZONE, { year: true })}`)
    expect(window.location.search).toBe(`?trip=${saved.id}`)
    expect(screen.getByText('Route options (3)')).toBeInTheDocument()
    expect(screen.getByText(/Route A · Fastest truck route/)).toBeInTheDocument()
    expect(screen.getByText(/original heatmap isn’t available/)).toBeInTheDocument()
    expect(urls.some((u) => u.includes('/heatmap/') || u.includes('/analyze/'))).toBe(false)
  })

  it('loads the current forecast only on request, labelled as not original', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T13:00:00Z') })
    const { urls } = mockApi()
    openHistory()
    await openSaved()
    await userEvent.click(screen.getByRole('button', { name: /show the current forecast/i }))
    expect(await screen.findByText('Not the original forecast.')).toBeInTheDocument()
    expect(urls.filter((u) => u.includes('/heatmap/'))).toHaveLength(1)
  })

  it('offers no current forecast once the trip is over', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-01T00:00:00Z') })
    mockApi()
    openHistory()
    await openSaved()
    expect(screen.queryByRole('button', { name: /show the current forecast/i })).not.toBeInTheDocument()
  })

  it('does not re-run a saved trip when the interval is changed', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T13:00:00Z') })
    const { urls } = mockApi()
    openHistory()
    await openSaved()
    await userEvent.click(screen.getByRole('button', { name: '50 mi' }))
    expect(urls.some((u) => u.includes('/analyze/'))).toBe(false)
  })

  it('treats a new analysis as live, records it, and as saved once reopened', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T13:00:00Z') })
    const { urls } = mockApi()
    openHistory()
    await openSaved()
    await userEvent.click(screen.getByRole('button', { name: /find safest route/i }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Saved analysis' })).not.toBeInTheDocument())
    await waitFor(() => expect(urls.some((u) => u.includes('/heatmap/'))).toBe(true))
    expect(JSON.parse(localStorage.getItem('routesafe.trips')!)).toEqual([saved.id])
    await userEvent.click(screen.getByRole('button', { name: 'Trip History' }))
    await openSaved()
    expect(screen.getByText(/original heatmap isn’t available/)).toBeInTheDocument()
  })

  it('keeps filters and the map when going back and forth', async () => {
    mockApi()
    openHistory()
    await userEvent.selectOptions(await screen.findByLabelText('Overall risk'), 'Severe')
    await openSaved()
    await userEvent.click(screen.getByRole('button', { name: 'Open Trip History' }))
    expect(screen.getByLabelText('Overall risk')).toHaveValue('Severe')
    await openSaved()
    expect(mapMounts).toHaveBeenCalledTimes(1)
  })
})
