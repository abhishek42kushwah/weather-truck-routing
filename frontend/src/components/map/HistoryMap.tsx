import L from 'leaflet'
import { Fragment, useEffect, useState } from 'react'
import { CircleMarker, MapContainer, Pane, Polyline, Tooltip, useMap } from 'react-leaflet'
import type { TripAnalysis, TripSummary } from '../../api/types'
import { nextInPair, routesToDraw, type TripPair } from '../../lib/historyMap'
import { riskStyle } from '../../lib/risk'
import { Basemap, US_CENTER } from './Basemap'

interface Props {
  pairs: TripPair[]
  selected: TripSummary | undefined
  /** The selected trip as saved, once loaded. */
  analysis: TripAnalysis | undefined
  onSelect: (tripId: string) => void
}

/** Fits the selected trip, or every trip on the page. */
function Fit({ pairs, selected, analysis }: Omit<Props, 'onSelect'>) {
  const map = useMap()
  useEffect(() => {
    const bounds = L.latLngBounds([])
    const shown = selected ? [selected] : pairs.map((p) => p.trips[0]!)
    shown.forEach((t) => bounds.extend(t.origin_position).extend(t.destination_position))
    if (analysis) routesToDraw(analysis).forEach((r) => bounds.extend(r.bbox))
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 })
  }, [map, pairs, selected, analysis])
  return null
}

export function HistoryMap({ pairs, selected, analysis, onSelect }: Props) {
  // The tolerance makes thin lines easy to hit, also by touch.
  const [renderer] = useState(() => L.canvas({ tolerance: 8 }))
  return (
    // No zoom animation: Leaflet throws if the page is left, and the map removed, while one is running.
    <MapContainer center={US_CENTER} zoom={4} renderer={renderer} className="h-full w-full" zoomControl={false} zoomAnimation={false}>
      <Basemap />
      {/* Below the overlay pane (400), so pins stay visible and clickable. */}
      <Pane name="saved-routes" style={{ zIndex: 390 }} />
      <Fit pairs={pairs} selected={selected} analysis={analysis} />
      {pairs.map((pair) => {
        const first = pair.trips[0]!
        const isSelected = pair.trips.some((t) => t.id === selected?.id)
        const eventHandlers = { click: () => onSelect(nextInPair(pair, selected?.id ?? null)) }
        const dimmed = selected && !isSelected
        const pin = { color: '#fff', weight: 2, fillOpacity: dimmed ? 0.4 : 1, opacity: dimmed ? 0.4 : 1 }
        return (
          <Fragment key={pair.key}>
            {!(isSelected && analysis) && (
              <Polyline
                positions={[first.origin_position, first.destination_position]}
                pathOptions={{ color: pair.color, weight: 3, dashArray: '6 8', opacity: dimmed ? 0.35 : 0.9 }}
                eventHandlers={eventHandlers}
              >
                <Tooltip sticky>
                  {first.origin} → {first.destination}
                  {pair.trips.length > 1 && ` · ${pair.trips.length} trips`}
                </Tooltip>
              </Polyline>
            )}
            <CircleMarker center={first.origin_position} radius={6} pathOptions={{ ...pin, fillColor: '#0f172a' }} eventHandlers={eventHandlers} />
            <CircleMarker center={first.destination_position} radius={6} pathOptions={{ ...pin, fillColor: '#0d9488' }} eventHandlers={eventHandlers} />
          </Fragment>
        )
      })}
      {analysis &&
        routesToDraw(analysis).map((route) => (
          <Fragment key={`${analysis.id}-${route.id}`}>
            <Polyline positions={route.segments.map((s) => s.coords)} pane="saved-routes" interactive={false} pathOptions={{ color: '#0b2a35', weight: 7, opacity: 0.85 }} />
            {route.segments.map((s) => (
              <Polyline key={s.checkpoint} positions={s.coords} pane="saved-routes" interactive={false} pathOptions={{ color: riskStyle(s.level).color, weight: 4 }} />
            ))}
          </Fragment>
        ))}
    </MapContainer>
  )
}
