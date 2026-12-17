import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react'
import {
  clock,
  dayKey,
  eventsOn,
  eventStart,
  mediaPosition,
  monthGrid,
  nextEvent,
  normalizeTime,
  parseDay,
  untilLabel,
  weekdayHeads,
  type CalEvent,
  type MediaCommand,
  type MediaInfo,
  type WeekStart
} from '@shared/live'
import './live.css'

/** Stops a click on a control inside the notch from also opening the menu. */
const stop = (fn: () => void) => (e: MouseEvent): void => {
  e.stopPropagation()
  fn()
}

// ---- Data

/** What is playing, from the main process. Play/pause is shown at once, without waiting for Windows to confirm. */
export function useMedia(enabled: boolean): { media: MediaInfo | null; command: (c: MediaCommand | { seek: number }) => void } {
  const [media, setMedia] = useState<MediaInfo | null>(null)
  useEffect(() => {
    if (!enabled) {
      setMedia(null)
      return
    }
    let alive = true
    const off = window.margin.on('media:update', (m: MediaInfo | null) => setMedia(m ?? null))
    void window.margin.invoke('media:get').then((m) => alive && setMedia(m ?? null))
    return () => {
      alive = false
      off()
    }
  }, [enabled])
  const command = (c: MediaCommand | { seek: number }): void => {
    window.margin.send('media:command', c)
    setMedia((m) => {
      if (!m) return m
      const now = Date.now()
      if (typeof c === 'object') return { ...m, position: c.seek, at: now }
      if (c === 'toggle' || c === 'play' || c === 'pause') return { ...m, position: mediaPosition(m, now), at: now, playing: c === 'toggle' ? !m.playing : c === 'play' }
      return m
    })
  }
  return { media: enabled ? media : null, command }
}

export function useCalendar(enabled: boolean): CalEvent[] {
  const [events, setEvents] = useState<CalEvent[]>([])
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const off = window.margin.on('calendar:changed', (l: CalEvent[]) => setEvents(Array.isArray(l) ? l : []))
    void window.margin.invoke('calendar:list').then((l) => alive && setEvents(Array.isArray(l) ? l : []))
    return () => {
      alive = false
      off()
    }
  }, [enabled])
  return enabled ? events : []
}

/** The current time, refreshed every `ms` (0 stops the clock). */
export function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!ms) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

// ---- Now playing

/** The cover as a small record: it turns while the music plays. Without a cover, a drawn record. */
export function Disc({ media, size = 18 }: { media: MediaInfo; size?: number }): ReactElement {
  return (
    <span className={`lv-disc${media.playing ? ' is-playing' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      {media.art ? (
        <img src={media.art} alt="" draggable={false} />
      ) : (
        <svg viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="10.5" fill="rgba(244,239,226,0.1)" stroke="rgba(244,239,226,0.5)" strokeWidth="1.2" />
          <path d="M5.2 9.4A7.4 7.4 0 0 1 9.6 5" stroke="rgba(244,239,226,0.45)" strokeWidth="1.1" strokeLinecap="round" />
          <path d="M18.8 14.6a7.4 7.4 0 0 1-4.4 4.4" stroke="rgba(244,239,226,0.45)" strokeWidth="1.1" strokeLinecap="round" />
        </svg>
      )}
      <i />
    </span>
  )
}

/** Three bars that dance while music plays. */
export function Beat({ on }: { on: boolean }): ReactElement {
  return (
    <span className={`lv-beat${on ? ' is-on' : ''}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  )
}

function Glyph({ name }: { name: 'prev' | 'next' | 'play' | 'pause' }): ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {name === 'play' && <path d="M8.2 5.3v13.4a1 1 0 0 0 1.52.85l10.9-6.7a1 1 0 0 0 0-1.7L9.72 4.45A1 1 0 0 0 8.2 5.3z" />}
      {name === 'pause' && (
        <>
          <rect x="6.5" y="5" width="4" height="14" rx="1.3" />
          <rect x="13.5" y="5" width="4" height="14" rx="1.3" />
        </>
      )}
      {name === 'next' && (
        <>
          <path d="M5 6.2v11.6a.9.9 0 0 0 1.4.75l8.3-5.8a.9.9 0 0 0 0-1.5L6.4 5.45A.9.9 0 0 0 5 6.2z" />
          <rect x="16.4" y="5.2" width="2.6" height="13.6" rx="1.1" />
        </>
      )}
      {name === 'prev' && (
        <>
          <path d="M19 6.2v11.6a.9.9 0 0 1-1.4.75l-8.3-5.8a.9.9 0 0 1 0-1.5l8.3-5.8A.9.9 0 0 1 19 6.2z" />
          <rect x="5" y="5.2" width="2.6" height="13.6" rx="1.1" />
        </>
      )}
    </svg>
  )
}

export function Transport({ media, command, size = 'md' }: { media: MediaInfo; command: (c: MediaCommand) => void; size?: 'sm' | 'md' }): ReactElement {
  return (
    <span className={`lv-transport is-${size}`}>
      <button type="button" aria-label="Previous track" title="Previous" disabled={!media.canPrev} onClick={stop(() => command('prev'))}>
        <Glyph name="prev" />
      </button>
      <button type="button" className="is-main" aria-label={media.playing ? 'Pause' : 'Play'} title={media.playing ? 'Pause' : 'Play'} onClick={stop(() => command('toggle'))}>
        <Glyph name={media.playing ? 'pause' : 'play'} />
      </button>
      <button type="button" aria-label="Next track" title="Next" disabled={!media.canNext} onClick={stop(() => command('next'))}>
        <Glyph name="next" />
      </button>
    </span>
  )
}

/** A wavy line across `w` units: the progress line is drawn by hand while music plays, and lies flat when paused. */
function inkPath(w: number, amp: number): string {
  if (!amp) return `M0 5 L${w} 5`
  const step = 8
  let d = 'M0 5'
  for (let x = 0, up = true; x < w; x += step, up = !up) d += ` q ${step / 2} ${up ? -amp : amp} ${step} 0`
  return d
}

/**
 * The progress of the track as an ink line: the part already played is drawn in the accent color. Click (or use the
 * arrow keys) to jump, when the app that is playing allows it.
 */
export function InkScrub({ media, now, onSeek, times = true }: { media: MediaInfo; now: number; onSeek: (seconds: number) => void; times?: boolean }): ReactElement | null {
  const track = useRef<HTMLDivElement>(null)
  if (!media.duration) return null
  const pos = mediaPosition(media, now)
  const pct = Math.max(0, Math.min(100, (pos / media.duration) * 100))
  const amp = media.playing ? 2.6 : 0
  const seekAt = (clientX: number): void => {
    const r = track.current?.getBoundingClientRect()
    if (!r || !media.canSeek) return
    onSeek(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * media.duration)
  }
  const onKey = (e: KeyboardEvent): void => {
    if (!media.canSeek || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    e.stopPropagation()
    onSeek(Math.max(0, Math.min(media.duration, pos + (e.key === 'ArrowRight' ? 5 : -5))))
  }
  return (
    <div className="lv-scrub">
      {times && <span className="lv-scrub__time">{clock(pos)}</span>}
      <div
        ref={track}
        className={`lv-scrub__track${media.canSeek ? ' can-seek' : ''}`}
        role="slider"
        tabIndex={media.canSeek ? 0 : -1}
        aria-label="Position in the track"
        aria-valuemin={0}
        aria-valuemax={Math.round(media.duration)}
        aria-valuenow={Math.round(pos)}
        aria-valuetext={`${clock(pos)} of ${clock(media.duration)}`}
        onClick={(e) => {
          e.stopPropagation()
          seekAt(e.clientX)
        }}
        onKeyDown={onKey}
      >
        <svg viewBox="0 0 200 10" preserveAspectRatio="none" aria-hidden="true">
          <path className="lv-scrub__rest" d={inkPath(200, amp)} pathLength={100} />
          <path className="lv-scrub__done" d={inkPath(200, amp)} pathLength={100} strokeDasharray={`${pct} 100`} />
        </svg>
        <span className="lv-scrub__knob" style={{ left: `${pct}%` }} />
      </div>
      {times && <span className="lv-scrub__time">{clock(media.duration)}</span>}
    </div>
  )
}

/** Title and artist, cover, controls and the progress line. Used in the notch's hover shelf and in the menu. */
export function MediaStrip({ media, command, now, cover = 38 }: { media: MediaInfo; command: (c: MediaCommand | { seek: number }) => void; now: number; cover?: number }): ReactElement {
  return (
    <div className="lv-media">
      <div className="lv-media__row">
        <span className="lv-cover" style={{ width: cover, height: cover }} aria-hidden="true">
          {media.art ? <img src={media.art} alt="" draggable={false} /> : <Disc media={{ ...media, playing: false }} size={Math.round(cover * 0.62)} />}
        </span>
        <span className="lv-media__text">
          <span className="lv-media__title" title={media.title}>
            {media.title}
          </span>
          <span className="lv-media__by">
            {media.artist && <span title={media.artist}>{media.artist}</span>}
            {media.app && <em>{media.app}</em>}
          </span>
        </span>
        <Transport media={media} command={command} />
      </div>
      <InkScrub media={media} now={now} onSeek={(seek) => command({ seek })} />
    </div>
  )
}

// ---- Calendar

/** A page of a tear-off calendar: the weekday on its strip, the day written by hand. */
export function DayLeaf({ date, size = 'md' }: { date: Date; size?: 'sm' | 'md' }): ReactElement {
  return (
    <span className={`lv-leaf is-${size}`} aria-hidden="true">
      <b>{date.toLocaleDateString([], { weekday: 'short' })}</b>
      <i>{date.getDate()}</i>
    </span>
  )
}

/** What the day holds, in one line, for the hover shelf. */
export function TodayLine({ events, now }: { events: CalEvent[]; now: number }): ReactElement {
  const d = new Date(now)
  const today = eventsOn(events, dayKey(d))
  const next = nextEvent(events, d)
  const nextIsToday = next && next.date === dayKey(d)
  return (
    <div className="lv-today">
      <DayLeaf date={d} size="sm" />
      <span className="lv-today__text">
        {next ? (
          <>
            <span className="lv-today__what" title={next.title}>
              {next.title}
            </span>
            <span className="lv-today__when">
              {nextIsToday ? next.time : ''} <em>{untilLabel(eventStart(next), d)}</em>
            </span>
          </>
        ) : today.length ? (
          <span className="lv-today__what">{today.map((e) => e.title).join(', ')}</span>
        ) : (
          <span className="lv-today__free">{d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        )}
      </span>
    </div>
  )
}

function EventRow({ e, now, onRemove }: { e: CalEvent; now: Date; onRemove?: () => void }): ReactElement {
  const past = e.time ? eventStart(e).getTime() < now.getTime() - 10 * 60_000 : false
  return (
    <li className={`lv-ev${past ? ' is-past' : ''}`}>
      <span className="lv-ev__time">{e.time ?? 'All day'}</span>
      <span className="lv-ev__title" title={e.notes ? `${e.title}: ${e.notes}` : e.title}>
        {e.title}
      </span>
      {e.time && !past && e.date === dayKey(now) && <span className="lv-ev__until">{untilLabel(eventStart(e), now)}</span>}
      {onRemove && (
        <button type="button" className="lv-ev__x" aria-label={`Remove ${e.title}`} title="Remove" onClick={onRemove}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}
    </li>
  )
}

/**
 * The calendar in the menu: today as a tear-off page with what is planned, and the month one click away. Events are
 * added here, or by telling Margin ("remind me about the dentist on Friday at 3").
 */
export function CalendarCard({ events, now, weekStart }: { events: CalEvent[]; now: number; weekStart: WeekStart }): ReactElement {
  const today = new Date(now)
  const todayKey = dayKey(today)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(todayKey)
  const [view, setView] = useState({ y: today.getFullYear(), m: today.getMonth() })
  const [title, setTitle] = useState('')
  const [time, setTime] = useState('')
  const [error, setError] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)

  const day = open ? picked : todayKey
  const dayEvents = eventsOn(events, day)
  const busy = useMemo(() => new Set(events.map((e) => e.date)), [events])
  const grid = useMemo(() => monthGrid(view.y, view.m, weekStart), [view, weekStart])
  const heads = useMemo(() => weekdayHeads(weekStart), [weekStart])
  const pickedDate = parseDay(day)

  const add = async (): Promise<void> => {
    const t = title.trim()
    if (!t) return
    const at = time.trim() ? normalizeTime(time) : null
    if (time.trim() && !at) {
      setError('Write the time like 15:30 or 3pm.')
      return
    }
    const r = await window.margin.invoke('calendar:add', { title: t, date: day, time: at })
    if (r?.error) {
      setError(r.error)
      return
    }
    setTitle('')
    setTime('')
    setError('')
    titleRef.current?.focus()
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void add()
    }
    // Escape clears a half-typed event first; only an empty form lets it close the menu.
    if (e.key === 'Escape' && (title || time)) {
      e.stopPropagation()
      setTitle('')
      setTime('')
      setError('')
    }
  }
  const step = (by: number): void => {
    const d = new Date(view.y, view.m + by, 1)
    setView({ y: d.getFullYear(), m: d.getMonth() })
  }

  return (
    <div className={`lv-cal${open ? ' is-open' : ''}`}>
      <div className="lv-cal__head">
        <button
          type="button"
          className="lv-cal__leaf"
          aria-expanded={open}
          title={open ? 'Hide the month' : 'Show the month'}
          onClick={() => {
            setOpen(!open)
            setPicked(todayKey)
            setView({ y: today.getFullYear(), m: today.getMonth() })
          }}
        >
          <DayLeaf date={open ? pickedDate : today} />
        </button>
        <div className="lv-cal__day">
          <span className="lv-cal__date">
            {day === todayKey ? 'Today' : pickedDate.toLocaleDateString([], { weekday: 'long' })}
            <em>{pickedDate.toLocaleDateString([], { day: 'numeric', month: 'long' })}</em>
          </span>
          {dayEvents.length ? (
            <ul className="lv-evs">
              {dayEvents.slice(0, open ? 6 : 3).map((e) => (
                <EventRow key={e.id} e={e} now={today} onRemove={open ? () => void window.margin.invoke('calendar:remove', e.id) : undefined} />
              ))}
              {dayEvents.length > (open ? 6 : 3) && <li className="lv-ev is-more">and {dayEvents.length - (open ? 6 : 3)} more</li>}
            </ul>
          ) : (
            <span className="lv-cal__free">{open ? 'Nothing planned. Add something below.' : 'Nothing planned. Tell Margin, or open the month to add.'}</span>
          )}
        </div>
      </div>

      {open && (
        <div className="lv-cal__month">
          <div className="lv-cal__nav">
            <button type="button" aria-label="Previous month" onClick={() => step(-1)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14.5 6l-6 6 6 6" />
              </svg>
            </button>
            <span>{new Date(view.y, view.m, 1).toLocaleDateString([], { month: 'long', year: 'numeric' })}</span>
            <button type="button" aria-label="Next month" onClick={() => step(1)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9.5 6l6 6-6 6" />
              </svg>
            </button>
          </div>
          <div className="lv-grid" role="grid" aria-label="Month">
            {heads.map((h, i) => (
              <span key={i} className="lv-grid__head" aria-hidden="true">
                {h}
              </span>
            ))}
            {grid.flat().map((c) => (
              <button
                key={c.day}
                type="button"
                className={`lv-grid__day${c.inMonth ? '' : ' is-out'}${c.day === todayKey ? ' is-today' : ''}${c.day === picked ? ' is-picked' : ''}`}
                aria-label={parseDay(c.day).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) + (busy.has(c.day) ? ', has events' : '')}
                aria-pressed={c.day === picked}
                onClick={() => {
                  setPicked(c.day)
                  setError('')
                }}
              >
                {c.n}
                {busy.has(c.day) && <i />}
              </button>
            ))}
          </div>
          <div className="lv-add">
            <input ref={titleRef} className="lv-add__title" aria-label="New event" placeholder={`Add to ${pickedDate.toLocaleDateString([], { day: 'numeric', month: 'short' })}`} value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} onKeyDown={onKey} />
            <input className="lv-add__time" aria-label="Time (optional)" placeholder="Time" value={time} maxLength={8} onChange={(e) => setTime(e.target.value)} onKeyDown={onKey} />
            <button type="button" className="lv-add__go" disabled={!title.trim()} onClick={() => void add()}>
              Add
            </button>
          </div>
          {error && (
            <p className="lv-add__error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
