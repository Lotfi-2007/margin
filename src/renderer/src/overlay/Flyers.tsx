import { useEffect, useRef, useState, type ReactElement } from 'react'

interface Flight {
  key: string
  img: string
  from: { x: number; y: number; w: number; h: number }
  to: { x: number; y: number }
  dir: 'in' | 'out'
  ms: number
}

/**
 * Each layer below is anchored on the notch, so shrinking carries the window straight into it. Each runs one
 * continuous two-point animation with its own easing (only transform and opacity), which keeps it smooth:
 * the twist eases in and out, the pull speeds up like gravity, the width collapses faster, and it burns out last.
 */
const LAYERS: { frames: Keyframe[]; easing: string }[] = [
  { frames: [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-18deg)' }], easing: 'cubic-bezier(0.45, 0, 0.55, 1)' },
  { frames: [{ transform: 'scale(1)' }, { transform: 'scale(0.02)' }], easing: 'cubic-bezier(0.64, 0, 0.78, 0)' },
  { frames: [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0.4)' }], easing: 'cubic-bezier(0.5, 0, 0.75, 0)' },
  { frames: [{ opacity: 1 }, { opacity: 0 }], easing: 'cubic-bezier(0.95, 0, 1, 0.6)' }
]
const GLOW = { frames: [{ opacity: 0 }, { opacity: 0.7 }], easing: 'cubic-bezier(0.6, 0, 0.9, 0.4)' }

/** A window's picture pulled into the notch like light into a black hole (or pushed back out, reversed). */
function Flyer({ f, onDone }: { f: Flight; onDone: () => void }): ReactElement {
  const layers = useRef<(HTMLDivElement | null)[]>([])
  const glow = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    const opts: KeyframeAnimationOptions = { duration: f.ms, fill: 'both', direction: f.dir === 'in' ? 'normal' : 'reverse' }
    const anims = LAYERS.map((l, i) => layers.current[i]?.animate(l.frames, { ...opts, easing: l.easing })).filter(Boolean) as Animation[]
    if (glow.current) anims.push(glow.current.animate(GLOW.frames, { ...opts, easing: GLOW.easing }))
    anims[0]?.finished.then(() => done.current()).catch(() => {})
    return () => anims.forEach((a) => a.cancel())
  }, [f])
  const origin = `${f.to.x - f.from.x}px ${f.to.y - f.from.y}px`
  const gx = `${Math.round(((f.to.x - f.from.x) / f.from.w) * 100)}%`
  const layer = (i: number, child: ReactElement): ReactElement => (
    <div ref={(el) => void (layers.current[i] = el)} style={{ position: 'absolute', inset: 0, transformOrigin: origin, willChange: 'transform, opacity' }}>
      {child}
    </div>
  )
  return (
    <div style={{ position: 'fixed', left: f.from.x, top: f.from.y, width: f.from.w, height: f.from.h, pointerEvents: 'none' }}>
      {layer(
        0,
        layer(
          1,
          layer(
            2,
            layer(
              3,
              <>
                <img src={f.img} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
                <div
                  ref={glow}
                  style={{
                    position: 'absolute',
                    inset: 10,
                    borderRadius: 14,
                    opacity: 0,
                    background: `radial-gradient(ellipse at ${gx} -10%, rgba(255, 214, 190, 0.95), rgba(229, 139, 104, 0.55) 45%, rgba(229, 139, 104, 0) 80%)`
                  }}
                />
              </>
            )
          )
        )
      )}
    </div>
  )
}

/** Thin streaks of light racing from around the window into the notch, and a ring collapsing into it. */
function Pull({ f }: { f: Flight }): ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const anims: Animation[] = []
    el.querySelectorAll<HTMLElement>('[data-streak]').forEach((s, i) => {
      anims.push(s.animate([{ transform: `${s.dataset.rot} scaleX(1)`, opacity: 0.95 }, { transform: `${s.dataset.rot} scaleX(0)`, opacity: 0 }], { duration: (360 + (i % 4) * 50) * (f.ms / 560), delay: (40 + (i % 5) * 50) * (f.ms / 560), easing: 'cubic-bezier(0.6, 0, 0.85, 0.3)', fill: 'both' }))
    })
    const ring = el.querySelector<HTMLElement>('[data-ring]')
    if (ring) anims.push(ring.animate([{ transform: 'translate(-50%, -50%) scale(2.4)', opacity: 0.9 }, { transform: 'translate(-50%, -50%) scale(0.15)', opacity: 0 }], { duration: f.ms * 0.86, delay: f.ms * 0.5, easing: 'cubic-bezier(0.55, 0, 0.8, 0.3)', fill: 'both' }))
    return () => anims.forEach((a) => a.cancel())
  }, [f])
  const streaks = Array.from({ length: 9 }, (_, i) => {
    const px = f.from.x + 10 + ((f.from.w - 20) * ((i * 37) % 100)) / 100
    const py = f.from.y + 10 + ((f.from.h - 20) * ((i * 61 + 17) % 100)) / 100
    const dx = f.to.x - px
    const dy = f.to.y - py
    const len = Math.min(Math.hypot(dx, dy), 140 + (i % 3) * 70)
    return { len, rot: `rotate(${(Math.atan2(dy, dx) * 180) / Math.PI}deg)` }
  })
  return (
    <div ref={ref} style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}>
      {streaks.map((s, i) => (
        <div
          key={i}
          data-streak
          data-rot={s.rot}
          style={{
            position: 'absolute',
            left: f.to.x - s.len,
            top: f.to.y,
            width: s.len,
            height: 2,
            borderRadius: 2,
            transformOrigin: 'right center',
            transform: s.rot,
            opacity: 0,
            background: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,232,218,0.95))'
          }}
        />
      ))}
      <div
        data-ring
        style={{
          position: 'absolute',
          left: f.to.x,
          top: f.to.y,
          width: 110,
          height: 110,
          borderRadius: '50%',
          border: '2px solid rgba(229,139,104,0.9)',
          boxShadow: '0 0 22px rgba(229,139,104,0.7)',
          opacity: 0
        }}
      />
    </div>
  )
}

export function Flyers(): ReactElement {
  const [flights, setFlights] = useState<Flight[]>([])
  useEffect(() => window.margin.on('overlay:fly', (f: Flight) => setFlights((x) => [...x, f])), [])
  return (
    <>
      {flights.map((f) => (
        <div key={f.key}>
          {f.dir === 'in' && <Pull f={f} />}
          <Flyer f={f} onDone={() => setTimeout(() => setFlights((x) => x.filter((y) => y.key !== f.key)), f.dir === 'in' ? 500 : 0)} />
        </div>
      ))}
    </>
  )
}
