import L from 'leaflet'
import { useEffect, useMemo, useRef } from 'react'
import { CircleMarker, MapContainer, Pane, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet'
import type { Heatmap, RouteOption, TripAnalysis, WeatherLayer } from '../../api/types'
import { formatDuration, formatMiles, formatTime } from '../../lib/format'
import { buildFrame } from '../../lib/heatmap'
import { riskStyle } from '../../lib/risk'
import { pointAlong, truckPositionAt } from '../../lib/route'
import { useTripStore } from '../../store/tripStore'
import { CorridorHeatLayer } from './CorridorHeatLayer'

const US_CENTER: [number, number] = [39.5, -98.35]
const TILE_URL = import.meta.env.VITE_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_ATTRIBUTION =
  import.meta.env.VITE_TILE_ATTRIBUTION ??
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

function FitToAnalysis({ analysis }: { analysis: TripAnalysis | undefined }) {
  const map = useMap()
  const fittedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!analysis || fittedFor.current === analysis.id || analysis.routes.length === 0) return
    fittedFor.current = analysis.id
    const bounds = L.latLngBounds([])
    analysis.routes.forEach((r) => bounds.extend(r.bbox))
    map.fitBounds(bounds, { padding: [40, 40] })
  }, [analysis, map])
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

function RouteLabel({ route, index, timeZone, recommended }: { route: RouteOption; index: number; timeZone: string; recommended: boolean }) {
  const at = pointAlong(route, [0.5, 0.38, 0.62][index] ?? 0.5)
  if (!at) return null
  return (
    <CircleMarker center={at} radius={0} pathOptions={{ opacity: 0, fillOpacity: 0 }} interactive={false}>
      <Tooltip permanent direction="top" offset={[0, -6]} className="route-label">
        <strong>{route.id}</strong>
        {recommended && ' ★'} · {formatMiles(route.distance_mi)} · {formatDuration(route.duration_s)} · ETA{' '}
        {formatTime(route.arrival_utc, timeZone)}
      </Tooltip>
    </CircleMarker>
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
  const truck = selected ? truckPositionAt(selected, forecastHour) : null
  const origin = analysis?.request.origin
  const destination = analysis?.request.destination

  return (
    <MapContainer center={US_CENTER} zoom={4} preferCanvas className="h-full w-full" zoomControl={false}>
      <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} maxZoom={19} className="basemap-muted" />
      <Pane name="checkpoints" style={{ zIndex: 620 }} />
      <FitToAnalysis analysis={analysis} />
      {heatmap && heatLayer !== 'off' && <HeatLayer heatmap={heatmap} layer={heatLayer} hour={forecastHour} />}
      {ordered.map((route) => (
        <RouteLine key={route.id} route={route} selected={route.id === selectedRouteId} recommended={route.id === recommendedId} />
      ))}
      {analysis &&
        routes.map((route, i) => (
          <RouteLabel key={route.id} route={route} index={i} timeZone={analysis.timezone} recommended={route.id === recommendedId} />
        ))}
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
