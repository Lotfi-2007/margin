import rough from 'roughjs'
import type { CurveOp, FigOp, LineOp, NodeOp, PathOp } from '@shared/scene/types'
import type { ArrowRoute } from '@shared/scene/layout2d'
import { resolveColor, type Theme } from '../theme/themes'

export interface SketchPath {
  d: string
  stroke: string
  strokeWidth: number
  fill?: string
  fillOpacity?: number
}

const generator = rough.generator()

export const NODE_DEFAULT = { w: 18, h: 10, d: 12 }

/** Stable positive seed per element id so re-renders never jitter. */
export function seedFor(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) % 2147483646 + 1
}

/**
 * One confident pen stroke per line: the doubled outline the library draws by default read as heavy and messy.
 * `preserveVertices` keeps corners where they belong, so boxes close neatly instead of crossing at the corners.
 */
function options(theme: Theme, seed: number, stroke: string, _dashed = false): Parameters<typeof generator.line>[4] {
  return {
    seed,
    stroke,
    strokeWidth: theme.strokeWidth,
    roughness: theme.roughness,
    bowing: theme.bowing,
    disableMultiStroke: true,
    preserveVertices: true
  }
}

/** Arrowheads are drawn almost straight: a crisp head makes the direction obvious even on a wobbly shaft. */
function headOptions(theme: Theme, seed: number, stroke: string, width = theme.strokeWidth): Parameters<typeof generator.line>[4] {
  return { ...options(theme, seed + 7, stroke), strokeWidth: width * 1.05, roughness: Math.min(theme.roughness, 0.35), bowing: 0 }
}

/** Soft fill options (solid tint, or hand-drawn hatching). */
function fillOptions(theme: Theme, fill: string | undefined, hatch = false): Record<string, unknown> {
  if (!fill) return {}
  const color = resolveColor(theme, fill, theme.accent)
  return hatch
    ? { fill: color, fillStyle: 'hachure', hachureGap: 5, fillWeight: theme.strokeWidth * 0.6 }
    : { fill: color, fillStyle: 'solid' }
}

/** Width and height of a node in canvas units. */
export function nodeSize(op: NodeOp): { w: number; h: number } {
  if (op.shape === 'circle') {
    const d = op.w ?? op.h ?? NODE_DEFAULT.d
    return { w: d, h: d }
  }
  return { w: op.w ?? NODE_DEFAULT.w, h: op.h ?? NODE_DEFAULT.h }
}

/** Point on a node's border in the direction of `toward` (canvas units). */
export function edgePoint(op: NodeOp, toward: { x: number; y: number }): { x: number; y: number } {
  const { w, h } = nodeSize(op)
  const dx = toward.x - op.x, dy = toward.y - op.y
  if (dx === 0 && dy === 0) return { x: op.x, y: op.y }
  const round = op.shape === 'circle' || op.shape === 'ellipse'
  let t: number
  if (round) {
    const a = w / 2, b = h / 2
    t = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b))
  } else {
    const tx = dx === 0 ? Infinity : w / 2 / Math.abs(dx)
    const ty = dy === 0 ? Infinity : h / 2 / Math.abs(dy)
    t = Math.min(tx, ty)
  }
  return { x: op.x + dx * t, y: op.y + dy * t }
}

/** Hand-drawn SVG paths for a node or line. `scale` is pixels per canvas unit. */
export function shapePaths(op: NodeOp | LineOp, theme: Theme, seed: number, scale: number): SketchPath[] {
  const stroke = resolveColor(theme, op.color, theme.ink)
  const o = { ...options(theme, seed, stroke, op.op === 'line' && op.dashed), ...(op.op === 'node' ? fillOptions(theme, op.fill) : {}) }
  let drawable
  if (op.op === 'line') {
    drawable = generator.line(op.x1 * scale, op.y1 * scale, op.x2 * scale, op.y2 * scale, o)
  } else {

    const { w, h } = nodeSize(op)
    const cx = op.x * scale, cy = op.y * scale, pw = w * scale, ph = h * scale
    const l = cx - pw / 2, t = cy - ph / 2, r = cx + pw / 2, b = cy + ph / 2
    const drawables: ReturnType<typeof generator.line>[] = []
    switch (op.shape ?? 'box') {
      case 'text':
        return []
      case 'circle':
        drawables.push(generator.circle(cx, cy, pw, o))
        break
      case 'ellipse':
        drawables.push(generator.ellipse(cx, cy, pw, ph, o))
        break
      case 'diamond':
        drawables.push(generator.polygon([[cx, t], [r, cy], [cx, b], [l, cy]], o))
        break
      case 'pill': {
        const k = ph / 2
        drawables.push(generator.path(`M${l + k} ${t} L${r - k} ${t} A${k} ${k} 0 0 1 ${r - k} ${b} L${l + k} ${b} A${k} ${k} 0 0 1 ${l + k} ${t} Z`, o))
        break
      }
      case 'rounded': {
        const k = Math.min(pw, ph) * 0.22
        drawables.push(generator.path(
          `M${l + k} ${t} L${r - k} ${t} Q${r} ${t} ${r} ${t + k} L${r} ${b - k} Q${r} ${b} ${r - k} ${b} L${l + k} ${b} Q${l} ${b} ${l} ${b - k} L${l} ${t + k} Q${l} ${t} ${l + k} ${t} Z`,
          o
        ))
        break
      }
      case 'hexagon': {
        const q = pw * 0.2
        drawables.push(generator.polygon([[l + q, t], [r - q, t], [r, cy], [r - q, b], [l + q, b], [l, cy]], o))
        break
      }
      case 'triangle':
        drawables.push(generator.polygon([[cx, t], [r, b], [l, b]], o))
        break
      case 'parallelogram': {
        const s = pw * 0.14
        drawables.push(generator.polygon([[l + s, t], [r, t], [r - s, b], [l, b]], o))
        break
      }
      case 'cylinder': {
        const e = Math.min(ph * 0.16, pw * 0.25)
        drawables.push(generator.ellipse(cx, t + e, pw, e * 2, o))
        drawables.push(generator.path(`M${l} ${t + e} L${l} ${b - e} A${pw / 2} ${e} 0 0 0 ${r} ${b - e} L${r} ${t + e}`, o))
        break
      }
      case 'cloud': {
        const n = 9
        const pts: string[] = []
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * Math.PI * 2
          const x = cx + Math.cos(a) * pw * 0.42, y = cy + Math.sin(a) * ph * 0.36
          if (i === 0) pts.push(`M${x} ${y}`)
          else {
            const m = ((i - 0.5) / n) * Math.PI * 2
            pts.push(`Q${cx + Math.cos(m) * pw * 0.62} ${cy + Math.sin(m) * ph * 0.58} ${x} ${y}`)
          }
        }
        drawables.push(generator.path(pts.join(' ') + ' Z', o))
        break
      }
      case 'document': {
        const d = ph * 0.12
        drawables.push(generator.path(`M${l} ${t} L${r} ${t} L${r} ${b - d} Q${cx + pw / 4} ${b - d * 2.6} ${cx} ${b - d} T${l} ${b - d} Z`, o))
        break
      }
      case 'star': {
        const pts: [number, number][] = []
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5
          const k = i % 2 === 0 ? 1 : 0.45
          pts.push([cx + Math.cos(a) * (pw / 2) * k, cy + Math.sin(a) * (ph / 2) * k])
        }
        drawables.push(generator.polygon(pts, o))
        break
      }
      case 'person': {
        // Stick figure in the top part of the box; the label sits underneath (see Scene2D).
        const fh = Math.min(ph * 0.62, pw * 1.2)
        const top = t + 1
        const head = fh * 0.26
        const neck = top + head
        const hip = top + fh * 0.66
        drawables.push(generator.circle(cx, top + head / 2, head, o))
        drawables.push(generator.line(cx, neck, cx, hip, o))
        drawables.push(generator.line(cx - fh * 0.28, top + fh * 0.4, cx + fh * 0.28, top + fh * 0.4, o))
        drawables.push(generator.line(cx, hip, cx - fh * 0.22, top + fh, o))
        drawables.push(generator.line(cx, hip, cx + fh * 0.22, top + fh, o))
        break
      }
      default:
        drawables.push(generator.rectangle(l, t, pw, ph, o))
    }
    // Node tints stay soft so the label keeps its contrast.
    return drawables.flatMap(toSketch).map((p) => (p.fill ? { ...p, fillOpacity: 0.22 } : p))
  }
  return toSketch(drawable!)
}

/** Hand-drawn illustration shape (canvas units × scale) with an optional solid or hatched fill. */
export function figPaths(f: FigOp, theme: Theme, seed: number, scale: number): SketchPath[] {
  const o = { ...options(theme, seed, resolveColor(theme, f.color, theme.ink), f.dashed), ...fillOptions(theme, f.fill, f.hatch) }
  const x = f.x * scale, y = f.y * scale, w = f.w * scale, h = f.h * scale
  let d
  switch (f.kind) {
    case 'circle':
      d = generator.circle(x, y, Math.max(w, 1), o)
      break
    case 'ellipse':
      d = generator.ellipse(x, y, Math.max(w, 1), Math.max(h, 1), o)
      break
    case 'rect': {
      const k = Math.min((f.round ?? 0) * scale, w / 2, h / 2)
      d = k > 0
        ? generator.path(
            `M${x + k} ${y} L${x + w - k} ${y} Q${x + w} ${y} ${x + w} ${y + k} L${x + w} ${y + h - k} Q${x + w} ${y + h} ${x + w - k} ${y + h} L${x + k} ${y + h} Q${x} ${y + h} ${x} ${y + h - k} L${x} ${y + k} Q${x} ${y} ${x + k} ${y} Z`,
            o
          )
        : generator.rectangle(x, y, w, h, o)
      break
    }
    case 'poly':
      d = generator.polygon((f.points ?? []).map(([px, py]) => [px * scale, py * scale] as [number, number]), o)
      break
  }
  return toSketch(d)
}

function toSketch(d: ReturnType<typeof generator.line>): SketchPath[] {
  return generator.toPaths(d).map((p) => ({
    d: p.d,
    stroke: p.stroke,
    strokeWidth: p.strokeWidth,
    fill: p.fill && p.fill !== 'none' ? p.fill : undefined
  }))
}

/** Hand-drawn paths for a routed arrow (canvas units × scale): line, curve or elbow, with heads per `op.head`. */
export function routePaths(route: Pick<ArrowRoute, 'op' | 'kind' | 'points'>, theme: Theme, seed: number, scale: number): SketchPath[] {
  const stroke = resolveColor(theme, route.op.color, theme.ink)
  const width = theme.strokeWidth * (route.op.thick ? 1.8 : 1)
  const o = { ...options(theme, seed, stroke, route.op.dashed), strokeWidth: width }
  const p = route.points.map((q) => ({ x: q.x * scale, y: q.y * scale }))
  const first = p[0], last = p[p.length - 1]
  let shaft
  let endFrom = p[p.length - 2] ?? first
  let startTo = p[1] ?? last
  if (route.kind === 'quad') {
    shaft = generator.path(`M${first.x} ${first.y} Q${p[1].x} ${p[1].y} ${last.x} ${last.y}`, o)
    endFrom = p[1]
    startTo = p[1]
  } else if (route.kind === 'elbow' && p.length > 2) {
    shaft = generator.linearPath(p.map((q) => [q.x, q.y] as [number, number]), o)
  } else {
    shaft = generator.line(first.x, first.y, last.x, last.y, o)
  }
  const head = route.op.head ?? (route.op.both ? 'both' : 'end')
  const out = toSketch(shaft)
  const size = 11 * (route.op.thick ? 1.3 : 1)
  const ho = headOptions(theme, seed, stroke, width)
  if (head !== 'none') out.push(...toSketch(generator.linearPath(arrowHead(endFrom, last, size), ho)))
  if (head === 'both') out.push(...toSketch(generator.linearPath(arrowHead(startTo, first, size), ho)))
  return out
}

function arrowHead(from: { x: number; y: number }, tip: { x: number; y: number }, s: number): [number, number][] {
  const a = Math.atan2(tip.y - from.y, tip.x - from.x)
  return [
    [tip.x - s * Math.cos(a - 0.42), tip.y - s * Math.sin(a - 0.42)],
    [tip.x, tip.y],
    [tip.x - s * Math.cos(a + 0.42), tip.y - s * Math.sin(a + 0.42)]
  ]
}

/** Free quadratic curve (canvas units × scale), optionally with an arrowhead at the end. */
export function curvePaths(c: CurveOp, theme: Theme, seed: number, scale: number): SketchPath[] {
  const o = options(theme, seed, resolveColor(theme, c.color, theme.ink), c.dashed)
  const a = { x: c.x1 * scale, y: c.y1 * scale }, k = { x: c.cx * scale, y: c.cy * scale }, b = { x: c.x2 * scale, y: c.y2 * scale }
  const out = toSketch(generator.path(`M${a.x} ${a.y} Q${k.x} ${k.y} ${b.x} ${b.y}`, o))
  if (c.arrow) out.push(...toSketch(generator.linearPath(arrowHead(k, b, 11), headOptions(theme, seed, resolveColor(theme, c.color, theme.ink)))))
  return out
}

/** Free-form path op (already validated to contain only path commands and numbers). */
export function pathOpPaths(p: PathOp, theme: Theme, seed: number, scale: number): SketchPath[] {
  const d = p.d.replace(/-?\d*\.?\d+(e-?\d+)?/gi, (n) => String(Number(n) * scale))
  const o = {
    ...options(theme, seed, resolveColor(theme, p.color, theme.ink)),
    ...(p.fill ? { fill: resolveColor(theme, p.fill, theme.accent), fillStyle: 'hachure', hachureGap: 6 } : {})
  }
  return toSketch(generator.path(d, o))
}

/** Dashed rounded container behind grouped nodes. */
export function groupPaths(rect: { x: number; y: number; w: number; h: number }, color: string | undefined, theme: Theme, seed: number, scale: number): SketchPath[] {
  const o = { ...options(theme, seed, resolveColor(theme, color, theme.inkSoft), true), strokeWidth: theme.strokeWidth * 0.9 }
  const l = rect.x * scale, t = rect.y * scale, r = (rect.x + rect.w) * scale, b = (rect.y + rect.h) * scale
  const k = Math.min(r - l, b - t) * 0.08
  return toSketch(generator.path(
    `M${l + k} ${t} L${r - k} ${t} Q${r} ${t} ${r} ${t + k} L${r} ${b - k} Q${r} ${b} ${r - k} ${b} L${l + k} ${b} Q${l} ${b} ${l} ${b - k} L${l} ${t + k} Q${l} ${t} ${l + k} ${t} Z`,
    o
  ))
}

/** Hand-drawn arrow between two pixel points with an optional curve (-1..1). */
export function arrowPaths(
  from: { x: number; y: number },
  to: { x: number; y: number },
  opts: { curve?: number; both?: boolean; color?: string },
  theme: Theme,
  seed: number
): SketchPath[] {
  const stroke = resolveColor(theme, opts.color, theme.ink)
  const o = options(theme, seed, stroke)
  const dx = to.x - from.x, dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const curve = Math.max(-1, Math.min(1, opts.curve ?? 0))
  const mx = (from.x + to.x) / 2 - (dy / len) * curve * len * 0.3
  const my = (from.y + to.y) / 2 + (dx / len) * curve * len * 0.3
  const shaft = curve === 0
    ? generator.line(from.x, from.y, to.x, to.y, o)
    : generator.path(`M${from.x} ${from.y} Q${mx} ${my} ${to.x} ${to.y}`, o)
  const heads = [head(curve === 0 ? from : { x: mx, y: my }, to)]
  if (opts.both) heads.push(head(curve === 0 ? to : { x: mx, y: my }, from))
  const drawables = [shaft, ...heads.map((pts) => generator.linearPath(pts, o))]
  return drawables.flatMap((dr) =>
    generator.toPaths(dr).map((p) => ({ d: p.d, stroke: p.stroke, strokeWidth: p.strokeWidth }))
  )
}

function head(from: { x: number; y: number }, tip: { x: number; y: number }): [number, number][] {
  const a = Math.atan2(tip.y - from.y, tip.x - from.x)
  const s = 9
  return [
    [tip.x - s * Math.cos(a - 0.45), tip.y - s * Math.sin(a - 0.45)],
    [tip.x, tip.y],
    [tip.x - s * Math.cos(a + 0.45), tip.y - s * Math.sin(a + 0.45)]
  ]
}
