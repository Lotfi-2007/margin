import { useEffect, useRef, useState, type ReactElement } from 'react'
import { IPC } from '@shared/ipc'
import type { MarkOp } from '@shared/scene/types'
import { useTheme } from '../theme/useTheme'
import { labelAnchor, markGeometry, markPaths } from '../sketch/marks'
import { Flyers } from './Flyers'
import './overlay.css'

/** How long the pen lingers on a finished mark before going back to the mouse. */
const PEN_LINGER_MS = 320
/** Your own ink, kept apart from Margin's terracotta marks. */
const INK_COLOR = '#2f6fd1'

type Pt = [number, number]

/** Smooth SVG path through the points of a hand-drawn stroke. */
function inkPath(p: Pt[]): string {
  if (p.length === 0) return ''
  if (p.length < 3) return `M${p[0][0]} ${p[0][1]} ` + p.map((q) => `L${q[0]} ${q[1]}`).join(' ')
  let d = `M${p[0][0]} ${p[0][1]}`
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2
    d += ` Q${p[i][0]} ${p[i][1]} ${mx} ${my}`
  }
  const last = p[p.length - 1]
  return d + ` L${last[0]} ${last[1]}`
}

interface LiveMark {
  key: number
  mark: MarkOp
  badge: number
  fading: boolean
}

interface BuddyPos {
  visible: boolean
  x?: number
  y?: number
  color?: string
  mode?: 'follow' | 'pen'
}

/**
 * The buddy cursor. A spring carries it toward its target every frame (the mouse, or a mark it is drawing), so it
 * trails the real cursor like a companion and leans a little into fast moves. It stops animating once settled.
 */
function BuddyCursor({ x, y, color, pen, visible }: { x: number; y: number; color: string; pen: boolean; visible: boolean }): ReactElement {
  const el = useRef<HTMLDivElement>(null)
  const target = useRef({ x, y })
  const state = useRef<{ x: number; y: number; vx: number; vy: number; lean: number; raf: number; last: number } | null>(null)
  target.current = { x, y }
  useEffect(() => {
    if (!state.current) state.current = { x, y, vx: 0, vy: 0, lean: 0, raf: 0, last: 0 }
    const s = state.current
    if (s.raf) return
    s.last = performance.now()
    const step = (now: number): void => {
      const dt = Math.min(0.032, (now - s.last) / 1000)
      s.last = now
      const t = target.current
      // Stiff but a touch under-damped: quick to follow, with the faintest settle.
      const k = 380, c = 2 * Math.sqrt(k) * 0.86
      s.vx += (k * (t.x - s.x) - c * s.vx) * dt
      s.vy += (k * (t.y - s.y) - c * s.vy) * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      const leanTo = Math.max(-1, Math.min(1, s.vx / 1800))
      s.lean += (leanTo - s.lean) * Math.min(1, dt * 12)
      if (el.current) el.current.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) rotate(${(s.lean * 14).toFixed(2)}deg)`
      const settled = Math.abs(t.x - s.x) < 0.2 && Math.abs(t.y - s.y) < 0.2 && Math.abs(s.vx) + Math.abs(s.vy) < 2
      s.raf = settled ? 0 : requestAnimationFrame(step)
    }
    s.raf = requestAnimationFrame(step)
  }, [x, y])
  useEffect(() => () => {
    if (state.current?.raf) cancelAnimationFrame(state.current.raf)
  }, [])
  return (
    <div ref={el} className={`ov-buddy${visible ? '' : ' is-hidden'}`} style={{ transform: `translate(${x}px, ${y}px)` }}>
      {/* Pointer: a rounded arrowhead with a white rim; its tip is the anchor. */}
      <svg width="26" height="26" viewBox="0 0 26 26" className={pen ? 'is-off' : ''} style={{ translate: '-3px -3px', transformOrigin: '3px 3px' }}>
        <path d="M3 3 L22 10.4 L12.8 13.2 L9.8 22.4 Z" fill={color} stroke="#fff" strokeWidth={2.6} strokeLinejoin="round" paintOrder="stroke" />
      </svg>
      {/* Pen: same color and rim, nib on the anchor. */}
      <svg width="30" height="30" viewBox="0 0 30 30" className={pen ? '' : 'is-off'} style={{ translate: '-5px -25px', transformOrigin: '5px 25px' }}>
        <path d="M5 25 L7.6 18.2 L20 5.8 Q21.6 4.2 23.2 5.8 L24.2 6.8 Q25.8 8.4 24.2 10 L11.8 22.4 Z" fill={color} stroke="#fff" strokeWidth={2.4} strokeLinejoin="round" paintOrder="stroke" />
        <path d="M5 25 L7.6 18.2 L11.8 22.4 Z" fill="#fbf8f0" stroke="#fff" strokeWidth={1.2} strokeLinejoin="round" />
        <path d="M5 25 L6.3 21.6 L8.4 23.7 Z" fill="#2b2b2b" />
      </svg>
    </div>
  )
}

/** How long each kind of mark takes to draw (ms): quick ticks, slower loops. */
const DRAW_MS: Record<MarkOp['kind'], number> = { circle: 640, box: 620, underline: 360, arrow: 520, badge: 0, note: 0 }

/** Full-screen, click-through layer: hand-drawn marks (kept until cleared) and the buddy cursor. */
export function Overlay(): ReactElement {
  const theme = useTheme()
  const themeRef = useRef(theme)
  themeRef.current = theme
  const traceRaf = useRef(0)
  const [marks, setMarks] = useState<LiveMark[]>([])
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const [buddy, setBuddy] = useState<BuddyPos>({ visible: false })
  const [visit, setVisit] = useState<{ x: number; y: number } | null>(null)
  const visitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // "Draw while talking": strokes in window pixels; `inking` while the talk keys are held.
  const [inking, setInking] = useState(false)
  const [ink, setInk] = useState<Pt[][]>([])
  const [inkFading, setInkFading] = useState(false)
  const inkRef = useRef<Pt[][]>([])
  const drawing = useRef(false)

  useEffect(() => {
    document.body.style.background = 'transparent'
    let key = 0
    let badges = 0
    const onResize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    const offMark = window.margin.on(IPC.overlayMark, ({ mark }: { mark: MarkOp }) => {
      const k = ++key
      const badge = mark.kind === 'badge' ? ++badges : 0
      setMarks((m) => [...m, { key: k, mark, badge, fading: false }])
      // The buddy picks up the pen and traces the mark as it is drawn, then goes back to the mouse.
      const W = window.innerWidth, H = window.innerHeight
      const g = markGeometry(mark, W, H)
      if (visitTimer.current) clearTimeout(visitTimer.current)
      cancelAnimationFrame(traceRaf.current)
      const main = mark.kind === 'badge' || mark.kind === 'note' ? null : markPaths(mark, themeRef.current, W, H)[0]
      if (main) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.setAttribute('d', main.d)
        const len = path.getTotalLength()
        const at = performance.now(), dur = DRAW_MS[mark.kind]
        const step = (now: number): void => {
          const k = Math.min(1, (now - at) / dur)
          // Same easing as the stroke, so the nib stays on the line's growing end.
          const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
          const pt = path.getPointAtLength(len * e)
          setVisit({ x: pt.x, y: pt.y })
          if (k < 1) traceRaf.current = requestAnimationFrame(step)
          else visitTimer.current = setTimeout(() => setVisit(null), PEN_LINGER_MS)
        }
        traceRaf.current = requestAnimationFrame(step)
      } else {
        setVisit({ x: g.x + g.w / 2 + 10, y: g.y + g.h / 2 + 10 })
        visitTimer.current = setTimeout(() => setVisit(null), 600)
      }
    })
    // The user's own ink fades the same way as Margin's marks.
    const fadeInk = (): void => {
      setInkFading(true)
      setTimeout(() => {
        inkRef.current = []
        setInk([])
        setInkFading(false)
      }, 600)
    }
    const offClear = window.margin.on(IPC.overlayClear, (p?: { instant?: boolean }) => {
      badges = 0
      if (p?.instant) {
        setMarks([])
        return
      }
      setMarks((m) => m.map((x) => ({ ...x, fading: true })))
      setTimeout(() => setMarks((m) => m.filter((x) => x.fading === false)), 820)
    })
    const offInkStart = window.margin.on('ink:start', () => {
      inkRef.current = []
      setInk([])
      setInkFading(false)
      setInking(true)
    })
    const offInkStop = window.margin.on('ink:stop', () => {
      drawing.current = false
      setInking(false)
      const W = window.innerWidth, H = window.innerHeight
      const strokes = inkRef.current
        .filter((s) => s.length > 0)
        .map((s) => ({ points: s.map(([x, y]) => [Math.round((x / W) * 1000), Math.round((y / H) * 1000)]) }))
      window.margin.send('ink:strokes', strokes)
    })
    const offInkClear = window.margin.on('ink:clear', fadeInk)
    const offBuddy = window.margin.on('buddy:pos', (p: BuddyPos) => setBuddy(p))
    return () => {
      window.removeEventListener('resize', onResize)
      offMark()
      offClear()
      offBuddy()
      offInkStart()
      offInkStop()
      offInkClear()
    }
  }, [])

  const showBuddy = buddy.visible && buddy.x !== undefined && buddy.y !== undefined
  const bx = visit ? visit.x : (buddy.x ?? 0) + 16
  const by = visit ? visit.y : (buddy.y ?? 0) + 12

  const inkDown = (e: React.PointerEvent): void => {
    if (!inking || e.button !== 0) return
    drawing.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    inkRef.current = [...inkRef.current, [[e.clientX, e.clientY]]]
    setInk(inkRef.current)
  }
  const inkMove = (e: React.PointerEvent): void => {
    if (!drawing.current) return
    const strokes = inkRef.current
    const cur = strokes[strokes.length - 1]
    const last = cur[cur.length - 1]
    if (Math.hypot(e.clientX - last[0], e.clientY - last[1]) < 3) return
    inkRef.current = [...strokes.slice(0, -1), [...cur, [e.clientX, e.clientY]]]
    setInk(inkRef.current)
  }
  const inkUp = (): void => {
    drawing.current = false
  }

  const hl = theme.highlight
  const cssVars = { '--ov-hl': hl, '--ov-ink': INK_COLOR, '--ov-hand': theme.font } as React.CSSProperties
  return (
    <div style={cssVars}>
      <Flyers />
      {inking && (
        // Catches the mouse only while the talk keys are held; otherwise the overlay is click-through.
        <div
          onPointerDown={inkDown}
          onPointerMove={inkMove}
          onPointerUp={inkUp}
          onPointerCancel={inkUp}
          style={{ position: 'fixed', inset: 0, cursor: 'crosshair', background: 'rgba(0,0,0,0.012)' }}
        />
      )}
      {inking && (
        <>
          <div className="ov-inkframe" />
          <div className="ov-inkhint">
            <i />
            Draw to point at things · let go of the keys to send
          </div>
        </>
      )}
      <svg width={size.w} height={size.h} className="ov-marks">
        <g className="ov-ink" style={{ opacity: inkFading ? 0 : 1 }}>
          {ink.map((stroke, i) => (
            <g key={`ink${i}`}>
              <path d={inkPath(stroke)} stroke="#fff" strokeOpacity={0.9} strokeWidth={8.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <path d={inkPath(stroke)} stroke={INK_COLOR} strokeWidth={4.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          ))}
        </g>
        {marks.map(({ key, mark, fading }, idx) => {
          if (mark.kind === 'badge' || mark.kind === 'note') return null
          const dur = DRAW_MS[mark.kind]
          // Marks cleared together leave one after another, newest last.
          const leave = fading ? { transitionDelay: `${Math.min(idx, 8) * 40}ms` } : undefined
          return (
            <g key={key} className={`ov-mark${fading ? ' is-fading' : ''}`} style={leave}>
              {markPaths(mark, theme, size.w, size.h).map((p, i) => {
                // An arrow's head is drawn once its shaft arrives.
                const timing = { '--d': `${i === 0 ? dur : 220}ms`, '--delay': `${i === 0 ? 0 : dur * 0.8}ms` } as React.CSSProperties
                return (
                  <g key={i}>
                    <path d={p.d} stroke="#fff" strokeOpacity={0.92} strokeWidth={p.strokeWidth + 4} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="ov-stroke" style={timing} />
                    <path d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="ov-stroke" style={timing} />
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>
      {marks.map(({ key, mark, badge, fading }, idx) => {
        const g = markGeometry(mark, size.w, size.h)
        const fade = fading ? ' is-fading' : ''
        const leave = fading ? `${Math.min(idx, 8) * 40}ms` : undefined
        if (mark.kind === 'badge') {
          return (
            <div key={key} className={`ov-html ov-badge${fade}`} style={{ transform: `translate(${g.x + g.w / 2 - 15}px, ${g.y + g.h / 2 - 15}px)`, transitionDelay: leave }}>
              {badge}
            </div>
          )
        }
        if (mark.kind === 'note') {
          if (!mark.text) return null
          return (
            <div key={key} className={`ov-html ov-note${fade}`} style={{ transform: `translate(${g.x + g.w / 2}px, ${g.y + g.h / 2}px) translate(-50%, -50%)`, transitionDelay: leave }}>
              {mark.text}
            </div>
          )
        }
        if (!mark.text) return null
        const a = labelAnchor(mark, size.w, size.h, 24)
        // The label pops in as its stroke finishes.
        return (
          <div
            key={key}
            className={`ov-html ov-label${fade}`}
            style={{ transform: `translate(${a.x}px, ${a.y}px) translateY(-50%)`, transitionDelay: leave, ['--delay' as string]: `${DRAW_MS[mark.kind] * 0.7}ms` }}
          >
            {mark.text}
          </div>
        )
      })}
      {showBuddy && <BuddyCursor x={bx} y={by} color={buddy.color ?? theme.accent} pen={Boolean(visit) || buddy.mode === 'pen'} visible={buddy.visible} />}
    </div>
  )
}
