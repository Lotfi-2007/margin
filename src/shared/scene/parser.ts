import type {
  AnimKind, AttachSide, EntrySlot, ExplainerKind, FigOp, MarkKind, NodeShape, PartKind, PartMaterial, SceneOp, Side, Vec3
} from './types'

const SHAPES: NodeShape[] = [
  'box', 'rounded', 'circle', 'ellipse', 'diamond', 'pill', 'text', 'hexagon', 'triangle',
  'parallelogram', 'cylinder', 'cloud', 'document', 'star', 'person'
]
const SAFE_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/
const PARTS: PartKind[] = [
  'box', 'cylinder', 'sphere', 'cone', 'torus', 'capsule', 'rounded', 'wedge', 'hemisphere', 'tube', 'wheel',
  'plate', 'screw', 'knob', 'dial', 'gear', 'spring', 'ruler', 'grille', 'button', 'screen', 'handle', 'fan'
]
/** Other words models reach for, mapped to the kind that draws them. */
const PART_ALIASES: Record<string, PartKind> = {
  bolt: 'screw', rivet: 'screw', gauge: 'dial', meter: 'dial', clock: 'dial', vent: 'grille', grill: 'grille',
  base: 'plate', baseplate: 'plate', slab: 'plate', display: 'screen', monitor: 'screen', propeller: 'fan',
  rotor: 'fan', prop: 'fan', coil: 'spring', cog: 'gear', scale: 'ruler', cube: 'box', ball: 'sphere',
  disc: 'cylinder', disk: 'cylinder', rod: 'cylinder', ring: 'torus', dome: 'hemisphere', ramp: 'wedge', pill: 'capsule'
}
/** Kinds sized by a diameter and a height, so two size numbers are enough. */
const ROUND_KINDS: PartKind[] = ['cylinder', 'cone', 'sphere', 'hemisphere', 'capsule', 'torus', 'wheel', 'screw', 'knob', 'dial', 'gear', 'spring', 'button', 'fan']
const ATTACH: AttachSide[] = ['top', 'bottom', 'left', 'right', 'front', 'back', 'center', 'inside']
const ATTACH_ALIASES: Record<string, AttachSide> = { above: 'top', up: 'top', below: 'bottom', under: 'bottom', down: 'bottom', centre: 'center', middle: 'center', floor: 'inside', within: 'inside', in: 'inside', side: 'right', rear: 'back' }
const MATERIALS: PartMaterial[] = ['matte', 'metal', 'glass', 'glow', 'rubber']
const MAX_POINTS = 64

/** "x,y x,y ..." → points (at least `min`). */
function parsePoints(s: string, min: number): [number, number][] {
  const pts = s.trim().split(/\s+/).map((p) => {
    const xy = p.split(',')
    if (xy.length !== 2) throw new Bad('bad point')
    return [toNum(xy[0]), toNum(xy[1])] as [number, number]
  })
  if (pts.length < min || pts.length > MAX_POINTS) throw new Bad('bad point count')
  return pts
}
const MARKS: MarkKind[] = ['circle', 'box', 'underline', 'arrow', 'badge', 'note']
const ANIMS: AnimKind[] = ['spin', 'bob', 'pulse']
const SIDES: Side[] = ['left', 'right', 'top', 'bottom']
const ICON_WORD = /^[A-Za-z][\w-]{0,40}$/
export const EXPLAINERS: ExplainerKind[] = ['list', 'steps', 'compare', 'proscons', 'timeline', 'cycle', 'hub', 'funnel', 'quadrant', 'stats']
export const ENTRIES: EntrySlot[] = ['item', 'step', 'left', 'right', 'pro', 'con', 'event', 'stage', 'spoke', 'level', 'cell', 'stat']
const ID = /^[A-Za-z_][\w-]{0,63}$/

type Token = { text: string; quoted: boolean }

class Bad extends Error {}

function tokenize(line: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < line.length) {
    const c = line[i]
    if (c === ' ' || c === '\t') { i++; continue }
    if (c === '#') break
    if (c === '"') {
      let out = ''
      i++
      let closed = false
      while (i < line.length) {
        const ch = line[i]
        if (ch === '\\' && i + 1 < line.length) { out += line[i + 1] === 'n' ? '\n' : line[i + 1]; i += 2; continue }
        if (ch === '"') { closed = true; i++; break }
        out += ch
        i++
      }
      if (!closed) throw new Bad('unterminated string')
      tokens.push({ text: out, quoted: true })
      continue
    }
    let start = i
    let text = ''
    while (i < line.length && line[i] !== ' ' && line[i] !== '\t') {
      // key="value with spaces" stays one token: key=value
      if (line[i] === '"' && line[i - 1] === '=' && i > start) {
        text += line.slice(start, i)
        i++
        let v = ''
        while (i < line.length && line[i] !== '"') {
          if (line[i] === '\\' && i + 1 < line.length) { v += line[i + 1]; i += 2; continue }
          v += line[i++]
        }
        if (i >= line.length) throw new Bad('unterminated string')
        i++
        text += v
        start = i
        continue
      }
      i++
    }
    tokens.push({ text: text + line.slice(start, i), quoted: false })
  }
  return tokens
}

/** Splits trailing tokens into flags (bare words) and key=value options. */
class Args {
  private i = 0
  readonly opts = new Map<string, string>()
  readonly flags = new Set<string>()
  private readonly positional: Token[] = []

  constructor(tokens: Token[]) {
    for (const t of tokens) {
      const eq = t.quoted ? -1 : t.text.indexOf('=')
      if (eq > 0) this.opts.set(t.text.slice(0, eq), t.text.slice(eq + 1))
      else this.positional.push(t)
    }
  }

  /** How many unread positional tokens look like numbers. */
  numbersLeft(): number {
    let n = 0
    for (let k = this.i; k < this.positional.length; k++) {
      if (this.positional[k].quoted || !/^-?\d*\.?\d+(e-?\d+)?$/i.test(this.positional[k].text)) break
      n++
    }
    return n
  }

  private next(): Token {
    const t = this.positional[this.i++]
    if (!t) throw new Bad('missing argument')
    return t
  }

  word(): string {
    const t = this.next()
    if (t.quoted) throw new Bad('expected word')
    return t.text
  }

  id(): string {
    const w = this.word()
    if (!ID.test(w)) throw new Bad('bad id')
    return w
  }

  str(): string {
    const t = this.next()
    if (!t.quoted) throw new Bad('expected string')
    return t.text
  }

  /** True when the next positional token is a quoted string or there is none. */
  peekQuotedOrEnd(): boolean {
    const t = this.positional[this.i]
    return !t || t.quoted
  }

  optStr(): string | undefined {
    const t = this.positional[this.i]
    if (t?.quoted) { this.i++; return t.text }
    return undefined
  }

  num(): number {
    return toNum(this.word())
  }

  oneOf<T extends string>(values: readonly T[]): T {
    const w = this.word() as T
    if (!values.includes(w)) throw new Bad('bad enum')
    return w
  }

  /** Remaining bare words become flags. */
  restFlags(): void {
    while (this.i < this.positional.length) {
      const t = this.positional[this.i++]
      if (!t.quoted) this.flags.add(t.text)
    }
  }

  optNum(key: string): number | undefined {
    const v = this.opts.get(key)
    return v === undefined ? undefined : toNum(v)
  }

  optEnum<T extends string>(key: string, values: readonly T[]): T | undefined {
    const v = this.opts.get(key) as T | undefined
    return v !== undefined && values.includes(v) ? v : undefined
  }

  optVec(key: string): Vec3 | undefined {
    const v = this.opts.get(key)
    if (v === undefined) return undefined
    const parts = v.split(',').map(toNum)
    if (parts.length !== 3) throw new Bad('bad vec')
    return parts as Vec3
  }

  optId(key: string): string | undefined {
    const v = this.opts.get(key)
    return v !== undefined && ID.test(v) ? v : undefined
  }

  optColor(): string | undefined {
    const v = this.opts.get('color')
    return v !== undefined && /^(#[0-9a-fA-F]{3,8}|[a-z]{2,20})$/.test(v) ? v : undefined
  }
}

function toNum(s: string): number {
  if (!/^-?\d*\.?\d+(e-?\d+)?$/i.test(s)) throw new Bad('bad number')
  const n = Number(s)
  if (!Number.isFinite(n)) throw new Bad('bad number')
  return n
}

/** Drops keys whose value is undefined so results compare cleanly. */
function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]
  return o
}

const COLOR = /^(#[0-9a-fA-F]{3,8}|[a-z]{2,20})$/

function optFill(a: Args): string | undefined {
  const v = a.opts.get('fill')
  return v !== undefined && COLOR.test(v) ? v : undefined
}

/** mirror= and ring= options shared by every 3D part verb. */
function copies(a: Args): { mirror?: 'x' | 'y' | 'z'; ring?: number } {
  const ring = a.optNum('ring')
  return { mirror: a.optEnum('mirror', ['x', 'y', 'z'] as const), ring: ring !== undefined && ring >= 2 && ring <= 64 ? Math.round(ring) : undefined }
}

/** on=ID [at=SIDE] [count=N]: the part sits flush on another one. */
function attach(a: Args): { on?: string; at?: AttachSide; count?: number } {
  const on = a.optId('on')
  const raw = a.opts.get('at')?.toLowerCase()
  const at = raw ? (ATTACH.includes(raw as AttachSide) ? (raw as AttachSide) : ATTACH_ALIASES[raw]) : undefined
  const n = a.optNum('count') ?? a.optNum('teeth') ?? a.optNum('coils') ?? a.optNum('blades')
  return { on, at: on ? at : undefined, count: n !== undefined && n >= 2 && n <= 80 ? Math.round(n) : undefined }
}

/** A position, or 0 0 0 when the part is attached with on= and no offset was written. */
function posOrOffset(a: Args): Vec3 {
  if (a.numbersLeft() < 3 && a.opts.has('on')) return [0, 0, 0]
  return [a.num(), a.num(), a.num()]
}

function optArc(a: Args): number | undefined {
  const v = a.optNum('arc')
  return v !== undefined && v > 0 && v < 360 ? v : undefined
}

function fig(a: Args, base: FigOp): FigOp {
  a.restFlags()
  return clean({
    ...base, color: a.optColor(), fill: optFill(a),
    dashed: a.flags.has('dashed') || undefined, hatch: a.flags.has('hatch') || undefined
  })
}

function parseTokens(verb: string, a: Args): SceneOp {
  switch (verb) {
    case 'title':
      return { op: 'title', text: a.str() }
    case 'mode': {
      const mode = a.oneOf(['2d', '3d'] as const)
      return { op: 'mode', mode }
    }
    case 'focus':
      return { op: 'focus', x: a.num(), y: a.num(), w: a.num(), h: a.num() }
    case 'node': {
      const id = a.id()
      const label = a.str()
      const x = a.num()
      const y = a.num()
      return clean({
        op: 'node' as const, id, label, x, y,
        shape: a.optEnum('shape', SHAPES), w: a.optNum('w'), h: a.optNum('h'), color: a.optColor(), fill: optFill(a)
      })
    }
    case 'arrow': {
      const from = a.id()
      const to = a.id()
      const label = a.optStr()
      a.restFlags()
      return clean({
        op: 'arrow' as const, from, to, label,
        dashed: a.flags.has('dashed') || undefined,
        both: a.flags.has('both') || undefined,
        thick: a.flags.has('thick') || undefined,
        curve: a.optNum('curve'),
        route: a.optEnum('route', ['straight', 'curve', 'elbow'] as const),
        head: a.optEnum('head', ['end', 'both', 'none'] as const),
        color: a.optColor()
      })
    }
    case 'curve': {
      const x1 = a.num(), y1 = a.num(), cx = a.num(), cy = a.num(), x2 = a.num(), y2 = a.num()
      a.restFlags()
      return clean({
        op: 'curve' as const, x1, y1, cx, cy, x2, y2,
        arrow: a.flags.has('arrow') || undefined, dashed: a.flags.has('dashed') || undefined, color: a.optColor()
      })
    }
    case 'group': {
      const id = a.id()
      const label = a.str()
      return clean({ op: 'group' as const, id, label, x: a.num(), y: a.num(), w: a.num(), h: a.num(), color: a.optColor() })
    }
    case 'path': {
      const d = a.str()
      if (!SAFE_PATH.test(d) || d.length > 2000) throw new Bad('unsafe path')
      const fill = a.opts.get('fill')
      return clean({ op: 'path' as const, d, color: a.optColor(), fill: fill && /^(#[0-9a-fA-F]{3,8}|[a-z]{2,20})$/.test(fill) ? fill : undefined })
    }
    case 'circle': {
      const x = a.num(), y = a.num(), r = a.num()
      return fig(a, { op: 'fig', kind: 'circle', x, y, w: Math.abs(r) * 2, h: Math.abs(r) * 2 })
    }
    case 'ellipse': {
      const x = a.num(), y = a.num(), rx = a.num(), ry = a.num()
      return fig(a, { op: 'fig', kind: 'ellipse', x, y, w: Math.abs(rx) * 2, h: Math.abs(ry) * 2 })
    }
    case 'rect': {
      const x = a.num(), y = a.num(), w = a.num(), h = a.num()
      return fig(a, { op: 'fig', kind: 'rect', x, y, w: Math.abs(w), h: Math.abs(h), round: a.optNum('r') })
    }
    case 'poly': {
      const points = parsePoints(a.str(), 3)
      return fig(a, { op: 'fig', kind: 'poly', x: 0, y: 0, w: 0, h: 0, points })
    }
    case 'none':
      return { op: 'none' }
    case 'line': {
      const x1 = a.num(), y1 = a.num(), x2 = a.num(), y2 = a.num()
      a.restFlags()
      return clean({
        op: 'line' as const, x1, y1, x2, y2,
        dashed: a.flags.has('dashed') || undefined, color: a.optColor()
      })
    }
    case 'text': {
      const text = a.str()
      const x = a.num(), y = a.num()
      return clean({ op: 'text' as const, text, x, y, size: a.optNum('size'), color: a.optColor() })
    }
    case 'icon': {
      const name = a.word()
      if (!ICON_WORD.test(name)) throw new Bad('bad icon')
      const x = a.num(), y = a.num()
      return clean({ op: 'icon' as const, name, x, y, size: a.optNum('size') })
    }
    case 'list':
    case 'steps':
    case 'compare':
    case 'proscons':
    case 'timeline':
    case 'cycle':
    case 'hub':
    case 'funnel':
    case 'quadrant':
    case 'stats': {
      const kind = verb as ExplainerKind
      // hub [ICON] "Center" · compare "Left" "Right" [left=ICON right=ICON] [title="…"] · quadrant "Title" ["x axis"] ["y axis"]
      const icon = !a.peekQuotedOrEnd() ? a.word() : undefined
      const first = a.optStr()
      const second = a.optStr()
      const third = a.optStr()
      if (kind === 'compare') {
        return clean({ op: 'explainer' as const, kind, a: first, b: second, title: a.opts.get('title') ?? third, iconA: a.opts.get('left'), iconB: a.opts.get('right') })
      }
      if (kind === 'quadrant') return clean({ op: 'explainer' as const, kind, title: first, a: second, b: third })
      return clean({ op: 'explainer' as const, kind, title: first, icon: icon && ICON_WORD.test(icon) ? icon : a.opts.get('icon') })
    }
    case 'item':
    case 'step':
    case 'left':
    case 'right':
    case 'pro':
    case 'con':
    case 'event':
    case 'stage':
    case 'spoke':
    case 'level':
    case 'cell':
    case 'stat': {
      // SLOT [ICON] "text" ["detail"]   (event: "when" "what" · stat: ICON "42%" "of users")
      const icon = !a.peekQuotedOrEnd() ? a.word() : undefined
      const text = a.str()
      const detail = a.optStr()
      return clean({ op: 'entry' as const, slot: verb as EntrySlot, text, detail, icon: icon && ICON_WORD.test(icon) ? icon : a.opts.get('icon') })
    }
    case 'part': {
      const id = a.id()
      const word = a.word().toLowerCase()
      // Round parts only use SX and SY; models often write just those two (5 numbers instead of 6, or 2 with on=).
      const left = a.numbersLeft()
      // A made-up kind ("float", "tank") is still drawn, as the plain solid its numbers describe, rather than dropped.
      const kind = PARTS.includes(word as PartKind) ? (word as PartKind) : PART_ALIASES[word]
        ?? (!/^[a-z][a-z-]*$/.test(word) ? undefined : left === 1 || left === 4 ? 'sphere' : left === 2 || left === 5 ? 'cylinder' : 'rounded')
      if (!kind) throw new Bad('bad part kind')
      const two = ROUND_KINDS.includes(kind) && (left === 5 || left === 2)
      // A sphere may give only its diameter.
      const one = kind === 'sphere' && (left === 1 || left === 4)
      const size: Vec3 = one ? (() => {
        const d = a.num()
        return [d, d, d] as Vec3
      })() : two ? (() => {
        const sx = a.num(), sy = a.num()
        return [sx, sy, sx] as Vec3
      })() : [a.num(), a.num(), a.num()]
      const pos = posOrOffset(a)
      return clean({
        op: 'part' as const, id, kind, size, pos,
        rot: a.optVec('rot'), color: a.optColor(), parent: a.optId('parent'),
        mat: a.optEnum('mat', MATERIALS), round: a.optNum('r'), arc: optArc(a), ...copies(a), ...attach(a)
      })
    }
    case 'pipe': {
      // pipe ID "x,y,z x,y,z ..." DIAMETER: a tube with rounded bends through 3D points.
      const id = a.id()
      // The diameter may come before or after the points.
      const before = a.numbersLeft() ? Math.abs(a.num()) : undefined
      const path = a.str().trim().split(/\s+/).map((p) => {
        const v = p.split(',').map(toNum)
        if (v.length !== 3) throw new Bad('bad point')
        return v as Vec3
      })
      if (path.length < 2 || path.length > 24) throw new Bad('bad point count')
      const d = a.numbersLeft() ? Math.abs(a.num()) : before ?? 0.12
      return clean({
        op: 'part' as const, id, kind: 'pipe' as const, size: [d, d, d] as Vec3, pos: [0, 0, 0] as Vec3, path,
        color: a.optColor(), parent: a.optId('parent'), mat: a.optEnum('mat', MATERIALS)
      })
    }
    case 'shape': {
      // shape ID "x,y x,y ..." DEPTH X Y Z — a side outline extruded along z.
      const id = a.id()
      const points = parsePoints(a.str(), 3)
      const depth = a.num()
      const pos = posOrOffset(a)
      return clean({
        op: 'part' as const, id, kind: 'profile' as const, size: [1, 1, depth] as Vec3, pos, points,
        rot: a.optVec('rot'), color: a.optColor(), parent: a.optId('parent'),
        mat: a.optEnum('mat', MATERIALS), round: a.optNum('r'), ...copies(a), ...attach(a)
      })
    }
    case 'lathe': {
      // lathe ID "r,y r,y ..." X Y Z — an outline spun around the vertical axis.
      const id = a.id()
      const points = parsePoints(a.str(), 2)
      const pos = posOrOffset(a)
      return clean({
        op: 'part' as const, id, kind: 'lathe' as const, size: [1, 1, 1] as Vec3, pos, points,
        rot: a.optVec('rot'), color: a.optColor(), parent: a.optId('parent'), mat: a.optEnum('mat', MATERIALS), arc: optArc(a), ...copies(a), ...attach(a)
      })
    }
    case 'label': {
      const part = a.id()
      const text = a.str()
      return clean({ op: 'label' as const, part, text, side: a.optEnum('side', SIDES) })
    }
    case 'anim': {
      const part = a.id()
      const kind = a.oneOf(ANIMS)
      return clean({
        op: 'anim' as const, part, kind,
        axis: a.optEnum('axis', ['x', 'y', 'z'] as const), speed: a.optNum('speed')
      })
    }
    case 'camera':
      return { op: 'camera', pos: [a.num(), a.num(), a.num()] }
    case 'explode':
      return { op: 'explode' }
    case 'act': {
      const part = a.id()
      const kind = a.oneOf(['slide', 'turn', 'needle', 'glow'] as const)
      return clean({ op: 'act' as const, part, kind, axis: a.optEnum('axis', ['x', 'y', 'z'] as const), by: a.optNum('by'), with: a.optId('with') })
    }
    case 'control': {
      const kind = a.oneOf(['slider', 'button', 'hover', 'loop'] as const)
      return clean({ op: 'control' as const, kind, label: a.optStr()?.slice(0, 40), off: a.optStr()?.slice(0, 40) })
    }
    case 'tweak': {
      // tweak ID slider "Label" MIN MAX [START] [unit=U] · tweak ID toggle "Label" [on]
      const id = a.id()
      const kind = a.oneOf(['slider', 'toggle'] as const)
      const label = a.str().slice(0, 32)
      const unit = a.opts.get('unit')?.slice(0, 8)
      if (kind === 'toggle') {
        a.restFlags()
        return { op: 'tweak', id, kind, label, min: 0, max: 1, value: a.flags.has('on') ? 1 : 0 }
      }
      const min = a.numbersLeft() ? a.num() : 0
      const max = a.numbersLeft() ? a.num() : 1
      if (max === min) throw new Bad('empty range')
      const start = a.numbersLeft() ? a.num() : min
      const value = Math.min(Math.max(start, Math.min(min, max)), Math.max(min, max))
      return clean({ op: 'tweak' as const, id, kind, label, min, max, value, unit })
    }
    case 'readout':
      return { op: 'readout', text: a.str().slice(0, 80) }
    case 'hint':
      return { op: 'hint', text: a.str().slice(0, 80) }
    case 'mark': {
      const kind = a.oneOf(MARKS)
      const on = a.opts.get('on')
      const target = on && /^e\d+$/.test(on) ? Number(on.slice(1)) : undefined
      const icon = on && /^i\d+$/.test(on) ? Number(on.slice(1)) : undefined
      const find = a.opts.get('find')?.trim() || undefined
      const what = a.opts.get('what')?.trim().slice(0, 120) || undefined
      if ((target !== undefined || icon !== undefined || find) && a.peekQuotedOrEnd()) {
        return clean({ op: 'mark' as const, kind, x: 0, y: 0, w: 0, h: 0, target, icon, find, what, text: a.optStr() })
      }
      const x = a.num(), y = a.num(), w = a.num(), h = a.num()
      return clean({ op: 'mark' as const, kind, x, y, w, h, text: a.optStr(), target, icon, find, what })
    }
    case 'chip':
      return { op: 'chip', text: a.str() }
    default:
      throw new Bad('unknown verb')
  }
}

/** Parses one scene line. Returns null for blank, comment, unknown or malformed lines; never throws. */
export function parseLine(line: string): SceneOp | null {
  try {
    // Models often write "part body lathe …" / "part hull shape …"; those are their own verbs: "lathe body …".
    const fixed = line.trim().replace(/^part\s+([A-Za-z_][\w-]*)\s+(lathe|shape|profile|pipe)\s+/i, (_m, id: string, verb: string) => `${verb.toLowerCase() === 'lathe' ? 'lathe' : verb.toLowerCase() === 'pipe' ? 'pipe' : 'shape'} ${id} `)
    const tokens = tokenize(fixed)
    if (tokens.length === 0 || tokens[0].quoted) return null
    const [verb, ...rest] = tokens
    return parseTokens(verb.text.toLowerCase(), new Args(rest))
  } catch {
    return null
  }
}
