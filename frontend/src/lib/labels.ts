/** Screen-space placement of route labels, in map container pixels. No Leaflet dependency. */

export interface Point {
  x: number
  y: number
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

export type LabelDirection = 'top' | 'bottom' | 'left' | 'right'

export interface LabelRequest {
  id: string
  width: number
  height: number
  /** Points along the route where the label may be attached, most preferred first. */
  anchors: Point[]
}

export interface LabelPlacement {
  anchor: number // index into `anchors`
  direction: LabelDirection
}

/** Distance between the anchor and the near edge of its label. */
export const LABEL_OFFSET = 12
const LABEL_GAP = 6
const CLEAR_OF_ROUTES = 40 // beyond this distance another route can't be mistaken for the labelled one
const DIRECTIONS: readonly LabelDirection[] = ['top', 'bottom', 'right', 'left']

export function labelBox(at: Point, width: number, height: number, direction: LabelDirection): Box {
  switch (direction) {
    case 'top':
      return { left: at.x - width / 2, top: at.y - LABEL_OFFSET - height, width, height }
    case 'bottom':
      return { left: at.x - width / 2, top: at.y + LABEL_OFFSET, width, height }
    case 'left':
      return { left: at.x - LABEL_OFFSET - width, top: at.y - height / 2, width, height }
    case 'right':
      return { left: at.x + LABEL_OFFSET, top: at.y - height / 2, width, height }
  }
}

export function boxesOverlap(a: Box, b: Box, gap = 0): boolean {
  return (
    a.left < b.left + b.width + gap &&
    b.left < a.left + a.width + gap &&
    a.top < b.top + b.height + gap &&
    b.top < a.top + a.height + gap
  )
}

/**
 * Places labels in order, each clear of the obstacles and the labels before it. Among the free
 * spots it prefers a stretch where the route runs apart from the others, so the label is
 * unambiguous. A label with no free spot in view is left out rather than drawn over another.
 */
export function placeLabels(
  requests: LabelRequest[],
  viewport: { width: number; height: number },
  obstacles: Box[] = [],
): Map<string, LabelPlacement> {
  const placed = new Map<string, LabelPlacement>()
  const taken = [...obstacles]
  for (const request of requests) {
    const others = requests.filter((r) => r !== request).flatMap((r) => r.anchors)
    let best: { placement: LabelPlacement; box: Box; clearance: number } | null = null
    request.anchors.forEach((at, anchor) => {
      const nearest = others.reduce((min, p) => Math.min(min, Math.hypot(p.x - at.x, p.y - at.y)), Infinity)
      const clearance = Math.min(nearest, CLEAR_OF_ROUTES)
      if (best && clearance <= best.clearance) return
      for (const direction of DIRECTIONS) {
        const box = labelBox(at, request.width, request.height, direction)
        const inView =
          box.left >= 0 &&
          box.top >= 0 &&
          box.left + box.width <= viewport.width &&
          box.top + box.height <= viewport.height
        if (inView && !taken.some((t) => boxesOverlap(box, t, LABEL_GAP))) {
          best = { placement: { anchor, direction }, box, clearance }
          return
        }
      }
    })
    // Widened because TypeScript doesn't track assignments made inside the callback.
    const chosen = best as { placement: LabelPlacement; box: Box } | null
    if (chosen) {
      placed.set(request.id, chosen.placement)
      taken.push(chosen.box)
    }
  }
  return placed
}
