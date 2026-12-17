export type Vec3 = [number, number, number]

export type NodeShape =
  | 'box' | 'rounded' | 'circle' | 'ellipse' | 'diamond' | 'pill' | 'text' | 'hexagon' | 'triangle'
  | 'parallelogram' | 'cylinder' | 'cloud' | 'document' | 'star' | 'person'
export type PartKind =
  | 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus' | 'capsule'
  | 'rounded' | 'wedge' | 'hemisphere' | 'tube' | 'wheel' | 'profile' | 'lathe'
  /* Detailed ready-made parts: Margin draws their small features (screws, ticks, teeth, slots). */
  | 'plate' | 'screw' | 'knob' | 'dial' | 'gear' | 'spring' | 'ruler' | 'grille' | 'button' | 'screen' | 'handle' | 'fan' | 'pipe'
/** Which face of another part a part sits on (front = toward the viewer, +z); inside = standing on its floor, within it. */
export type AttachSide = 'top' | 'bottom' | 'left' | 'right' | 'front' | 'back' | 'center' | 'inside'
export type PartMaterial = 'matte' | 'metal' | 'glass' | 'glow' | 'rubber'
export type MarkKind = 'circle' | 'box' | 'underline' | 'arrow' | 'badge' | 'note'
export type AnimKind = 'spin' | 'bob' | 'pulse'
export type Side = 'left' | 'right' | 'top' | 'bottom'
/** Any name: resolved against the hand-drawn library (iconSet.ts) by name, alias or meaning when drawn. */
export type IconName = string

/** Ready-made explainer layouts: the model writes a header and entries, Margin places everything. */
export type ExplainerKind = 'list' | 'steps' | 'compare' | 'proscons' | 'timeline' | 'cycle' | 'hub' | 'funnel' | 'quadrant' | 'stats'
export type EntrySlot = 'item' | 'step' | 'left' | 'right' | 'pro' | 'con' | 'event' | 'stage' | 'spoke' | 'level' | 'cell' | 'stat'

export interface TitleOp { op: 'title'; text: string }
export interface ModeOp { op: 'mode'; mode: '2d' | '3d' }
/** Screen region (normalized 0-1000) the question is about. */
export interface FocusOp { op: 'focus'; x: number; y: number; w: number; h: number }
/** 2D canvas is 100 x 75 units. */
export interface NodeOp {
  op: 'node'; id: string; label: string; x: number; y: number
  shape?: NodeShape; w?: number; h?: number; color?: string
  /** Soft background tint inside the node. */
  fill?: string
}
export interface ArrowOp {
  op: 'arrow'; from: string; to: string; label?: string
  curve?: number; dashed?: boolean; both?: boolean; color?: string
  route?: 'straight' | 'curve' | 'elbow'; head?: 'end' | 'both' | 'none'; thick?: boolean
}
/** Free quadratic curve from (x1,y1) to (x2,y2) bending toward (cx,cy). */
export interface CurveOp { op: 'curve'; x1: number; y1: number; cx: number; cy: number; x2: number; y2: number; arrow?: boolean; dashed?: boolean; color?: string }
/** A labeled container drawn behind the nodes inside it. */
export interface GroupOp { op: 'group'; id: string; label: string; x: number; y: number; w: number; h: number; color?: string }
/** Free-form SVG path (canvas units); only path commands and numbers are allowed. */
export interface PathOp { op: 'path'; d: string; color?: string; fill?: string }
/**
 * A free illustration shape (canvas units): circle (x y = center, w = diameter), ellipse (x y = center, w h),
 * rect (x y = top-left, w h, round = corner radius) or poly (closed outline through points).
 */
export interface FigOp {
  op: 'fig'; kind: 'circle' | 'ellipse' | 'rect' | 'poly'; x: number; y: number; w: number; h: number
  points?: [number, number][]; color?: string; fill?: string; dashed?: boolean; hatch?: boolean; round?: number
}
/** The drawer decided a sketch wouldn't help. */
export interface NoneOp { op: 'none' }
export interface LineOp { op: 'line'; x1: number; y1: number; x2: number; y2: number; dashed?: boolean; color?: string }
export interface TextOp { op: 'text'; text: string; x: number; y: number; size?: number; color?: string }
export interface IconOp { op: 'icon'; name: IconName; x: number; y: number; size?: number }
export interface PartOp {
  op: 'part'; id: string; kind: PartKind; size: Vec3; pos: Vec3
  rot?: Vec3; color?: string; parent?: string
  mat?: PartMaterial
  /** Corner radius (rounded) or edge bevel (profile). */
  round?: number
  /** cylinder/tube/lathe: only this many degrees of the circle (a curved shell, e.g. a heat shield). */
  arc?: number
  /** Also draw a mirror copy across this plane through the parent's origin (x: left/right twins). */
  mirror?: 'x' | 'y' | 'z'
  /** Draw N copies evenly around the parent's vertical axis (fins, legs, engines, spokes). */
  ring?: number
  /** profile: x,y outline extruded along z. lathe: radius,y outline spun around y. */
  points?: [number, number][]
  /** Sits flush on this part's face (`at`, default top); `pos` is then an offset from the centered spot. */
  on?: string
  at?: AttachSide
  /** pipe: the 3D route it follows. */
  path?: Vec3[]
  /** gear teeth, spring coils, fan blades. */
  count?: number
}
export interface LabelOp { op: 'label'; part: string; text: string; side?: Side }
export interface AnimOp { op: 'anim'; part: string; kind: AnimKind; axis?: 'x' | 'y' | 'z'; speed?: number }
export interface CameraOp { op: 'camera'; pos: Vec3 }
/** The figure comes apart when hovered (the Take apart button is always there). */
export interface ExplodeOp { op: 'explode' }
/**
 * What a part does as the figure's control goes from 0 to 1: slide `by` units along `axis`, turn `by` degrees
 * about `axis`, swing a dial's needle `by` degrees, or light up in the accent color.
 */
export interface ActOp {
  op: 'act'; part: string; kind: 'slide' | 'turn' | 'needle' | 'glow'; axis?: 'x' | 'y' | 'z'; by?: number
  /** Driven by this tweak instead of the figure's main control. */
  with?: string
}
/**
 * An extra live control in the figure's Tweaks panel: a slider from `min` to `max` (starting at `value`), or an
 * on/off switch. Acts with `with=ID` follow it, and a readout shows it with {ID}.
 */
export interface TweakOp { op: 'tweak'; id: string; kind: 'slider' | 'toggle'; label: string; min: number; max: number; value: number; unit?: string }
/** How the reader drives the acts: a slider, an on/off button, hovering the figure, or a calm automatic loop. */
export interface ControlOp { op: 'control'; kind: 'slider' | 'button' | 'hover' | 'loop'; label?: string; off?: string }
/** Live caption in the card's corner; "{a..b}" becomes a number that follows the control. */
export interface ReadoutOp { op: 'readout'; text: string }
/** Short instruction in the card's other corner. */
export interface HintOp { op: 'hint'; text: string }
/** A mark drawn on the real screen; coordinates are normalized 0-1000. */
export interface MarkOp { op: 'mark'; kind: MarkKind; x: number; y: number; w: number; h: number; text?: string; /** UI element id (e12 → 12) to snap to. */ target?: number; /** Words on screen to circle (matched by OCR). */ find?: string; /** Detected icon id (i7 → 7). */ icon?: number; /** What the mark points at, for refining a rough box. */ what?: string }
export interface ChipOp { op: 'chip'; text: string }
/** Starts an explainer layout. `a`/`b`: compare's two sides, or quadrant's axis names. `icon`: hub's center. */
export interface ExplainerOp { op: 'explainer'; kind: ExplainerKind; title?: string; a?: string; b?: string; icon?: string; iconA?: string; iconB?: string }
/** One entry of the current explainer. `text` is the main label (a date for events, the number for stats). */
export interface EntryOp { op: 'entry'; slot: EntrySlot; text: string; detail?: string; icon?: string }

export type SceneOp =
  | TitleOp | ModeOp | FocusOp | NodeOp | ArrowOp | LineOp | TextOp | IconOp
  | CurveOp | GroupOp | PathOp | FigOp | NoneOp
  | PartOp | LabelOp | AnimOp | CameraOp | MarkOp | ChipOp
  | ExplodeOp | ActOp | ControlOp | ReadoutOp | HintOp | TweakOp
  | ExplainerOp | EntryOp
