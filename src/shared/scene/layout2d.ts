import type { ArrowOp, CurveOp, FigOp, GroupOp, IconOp, LineOp, NodeOp, PathOp, SceneOp, TextOp } from './types'

export interface Pt {
  x: number
  y: number
}

/** Top-left based rectangle in canvas units. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface LayoutMetrics {
  /** Node label font size in canvas units. */
  font: number
  /** Average character width as a fraction of the font size. */
  charEm: number
}

export interface NodeBox {
  op: NodeOp
  cx: number
  cy: number
  w: number
  h: number
  lines: string[]
}

export interface ArrowRoute {
  op: ArrowOp
  /** line: [a, b] · quad: [a, control, b] · elbow: [a, …corners, b] */
  kind: 'line' | 'quad' | 'elbow'
  points: Pt[]
  label?: { cx: number; cy: number; lines: string[]; rect: Rect }
}

export interface TextBox {
  op: TextOp
  cx: number
  cy: number
  lines: string[]
  rect: Rect
}

export interface IconBox {
  op: IconOp
  cx: number
  cy: number
  size: number
  rect: Rect
}

export interface Layout2D {
  nodes: NodeBox[]
  byId: Map<string, NodeBox>
  arrows: ArrowRoute[]
  texts: TextBox[]
  icons: IconBox[]
  groups: { op: GroupOp; rect: Rect }[]
  lines: LineOp[]
  curves: CurveOp[]
  paths: PathOp[]
  /** Free illustration shapes and paths, in the order they were written (later ones on top). */
  drawings: (PathOp | FigOp)[]
  bounds: Rect
}

const DEFAULT_W = 18
const DEFAULT_H = 10
const NODE_GAP = 3
const PAD = 1.6
const LINE_H = 1.18
const LABEL_SCALE = 0.85
const TEXT_SCALE_DEFAULT = 4.2
/** How much bigger than its text each shape must be so the text sits fully inside the outline. */
const ROOM: Partial<Record<string, number>> = {
  circle: 1.45, ellipse: 1.42, cloud: 1.5, hexagon: 1.3, diamond: 1.75, triangle: 2.1, star: 2.5, document: 1.12, cylinder: 1.1
}

export function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
}

function inflate(r: Rect, d: number): Rect {
  return { x: r.x - d, y: r.y - d, w: r.w + d * 2, h: r.h + d * 2 }
}

function centered(cx: number, cy: number, w: number, h: number): Rect {
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

/** Splits on explicit line breaks, then wraps words to roughly `maxChars` per line. */
export function wrapLabel(text: string, maxChars: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    const words = para.trim().split(/\s+/).filter(Boolean)
    let cur = ''
    for (const w of words) {
      if (cur && (cur + ' ' + w).length > maxChars) {
        out.push(cur)
        cur = w
      } else cur = cur ? `${cur} ${w}` : w
    }
    out.push(cur)
  }
  return out.filter((l, i) => l || i < out.length - 1).slice(0, 6)
}

function textSize(lines: string[], font: number, charEm: number): { w: number; h: number } {
  const longest = Math.max(1, ...lines.map((l) => l.length))
  return { w: longest * font * charEm, h: Math.max(1, lines.length) * font * LINE_H }
}

function sizeNode(op: NodeOp, m: LayoutMetrics): NodeBox {
  const baseW = op.w ?? (op.shape === 'circle' ? 12 : DEFAULT_W)
  const charW = m.font * m.charEm
  const maxChars = Math.max(8, Math.floor(Math.max(baseW - PAD * 2, 24 * charW) / charW))
  const lines = wrapLabel(op.label, maxChars)
  const t = textSize(lines, m.font, m.charEm)
  // Some shapes only fit text in their middle, so they need extra room.
  const k = ROOM[op.shape ?? 'box'] ?? 1
  let w = Math.max(baseW, t.w * k + PAD * 2)
  let h = Math.max(op.h ?? (op.shape === 'circle' ? baseW : DEFAULT_H), t.h * k + PAD * 2)
  if (op.shape === 'circle') w = h = Math.max(w, h)
  if (op.shape === 'star') {
    // A star only holds text in its small middle: wrap tight and keep it round, never a flat spiky smear.
    const tight = wrapLabel(op.label, 12)
    const ts = textSize(tight, m.font, m.charEm)
    const d = Math.max(op.w ?? 0, ts.w * 2.3, ts.h * 3) + PAD * 2
    return { op, cx: op.x, cy: op.y, w: d, h: d * 0.95, lines: tight }
  }
  if (op.shape === 'person') h = Math.max(h, 14)
  if (op.shape === 'text') {
    w = t.w + 1
    h = t.h + 1
  }
  return { op, cx: op.x, cy: op.y, w, h, lines }
}

/** Places nodes in order; a node that overlaps an earlier one is pushed away, earlier ones never move. */
function separate(nodes: NodeBox[]): void {
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i]
    for (let iter = 0; iter < 60; iter++) {
      let moved = false
      for (let j = 0; j < i; j++) {
        const o = nodes[j]
        const dx = n.cx - o.cx
        const dy = n.cy - o.cy
        const ox = (n.w + o.w) / 2 + NODE_GAP - Math.abs(dx)
        const oy = (n.h + o.h) / 2 + NODE_GAP - Math.abs(dy)
        if (ox <= 0 || oy <= 0) continue
        if (ox * (n.h + o.h) < oy * (n.w + o.w)) n.cx += (dx >= 0 ? 1 : -1) * ox
        else n.cy += (dy >= 0 ? 1 : -1) * oy
        moved = true
      }
      if (!moved) break
    }
  }
}

function nodeRect(n: NodeBox): Rect {
  return centered(n.cx, n.cy, n.w, n.h)
}

/** Point on a node's border in the direction of `toward`. */
export function borderPoint(n: NodeBox, toward: Pt): Pt {
  const dx = toward.x - n.cx
  const dy = toward.y - n.cy
  if (dx === 0 && dy === 0) return { x: n.cx, y: n.cy }
  const round = n.op.shape === 'circle' || n.op.shape === 'ellipse' || n.op.shape === 'cloud'
  let t: number
  if (round) {
    const a = n.w / 2, b = n.h / 2
    t = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b))
  } else {
    const tx = dx === 0 ? Infinity : n.w / 2 / Math.abs(dx)
    const ty = dy === 0 ? Infinity : n.h / 2 / Math.abs(dy)
    t = Math.min(tx, ty)
  }
  return { x: n.cx + dx * t, y: n.cy + dy * t }
}

function quadAt(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const u = 1 - t
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y }
}

/** Evenly spaced points along a route (excluding the very ends). */
export function sampleRoute(r: Pick<ArrowRoute, 'kind' | 'points'>, n = 24): Pt[] {
  const p = r.points
  const out: Pt[] = []
  if (r.kind === 'quad') {
    for (let i = 1; i < n; i++) out.push(quadAt(p[0], p[1], p[2], i / n))
    return out
  }
  const segs = p.length - 1
  for (let s = 0; s < segs; s++) {
    const per = Math.max(2, Math.round(n / segs))
    for (let i = s === 0 ? 1 : 0; i < per; i++) {
      const t = i / per
      out.push({ x: p[s].x + (p[s + 1].x - p[s].x) * t, y: p[s].y + (p[s + 1].y - p[s].y) * t })
    }
  }
  return out
}

function pointIn(p: Pt, r: Rect): boolean {
  return p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h
}

function hits(route: Pick<ArrowRoute, 'kind' | 'points'>, obstacles: Rect[]): number {
  let n = 0
  for (const p of sampleRoute(route, 32)) if (obstacles.some((r) => pointIn(p, r))) n++
  return n
}

function routeArrow(op: ArrowOp, a: NodeBox, b: NodeBox, obstacles: Rect[]): ArrowRoute {
  const ca = { x: a.cx, y: a.cy }, cb = { x: b.cx, y: b.cy }
  const candidates: Pick<ArrowRoute, 'kind' | 'points'>[] = []

  const quad = (c: number): Pick<ArrowRoute, 'kind' | 'points'> => {
    const dx = cb.x - ca.x, dy = cb.y - ca.y
    const len = Math.hypot(dx, dy) || 1
    const mid = { x: (ca.x + cb.x) / 2 - (dy / len) * c * len * 0.5, y: (ca.y + cb.y) / 2 + (dx / len) * c * len * 0.5 }
    return { kind: 'quad', points: [borderPoint(a, mid), mid, borderPoint(b, mid)] }
  }
  const elbow = (horizontalFirst: boolean): Pick<ArrowRoute, 'kind' | 'points'> => {
    // Level with each other: a straight side-to-side (or top-to-bottom) run, so it never cuts through a box.
    const overlapY = Math.min(a.cy + a.h / 2, b.cy + b.h / 2) - Math.max(a.cy - a.h / 2, b.cy - b.h / 2)
    const overlapX = Math.min(a.cx + a.w / 2, b.cx + b.w / 2) - Math.max(a.cx - a.w / 2, b.cx - b.w / 2)
    if (overlapY > 2) {
      const y = (Math.max(a.cy - a.h / 2, b.cy - b.h / 2) + Math.min(a.cy + a.h / 2, b.cy + b.h / 2)) / 2
      const dir = Math.sign(cb.x - ca.x || 1)
      return { kind: 'elbow', points: [{ x: ca.x + (dir * a.w) / 2, y }, { x: cb.x - (dir * b.w) / 2, y }] }
    }
    if (overlapX > 2) {
      const x = (Math.max(a.cx - a.w / 2, b.cx - b.w / 2) + Math.min(a.cx + a.w / 2, b.cx + b.w / 2)) / 2
      const dir = Math.sign(cb.y - ca.y || 1)
      return { kind: 'elbow', points: [{ x, y: ca.y + (dir * a.h) / 2 }, { x, y: cb.y - (dir * b.h) / 2 }] }
    }
    const corner = horizontalFirst ? { x: cb.x, y: ca.y } : { x: ca.x, y: cb.y }
    const start = horizontalFirst
      ? { x: ca.x + Math.sign(cb.x - ca.x || 1) * (a.w / 2), y: ca.y }
      : { x: ca.x, y: ca.y + Math.sign(cb.y - ca.y || 1) * (a.h / 2) }
    const end = horizontalFirst
      ? { x: cb.x, y: cb.y - Math.sign(cb.y - ca.y || 1) * (b.h / 2) }
      : { x: cb.x - Math.sign(cb.x - ca.x || 1) * (b.w / 2), y: cb.y }
    if (start.x === end.x || start.y === end.y) return { kind: 'elbow', points: [start, end] }
    return { kind: 'elbow', points: [start, corner, end] }
  }
  const straight: Pick<ArrowRoute, 'kind' | 'points'> = { kind: 'line', points: [borderPoint(a, cb), borderPoint(b, ca)] }

  // Around everything in between: out of a's top/bottom, along a free channel, into b's top/bottom.
  const detour = (above: boolean): Pick<ArrowRoute, 'kind' | 'points'> => {
    const x1 = Math.min(a.cx, b.cx), x2 = Math.max(a.cx, b.cx)
    const between = obstacles.filter((r) => r.x < x2 && r.x + r.w > x1)
    const edgeA = above ? a.cy - a.h / 2 : a.cy + a.h / 2
    const edgeB = above ? b.cy - b.h / 2 : b.cy + b.h / 2
    const y = above
      ? Math.min(edgeA, edgeB, ...between.map((r) => r.y)) - 3
      : Math.max(edgeA, edgeB, ...between.map((r) => r.y + r.h)) + 3
    return { kind: 'elbow', points: [{ x: a.cx, y: edgeA }, { x: a.cx, y }, { x: b.cx, y }, { x: b.cx, y: edgeB }] }
  }

  if (op.route === 'elbow') candidates.push(elbow(true), elbow(false))
  else if (op.route === 'curve' || op.curve) candidates.push(quad(op.curve ?? 0.35))
  else candidates.push(straight)
  for (const c of [0.35, -0.35, 0.6, -0.6, 0.9, -0.9, 1.25, -1.25]) candidates.push(quad(c))
  if (op.route !== 'elbow') candidates.push(elbow(true), elbow(false))
  candidates.push(detour(true), detour(false))

  let best = candidates[0]
  let bestHits = Infinity
  for (const c of candidates) {
    const h = hits(c, obstacles)
    if (h === 0) {
      best = c
      bestHits = 0
      break
    }
    if (h < bestHits) {
      best = c
      bestHits = h
    }
  }
  return { op, ...best }
}

/** Finds a spot near (cx, cy) for a w×h box that doesn't touch any obstacle. */
function freeSpot(cx: number, cy: number, w: number, h: number, obstacles: Rect[], gap = 1): Pt {
  const fits = (x: number, y: number): boolean => !obstacles.some((o) => rectsOverlap(centered(x, y, w, h), o, gap))
  if (fits(cx, cy)) return { x: cx, y: cy }
  for (let r = 2; r <= 60; r += 2) {
    const steps = Math.max(8, Math.round(r * 1.5))
    for (let i = 0; i < steps; i++) {
      // Start straight below, then sweep around, so notes tend to drop under what they'd have covered.
      const ang = Math.PI / 2 + (i / steps) * Math.PI * 2
      const x = cx + Math.cos(ang) * r * 1.6
      const y = cy + Math.sin(ang) * r
      if (fits(x, y)) return { x, y }
    }
  }
  return { x: cx, y: cy }
}

function union(rects: Rect[]): Rect {
  const x1 = Math.min(...rects.map((r) => r.x))
  const y1 = Math.min(...rects.map((r) => r.y))
  const x2 = Math.max(...rects.map((r) => r.x + r.w))
  const y2 = Math.max(...rects.map((r) => r.y + r.h))
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

/** Bounding box of an illustration shape. */
export function figRect(f: FigOp): Rect {
  if (f.kind === 'poly' && f.points?.length) {
    const xs = f.points.map((p) => p[0]), ys = f.points.map((p) => p[1])
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  }
  if (f.kind === 'rect') return { x: f.x, y: f.y, w: f.w, h: f.h }
  return centered(f.x, f.y, f.w, f.h)
}

function pathPoints(d: string): Pt[] {
  const nums = d.match(/-?\d*\.?\d+(e-?\d+)?/gi)?.map(Number) ?? []
  const pts: Pt[] = []
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] })
  return pts
}

/**
 * Turns the model's rough scene into a tidy drawing: boxes sized to their text and pushed apart,
 * arrows routed around boxes, labels and notes moved into free space, and the content bounds.
 */
export function layout2d(ops: SceneOp[], m: LayoutMetrics): Layout2D {
  const nodes: NodeBox[] = []
  const byId = new Map<string, NodeBox>()
  const arrowOps: ArrowOp[] = []
  const textOps: TextOp[] = []
  const iconOps: IconOp[] = []
  const groups: { op: GroupOp; rect: Rect }[] = []
  const lines: LineOp[] = []
  const curves: CurveOp[] = []
  const paths: PathOp[] = []
  const drawings: (PathOp | FigOp)[] = []

  for (const op of ops) {
    switch (op.op) {
      case 'node': {
        const existing = byId.get(op.id)
        const box = sizeNode(op, m)
        if (existing) nodes[nodes.indexOf(existing)] = box
        else nodes.push(box)
        byId.set(op.id, box)
        break
      }
      case 'arrow': arrowOps.push(op); break
      case 'text': textOps.push(op); break
      case 'icon': iconOps.push(op); break
      case 'group': groups.push({ op, rect: { x: op.x, y: op.y, w: op.w, h: op.h } }); break
      case 'line': lines.push(op); break
      case 'curve': curves.push(op); break
      case 'path': paths.push(op); drawings.push(op); break
      case 'fig': drawings.push(op); break
    }
  }

  separate(nodes)
  const nodeRects = nodes.map(nodeRect)

  // Grow groups so they still contain the nodes that started inside them.
  for (const g of groups) {
    const members = nodes.filter((n) => n.op.x >= g.op.x && n.op.x <= g.op.x + g.op.w && n.op.y >= g.op.y && n.op.y <= g.op.y + g.op.h)
    if (members.length) g.rect = inflate(union([g.rect, ...members.map((n) => inflate(nodeRect(n), 2))]), 0)
  }

  const labelFont = m.font * LABEL_SCALE
  // Free lines and curves, so arrow labels don't land on top of them.
  const strokeRects: Rect[] = [
    ...lines.flatMap((l) => [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => centered(l.x1 + (l.x2 - l.x1) * t, l.y1 + (l.y2 - l.y1) * t, 1.5, 1.5))),
    ...curves.flatMap((c) => [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => {
      const p = quadAt({ x: c.x1, y: c.y1 }, { x: c.cx, y: c.cy }, { x: c.x2, y: c.y2 }, t)
      return centered(p.x, p.y, 1.5, 1.5)
    }))
  ]
  const taken: Rect[] = []
  const arrows: ArrowRoute[] = []
  for (const op of arrowOps) {
    const a = byId.get(op.from), b = byId.get(op.to)
    if (!a || !b || a === b) continue
    const obstacles = nodes.filter((n) => n !== a && n !== b).map((n) => inflate(nodeRect(n), 1.2))
    const route = routeArrow(op, a, b, obstacles)
    if (op.label) {
      const lines = wrapLabel(op.label, 16)
      const sz = textSize(lines, labelFont, m.charEm)
      const w = sz.w + 1, h = sz.h + 0.6
      const samples = sampleRoute(route, 20)
      const blocked = [...nodeRects, ...taken, ...strokeRects]
      let placed: Pt | null = null
      for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
        const p = samples[Math.min(samples.length - 1, Math.max(0, Math.round(t * (samples.length - 1))))]
        const q = samples[Math.min(samples.length - 1, Math.round(t * (samples.length - 1)) + 1)] ?? p
        const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
        const nx = -(q.y - p.y) / len, ny = (q.x - p.x) / len
        const off = Math.abs(nx) > Math.abs(ny) ? w / 2 + 1 : h / 2 + 0.8
        for (const s of [1, -1]) {
          const c = { x: p.x + nx * off * s, y: p.y + ny * off * s }
          if (!blocked.some((r) => rectsOverlap(centered(c.x, c.y, w, h), r, 0.4))) {
            placed = c
            break
          }
        }
        if (placed) break
      }
      if (!placed) {
        const mid = samples[Math.floor(samples.length / 2)] ?? { x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 }
        placed = freeSpot(mid.x, mid.y, w, h, blocked, 0.4)
      }
      const rect = centered(placed.x, placed.y, w, h)
      taken.push(rect)
      route.label = { cx: placed.x, cy: placed.y, lines, rect }
    }
    arrows.push(route)
  }

  const icons: IconBox[] = []
  for (const op of iconOps) {
    const size = op.size ?? 8
    const spot = freeSpot(op.x, op.y, size, size, [...nodeRects, ...taken, ...icons.map((i) => i.rect)], 0.6)
    const rect = centered(spot.x, spot.y, size, size)
    icons.push({ op, cx: spot.x, cy: spot.y, size, rect })
  }

  const texts: TextBox[] = []
  for (const op of textOps) {
    const font = (op.size ?? TEXT_SCALE_DEFAULT) * (m.font / TEXT_SCALE_DEFAULT) * 1.05
    const lines = wrapLabel(op.text, 42)
    const sz = textSize(lines, font, m.charEm)
    const w = sz.w + 1, h = sz.h + 0.6
    const spot = freeSpot(op.x, op.y, w, h, [...nodeRects, ...taken, ...icons.map((i) => i.rect), ...texts.map((t) => t.rect)], 0.8)
    texts.push({ op, cx: spot.x, cy: spot.y, lines, rect: centered(spot.x, spot.y, w, h) })
  }

  const all: Rect[] = [
    ...nodeRects,
    ...taken,
    ...icons.map((i) => i.rect),
    ...texts.map((t) => t.rect),
    ...groups.map((g) => inflate(g.rect, 2)),
    ...arrows.flatMap((r) => sampleRoute(r, 12).map((p) => centered(p.x, p.y, 0.5, 0.5))),
    ...lines.flatMap((l) => [centered(l.x1, l.y1, 0.5, 0.5), centered(l.x2, l.y2, 0.5, 0.5)]),
    ...curves.flatMap((c) =>
      [0, 0.25, 0.5, 0.75, 1].map((t) => {
        const p = quadAt({ x: c.x1, y: c.y1 }, { x: c.cx, y: c.cy }, { x: c.x2, y: c.y2 }, t)
        return centered(p.x, p.y, 0.5, 0.5)
      })
    ),
    ...paths.flatMap((p) => pathPoints(p.d).map((q) => centered(q.x, q.y, 0.5, 0.5))),
    ...drawings.filter((d): d is FigOp => d.op === 'fig').map(figRect)
  ]
  const bounds = all.length ? inflate(union(all), 4) : { x: 0, y: 0, w: 100, h: 75 }
  return { nodes, byId, arrows, texts, icons, groups, lines, curves, paths, drawings, bounds }
}
