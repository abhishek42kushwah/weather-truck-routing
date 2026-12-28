import L from 'leaflet'
import type { HeatPoint } from '../../lib/heatmap'

const METERS_PER_MILE = 1609.344
const EARTH_CIRCUMFERENCE_M = 40_075_016.686
const PANE = 'corridor-heat'

/**
 * Canvas layer that paints each forecast point as a soft radial blob sized in real miles.
 *
 * Unlike additive heatmap plugins, blobs are composited with normal alpha blending, so
 * overlapping points never "add up" to a stronger hazard than any single forecast shows.
 * Only one canvas draw happens per animation frame, which keeps slider scrubbing smooth.
 */
export class CorridorHeatLayer extends L.Layer {
  private canvas: HTMLCanvasElement | null = null
  private points: HeatPoint[] = []
  private frameRequest: number | null = null
  private radiusMi: number

  constructor(radiusMi: number) {
    super()
    this.radiusMi = radiusMi
  }

  onAdd(map: L.Map): this {
    const canvas = L.DomUtil.create('canvas', 'leaflet-zoom-hide') as HTMLCanvasElement
    canvas.style.pointerEvents = 'none'
    canvas.style.position = 'absolute'
    // Below the overlay pane (400) so heat never tints the risk colours of the route lines.
    const pane = map.getPane(PANE) ?? map.createPane(PANE)
    pane.style.zIndex = '350'
    pane.style.pointerEvents = 'none'
    pane.appendChild(canvas)
    this.canvas = canvas
    map.on('moveend zoomend resize viewreset', this.reset, this)
    this.reset()
    return this
  }

  onRemove(map: L.Map): this {
    map.off('moveend zoomend resize viewreset', this.reset, this)
    if (this.frameRequest !== null) cancelAnimationFrame(this.frameRequest)
    this.canvas?.remove()
    this.canvas = null
    return this
  }

  setData(points: HeatPoint[], radiusMi: number): void {
    this.points = points
    this.radiusMi = radiusMi
    this.scheduleDraw()
  }

  private reset(): void {
    if (!this.canvas || !this._map) return
    const size = this._map.getSize()
    const dpr = window.devicePixelRatio || 1
    this.canvas.width = size.x * dpr
    this.canvas.height = size.y * dpr
    this.canvas.style.width = `${size.x}px`
    this.canvas.style.height = `${size.y}px`
    L.DomUtil.setPosition(this.canvas, this._map.containerPointToLayerPoint([0, 0]))
    this.draw()
  }

  private scheduleDraw(): void {
    if (this.frameRequest !== null) return
    this.frameRequest = requestAnimationFrame(() => {
      this.frameRequest = null
      this.draw()
    })
  }

  private draw(): void {
    const map = this._map
    const canvas = this.canvas
    const ctx = canvas?.getContext('2d')
    if (!map || !canvas || !ctx) return
    const dpr = window.devicePixelRatio || 1
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    const zoom = map.getZoom()
    const size = map.getSize()
    for (const p of this.points) {
      const metersPerPixel = (EARTH_CIRCUMFERENCE_M * Math.cos((p.lat * Math.PI) / 180)) / 2 ** (zoom + 8)
      const radius = Math.max(8, (this.radiusMi * METERS_PER_MILE) / metersPerPixel)
      const c = map.latLngToContainerPoint([p.lat, p.lon])
      if (c.x < -radius || c.y < -radius || c.x > size.x + radius || c.y > size.y + radius) continue
      const [r, g, b] = p.rgb
      const gradient = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, radius)
      gradient.addColorStop(0, `rgba(${r},${g},${b},${p.alpha})`)
      gradient.addColorStop(0.55, `rgba(${r},${g},${b},${p.alpha * 0.7})`)
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`)
      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.arc(c.x, c.y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}
