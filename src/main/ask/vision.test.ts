import { describe, expect, it } from 'vitest'
import { drawTags, findIconCandidates, zoomRect } from './vision'

/** A flat gray "screen" with optional dark squares drawn on it. */
function screen(w: number, h: number, squares: { x: number; y: number; s: number }[] = []): Uint8Array {
  const px = new Uint8Array(w * h * 4).fill(200)
  for (const q of squares) {
    for (let y = q.y; y < q.y + q.s; y++) {
      for (let x = q.x; x < q.x + q.s; x++) {
        const j = (y * w + x) * 4
        px[j] = px[j + 1] = px[j + 2] = 30
      }
    }
  }
  return px
}

describe('findIconCandidates', () => {
  it('finds icon-sized things on a flat panel', () => {
    const px = screen(800, 450, [{ x: 100, y: 100, s: 16 }, { x: 400, y: 300, s: 20 }])
    const boxes = findIconCandidates(px, 800, 450)
    expect(boxes.length).toBe(2)
    const near = (b: { x: number; y: number }, x: number, y: number): boolean => Math.abs(b.x - x) <= 3 && Math.abs(b.y - y) <= 3
    expect(boxes.some((b) => near(b, 100, 100))).toBe(true)
    expect(boxes.some((b) => near(b, 400, 300))).toBe(true)
  })

  it('skips things covered by known words or elements, and big panels', () => {
    const px = screen(800, 450, [{ x: 100, y: 100, s: 16 }, { x: 300, y: 50, s: 200 }])
    expect(findIconCandidates(px, 800, 450, [{ x: 95, y: 95, w: 30, h: 30 }])).toEqual([])
  })
})

describe('drawTags', () => {
  it('draws the outline and a filled tag in the given color', () => {
    const w = 200, h = 100
    const px = screen(w, h)
    drawTags(px, w, h, [{ box: { x: 50, y: 50, w: 30, h: 30 }, text: 'i7', color: [255, 120, 0] }])
    const at = (x: number, y: number): number[] => Array.from(px.slice((y * w + x) * 4, (y * w + x) * 4 + 3))
    expect(at(49, 60)).toEqual([0, 120, 255]) // BGRA: the outline's left edge
    expect(at(50, 40)).toEqual([0, 120, 255]) // tag background above the box
  })
})

describe('zoomRect', () => {
  it('pads a small box into a crop that stays inside the image', () => {
    const r = zoomRect({ x: 1580, y: 880, w: 10, h: 10 }, 1600, 900)
    expect(r.x + r.w).toBeLessThanOrEqual(1600)
    expect(r.y + r.h).toBeLessThanOrEqual(900)
    expect(r.x).toBeLessThanOrEqual(1580)
    expect(r.w).toBeGreaterThan(200)
  })
})
