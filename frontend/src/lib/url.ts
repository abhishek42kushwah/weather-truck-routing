const TRIP = 'trip'
const VIEW = 'view'
const HISTORY = 'history'

export function readTripIdFromUrl(): string | null {
  const id = new URLSearchParams(window.location.search).get(TRIP)
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null
}

export function isHistoryUrl(): boolean {
  return new URLSearchParams(window.location.search).get(VIEW) === HISTORY
}

export function writeTripIdToUrl(id: string | null): void {
  push(TRIP, id)
}

export function writeHistoryToUrl(): void {
  push(VIEW, HISTORY)
}

/** Adds a browser history entry showing one of the two views. */
function push(param: string, value: string | null): void {
  const url = new URL(window.location.href)
  url.searchParams.delete(TRIP)
  url.searchParams.delete(VIEW)
  if (value) url.searchParams.set(param, value)
  window.history.pushState(null, '', url)
}
