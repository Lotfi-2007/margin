import { LiveRow } from './LiveRow'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { IPC } from '@shared/ipc'
import type { AgentMode } from '@shared/settings'
import { AskField, Badge, Button, Icon } from '../ui'
import { useAttachments } from '../ui/useAttachments'
import { ApprovalCard, WaitCard, type ApprovalView, type WaitView } from './ApprovalCard'
import type { AgentView } from './AgentList'
import type { SectionId } from '../settings/sections'
import type { NotchLiveProps } from './Notch'
import { CalendarCard, MediaStrip, useNow } from './live'
import './menu.css'

/** An answer minimized into the notch. */
export interface ParkedView {
  key: string
  id: string
  role: 'notes' | 'sketch'
  title: string
  thumb: string
  at: number
}

interface Recent {
  id: string
  title: string
  createdAt: number
}

function ago(t: number): string {
  const s = Math.max(0, (Date.now() - t) / 1000)
  if (s < 60) return 'Now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`
  if (s < 172_800) return 'Yesterday'
  return new Date(t).toLocaleDateString([], { weekday: 'short' })
}

const STARTERS = [
  { mark: '?', text: 'Explain what is on my screen' },
  { mark: '◎', text: 'Circle the setting I need to change' },
  { mark: '↗', text: 'Tidy up my Downloads folder', agent: true }
]

function AgentRow({ a }: { a: AgentView }): ReactElement {
  const [open, setOpen] = useState(false)
  const active = a.status === 'running' || a.status === 'queued'
  const last = a.steps.at(-1)?.text
  const tone = active ? 'info' : a.status === 'done' ? 'success' : a.status === 'failed' ? 'danger' : 'neutral'
  const label = { queued: 'Waiting', running: 'Working', done: 'Done', failed: 'Failed', cancelled: 'Stopped' }[a.status]
  return (
    <div className={`mn-agent${open ? ' is-open' : ''}`}>
      <button type="button" className="mn-agent__row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`mn-agent__icon is-${tone}`} aria-hidden="true">
          {active ? <span className="mn-ring" /> : <Icon name={a.status === 'done' ? 'check' : a.status === 'failed' ? 'close' : 'minimize'} size={14} strokeWidth={2.4} />}
        </span>
        <span className="mn-agent__text">
          <span className="mn-agent__title">{a.text}</span>
          <span className="mn-agent__sub">{active ? last ?? 'Starting' : a.summary}</span>
        </span>
        <Badge tone={tone} dot={false}>
          {label}
        </Badge>
      </button>
      <div className="mn-agent__more">
        <div className="mn-agent__inner">
          <ol className="mn-steps">
            {a.steps.length === 0 && <li className="is-muted">No steps yet</li>}
            {a.steps.slice(-6).map((s, i, arr) => (
              <li key={i} className={`is-${s.kind}${active && i === arr.length - 1 ? ' is-now' : ''}`}>
                {s.text}
              </li>
            ))}
          </ol>
          <div className="mn-agent__actions">
            {active ? (
              <Button size="sm" onClick={() => window.margin.send(IPC.agentsCancel, a.id)}>
                Stop
              </Button>
            ) : (
              <Button size="sm" onClick={() => window.margin.send('agents:show-result', a.id)}>
                Show result
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * The menu under (or inside) the notch: ask, running agents, recent sketches, and the way to Skills, History and
 * Settings. `variant="notch"` draws it on the black notch; `variant="card"` as a separate card.
 */
export function Menu({
  variant,
  agentMode,
  agents,
  approvals,
  waits,
  focusSignal,
  parked = [],
  live,
  onOpen,
  onCollapse,
  scheme = 'dark'
}: {
  variant: 'notch' | 'card'
  /** The theme in effect; inside the notch the menu follows it (the card always does, through the window). */
  scheme?: 'light' | 'dark'
  agentMode: AgentMode
  agents: AgentView[]
  approvals: ApprovalView[]
  waits: WaitView[]
  focusSignal: number
  parked?: ParkedView[]
  /** Now playing and the calendar, when they are on in Settings. */
  live?: NotchLiveProps
  onOpen: (section: SectionId) => void
  onCollapse: () => void
}): ReactElement {
  const [text, setText] = useState('')
  const [agent, setAgent] = useState(false)
  const { files, setFiles, error, attach } = useAttachments(() => field.current?.focus())
  const [recent, setRecent] = useState<Recent[] | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    void window.margin.invoke(IPC.historyList, 3).then((x) => setRecent(x ?? []))
  }, [])
  // An open approval keeps the focus (Deny or Allow), so typing can't land in the ask field by accident.
  const deciding = approvals.length > 0
  useEffect(() => {
    if (!deciding) field.current?.focus()
  }, [focusSignal, deciding])
  useEffect(() => {
    // The picker closed (picked or cancelled): normal blur-to-close again.
    const back = (): void => window.margin.send('pill:keep-open', false)
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [])

  const showWrench = agentMode === 'auto'
  const submit = (): void => {
    const t = text.trim() || (files.length ? 'Look at the attached file and help me with it.' : '')
    if (!t) return
    void window.margin.invoke(IPC.ask, { text: t, forceAgent: showWrench && agent, withScreen: true, attachments: files.map((f) => f.file) })
    setText('')
    setFiles([])
    setAgent(false)
  }

  const liveMedia = live?.prefs.media ? live.media : null
  const liveCal = !!live?.prefs.calendar
  const now = useNow(liveMedia?.playing ? 1000 : liveCal ? 30_000 : 0)

  const nothingYet = agents.length === 0 && recent !== null && recent.length === 0
  const hint = agent || agentMode === 'on' ? 'Margin will do it, and asks before anything sensitive' : agentMode === 'off' ? 'Margin will look and explain, and never acts' : 'Margin can see your screen'

  return (
    <div className={`mn mn--${variant}${variant === 'notch' && scheme === 'dark' ? ' m-dark' : ''}`} onKeyDown={(e) => e.key === 'Escape' && onCollapse()}>
      {(approvals.length > 0 || waits.length > 0) && (
        <div className="mn-section mn-approvals">
          {/* One decision at a time; the next one slides in after this is answered. */}
          {approvals[0] && <ApprovalCard key={approvals[0].id} item={approvals[0]} index={1} total={approvals.length} />}
          {waits.map((w) => (
            <WaitCard key={w.id} item={w} />
          ))}
        </div>
      )}

      {parked.length > 0 && (
        <div className="mn-section mn-parked">
          <h3 className="mn-title">
            Parked
            <span>{parked.length > 1 ? 'Pick one to bring it back' : 'Click to bring it back'}</span>
          </h3>
          <div className="mn-parked__row">
            {parked.map((w, i) => (
              <div key={w.key} className="mn-float" style={{ animationDelay: `${i * -1.3}s` }}>
                <button
                  type="button"
                  className="mn-float__card"
                  onClick={() => {
                    window.margin.send('panel:unpark', w.key)
                    onCollapse()
                  }}
                >
                  <span className="mn-float__shot">{w.thumb ? <img src={w.thumb} alt="" /> : <span className="mn-float__blank" />}</span>
                  <span className="mn-float__text">
                    <span className="mn-float__title" title={w.title}>
                      {w.title}
                    </span>
                    <span className="mn-float__role">{w.role === 'sketch' ? 'Sketch' : 'Notes'}</span>
                  </span>
                </button>
                <button type="button" className="mn-float__x" aria-label={`Close ${w.title}`} onClick={() => window.margin.send('panel:discard', w.key)}>
                  <Icon name="close" size={11} strokeWidth={2.6} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mn-ask">
        <AskField
          ref={field}
          size="lg"
          value={text}
          onChange={setText}
          onSubmit={submit}
          placeholder="Ask anything, or tell me what to do"
          onAttach={(f) => void attach(f)}
          onBeforePick={() => window.margin.send('pill:keep-open', true)}
          attachments={files}
          onRemoveAttachment={(id) => setFiles((x) => x.filter((a) => a.id !== id))}
          agent={showWrench ? { on: agent, onToggle: () => setAgent(!agent) } : undefined}
          autoFocus={!deciding}
        />
        <div className="mn-hint">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="13" rx="2" />
            <path d="M8 21h8" />
            <path d="M12 17v4" />
          </svg>
          <span>{hint}</span>
          <kbd>Enter</kbd>
        </div>
        {error && (
          <p className="mn-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <LiveRow onStart={onCollapse} />

      {live && (liveMedia || liveCal) && (
        <div className="mn-section mn-live">
          {liveMedia && <MediaStrip media={liveMedia} command={live.command} now={now} cover={42} />}
          {liveCal && <CalendarCard events={live.events} now={now} weekStart={live.prefs.weekStart} />}
        </div>
      )}

      {nothingYet && (
        <div className="mn-section">
          <h3 className="mn-title">Try asking</h3>
          {STARTERS.map((s) => (
            <button
              key={s.text}
              type="button"
              className="mn-item"
              onClick={() => {
                setText(s.text)
                if (s.agent && showWrench) setAgent(true)
                field.current?.focus()
              }}
            >
              <span className="mn-starter" aria-hidden="true">
                {s.mark}
              </span>
              <span className="mn-item__text">{s.text}</span>
            </button>
          ))}
        </div>
      )}

      {agents.length > 0 && (
        <div className="mn-section">
          <h3 className="mn-title">
            Agents
            <span>{agents.filter((a) => a.status === 'running' || a.status === 'queued').length || ''} {agents.some((a) => a.status === 'running') ? 'working' : ''}</span>
          </h3>
          {[...agents]
            .reverse()
            .slice(0, 4)
            .map((a) => (
              <AgentRow key={a.id} a={a} />
            ))}
        </div>
      )}

      {recent && recent.length > 0 && (
        <div className="mn-section">
          <h3 className="mn-title">
            Recent
            <button type="button" className="mn-link" onClick={() => onOpen('history')}>
              See all
            </button>
          </h3>
          {recent.map((c) => (
            <button
              key={c.id}
              type="button"
              className="mn-item"
              onClick={() => {
                void window.margin.invoke(IPC.historyOpen, c.id)
                onCollapse()
              }}
            >
              <span className="mn-thumb" aria-hidden="true">
                <svg width="22" height="14" viewBox="0 0 22 14">
                  <rect x="1" y="3" width="7" height="6" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M8 6 L14 6" stroke="currentColor" strokeWidth="1.4" />
                  <circle cx="17.5" cy="6" r="3.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
                </svg>
              </span>
              <span className="mn-item__text">{c.title}</span>
              <span className="mn-item__meta">{ago(c.createdAt)}</span>
            </button>
          ))}
        </div>
      )}

      <footer className="mn-foot">
        <button type="button" onClick={() => onOpen('skills')}>
          Skills
        </button>
        <button type="button" onClick={() => onOpen('history')}>
          History
        </button>
        <button type="button" onClick={() => onOpen('general')}>
          Settings
        </button>
        <span className="mn-foot__hint">Esc to close</span>
      </footer>
    </div>
  )
}
