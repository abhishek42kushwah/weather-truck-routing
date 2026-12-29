import L from 'leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, MapContainer, Pane, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import type { Heatmap, RouteOption, TripAnalysis, WeatherLayer } from '../../api/types'
import { formatDuration, formatMiles, formatTime } from '../../lib/format'
import { buildFrame } from '../../lib/heatmap'
import { LABEL_OFFSET, placeLabels, type LabelDirection } from '../../lib/labels'
import { riskStyle } from '../../lib/risk'
import { hoursIntoTrip, pointAlong, truckPositionAt } from '../../lib/route'
import { useTripStore } from '../../store/tripStore'
import { CorridorHeatLayer } from './CorridorHeatLayer'

const US_CENTER: [number, number] = [39.5, -98.35]
// `||`, not `??`: the Dockerfile's build args default these to an empty string.
const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_ATTRIBUTION =
  import.meta.env.VITE_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

function FitToAnalysis({ analysis }: { analysis: TripAnalysis | undefined }) {
  const map = useMap()
  const fittedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!analysis || fittedFor.current === analysis.id || analysis.routes.length === 0) return
    fittedFor.current = analysis.id
    map.invalidateSize({ pan: false }) // the size is stale if the window changed while the map was hidden
    const bounds = L.latLngBounds([])
    analysis.routes.forEach((r) => bounds.extend(r.bbox))
    map.fitBounds(bounds, { padding: [40, 40] })
  }, [analysis, map])
  return null
}

/** The map stays mounted while Trip History covers it, so its size is measured again when it returns. */
function TrackSize() {
  const map = useMap()
  useEffect(() => {
    const container = map.getContainer()
    const observer = new ResizeObserver(() => {
      if (container.offsetWidth > 0) map.invalidateSize({ pan: false })
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [map])
  return null
}

function HeatLayer({ heatmap, layer, hour }: { heatmap: Heatmap; layer: WeatherLayer; hour: number }) {
  const map = useMap()
  const layerRef = useRef<CorridorHeatLayer | null>(null)
  useEffect(() => {
    const heat = new CorridorHeatLayer(heatmap.spacing_mi)
    heat.addTo(map)
    layerRef.current = heat
    return () => {
      heat.remove()
      layerRef.current = null
    }
  }, [map, heatmap.spacing_mi])
  useEffect(() => {
    layerRef.current?.setData(buildFrame(heatmap, layer, hour), heatmap.spacing_mi * 0.9)
  }, [heatmap, layer, hour])
  return null
}

function RouteLine({ route, selected, recommended }: { route: RouteOption; selected: boolean; recommended: boolean }) {
  const selectRoute = useTripStore((s) => s.selectRoute)
  const handlers = useMemo(() => ({ click: () => selectRoute(route.id) }), [route.id, selectRoute])
  const casing = useMemo(() => route.segments.map((s) => s.coords), [route.segments])
  return (
    <>
      <Polyline
        positions={casing}
        pathOptions={{
          color: selected ? '#0b2a35' : '#475569',
          weight: selected ? 9 : 6,
          opacity: selected ? 0.9 : 0.35,
          lineCap: 'round',
        }}
        eventHandlers={handlers}
      />
      {route.segments.map((seg) => (
        <Polyline
          key={seg.checkpoint}
          positions={seg.coords}
          pathOptions={{
            color: riskStyle(seg.level).color,
            weight: selected ? 5 : 3,
            opacity: selected ? 1 : 0.55,
            dashArray: recommended || selected ? undefined : '6 6',
          }}
          eventHandlers={handlers}
        />
      ))}
    </>
  )
}

// Middle of the route first, then outwards, so labels stay central when there is room.
const LABEL_FRACTIONS = Array.from({ length: 37 }, (_, i) => 0.05 + i * 0.025).sort(
  (a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5),
)
const LABEL_HEIGHT = 28
const LABEL_CHAR_WIDTH = 6.2 // slightly generous for the 11px label font
const TOOLTIP_MARGIN = 6 // Leaflet's own gap between an anchor and its tooltip
const LABEL_TOOLTIP_OFFSET: Record<LabelDirection, [number, number]> = {
  top: [0, TOOLTIP_MARGIN - LABEL_OFFSET],
  bottom: [0, LABEL_OFFSET - TOOLTIP_MARGIN],
  left: [TOOLTIP_MARGIN - LABEL_OFFSET, 0],
  right: [LABEL_OFFSET - TOOLTIP_MARGIN, 0],
}
const TRUCK_LABEL = { width: 104, height: 48 } // marker plus the label under it

interface RouteLabelsProps {
  routes: RouteOption[]
  timeZone: string
  recommendedId: string | null
  truck: [number, number] | null
}

function RouteLabels({ routes, timeZone, recommendedId, truck }: RouteLabelsProps) {
  // Pixel positions change with the view, so labels are placed again after every pan, zoom and resize.
  const [, setView] = useState(0)
  const refresh = () => setView((n) => n + 1)
  const map = useMapEvents({ moveend: refresh, zoomend: refresh, resize: refresh })

  const labels = useMemo(
    () =>
      [...routes]
        // Placed first, so the recommended route gets the best spot.
        .sort((a, b) => Number(b.id === recommendedId) - Number(a.id === recommendedId))
        .map((route) => ({
          id: route.id,
          text: `${route.id === recommendedId ? ' ★' : ''} · ${formatMiles(route.distance_mi)} · ${formatDuration(route.duration_s)} · ETA ${formatTime(route.arrival_utc, timeZone)}`,
          points: LABEL_FRACTIONS.map((f) => pointAlong(route, f)).filter((p) => p !== null),
        })),
    [routes, timeZone, recommendedId],
  )

  const size = map.getSize()
  const truckAt = truck && map.latLngToContainerPoint(truck)
  const placements = placeLabels(
    labels.map((l) => ({
      id: l.id,
      width: (l.id.length + l.text.length) * LABEL_CHAR_WIDTH + 16,
      height: LABEL_HEIGHT,
      anchors: l.points.map((p) => map.latLngToContainerPoint(p)),
    })),
    { width: size.x, height: size.y },
    truckAt ? [{ left: truckAt.x - TRUCK_LABEL.width / 2, top: truckAt.y - 8, ...TRUCK_LABEL }] : [],
  )

  return (
    <>
      {labels.map((label) => {
        const placement = placements.get(label.id)
        const at = placement && label.points[placement.anchor]
        if (!at) return null
        return (
          // Leaflet reads a tooltip's direction only on creation, hence the key.
          <CircleMarker
            key={`${label.id}-${placement.anchor}-${placement.direction}`}
            center={at}
            radius={0}
            pathOptions={{ opacity: 0, fillOpacity: 0 }}
            interactive={false}
          >
            <Tooltip
              permanent
              direction={placement.direction}
              offset={LABEL_TOOLTIP_OFFSET[placement.direction]}
              className="route-label"
            >
              <strong>{label.id}</strong>
              {label.text}
            </Tooltip>
          </CircleMarker>
        )
      })}
    </>
  )
}

function CheckpointMarkers({ route, timeZone }: { route: RouteOption; timeZone: string }) {
  const selected = useTripStore((s) => s.selectedCheckpoint)
  const selectCheckpoint = useTripStore((s) => s.selectCheckpoint)
  return (
    <>
      {route.checkpoints.map((cp) => {
        const isSelected = selected?.routeId === route.id && selected.index === cp.index
        const style = riskStyle(cp.risk?.overall)
        return (
          <CircleMarker
            key={cp.index}
            center={[cp.lat, cp.lon]}
            radius={isSelected ? 9 : 5.5}
            pane="checkpoints"
            pathOptions={{ color: '#fff', weight: isSelected ? 3 : 1.5, fillColor: style.color, fillOpacity: 1 }}
            eventHandlers={{ click: () => selectCheckpoint({ routeId: route.id, index: cp.index }) }}
          >
            <Tooltip direction="top" offset={[0, -6]} className="cp-tooltip">
              <strong>#{cp.index}</strong> · {formatMiles(cp.distance_mi)} · {formatTime(cp.eta_utc, timeZone)}
              <br />
              {cp.risk ? `${cp.risk.overall} risk` : 'No forecast'}
            </Tooltip>
          </CircleMarker>
        )
      })}
    </>
  )
}

interface Props {
  analysis: TripAnalysis | undefined
  heatmap: Heatmap | undefined
}

export function RouteMap({ analysis, heatmap }: Props) {
  const selectedRouteId = useTripStore((s) => s.selectedRouteId)
  const heatLayer = useTripStore((s) => s.heatLayer)
  const forecastHour = useTripStore((s) => s.forecastHour)

  const routes = analysis?.routes ?? []
  const selected = routes.find((r) => r.id === selectedRouteId)
  const recommendedId = analysis?.recommendation.route_id ?? null
  // Draw the selected route last so it sits on top.
  const ordered = [...routes].sort((a, b) => Number(a.id === selectedRouteId) - Number(b.id === selectedRouteId))
  const truck =
    selected && analysis
      ? truckPositionAt(selected, hoursIntoTrip(analysis.departure_utc, heatmap?.start_utc, forecastHour))
      : null
  const origin = analysis?.request.origin
  const destination = analysis?.request.destination

  return (
    <MapContainer center={US_CENTER} zoom={4} preferCanvas className="h-full w-full" zoomControl={false}>
      <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} maxZoom={19} className="basemap-muted" />
      <Pane name="checkpoints" style={{ zIndex: 620 }} />
      <TrackSize />
      <FitToAnalysis analysis={analysis} />
      {heatmap && heatLayer !== 'off' && <HeatLayer heatmap={heatmap} layer={heatLayer} hour={forecastHour} />}
      {ordered.map((route) => (
        <RouteLine key={route.id} route={route} selected={route.id === selectedRouteId} recommended={route.id === recommendedId} />
      ))}
      {analysis && (
        <RouteLabels routes={analysis.routes} timeZone={analysis.timezone} recommendedId={recommendedId} truck={truck} />
      )}
      {selected && analysis && <CheckpointMarkers route={selected} timeZone={analysis.timezone} />}
      {origin && (
        <CircleMarker center={[origin.lat, origin.lon]} radius={8} pane="checkpoints" pathOptions={{ color: '#fff', weight: 3, fillColor: '#0f172a', fillOpacity: 1 }}>
          <Tooltip direction="left" offset={[-8, 0]}>Origin: {origin.label}</Tooltip>
        </CircleMarker>
      )}
      {destination && (
        <CircleMarker center={[destination.lat, destination.lon]} radius={8} pane="checkpoints" pathOptions={{ color: '#fff', weight: 3, fillColor: '#0d9488', fillOpacity: 1 }}>
          <Tooltip direction="right" offset={[8, 0]}>Destination: {destination.label}</Tooltip>
        </CircleMarker>
      )}
      {truck && (
        <CircleMarker center={truck} radius={7} pane="checkpoints" interactive={false} pathOptions={{ color: '#0b2a35', weight: 3, fillColor: '#facc15', fillOpacity: 1 }}>
          <Tooltip permanent direction="bottom" offset={[0, 8]} className="route-label">
            Truck at T+{forecastHour}h
          </Tooltip>
        </CircleMarker>
      )}
    </MapContainer>
  )
}
