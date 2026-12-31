import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../test/render'
import { api } from './client'
import { resetPlaceFallback } from './placeFallback'

const upstreamError = () =>
  jsonResponse({ error: { code: 'upstream_unavailable', message: 'Place search is down', details: {} } }, 502)
const bhopal = {
  name: 'Bhopal',
  admin2: 'Bhopal District',
  admin1: 'Madhya Pradesh',
  country: 'India',
  latitude: 23.25,
  longitude: 77.4,
}

function mockFetch(server: () => Response, direct: (name: string) => Response) {
  const calls = { server: 0, direct: [] as string[] }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.startsWith('https://geocoding-api.open-meteo.com/')) {
      const name = new URL(url).searchParams.get('name') ?? ''
      calls.direct.push(name)
      return direct(name)
    }
    calls.server += 1
    return server()
  })
  return calls
}

beforeEach(resetPlaceFallback)
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('place search fallback', () => {
  it('is not used while the server works', async () => {
    const calls = mockFetch(() => jsonResponse({ data: [] }), upstreamError)
    await expect(api.geocode('bhopal')).resolves.toEqual([])
    expect(calls.direct).toHaveLength(0)
  })

  it('answers after a 502, removes duplicates, then skips the failing server', async () => {
    const calls = mockFetch(upstreamError, () => jsonResponse({ results: [bhopal, bhopal] }))
    const expected = [{ label: 'Bhopal, Bhopal District, Madhya Pradesh, India', lat: 23.25, lon: 77.4 }]
    await expect(api.geocode('bhopal')).resolves.toEqual(expected)
    await expect(api.geocode('bhopal')).resolves.toEqual(expected)
    expect(calls.server).toBe(1)
    expect(calls.direct).toHaveLength(2)
  })

  it('retries "city region" with a comma, and accepts a reply without results', async () => {
    const calls = mockFetch(upstreamError, () => jsonResponse({ generationtime_ms: 0.1 }))
    await expect(api.geocode('new delhi india')).resolves.toEqual([])
    expect(calls.direct).toEqual(['new delhi india', 'new delhi, india'])
  })

  it('keeps the server error when the fallback fails as well', async () => {
    mockFetch(upstreamError, () => jsonResponse({}, 500))
    await expect(api.geocode('bhopal')).rejects.toMatchObject({ status: 502, message: 'Place search is down' })
  })

  it('goes first in browser-first builds, with the server as the backup', async () => {
    vi.stubEnv('VITE_PLACE_SEARCH', 'browser')
    let directWorks = true
    const calls = mockFetch(
      () => jsonResponse({ data: [] }),
      () => (directWorks ? jsonResponse({ results: [bhopal] }) : jsonResponse({}, 500)),
    )
    await expect(api.geocode('bhopal')).resolves.toHaveLength(1)
    expect(calls.server).toBe(0)
    directWorks = false
    await expect(api.geocode('bhopal')).resolves.toEqual([])
    expect(calls.server).toBe(1)
  })

  it('does not go around rejected or rate limited requests', async () => {
    const calls = mockFetch(() => jsonResponse({ error: { code: 'throttled', message: 'Slow down' } }, 429), upstreamError)
    await expect(api.geocode('bhopal')).rejects.toMatchObject({ status: 429 })
    expect(calls.direct).toHaveLength(0)
  })
})
