import type { MarkOp } from '@shared/scene/types'
import type { Theme } from '../theme/themes'
import { arrowPaths, seedFor, type SketchPath } from './roughPaths'

const MIN = 24
const LABEL_GAP = 12

type Box = { x: number; y: number; w: number; h: number }

/** Normalized (0-1000) mark rectangle → overlay pixels, with a minimum visible size. */
export function markGeometry(m: MarkOp, width: number, height: number): Box {
  let x = (m.x / 1000) * width
  let y = (m.y / 1000) * height
  let w = (m.w / 1000) * width
  let h = (m.h / 1000) * height
  if (w < MIN) {
    x -= (MIN - w) / 2
    w = MIN
  }
  if (h < MIN) {
    y -= (MIN - h) / 2
    h = MIN
  }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
}

/** Bounding box of what is actually drawn: a circle encloses the target's corners with room to spare. */
export function markOutline(m: MarkOp, width: number, height: number): Box {
  const g = markGeometry(m, width, height)
  const cx = g.x + g.w / 2, cy = g.y + g.h / 2
  switch (m.kind) {
    case 'circle': {
      const rx = (g.w / 2) * 1.22 + 14
      const ry = (g.h / 2) * 1.5 + 14
      return { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 }
    }
    case 'box':
      return { x: g.x - 10, y: g.y - 8, w: g.w + 20, h: g.h + 16 }
    case 'underline':
      return { x: g.x - 4, y: g.y, w: g.w + 8, h: g.h + 10 }
    case 'badge':
      return { x: cx - 16, y: cy - 16, w: 32, h: 32 }
    default:
      return { x: g.x - 6, y: g.y - 6, w: g.w + 12, h: g.h + 12 }
  }
}

/** Where a mark's handwritten label goes: clear of the outline (above, or below near the top edge). */
export function labelAnchor(m: MarkOp, width: number, height: number, fontSize: number): { x: number; y: number } {
  if (m.kind === 'arrow') {
    // At the arrow's tail, so the words lead the eye to what it points at instead of covering it.
    const g = markGeometry(m, width, height)
    const tx = g.x + g.w / 2
    const fx = tx > 160 ? tx - 110 : tx + 110
    const fy = g.y - 90
    return { x: Math.max(8, Math.min(width - 160, fx - 50)), y: Math.max(fontSize, fy - fontSize) }
  }
  const o = markOutline(m, width, height)
  const above = o.y - LABEL_GAP - fontSize / 2
  const y = above - fontSize / 2 < 4 ? o.y + o.h + LABEL_GAP + fontSize / 2 : above
  const x = Math.max(8, Math.min(width - 160, o.x + o.w * 0.55))
  return { x, y: Math.min(height - fontSize, y) }
}

/** Deterministic wobble so marks look hand-drawn but never jitter between renders. */
function wobble(seed: number, i: number): number {
  return Math.sin(seed * 0.013 + i * 2.39) * 0.5 + Math.sin(seed * 0.007 + i * 5.17) * 0.5
}

/** Smooth closed-ish curve through points as one path (Catmull-Rom → cubic Béziers). */
function smooth(pts: [number, number][]): string {
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`
  }
  return d
}

/** Hand-drawn highlight for a screen mark: one confident stroke in the theme's highlight color. */
export function markPaths(m: MarkOp, theme: Theme, width: number, height: number): SketchPath[] {
  const g = markGeometry(m, width, height)
  const o = markOutline(m, width, height)
  const seed = seedFor(`${m.kind}${m.x},${m.y}`)
  const stroke = theme.highlight
  const strokeWidth = 3.4
  const one = (d: string, fill?: string): SketchPath => ({ d, stroke, strokeWidth, fill })

  switch (m.kind) {
    case 'circle': {
      // Start a little past the top-left, go once around and overshoot, like a quick pen loop.
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2, rx = o.w / 2, ry = o.h / 2
      const start = -Math.PI * 0.62
      const steps = 26
      const pts: [number, number][] = []
      for (let i = 0; i <= steps; i++) {
        const a = start + (i / steps) * (Math.PI * 2 + 0.42)
        const k = 1 + wobble(seed, i) * 0.035 + (i / steps) * 0.04
        pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k])
      }
      return [one(smooth(pts))]
    }
    case 'box': {
      const j = (i: number): number => wobble(seed, i) * 2.2
      const { x, y, w, h } = o
      const pts: [number, number][] = [
        [x + j(1), y + j(2)], [x + w * 0.5, y + j(3)], [x + w + j(4), y + j(5)], [x + w + j(6), y + h * 0.5],
        [x + w + j(7), y + h + j(8)], [x + w * 0.5, y + h + j(9)], [x + j(10), y + h + j(11)], [x + j(12), y + h * 0.5],
        [x + j(13) + 4, y + j(14) - 2]
      ]
      return [one(smooth(pts))]
    }
    case 'underline': {
      const y = g.y + g.h + 6
      return [one(`M${g.x - 4} ${y + wobble(seed, 1) * 2} Q${g.x + g.w / 2} ${y + 4} ${g.x + g.w + 4} ${y + wobble(seed, 2) * 2}`)]
    }
    case 'badge': {
      const cx = g.x + g.w / 2, cy = g.y + g.h / 2
      return [one(`M${cx - 15} ${cy} a15 15 0 1 0 30 0 a15 15 0 1 0 -30 0`, stroke)]
    }
    case 'arrow': {
      const tx = g.x + g.w / 2, ty = g.y
      const fromLeft = tx > 160
      const from = { x: fromLeft ? tx - 110 : tx + 110, y: ty - 90 }
      const to = { x: fromLeft ? tx - 10 : tx + 10, y: ty - 8 }
      return arrowPaths(from, to, { curve: fromLeft ? 0.25 : -0.25, color: stroke }, { ...theme, strokeWidth, roughness: 0.6 }, seed)
    }
    case 'note':
      return []
  }
}
