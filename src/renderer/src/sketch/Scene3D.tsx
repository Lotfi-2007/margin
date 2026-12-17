import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react'
import * as THREE from 'three'
import type { ActOp, AnimOp, ControlOp, LabelOp, PartOp, SceneOp, TweakOp } from '@shared/scene/types'
import type { Theme } from '../theme/themes'
import { buildPart, cssOf, figureTones, mix, outlineUniforms, ownBox, type PartUniforms, type Tones } from './build3d'

/** How long one part takes to ink in: its lines are drawn first, then its faces fade in behind them. */
const DRAW_MS = 720
const VIEW_MS = 750
/** The isometric home view: from the front right, 30° above. */
const HOME_YAW = Math.PI / 4
const HOME_PITCH = Math.PI / 6
/** The views the Tweaks panel offers. */
const VIEWS = { iso: [HOME_YAW, HOME_PITCH], front: [0, 0.04], side: [Math.PI / 2, 0.04], top: [0, 1.3] } as const
type ViewName = keyof typeof VIEWS
/** Silhouette thickness in CSS pixels (times the line weight tweak). */
const OUTLINE_PX = 1.1
/** A loop control rests this long after the reader drives the figure by hand, then picks up again. */
const LOOP_REST_MS = 3600
/** Strength of the other parts' lines while one is isolated (their faces are hidden). */
const GHOST = 0.3
const MONO = '"JetBrains Mono", Consolas, monospace'
const easeInOut = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)
const smooth = (k: number): number => {
  const c = Math.max(0, Math.min(1, k))
  return c * c * (3 - 2 * c)
}
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) }

interface LabelEl {
  op: LabelOp
  div: HTMLDivElement
  /** Leader line (an elbow: a short level stub off the label, then straight to the part) and its paper halo. */
  line: SVGPathElement
  halo: SVGPathElement
  dot: SVGCircleElement
  /** Chosen once and kept: re-deciding every frame made labels jump between columns as the model turned. */
  side?: 'left' | 'right' | 'top' | 'bottom'
  /** Smoothed on-screen position of the label's middle. */
  y?: number
  x?: number
}

/** What Scene3D keeps on each part's group. */
interface PartData {
  part: true
  u: PartUniforms
  needle?: THREE.Group
  born: number
  settled?: boolean
  /** Faded to a ghost because another part is isolated. */
  ghosted?: boolean
  /** Resting place and turn; acts, animations and the exploded view are applied on top every frame. */
  base: THREE.Vector3
  baseQuat: THREE.Quaternion
  spin?: number
  /** Exploded view: which way this part leaves (in its parent's frame), how far it has gone, and when it starts. */
  exDir: THREE.Vector3
  ex: number
  exGo: number
  exAt: number
}

/** A tweak's state: its value in its own units, and where its acts are (0..1, easing toward the value). */
interface TweakState {
  op: TweakOp
  value: number
  t: number
}

interface World {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.OrthographicCamera
  pivot: THREE.Group
  tones: Tones
  parts: Map<string, THREE.Group>
  /** Every part's faces, for picking parts under the pointer; rebuilt when parts arrive. */
  fills: THREE.Mesh[] | null
  anims: AnimOp[]
  acts: ActOp[]
  control: ControlOp | null
  /** The main control's value, 0..1, easing toward its target. */
  t: number
  tTarget: number
  /** When the reader last drove the figure by hand (a loop rests for a while after). */
  touchedAt: number
  loopPhase: number
  tweaks: Map<string, TweakState>
  hovered: boolean
  apart: boolean
  /** The scene asked for the figure to come apart under the pointer. */
  hoverApart: boolean
  labels: Map<string, LabelEl>
  labelsOn: boolean
  turntable: boolean
  /** Speed of animations and loops (0 = still). */
  speed: number
  lineWeight: number
  /** The part under the pointer, and the part shown on its own (the rest fade to ghosts). */
  hoverPart: THREE.Group | null
  isolated: THREE.Group | null
  shadow: THREE.Mesh
  /** The user moved the camera, so Reset view is offered. */
  moved: boolean
  /** A camera move in progress (Reset view, or a view picked in Tweaks). */
  tween: { at: number; yaw: number; pitch: number; zoom: number; toYaw: number; toPitch: number } | null
  /** The model's on-screen bounds (pixels), refreshed every frame. */
  screenBox: ScreenBox | null
  /** The starting view, and where Reset view goes back to. */
  home: { yaw: number; pitch: number }
  /** Half the height of what the camera sees, in model units; eases toward what fits the figure. */
  span: number
  aspect: number
  /** The stage's height in pixels, and how far the open Tweaks panel pushes the figure to the left (eased). */
  heightPx: number
  shiftPx: number
  shiftTo: number
  zoom: number
  yaw: number
  pitch: number
  processed: number
  /** Tell React what changed by hand in the drawing (so its controls follow). */
  onMain: ((t: number) => void) | null
  onTweak: ((id: string, value: number) => void) | null
  onApart: ((amount: number) => void) | null
  onIsolate: ((id: string | null) => void) | null
}

const data = (g: THREE.Object3D): PartData => g.userData as PartData
/** "blockA~m" → "blockA": mirror and ring copies answer to the part they copy. */
const rootId = (key: string): string => key.split('~')[0]

function createWorld(canvas: HTMLCanvasElement, tones: Tones): World {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(window.devicePixelRatio)
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  const pivot = new THREE.Group()
  scene.add(pivot)
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: shadowTexture(tones), transparent: true, depthWrite: false, opacity: 0 })
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.renderOrder = -1
  scene.add(shadow)
  // An orthographic camera: parallel lines stay parallel, as in a technical drawing.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
  return {
    renderer, scene, camera, pivot, shadow, tones, screenBox: null, fills: null,
    moved: false, tween: null,
    parts: new Map(), anims: [], acts: [], control: null, t: 0, tTarget: 0, touchedAt: -Infinity, loopPhase: 0, tweaks: new Map(),
    hovered: false, apart: false, hoverApart: false,
    labels: new Map(), labelsOn: true, turntable: false, speed: 1, lineWeight: 1, hoverPart: null, isolated: null,
    home: { yaw: HOME_YAW, pitch: HOME_PITCH }, span: -1, aspect: 1, heightPx: 1, shiftPx: 0, shiftTo: 0, zoom: 1, yaw: HOME_YAW, pitch: HOME_PITCH,
    processed: 0, onMain: null, onTweak: null, onApart: null, onIsolate: null
  }
}

/** Soft round halo under the figure, in the ink color. */
function shadowTexture(tones: Tones): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const [r, gr, b] = (tones.dark ? [0, 0, 0] : mix(tones.ink, [0.2, 0.15, 0.1], 0.5)).map((v) => Math.round(v * 255))
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64)
  grad.addColorStop(0, `rgba(${r},${gr},${b},0.2)`)
  grad.addColorStop(0.55, `rgba(${r},${gr},${b},0.07)`)
  grad.addColorStop(1, `rgba(${r},${gr},${b},0)`)
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function disposeWorld(w: World): void {
  w.scene.traverse((o) => {
    const m = o as THREE.Mesh
    m.geometry?.dispose()
    const mat = m.material as THREE.Material | THREE.Material[] | undefined
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
    else mat?.dispose()
  })
  w.renderer.dispose()
}

let captureViews: (() => string[]) | null = null

const bufferSize = new THREE.Vector2()
/** Keeps silhouettes a constant width on screen, whatever the canvas size or pixel ratio. */
function syncOutline(renderer: THREE.WebGLRenderer, weight = 1): void {
  renderer.getDrawingBufferSize(bufferSize)
  outlineUniforms.uRes.value.copy(bufferSize)
  outlineUniforms.uWidth.value = OUTLINE_PX * weight * renderer.getPixelRatio()
}

/** Glides the camera to a view (and back to normal zoom). */
function glideTo(w: World, yaw: number, pitch: number): void {
  const turn = Math.PI * 2
  const toYaw = yaw + Math.round((w.yaw - yaw) / turn) * turn
  w.tween = { at: performance.now(), yaw: w.yaw, pitch: w.pitch, zoom: w.zoom, toYaw, toPitch: pitch }
}

/** Eases the camera back to the starting view and normal zoom. */
function startReset(w: World): void {
  glideTo(w, w.home.yaw, w.home.pitch)
  w.moved = false
}

const camDir = new THREE.Vector3()
const camRight = new THREE.Vector3()
const camUp = new THREE.Vector3()
const corner = new THREE.Vector3()

/** Points the camera at `center` from (yaw, pitch) and shows `span` model units above and below it. */
function aim(w: World, center: THREE.Vector3, radius: number, yaw: number, pitch: number, span: number): void {
  const d = radius * 4 + 20
  camDir.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw))
  w.camera.position.copy(center).addScaledVector(camDir, d)
  w.camera.lookAt(center)
  // With the Tweaks panel open the view slides right, so the figure sits in the space left of the panel.
  const shift = (w.shiftPx * span) / Math.max(1, w.heightPx)
  w.camera.left = -span * w.aspect + shift
  w.camera.right = span * w.aspect + shift
  w.camera.top = span
  w.camera.bottom = -span
  w.camera.near = 0.1
  w.camera.far = d * 2 + radius * 4
  w.camera.updateProjectionMatrix()
  w.camera.updateMatrixWorld()
}

const partBox = new THREE.Box3()

/**
 * The span that fits the figure in the view from the camera's current direction, leaving room for the card and
 * labels. Measured part by part: the corners of the figure's overall box are mostly empty air in an isometric view.
 */
function spanFor(w: World, center: THREE.Vector3, labelled: boolean, aspect = w.aspect): number {
  camRight.setFromMatrixColumn(w.camera.matrixWorld, 0)
  camUp.setFromMatrixColumn(w.camera.matrixWorld, 1)
  let halfW = 0, halfH = 0
  for (const g of w.parts.values()) {
    const box = partBox.setFromObject(g)
    if (box.isEmpty()) continue
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(center)
      halfW = Math.max(halfW, Math.abs(corner.dot(camRight)))
      halfH = Math.max(halfH, Math.abs(corner.dot(camUp)))
    }
  }
  return Math.max(0.2, halfH / 0.66, halfW / aspect / (labelled ? 0.56 : 0.74))
}

/** Where a part rests relative to the figure (no acts, animations or exploded view applied). */
function restMatrix(o: THREE.Object3D, w: World): THREE.Matrix4 {
  const m = new THREE.Matrix4()
  for (let c: THREE.Object3D | null = o; c && c !== w.pivot; c = c.parent) {
    const d = c.userData as Partial<PartData>
    const local = d.part && d.base && d.baseQuat ? new THREE.Matrix4().compose(d.base, d.baseQuat, new THREE.Vector3(1, 1, 1)) : (c.updateMatrix(), c.matrix)
    m.premultiply(local)
  }
  return m
}

/**
 * Seats a part flush on a face of another (on=ID at=SIDE). Sides are the figure's own directions (top is up, front
 * is toward the viewer) however the other part is turned, and the part's numbers slide it from the centered spot.
 */
function seat(g: THREE.Group, op: PartOp, parent: THREE.Group, w: World): void {
  const parentRest = restMatrix(parent, w)
  const pb = ownBox(parent, parentRest)
  const turn = new THREE.Matrix4().makeRotationFromEuler(g.rotation)
  const cb = ownBox(g, turn)
  if (pb.isEmpty() || cb.isEmpty()) return
  const p = pb.getCenter(new THREE.Vector3()).sub(cb.getCenter(new THREE.Vector3()))
  const at = op.at ?? 'top'
  const axis = at === 'top' || at === 'bottom' ? 'y' : at === 'left' || at === 'right' ? 'x' : at === 'center' || at === 'inside' ? null : 'z'
  if (axis) p[axis] = at === 'top' || at === 'right' || at === 'front' ? pb.max[axis] - cb.min[axis] : pb.min[axis] - cb.max[axis]
  // Inside: standing on the housing's floor, just above its bottom wall.
  if (at === 'inside') p.y = pb.min.y + (pb.max.y - pb.min.y) * 0.03 - cb.min.y
  p.x += op.pos[0]
  p.y += op.pos[1]
  p.z += op.pos[2]
  // Into the other part's own frame, so it travels with it.
  const local = parentRest.invert().multiply(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(g.rotation), new THREE.Vector3(1, 1, 1)))
  local.decompose(g.position, g.quaternion, new THREE.Vector3())
}

/** Decides which way every part leaves in the exploded view: away from what it sits on, or from the figure's middle. */
function planExplode(w: World): void {
  const one = new THREE.Vector3(1, 1, 1)
  const centerOf = (g: THREE.Group): THREE.Vector3 => {
    const d = data(g)
    return ownBox(g, new THREE.Matrix4().compose(d.base, d.baseQuat, one)).getCenter(new THREE.Vector3())
  }
  const all = new THREE.Box3()
  const tops: [THREE.Group, THREE.Vector3][] = []
  for (const g of w.parts.values()) {
    const c = centerOf(g)
    const parent = g.parent!
    if (parent.userData.part) {
      const pc = ownBox(parent).getCenter(new THREE.Vector3())
      data(g).exDir.copy(c.sub(pc).multiplyScalar(0.95))
    } else {
      tops.push([g, c])
      all.expandByPoint(parent === w.pivot ? c : c.clone().applyMatrix4(parent.matrix))
    }
  }
  const mid = all.getCenter(new THREE.Vector3())
  for (const [g, c] of tops) {
    const parent = g.parent!
    const m = parent === w.pivot ? mid : mid.clone().applyMatrix4(parent.matrix.clone().invert())
    const v = c.sub(m)
    data(g).exDir.set(v.x * 0.75, v.y * 1.2, v.z * 0.75)
  }
}

/**
 * Opens the figure this far (0 = assembled, 1 = fully apart). A whole open or close goes part by part, and comes
 * home in the reverse order; the Tweaks slider moves every part together.
 */
function setApart(w: World, amount: number, stagger = true): void {
  const a = clamp01(amount)
  const open = a > 0.02
  if (open && !w.apart) planExplode(w)
  w.apart = open
  const groups = [...w.parts.values()]
  const closing = groups.length > 0 && a < data(groups[0]).exGo
  if (closing) groups.reverse()
  const now = performance.now()
  groups.forEach((g, i) => {
    data(g).exGo = a
    data(g).exAt = stagger ? now + i * Math.min(34, 520 / groups.length) : now
  })
  w.onApart?.(a)
}

/** Shows one part on its own (and what is attached to it); the rest fade to ghosts. `null` shows everything. */
function isolate(w: World, g: THREE.Group | null): void {
  w.isolated = g && w.isolated === g ? null : g
  w.onIsolate?.(w.isolated ? rootId(w.isolated.name) : null)
}

/** The name a reader sees for a part: its label, or its id spelled out ("blockA" → "Block A"). */
function partName(w: World, g: THREE.Object3D): string {
  const id = rootId(g.name)
  const label = w.labels.get(id)?.op.text
  if (label) return label
  const words = id.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/[_-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The acts a part follows (copies follow their original's). */
function actsOf(w: World, g: THREE.Object3D): ActOp[] {
  const id = rootId(g.name)
  return w.acts.filter((a) => a.part === id)
}

/**
 * What a drag on this part moves: the part itself if it has acts, else the nearest part it sits on that has (a
 * block on a carriage drags the carriage). Lights are switched, not pushed, so they come last.
 */
function driverOf(w: World, g: THREE.Object3D | null): { part: THREE.Group; act: ActOp } | null {
  for (let o: THREE.Object3D | null = g; o && o !== w.pivot; o = o.parent) {
    if (!o.userData.part) continue
    const acts = actsOf(w, o)
    const act = acts.find((a) => a.kind !== 'glow') ?? acts[0]
    if (act) return { part: o as THREE.Group, act }
  }
  return null
}

const raycaster = new THREE.Raycaster()
const ndc = new THREE.Vector2()

/** The part under a point of the stage (in client pixels), if any. Ghosts can't be picked. */
function pick(w: World, host: HTMLElement, clientX: number, clientY: number): THREE.Group | null {
  if (!w.fills) {
    w.fills = []
    w.pivot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.userData.fill) w.fills!.push(o as THREE.Mesh)
    })
  }
  const r = host.getBoundingClientRect()
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
  raycaster.setFromCamera(ndc, w.camera)
  for (const hit of raycaster.intersectObjects(w.fills, false)) {
    let o: THREE.Object3D | null = hit.object
    while (o && !o.userData.part) o = o.parent
    if (o && !data(o).ghosted) return o as THREE.Group
  }
  return null
}

/**
 * Renders the current model from three fixed angles (front, right side, three-quarter from above) as JPEG data
 * URLs on white, with no labels, so the AI can look at what it built.
 */
export function renderModelViews(): string[] {
  return captureViews?.() ?? []
}

/** The app's accent color (the chrome token), so figures follow the accent picked in Settings. */
function useAccent(): string {
  const read = (): string => getComputedStyle(document.documentElement).getPropertyValue('--m-accent').trim()
  const [accent, setAccent] = useState(read)
  useEffect(() => {
    const mo = new MutationObserver(() => setAccent(read()))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-accent', 'data-scheme', 'data-theme'] })
    setAccent(read())
    return () => mo.disconnect()
  }, [])
  return accent
}

/** A tweak's value as the reader sees it: as many decimals as its range needs, with its unit. */
export function tweakText(op: TweakOp, value: number): string {
  if (op.kind === 'toggle') return value >= 0.5 ? 'on' : 'off'
  const range = Math.abs(op.max - op.min)
  const dec = range >= 20 ? 0 : range >= 2 ? 1 : 2
  return `${value.toFixed(dec)}${op.unit ? (op.unit.length > 2 ? ` ${op.unit}` : op.unit) : ''}`
}

/** "{a..b}" in a readout becomes a number that follows the control; "{ID}" shows that tweak's value. */
export function readoutText(template: string, t: number, tweaks?: Map<string, TweakState>): string {
  return template
    .replace(/\{(-?\d*\.?\d+)\.\.(-?\d*\.?\d+)\}/g, (_m, a: string, b: string) => {
      const dec = Math.max(a.split('.')[1]?.length ?? 0, b.split('.')[1]?.length ?? 0)
      return (Number(a) + (Number(b) - Number(a)) * t).toFixed(dec)
    })
    .replace(/\{([A-Za-z_][\w-]*)\}/g, (m, id: string) => {
      const s = tweaks?.get(id)
      return s ? tweakText(s.op, s.value) : m
    })
}

export interface FigurePreset {
  /** Start taken apart. */
  apart?: boolean
  /** Hold the control at this value (0..1). */
  t?: number
  /** Open the Tweaks panel. */
  tweaks?: boolean
  /** Show this part on its own. */
  isolate?: string
}

/**
 * Live 3D figure: an isometric technical drawing that inks itself in part by part as the scene streams, inside a
 * card with a title, a hint and a live readout. Drag turns it, dragging a moving part drives it, clicking a part
 * shows it on its own; it can be taken apart, and its Tweaks panel holds the figure's own controls and the view's.
 */
export function Scene3D({ ops, theme, fig = 1, preset }: { ops: SceneOp[]; theme: Theme; fig?: number; preset?: FigurePreset }): ReactElement {
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<World | null>(null)
  const resetRef = useRef<HTMLButtonElement>(null)
  const readoutRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const accent = useAccent()
  const tones = useMemo(() => figureTones(theme, accent), [theme, accent])
  // React's copy of what the reader can change, so the card's controls follow drags in the drawing too.
  const [apart, setApartState] = useState(0)
  const [main, setMain] = useState(0)
  const [tweakVals, setTweakVals] = useState<Record<string, number>>({})
  const [panel, setPanel] = useState(false)
  const [isolated, setIsolated] = useState<string | null>(null)
  const [view, setView] = useState({ labels: true, turntable: false, speed: 1, lineWeight: 1, angle: 'iso' as ViewName | null })

  // What the card shows, read from the scene.
  const card = useMemo(() => {
    let title = '', hint: string | null = null, readout: string | null = null, control: ControlOp | null = null
    let parts = 0, mainActs = 0, acts = 0, anims = 0, hoverApart = false
    const tweaks: TweakOp[] = []
    for (const op of ops) {
      if (op.op === 'title') title = op.text
      else if (op.op === 'hint') hint = op.text
      else if (op.op === 'readout') readout = op.text
      else if (op.op === 'control') control = op
      else if (op.op === 'part') parts++
      else if (op.op === 'act') {
        acts++
        if (!op.with) mainActs++
      }
      else if (op.op === 'anim') anims++
      else if (op.op === 'explode') hoverApart = true
      else if (op.op === 'tweak' && !tweaks.some((t) => t.id === op.id) && tweaks.length < 6) tweaks.push(op)
    }
    if (mainActs && !control) control = { op: 'control', kind: 'loop' }
    // A control needs something to drive: acts, or failing that the constant animations (it throttles them).
    if (!mainActs && !anims) control = null
    return { title, hint, readout, control, parts, hoverApart: hoverApart && acts === 0, tweaks, acts }
  }, [ops])
  const cardRef = useRef(card)
  cardRef.current = card
  const apartRef = useRef(apart)
  apartRef.current = apart

  // Create / tear down the world when the theme or the accent changes.
  useEffect(() => {
    const w = createWorld(canvasRef.current!, tones)
    worldRef.current = w
    w.onApart = setApartState
    w.onMain = setMain
    w.onTweak = (id, value) => setTweakVals((v) => (v[id] === value ? v : { ...v, [id]: value }))
    w.onIsolate = setIsolated
    // Handy for checking a figure by hand (and for driving it in tests): in dev, and on the dev sketch page.
    if (import.meta.env.DEV || window.location.hash.startsWith('#/dev-')) (window as unknown as { __margin3d: World }).__margin3d = w
    let raf = 0
    const host = hostRef.current!

    const resize = (): void => {
      const { width, height } = host.getBoundingClientRect()
      w.renderer.setSize(width, height, false)
      w.aspect = width / Math.max(1, height)
      w.heightPx = Math.max(1, height)
      syncOutline(w.renderer, w.lineWeight)
      svgRef.current?.setAttribute('viewBox', `0 0 ${width} ${height}`)
    }
    captureViews = () => {
      const box = new THREE.Box3().setFromObject(w.pivot)
      if (box.isEmpty()) return []
      // The finished drawing at rest: fully inked, assembled, nothing faded or lit.
      for (const g of w.parts.values()) {
        const d = data(g)
        d.u.uReveal.value = 1.01
        d.u.uFill.value = 1
        d.u.uGhost.value = 1
        d.u.uGlow.value = 0
        g.position.copy(d.base)
        g.quaternion.copy(d.baseQuat)
        g.scale.setScalar(1)
      }
      box.setFromObject(w.pivot)
      const sphere = box.getBoundingSphere(new THREE.Sphere())
      const c = sphere.center
      const prev = w.renderer.getClearColor(new THREE.Color())
      const prevAlpha = w.renderer.getClearAlpha()
      const prevRatio = w.renderer.getPixelRatio()
      // Sharper renders, cropped tightly around the model so its details are big enough to judge.
      w.renderer.setPixelRatio(Math.max(2, prevRatio))
      syncOutline(w.renderer)
      w.renderer.setClearColor(new THREE.Color(cssOf(w.tones.dark ? w.tones.paper : [1, 1, 1])), 1)
      w.shadow.visible = false
      const canvas = w.renderer.domElement
      const views: [number, number][] = [[0, 0.06], [Math.PI / 2, 0.06], [HOME_YAW, HOME_PITCH]]
      const out = views.map(([yaw, pitch]) => {
        aim(w, c, sphere.radius, yaw, pitch, Math.max(0.2, sphere.radius * 1.15))
        w.renderer.render(w.scene, w.camera)
        const sb = projectBox(box, w.camera, canvas.width, canvas.height)
        const pad = Math.max(sb.right - sb.left, sb.bottom - sb.top) * 0.08 + 8
        const x0 = Math.max(0, Math.floor(sb.left - pad)), y0 = Math.max(0, Math.floor(sb.top - pad))
        const cw = Math.min(canvas.width - x0, Math.ceil(sb.right - sb.left + pad * 2))
        const ch = Math.min(canvas.height - y0, Math.ceil(sb.bottom - sb.top + pad * 2))
        const crop = document.createElement('canvas')
        // Keep crops readable: at least 360px on the short side.
        const k = Math.max(1, 360 / Math.max(1, Math.min(cw, ch)))
        crop.width = Math.round(cw * Math.min(k, 3))
        crop.height = Math.round(ch * Math.min(k, 3))
        const g = crop.getContext('2d')!
        g.fillStyle = '#fff'
        g.fillRect(0, 0, crop.width, crop.height)
        g.drawImage(canvas, x0, y0, cw, ch, 0, 0, crop.width, crop.height)
        return crop.toDataURL('image/jpeg', 0.88)
      })
      w.shadow.visible = true
      w.renderer.setClearColor(prev, prevAlpha)
      w.renderer.setPixelRatio(prevRatio)
      syncOutline(w.renderer, w.lineWeight)
      return out
    }
    const ro = new ResizeObserver(resize)
    ro.observe(host)
    resize()

    // Dragging empty space (or a part that doesn't move) turns the figure; dragging a moving part drives it; a click
    // on a part shows it on its own. The drag is followed on the whole window, not through pointer capture: the
    // answer window opens without focus, and the click that focuses it could drop the capture.
    /** `part`: what was pressed (a click isolates it); `mover`: the part whose act the drag drives. */
    type Drag = { x: number; y: number; sx: number; sy: number; part: THREE.Group | null; mover: THREE.Group | null; drive: ActOp | null; moved: boolean }
    let drag: Drag | null = null
    let pointer: { x: number; y: number } | null = null
    let pointerDirty = false
    const mainKind = (): ControlOp['kind'] | undefined => w.control?.kind
    /** Moves whatever the act follows by `dt` of its range. */
    const nudge = (act: ActOp | null, dt: number): void => {
      if (act?.with) {
        const s = w.tweaks.get(act.with)
        if (!s) return
        const { min, max, kind } = s.op
        const k = clamp01((s.value - min) / (max - min) + dt)
        s.value = kind === 'toggle' ? (k >= 0.5 ? 1 : 0) : min + k * (max - min)
        w.onTweak?.(s.op.id, s.value)
        return
      }
      w.tTarget = clamp01(w.tTarget + dt)
      w.touchedAt = performance.now()
      w.onMain?.(w.tTarget)
    }
    /** How far along its act one pixel of drag in the act's own on-screen direction carries a part. */
    const dragAmount = (d: Drag, dx: number, dy: number): number => {
      const act = d.drive!
      if (act.kind === 'slide' && d.mover) {
        const dir = new THREE.Vector3().copy(AXES[act.axis ?? 'x'])
        if (d.mover.parent && d.mover.parent !== w.pivot) dir.applyQuaternion(d.mover.parent.getWorldQuaternion(new THREE.Quaternion()))
        camRight.setFromMatrixColumn(w.camera.matrixWorld, 0)
        camUp.setFromMatrixColumn(w.camera.matrixWorld, 1)
        const pxPerUnit = host.getBoundingClientRect().height / (w.camera.top - w.camera.bottom)
        const vx = dir.dot(camRight) * (act.by ?? 1) * pxPerUnit
        const vy = -dir.dot(camUp) * (act.by ?? 1) * pxPerUnit
        const len2 = vx * vx + vy * vy
        if (len2 > 400) return (dx * vx + dy * vy) / len2
      }
      // Turns, needles, lights, and slides seen end-on: drag right (or up) to run it forward.
      return (dx - dy) / 240
    }
    const down = (e: PointerEvent): void => {
      // Presses on the card's buttons, sliders and Tweaks panel aren't drags.
      if (e.button !== 0 || (e.target as Element | null)?.closest('button, input, [data-ui]')) return
      e.preventDefault()
      host.focus({ preventScroll: true })
      const hit = pick(w, host, e.clientX, e.clientY)
      const driver = driverOf(w, hit)
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, part: hit, mover: driver?.part ?? null, drive: driver?.act ?? null, moved: false }
      if (driver && !driver.act.with && mainKind() === 'hover') w.control = { op: 'control', kind: 'slider' }
      try {
        host.setPointerCapture(e.pointerId)
      } catch {
        /* capture is a nice-to-have; window listeners carry the drag anyway */
      }
    }
    const move = (e: PointerEvent): void => {
      const r = host.getBoundingClientRect()
      pointer = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom ? { x: e.clientX - r.left, y: e.clientY - r.top } : null
      pointerDirty = true
      if (!drag) return
      if (e.buttons === 0) {
        drag = null // the button was released somewhere we didn't hear about
        return
      }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true
      if (drag.drive) nudge(drag.drive, dragAmount(drag, dx, dy))
      else {
        w.yaw += dx * 0.008
        w.pitch = Math.max(-1.2, Math.min(1.3, w.pitch + dy * 0.006))
        w.moved = true
        w.tween = null
      }
      drag.x = e.clientX
      drag.y = e.clientY
    }
    const up = (e?: PointerEvent): void => {
      const d = drag
      drag = null
      if (!d || d.moved || !e || e.type !== 'pointerup') return
      // A click: on a part, show it on its own (or everything again); on empty paper, everything.
      isolate(w, d.part ?? null)
      if (!d.part && w.isolated) isolate(w, null)
    }
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      w.zoom = Math.max(0.4, Math.min(3, w.zoom * (e.deltaY > 0 ? 0.9 : 1.1)))
      w.moved = true
      w.tween = null
    }
    const dbl = (e: MouseEvent): void => {
      if (!(e.target as Element | null)?.closest('button, input, [data-ui]')) startReset(w)
    }
    // Hover takes the figure apart only when nothing in it moves: otherwise the pointer is there to drive it, and
    // the parts would fly away from under it (Take apart and E still open it).
    const hoverOpens = (): boolean => w.hoverApart && w.acts.length === 0 && w.control?.kind !== 'hover'
    const enter = (): void => {
      w.hovered = true
      if (hoverOpens()) setApart(w, 1)
    }
    const leave = (): void => {
      w.hovered = false
      pointer = null
      pointerDirty = true
      if (hoverOpens()) setApart(w, 0)
    }
    const upEv = (e: PointerEvent): void => up(e)
    const cancel = (): void => up()
    host.addEventListener('pointerdown', down)
    host.addEventListener('pointerenter', enter)
    host.addEventListener('pointerleave', leave)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', upEv)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    host.addEventListener('wheel', wheel, { passive: false })
    host.addEventListener('dblclick', dbl)

    let last = performance.now()
    const box = new THREE.Box3()
    const sphere = new THREE.Sphere()
    const q = new THREE.Quaternion()
    const pq = new THREE.Quaternion()
    const axis = new THREE.Vector3()
    let resetShown = false
    let shownReadout = ''
    let shownTip = ''
    /** A direction of the figure, seen from inside a part's parent (so slides and turns follow the figure's axes). */
    const figureAxis = (g: THREE.Object3D, name: 'x' | 'y' | 'z'): THREE.Vector3 => {
      axis.copy(AXES[name])
      if (g.parent && g.parent !== w.pivot) axis.applyQuaternion(g.parent.getWorldQuaternion(pq).invert())
      return axis
    }
    /** Is `g` the isolated part, or attached to it? */
    const shownAlone = (g: THREE.Object3D): boolean => {
      for (let o: THREE.Object3D | null = g; o && o !== w.pivot; o = o.parent) if (o === w.isolated) return true
      return false
    }
    const tick = (now: number): void => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const time = now / 1000

      // The main control: a slider or button sets a target and the figure eases to it; hover follows the pointer;
      // a loop breathes on its own, resting for a while after the reader drives it by hand.
      const kind = w.control?.kind
      if (kind === 'loop' && now - w.touchedAt > LOOP_REST_MS) {
        w.loopPhase += dt * 1.1 * w.speed
        w.tTarget = 0.5 - 0.5 * Math.cos(w.loopPhase)
      } else if (kind === 'hover') w.tTarget = w.hovered ? 1 : 0
      w.t += (w.tTarget - w.t) * (1 - Math.exp(-dt / 0.16))
      for (const s of w.tweaks.values()) {
        const k = clamp01((s.value - s.op.min) / (s.op.max - s.op.min))
        s.t += (k - s.t) * (1 - Math.exp(-dt / 0.16))
      }

      // Which part is under the pointer (only when it moved, and not mid-drag).
      if (pointerDirty && !drag) {
        pointerDirty = false
        const r = host.getBoundingClientRect()
        w.hoverPart = pointer ? pick(w, host, pointer.x + r.left, pointer.y + r.top) : null
        host.style.cursor = w.hoverPart ? (driverOf(w, w.hoverPart) ? 'ew-resize' : 'pointer') : 'grab'
      }

      // Every part: inked in over DRAW_MS, then put at rest, moved apart if the figure is open.
      for (const g of w.parts.values()) {
        const d = data(g)
        const k = (now - d.born) / DRAW_MS
        d.u.uReveal.value = Math.min(1.01, (k / 0.62) * 1.01)
        d.u.uFill.value = smooth((k - 0.26) / 0.74)
        const ghost = !!w.isolated && !shownAlone(g)
        d.u.uGhost.value += ((ghost ? GHOST : 1) - d.u.uGhost.value) * (1 - Math.exp(-dt / 0.12))
        const drawn = k >= 1
        if ((drawn && !d.settled) || ghost !== !!d.ghosted) {
          d.settled = drawn
          d.ghosted = ghost
          // Drawn, solid faces go back to plain opaque drawing (cheaper, and immune to sorting); ghosts let the
          // isolated part show through them.
          // Only this part's own pieces: parts attached to it look after themselves.
          const own = (o: THREE.Object3D): void => {
            for (const c of o.children) {
              if (c.userData.part) continue
              // A ghost is a faint line drawing: no faces, no silhouette.
              if (c.userData.hull || c.userData.fill) c.visible = !ghost
              const m = (c as THREE.Mesh).material as THREE.Material | undefined
              if ((c as THREE.LineSegments).isLineSegments && m) m.transparent = ghost || m.opacity < 1
              else if (m && m.userData.solid !== undefined) {
                m.transparent = !drawn || !m.userData.solid
                m.depthWrite = !!m.userData.solid
              }
              own(c)
            }
          }
          own(g)
        }
        if (now >= d.exAt) d.ex += (d.exGo - d.ex) * (1 - Math.exp(-dt / 0.17))
        g.position.copy(d.base).addScaledVector(d.exDir, d.ex)
        g.quaternion.copy(d.baseQuat)
        g.scale.setScalar(1)
        d.u.uGlow.value = w.hoverPart === g && !drag ? 0.2 : drag?.mover === g && drag.drive ? 0.32 : 0
        if (d.needle) d.needle.rotation.z = 0.6
      }
      const matching = (id: string, fn: (g: THREE.Group) => void): void => {
        for (const [key, g] of w.parts) if (key === id || key.startsWith(`${id}~`)) fn(g)
      }
      for (const a of w.acts) {
        const t = a.with ? w.tweaks.get(a.with)?.t ?? 0 : w.t
        matching(a.part, (g) => {
          if (a.kind === 'slide') g.position.addScaledVector(figureAxis(g, a.axis ?? 'x'), (a.by ?? 1) * t)
          else if (a.kind === 'turn') g.quaternion.premultiply(q.setFromAxisAngle(figureAxis(g, a.axis ?? 'y'), (((a.by ?? 90) * Math.PI) / 180) * t))
          else if (a.kind === 'needle') {
            const n = data(g).needle
            if (n) n.rotation.z = 0.6 - (((a.by ?? 270) * Math.PI) / 180) * t
          } else if (a.kind === 'glow') data(g).u.uGlow.value = Math.max(data(g).u.uGlow.value, t)
        })
      }
      box.setFromObject(w.pivot)
      // A control with no acts is a throttle: it runs the constant animations from still to full speed.
      const gain = (w.control && w.control.kind !== 'loop' && !w.acts.some((a) => !a.with) ? w.t : 1) * w.speed
      for (const a of w.anims) {
        const speed = (a.speed ?? 1) * gain
        matching(a.part, (g) => {
          const d = data(g)
          if (a.kind === 'spin') {
            d.spin = (d.spin ?? 0) + dt * speed * 2.5
            g.quaternion.premultiply(q.setFromAxisAngle(figureAxis(g, a.axis ?? 'y'), d.spin))
          } else if (a.kind === 'bob') g.position.y += Math.sin(time * (a.speed ?? 1) * 2) * 0.12 * gain
          else if (a.kind === 'pulse') g.scale.setScalar(1 + Math.sin(time * (a.speed ?? 1) * 4) * 0.05 * gain)
        })
      }

      if (w.turntable && !drag && !w.tween) w.yaw += dt * 0.32
      if (w.tween) {
        const r = w.tween
        const k = Math.min(1, (now - r.at) / VIEW_MS)
        const e = easeInOut(k)
        w.yaw = r.yaw + (r.toYaw - r.yaw) * e
        w.pitch = r.pitch + (r.toPitch - r.pitch) * e
        w.zoom = r.zoom + (1 - r.zoom) * e
        if (k >= 1) w.tween = null
      }
      if (w.moved !== resetShown && resetRef.current) {
        resetShown = w.moved
        const b = resetRef.current
        b.style.opacity = resetShown ? '1' : '0'
        b.style.pointerEvents = resetShown ? 'auto' : 'none'
      }

      // Frame the figure: the view eases to whatever fits it, so it refits as parts arrive or it comes apart.
      w.shiftPx += (w.shiftTo - w.shiftPx) * (1 - Math.exp(-dt / 0.14))
      const usable = Math.max(0.35, (w.aspect * w.heightPx - w.shiftPx) / w.heightPx)
      const empty = box.isEmpty()
      if (!empty) box.getBoundingSphere(sphere)
      const center = empty ? sphere.center.set(0, 0, 0) : sphere.center
      const radius = empty ? 1 : sphere.radius
      aim(w, center, radius, w.yaw, w.pitch, Math.max(0.2, w.span) / w.zoom)
      if (!empty) {
        const target = spanFor(w, center, w.labels.size > 0 && w.labelsOn, usable)
        w.span = w.span < 0 ? target : w.span + (target - w.span) * Math.min(1, dt * 4.5)
        aim(w, center, radius, w.yaw, w.pitch, w.span / w.zoom)
      }
      const sm = w.shadow.material as THREE.MeshBasicMaterial
      if (empty) sm.opacity = 0
      else {
        w.shadow.position.set((box.min.x + box.max.x) / 2, box.min.y - 0.01, (box.min.z + box.max.z) / 2)
        w.shadow.scale.set((box.max.x - box.min.x) * 1.3 + 0.3, (box.max.z - box.min.z) * 1.3 + 0.3, 1)
        sm.opacity = Math.min(1, sm.opacity + dt * 1.6)
      }

      w.renderer.render(w.scene, w.camera)
      const hb = host.getBoundingClientRect()
      w.screenBox = empty ? null : projectBox(box, w.camera, hb.width, hb.height)
      layoutLabels(w, host)
      const c = cardRef.current
      const text = c.readout ? readoutText(c.readout, w.t, w.tweaks) : c.parts ? `${w.parts.size} parts` : ''
      if (text !== shownReadout && readoutRef.current) {
        shownReadout = text
        readoutRef.current.textContent = text
      }
      // The name of the part under the pointer, beside the pointer.
      const tip = tipRef.current
      if (tip) {
        const hp = drag?.drive ? drag.mover : w.hoverPart
        const label = hp && pointer ? `${partName(w, hp)}${!drag && driverOf(w, hp) ? '  ·  drag' : ''}` : ''
        if (label !== shownTip) {
          shownTip = label
          tip.textContent = label
          tip.style.opacity = label ? '1' : '0'
        }
        if (label && pointer) tip.style.transform = `translate(${Math.min(pointer.x + 14, hb.width - tip.offsetWidth - 8)}px, ${pointer.y + 18}px)`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      host.removeEventListener('pointerdown', down)
      host.removeEventListener('pointerenter', enter)
      host.removeEventListener('pointerleave', leave)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', upEv)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      host.removeEventListener('wheel', wheel)
      host.removeEventListener('dblclick', dbl)
      for (const l of w.labels.values()) {
        l.div.remove()
        l.line.remove()
        l.halo.remove()
        l.dot.remove()
      }
      disposeWorld(w)
      worldRef.current = null
      captureViews = null
    }
  }, [theme, tones])

  // Feed newly arrived ops into the world.
  useEffect(() => {
    const w = worldRef.current
    if (!w) return
    if (ops.length < w.processed) {
      // A fresh scene: clear everything.
      for (const g of w.parts.values()) g.removeFromParent()
      for (const c of [...w.pivot.children]) c.removeFromParent()
      w.parts.clear()
      w.fills = null
      w.anims = []
      w.acts = []
      w.tweaks.clear()
      w.control = null
      w.t = w.tTarget = 0
      w.apart = false
      w.hoverApart = false
      w.hoverPart = null
      w.isolated = null
      for (const l of w.labels.values()) {
        l.div.remove()
        l.line.remove()
        l.halo.remove()
        l.dot.remove()
      }
      w.labels.clear()
      w.home = { yaw: HOME_YAW, pitch: HOME_PITCH }
      w.yaw = HOME_YAW
      w.pitch = HOME_PITCH
      w.span = -1
      w.processed = 0
      setApartState(0)
      setMain(0)
      setTweakVals({})
      setIsolated(null)
    }
    for (const op of ops.slice(w.processed)) {
      if (op.op === 'part') {
        w.fills = null
        w.parts.get(op.id)?.removeFromParent()
        // Drop copies from an earlier version of this part.
        for (const [k, c] of [...w.parts]) {
          if (!k.startsWith(`${op.id}~`)) continue
          ;(c.parent?.userData.holder ? c.parent : c).removeFromParent()
          w.parts.delete(k)
        }
        const parentId = op.on ?? op.parent
        const parent = parentId && parentId !== op.id ? w.parts.get(parentId) : undefined
        const born = performance.now()
        let placed: { p: THREE.Vector3; q: THREE.Quaternion } | null = null
        const make = (key: string): THREE.Group => {
          const g = buildPart(op, theme, w.tones)
          g.name = key
          if (op.on && parent) {
            // Seat the first copy on the other part; its twins take the same place inside their mirrored holders.
            if (placed) {
              g.position.copy(placed.p)
              g.quaternion.copy(placed.q)
            } else {
              seat(g, op, parent, w)
              placed = { p: g.position.clone(), q: g.quaternion.clone() }
            }
          }
          Object.assign(g.userData, { born, base: g.position.clone(), baseQuat: g.quaternion.clone(), exDir: new THREE.Vector3(), ex: 0, exGo: 0, exAt: 0 } satisfies Partial<PartData>)
          w.parts.set(key, g)
          return g
        }
        ;(parent ?? w.pivot).add(make(op.id))
        // Copies sit in holder groups (mirrored or turned), so they stay twins of the original.
        const holder = (key: string, setup: (h: THREE.Group) => void): void => {
          const h = new THREE.Group()
          h.userData.holder = true
          setup(h)
          h.add(make(key))
          ;(parent ?? w.pivot).add(h)
        }
        if (op.mirror) holder(`${op.id}~m`, (h) => (h.scale[op.mirror!] = -1))
        for (let k = 1; k < (op.ring ?? 0); k++) holder(`${op.id}~r${k}`, (h) => (h.rotation.y = (k * Math.PI * 2) / op.ring!))
        if (op.mirror && op.ring) {
          for (let k = 1; k < op.ring; k++) holder(`${op.id}~mr${k}`, (h) => {
            h.scale[op.mirror!] = -1
            h.rotation.y = (k * Math.PI * 2) / op.ring!
          })
        }
      } else if (op.op === 'anim') w.anims.push(op)
      else if (op.op === 'act') {
        w.acts.push(op)
        if (!w.control && !op.with) w.control = { op: 'control', kind: 'loop' }
      } else if (op.op === 'control') w.control = op
      else if (op.op === 'tweak') {
        if (!w.tweaks.has(op.id)) {
          const k = clamp01((op.value - op.min) / (op.max - op.min))
          w.tweaks.set(op.id, { op, value: op.value, t: k })
          setTweakVals((v) => ({ ...v, [op.id]: op.value }))
        }
      } else if (op.op === 'explode') w.hoverApart = true
      else if (op.op === 'camera') {
        // The AI's camera position becomes the starting angle (and Reset view's target); the figure still turns by hand.
        const [x, y, z] = op.pos
        const yaw = Math.atan2(x, z)
        const pitch = Math.max(0.2, Math.min(1.1, Math.atan2(y, Math.hypot(x, z))))
        w.home = { yaw, pitch }
        if (!w.moved) {
          w.yaw = yaw
          w.pitch = pitch
        }
      } else if (op.op === 'label') {
        addLabel(w, op, theme, labelsRef.current!, svgRef.current!)
      }
    }
    const grew = ops.length > w.processed
    w.processed = ops.length
    if (preset?.apart) setApart(w, 1)
    // Parts that arrive while the figure is open join the exploded view.
    if (w.apart && grew) {
      planExplode(w)
      for (const g of w.parts.values()) data(g).exGo = apartRef.current
    }
    if (preset?.t !== undefined) {
      w.tTarget = preset.t
      setMain(preset.t)
      if (w.control?.kind === 'loop' || w.control?.kind === 'hover') w.control = { op: 'control', kind: 'slider' }
    }
    if (preset?.isolate) {
      const g = w.parts.get(preset.isolate)
      if (g && w.isolated !== g) isolate(w, g)
    }
  }, [ops, theme, tones, preset])
  useEffect(() => {
    if (preset?.tweaks) setPanel(true)
  }, [preset?.tweaks])
  useEffect(() => {
    const world = worldRef.current
    if (world) world.shiftTo = panel ? 236 : 0
  }, [panel, tones])

  // The view tweaks live in the world; React keeps the panel's copy.
  useEffect(() => {
    const w = worldRef.current
    if (!w) return
    w.labelsOn = view.labels
    w.turntable = view.turntable
    w.speed = view.speed
    w.lineWeight = view.lineWeight
    syncOutline(w.renderer, view.lineWeight)
  }, [view, tones])

  const soft = cssOf(mix(tones.ink, tones.paper, 0.42))
  const rule = cssOf(tones.crease)
  const accentCss = cssOf(tones.accent)
  const caption: CSSProperties = { font: `500 10px/1.2 ${MONO}`, letterSpacing: '0.16em', textTransform: 'uppercase', color: soft, whiteSpace: 'nowrap' }
  const pill: CSSProperties = {
    ...caption, display: 'inline-flex', alignItems: 'center', gap: 7, height: 24, padding: '0 11px', borderRadius: 999, cursor: 'pointer',
    color: theme.ink, background: `color-mix(in srgb, ${theme.paper} 88%, transparent)`, border: `1px solid ${rule}`, pointerEvents: 'auto'
  }
  const control = card.control
  const hint = isolated
    ? 'Click it again to show everything'
    : card.hint ?? (control?.kind === 'hover' ? `Hover to ${control.label ?? 'run it'}` : card.hoverApart ? 'Hover to take it apart' : card.acts ? 'Drag a moving part · drag to turn' : 'Drag to turn · E takes it apart')
  const dot = (lit: boolean): ReactElement => (
    <span style={{ width: 6, height: 6, borderRadius: 3, background: lit ? accentCss : rule, transition: 'background 200ms ease-out' }} />
  )
  const w = (): World | null => worldRef.current
  const setMainValue = (v: number): void => {
    const world = w()
    if (!world) return
    world.tTarget = clamp01(v)
    world.touchedAt = performance.now()
    setMain(world.tTarget)
  }
  const setTweak = (id: string, value: number): void => {
    const s = w()?.tweaks.get(id)
    if (!s) return
    s.value = value
    setTweakVals((v) => ({ ...v, [id]: value }))
  }
  const resetTweaks = (): void => {
    for (const op of card.tweaks) setTweak(op.id, op.value)
    setView({ labels: true, turntable: false, speed: 1, lineWeight: 1, angle: 'iso' })
    const world = w()
    if (world) {
      setApart(world, 0)
      isolate(world, null)
      startReset(world)
    }
  }
  const pickView = (name: ViewName): void => {
    const world = w()
    if (!world) return
    const [yaw, pitch] = name === 'iso' ? [world.home.yaw, world.home.pitch] : VIEWS[name]
    glideTo(world, yaw, pitch)
    world.moved = name !== 'iso'
    setView((v) => ({ ...v, angle: name, turntable: false }))
  }
  // Keys, once the figure has been clicked: arrows drive the main control, Space runs it (or takes the figure
  // apart), and single letters reach the rest.
  const onKey = (e: ReactKeyboardEvent): void => {
    const world = w()
    if (!world || (e.target as Element).closest('input')) return
    const k = e.key.toLowerCase()
    const step = e.shiftKey ? 0.2 : 0.05
    if ((k === 'arrowright' || k === 'arrowup') && control) setMainValue(world.tTarget + step)
    else if ((k === 'arrowleft' || k === 'arrowdown') && control) setMainValue(world.tTarget - step)
    else if (k === ' ' && control?.kind === 'button') setMainValue(world.tTarget >= 0.5 ? 0 : 1)
    else if (k === ' ' || k === 'e') setApart(world, apart > 0.5 ? 0 : 1)
    else if (k === 'l') setView((v) => ({ ...v, labels: !v.labels }))
    else if (k === 't') setPanel((p) => !p)
    else if (k === 'r') startReset(world)
    else if (k === 'escape') {
      if (world.isolated) isolate(world, null)
      else setPanel(false)
    } else return
    e.preventDefault()
  }

  return (
    <div
      ref={hostRef}
      tabIndex={0}
      onKeyDown={onKey}
      aria-label={`${card.title || 'Figure'}: drag to turn, arrow keys drive it, E takes it apart, T opens tweaks`}
      style={{ position: 'relative', width: '100%', height: '100%', minHeight: 260, cursor: 'grab', touchAction: 'none', outline: 'none' }}
    >
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      <svg ref={svgRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible', display: view.labels ? undefined : 'none' }} />
      <div ref={labelsRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', display: view.labels ? undefined : 'none' }} />
      <div
        ref={tipRef}
        style={{
          ...caption, position: 'absolute', left: 0, top: 0, opacity: 0, pointerEvents: 'none', color: theme.ink, textTransform: 'none', letterSpacing: '0.04em',
          padding: '3px 7px', background: `color-mix(in srgb, ${theme.paper} 94%, transparent)`, border: `1px solid ${rule}`, transition: 'opacity 120ms ease-out'
        }}
      />
      {/* The figure card: a thin rule around the drawing, with its captions in the four corners. */}
      <div style={{ position: 'absolute', inset: 2, border: `1px solid ${rule}`, pointerEvents: 'none', display: 'grid', gridTemplate: 'auto 1fr auto / 1fr auto', padding: '11px 13px', gap: 6 }}>
        <span style={{ ...caption, textTransform: 'none', letterSpacing: '0.04em', color: theme.ink }}>Fig {fig}</span>
        <span style={{ ...caption, textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{card.title}</span>
        <span style={{ gridColumn: '1 / 3' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flexWrap: 'wrap' }}>
          {control?.kind === 'button' && (
            <button type="button" style={pill} aria-pressed={main >= 0.5} onClick={() => setMainValue(main >= 0.5 ? 0 : 1)}>
              {dot(main >= 0.5)}
              {main >= 0.5 ? control.off ?? 'Stop' : control.label ?? 'Run'}
            </button>
          )}
          {control?.kind === 'slider' && (
            <label style={{ ...caption, display: 'inline-flex', alignItems: 'center', gap: 8, pointerEvents: 'auto' }}>
              <input
                type="range" min={0} max={1000} value={Math.round(main * 1000)} aria-label={control.label ?? 'Control'}
                onChange={(e) => setMainValue(Number(e.target.value) / 1000)}
                style={{ width: 96, height: 14, accentColor: accentCss, cursor: 'ew-resize' }}
              />
              {control.label}
            </label>
          )}
          {card.parts >= 3 && (
            <button type="button" style={pill} aria-pressed={apart > 0.5} onClick={() => w() && setApart(w()!, apart > 0.5 ? 0 : 1)}>
              {dot(apart > 0.5)}
              {apart > 0.5 ? 'Put back' : 'Take apart'}
            </button>
          )}
          <span style={{ ...caption, overflow: 'hidden', textOverflow: 'ellipsis' }}>{hint}</span>
        </div>
        <span ref={readoutRef} style={{ ...caption, textTransform: 'none', letterSpacing: '0.04em', color: theme.ink, alignSelf: 'center', textAlign: 'right' }} />
      </div>
      <div style={{ position: 'absolute', top: 30, right: 14, display: 'flex', gap: 6, alignItems: 'center' }}>
        <button
          ref={resetRef}
          type="button"
          title="Reset view (R, or double-click the figure)"
          onClick={() => w() && startReset(w()!)}
          style={{ ...pill, opacity: 0, pointerEvents: 'none', transition: 'opacity 200ms ease-out' }}
        >
          Reset view
        </button>
        {card.parts > 0 && (
          <button type="button" style={pill} aria-expanded={panel} title="Tweaks (T)" onClick={() => setPanel((p) => !p)}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="10" cy="17" r="2" />
            </svg>
            Tweaks
          </button>
        )}
      </div>
      {panel && (
        <TweaksPanel
          theme={theme} rule={rule} soft={soft} accent={accentCss}
          tweaks={card.tweaks} values={tweakVals} onTweak={setTweak}
          view={view} onView={(patch) => setView((v) => ({ ...v, ...patch, angle: patch.turntable ? null : v.angle }))} onAngle={pickView}
          apart={apart} onApart={(a) => w() && setApart(w()!, a, false)}
          isolated={isolated ? (w() ? partName(w()!, w()!.parts.get(isolated) ?? new THREE.Group()) : isolated) : null}
          onShowAll={() => w() && isolate(w()!, null)}
          onReset={resetTweaks}
          onClose={() => setPanel(false)}
        />
      )}
    </div>
  )
}

type ViewState = { labels: boolean; turntable: boolean; speed: number; lineWeight: number; angle: ViewName | null }

/** The figure's Tweaks: the controls the drawer gave this figure, then the view's own. */
function TweaksPanel(p: {
  theme: Theme; rule: string; soft: string; accent: string
  tweaks: TweakOp[]; values: Record<string, number>; onTweak: (id: string, v: number) => void
  view: ViewState; onView: (patch: Partial<ViewState>) => void; onAngle: (name: ViewName) => void
  apart: number; onApart: (a: number) => void
  isolated: string | null; onShowAll: () => void
  onReset: () => void; onClose: () => void
}): ReactElement {
  const head: CSSProperties = { font: `600 9.5px/1 ${MONO}`, letterSpacing: '0.18em', textTransform: 'uppercase', color: p.soft, margin: '2px 0 8px' }
  const row: CSSProperties = { display: 'grid', gridTemplateColumns: '1fr auto', alignItems: 'center', gap: '4px 10px', marginBottom: 9 }
  const name: CSSProperties = { font: `500 11px/1.2 ${p.theme.uiFont}`, color: p.theme.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
  const val: CSSProperties = { font: `500 10.5px/1 ${MONO}`, color: p.theme.ink, opacity: 0.75 }
  const range = (value: number, min: number, max: number, step: number, set: (v: number) => void, label: string): ReactElement => (
    <input
      type="range" min={min} max={max} step={step} value={value} aria-label={label}
      onChange={(e) => set(Number(e.target.value))}
      style={{ gridColumn: '1 / 3', width: '100%', height: 14, margin: 0, accentColor: p.accent, cursor: 'ew-resize' }}
    />
  )
  const toggle = (on: boolean, set: (on: boolean) => void, label: string): ReactElement => (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)}
      style={{ width: 28, height: 16, borderRadius: 8, border: `1px solid ${on ? p.accent : p.rule}`, background: on ? p.accent : 'transparent', position: 'relative', cursor: 'pointer', padding: 0, transition: 'background 160ms ease-out, border-color 160ms ease-out' }}
    >
      <span style={{ position: 'absolute', top: 2, left: on ? 14 : 2, width: 10, height: 10, borderRadius: 5, background: on ? p.theme.paper : p.soft, transition: 'left 160ms cubic-bezier(0.2, 0.8, 0.2, 1)' }} />
    </button>
  )
  const seg: CSSProperties = { flex: 1, height: 22, border: `1px solid ${p.rule}`, background: 'transparent', cursor: 'pointer', font: `500 9.5px/1 ${MONO}`, letterSpacing: '0.12em', textTransform: 'uppercase', color: p.theme.ink, padding: 0 }
  return (
    <div
      data-ui
      role="dialog"
      aria-label="Tweaks"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{
        position: 'absolute', top: 60, right: 14, width: 214, maxHeight: 'calc(100% - 120px)', overflowY: 'auto', padding: '12px 13px 6px',
        background: `color-mix(in srgb, ${p.theme.paper} 96%, transparent)`, border: `1px solid ${p.rule}`, boxShadow: '0 6px 22px rgba(0,0,0,0.08)',
        cursor: 'default', animation: 'fig-tweaks-in 220ms cubic-bezier(0.2, 0.8, 0.2, 1)'
      }}
    >
      <style>{'@keyframes fig-tweaks-in { from { opacity: 0; transform: translateY(-4px) } } @media (prefers-reduced-motion: reduce) { [data-ui] { animation: none !important } }'}</style>
      {p.isolated && (
        <div style={{ ...row, marginBottom: 12 }}>
          <span style={name}>Showing {p.isolated}</span>
          <button type="button" onClick={p.onShowAll} style={{ ...seg, flex: 'none', padding: '0 8px' }}>Show all</button>
        </div>
      )}
      {p.tweaks.length > 0 && (
        <>
          <div style={head}>This figure</div>
          {p.tweaks.map((t) => {
            const v = p.values[t.id] ?? t.value
            return t.kind === 'toggle' ? (
              <div key={t.id} style={row}>
                <span style={name}>{t.label}</span>
                {toggle(v >= 0.5, (on) => p.onTweak(t.id, on ? 1 : 0), t.label)}
              </div>
            ) : (
              <div key={t.id} style={row}>
                <span style={name}>{t.label}</span>
                <span style={val}>{tweakText(t, v)}</span>
                {range(v, Math.min(t.min, t.max), Math.max(t.min, t.max), Math.abs(t.max - t.min) / 200, (x) => p.onTweak(t.id, x), t.label)}
              </div>
            )
          })}
          <div style={{ height: 1, background: p.rule, margin: '4px 0 11px', opacity: 0.6 }} />
        </>
      )}
      <div style={head}>View</div>
      <div style={{ display: 'flex', marginBottom: 11 }}>
        {(Object.keys(VIEWS) as ViewName[]).map((n, i) => (
          <button
            key={n} type="button" aria-pressed={p.view.angle === n} onClick={() => p.onAngle(n)}
            style={{ ...seg, marginLeft: i ? -1 : 0, background: p.view.angle === n ? `color-mix(in srgb, ${p.accent} 14%, transparent)` : 'transparent', borderColor: p.view.angle === n ? p.accent : p.rule, position: p.view.angle === n ? 'relative' : undefined }}
          >
            {n}
          </button>
        ))}
      </div>
      <div style={row}>
        <span style={name}>Take apart</span>
        <span style={val}>{Math.round(p.apart * 100)}%</span>
        {range(p.apart, 0, 1, 0.01, p.onApart, 'Take apart')}
      </div>
      <div style={row}>
        <span style={name}>Motion speed</span>
        <span style={val}>{p.view.speed === 0 ? 'still' : `${p.view.speed.toFixed(1)}×`}</span>
        {range(p.view.speed, 0, 2, 0.1, (x) => p.onView({ speed: x }), 'Motion speed')}
      </div>
      <div style={row}>
        <span style={name}>Line weight</span>
        <span style={val}>{p.view.lineWeight.toFixed(1)}</span>
        {range(p.view.lineWeight, 0.6, 2.4, 0.1, (x) => p.onView({ lineWeight: x }), 'Line weight')}
      </div>
      <div style={row}>
        <span style={name}>Labels</span>
        {toggle(p.view.labels, (on) => p.onView({ labels: on }), 'Labels')}
      </div>
      <div style={row}>
        <span style={name}>Turntable</span>
        {toggle(p.view.turntable, (on) => p.onView({ turntable: on }), 'Turntable')}
      </div>
      <div style={{ display: 'flex', gap: 6, margin: '4px 0 6px' }}>
        <button type="button" onClick={p.onReset} style={seg}>Reset all</button>
        <button type="button" onClick={p.onClose} style={seg}>Close</button>
      </div>
      <div style={{ font: `400 9.5px/1.45 ${MONO}`, color: p.soft, margin: '6px 0 4px' }}>
        Drag a part that moves · click a part to see it alone · keys: arrows, E, L, T, R
      </div>
    </div>
  )
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function addLabel(w: World, op: LabelOp, theme: Theme, host: HTMLDivElement, svg: SVGSVGElement): void {
  const old = w.labels.get(op.part)
  if (old) {
    old.div.remove()
    old.line.remove()
    old.halo.remove()
    old.dot.remove()
  }
  const lineColor = cssOf(w.tones.line)
  // A paper pill in the theme's hand, so the label reads over the figure and the paper alike.
  const div = document.createElement('div')
  div.textContent = op.text
  Object.assign(div.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    fontFamily: theme.font,
    fontSize: `${Math.round(15 * theme.fontScale)}px`,
    lineHeight: '1.08',
    color: theme.ink,
    whiteSpace: 'normal',
    overflowWrap: 'break-word',
    maxWidth: '200px',
    padding: '2px 9px 3px',
    borderRadius: '11px',
    background: `color-mix(in srgb, ${theme.paper} 94%, transparent)`,
    border: `1px solid ${cssOf(w.tones.crease)}`,
    transition: 'opacity 160ms ease-out'
  } satisfies Partial<CSSStyleDeclaration>)
  host.appendChild(div)
  const halo = document.createElementNS(SVG_NS, 'path')
  halo.setAttribute('fill', 'none')
  halo.setAttribute('stroke', theme.paper)
  halo.setAttribute('stroke-width', '4')
  halo.setAttribute('stroke-opacity', '0.75')
  halo.setAttribute('stroke-linecap', 'round')
  halo.setAttribute('stroke-linejoin', 'round')
  const line = document.createElementNS(SVG_NS, 'path')
  line.setAttribute('fill', 'none')
  line.setAttribute('stroke', lineColor)
  line.setAttribute('stroke-width', '1')
  line.setAttribute('stroke-linecap', 'round')
  line.setAttribute('stroke-linejoin', 'round')
  for (const p of [halo, line]) {
    p.setAttribute('pathLength', '1')
    p.setAttribute('stroke-dasharray', '1 1')
  }
  // The dot on the part is the one place a callout uses the accent.
  const dot = document.createElementNS(SVG_NS, 'circle')
  dot.setAttribute('r', '2.8')
  dot.setAttribute('fill', cssOf(w.tones.accent))
  dot.setAttribute('stroke', theme.paper)
  dot.setAttribute('stroke-width', '1.4')
  // Hidden until the first layout pass positions them.
  line.style.visibility = 'hidden'
  halo.style.visibility = 'hidden'
  dot.style.visibility = 'hidden'
  svg.append(halo, line, dot)
  // Motion: the dot lands on the part, the leader draws out to the label, and the pill fades in at its end.
  const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
  dot.animate([{ r: '0' }, { r: '2.8' }], { duration: 240, delay: 300, easing: ease, fill: 'backwards' })
  for (const p of [halo, line]) p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 380, delay: 360, easing: ease, fill: 'backwards' })
  div.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 560, easing: 'ease-out', fill: 'backwards' })
  w.labels.set(op.part, { op, div, line, halo, dot })
}

const tmp = new THREE.Vector3()
const tmpBox = new THREE.Box3()

interface ScreenBox {
  top: number
  bottom: number
  left: number
  right: number
}

function projectBox(box: THREE.Box3, camera: THREE.Camera, width: number, height: number): ScreenBox {
  let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity
  for (let i = 0; i < 8; i++) {
    tmp.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera)
    const x = (tmp.x * 0.5 + 0.5) * width
    const y = (-tmp.y * 0.5 + 0.5) * height
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
    left = Math.min(left, x)
    right = Math.max(right, x)
  }
  return { top, bottom, left, right }
}

/**
 * Places labels in left/right columns beside the model (wrapping to fit the free space), with leader lines to
 * their parts. Each label keeps its column; positions glide instead of jumping, so nothing flickers while the model
 * turns. While one part is isolated, the other labels fade back.
 */
function layoutLabels(w: World, host: HTMLDivElement): void {
  if (w.labels.size === 0 || !w.labelsOn) return
  const r = host.getBoundingClientRect()
  const height = r.height
  // The open Tweaks panel takes the right of the stage.
  const width = r.width - w.shiftPx
  const sb = w.screenBox ?? { top: height * 0.2, bottom: height * 0.8, left: width * 0.35, right: width * 0.65 }
  const mid = (sb.left + sb.right) / 2
  // The card's captions own the top and bottom strips.
  const topEdge = 32, bottomEdge = height - 40
  // Room beside the model for each column (labels wrap to fit; never narrower than 96px).
  const roomLeft = Math.max(96, Math.min(210, sb.left - 30))
  const roomRight = Math.max(96, Math.min(210, width - sb.right - 30))
  type Item = { el: LabelEl; px: number; py: number; target: number; lw: number; lh: number }
  const items: Item[] = []
  const counts = { left: 0, right: 0 }
  for (const el of w.labels.values()) if (el.side === 'left' || el.side === 'right') counts[el.side]++
  for (const el of w.labels.values()) {
    const g = w.parts.get(el.op.part)
    if (!g) {
      el.div.style.display = 'none'
      el.line.style.visibility = 'hidden'
      el.halo.style.visibility = 'hidden'
      el.dot.style.visibility = 'hidden'
      continue
    }
    // The part itself, not the parts attached to it: a column's callout lands on the column.
    g.updateWorldMatrix(true, false)
    tmpBox.copy(ownBox(g, g.matrixWorld))
    if (tmpBox.isEmpty()) tmpBox.setFromObject(g)
    tmpBox.getCenter(tmp)
    tmp.project(w.camera)
    const px = (tmp.x * 0.5 + 0.5) * r.width
    const py = (-tmp.y * 0.5 + 0.5) * height
    if (!el.side) {
      // Decide once: the side the part is on, else (parts near the middle) whichever column has fewer labels.
      // Labels asked for above or below go to a column too: the card's captions live there.
      if (el.op.side === 'left' || el.op.side === 'right') el.side = el.op.side
      else if (Math.abs(px - mid) > (sb.right - sb.left) * 0.12) el.side = px < mid ? 'left' : 'right'
      else el.side = counts.left <= counts.right ? 'left' : 'right'
      counts[el.side as 'left' | 'right']++
    }
    const faded = (data(g).ghosted ?? false) ? '0.25' : '1'
    el.div.style.display = 'block'
    el.div.style.opacity = faded
    el.line.style.opacity = faded
    el.dot.style.opacity = faded
    el.div.style.maxWidth = `${el.side === 'left' ? roomLeft : roomRight}px`
    el.line.style.visibility = 'visible'
    el.halo.style.visibility = 'visible'
    el.dot.style.visibility = 'visible'
    items.push({ el, px, py, target: py, lw: el.div.offsetWidth, lh: el.div.offsetHeight })
  }
  for (const side of ['left', 'right'] as const) {
    const col = items.filter((i) => i.el.side === side).sort((a, b) => a.py - b.py)
    // Stack without overlaps, then pull the whole column back inside the card.
    let prevBottom = -Infinity
    for (const it of col) {
      const top = Math.max(it.py - it.lh / 2, prevBottom + 7)
      it.target = top + it.lh / 2
      prevBottom = top + it.lh
    }
    const overflow = prevBottom - bottomEdge
    if (overflow > 0) for (const it of col) it.target -= overflow
    const underflow = topEdge - (col[0] ? col[0].target - col[0].lh / 2 : topEdge)
    if (underflow > 0) for (const it of col) it.target += underflow
  }
  for (const it of items) {
    const el = it.el
    const ty = it.target
    const lx = el.side === 'left' ? Math.max(12, sb.left - 22 - it.lw) : Math.min(width - it.lw - 12, sb.right + 22)
    // Glide toward the target instead of jumping.
    el.y = el.y === undefined ? ty : el.y + (ty - el.y) * 0.18
    el.x = el.x === undefined ? lx : el.x + (lx - el.x) * 0.18
    const y = el.y, x = el.x
    // An elbow leader: a short level stub off the pill, then straight to the part.
    const ax = el.side === 'left' ? x + it.lw + 2 : x - 2
    const kx = el.side === 'left' ? ax + 12 : ax - 12
    el.div.style.transform = `translate(${x.toFixed(1)}px, ${(y - it.lh / 2).toFixed(1)}px)`
    const d = `M${ax.toFixed(1)} ${y.toFixed(1)}L${kx.toFixed(1)} ${y.toFixed(1)}L${it.px.toFixed(1)} ${it.py.toFixed(1)}`
    el.line.setAttribute('d', d)
    el.halo.setAttribute('d', d)
    el.dot.setAttribute('cx', it.px.toFixed(1))
    el.dot.setAttribute('cy', it.py.toFixed(1))
  }
}
