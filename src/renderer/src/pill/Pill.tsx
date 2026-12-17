import { useEffect, useRef, useState, type ReactElement } from 'react'
import { IPC } from '@shared/ipc'
import type { PillStatus } from '@shared/pill'
import { useTheme } from '../theme/useTheme'
import { startMic } from '../voice/mic'
import { encodeWebp } from './encoder'
import { SpeechPlayer } from '../voice/player'
import type { AgentView } from './AgentList'
import { Notch } from './Notch'
import { Menu, type ParkedView } from './Menu'
import { useSettings } from '../manager/controls'
import type { ApprovalView, WaitView } from './ApprovalCard'
import { SettingsPanel } from '../settings/SettingsPanel'
import { toSection, type SectionId } from '../settings/sections'
import { useScheme } from '../settings/pages'
import { DEFAULT_NOTCH_LIVE } from '@shared/live'
import { ErrorBoundary, installErrorReporting } from '../ui/ErrorBoundary'
import { useCalendar, useMedia } from './live'
import './pill.css'
import './notch.css'

/** Tells main where the notch's hover area is, now and whenever it changes size (or main asks again). */
function useHitReport(): void {
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('.notch-hit')
    if (!el) return
    const report = (): void => {
      const b = el.getBoundingClientRect()
      window.margin.send('pill:hit', { x: b.x, y: b.y, width: b.width, height: b.height })
    }
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    const off = window.margin.on('pill:report-hit', report)
    return () => {
      ro.disconnect()
      off()
    }
  }, [])
}

/** What is left if the notch keeps failing: still a notch, still clickable, and one click tries again. */
function NotchFallback({ retry }: { retry: () => void }): ReactElement {
  useHitReport()
  return (
    <div className="pill-root">
      <div className="notch-hit" onMouseEnter={() => window.margin.send('pill:interactive', true)} onMouseLeave={() => window.margin.send('pill:interactive', false)}>
        <button type="button" className="notch notch--attached notch-fallback" onClick={retry}>
          Margin hit a problem. Click to restart the notch
        </button>
      </div>
    </div>
  )
}

/**
 * The notch window. An error while drawing it used to remove the notch until Margin was restarted; now it is logged
 * (margin.log), the notch starts again clean, and main is told so the window is click-through and closed again.
 */
export function Pill(): ReactElement {
  useEffect(() => installErrorReporting(), [])
  return (
    <ErrorBoundary fallback={(retry) => <NotchFallback retry={retry} />} onRecover={() => window.margin.send('pill:recovered')}>
      <PillInner />
    </ErrorBoundary>
  )
}

function PillInner(): ReactElement {
  useTheme()
  const [status, setStatus] = useState<PillStatus>({ state: 'idle' })
  const [expanded, setExpanded] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [focusSignal, setFocusSignal] = useState(0)
  const [agents, setAgents] = useState<AgentView[]>([])
  const [approvals, setApprovals] = useState<ApprovalView[]>([])
  const [waits, setWaits] = useState<WaitView[]>([])
  const [extras, setExtras] = useState({ marks: 0, answerOpen: false, finished: false })
  const [micLevel, setMicLevel] = useState(0)
  const [hovered, setHovered] = useState(false)
  const [opening, setOpening] = useState(false)
  const hoveredRef = useRef(false)
  const [settings] = useSettings()
  const scheme = useScheme(settings)
  const [compact, setCompact] = useState(false)
  const [parked, setParked] = useState<ParkedView[]>([])
  const [gulp, setGulp] = useState(0)
  const [swallowing, setSwallowing] = useState(false)
  const swallowTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // What the open notch shows: the menu, or Settings at a section.
  const [panelKind, setPanelKind] = useState<'menu' | 'settings'>('menu')
  const [section, setSection] = useState<SectionId>('general')
  const pendingPanel = useRef<{ panel: 'settings'; section: SectionId } | null>(null)
  const layout = settings?.menuLayout ?? 'notch'
  // Now playing and the calendar, as Settings allow.
  const livePrefs = settings?.notchLive ?? DEFAULT_NOTCH_LIVE
  const { media, command } = useMedia(!!settings && livePrefs.media)
  const events = useCalendar(!!settings && livePrefs.calendar)
  const [reminder, setReminder] = useState<{ title: string; time: string | null; mins: number } | null>(null)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null
    const off = window.margin.on('calendar:reminder', (r: { title: string; time: string | null; mins: number }) => {
      if (!r || typeof r.title !== 'string') return
      setReminder({ title: r.title, time: r.time ?? null, mins: Number.isFinite(r.mins) ? r.mins : 0 })
      if (t) clearTimeout(t)
      t = setTimeout(() => setReminder(null), 14_000)
    })
    return () => {
      off()
      if (t) clearTimeout(t)
    }
  }, [])
  const live = { prefs: livePrefs, media, events, command, reminder }

  useEffect(() => {
    const offs = [
      window.margin.on(IPC.pillState, (s: PillStatus) => {
        setStatus(s)
        if (s.state !== 'listening') setTranscript('')
      }),
      window.margin.on('pill:expanded', (on: boolean) => {
        setExpanded(on)
        setOpening(false)
        // Opening shows the menu unless Settings was asked for; closing always resets to the menu.
        if (on && pendingPanel.current) {
          setPanelKind('settings')
          setSection(pendingPanel.current.section)
        } else setPanelKind('menu')
        pendingPanel.current = null
        // Closing makes the window click-through again; keep the notch clickable if the mouse is still on it.
        if (!on && hoveredRef.current) window.margin.send('pill:interactive', true)
      }),
      window.margin.on(IPC.pillTranscript, (t: string) => setTranscript(t)),
      window.margin.on('notch:compact', (c: boolean) => setCompact(c)),
      window.margin.on('notch:parked', (l: ParkedView[]) => setParked(l ?? [])),
      window.margin.on('notch:gulp', () => setGulp((n) => n + 1)),
      window.margin.on('notch:swallow', (p: { ms: number }) => {
        setSwallowing(true)
        if (swallowTimer.current) clearTimeout(swallowTimer.current)
        swallowTimer.current = setTimeout(() => setSwallowing(false), p?.ms ?? 560)
      }),
      window.margin.on('pill:panel', (p: { panel: 'settings'; section?: string }) => {
        const sec = toSection(p.section === 'settings' ? 'general' : p.section)
        pendingPanel.current = { panel: 'settings', section: sec }
        setPanelKind('settings')
        setSection(sec)
      }),
      window.margin.on(IPC.pillFocusAsk, () => setFocusSignal((n) => n + 1)),
      window.margin.on(IPC.agentsUpdate, (a: AgentView[]) => setAgents(a)),
      window.margin.on('pill:extras', (e: { marks: number; answerOpen: boolean; finished: boolean }) => setExtras(e)),
      window.margin.on(IPC.approvalRequest, (p: { approvals: ApprovalView[]; waits: WaitView[] }) => {
        setApprovals(p.approvals)
        setWaits(p.waits)
      })
    ]
    void window.margin.invoke(IPC.agentsUpdate).then((p) => {
      if (!p) return
      setAgents(p.agents ?? [])
      setApprovals(p.approvals ?? [])
      setWaits(p.waits ?? [])
    })
    void window.margin.invoke(IPC.pillState).then((s) => s && setStatus(s))
    void window.margin.invoke('notch:compact').then((c) => setCompact(!!c))
    void window.margin.invoke('notch:parked').then((l) => setParked(l ?? []))
    return () => offs.forEach((off) => off())
  }, [])

  // Screenshots are made small for the AI here: the main process can't write WebP.
  useEffect(
    () =>
      window.margin.on('image:encode', (p: { req: number; bgra: Uint8Array; width: number; height: number; quality: number }) => {
        encodeWebp(p.bgra, p.width, p.height, p.quality)
          .catch(() => null)
          .then((dataUrl) => window.margin.send('image:encoded', { req: p.req, dataUrl }))
      }),
    []
  )

  // Spoken answers play here too (this window always exists).
  useEffect(() => {
    const player = new SpeechPlayer((id) => window.margin.send('tts:done', { id }))
    const offs = [
      window.margin.on('tts:chunk', (p: { id: number; samples: Float32Array; sampleRate: number }) => player.play(p.id, p.samples, p.sampleRate)),
      window.margin.on('tts:end', (p: { id: number; chunks: number }) => player.end(p.id, p.chunks)),
      window.margin.on('tts:stop', () => player.stop()),
      window.margin.on('tts:duck', (p: { on: boolean }) => player.duck(p.on))
    ]
    return () => {
      offs.forEach((off) => off())
      player.stop()
    }
  }, [])

  // Microphone capture lives in the pill window, which always exists.
  useEffect(() => {
    let stop: (() => void) | null = null
    let turn = 0
    let stoppedTurn = 0
    const offStart = window.margin.on(IPC.voiceStart, ({ deviceId, chunkSamples, bufferSize }: { deviceId: string | null; chunkSamples?: number; bufferSize?: number }) => {
      stop?.()
      const mine = ++turn
      startMic(deviceId, (pcm) => {
        window.margin.send(IPC.voiceChunk, pcm)
        // RMS of the chunk drives the notch's live level bars.
        const a = new Int16Array(pcm)
        let sum = 0
        for (let i = 0; i < a.length; i++) sum += a[i] * a[i]
        setMicLevel(a.length ? Math.min(1, Math.sqrt(sum / a.length) / 6000) : 0)
      }, { chunkSamples, bufferSize })
        .then((s) => {
          // Stopped again before the microphone had opened: close it, or it would stay on unseen.
          if (stoppedTurn >= mine || turn !== mine) s()
          else stop = s
        })
        .catch((e: Error) =>
          window.margin.send(
            'voice:error',
            e.name === 'NotAllowedError' ? 'Microphone access is blocked. Allow it in Windows privacy settings.' : `Microphone error: ${e.message}`
          )
        )
    })
    const offStop = window.margin.on(IPC.voiceStop, () => {
      stoppedTurn = turn
      stop?.()
      stop = null
      setMicLevel(0)
    })
    return () => {
      offStart()
      offStop()
      stop?.()
    }
  }, [])

  // Main makes this click-through window clickable while the cursor is over the notch, so it needs to know where
  // the notch's hover area is; it changes size as the notch grows and shrinks.
  useHitReport()
  useEffect(() => {
    // Main saw the cursor arrive on (or leave) the notch; mouseenter/mouseleave may not come, so set the hover here.
    const offOn = window.margin.on('pill:hover-on', () => {
      if (hoveredRef.current) return
      hoveredRef.current = true
      setHovered(true)
    })
    const off = window.margin.on('pill:hover-off', () => {
      if (!hoveredRef.current) return
      hoveredRef.current = false
      setHovered(false)
    })
    return () => {
      offOn()
      off()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') window.margin.send(IPC.pillExpand, false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const collapse = (): void => window.margin.send(IPC.pillExpand, false)
  // Menu footer, "See all" and errors open Settings at a section; main decides notch panel or window.
  const openSection = (s: SectionId): void => {
    void window.margin.invoke(IPC.managerOpen, s)
    if (layout === 'separate') collapse()
  }
  const menuNode = (variant: 'notch' | 'card'): ReactElement => (
    <Menu
      variant={variant}
      agentMode={settings?.agentMode ?? 'auto'}
      agents={agents}
      approvals={approvals}
      waits={waits}
      focusSignal={focusSignal}
      parked={parked}
      live={live}
      onOpen={openSection}
      onCollapse={collapse}
      scheme={scheme}
    />
  )
  const panel =
    expanded && layout === 'notch'
      ? panelKind === 'settings'
        ? { kind: 'settings' as const, title: 'Margin · Settings', node: <SettingsPanel variant="notch" section={section} onSection={setSection} onClose={collapse} /> }
        : { kind: 'menu' as const, title: 'Margin', node: menuNode('notch') }
      : null
  // The separate card fades out briefly after closing instead of vanishing.
  const [cardShown, setCardShown] = useState(false)
  const showCard = expanded && layout === 'separate'
  useEffect(() => {
    if (showCard) return setCardShown(true)
    const t = setTimeout(() => setCardShown(false), 160)
    return () => clearTimeout(t)
  }, [showCard])
  // Marks can be cleared as soon as they are on screen, even while the sketch is still being drawn or checked (a 3D
  // review can take a while after the drawing looks done); Close answer waits until the answer is complete.
  const closable = extras.finished && extras.answerOpen
  const showFinish = !expanded && (extras.marks > 0 || closable) && status.state !== 'listening'
  const interactive = (on: boolean): void => {
    hoveredRef.current = on
    setHovered(on)
    window.margin.send('pill:interactive', on)
  }

  // The notch reacts at once; the screenshot for the ask bar is taken meanwhile, then the drop-down opens.
  useEffect(() => {
    if (!opening) return
    const t = setTimeout(() => setOpening(false), 1500)
    return () => clearTimeout(t)
  }, [opening])

  return (
    <div
      className="pill-root"
      onMouseDown={(e) => {
        // Clicking the empty part of the (fixed-size) window while the drop-down is open closes it.
        if (expanded && e.target === e.currentTarget) collapse()
      }}
    >
      <Notch
        status={status}
        transcript={transcript}
        micLevel={micLevel}
        style={settings?.notchStyle ?? 'attached'}
        idle={settings?.idleAnimations}
        inkHint={settings?.inkWhileTalking !== false}
        expanded={expanded}
        opening={opening}
        hovered={hovered}
        approvals={approvals}
        waits={waits}
        finish={{ show: showFinish, marks: extras.marks, answer: closable }}
        compact={compact && settings?.notchShrink !== 'full'}
        panel={panel}
        parkedCount={parked.length}
        gulp={gulp}
        swallowing={swallowing}
        live={live}
        onClosePanel={collapse}
        onHover={interactive}
        onActivate={() => {
          if (status.state === 'speaking') window.margin.send('tts:user-stop')
          else if (status.state === 'done' && !expanded) window.margin.send('agents:show-result')
          else if (expanded) collapse()
          else {
            setOpening(true)
            window.margin.send('pill:open')
          }
        }}
      />

      {cardShown && <div className={`pill-card${showCard ? '' : ' is-leaving'}`}>{menuNode('card')}</div>}
    </div>
  )
}
