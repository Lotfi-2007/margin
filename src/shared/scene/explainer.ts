import type { CurveOp, EntryOp, ExplainerKind, ExplainerOp, FigOp, LineOp, SceneOp } from './types'
import { wrapLabel, type Rect } from './layout2d'

/** Colors are tokens the renderer resolves for the theme: ink, soft, accent, green, red, tint (accent wash), tint-green, tint-red. */
export interface ExText {
  lines: string[]
  x: number
  y: number
  size: number
  color?: string
  anchor: 'start' | 'middle' | 'end'
  bold?: boolean
}
export interface ExIcon {
  name: string
  cx: number
  cy: number
  size: number
  color?: string
}
export interface ExBadge {
  cx: number
  cy: number
  r: number
  text: string
}
export interface ExplainerLayout {
  kind: ExplainerKind
  figs: FigOp[]
  curves: CurveOp[]
  lines: LineOp[]
  texts: ExText[]
  icons: ExIcon[]
  badges: ExBadge[]
  bounds: Rect
}

interface Metrics {
  /** Label size in canvas units (the sketch's base font). */
  font: number
  /** Average glyph width as a fraction of the font size. */
  charEm: number
}

/** The last explainer in the scene and the entries written after it. */
export function currentExplainer(ops: SceneOp[]): { head: ExplainerOp; entries: EntryOp[] } | null {
  let head: ExplainerOp | null = null
  let entries: EntryOp[] = []
  for (const op of ops) {
    if (op.op === 'explainer') {
      head = op
      entries = []
    } else if (op.op === 'entry' && head) entries.push(op)
  }
  return head ? { head, entries } : null
}

/**
 * Lays out a ready-made explainer: everything placed on a fixed rhythm based on the label size, so it comes out
 * tidy every time and each new entry lands without moving the earlier ones (it draws in as the lines stream).
 */
export function explainerLayout(ops: SceneOp[], m: Metrics): ExplainerLayout | null {
  const cur = currentExplainer(ops)
  if (!cur) return null
  const { head, entries } = cur
  const f = m.font
  const out: ExplainerLayout = { kind: head.kind, figs: [], curves: [], lines: [], texts: [], icons: [], badges: [], bounds: { x: 0, y: 0, w: 1, h: 1 } }
  const tw = (t: string, size: number): number => t.length * size * m.charEm * 1.05
  const text = (t: string, x: number, y: number, size: number, o: Partial<ExText> = {}, wrap = 0): number => {
    const lines = wrap ? wrapLabel(t, wrap) : [t]
    out.texts.push({ lines, x, y, size, anchor: 'start', ...o })
    return lines.length
  }
  const rect = (x: number, y: number, w: number, h: number, o: Partial<FigOp> = {}): void => {
    out.figs.push({ op: 'fig', kind: 'rect', x, y, w, h, round: f * 0.5, ...o })
  }
  const circle = (cx: number, cy: number, r: number, o: Partial<FigOp> = {}): void => {
    out.figs.push({ op: 'fig', kind: 'circle', x: cx, y: cy, w: r * 2, h: r * 2, ...o })
  }
  const arrow = (x1: number, y1: number, x2: number, y2: number, bend = 0, o: Partial<CurveOp> = {}): void => {
    const mx = (x1 + x2) / 2
    const my = (y1 + y2) / 2
    // Bend perpendicular to the line, so arrows look drawn rather than ruled.
    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy) || 1
    out.curves.push({ op: 'curve', x1, y1, cx: mx - (dy / len) * bend, cy: my + (dx / len) * bend, x2, y2, arrow: true, ...o })
  }

  // Title (most layouts), underlined with a loose accent stroke.
  let top = 0
  const title = head.kind === 'compare' ? head.title : head.kind === 'hub' ? undefined : head.title
  if (title) {
    text(title, 0, f * 0.9, f * 1.55, { bold: true, color: 'ink' })
    const w = Math.min(tw(title, f * 1.55), f * 40)
    out.curves.push({ op: 'curve', x1: 0, y1: f * 2, cx: w * 0.5, cy: f * 1.85, x2: w, y2: f * 2.05, color: 'accent' })
    top = f * 3.4
  }
  const n = entries.length

  switch (head.kind) {
    case 'list': {
      entries.forEach((e, i) => {
        const y = top + i * f * 3.7
        rect(0, y, f * 2.8, f * 2.8, { fill: 'tint' })
        if (e.icon) out.icons.push({ name: e.icon, cx: f * 1.4, cy: y + f * 1.4, size: f * 1.9 })
        else out.texts.push({ lines: [String(i + 1)], x: f * 1.4, y: y + f * 1.4, size: f * 1.2, anchor: 'middle', bold: true, color: 'accent' })
        text(e.text, f * 3.8, y + (e.detail ? f * 0.9 : f * 1.4), f * 1.2, { color: 'ink', bold: true })
        if (e.detail) text(e.detail, f * 3.8, y + f * 2.15, f * 0.9, { color: 'soft' })
      })
      break
    }
    case 'steps': {
      const widest = Math.max(0, ...entries.map((e) => Math.min(tw(e.text, f * 1.05), f * 7.5)))
      const sx = Math.max(f * 6.4, widest + f * 1.6)
      const cy = top + f * 2.4
      entries.forEach((e, i) => {
        const cx = f * 1.9 + i * sx
        circle(cx, cy, f * 1.9, { fill: 'paper' })
        if (e.icon) out.icons.push({ name: e.icon, cx, cy, size: f * 2 })
        out.badges.push({ cx: cx + f * 1.45, cy: cy - f * 1.45, r: f * 0.6, text: String(i + 1) })
        const lines = text(e.text, cx, cy + f * 3, f * 1.05, { anchor: 'middle', color: 'ink', bold: true }, 14)
        if (e.detail) text(e.detail, cx, cy + f * 3.2 + lines * f * 1.25, f * 0.85, { anchor: 'middle', color: 'soft' }, 18)
        if (i < n - 1) arrow(cx + f * 2.3, cy, cx + sx - f * 2.3, cy, -f * 0.5)
      })
      break
    }
    case 'compare':
    case 'proscons': {
      const pros = head.kind === 'proscons'
      const left = entries.filter((e) => e.slot === (pros ? 'pro' : 'left'))
      const right = entries.filter((e) => e.slot === (pros ? 'con' : 'right'))
      const long = Math.max(0, ...[...left, ...right].map((e) => tw('• ' + e.text, f)))
      const colW = Math.max(f * 16, Math.min(long + f * 1.6, f * 26))
      const gap = f * 2.4
      const rows = Math.max(left.length, right.length, 1)
      const headH = pros ? f * 2.6 : head.iconA || head.iconB ? f * 5.4 : f * 2.4
      const h = headH + rows * f * 1.9 + f * 1
      const sides: { x: number; label: string; icon?: string; list: EntryOp[]; tone: string }[] = [
        { x: 0, label: pros ? 'Pros' : head.a ?? '', icon: pros ? 'check' : head.iconA, list: left, tone: pros ? 'green' : 'ink' },
        { x: colW + gap, label: pros ? 'Cons' : head.b ?? '', icon: pros ? 'cross' : head.iconB, list: right, tone: pros ? 'red' : 'ink' }
      ]
      if (!pros) out.lines.push({ op: 'line', x1: colW + gap / 2, y1: top, x2: colW + gap / 2, y2: top + h, dashed: true, color: 'soft' })
      for (const s of sides) {
        if (pros) rect(s.x, top, colW, h, { fill: s.tone === 'green' ? 'tint-green' : 'tint-red', color: s.tone })
        if (pros) {
          if (s.icon) out.icons.push({ name: s.icon, cx: s.x + f * 1.4, cy: top + f * 1.4, size: f * 1.5, color: s.tone })
          text(s.label, s.x + f * 2.6, top + f * 1.4, f * 1.3, { bold: true, color: s.tone })
        } else {
          if (s.icon) out.icons.push({ name: s.icon, cx: s.x + colW / 2, cy: top + f * 1.7, size: f * 3 })
          text(s.label, s.x + colW / 2, top + (s.icon ? f * 4.2 : f * 1.2), f * 1.35, { anchor: 'middle', bold: true, color: 'ink' })
        }
        s.list.forEach((e, i) => text((pros ? '' : '• ') + e.text, s.x + f * (pros ? 1.2 : 0.8), top + headH + f * 0.6 + i * f * 1.9, f * 1.12, { color: 'ink' }))
      }
      break
    }
    case 'timeline': {
      const widest = Math.max(0, ...entries.map((e) => Math.min(tw(e.detail ?? '', f * 0.95), f * 9)))
      const sx = Math.max(f * 7, widest + f * 1.4)
      const hasIcons = entries.some((e) => e.icon)
      const ly = top + (hasIcons ? f * 5.4 : f * 2.6)
      if (n > 1) out.lines.push({ op: 'line', x1: 0, y1: ly, x2: (n - 1) * sx + f * 2, y2: ly, color: 'ink' })
      entries.forEach((e, i) => {
        const x = f * 1 + i * sx
        circle(x, ly, f * 0.45, { fill: 'accent', color: 'accent' })
        if (e.icon) out.icons.push({ name: e.icon, cx: x, cy: top + f * 1.4, size: f * 2 })
        text(e.text, x, ly - f * 1.3, f * 1.15, { anchor: 'middle', bold: true, color: 'accent' })
        if (e.detail) text(e.detail, x, ly + f * 1.6, f * 0.95, { anchor: 'middle', color: 'ink' }, 16)
      })
      break
    }
    case 'cycle': {
      const R = Math.max(f * 5.2, n * f * 1.3)
      const cx = R + f * 4
      const cy = top + R + f * 2.6
      const at = (i: number, r: number): [number, number] => {
        const a = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2
        return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
      }
      entries.forEach((e, i) => {
        const [x, y] = at(i, R)
        circle(x, y, f * 1.7, { fill: 'tint' })
        if (e.icon) out.icons.push({ name: e.icon, cx: x, cy: y, size: f * 1.9 })
        const [lx, ly] = at(i, R + f * 3.3)
        const anchor = Math.abs(lx - cx) < f ? 'middle' : lx > cx ? 'start' : 'end'
        text(e.text, lx + (anchor === 'start' ? -f * 0.8 : anchor === 'end' ? f * 0.8 : 0), ly, f * 1.05, { anchor, bold: true, color: 'ink' }, 14)
        if (n > 1) {
          // Arc to the next stage, bowing outward so the loop reads as a circle.
          const step = (Math.PI * 2) / n
          const a0 = -Math.PI / 2 + i * step
          const pad = Math.min(step * 0.3, (f * 2.3) / R)
          const p = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
          const [x1, y1] = p(a0 + pad, R)
          const [x2, y2] = p(a0 + step - pad, R)
          const [qx, qy] = p(a0 + step / 2, R * 1.22)
          out.curves.push({ op: 'curve', x1, y1, cx: qx, cy: qy, x2, y2, arrow: true, color: 'accent' })
        }
      })
      break
    }
    case 'hub': {
      const R = Math.max(f * 8, n * f * 1.45)
      const cx = R + f * 6
      const cy = R + f * 3
      circle(cx, cy, f * 3, { fill: 'tint', color: 'accent' })
      if (head.icon) out.icons.push({ name: head.icon, cx, cy: cy - (head.title ? f * 0.6 : 0), size: f * 2.6 })
      if (head.title) text(head.title, cx, cy + (head.icon ? f * 1.6 : 0), f * (head.icon ? 0.95 : 1.2), { anchor: 'middle', bold: true, color: 'ink' }, 12)
      entries.forEach((e, i) => {
        const a = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2
        const x = cx + Math.cos(a) * R
        const y = cy + Math.sin(a) * R
        out.curves.push({
          op: 'curve',
          x1: cx + Math.cos(a) * f * 3.4,
          y1: cy + Math.sin(a) * f * 3.4,
          cx: cx + Math.cos(a + 0.12) * R * 0.55,
          cy: cy + Math.sin(a + 0.12) * R * 0.55,
          x2: x - Math.cos(a) * f * 2,
          y2: y - Math.sin(a) * f * 2,
          color: 'soft'
        })
        if (e.icon) out.icons.push({ name: e.icon, cx: x, cy: y - f * 0.6, size: f * 2 })
        else circle(x, y - f * 0.6, f * 0.5, { fill: 'accent', color: 'accent' })
        text(e.text, x, y + f * 1.4, f * 1.05, { anchor: 'middle', bold: true, color: 'ink' }, 14)
        if (e.detail) text(e.detail, x, y + f * 2.7, f * 0.85, { anchor: 'middle', color: 'soft' }, 18)
      })
      break
    }
    case 'funnel': {
      const W = f * 26
      const H = f * 2.6
      const shrink = n > 1 ? (W - f * 9) / n : 0
      entries.forEach((e, i) => {
        const y = top + i * (H + f * 0.35)
        const w1 = W - i * shrink
        const w2 = W - (i + 1) * shrink
        const x1 = (W - w1) / 2
        const x2 = (W - w2) / 2
        out.figs.push({ op: 'fig', kind: 'poly', x: 0, y: 0, w: 0, h: 0, points: [[x1, y], [x1 + w1, y], [x2 + w2, y + H], [x2, y + H]], fill: i % 2 ? 'tint' : 'tint-strong' })
        text(e.text, W / 2, y + H / 2, f * 1.05, { anchor: 'middle', bold: true, color: 'ink' })
        if (e.detail) text(e.detail, W + f * 1.2, y + H / 2, f * 0.9, { color: 'soft' })
      })
      break
    }
    case 'quadrant': {
      const S = f * 18
      const x0 = f * 1.5
      const y0 = top + f * 1.2
      rect(x0, y0, S, S, { round: f * 0.6 })
      out.lines.push({ op: 'line', x1: x0 + S / 2, y1: y0, x2: x0 + S / 2, y2: y0 + S, dashed: true, color: 'soft' })
      out.lines.push({ op: 'line', x1: x0, y1: y0 + S / 2, x2: x0 + S, y2: y0 + S / 2, dashed: true, color: 'soft' })
      if (head.a) {
        arrow(x0, y0 + S + f * 1.4, x0 + S, y0 + S + f * 1.4, 0, { color: 'soft' })
        text(head.a, x0 + S, y0 + S + f * 2.7, f * 1.05, { anchor: 'end', color: 'soft' })
      }
      if (head.b) {
        arrow(x0 - f * 1.1, y0 + S, x0 - f * 1.1, y0, 0, { color: 'soft' })
        text(head.b, x0, y0 - f * 0.7, f * 1.05, { color: 'soft' })
      }
      entries.slice(0, 4).forEach((e, i) => {
        const cx = x0 + (i % 2 ? S * 0.75 : S * 0.25)
        const cy = y0 + (i < 2 ? S * 0.25 : S * 0.75)
        if (e.icon) out.icons.push({ name: e.icon, cx, cy: cy - f * 1.6, size: f * 2.2 })
        const lines = text(e.text, cx, cy + (e.icon ? f * 0.7 : 0), f * 1.2, { anchor: 'middle', bold: true, color: 'ink' }, 14)
        if (e.detail) text(e.detail, cx, cy + (e.icon ? f * 0.9 : f * 0.3) + lines * f * 1.4, f * 0.9, { anchor: 'middle', color: 'soft' }, 18)
      })
      break
    }
    case 'stats': {
      const cw = f * 11
      const ch = f * 8
      entries.forEach((e, i) => {
        const x = (i % 4) * (cw + f * 1.2)
        const y = top + Math.floor(i / 4) * (ch + f * 1.2)
        rect(x, y, cw, ch, { fill: 'paper' })
        if (e.icon) out.icons.push({ name: e.icon, cx: x + cw / 2, cy: y + f * 1.6, size: f * 1.8 })
        text(e.text, x + cw / 2, y + (e.icon ? f * 4 : f * 3), f * 2.2, { anchor: 'middle', bold: true, color: 'accent' })
        if (e.detail) text(e.detail, x + cw / 2, y + (e.icon ? f * 6.1 : f * 5.4), f * 0.9, { anchor: 'middle', color: 'ink' }, 20)
      })
      break
    }
  }

  // Bounds over everything, with a little margin.
  let x0 = 0
  let y0 = 0
  let x1 = f * 10
  let y1 = top + f * 2
  const add = (x: number, y: number): void => {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  for (const g of out.figs) {
    if (g.points) g.points.forEach(([px, py]) => add(px, py))
    else if (g.kind === 'circle') {
      add(g.x - g.w / 2, g.y - g.h / 2)
      add(g.x + g.w / 2, g.y + g.h / 2)
    } else {
      add(g.x, g.y)
      add(g.x + g.w, g.y + g.h)
    }
  }
  for (const c of out.curves) {
    add(c.x1, c.y1)
    add(c.x2, c.y2)
    add(c.cx, c.cy)
  }
  for (const l of out.lines) {
    add(l.x1, l.y1)
    add(l.x2, l.y2)
  }
  for (const ic of out.icons) {
    add(ic.cx - ic.size / 2, ic.cy - ic.size / 2)
    add(ic.cx + ic.size / 2, ic.cy + ic.size / 2)
  }
  for (const t of out.texts) {
    const w = Math.max(...t.lines.map((l) => tw(l, t.size)))
    const left = t.anchor === 'start' ? t.x : t.anchor === 'middle' ? t.x - w / 2 : t.x - w
    add(left, t.y - t.size * 0.7)
    add(left + w, t.y + t.size * (0.7 + (t.lines.length - 1) * 1.18))
  }
  const pad = f * 1.2
  out.bounds = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 }
  return out
}
