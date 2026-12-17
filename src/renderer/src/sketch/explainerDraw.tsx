import type { ReactElement } from 'react'
import type { CurveOp, FigOp, LineOp } from '@shared/scene/types'
import type { ExplainerLayout, ExText } from '@shared/scene/explainer'
import { resolveIcon } from '@shared/scene/iconSet'
import { resolveColor, type Theme } from '../theme/themes'
import { curvePaths, figPaths, seedFor, shapePaths, type SketchPath } from './roughPaths'
import { ICON_PATHS } from './icons'

function hex(c: string): [number, number, number] | null {
  const m = c.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!m) return null
  const h = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1]
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/** `amount` of `color` washed over the paper. */
function wash(color: string, paper: string, amount: number): string {
  const a = hex(color)
  const b = hex(paper) ?? [255, 255, 255]
  if (!a) return color
  // A hex color, so the sketch's shape painter (which only knows hex and palette names) uses it as given.
  return '#' + a.map((v, i) => Math.round(v * amount + b[i] * (1 - amount)).toString(16).padStart(2, '0')).join('')
}

/** Resolves the layout's color tokens for the current drawing style. */
export function tokenColor(theme: Theme, token: string | undefined, fallback: string): string {
  const paper = theme.paper.startsWith('#') ? theme.paper : '#ffffff'
  switch (token) {
    case undefined:
      return fallback
    case 'ink':
      return theme.ink
    case 'soft':
      return theme.inkSoft
    case 'accent':
      return theme.accent
    case 'paper':
      return paper
    case 'tint':
      return wash(theme.accent, paper, 0.14)
    case 'tint-strong':
      return wash(theme.accent, paper, 0.28)
    case 'tint-green':
      return wash(theme.palette.green ?? '#3c9a5f', paper, 0.14)
    case 'tint-red':
      return wash(theme.palette.red ?? '#d1462f', paper, 0.14)
    default:
      return resolveColor(theme, token, fallback)
  }
}

/** The ink wobble that makes library icons look drawn by hand (none for the clean Glass style). */
export function InkWobble({ theme }: { theme: Theme }): ReactElement | null {
  if (theme.roughness < 0.3) return null
  return (
    <defs>
      <filter id="m-ink-wobble" x="-15%" y="-15%" width="130%" height="130%">
        <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" />
        <feDisplacementMap in="SourceGraphic" scale={Math.min(2.2, 0.9 + theme.roughness)} />
      </filter>
    </defs>
  )
}

/** One library icon centered at (cx, cy) in drawing pixels. Unknown names draw a neat labeled circle instead. */
/** `view` is the drawing's overall scale on screen, so icon lines match the sketch's line width. */
export function IconGlyph({ name, cx, cy, size, color, theme, delay = 0, view = 1 }: { name: string; cx: number; cy: number; size: number; color: string; theme: Theme; delay?: number; view?: number }): ReactElement {
  const key = resolveIcon(name)
  const wobble = theme.roughness >= 0.3 ? 'url(#m-ink-wobble)' : undefined
  if (!key) {
    const label = name.replace(/[-_]/g, ' ').trim().slice(0, 2).toUpperCase()
    return (
      <g className="sketch-fade" style={{ animationDelay: `${delay}ms` }}>
        <circle cx={cx} cy={cy} r={size * 0.45} fill="none" stroke={color} strokeWidth={(theme.strokeWidth * 1.1) / view} filter={wobble} />
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fontFamily={theme.font} fontSize={size * 0.38} fontWeight={700} fill={color}>
          {label}
        </text>
      </g>
    )
  }
  const k = size / 24
  return (
    <g transform={`translate(${cx - size / 2} ${cy - size / 2}) scale(${k})`} filter={wobble}>
      {ICON_PATHS[key].map((d, j) => (
        <path
          key={j}
          d={d}
          fill="none"
          stroke={color}
          // The icon is scaled from its 24-unit grid; divide the width back so it matches the sketch's lines.
          // (A non-scaling stroke would break the draw-in dashes, leaving icons half drawn.)
          strokeWidth={(theme.strokeWidth * 1.15) / (k * view)}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          className="sketch-draw"
          style={{ animationDelay: `${delay + j * 70}ms` }}
        />
      ))}
    </g>
  )
}

function DrawPaths({ paths, dashed, delay }: { paths: SketchPath[]; dashed?: boolean; delay: number }): ReactElement {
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
          style={{ animationDelay: `${delay + i * 50}ms` }}
        />
      ))}
    </>
  )
}

function Label({ t, px, theme }: { t: ExText; px: (u: number) => number; theme: Theme }): ReactElement {
  const size = px(t.size)
  const lh = size * 1.18
  return (
    <text
      textAnchor={t.anchor}
      dominantBaseline="central"
      fontFamily={theme.font}
      fontSize={size}
      fontWeight={t.bold ? 700 : 500}
      fill={tokenColor(theme, t.color, theme.ink)}
      // A soft paper-colored backing under every label, so text never sits on a line.
      stroke={theme.paper.startsWith('#') ? theme.paper : '#ffffff'}
      strokeWidth={size * 0.3}
      strokeLinejoin="round"
      paintOrder="stroke"
      className="sketch-fade"
    >
      {t.lines.map((l, i) => (
        <tspan key={i} x={px(t.x)} y={px(t.y) + i * lh}>
          {l}
        </tspan>
      ))}
    </text>
  )
}

/** Draws a ready-made explainer layout, element by element in reading order so it builds up like a sketch. */
export function ExplainerDrawing({ ex, theme, K, view }: { ex: ExplainerLayout; theme: Theme; K: number; view: number }): ReactElement {
  const px = (u: number): number => u * K
  const fig = (f: FigOp): FigOp => ({ ...f, color: tokenColor(theme, f.color, theme.ink), fill: f.fill ? tokenColor(theme, f.fill, theme.paper) : undefined })
  const curve = (c: CurveOp): CurveOp => ({ ...c, color: tokenColor(theme, c.color, theme.ink) })
  const line = (l: LineOp): LineOp => ({ ...l, color: tokenColor(theme, l.color, theme.ink) })
  return (
    <g>
      {ex.figs.map((f, i) => (
        <DrawPaths key={`f${i}`} paths={figPaths(fig(f), theme, seedFor(`xf${i}`), K)} dashed={f.dashed} delay={i * 60} />
      ))}
      {ex.lines.map((l, i) => (
        <DrawPaths key={`l${i}`} paths={shapePaths(line(l), theme, seedFor(`xl${i}`), K)} dashed={l.dashed} delay={i * 60} />
      ))}
      {ex.curves.map((c, i) => (
        <DrawPaths key={`c${i}`} paths={curvePaths(curve(c), theme, seedFor(`xc${i}`), K)} dashed={c.dashed} delay={120 + i * 70} />
      ))}
      {ex.icons.map((ic, i) => (
        <IconGlyph key={`i${i}`} name={ic.name} cx={px(ic.cx)} cy={px(ic.cy)} size={px(ic.size)} color={tokenColor(theme, ic.color, theme.ink)} theme={theme} delay={80 + i * 90} view={view} />
      ))}
      {ex.badges.map((b, i) => (
        <g key={`b${i}`} className="sketch-fade" style={{ animationDelay: `${200 + i * 90}ms` }}>
          <circle cx={px(b.cx)} cy={px(b.cy)} r={px(b.r)} fill={theme.accent} />
          <text x={px(b.cx)} y={px(b.cy)} textAnchor="middle" dominantBaseline="central" fontFamily="Inter, 'Segoe UI', sans-serif" fontSize={px(b.r) * 1.1} fontWeight={700} fill="#ffffff">
            {b.text}
          </text>
        </g>
      ))}
      {ex.texts.map((t, i) => (
        <Label key={`t${i}`} t={t} px={px} theme={theme} />
      ))}
    </g>
  )
}
