import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { SceneOp } from '@shared/scene/types'
import { layout2d, type Rect } from '@shared/scene/layout2d'
import { resolveColor, type Theme } from '../theme/themes'
import { curvePaths, figPaths, groupPaths, pathOpPaths, routePaths, seedFor, shapePaths, type SketchPath } from './roughPaths'
import { explainerLayout } from '@shared/scene/explainer'
import { ExplainerDrawing, IconGlyph, InkWobble } from './explainerDraw'

/** Internal drawing resolution (px per canvas unit); the whole drawing is then scaled to fit. */
const K = 10
/** Node label size in canvas units, before the theme's font scale. */
const BASE_FONT = 4.2 * 0.66
/** Never blow small diagrams up past this label size (px). */
const MAX_LABEL_PX = 24

function Paths({ paths, dashed, delay = 0 }: { paths: SketchPath[]; dashed?: boolean; delay?: number }): ReactElement {
  return (
    <>
      {paths.map((p, i) => (
        <path
          key={i}
          d={p.d}
          stroke={p.stroke}
          strokeWidth={p.strokeWidth}
          fill={p.fill ?? 'none'}
          fillOpacity={p.fillOpacity}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          pathLength={dashed || p.fill ? undefined : 1}
          strokeDasharray={dashed ? '6 5' : undefined}
          className={dashed || p.fill ? 'sketch-fade' : 'sketch-draw'}
          style={{ animationDelay: `${delay + i * 60}ms` }}
        />
      ))}
    </>
  )
}

function Lines(props: { lines: string[]; x: number; y: number; size: number; color: string; theme: Theme; halo?: boolean; bold?: boolean }): ReactElement {
  const lh = props.size * 1.18
  const top = props.y - ((props.lines.length - 1) * lh) / 2
  return (
    <text
      textAnchor="middle"
      dominantBaseline="central"
      fontFamily={props.theme.font}
      fontSize={props.size}
      fontWeight={props.bold ? 700 : undefined}
      fill={props.color}
      stroke={props.halo ? props.theme.paper : undefined}
      strokeWidth={props.halo ? props.size * 0.32 : undefined}
      paintOrder="stroke"
      className="sketch-fade"
    >
      {props.lines.map((l, i) => (
        <tspan key={i} x={props.x} y={top + i * lh}>
          {l}
        </tspan>
      ))}
    </text>
  )
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

/**
 * Live 2D sketch. A layout pass tidies the model's rough scene (no overlaps, routed arrows, free-space labels),
 * then the drawing is fitted to its own bounds. `onBounds` reports the content size so the window can fit it.
 */
export function Scene2D({ ops, theme, fill, onBounds }: { ops: SceneOp[]; theme: Theme; fill?: boolean; onBounds?: (b: Rect, fontUnits: number) => void }): ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 400, h: 300 })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBox({ w: Math.max(160, e.contentRect.width), h: Math.max(120, e.contentRect.height) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const font = BASE_FONT * theme.fontScale
  const layout = useMemo(() => layout2d(ops, { font, charEm: theme.charEm }), [ops, font, theme.charEm])
  // A ready-made explainer (list, steps, compare…) is placed by its own layout; anything else in the scene still
  // goes through the normal layout pass, and the drawing fits both.
  const ex = useMemo(() => explainerLayout(ops, { font, charEm: theme.charEm }), [ops, font, theme.charEm])
  const hasBase = layout.nodes.length + layout.texts.length + layout.icons.length + layout.curves.length + layout.drawings.length + layout.lines.length + layout.groups.length > 0
  const b = ex ? (hasBase ? union(layout.bounds, ex.bounds) : ex.bounds) : layout.bounds

  useEffect(() => {
    if (ex || layout.nodes.length || layout.texts.length || layout.curves.length || layout.drawings.length) onBounds?.(b, font)
  }, [b.x, b.y, b.w, b.h, font]) // eslint-disable-line react-hooks/exhaustive-deps

  const fitW = fill ? box.w : box.w
  const scale = Math.min(fitW / b.w, fill ? box.h / b.h : Infinity, MAX_LABEL_PX / font)
  const drawW = b.w * scale
  const drawH = b.h * scale
  const ox = (fitW - drawW) / 2
  const oy = fill ? (box.h - drawH) / 2 : 0
  const s = scale / K
  const px = (u: number): number => u * K
  const fontPx = font * K

  return (
    <div ref={ref} style={{ width: '100%', height: fill ? '100%' : drawH, position: 'relative' }}>
      <svg width="100%" height="100%" style={{ display: 'block', overflow: 'visible', position: 'absolute', inset: 0 }}>
        <g style={{ transform: `translate(${ox}px, ${oy}px) scale(${s}) translate(${-px(b.x)}px, ${-px(b.y)}px)`, transition: 'transform 380ms ease-out' }}>
          <InkWobble theme={theme} />
          {ex && <ExplainerDrawing ex={ex} theme={theme} K={K} view={s} />}
          {layout.groups.map((g, i) => (
            <g key={`g${g.op.id}`}>
              <Paths paths={groupPaths(g.rect, g.op.color, theme, seedFor(`g${g.op.id}`), K)} dashed />
              <text
                x={px(g.rect.x) + fontPx * 0.6}
                y={px(g.rect.y) - fontPx * 0.25}
                fontFamily={theme.font}
                fontSize={fontPx * 0.9}
                fill={resolveColor(theme, g.op.color, theme.inkSoft)}
                className="sketch-fade"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                {g.op.label}
              </text>
            </g>
          ))}

          {layout.drawings.map((d, i) =>
            d.op === 'fig' ? (
              <Paths key={`f${i}`} paths={figPaths(d, theme, seedFor(`f${i}`), K)} dashed={d.dashed} delay={i * 50} />
            ) : (
              <Paths key={`p${i}`} paths={pathOpPaths(d, theme, seedFor(`p${i}`), K)} delay={i * 50} />
            )
          )}

          {layout.lines.map((l, i) => (
            <Paths key={`l${i}`} paths={shapePaths(l, theme, seedFor(`l${i}`), K)} dashed={l.dashed} />
          ))}

          {layout.curves.map((c, i) => (
            <Paths key={`c${i}`} paths={curvePaths(c, theme, seedFor(`c${i}`), K)} dashed={c.dashed} />
          ))}

          {layout.nodes.map((n) => {
            const shaped = { ...n.op, x: n.cx, y: n.cy, w: n.w, h: n.h }
            const isText = n.op.shape === 'text'
            const isPerson = n.op.shape === 'person'
            const color = resolveColor(theme, n.op.color, theme.ink)
            return (
              <g key={`n${n.op.id}`}>
                <Paths paths={shapePaths(shaped, theme, seedFor(n.op.id), K)} />
                <Lines
                  lines={n.lines}
                  x={px(n.cx)}
                  y={isPerson ? px(n.cy + n.h / 2) - fontPx * 0.9 * n.lines.length : px(n.cy)}
                  size={fontPx}
                  color={isText ? color : theme.ink}
                  theme={theme}
                />
              </g>
            )
          })}

          {layout.arrows.map((r) => (
            <g key={`a${r.op.from}>${r.op.to}`}>
              <Paths paths={routePaths(r, theme, seedFor(`${r.op.from}>${r.op.to}`), K)} dashed={r.op.dashed} />
              {r.label && (
                <Lines lines={r.label.lines} x={px(r.label.cx)} y={px(r.label.cy)} size={fontPx * 0.85} color={theme.inkSoft} theme={theme} halo />
              )}
            </g>
          ))}

          {layout.icons.map((ic, i) => (
            <IconGlyph key={`i${i}`} name={ic.op.name} cx={px(ic.cx)} cy={px(ic.cy)} size={px(ic.size)} color={theme.ink} theme={theme} delay={i * 80} view={s} />
          ))}

          {layout.texts.map((t, i) => (
            <Lines
              key={`t${i}`}
              lines={t.lines}
              x={px(t.cx)}
              y={px(t.cy)}
              size={fontPx * ((t.op.size ?? 4.2) / 4.2) * 1.05}
              color={resolveColor(theme, t.op.color, theme.inkSoft)}
              theme={theme}
              halo
            />
          ))}
        </g>
      </svg>
    </div>
  )
}
