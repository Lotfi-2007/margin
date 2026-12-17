import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import type { Settings } from '@shared/settings'
import type { SceneOp } from '@shared/scene/types'
import { SceneLineStream } from '@shared/scene/stream'
import { AccentPicker, Button, Segmented } from '../ui'
import { KeyRow } from '../settings/parts'
import { ThemeCards, useScheme } from '../settings/pages'
import { useTheme } from '../theme/useTheme'
import { Scene2D } from '../sketch/Scene2D'
import { useKeyStatus } from './controls'
import './onboarding.css'

const STEPS = [
  { id: 'hello', title: 'Welcome' },
  { id: 'brain', title: 'DeepSeek key' },
  { id: 'voice', title: 'Voice' },
  { id: 'look', title: 'Make it yours' },
  { id: 'try', title: 'Try it' }
] as const

/** The three things Margin does, each drawn on a pinned sketchbook page. Paths are on a 120 × 70 page. */
const SHEETS: { t: string; d: string; tilt: string; ink: string[]; accent: string[] }[] = [
  {
    t: 'Sketch the answer',
    d: 'Diagrams and 3D models, drawn right beside your work.',
    tilt: '-2.2deg',
    ink: ['M10 22 L44 21 L45 45 L11 46 Z', 'M17 30 h20 M17 37 h14', 'M90 20 a13 13 0 1 1 -1 0', 'M84 30 h12 M86 36 h8'],
    accent: ['M47 33 C 58 30, 66 31, 75 33', 'M70 28 L76 33 L70 38', 'M18 58 C 40 54, 70 62, 102 56']
  },
  {
    t: 'Point on screen',
    d: 'Circles and arrows on the app itself, so you know where to click.',
    tilt: '1.6deg',
    ink: ['M8 8 L112 9 L111 64 L9 63 Z', 'M9 18 L111 19', 'M14 13 h0.1 M19 13 h0.1 M24 13 h0.1', 'M18 30 h40 M18 38 h30 M18 46 h36', 'M74 44 h24 v10 h-24 z'],
    accent: ['M70 41 C 66 52, 82 61, 99 57 C 110 53, 106 40, 90 38 C 80 37, 72 40, 69 45', 'M58 24 C 66 28, 74 32, 80 40', 'M74 34 L80 40 L72 41']
  },
  {
    t: 'Do it for you',
    d: 'Agents handle the task, and ask before anything risky.',
    tilt: '-1deg',
    ink: ['M16 12 h10 v10 h-10 z', 'M16 30 h10 v10 h-10 z', 'M16 48 h10 v10 h-10 z', 'M34 17 h52 M34 35 h40 M34 53 h46'],
    accent: ['M17 17 L21 21 L29 10', 'M17 35 L21 39 L29 28', 'M92 60 L104 40 L109 43 L97 63 L91 65 Z']
  }
]

function Keycap({ children, pressed }: { children: ReactNode; pressed?: boolean }): ReactElement {
  return <kbd className={`onb-key${pressed ? ' is-pressed' : ''}`}>{children}</kbd>
}

/** Holds Ctrl+Alt in a loop, so the keys look like they're being pressed. */
function useHoldLoop(): boolean {
  const [down, setDown] = useState(false)
  useEffect(() => {
    const t = setInterval(() => setDown((d) => !d), 1400)
    return () => clearInterval(t)
  }, [])
  return down
}

const DEMO = `title "How a heat pump moves heat"
mode 2d
node out "Outside air" 14 30 shape=cloud
node coil "Evaporator" 40 30 shape=box
node comp "Compressor" 66 30 shape=circle w=12
node room "Warm room" 90 30 shape=box color=accent
arrow out coil "heat in"
arrow coil comp "cold gas"
arrow comp room "hot gas"
text "squeezing the gas makes it hot" 52 50 size=4 color=accent`

/** A sketch that draws itself, line by line, the way a real answer arrives. */
function DemoSketch(): ReactElement {
  const theme = useTheme()
  const [ops, setOps] = useState<SceneOp[]>([])
  useEffect(() => {
    const stream = new SceneLineStream()
    const lines = DEMO.split('\n')
    let i = 0
    let t: ReturnType<typeof setTimeout>
    const tick = (): void => {
      if (i >= lines.length) return
      const got = stream.push(lines[i++] + '\n')
      if (got.length) setOps((p) => [...p, ...got])
      t = setTimeout(tick, 260)
    }
    t = setTimeout(tick, 500)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="onb-demo" style={{ background: `${theme.paperPattern === 'none' ? '' : theme.paperPattern + ','} ${theme.paper}` }}>
      <Scene2D ops={ops} theme={theme} fill />
    </div>
  )
}

/** First run: welcome, keys, look, and a first question. Each step slides in from the side you're heading to. */
export function Onboarding({ settings, update, onDone }: { settings: Settings; update: (p: Partial<Settings>) => void; onDone: () => void }): ReactElement {
  const [step, setStep] = useState(0)
  const [dir, setDir] = useState<1 | -1>(1)
  const [leaving, setLeaving] = useState(false)
  const keys = useKeyStatus()
  const scheme = useScheme(settings)
  const hold = useHoldLoop()
  const skippedVoice = useRef(false)

  const go = (to: number): void => {
    if (to === step || to < 0 || to >= STEPS.length) return
    setDir(to > step ? 1 : -1)
    setStep(to)
  }
  const finish = (): void => {
    setLeaving(true)
    update({ onboarded: true })
    setTimeout(onDone, 360)
  }
  const id = STEPS[step].id
  const canNext = id !== 'brain' || keys.deepseek

  const done = (i: number): boolean =>
    STEPS[i].id === 'brain' ? keys.deepseek : STEPS[i].id === 'voice' ? keys.deepgram || (skippedVoice.current && i < step) : i < step

  return (
    <div className={`onb${leaving ? ' is-leaving' : ''}`}>
      <aside className="onb-rail">
        <div className="onb-brand">
          <span className="onb-brand__dot" />
          Margin
        </div>
        <ol className="onb-steps">
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <button type="button" className={`onb-step${i === step ? ' is-current' : ''}${done(i) ? ' is-done' : ''}`} onClick={() => (i <= step || canNext ? go(i) : undefined)} disabled={i > step && !canNext}>
                <span className="onb-step__num">
                  {done(i) && i !== step ? (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>
        <div className="onb-rail__foot">You can change all of this later in Settings.</div>
      </aside>

      <main className="onb-main">
        <div key={id} className={`onb-page ${dir > 0 ? 'from-right' : 'from-left'}`}>
          {id === 'hello' && (
            <>
              <div className="onb-hero">
                <div className="onb-notch">
                  <span className="onb-notch__dot" />
                  <span>Margin</span>
                </div>
                <svg className="onb-scribble" viewBox="0 0 420 120" aria-hidden="true">
                  <path d="M40 92 C 110 30, 170 30, 210 70 S 320 110, 380 40" pathLength={1} className="onb-ink is-slow" />
                  <path d="M366 34 L382 38 L376 54" pathLength={1} className="onb-ink is-late" />
                </svg>
              </div>
              <h1>Hi, I'm Margin.</h1>
              <p className="onb-lead">I live at the top of your screen. Call me and I'll look at what you're working on, then sketch the answer, point at what to click, or do the task for you.</p>
              <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
                <filter id="onb-wobble">
                  <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="7" />
                  <feDisplacementMap in="SourceGraphic" scale="2.4" />
                </filter>
              </svg>
              <div className="onb-sheets">
                {SHEETS.map((f, i) => (
                  <figure key={f.t} className="onb-sheet" style={{ ['--tilt' as string]: f.tilt, ['--d' as string]: `${220 + i * 140}ms` }}>
                    <span className="onb-pin" aria-hidden="true" />
                    <svg className="onb-doodle" viewBox="0 0 120 70" aria-hidden="true">
                      <g filter="url(#onb-wobble)">
                        {f.ink.map((d, j) => (
                          <path key={j} d={d} pathLength={1} className="onb-ink" style={{ animationDelay: `${520 + i * 140 + j * 110}ms` }} />
                        ))}
                        {f.accent.map((d, j) => (
                          <path key={`a${j}`} d={d} pathLength={1} className="onb-ink is-accent" style={{ animationDelay: `${520 + i * 140 + (f.ink.length + j) * 110}ms` }} />
                        ))}
                      </g>
                    </svg>
                    <figcaption>
                      <b>{f.t}</b>
                      <span>{f.d}</span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </>
          )}

          {id === 'brain' && (
            <>
              <span className="onb-eyebrow">Step 2 of 5</span>
              <h1>Connect DeepSeek</h1>
              <p className="onb-lead">DeepSeek is the AI that reads your screen and writes the answers. You use your own key, so you only pay for what you ask, usually a few cents a day.</p>
              <ol className="onb-how">
                <li>
                  <span>1</span>Open DeepSeek and sign in.
                  <Button size="sm" variant="ghost" onClick={() => window.margin.send('open:link', 'https://platform.deepseek.com/api_keys')}>
                    Open platform.deepseek.com
                  </Button>
                </li>
                <li>
                  <span>2</span>Choose <b>Create new API key</b> and copy it.
                </li>
                <li>
                  <span>3</span>Paste it below. Margin checks it, then stores it encrypted on this PC.
                </li>
              </ol>
              <div className="onb-keybox">
                <KeyRow name="deepseek" label="DeepSeek API key" saved={keys.deepseek} />
              </div>
            </>
          )}

          {id === 'voice' && (
            <>
              <span className="onb-eyebrow">Step 3 of 5 · optional</span>
              <h1>Talk instead of typing</h1>
              <p className="onb-lead">Hold two keys and speak. Deepgram turns your voice into text while you hold them, and nothing is recorded otherwise.</p>
              <div className="onb-keys">
                <Keycap pressed={hold}>Ctrl</Keycap>
                <span className="onb-plus">+</span>
                <Keycap pressed={hold}>Alt</Keycap>
                <span className={`onb-wave${hold ? ' is-on' : ''}`} aria-hidden="true">
                  {Array.from({ length: 7 }, (_, i) => (
                    <i key={i} style={{ animationDelay: `${i * 70}ms` }} />
                  ))}
                </span>
              </div>
              <div className="onb-keybox">
                <KeyRow name="deepgram" label="Deepgram API key" hint="Free credit when you sign up at console.deepgram.com." saved={keys.deepgram} />
              </div>
              <p className="onb-note">
                No key? Press <Keycap>Ctrl</Keycap> <Keycap>Alt</Keycap> <Keycap>X</Keycap> to type your question instead.
              </p>
            </>
          )}

          {id === 'look' && (
            <>
              <span className="onb-eyebrow">Step 4 of 5</span>
              <h1>Make it yours</h1>
              <p className="onb-lead">Pick how Margin and its drawings look. Changes show right away.</p>
              <div className="onb-rows">
                <div className="onb-row">
                  <span>Theme</span>
                  <Segmented
                    ariaLabel="Theme"
                    value={settings.colorScheme}
                    onChange={(colorScheme) => update({ colorScheme })}
                    options={[
                      { value: 'system', label: 'System' },
                      { value: 'light', label: 'Light' },
                      { value: 'dark', label: 'Dark' }
                    ]}
                  />
                </div>
                <div className="onb-row">
                  <span>Accent</span>
                  <AccentPicker value={settings.accent} onChange={(accent) => update({ accent })} scheme={scheme} />
                </div>
                <div className="onb-row">
                  <span>Notch</span>
                  <Segmented
                    ariaLabel="Notch style"
                    value={settings.notchStyle}
                    onChange={(notchStyle) => update({ notchStyle })}
                    options={[
                      { value: 'attached', label: 'Attached' },
                      { value: 'floating', label: 'Floating' }
                    ]}
                  />
                </div>
                <div className="onb-row is-stacked">
                  <span>Drawing style</span>
                  <ThemeCards value={settings.theme} onChange={(theme) => update({ theme })} />
                </div>
              </div>
            </>
          )}

          {id === 'try' && (
            <>
              <span className="onb-eyebrow">Step 5 of 5</span>
              <h1>Ask your first question</h1>
              <p className="onb-lead">
                Hold <Keycap>Ctrl</Keycap> <Keycap>Alt</Keycap> and ask, or press <Keycap>Ctrl</Keycap> <Keycap>Alt</Keycap> <Keycap>X</Keycap> to type. Margin answers with a sketch like this one:
              </p>
              <DemoSketch />
              <div className="onb-tries">
                {['How does a heat pump work?', 'Make a folder on my desktop called Ideas', 'Compare the three budget mics on this page'].map((t, i) => (
                  <span key={t} className="onb-try" style={{ animationDelay: `${600 + i * 90}ms` }}>
                    “{t}”
                  </span>
                ))}
              </div>
              {!keys.deepseek && <p className="onb-warn">Margin still needs a DeepSeek key before it can answer. Go back to step 2 to add it.</p>}
            </>
          )}
        </div>

        <footer className="onb-foot">
          <div className="onb-progress" aria-hidden="true">
            <span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
          </div>
          <div className="onb-actions">
            {step > 0 && (
              <Button variant="ghost" onClick={() => go(step - 1)}>
                Back
              </Button>
            )}
            {id === 'voice' && !keys.deepgram ? (
              <Button
                onClick={() => {
                  skippedVoice.current = true
                  go(step + 1)
                }}
              >
                Skip, I'll type
              </Button>
            ) : step < STEPS.length - 1 ? (
              <Button variant="primary" disabled={!canNext} onClick={() => go(step + 1)}>
                {id === 'hello' ? 'Get started' : 'Continue'}
              </Button>
            ) : (
              <Button variant="primary" onClick={finish}>
                Start using Margin
              </Button>
            )}
          </div>
        </footer>
      </main>
    </div>
  )
}
