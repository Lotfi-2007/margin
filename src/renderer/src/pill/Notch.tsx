import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react'
import { IPC } from '@shared/ipc'
import type { PillStatus } from '@shared/pill'
import { ALL_IDLE_ON, eyeOffset, IDLE_INFO, IDLE_NAMES, notchRadius, pickIdleFace, STILL_AFTER_MS, tidyStatus, type CursorRel, type IdleName, type IdlePrefs, type NotchStyle } from '@shared/notch'
import { eventStart, mediaPosition, nextEvent, untilLabel, type CalEvent, type MediaCommand, type MediaInfo, type NotchLive } from '@shared/live'
import { IdleFace, Sparkles } from './IdleFace'
import type { ApprovalView, WaitView } from './ApprovalCard'
import { Beat, Disc, MediaStrip, TodayLine, useNow } from './live'

/** What lives in the notch besides Margin: what is playing and the calendar, as Settings allow. */
export interface NotchLiveProps {
  prefs: NotchLive
  media: MediaInfo | null
  events: CalEvent[]
  command: (c: MediaCommand | { seek: number }) => void
  /** An event's reminder, shown in the notch for a few seconds. */
  reminder: { title: string; time: string | null; mins: number } | null
}

/** The hover shelf waits this long, so a mouse passing over the notch on its way to a tab doesn't open it. */
const SHELF_DELAY_MS = 260

const MIN_W = 116
const MAX_W = 400
const PAD_X = 14
const CELEBRATE_MS = IDLE_INFO.celebrate.ms

export interface NotchProps {
  status: PillStatus
  transcript: string
  /** Microphone level 0..1 while listening. */
  micLevel: number
  style: NotchStyle
  idle: IdlePrefs | undefined
  inkHint: boolean
  expanded: boolean
  opening: boolean
  hovered: boolean
  approvals: ApprovalView[]
  waits: WaitView[]
  /** After an answer: how many marks are on screen, and whether an answer window is open. */
  finish: { show: boolean; marks: number; answer: boolean }
  /** Smart shrink says the app in front would be covered: rest as a thin handle. */
  compact?: boolean
  /** The menu or Settings grown out of the notch. */
  panel?: { kind: 'menu' | 'settings'; title: string; node: ReactNode } | null
  onClosePanel?: () => void
  /** Answers parked in the notch (minimized). */
  parkedCount?: number
  /** Bumped when an answer flies in, for a little gulp. */
  gulp?: number
  /** True while a window is being pulled in: the notch glows like an event horizon. */
  swallowing?: boolean
  live?: NotchLiveProps
  onHover: (on: boolean) => void
  onActivate: () => void
}

const PANEL_W = { menu: 424, settings: 800 }
const SETTINGS_H = 560
const HEADER_H = 34
const MINI = { w: 84, h: 6 }

interface View {
  key: string
  icon?: ReactNode
  label?: ReactNode
  sub?: string
  trailing?: ReactNode
  line2?: ReactNode
  glow?: boolean
  center?: boolean
  /** Replaces the icon / label row with something of its own shape (the live row, the hover shelf). */
  body?: ReactNode
}

const send = (channel: string, payload?: unknown): void => window.margin.send(channel, payload)

/** Stops a click on an inner button from also toggling the notch. */
function act(fn: () => void) {
  return (e: MouseEvent): void => {
    e.stopPropagation()
    fn()
  }
}

function Dot(): ReactElement {
  return <span className="n-dot" aria-hidden="true" />
}

function Spinner({ tone = 'accent' }: { tone?: 'accent' | 'info' }): ReactElement {
  return (
    <svg className="n-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="rgba(244,239,226,0.18)" strokeWidth="3" />
      <path d="M12 3a9 9 0 0 1 9 9" stroke={tone === 'info' ? 'var(--notch-info)' : 'var(--notch-accent)'} strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

function Glyph({ name }: { name: 'pen' | 'warn' | 'check' | 'error' | 'bell' }): ReactElement {
  const color = { pen: 'var(--notch-accent)', warn: 'var(--notch-warning)', check: 'var(--notch-success)', error: 'var(--notch-danger)', bell: 'var(--notch-accent)' }[name]
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === 'pen' && (
        <>
          <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" />
          <path d="M14 7l3 3" />
        </>
      )}
      {name === 'warn' && (
        <>
          <path d="M10.3 4.2L2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
          <path d="M12 9.5v4" />
          <path d="M12 17v.5" />
        </>
      )}
      {name === 'check' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12.5l2.7 2.7L16 9.8" />
        </>
      )}
      {name === 'bell' && (
        <>
          <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
          <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
        </>
      )}
      {name === 'error' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M9 9l6 6" />
          <path d="M15 9l-6 6" />
        </>
      )}
    </svg>
  )
}

/** Live mic level: five bars shaped like a voice, driven by the real input level. */
function Level({ level }: { level: number }): ReactElement {
  const shape = [0.55, 0.85, 1, 0.8, 0.6]
  return (
    <span className="n-level" aria-hidden="true">
      {shape.map((k, i) => (
        <span key={i} style={{ height: `${Math.round(3 + Math.min(1, level * 1.6) * 13 * k)}px` }} />
      ))}
    </span>
  )
}

/** A microphone, crossed out when muted. */
function Mic({ off = false }: { off?: boolean }): ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      {off && <path d="M4 3l16 18" stroke="var(--notch-danger)" />}
    </svg>
  )
}

/** The microphone is open: shown next to whatever else the notch says, the whole time live mode is on. */
function LiveMark({ muted, level }: { muted: boolean; level: number }): ReactElement {
  return (
    <span className={`n-mic${muted ? ' is-muted' : ''}`} title={muted ? 'Live mode: microphone off' : 'Live mode: microphone on'}>
      {muted ? <Mic off /> : <span className="n-mic__dot" style={{ transform: `scale(${1 + Math.min(1, level * 1.6) * 0.7})` }} />}
    </span>
  )
}

function Bars(): ReactElement {
  return (
    <span className="n-bars" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  )
}

function Kbd({ children }: { children: ReactNode }): ReactElement {
  return <kbd className="n-kbd">{children}</kbd>
}

function useElapsed(running: boolean): number {
  const [s, setS] = useState(0)
  useEffect(() => {
    if (!running) return
    const t0 = Date.now()
    setS(0)
    const t = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 500)
    return () => clearInterval(t)
  }, [running])
  return s
}

/** Cursor, away/back and previews from the main process, plus the one-shot animation they trigger. */
function useIdleSignals(prefs: IdlePrefs): { cursor: CursorRel | null; moving: boolean; away: boolean; oneShot: IdleName | null; play: (n: IdleName) => void } {
  const [cursor, setCursor] = useState<CursorRel | null>(null)
  const [moving, setMoving] = useState(false)
  const stillTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [away, setAway] = useState(false)
  const [oneShot, setOneShot] = useState<IdleName | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs

  const play = (n: IdleName): void => {
    if (timer.current) clearTimeout(timer.current)
    setOneShot(n)
    timer.current = setTimeout(() => setOneShot(null), IDLE_INFO[n].ms)
  }

  useEffect(() => {
    const offs = [
      // Main only sends the cursor when it moves, so each message means "moving"; stillness ends it.
      window.margin.on('notch:cursor', (c: CursorRel) => {
        setCursor(c)
        setMoving(true)
        if (stillTimer.current) clearTimeout(stillTimer.current)
        stillTimer.current = setTimeout(() => setMoving(false), STILL_AFTER_MS)
      }),
      window.margin.on('notch:presence', (p: { away: boolean }) => setAway(p.away)),
      window.margin.on('notch:welcome', () => {
        setAway(false)
        if (prefsRef.current.wave) play('wave')
      }),
      window.margin.on('notch:one-shot', (n: IdleName) => IDLE_NAMES.includes(n) && play(n))
    ]
    return () => {
      offs.forEach((off) => off())
      if (timer.current) clearTimeout(timer.current)
      if (stillTimer.current) clearTimeout(stillTimer.current)
    }
  }, [])
  return { cursor, moving, away, oneShot, play }
}

/** The resting row: the record and title while music plays, and the date (or what is coming up within the hour). */
function liveRow(p: NotchProps, now: number): ReactNode | null {
  const live = p.live
  if (!live || live.prefs.rest === 'none') return null
  const { prefs, media, events } = live
  const showMedia = prefs.media && !!media && (prefs.rest === 'media' || (prefs.rest === 'auto' && media.playing))
  const d = new Date(now)
  const next = prefs.calendar ? nextEvent(events, d) : null
  const mins = next ? (eventStart(next).getTime() - now) / 60_000 : Infinity
  const soon = next && mins <= 60 ? next : null
  const showDate = prefs.calendar && prefs.rest !== 'media'
  if (!showMedia && !showDate && !soon) return null
  return (
    <div className="n-live">
      {showMedia && media ? (
        <>
          <Disc media={media} size={17} />
          {media.playing && <Beat on />}
          <span className="n-live__title">{media.title}</span>
        </>
      ) : (
        <>
          <Dot />
          <span className="n-label">Margin</span>
        </>
      )}
      {soon ? (
        <span className="n-soon">
          <span>{soon.title}</span>
          <em>{untilLabel(eventStart(soon), d)}</em>
        </span>
      ) : showDate ? (
        <span className="n-date">
          {d.toLocaleDateString([], { weekday: 'short' })}
          <b>{d.getDate()}</b>
        </span>
      ) : null}
      {p.parkedCount ? <span className="n-parked" title={`${p.parkedCount} parked`}>{p.parkedCount}</span> : null}
    </div>
  )
}

/** The hover shelf: play, pause and skip, the progress line, today's next event, and how to talk to Margin. */
function shelf(p: NotchProps, now: number): ReactNode | null {
  const live = p.live
  if (!live || !live.prefs.shelf) return null
  const media = live.prefs.media ? live.media : null
  if (!media && !live.prefs.calendar) return null
  return (
    <div className="n-shelf">
      {media && <MediaStrip media={media} command={live.command} now={now} />}
      {live.prefs.calendar && <TodayLine events={live.events} now={now} />}
      <div className="n-shelf__hint">
        Hold
        <span className="n-keys">
          <Kbd>Ctrl</Kbd>
          <Kbd>Alt</Kbd>
        </span>
        to talk, or click to ask
      </div>
    </div>
  )
}

function viewFor(
  p: NotchProps,
  ctx: { elapsed: number; face: ReturnType<typeof pickIdleFace>; eye: { x: number; y: number }; celebrating: boolean; previewCelebrate: boolean; now: number; shelfReady: boolean }
): View {
  const { status, transcript, micLevel, approvals, waits } = p
  const text = tidyStatus(status.text)
  switch (status.state) {
    case 'listening': {
      const secs = `${Math.floor(ctx.elapsed / 60)}:${String(ctx.elapsed % 60).padStart(2, '0')}`
      return {
        key: 'listening',
        icon: <Level level={micLevel} />,
        label: 'Listening',
        sub: secs,
        line2: transcript ? <p className="n-transcript">“{transcript.slice(-140)}”</p> : p.inkHint ? <p className="n-transcript is-hint">Drag with the mouse to draw what you mean</p> : undefined
      }
    }
    case 'thinking':
      return { key: 'thinking', icon: <Spinner />, label: text === 'Listening' ? 'Catching your last words' : text || 'Looking at your screen' }
    case 'drawing':
      return { key: 'drawing', icon: <Glyph name="pen" />, label: 'Drawing', sub: text && text !== 'Drawing' ? text : undefined }
    case 'speaking':
      return {
        key: 'speaking',
        icon: <Bars />,
        label: 'Speaking',
        trailing: (
          <button type="button" className="n-stop" aria-label="Stop speaking" title="Stop speaking" onClick={act(() => send('tts:user-stop'))}>
            <span />
          </button>
        )
      }
    case 'working': {
      const n = status.agents ?? 1
      return { key: 'working', icon: <Spinner tone="info" />, label: `${n} agent${n === 1 ? '' : 's'}`, sub: text && text !== 'On it' ? text : 'Working' }
    }
    case 'needs-approval': {
      const a = approvals[0]
      const w = waits[0]
      return {
        key: 'approval',
        glow: true,
        icon: <Glyph name="warn" />,
        label: approvals.length > 1 ? `${approvals.length} actions need your OK` : w && !a ? 'Your turn' : 'Margin needs your OK',
        line2: a ? (
          <div className="n-ask-row">
            <span className="n-ask-what">{a.description}</span>
            <button type="button" className="n-btn" onClick={act(() => send(IPC.approvalAnswer, { id: a.id, decision: 'deny' }))}>
              Deny
            </button>
            <button type="button" className="n-btn is-primary" onClick={act(() => send(IPC.pillExpand, true))}>
              Review
            </button>
          </div>
        ) : w ? (
          <div className="n-ask-row">
            <span className="n-ask-what">{w.message}</span>
            <button type="button" className="n-btn is-primary" onClick={act(() => send(IPC.waitAnswer, { id: w.id }))}>
              Next
            </button>
          </div>
        ) : undefined
      }
    }
    case 'done':
      return {
        key: 'done',
        icon: (
          <span className="n-celebrate-wrap">
            <Glyph name="check" />
            {ctx.celebrating && <Sparkles className="n-sparkles" />}
          </span>
        ),
        label: text || 'Done',
        trailing: (
          <button type="button" className="n-link" onClick={act(() => send('agents:show-result'))}>
            Show result
          </button>
        )
      }
    case 'error': {
      const keyIssue = /key/i.test(status.text ?? '')
      return {
        key: 'error',
        icon: <Glyph name="error" />,
        label: text || 'Something went wrong',
        trailing: keyIssue ? (
          <button type="button" className="n-link" onClick={act(() => void window.margin.invoke(IPC.managerOpen, 'settings'))}>
            Fix
          </button>
        ) : undefined
      }
    }
    default:
      break
  }
  // Live mode: always in view while the microphone is open.
  if (status.live) {
    const { muted } = status.live
    return {
      key: 'live',
      icon: muted ? <Mic off /> : <Level level={p.micLevel} />,
      label: muted ? 'Muted' : 'Live',
      trailing: p.hovered ? (
        <span className="n-livebtns">
          <button type="button" className="n-btn is-round is-tool" onClick={act(() => window.margin.send('live:mute', !muted))}>
            {muted ? 'Unmute' : 'Mute'}
          </button>
          <button type="button" className="n-btn is-round is-tool" onClick={act(() => window.margin.send('live:toggle'))}>
            End
          </button>
        </span>
      ) : undefined
    }
  }
  // Resting.
  if (p.finish.show) return { key: 'finish', center: true, icon: <Glyph name="check" />, label: 'Answer ready' }
  if (p.live?.reminder) {
    const r = p.live.reminder
    return { key: 'reminder', glow: true, icon: <Glyph name="bell" />, label: r.title, sub: r.mins > 0 ? `in ${r.mins} min` : r.time ? `now, ${r.time}` : 'now' }
  }
  if (ctx.previewCelebrate) return { key: 'celebrate', center: true, icon: <IdleFace face="celebrate" /> }
  switch (ctx.face) {
    case 'hover': {
      const body = ctx.shelfReady ? shelf(p, ctx.now) : null
      if (body) return { key: 'shelf', body }
      return {
        key: 'hover',
        icon: <Dot />,
        label: 'Hold to talk',
        trailing: (
          <span className="n-keys">
            <Kbd>Ctrl</Kbd>
            <Kbd>Alt</Kbd>
          </span>
        )
      }
    }
    case 'watch':
      return { key: 'watch', center: true, icon: <IdleFace face="watch" eye={ctx.eye} /> }
    case 'peek':
      return { key: 'peek', center: true, icon: <IdleFace face="peek" /> }
    case 'doze':
      return { key: 'doze', center: true, icon: <IdleFace face="doze" /> }
    case 'wave':
      return { key: 'wave', center: true, icon: <IdleFace face="wave" /> }
    default: {
      const body = liveRow(p, ctx.now)
      if (body) return { key: 'rest-live', center: true, body }
      return {
        key: 'rest',
        center: true,
        icon: <Dot />,
        label: 'Margin',
        trailing: p.parkedCount ? <span className="n-parked" title={`${p.parkedCount} parked`}>{p.parkedCount}</span> : undefined
      }
    }
  }
}

/** Keeps the last panel on screen briefly after it closes, so it can fade while the notch shrinks. */
function useLingering<T>(value: T | null | undefined, ms: number): { shown: T | null; leaving: boolean } {
  const [shown, setShown] = useState<T | null>(value ?? null)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (value) {
      setShown(value)
      setLeaving(false)
      return
    }
    if (!shown) return
    setLeaving(true)
    const t = setTimeout(() => {
      setShown(null)
      setLeaving(false)
    }, ms)
    return () => clearTimeout(t)
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  return { shown: value ?? shown, leaving: !value && leaving }
}

/**
 * The notch: one black shape at the top of the screen that morphs to fit whatever it shows: a thin handle over apps,
 * the resting face, a status, or the whole menu and Settings grown out of it. Attached hangs from the edge with
 * curved shoulders; floating sits 8px below it.
 */
export function Notch(p: NotchProps): ReactElement {
  const prefs = p.idle ?? ALL_IDLE_ON
  const { cursor, moving, away, oneShot } = useIdleSignals(prefs)
  const elapsed = useElapsed(p.status.state === 'listening')

  // Celebrate when something finishes (state becomes done).
  const [celebrating, setCelebrating] = useState(false)
  const prevState = useRef(p.status.state)
  useEffect(() => {
    if (p.status.state === 'done' && prevState.current !== 'done' && prefs.celebrate) {
      setCelebrating(true)
      const t = setTimeout(() => setCelebrating(false), CELEBRATE_MS)
      prevState.current = p.status.state
      return () => clearTimeout(t)
    }
    prevState.current = p.status.state
  }, [p.status.state, prefs.celebrate])

  const { shown: panel, leaving } = useLingering(p.panel, 220)
  const [gulping, setGulping] = useState(false)
  useEffect(() => {
    if (!p.gulp) return
    setGulping(true)
    const t = setTimeout(() => setGulping(false), 520)
    return () => clearTimeout(t)
  }, [p.gulp])
  const panelOpen = !!p.panel
  const resting = p.status.state === 'idle' && !p.expanded && !p.opening && !p.finish.show
  const face = resting ? pickIdleFace({ prefs, hovered: p.hovered, cursor, away, oneShot, moving }) : p.hovered || p.opening ? 'hover' : 'rest'
  const mini = !!p.compact && resting && !p.status.live && !p.hovered && !oneShot && !panelOpen
  const eye = cursor ? eyeOffset(cursor.dx, cursor.dy) : { x: 0, y: 0 }
  // The shelf opens only after the mouse has rested on the notch for a moment.
  const [shelfReady, setShelfReady] = useState(false)
  useEffect(() => {
    if (!p.hovered) return setShelfReady(false)
    const t = setTimeout(() => setShelfReady(true), SHELF_DELAY_MS)
    return () => clearTimeout(t)
  }, [p.hovered])
  // A clock for the progress line and the "in 12 min" labels: every second while music plays, else twice a minute.
  const liveOn = !!p.live && (p.live.prefs.media || p.live.prefs.calendar)
  const playing = !!p.live?.media?.playing && !!p.live.prefs.media
  const now = useNow(!liveOn || p.status.state !== 'idle' || panelOpen ? 0 : playing ? 1000 : 30_000)
  const view = viewFor(p, { elapsed, face, eye, celebrating, previewCelebrate: resting && oneShot === 'celebrate' && prefs.celebrate, now, shelfReady })
  const media = playing ? p.live!.media! : null
  const progress = mini && media && media.duration ? (mediaPosition(media, now) / media.duration) * 100 : null

  // Measure the content and size the shape to it, so every change animates instead of jumping.
  const inner = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: MIN_W, h: 28 })
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const measure = (): void => {
      const w = Math.min(MAX_W, Math.max(MIN_W, Math.ceil(el.offsetWidth) + PAD_X * 2))
      const multi = el.offsetHeight > 22
      const h = Math.max(28, Math.ceil(el.offsetHeight) + (multi ? 20 : 12))
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [panel])

  // A grown panel: fixed width, and the menu's height follows its content.
  const panelBox = useRef<HTMLDivElement>(null)
  const [panelH, setPanelH] = useState(400)
  useLayoutEffect(() => {
    const el = panelBox.current
    if (!el || p.panel?.kind !== 'menu') return
    const measure = (): void => setPanelH(Math.min(600, Math.ceil(el.offsetHeight)))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [p.panel?.kind])

  const box = panelOpen ? { w: PANEL_W[p.panel!.kind], h: p.panel!.kind === 'settings' ? SETTINGS_H : HEADER_H + panelH } : mini ? MINI : size
  const radius = panelOpen ? (p.style === 'attached' ? '0 0 22px 22px' : '22px') : mini ? (p.style === 'attached' ? '0 0 4px 4px' : '3px') : notchRadius(p.style, box.h)

  const finishRow = p.finish.show ? (
    <div className="n-finish">
      {p.finish.marks > 0 && (
        <button type="button" className="n-btn is-round is-tool" onClick={act(() => send('marks:clear'))}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15.5 4.5l4 4L10 18H6l-2-2 11.5-11.5z" />
            <path d="M8.5 8.5l7 7M10 18h10" />
          </svg>
          {p.finish.marks === 1 ? 'Clear mark' : `Clear ${p.finish.marks} marks`}
        </button>
      )}
      {p.finish.answer && (
        <button type="button" className="n-btn is-round is-tool" onClick={act(() => send('answers:close'))}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
            <path d="M3.5 9h17M10 13l4 4M14 13l-4 4" />
          </svg>
          Close answer
        </button>
      )}
      <button type="button" className="n-btn is-round is-icon" aria-label="Hide these buttons" title="Hide these buttons" onClick={act(() => send('finish:dismiss'))}>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  ) : null

  return (
    <div
      className={`notch-hit${mini ? ' is-mini' : ''}`}
      onMouseEnter={() => p.onHover(true)}
      onMouseLeave={() => p.onHover(false)}
      // The hover area around the notch counts too: a quick click can land there while the thin handle is still
      // growing to full size, and it should open the notch rather than do nothing.
      onClick={(e) => {
        if (e.target === e.currentTarget && !panel) p.onActivate()
      }}
    >
      <div
        className={`notch notch--${p.style}${view.glow && !panelOpen ? ' is-glowing' : ''}${panelOpen ? ' is-panel' : ''}${mini ? ' is-mini' : ''}${gulping ? ' is-gulping' : ''}${p.swallowing ? ' is-swallowing' : ''}${p.parkedCount ? ' has-parked' : ''}`}
        style={{ width: box.w, height: box.h, borderRadius: radius }}
        onClick={panel ? undefined : p.onActivate}
        role={panel ? undefined : 'button'}
        tabIndex={-1}
        aria-label={panel ? undefined : 'Margin. Hold Ctrl and Alt to talk, or press Ctrl Alt X to type.'}
      >
        {p.style === 'attached' && (
          <>
            <span className="notch__shoulder is-left" aria-hidden="true" />
            <span className="notch__shoulder is-right" aria-hidden="true" />
          </>
        )}
        <div className="notch__clip">
          {progress !== null && <span className="notch__progress" style={{ width: `${progress}%` }} aria-hidden="true" />}
          {panel ? (
            <div className={`notch__panel is-${panel.kind}${leaving ? ' is-leaving' : ''}`} style={{ width: PANEL_W[panel.kind] }}>
              <button type="button" className="notch__panel-head" onClick={p.onClosePanel} title="Close (Esc)">
                <Dot />
                <span>{panel.title}</span>
              </button>
              <div ref={panelBox} className="notch__panel-body" style={panel.kind === 'settings' ? { height: SETTINGS_H - HEADER_H } : undefined}>
                {panel.node}
              </div>
            </div>
          ) : (
            <div className={`notch__inner${mini ? ' is-hidden' : ''}`} ref={inner}>
              <div key={view.key} className={`notch__view${view.center ? ' is-center' : ''}`}>
                {view.body ?? (
                  <div className="n-row">
                    {p.status.live && view.key !== 'live' && <LiveMark muted={p.status.live.muted} level={p.micLevel} />}
                    {view.icon}
                    {view.label && <span className="n-label">{view.label}</span>}
                    {view.sub && <span className="n-sub">{view.sub}</span>}
                    {view.trailing && <span className="n-trailing">{view.trailing}</span>}
                  </div>
                )}
                {view.line2}
                {finishRow}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
