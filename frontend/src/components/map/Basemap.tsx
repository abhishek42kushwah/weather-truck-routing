import { TileLayer } from 'react-leaflet'

// oxlint-disable-next-line react/only-export-components -- a constant every map starts from
export const US_CENTER: [number, number] = [39.5, -98.35]
// `||`, not `??`: the Dockerfile's build args default these to an empty string.
const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_ATTRIBUTION =
  import.meta.env.VITE_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

export function Basemap() {
  return <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} maxZoom={19} className="basemap-muted" />
}
