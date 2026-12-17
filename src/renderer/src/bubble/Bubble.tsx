import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react'
import { OFF_VIEW, type LiveView } from '@shared/livemode'
import { richText } from '../panel/richText'
import './bubble.css'

/** How long a finished reply stays: long enough to read it, at least 6 s. */
export const readingMs = (text: string): number => Math.max(6000, Math.min(20_000, 2500 + text.split(/\s+/).length * 330))

/** What the bubble shows for a live conversation. Also used by the dev page, which draws every state. */
export function BubbleCard({ v, gone = false, onStop, onOpen }: { v: LiveView; gone?: boolean; onStop?: (id: string) => void; onOpen?: () => void }): ReactElement {
  const heard = v.heard.trim()
  const reply = v.reply.trim()
  const waiting = v.phase === 'thinking' && !reply
  return (
    <div className={`lvb${gone ? ' is-gone' : ''}`} role="status" aria-live="polite">
      {heard && (
        <p className={`lvb-heard${reply ? ' is-answered' : ''}`} dir="auto">
          {heard}
          {v.phase === 'hearing' && !reply && <span className="lvb-dots" aria-hidden="true" />}
        </p>
      )}
      {waiting && (
        <span className="lvb-wait" aria-label="Thinking">
          <i />
          <i />
          <i />
        </span>
      )}
      {reply && (
        <div className={`lvb-reply${v.draft ? ' is-draft' : ''}`} dir="auto" onClick={onOpen} title={v.final ? 'Open the conversation' : undefined}>
          {richText(reply)}
        </div>
      )}
      {v.notice && <p className="lvb-notice">{v.notice}</p>}
      {v.tasks.map((t) => (
        <div key={t.id} className={`lvb-task${t.paused ? ' is-paused' : ''}`}>
          <span className="lvb-task__dot" aria-hidden="true" />
          <span className="lvb-task__text">{t.paused ? `Paused: ${t.text}` : t.step || t.text}</span>
          <button type="button" onClick={() => onStop?.(t.id)}>
            Stop
          </button>
        </div>
      ))}
    </div>
  )
}

/** The live mode bubble under the notch: the user's words as they are heard, and Margin's reply as it is written. */
export function Bubble(): ReactElement {
  const [v, setV] = useState<LiveView>(OFF_VIEW)
  const [gone, setGone] = useState(false)
  const [hover, setHover] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)

  useEffect(() => {
    const off = window.margin.on('live:view', (x: LiveView) => x && setV(x))
    void window.margin.invoke('live:view').then((x: LiveView | null) => x && setV((cur) => (cur === OFF_VIEW ? x : cur)))
    return off
  }, [])

  // The window is exactly as tall as what it shows.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const report = (): void => window.margin.send('bubble:size', el.scrollHeight)
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el.firstElementChild ?? el)
    return () => ro.disconnect()
  }, [])

  // Follow a long reply as it is written.
  useEffect(() => {
    const el = box.current
    if (el && !v.final) el.scrollTop = el.scrollHeight
  }, [v.reply, v.final])

  const busy = v.phase === 'hearing' || v.phase === 'thinking' || v.phase === 'replying' || v.phase === 'connecting' || v.tasks.length > 0
  const empty = !v.heard.trim() && !v.reply.trim() && !v.notice && !v.tasks.length && v.phase !== 'thinking'
  // Only something new to see brings the bubble back or starts the clock again.
  const content = [v.heard, v.reply, v.notice, ...v.tasks.map((t) => t.step + t.paused)].join('|')
  useEffect(() => {
    setGone(false)
    if (hover || (busy && !empty)) return
    const fade = setTimeout(() => setGone(true), empty ? 150 : readingMs(v.reply || v.notice || ''))
    return () => clearTimeout(fade)
  }, [content, hover, busy, empty]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!gone) return
    const t = setTimeout(() => window.margin.send('bubble:hide'), 260)
    return () => clearTimeout(t)
  }, [gone])

  const down = (e: ReactPointerEvent): void => {
    if ((e.target as HTMLElement).closest('button')) return
    drag.current = { x: e.screenX, y: e.screenY, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: ReactPointerEvent): void => {
    const d = drag.current
    if (!d) return
    const dx = e.screenX - d.x
    const dy = e.screenY - d.y
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 5) return
    drag.current = { x: e.screenX, y: e.screenY, moved: true }
    window.margin.send('bubble:drag', { dx, dy })
  }
  const up = (): void => {
    const d = drag.current
    drag.current = null
    if (d && !d.moved && v.final && v.reply.trim()) window.margin.send('live:open')
  }

  return (
    <div className="lvb-window" ref={box} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (drag.current = null)}>
      <BubbleCard v={v} gone={gone} onStop={(id) => window.margin.send('live:stop-task', id)} />
    </div>
  )
}
