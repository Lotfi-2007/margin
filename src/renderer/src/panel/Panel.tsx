import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { IPC } from '@shared/ipc'
import type { SceneOp } from '@shared/scene/types'
import { useTheme } from '../theme/useTheme'
import type { Theme } from '../theme/themes'
import { Scene2D } from '../sketch/Scene2D'
import { renderModelViews, Scene3D } from '../sketch/Scene3D'
import { AskField, Button, Chip, Icon, IconButton, Segmented, WindowShell } from '../ui'
import { useAttachments } from '../ui/useAttachments'
import { useSettings } from '../manager/controls'
import { richText } from './richText'
import './panel.css'

export type PanelRole = 'notes' | 'sketch'
type Msg<T> = T & { id: string }
type Phase = 'pending' | 'shown' | 'leaving'

interface Turn {
  question: string
  text: string
  error: string | null
}

interface PanelState {
  conversationId: string | null
  question: string
  title: string
  mode: '2d' | '3d' | null
  ops: SceneOp[]
  text: string
  chips: string[]
  error: string | null
  done: boolean
  pinned: boolean
  phase: Phase
  /** Earlier questions and answers in this conversation (the notes keep them all). */
  turns: Turn[]
  /** Bumped when the scene is replaced by a corrected version, to rebuild the 3D view. */
  rev: number
  /** Bumped on every new question. */
  turnNo: number
  /** Bumped on every new drawing, so the sketch crossfades to it. */
  drawNo: number
  /** The drawing belongs to an earlier question. It stays until this one draws something, which it may not. */
  stale: boolean
  /** Bumped when the pair comes back from being minimized, to replay the entrance. */
  restored: number
}

const EMPTY_TURN = { text: '', chips: [], error: null, done: false } as const

/** Starts a fresh drawing if the one on screen is from an earlier question. */
const freshDrawing = (s: PanelState): Partial<PanelState> => (s.stale ? { stale: false, title: '', mode: null, ops: [], drawNo: s.drawNo + 1 } : {})

/** Both windows of an answer listen to the same stream of panel messages and render their half. */
function usePanel(id: string, role: PanelRole): PanelState {
  const [st, setSt] = useState<PanelState>({ conversationId: null, question: '', pinned: false, phase: 'pending', rev: 0, turns: [], turnNo: 0, drawNo: 0, stale: false, restored: 0, title: '', mode: null, ops: [], ...EMPTY_TURN, chips: [] })

  useEffect(() => {
    const mine = <T,>(fn: (m: Msg<T>) => void) => (m: Msg<T>) => m.id === id && fn(m)
    const patch = (p: Partial<PanelState> | ((s: PanelState) => Partial<PanelState>)): void =>
      setSt((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }))
    const offs = [
      window.margin.on(IPC.panelInit, mine<{ conversationId: string; question: string }>((m) => patch({ conversationId: m.conversationId, question: m.question }))),
      window.margin.on(
        'panel:turn',
        mine<{ question: string }>((m) =>
          patch((s) => ({
            turns: s.question || s.text ? [...s.turns, { question: s.question, text: s.text, error: s.error }] : s.turns,
            question: m.question,
            turnNo: s.turnNo + 1,
            stale: true,
            ...EMPTY_TURN,
            chips: []
          }))
        )
      ),
      window.margin.on(IPC.panelOp, mine<{ op: SceneOp }>(({ op }) => {
        patch((s) => {
          const fresh = freshDrawing(s)
          if (op.op === 'title') return { ...fresh, title: op.text }
          if (op.op === 'mode') return { ...fresh, mode: op.mode }
          return { ...fresh, ops: [...(fresh.ops ?? s.ops), op] }
        })
      })),
      window.margin.on(IPC.panelText, mine<{ delta: string }>(({ delta }) => patch((s) => ({ text: s.text + delta })))),
      window.margin.on(IPC.panelChips, mine<{ chips: string[] }>(({ chips }) => patch((s) => ({ chips: [...s.chips, ...chips].slice(0, 3) })))),
      window.margin.on(IPC.panelError, mine<{ message: string }>(({ message }) => patch({ error: message }))),
      window.margin.on(IPC.panelDone, mine(() => patch({ done: true }))),
      // The AI looked at its model and wrote a corrected one: rebuild the sketch with it.
      window.margin.on('panel:replace', mine<{ ops: SceneOp[] }>(({ ops }) => patch((s) => ({ ops, rev: s.rev + 1 })))),
      window.margin.on('panel:views', mine<{ req: number }>(({ req }) => {
        if (role === 'sketch') window.margin.send('panel:views:result', { req, images: renderModelViews() })
      })),
      window.margin.on('panel:pinned', mine<{ pinned: boolean }>(({ pinned }) => patch({ pinned }))),
      // Two frames so the off-screen starting position is painted before the slide begins.
      window.margin.on('panel:show', mine(() => requestAnimationFrame(() => requestAnimationFrame(() => patch({ phase: 'shown' }))))),
      window.margin.on('panel:leave', mine(() => patch({ phase: 'leaving' }))),
      window.margin.on('panel:restored', mine(() => patch((s) => ({ restored: s.restored + 1 }))))
    ]
    window.margin.send(IPC.panelReady, { id, role })
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') window.margin.send(IPC.panelClose, { id, role })
    }
    window.addEventListener('keydown', onKey)
    return () => {
      offs.forEach((off) => off())
      window.removeEventListener('keydown', onKey)
    }
  }, [id, role])

  return st
}

/**
 * The window around each half: slides in from its screen edge, slides out on close, folds down before minimizing,
 * and replays its entrance when restored.
 */
function Frame({ id, role, st, children }: { id: string; role: PanelRole; st: PanelState; children: (beforeControl: (a: 'minimize' | 'maximize', go: () => void) => void) => ReactNode }): ReactElement {
  const [back, setBack] = useState(false)
  useEffect(() => {
    if (!st.restored) return
    setBack(true)
    const t = setTimeout(() => setBack(false), 420)
    return () => clearTimeout(t)
  }, [st.restored])
  // Minimize parks the answer in the notch: main captures both windows and flies them in on the overlay.
  const beforeControl = (a: 'minimize' | 'maximize', go: () => void): void => {
    if (a !== 'minimize') return go()
    window.margin.send('panel:park', { id, role, title: st.title || st.question })
  }
  return (
    <div className={`aw from-${role === 'notes' ? 'left' : 'right'} is-${st.phase}${back ? ' is-back' : ''}`}>
      <div className="aw__frame">{children(beforeControl)}</div>
    </div>
  )
}

function PinButton({ id, pinned }: { id: string; pinned: boolean }): ReactElement {
  return (
    <IconButton
      icon={pinned ? 'pinned' : 'pin'}
      label={pinned ? 'Unpin (closes with the next question)' : 'Pin (keep it open)'}
      aria-pressed={pinned}
      className={pinned ? 'aw-pinned' : undefined}
      onClick={() => window.margin.send(IPC.panelPin, { id, pinned: !pinned })}
    />
  )
}

/** Labels look right at about this size; the window asks for enough room to draw at it. */
const TARGET_LABEL_PX = 17

function SketchView({ id, st, theme }: { id: string; st: PanelState; theme: Theme }): ReactElement {
  const fitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onBounds = (b: { w: number; h: number }, fontUnits: number): void => {
    const ppu = TARGET_LABEL_PX / fontUnits
    const width = b.w * ppu + 52
    const height = b.h * ppu + 104
    if (fitTimer.current) clearTimeout(fitTimer.current)
    fitTimer.current = setTimeout(() => window.margin.send('panel:fit', { id, width, height }), 450)
  }
  const is3d = st.mode === '3d' || (st.mode === null && st.ops.some((o) => o.op === 'part'))
  const hasDrawing = st.ops.length > 0

  const exportDrawing = (): void => {
    const canvas = document.querySelector('.aw-canvas__drawing') as HTMLElement | null
    if (!canvas) return
    const r = canvas.getBoundingClientRect()
    const svgEl = is3d ? null : canvas.querySelector('svg')
    const svg = svgEl
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(r.width)}" height="${Math.round(r.height)}"><rect width="100%" height="100%" fill="${theme.paper.startsWith('rgba') ? '#ffffff' : theme.paper}"/>${svgEl.innerHTML}</svg>`
      : null
    void window.margin.invoke('panel:export', { title: st.title || 'sketch', rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }, svg })
  }
  // The 2D/3D switch asks for the same answer drawn the other way.
  const switchMode = (m: '2d' | '3d'): void => {
    if ((m === '3d') === is3d || !st.conversationId) return
    void window.margin.invoke(IPC.ask, { text: m === '3d' ? 'Show this as a 3D model' : 'Show this as a 2D diagram', conversationId: st.conversationId })
  }

  return (
    <Frame id={id} role="sketch" st={st}>
      {(beforeControl) => (
        <WindowShell
          title={st.title || st.question || 'Sketch'}
          className="aw-sketch"
          beforeControl={beforeControl}
          onClose={() => window.margin.send(IPC.panelClose, { id, role: 'sketch' })}
          toolbar={
            <>
              {hasDrawing && <Segmented size="sm" ariaLabel="Drawing type" value={is3d ? '3d' : '2d'} onChange={switchMode} options={[{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }]} />}
              {hasDrawing && <IconButton icon="export" label="Export drawing (PNG or SVG)" onClick={exportDrawing} />}
              <PinButton id={id} pinned={st.pinned} />
            </>
          }
        >
          <div className="aw-canvas">
            <div key={`${st.drawNo}-${st.rev}`} className="aw-canvas__drawing">
              {is3d ? <Scene3D key={st.rev} ops={st.ops} theme={theme} fig={st.drawNo + 1} /> : <Scene2D ops={st.ops} theme={theme} fill onBounds={onBounds} />}
            </div>
            {!hasDrawing && !st.done && (
              <div className="aw-sketching" role="status">
                <svg width="120" height="40" viewBox="0 0 120 40" aria-hidden="true">
                  <path className="aw-sketching__line" d="M6 28 C 22 6, 38 6, 50 22 S 78 38, 92 16 S 110 8, 114 20" />
                </svg>
                <span>Sketching</span>
              </div>
            )}
            {!hasDrawing && st.done && (
              <div className="aw-sketching is-empty" role="status">
                <span>No sketch needed for this one</span>
              </div>
            )}
          </div>
        </WindowShell>
      )}
    </Frame>
  )
}

function Answer({ text, streaming }: { text: string; streaming: boolean }): ReactElement {
  const blocks = richText(text)
  return (
    <div className={`aw-answer${streaming ? ' is-streaming' : ''}`}>
      {blocks}
      {streaming && <span className="aw-caret" aria-hidden="true" />}
    </div>
  )
}

function Thinking(): ReactElement {
  return (
    <div className="aw-thinking" role="status">
      <span className="aw-thinking__label">
        <span className="aw-spin" aria-hidden="true" />
        Thinking
      </span>
      <span className="aw-skel" style={{ width: '92%' }} />
      <span className="aw-skel" style={{ width: '78%' }} />
      <span className="aw-skel" style={{ width: '58%' }} />
    </div>
  )
}

function ErrorCard({ message, onRetry }: { message: string; onRetry?: () => void }): ReactElement {
  const keyIssue = /key/i.test(message)
  return (
    <div className="aw-error" role="alert">
      <Icon name="error" size={18} className="aw-error__icon" />
      <div className="aw-error__body">
        <span className="aw-error__title">That didn't work</span>
        <span className="aw-error__text">{message}</span>
        <div className="aw-error__actions">
          {onRetry && (
            <Button size="sm" variant="primary" onClick={onRetry}>
              Try again
            </Button>
          )}
          {keyIssue && (
            <Button size="sm" onClick={() => void window.margin.invoke(IPC.managerOpen, 'ai')}>
              Check keys
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function NotesView({ id, st }: { id: string; st: PanelState }): ReactElement {
  const [settings] = useSettings()
  const body = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const field = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState('')
  const [agent, setAgent] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const { files, setFiles, error: fileError, attach } = useAttachments(() => field.current?.focus())

  // Follow the answer as it streams, unless the reader scrolled up.
  useEffect(() => {
    const el = body.current
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight, behavior: st.text ? 'auto' : 'smooth' })
  }, [st.text, st.turns.length, st.error])
  useEffect(() => window.margin.on('tts:ended', () => setSpeaking(false)), [])

  const ask = (q: string, forceAgent = false, attachments = files.map((f) => f.file)): void => {
    void window.margin.invoke(IPC.ask, { text: q, conversationId: st.conversationId, forceAgent, attachments })
    stick.current = true
  }
  const submit = (): void => {
    const q = value.trim() || (files.length ? 'Look at the attached file and help me with it.' : '')
    if (!q) return
    ask(q, (settings?.agentMode ?? 'auto') === 'auto' && agent)
    setValue('')
    setFiles([])
    setAgent(false)
  }
  const readAloud = async (): Promise<void> => {
    const r = await window.margin.invoke('tts:speak', { text: st.text.replace(/\[\[AGENT\]\]/g, '') })
    setSpeaking(!!r?.speaking)
  }
  const streaming = !st.done && !st.error && st.text.trim().length > 0

  return (
    <Frame id={id} role="notes" st={st}>
      {(beforeControl) => (
        <WindowShell
          title={
            <span className="aw-title">
              <span className="aw-title__dot" aria-hidden="true" />
              {st.title || 'Margin'}
            </span>
          }
          className="aw-notes"
          beforeControl={beforeControl}
          onClose={() => window.margin.send(IPC.panelClose, { id, role: 'notes' })}
          toolbar={
            <>
              {st.text.trim() && <IconButton icon={speaking ? 'stop' : 'volume'} label={speaking ? 'Stop reading' : 'Read aloud'} aria-pressed={speaking} onClick={() => void readAloud()} />}
              <PinButton id={id} pinned={st.pinned} />
            </>
          }
          footer={
            <div className="aw-foot">
              {st.chips.length > 0 && (
                <div className="aw-chips">
                  {st.chips.map((c, i) => (
                    <span key={`${st.turnNo}-${c}`} className="aw-chip" style={{ animationDelay: `${i * 60}ms` }}>
                      <Chip onClick={() => ask(c, false, [])}>{c}</Chip>
                    </span>
                  ))}
                </div>
              )}
              <AskField
                ref={field}
                value={value}
                onChange={setValue}
                onSubmit={submit}
                placeholder="Ask a follow-up"
                onAttach={(f) => void attach(f)}
                attachments={files}
                onRemoveAttachment={(fid) => setFiles((x) => x.filter((a) => a.id !== fid))}
                agent={(settings?.agentMode ?? 'auto') === 'auto' ? { on: agent, onToggle: () => setAgent(!agent) } : undefined}
              />
              {fileError && <p className="aw-file-error">{fileError}</p>}
            </div>
          }
        >
          <div
            className="aw-convo"
            ref={body}
            onScroll={(e) => {
              const el = e.currentTarget
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
            }}
          >
            {st.turns.map((t, i) => (
              <div key={i} className="aw-turn is-past">
                {t.question && <div className="aw-q">{t.question}</div>}
                {t.text.trim() && <Answer text={t.text} streaming={false} />}
              </div>
            ))}
            <div key={`now-${st.turnNo}`} className="aw-turn">
              {st.question && <div className="aw-q">{st.question}</div>}
              {st.text.trim() ? <Answer text={st.text} streaming={streaming} /> : !st.error && !st.done ? <Thinking /> : null}
              {!st.text.trim() && !st.error && st.done && <p className="aw-muted">No written answer this time. The sketch says it all.</p>}
              {st.error && <ErrorCard message={st.error} onRetry={st.question ? () => ask(st.question, false, []) : undefined} />}
            </div>
          </div>
        </WindowShell>
      )}
    </Frame>
  )
}

export function Panel({ id, role }: { id: string; role: PanelRole }): ReactElement {
  const theme = useTheme()
  const st = usePanel(id, role)
  return role === 'sketch' ? <SketchView id={id} st={st} theme={theme} /> : <NotesView id={id} st={st} />
}
