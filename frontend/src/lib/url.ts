const PARAM = 'trip'

export function readTripIdFromUrl(): string | null {
  const id = new URLSearchParams(window.location.search).get(PARAM)
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null
}

export function writeTripIdToUrl(id: string | null): void {
  const url = new URL(window.location.href)
  if (id) url.searchParams.set(PARAM, id)
  else url.searchParams.delete(PARAM)
  window.history.pushState(null, '', url)
}
