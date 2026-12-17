import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PartOp } from '@shared/scene/types'
import { resolveColor, type Theme } from '../theme/themes'

/**
 * Margin's figure engine: parts are drawn as an isometric technical drawing, flat four-tone faces with thin ink
 * outlines on paper, in the theme's colors and the app's accent. The look follows the Anatomy skill's figures
 * (github.com/wheresryan22/anatomy, MIT); the code and the scene language are Margin's own.
 */

const MIN = 0.02
const EPS = 0.004

function pos(n: number): number {
  return Number.isFinite(n) && n > MIN ? n : MIN
}

// ---------------------------------------------------------------------------------------------------------------
// Tones: every color of a figure comes from the theme's paper and ink plus the accent.

export type RGB = [number, number, number]

const scratch = new THREE.Color()

/** A CSS color as sRGB 0..1 numbers (alpha is dropped). */
export function rgb(css: string): RGB {
  const m = /^rgba?\(([^)]+)\)$/.exec(css.trim())
  if (m) {
    const [r, g, b] = m[1].split(',').map((v) => parseFloat(v) / 255)
    return [r, g, b]
  }
  const out = { r: 0, g: 0, b: 0 }
  try {
    scratch.set(css).getRGB(out, THREE.SRGBColorSpace)
  } catch {
    return [0.5, 0.5, 0.5]
  }
  return [out.r, out.g, out.b]
}

export function mix(a: RGB, b: RGB, k: number): RGB {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

export function cssOf(c: RGB): string {
  return `rgb(${c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(',')})`
}

export interface Tones {
  paper: RGB
  ink: RGB
  accent: RGB
  /** The color of an unpainted part: a little brighter than the paper. */
  surface: RGB
  /** Silhouettes. */
  line: RGB
  /** Inner edges and fine detail. */
  crease: RGB
  dark: boolean
}

/** The figure palette for a theme and the app accent (falls back to the theme's own accent). */
export function figureTones(theme: Theme, accent?: string): Tones {
  const paper = rgb(theme.paper)
  const ink = rgb(theme.ink)
  const dark = 0.2126 * paper[0] + 0.7152 * paper[1] + 0.0722 * paper[2] < 0.5
  return {
    paper,
    ink,
    accent: rgb(accent?.trim() || theme.accent),
    surface: dark ? mix(paper, ink, 0.16) : mix(paper, [1, 1, 1], 0.7),
    line: mix(ink, paper, dark ? 0.2 : 0.32),
    crease: mix(ink, paper, dark ? 0.45 : 0.56),
    dark
  }
}

/** Four flat tones of one color: lit top, light side, shaded side, underside. */
function ramp(t: Tones, c: RGB, flat = false): RGB[] {
  const k = flat ? 0.35 : 1
  return t.dark
    ? [mix(c, t.ink, 0.14 * k), c, mix(c, t.paper, 0.3 * k), mix(c, t.paper, 0.52 * k)]
    : [c, mix(c, t.ink, 0.065 * k), mix(c, t.ink, 0.135 * k), mix(c, t.ink, 0.22 * k)]
}

// ---------------------------------------------------------------------------------------------------------------
// Materials.

/** Per-part animation values shared by all of the part's materials. */
export interface PartUniforms {
  /** 0..1: how much of the part's line work has been inked. */
  uReveal: { value: number }
  /** 0..1: how far its faces have faded in. */
  uFill: { value: number }
  /** 0..1: lit up in the accent color (act … glow, or hovered). */
  uGlow: { value: number }
  /** 1 normally; low while another part is isolated, so this one fades to a ghost. */
  uGhost: { value: number }
}

/**
 * Shared by every silhouette: the drawing-buffer size and the line width in device pixels. Scene3D keeps them in
 * sync with the canvas, so outlines stay the same thickness at any zoom or window size.
 */
export const outlineUniforms = { uRes: { value: new THREE.Vector2(800, 600) }, uWidth: { value: 2 } }

const v3 = (c: RGB): THREE.Vector3 => new THREE.Vector3(c[0], c[1], c[2])

const FILL_VERTEX = `
varying vec3 vN;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
// The light is fixed in the world (above, from the viewer's left), and faces fall into four flat tones.
const FILL_FRAGMENT = `
uniform vec3 uTones[4];
uniform vec3 uAccent;
uniform float uFill;
uniform float uGlow;
uniform float uOpacity;
uniform float uGhost;
varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  float d = dot(n, vec3(-0.169, 0.845, 0.507));
  vec3 c = d > 0.72 ? uTones[0] : d > 0.2 ? uTones[1] : d > -0.35 ? uTones[2] : uTones[3];
  c = mix(c, mix(uAccent, c, 0.2), uGlow);
  gl_FragColor = vec4(c, uOpacity * uFill * uGhost);
}`

function fillMaterial(tones: Tones, color: RGB, u: PartUniforms, opacity = 1, flat = false, glow = true): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTones: { value: ramp(tones, color, flat).map(v3) },
      uAccent: { value: v3(tones.accent) },
      uFill: u.uFill,
      uGlow: glow ? u.uGlow : { value: 0 },
      uOpacity: { value: opacity },
      uGhost: u.uGhost
    },
    vertexShader: FILL_VERTEX,
    fragmentShader: FILL_FRAGMENT,
    transparent: true,
    depthWrite: opacity >= 1,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  })
  m.userData.solid = opacity >= 1
  return m
}

const HULL_VERTEX = `
uniform vec2 uRes;
uniform float uWidth;
void main() {
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec2 dir = (projectionMatrix * vec4(normalMatrix * normal, 0.0)).xy;
  float len = length(dir);
  if (len > 1e-5) clip.xy += dir / len * uWidth * clip.w * 2.0 / uRes;
  gl_Position = clip;
}`
const HULL_FRAGMENT = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uFill;
uniform float uGhost;
void main() { gl_FragColor = vec4(uColor, uOpacity * uFill * uGhost); }`

function hullMaterial(tones: Tones, u: PartUniforms, opacity: number): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { uRes: outlineUniforms.uRes, uWidth: outlineUniforms.uWidth, uColor: { value: v3(tones.line) }, uOpacity: { value: opacity }, uFill: u.uFill, uGhost: u.uGhost },
    vertexShader: HULL_VERTEX,
    fragmentShader: HULL_FRAGMENT,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: opacity >= 1
  })
  m.userData.solid = opacity >= 1
  return m
}

const LINE_VERTEX = `
attribute float aAt;
varying float vAt;
void main() {
  vAt = aAt;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
// Each segment carries where it falls in the drawing order, so the pen appears to ink the part stroke by stroke.
const LINE_FRAGMENT = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uReveal;
uniform float uGhost;
varying float vAt;
void main() {
  if (vAt > uReveal) discard;
  gl_FragColor = vec4(uColor, uOpacity * uGhost);
}`

function lineMaterial(color: RGB, u: PartUniforms, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: v3(color) }, uOpacity: { value: opacity }, uReveal: u.uReveal, uGhost: u.uGhost },
    vertexShader: LINE_VERTEX,
    fragmentShader: LINE_FRAGMENT,
    transparent: opacity < 1
  })
}

/** Line segments (x,y,z pairs) ordered from the bottom of the part up, each drawn from one end to the other. */
function strokes(pts: ArrayLike<number>): THREE.BufferGeometry {
  const n = Math.floor(pts.length / 6)
  const order = Array.from({ length: n }, (_, i) => i)
  const key = (i: number): number => pts[i * 6 + 1] + pts[i * 6 + 4] + 0.35 * (pts[i * 6] + pts[i * 6 + 3]) - 0.2 * (pts[i * 6 + 2] + pts[i * 6 + 5])
  order.sort((a, b) => key(a) - key(b))
  const at = new Float32Array(n * 2)
  order.forEach((seg, rank) => {
    at[seg * 2] = rank / n
    at[seg * 2 + 1] = (rank + 1) / n
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(pts as ArrayLike<number>), 3))
  g.setAttribute('aAt', new THREE.BufferAttribute(at, 1))
  return g
}

/** The same shape with corners welded and normals averaged, so the pushed-out outline never splits at an edge. */
function hullGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const bare = new THREE.BufferGeometry()
  bare.setAttribute('position', geometry.getAttribute('position'))
  if (geometry.index) bare.setIndex(geometry.index)
  const welded = mergeVertices(bare, 1e-4)
  welded.computeVertexNormals()
  return welded
}

// ---------------------------------------------------------------------------------------------------------------
// The pen: what every part is drawn with.

type Look = 'base' | 'soft' | 'deep' | 'face' | 'accent'
type LineLook = 'crease' | 'line' | 'accent'

class Pen {
  readonly group = new THREE.Group()
  readonly u: PartUniforms = { uReveal: { value: 0 }, uFill: { value: 0 }, uGlow: { value: 0 }, uGhost: { value: 1 } }
  readonly base: RGB
  private readonly opacity: number
  private readonly flat: boolean

  constructor(readonly tones: Tones, readonly op: PartOp, theme: Theme) {
    const mat = op.mat ?? (op.kind === 'wheel' ? 'rubber' : 'matte')
    const t = tones
    const named = op.color === 'accent' ? t.accent : op.color === 'ink' ? t.ink : op.color ? rgb(resolveColor(theme, op.color, cssOf(t.surface))) : null
    // Materials are drawn, not rendered: metal is a cooler gray, rubber is near ink, glass is a see-through accent tint.
    this.base = named
      ?? (mat === 'metal' ? mix(t.surface, t.ink, t.dark ? -0.12 : 0.13)
        : mat === 'rubber' ? mix(t.ink, t.paper, t.dark ? 0.55 : 0.2)
          : mat === 'glass' ? mix(t.surface, t.accent, 0.1)
            : mat === 'glow' ? t.accent
              : t.surface)
    // Glass is a faint even tint, so what is inside reads clearly through it.
    this.opacity = mat === 'glass' ? (named ? 0.4 : 0.26) : 1
    this.flat = mat === 'glow' || mat === 'glass'
    this.group.userData.u = this.u
    this.group.userData.part = true
  }

  color(look: Look): RGB {
    const t = this.tones
    switch (look) {
      case 'soft': return mix(this.base, t.ink, t.dark ? -0.1 : 0.1)
      case 'deep': return mix(t.ink, t.paper, t.dark ? 0.55 : 0.22)
      case 'face': return t.dark ? mix(t.surface, t.ink, 0.12) : mix(t.surface, [1, 1, 1], 0.6)
      case 'accent': return t.accent
      default: return this.base
    }
  }

  /** A shaded solid with a silhouette and crease lines. `edges: false` for smooth tubes (silhouette only). */
  solid(geometry: THREE.BufferGeometry, look: Look = 'base', o: { into?: THREE.Object3D; edges?: boolean; silhouette?: boolean; double?: boolean } = {}): THREE.Mesh {
    const into = o.into ?? this.group
    const plain = look === 'base'
    const material = fillMaterial(this.tones, this.color(look), this.u, plain ? this.opacity : 1, plain && this.flat, look !== 'accent')
    if (o.double) material.side = THREE.DoubleSide
    const mesh = new THREE.Mesh(geometry, material)
    mesh.userData.fill = true
    into.add(mesh)
    // Glass has no pushed-out silhouette (its dark back faces would show through the pane): finer creases instead,
    // which also trace its rounded corners.
    const glass = plain && this.opacity < 1
    const lineOpacity = 1
    if (o.silhouette !== false && !glass) {
      const hull = new THREE.Mesh(hullGeometry(geometry), hullMaterial(this.tones, this.u, lineOpacity))
      hull.userData.hull = true
      into.add(hull)
    }
    if (o.edges !== false || glass) into.add(new THREE.LineSegments(strokes(new THREE.EdgesGeometry(geometry, glass ? 14 : 30).getAttribute('position').array), lineMaterial(glass ? this.tones.line : this.tones.crease, this.u, lineOpacity)))
    return mesh
  }

  /** Fine detail drawn on a surface: ticks, slots, seams, knurling. */
  lines(pts: number[], look: LineLook = 'crease', into: THREE.Object3D = this.group): void {
    if (pts.length < 6) return
    into.add(new THREE.LineSegments(strokes(pts), lineMaterial(this.tones[look], this.u, 1)))
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry helpers.

function roundedRect(w: number, d: number, r: number): THREE.Shape {
  const x = w / 2, y = d / 2
  const k = Math.max(0.001, Math.min(r, x - 0.001, y - 0.001))
  const s = new THREE.Shape()
  s.moveTo(-x + k, -y)
  s.lineTo(x - k, -y)
  s.absarc(x - k, -y + k, k, -Math.PI / 2, 0, false)
  s.lineTo(x, y - k)
  s.absarc(x - k, y - k, k, 0, Math.PI / 2, false)
  s.lineTo(-x + k, y)
  s.absarc(-x + k, y - k, k, Math.PI / 2, Math.PI, false)
  s.lineTo(-x, -y + k)
  s.absarc(-x + k, -y + k, k, Math.PI, Math.PI * 1.5, false)
  return s
}

/** A flat outline (x, z) extruded `h` upward and centered on y. */
function slab(shape: THREE.Shape, h: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 6 })
  g.rotateX(-Math.PI / 2)
  g.translate(0, -h / 2, 0)
  return g
}

/** The closed outline of a shape as line segments lying flat at height y. */
function loopAt(shape: THREE.Shape, y: number): number[] {
  const p = shape.getPoints(6)
  const out: number[] = []
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length]
    if (a.distanceToSquared(b) < 1e-10) continue
    out.push(a.x, y, -a.y, b.x, y, -b.y)
  }
  return out
}

function cyl(r: number, h: number, seg = 32): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, h, seg)
}

/** A slotted screw head sitting on a surface at (x, y, z). */
function screwHead(pen: Pen, x: number, y: number, z: number, r: number, into?: THREE.Object3D): void {
  const h = r * 0.45
  pen.solid(cyl(r, h, 14).translate(x, y + h / 2, z), 'soft', { into })
  const k = r * 0.55
  pen.lines([x - k, y + h + EPS, z - k, x + k, y + h + EPS, z + k], 'crease', into)
}

function wedgeGeometry(sx: number, sy: number, sz: number): THREE.BufferGeometry {
  // A ramp: tall at -x, sloping down to +x (windshields, roofs, noses). Centered like a box.
  const s = new THREE.Shape()
  s.moveTo(-sx / 2, -sy / 2)
  s.lineTo(sx / 2, -sy / 2)
  s.lineTo(-sx / 2, sy / 2)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: sz, bevelEnabled: false })
  g.translate(0, 0, -sz / 2)
  return g
}

function profileGeometry(points: [number, number][], depth: number, round: number): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
  const bevel = Math.max(0, Math.min(round, depth / 3))
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(MIN, depth - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 16
  })
  // Centered on z so a body's sides are symmetric about its position.
  g.translate(0, 0, -(depth - bevel * 2) / 2)
  return g
}

/** Arc in degrees → [start, length] radians, centered on +z (the side facing the viewer). */
function arcSpan(arc: number | undefined): [number, number] {
  if (!arc) return [0, Math.PI * 2]
  const len = (arc * Math.PI) / 180
  return [-len / 2, len]
}

function latheGeometry(points: [number, number][], arc?: number): THREE.BufferGeometry {
  const [start, len] = arcSpan(arc)
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), 40, start, len)
}

function tubeGeometry(outer: number, height: number, inner: number, arc?: number): THREE.BufferGeometry {
  const ro = outer / 2
  const ri = inner > MIN && inner < outer ? inner / 2 : ro * 0.7
  const h = height / 2
  const [start, len] = arcSpan(arc)
  return new THREE.LatheGeometry(
    [new THREE.Vector2(ri, -h), new THREE.Vector2(ro, -h), new THREE.Vector2(ro, h), new THREE.Vector2(ri, h), new THREE.Vector2(ri, -h)],
    40,
    start,
    len
  )
}

function wheelTire(diameter: number, width: number): THREE.BufferGeometry {
  // A tire with rounded shoulders, axle along z.
  const ro = diameter / 2
  const ri = ro * 0.62
  const w = width / 2
  const k = Math.min(w, (ro - ri) / 2) * 0.8
  const pts: THREE.Vector2[] = [new THREE.Vector2(ri, -w)]
  pts.push(new THREE.Vector2(ro - k, -w))
  for (let i = 1; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2)
    pts.push(new THREE.Vector2(ro - k + Math.sin(a) * k, -w + k - Math.cos(a) * k))
  }
  pts.push(new THREE.Vector2(ro, w - k))
  for (let i = 1; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2)
    pts.push(new THREE.Vector2(ro - k + Math.cos(a) * k, w - k + Math.sin(a) * k))
  }
  pts.push(new THREE.Vector2(ri, w))
  pts.push(new THREE.Vector2(ri, -w))
  const g = new THREE.LatheGeometry(pts, 40)
  g.rotateX(Math.PI / 2)
  return g
}

/** A round tube along straight runs joined by rounded bends. */
function routeGeometry(points: THREE.Vector3[], radius: number): THREE.BufferGeometry {
  const path = new THREE.CurvePath<THREE.Vector3>()
  let from = points[0].clone()
  for (let i = 1; i < points.length; i++) {
    const p = points[i]
    const next = points[i + 1]
    if (!next) {
      path.add(new THREE.LineCurve3(from, p.clone()))
      break
    }
    // Cut the corner: stop short of it, bend through it, and carry on from the other side.
    const cut = Math.min(radius * 3, p.distanceTo(from) / 2, p.distanceTo(next) / 2)
    const a = p.clone().add(from.clone().sub(p).setLength(cut))
    const b = p.clone().add(next.clone().sub(p).setLength(cut))
    path.add(new THREE.LineCurve3(from, a))
    path.add(new THREE.QuadraticBezierCurve3(a, p.clone(), b))
    from = b
  }
  return new THREE.TubeGeometry(path, Math.max(16, points.length * 14), radius, 12, false)
}

class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly radius: number, private readonly height: number, private readonly coils: number) {
    super()
  }

  override getPoint(k: number, target = new THREE.Vector3()): THREE.Vector3 {
    const a = k * this.coils * Math.PI * 2
    return target.set(Math.cos(a) * this.radius, (k - 0.5) * this.height, Math.sin(a) * this.radius)
  }
}

/** A short collar around the end of a tube, facing along `dir`. */
function collar(at: THREE.Vector3, dir: THREE.Vector3, radius: number, length: number): THREE.BufferGeometry {
  const g = cyl(radius, length, 16)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()))
  g.translate(at.x, at.y, at.z)
  return g
}

// ---------------------------------------------------------------------------------------------------------------
// Parts.

function geometryFor(op: PartOp): THREE.BufferGeometry {
  const [sx, sy, sz] = op.size.map(pos)
  switch (op.kind) {
    case 'rounded': {
      const r = Math.min(op.round ?? Math.min(sx, sy, sz) * 0.2, Math.min(sx, sy, sz) / 2 - MIN / 2)
      return new RoundedBoxGeometry(sx, sy, sz, 4, Math.max(MIN / 2, r))
    }
    case 'wedge':
      return wedgeGeometry(sx, sy, sz)
    case 'cylinder': {
      if (!op.arc) return cyl(sx / 2, sy)
      // An open curved shell centered on +z (three measures cylinder angles from +z).
      const [start, len] = arcSpan(op.arc)
      return new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 32, 1, true, start, len)
    }
    case 'cone':
      return new THREE.ConeGeometry(sx / 2, sy, 32)
    case 'sphere':
      return new THREE.SphereGeometry(sx / 2, 32, 20)
    case 'hemisphere':
      return new THREE.SphereGeometry(sx / 2, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2)
    case 'torus': {
      const tube = Math.min(sy / 2, sx / 4)
      return new THREE.TorusGeometry(pos(sx / 2 - tube), pos(tube), 16, 40)
    }
    case 'capsule':
      return new THREE.CapsuleGeometry(sx / 2, Math.max(0, sy - sx), 8, 20)
    case 'tube':
      return tubeGeometry(sx, sy, op.size[2], op.arc)
    case 'profile':
      return op.points && op.points.length >= 3 ? profileGeometry(op.points, sz, op.round ?? 0.06) : new THREE.BoxGeometry(sx, sy, sz)
    case 'lathe':
      return op.points && op.points.length >= 2 ? latheGeometry(op.points, op.arc) : cyl(sx / 2, sy)
    case 'wheel':
      return wheelTire(sx, sy)
    default:
      return new THREE.BoxGeometry(sx, sy, sz)
  }
}

/** The ready-made detailed parts. Each is centered on its own origin like a plain box or cylinder. */
function drawDetailed(pen: Pen, op: PartOp): boolean {
  const [sx, sy, sz] = op.size.map(pos)
  const d = sx
  switch (op.kind) {
    case 'plate': {
      // A base plate: rounded slab, a seam inset from the edge, a screw in each corner, four feet underneath.
      const m = Math.min(sx, sz)
      const i = m * 0.06
      pen.solid(slab(roundedRect(sx, sz, m * 0.09), sy))
      pen.lines(loopAt(roundedRect(sx - i * 2, sz - i * 2, m * 0.09 - i * 0.6), sy / 2 + EPS))
      const fh = Math.max(sy * 0.4, i * 0.8)
      for (const kx of [-1, 1]) {
        for (const kz of [-1, 1]) {
          screwHead(pen, kx * (sx / 2 - i * 2.1), sy / 2, kz * (sz / 2 - i * 2.1), i * 0.5)
          pen.solid(cyl(i * 1.3, fh, 14).translate(kx * (sx / 2 - i * 2.6), -sy / 2 - fh / 2, kz * (sz / 2 - i * 2.6)), 'deep')
        }
      }
      return true
    }
    case 'screw': {
      pen.solid(cyl(d / 2, sy, 16))
      const k = d * 0.3
      pen.lines([-k, sy / 2 + EPS, -k, k, sy / 2 + EPS, k])
      return true
    }
    case 'knob': {
      // A knurled knob with a cap and a pointer mark.
      pen.solid(cyl(d / 2, sy, 28))
      pen.solid(cyl(d * 0.34, sy * 0.14, 24).translate(0, sy * 0.57, 0), 'face')
      const pts: number[] = []
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2
        const x = Math.cos(a) * (d / 2 + EPS), z = Math.sin(a) * (d / 2 + EPS)
        pts.push(x, -sy * 0.36, z, x, sy * 0.36, z)
      }
      pen.lines(pts)
      pen.lines([0, sy * 0.64 + EPS, 0, 0, sy * 0.64 + EPS, d * 0.3], 'accent')
      return true
    }
    case 'dial': {
      // A gauge facing the viewer (+z): bezel, pale face, tick marks, an accent needle on a hub.
      const t = sy
      pen.solid(cyl(d / 2, t, 48).rotateX(Math.PI / 2), 'soft')
      pen.solid(cyl(d * 0.44, t * 0.14, 48).rotateX(Math.PI / 2).translate(0, 0, t / 2 + t * 0.07), 'face')
      const zf = t / 2 + t * 0.14 + EPS
      const ticks: number[] = []
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2
        const r0 = d * (i % 5 === 0 ? 0.33 : 0.37), r1 = d * 0.405
        ticks.push(Math.cos(a) * r0, Math.sin(a) * r0, zf, Math.cos(a) * r1, Math.sin(a) * r1, zf)
      }
      pen.lines(ticks)
      const knurl: number[] = []
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2
        const x = Math.cos(a) * (d / 2 + EPS), y = Math.sin(a) * (d / 2 + EPS)
        knurl.push(x, y, -t * 0.3, x, y, t * 0.3)
      }
      pen.lines(knurl)
      const needle = new THREE.Group()
      needle.position.z = zf
      needle.rotation.z = 0.6
      pen.solid(new THREE.BoxGeometry(d * 0.028, d * 0.4, t * 0.06).translate(0, d * 0.13, t * 0.05), 'accent', { into: needle, edges: false })
      pen.solid(cyl(d * 0.04, t * 0.12, 14).rotateX(Math.PI / 2).translate(0, 0, t * 0.06), 'deep', { into: needle })
      pen.group.add(needle)
      pen.group.userData.needle = needle
      return true
    }
    case 'gear': {
      // A toothed wheel facing the viewer (axle along z).
      const teeth = op.count ?? Math.max(10, Math.min(28, Math.round(d * 12)))
      const rt = d / 2, rr = rt * 0.84
      const s = new THREE.Shape()
      for (let i = 0; i < teeth; i++) {
        const a = (i / teeth) * Math.PI * 2, step = (Math.PI * 2) / teeth
        const pt = (r: number, k: number): [number, number] => [Math.cos(a + step * k) * r, Math.sin(a + step * k) * r]
        if (i === 0) s.moveTo(...pt(rr, 0))
        else s.lineTo(...pt(rr, 0))
        s.lineTo(...pt(rt, 0.14))
        s.lineTo(...pt(rt, 0.42))
        s.lineTo(...pt(rr, 0.56))
      }
      s.closePath()
      const hole = new THREE.Path()
      hole.absarc(0, 0, d * 0.08, 0, Math.PI * 2, true)
      s.holes.push(hole)
      pen.solid(new THREE.ExtrudeGeometry(s, { depth: sy, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -sy / 2))
      pen.solid(cyl(d * 0.17, sy * 1.3, 24).rotateX(Math.PI / 2), 'soft')
      const ring: number[] = []
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2, b = ((i + 1) / 32) * Math.PI * 2
        ring.push(Math.cos(a) * rr * 0.82, Math.sin(a) * rr * 0.82, sy / 2 + EPS, Math.cos(b) * rr * 0.82, Math.sin(b) * rr * 0.82, sy / 2 + EPS)
      }
      pen.lines(ring)
      return true
    }
    case 'spring': {
      // A coil spring standing upright.
      const coils = op.count ?? Math.max(4, Math.min(14, Math.round(sy / (d * 0.32))))
      const wire = d * 0.07
      pen.solid(new THREE.TubeGeometry(new Helix(d / 2 - wire, sy - wire * 2, coils), coils * 22, wire, 8, false), 'soft', { edges: false })
      return true
    }
    case 'ruler': {
      // A graduated scale lying flat, its ticks along the edge nearest the viewer.
      pen.solid(new THREE.BoxGeometry(sx, sy, sz))
      const n = Math.max(10, Math.min(60, Math.round(sx / (sz * 0.22))))
      const pts: number[] = []
      for (let i = 0; i <= n; i++) {
        const x = -sx / 2 + sx * 0.03 + (sx * 0.94 * i) / n
        pts.push(x, sy / 2 + EPS, sz / 2 - sz * 0.08, x, sy / 2 + EPS, sz / 2 - sz * (i % 5 === 0 ? 0.62 : 0.36))
      }
      pen.lines(pts)
      return true
    }
    case 'grille': {
      // A panel with ventilation slots on the face toward the viewer.
      pen.solid(new THREE.BoxGeometry(sx, sy, sz))
      const n = Math.max(3, Math.min(10, Math.round(sy / (sx * 0.11))))
      const pts: number[] = []
      for (let i = 1; i <= n; i++) {
        const y = -sy / 2 + (sy * i) / (n + 1)
        pts.push(-sx * 0.36, y, sz / 2 + EPS, sx * 0.36, y, sz / 2 + EPS)
      }
      pen.lines(pts, 'line')
      return true
    }
    case 'button': {
      // A push button: a collar with a cap.
      pen.solid(cyl(d / 2, sy * 0.35, 28).translate(0, -sy * 0.325, 0), 'soft')
      pen.solid(cyl(d * 0.37, sy * 0.65, 28).translate(0, sy * 0.175, 0))
      return true
    }
    case 'screen': {
      // A display: a bezel with a dark glass face toward the viewer.
      pen.solid(new THREE.BoxGeometry(sx, sy, sz), 'soft')
      pen.solid(new THREE.BoxGeometry(sx * 0.88, sy * 0.82, sz * 0.06).translate(0, 0, sz / 2 + sz * 0.03), op.mat === 'glow' || op.color ? 'base' : 'deep')
      return true
    }
    case 'handle': {
      // A U-shaped grab handle standing on its two ends.
      const r = Math.min(sz, sx, sy) / 2
      const p = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([kx, ky]) => new THREE.Vector3(kx * (sx / 2 - r), ky * (sy / 2) - (ky > 0 ? r : 0), 0))
      pen.solid(routeGeometry(p, r), 'base', { edges: false })
      for (const end of [p[0], p[3]]) pen.solid(collar(end.clone().add(new THREE.Vector3(0, r * 0.4, 0)), new THREE.Vector3(0, 1, 0), r * 1.5, r * 0.8), 'soft')
      return true
    }
    case 'fan': {
      // A rotor: hub and blades in the horizontal plane (axle along y).
      const blades = op.count ?? 3
      pen.solid(cyl(d * 0.09, sy, 20), 'soft')
      const blade = new THREE.Shape()
      blade.absellipse(0, 0, d * 0.2, d * 0.055, 0, Math.PI * 2, false, 0)
      for (let i = 0; i < blades; i++) {
        const th = Math.max(MIN / 2, sy * 0.16)
        const g = new THREE.ExtrudeGeometry(blade, { depth: th, bevelEnabled: false, curveSegments: 10 })
        g.rotateX(-Math.PI / 2).translate(d * 0.28, -th / 2, 0).rotateX(0.24).rotateY((i / blades) * Math.PI * 2)
        pen.solid(g)
      }
      return true
    }
    case 'pipe': {
      if (!op.path || op.path.length < 2) return false
      const p = op.path.map((v) => new THREE.Vector3(...v))
      const r = pos(op.size[0]) / 2
      pen.solid(routeGeometry(p, r), 'base', { edges: false })
      // A collar at each end, so a pipe visibly plugs into what it meets.
      const ends: [THREE.Vector3, THREE.Vector3][] = [[p[0], p[1]], [p[p.length - 1], p[p.length - 2]]]
      for (const [end, toward] of ends) {
        const dir = toward.clone().sub(end)
        pen.solid(collar(end.clone().add(dir.clone().setLength(r * 0.7)), dir, r * 1.45, r * 1.4), 'soft')
      }
      return true
    }
    case 'wheel': {
      // Tire, rim, hub cap, and spokes so a spinning wheel visibly turns.
      pen.solid(wheelTire(d, sy))
      pen.solid(cyl(d * 0.31, sy * 0.82).rotateX(Math.PI / 2), 'face')
      pen.solid(cyl(d * 0.09, sy * 0.95, 20).rotateX(Math.PI / 2), 'soft')
      for (let i = 0; i < 5; i++) {
        pen.solid(new THREE.BoxGeometry(d * 0.05, d * 0.46, sy * 0.2).translate(0, d * 0.16, sy * 0.38).rotateZ((i / 5) * Math.PI * 2), 'soft', { silhouette: false })
      }
      return true
    }
    case 'box':
    case 'rounded': {
      pen.solid(geometryFor(op))
      // A glass housing with rounded corners has no hard edges to ink, so it gets the edges of its box.
      if (op.mat === 'glass' && op.kind === 'rounded') pen.lines([...new THREE.EdgesGeometry(new THREE.BoxGeometry(sx, sy, sz)).getAttribute('position').array], 'line')
      // Wide flat tops get a seam just inside the edge, the way a machined cover or lid has one.
      const m = Math.min(sx, sz)
      if (m >= 0.6 && sy <= Math.max(sx, sz) * 0.6 && !op.mat) {
        const r = op.kind === 'rounded' ? Math.min(op.round ?? Math.min(sx, sy, sz) * 0.2, Math.min(sx, sy, sz) / 2) : 0
        const i = Math.max(r * 1.2, m * 0.07)
        pen.lines(loopAt(roundedRect(sx - i * 2, sz - i * 2, Math.max(0.01, m * 0.03)), sy / 2 + EPS))
      }
      return true
    }
    default:
      return false
  }
}

/** One part of a figure, named by id, at its position (see Scene3D for on= attachment). */
export function buildPart(op: PartOp, theme: Theme, tones: Tones = figureTones(theme)): THREE.Group {
  const pen = new Pen(tones, op, theme)
  // Open shells (arc) are seen from inside too, so a pushed-out back face would cover them: crease lines only.
  if (!drawDetailed(pen, op)) pen.solid(geometryFor(op), 'base', { double: !!op.arc, silhouette: !op.arc })
  const group = pen.group
  group.name = op.id
  group.position.set(...op.pos)
  if (op.rot) group.rotation.set(...op.rot)
  return group
}

const boxTmp = new THREE.Box3()
const matTmp = new THREE.Matrix4()

/**
 * The part's own extent in its local frame (its faces only: not parts attached to it), optionally through
 * `matrix`. Used to seat one part flush on another.
 */
export function ownBox(group: THREE.Object3D, matrix?: THREE.Matrix4): THREE.Box3 {
  const out = new THREE.Box3()
  const visit = (o: THREE.Object3D, m: THREE.Matrix4): void => {
    for (const c of o.children) {
      if (c.userData.part || c.userData.holder) continue
      c.updateMatrix()
      const cm = new THREE.Matrix4().multiplyMatrices(m, c.matrix)
      const mesh = c as THREE.Mesh
      if (mesh.isMesh && mesh.userData.fill) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
        out.union(boxTmp.copy(mesh.geometry.boundingBox!).applyMatrix4(cm))
      }
      visit(c, cm)
    }
  }
  visit(group, matrix ?? matTmp.identity())
  return out
}
