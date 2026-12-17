import type { ReactElement } from 'react'
import type { IdleName } from '@shared/notch'

const INK = 'var(--m-notch-ink)'
const ACCENT = 'var(--notch-accent)'

function Hand(): ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 11V6a2 2 0 0 0-4 0v5" />
      <path d="M14 10V4a2 2 0 0 0-4 0v6" />
      <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15" />
    </svg>
  )
}

/** Three small four-point stars that twinkle around whatever they are placed over. */
export function Sparkles({ className = '' }: { className?: string }): ReactElement {
  const star = (x: number, y: number, r: number): string => `M${x} ${y - r} L${x + r * 0.3} ${y - r * 0.3} L${x + r} ${y} L${x + r * 0.3} ${y + r * 0.3} L${x} ${y + r} L${x - r * 0.3} ${y + r * 0.3} L${x - r} ${y} L${x - r * 0.3} ${y - r * 0.3} Z`
  return (
    <svg className={`nf-sparkles ${className}`} width="36" height="26" viewBox="0 0 36 26" aria-hidden="true">
      <path className="nf-tw" d={star(5, 7, 4)} fill="var(--notch-warning)" />
      <path className="nf-tw nf-tw2" d={star(31, 5, 3)} fill={ACCENT} />
      <path className="nf-tw nf-tw3" d={star(30, 20, 3)} fill="var(--notch-info)" />
    </svg>
  )
}

/**
 * The notch's idle faces. `eye` moves the pupils (Watch); `demo` loops the animation for the Settings previews.
 */
export function IdleFace({ face, eye = { x: 0, y: 0 }, demo = false }: { face: IdleName; eye?: { x: number; y: number }; demo?: boolean }): ReactElement {
  const loop = demo ? ' is-demo' : ''
  switch (face) {
    case 'watch':
      return (
        <svg className={`nf nf-watch${loop}`} width="40" height="20" viewBox="0 0 40 20" aria-hidden="true">
          <g className="nf-pupils" style={demo ? undefined : { transform: `translate(${eye.x}px, ${eye.y}px)` }}>
            <ellipse cx="13" cy="10" rx="2.6" ry="3.4" fill={INK} />
            <ellipse cx="27" cy="10" rx="2.6" ry="3.4" fill={INK} />
          </g>
        </svg>
      )
    case 'peek':
      return (
        <svg className={`nf nf-peek${loop}`} width="40" height="20" viewBox="0 0 40 20" aria-hidden="true">
          {demo && (
            <g className="nf-open">
              <ellipse cx="13" cy="10" rx="2.6" ry="3.4" fill={INK} />
              <ellipse cx="27" cy="10" rx="2.6" ry="3.4" fill={INK} />
            </g>
          )}
          <g className="nf-happy">
            <path d="M10 12 Q13 7.5 16 12" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
            <path d="M24 12 Q27 7.5 30 12" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
            <circle cx="20" cy="15.5" r="1.2" fill={ACCENT} />
          </g>
        </svg>
      )
    case 'doze':
      return (
        <svg className={`nf nf-doze${loop}`} width="44" height="20" viewBox="0 0 44 20" aria-hidden="true">
          <path d="M10 11 Q13 13.5 16 11" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
          <path d="M24 11 Q27 13.5 30 11" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
          <text className="nf-z" x="33" y="9" fontSize="7.5" fontWeight="600" fontFamily="Inter, sans-serif" fill={ACCENT}>
            z
          </text>
          <text className="nf-z nf-z2" x="37" y="6" fontSize="6" fontWeight="600" fontFamily="Inter, sans-serif" fill={ACCENT}>
            z
          </text>
        </svg>
      )
    case 'wave':
      return (
        <span className={`nf nf-wave${loop}`}>
          <span className="nf-hand">
            <Hand />
          </span>
          {!demo && <span className="nf-label">Welcome back</span>}
        </span>
      )
    case 'celebrate':
      return (
        <span className={`nf nf-celebrate${loop}`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--notch-success)" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          <Sparkles />
        </span>
      )
  }
}

/** A tiny black notch playing one face on loop, for the Settings list. */
export function IdlePreview({ face, off }: { face: IdleName; off?: boolean }): ReactElement {
  return (
    <span className={`nf-preview${off ? ' is-off' : ''}`} aria-hidden="true">
      <span className="nf-preview__notch">
        <IdleFace face={face} demo />
      </span>
    </span>
  )
}
