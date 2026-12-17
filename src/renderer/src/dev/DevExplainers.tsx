import type { ReactElement } from 'react'
import type { SceneOp } from '@shared/scene/types'
import { parseLine } from '@shared/scene/parser'
import { Scene2D } from '../sketch/Scene2D'
import { THEMES, type ThemeName } from '../theme/themes'

const CASES: [string, string][] = [
  ['List', 'list "The job in 3 parts"\nitem terminal "Teach developers" "docs, demos, workshops"\nitem people "Build community" "events, forums, meetups"\nitem megaphone "Represent developers" "bring their voice back"'],
  ['Steps', 'steps "How a letter gets delivered"\nstep pencil "Write"\nstep mail "Post it"\nstep truck "Carry"\nstep home "Deliver"'],
  ['Compare', 'compare "Laptop" "Desktop" left=laptop right=monitor title="Which to buy?"\nleft "goes anywhere"\nleft "one cable"\nright "more power"\nright "easy to upgrade"'],
  ['Pros and cons', 'proscons "Working from home"\npro "no commute"\npro "quiet focus"\ncon "feels lonely"\ncon "blurry boundaries"'],
  ['Timeline', 'timeline "Getting to the Moon"\nevent rocket "1957" "Sputnik orbits"\nevent person "1961" "First human in space"\nevent flag "1969" "Moon landing"'],
  ['Cycle', 'cycle "The water cycle"\nstage sun "Evaporation"\nstage cloud "Condensation"\nstage drop "Rain"\nstage wave "Collection"'],
  ['Hub', 'hub brain "Memory"\nspoke eye "Seeing" "visual memory"\nspoke talk "Talking"\nspoke book "Reading"\nspoke music "Sound"\nspoke heart "Feelings"'],
  ['Funnel', 'funnel "From visitor to customer"\nlevel "Visitors" "10,000 a month"\nlevel "Sign-ups" "1,200"\nlevel "Trials" "300"\nlevel "Customers" "90"'],
  ['2x2', 'quadrant "What to do first" "effort" "impact"\ncell rocket "Quick wins"\ncell trophy "Big bets"\ncell check "Fill-ins"\ncell cross "Skip"'],
  ['Key numbers', 'stats "Margin this year"\nstat people "12k" "people sketching"\nstat growth "42%" "faster answers"\nstat clock "0.8 s" "to first stroke"']
]

const toOps = (src: string): SceneOp[] => src.split('\n').map((l) => parseLine(l)).filter((o): o is SceneOp => !!o)

/** Dev-only: every explainer layout drawn by the real renderer (#/dev-explainers?theme=sketchbook). */
export function DevExplainers(): ReactElement {
  const name = (new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('theme') as ThemeName) ?? 'sketchbook'
  const theme = THEMES[name] ?? THEMES.sketchbook
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 560px)', gap: 16, padding: 16, background: '#e9e6df' }}>
      {CASES.map(([label, src]) => (
        <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ font: '600 12px Inter, sans-serif' }}>{label}</span>
          <div style={{ height: 340, borderRadius: 10, overflow: 'hidden', background: `${theme.paperPattern === 'none' ? '' : theme.paperPattern + ','} ${theme.paper}`, padding: 10, boxSizing: 'border-box' }}>
            <Scene2D ops={toOps(src)} theme={theme} fill />
          </div>
        </div>
      ))}
    </div>
  )
}
