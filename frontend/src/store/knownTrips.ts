import { create } from 'zustand'

// There are no accounts: holding a trip's id is what gives access to it. This list is the
// browser's record of the trips it analyzed or opened, and is all that Trip History can show.
const KEY = 'routesafe.trips'
const MAX_TRIPS = 500 // the server's limit per request

function read(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return [] // blocked or damaged storage
  }
}

export const useKnownTrips = create<{ ids: string[] }>(() => ({ ids: read() }))

export function rememberTrip(id: string): void {
  // Read again first: another tab may have added trips since.
  const known = [...new Set([...read(), ...useKnownTrips.getState().ids])]
  const ids = known.includes(id) ? known : [id, ...known].slice(0, MAX_TRIPS)
  useKnownTrips.setState({ ids })
  try {
    localStorage.setItem(KEY, JSON.stringify(ids))
  } catch {
    // Storage is blocked or full: the list still works until the page is closed.
  }
}

window.addEventListener('storage', (event) => {
  if (event.key === KEY) useKnownTrips.setState({ ids: read() })
})
