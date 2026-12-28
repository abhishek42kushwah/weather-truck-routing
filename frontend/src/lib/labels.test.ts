import { describe, expect, it } from 'vitest'
import { boxesOverlap, labelBox, placeLabels, type LabelRequest } from './labels'

const viewport = { width: 1000, height: 600 }
const line = (id: string, y: number, xs = [500, 400, 600, 300, 700]): LabelRequest => ({
  id,
  width: 240,
  height: 26,
  anchors: xs.map((x) => ({ x, y })),
})

function boxes(requests: LabelRequest[], obstacles = [] as ReturnType<typeof labelBox>[]) {
  const placed = placeLabels(requests, viewport, obstacles)
  return requests.flatMap((r) => {
    const p = placed.get(r.id)
    return p ? [labelBox(r.anchors[p.anchor]!, r.width, r.height, p.direction)] : []
  })
}

describe('placeLabels', () => {
  it('keeps labels apart when routes share the same road', () => {
    const result = boxes([line('A', 300), line('B', 300), line('C', 302)])
    expect(result).toHaveLength(3)
    result.forEach((a, i) => result.slice(i + 1).forEach((b) => expect(boxesOverlap(a, b)).toBe(false)))
  })

  it('avoids obstacles such as the truck label', () => {
    const truck = { left: 350, top: 250, width: 300, height: 40 }
    for (const box of boxes([line('A', 300)], [truck])) expect(boxesOverlap(box, truck)).toBe(false)
  })

  it('prefers a stretch where the route runs apart from the others', () => {
    const a = line('A', 300)
    const b = { ...line('B', 300), anchors: [{ x: 500, y: 300 }, { x: 400, y: 420 }] }
    expect(placeLabels([a, b], viewport).get('B')?.anchor).toBe(1)
  })

  it('leaves out a label that cannot be drawn in view', () => {
    expect(placeLabels([line('A', 300, [-400, 1500])], viewport).size).toBe(0)
  })
})
