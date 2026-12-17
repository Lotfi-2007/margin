/**
 * What lives in the notch besides Margin itself: what is playing on the PC and the user's calendar.
 * Pure logic, shared by main, renderer and tests.
 */

// ---- Settings

export type RestShow = 'auto' | 'media' | 'date' | 'none'
export const REST_SHOWS: RestShow[] = ['auto', 'media', 'date', 'none']
/** First day of the week: 0 Sunday, 1 Monday, 6 Saturday. */
export type WeekStart = 0 | 1 | 6
export const WEEK_STARTS: WeekStart[] = [1, 0, 6]
/** Minutes before an event's time that Margin reminds you; -1 turns reminders off. */
export const REMIND_CHOICES = [-1, 0, 5, 10, 30, 60]

export interface NotchLive {
  /** Show what is playing, with play, pause and skip. */
  media: boolean
  /** Show the date and your events. */
  calendar: boolean
  /** What the resting notch shows next to "Margin". Auto: music while it plays, otherwise the date. */
  rest: RestShow
  /** Hovering the notch opens a shelf with the controls and today's events. */
  shelf: boolean
  remindMin: number
  weekStart: WeekStart
}

export const DEFAULT_NOTCH_LIVE: NotchLive = { media: true, calendar: true, rest: 'auto', shelf: true, remindMin: 10, weekStart: 1 }

export function sanitizeNotchLive(input: unknown, base: NotchLive): NotchLive {
  const out = { ...base }
  if (!input || typeof input !== 'object') return out
  const v = input as Record<string, unknown>
  if (typeof v.media === 'boolean') out.media = v.media
  if (typeof v.calendar === 'boolean') out.calendar = v.calendar
  if (typeof v.shelf === 'boolean') out.shelf = v.shelf
  if (REST_SHOWS.includes(v.rest as RestShow)) out.rest = v.rest as RestShow
  if (REMIND_CHOICES.includes(v.remindMin as number)) out.remindMin = v.remindMin as number
  if (WEEK_STARTS.includes(v.weekStart as WeekStart)) out.weekStart = v.weekStart as WeekStart
  return out
}

// ---- Now playing

export interface MediaInfo {
  title: string
  artist: string
  album: string
  /** The app that plays it, as a readable name ("Spotify", "Chrome"). */
  app: string
  playing: boolean
  /** Seconds into the track when it was measured, and when that was (ms since 1970). */
  position: number
  duration: number
  at: number
  canNext: boolean
  canPrev: boolean
  canSeek: boolean
  /** Changes when the track does. */
  track: string
  /** Cover as a data URL, or '' when the app gives none. */
  art: string
}

export type MediaCommand = 'toggle' | 'play' | 'pause' | 'next' | 'prev'
export const MEDIA_COMMANDS: MediaCommand[] = ['toggle', 'play', 'pause', 'next', 'prev']

const APP_NAMES: [RegExp, string][] = [
  [/spotify/i, 'Spotify'],
  [/chrome/i, 'Chrome'],
  [/msedge|microsoftedge/i, 'Edge'],
  [/firefox/i, 'Firefox'],
  [/brave/i, 'Brave'],
  [/opera/i, 'Opera'],
  [/vlc/i, 'VLC'],
  [/telegram/i, 'Telegram'],
  [/zunemusic|mediaplayer/i, 'Media Player'],
  [/zunevideo/i, 'Films & TV'],
  [/itunes|applemusic/i, 'Apple Music'],
  [/deezer/i, 'Deezer'],
  [/tidal/i, 'Tidal'],
  [/foobar/i, 'foobar2000'],
  [/musicbee/i, 'MusicBee'],
  [/aimp/i, 'AIMP'],
  [/youtube/i, 'YouTube'],
  [/discord/i, 'Discord'],
  [/whatsapp/i, 'WhatsApp']
]

/** "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify" → "Spotify"; "chrome.exe" → "Chrome". */
export function appLabel(id: string): string {
  if (!id) return ''
  for (const [re, name] of APP_NAMES) if (re.test(id)) return name
  const base = id.split('!')[0].split('_')[0].split(/[\\/]/).pop()!.replace(/\.exe$/i, '')
  const last = base.split('.').pop() || base
  return last.charAt(0).toUpperCase() + last.slice(1)
}

/** Turns one line from resources/media.ps1 into what the notch shows. null when nothing is playing. */
export function parseMediaLine(msg: unknown): MediaInfo | null {
  if (!msg || typeof msg !== 'object') return null
  const m = msg as Record<string, unknown>
  if (m.event !== 'media' || m.has !== true) return null
  const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '')
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
  const title = str(m.title).trim()
  const artist = str(m.artist).trim()
  if (!title && !artist) return null
  const art = typeof m.art === 'string' && /^[A-Za-z0-9+/=]{100,400000}$/.test(m.art) ? `data:image/jpeg;base64,${m.art}` : ''
  const duration = num(m.duration)
  return {
    title: title || artist,
    artist: title ? artist : '',
    album: str(m.album).trim(),
    app: appLabel(str(m.app)),
    playing: m.playing === true,
    position: duration ? Math.min(num(m.position), duration) : num(m.position),
    duration,
    at: num(m.at) || Date.now(),
    canNext: m.canNext === true,
    canPrev: m.canPrev === true,
    canSeek: m.canSeek === true,
    track: str(m.track, 600),
    art
  }
}

/** Where the track is now: apps report the position only now and then, so count on from the last report. */
export function mediaPosition(m: Pick<MediaInfo, 'position' | 'duration' | 'at' | 'playing'>, now: number): number {
  const p = m.playing ? m.position + Math.max(0, now - m.at) / 1000 : m.position
  return m.duration > 0 ? Math.min(m.duration, Math.max(0, p)) : Math.max(0, p)
}

/** 75 → "1:15"; 3700 → "1:01:40". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

// ---- Calendar

export interface CalEvent {
  id: string
  title: string
  /** Local day, YYYY-MM-DD. */
  date: string
  /** Local time HH:MM, or null for an all-day event. */
  time: string | null
  notes?: string
  /** Set once the reminder for this event has been shown. */
  reminded?: boolean
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Accepts YYYY-MM-DD only, and only real days (no February 30th). */
export function isDay(s: unknown): s is string {
  if (typeof s !== 'string') return false
  const m = DATE_RE.exec(s)
  if (!m) return false
  const d = new Date(+m[1], +m[2] - 1, +m[3])
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3]
}

export function parseDay(s: string): Date {
  const m = DATE_RE.exec(s)!
  return new Date(+m[1], +m[2] - 1, +m[3])
}

/** "9:5" / "09:05" / "9am" / "3:30 pm" / "15h" → "09:05" etc; null when it is not a time. */
export function normalizeTime(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const s = input.trim().toLowerCase()
  if (!s) return null
  const m = /^(\d{1,2})(?:[:.h](\d{1,2})?)?\s*(am|pm)?$/.exec(s)
  if (!m) return null
  let h = +m[1]
  const min = m[2] ? +m[2] : 0
  if (m[3] === 'pm' && h < 12) h += 12
  if (m[3] === 'am' && h === 12) h = 0
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

/** Keeps only well-formed events; anything else in the file is dropped rather than trusted. */
export function sanitizeEvent(input: unknown): CalEvent | null {
  if (!input || typeof input !== 'object') return null
  const v = input as Record<string, unknown>
  const title = typeof v.title === 'string' ? v.title.replace(/\s+/g, ' ').trim().slice(0, 140) : ''
  if (!title || !isDay(v.date)) return null
  const time = typeof v.time === 'string' && TIME_RE.test(v.time) ? v.time : null
  const id = typeof v.id === 'string' && /^[\w-]{1,40}$/.test(v.id) ? v.id : ''
  if (!id) return null
  const ev: CalEvent = { id, title, date: v.date, time }
  if (typeof v.notes === 'string' && v.notes.trim()) ev.notes = v.notes.trim().slice(0, 600)
  if (v.reminded === true) ev.reminded = true
  return ev
}

/** When the event starts (all-day: midnight). */
export function eventStart(e: Pick<CalEvent, 'date' | 'time'>): Date {
  const d = parseDay(e.date)
  if (e.time) {
    const [h, m] = e.time.split(':').map(Number)
    d.setHours(h, m, 0, 0)
  }
  return d
}

export function sortEvents<T extends Pick<CalEvent, 'date' | 'time' | 'title'>>(list: T[]): T[] {
  return [...list].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title))
}

/** Today's events, in order (all-day first). */
export function eventsOn(list: CalEvent[], day: string): CalEvent[] {
  return sortEvents(list.filter((e) => e.date === day))
}

/** The next timed event that has not started yet (today or later), or one that started under 10 minutes ago. */
export function nextEvent(list: CalEvent[], now: Date): CalEvent | null {
  const from = now.getTime() - 10 * 60_000
  const upcoming = list.filter((e) => e.time && eventStart(e).getTime() >= from)
  return sortEvents(upcoming)[0] ?? null
}

/** "in 12 min", "in 2 h", "now", "tomorrow", "Fri"; short enough for the notch. */
export function untilLabel(start: Date, now: Date): string {
  const mins = Math.round((start.getTime() - now.getTime()) / 60_000)
  if (mins <= 0 && mins > -10) return 'now'
  if (mins < 0) return 'earlier'
  if (mins < 60) return `in ${mins} min`
  const sameDay = dayKey(start) === dayKey(now)
  if (sameDay) {
    const h = Math.floor(mins / 60)
    const m = mins % 60
    return m >= 5 && h < 3 ? `in ${h} h ${m} min` : `in ${h} h`
  }
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  if (dayKey(start) === dayKey(tomorrow)) return 'tomorrow'
  const days = Math.round((parseDay(dayKey(start)).getTime() - parseDay(dayKey(now)).getTime()) / 86_400_000)
  if (days < 7) return start.toLocaleDateString([], { weekday: 'short' })
  return start.toLocaleDateString([], { day: 'numeric', month: 'short' })
}

/** Events whose reminder is due: `remindMin` minutes before they start, and not long past. */
export function dueReminders(list: CalEvent[], now: Date, remindMin: number): CalEvent[] {
  if (remindMin < 0) return []
  const t = now.getTime()
  return list.filter((e) => {
    if (!e.time || e.reminded) return false
    const start = eventStart(e).getTime()
    return t >= start - remindMin * 60_000 && t <= start + 5 * 60_000
  })
}

export interface MonthCell {
  day: string
  n: number
  /** Belongs to the month being shown (not the days of the neighbours that fill the first and last week). */
  inMonth: boolean
}

/** The weeks of a month as rows of seven days, starting on `weekStart`. */
export function monthGrid(year: number, month: number, weekStart: WeekStart): MonthCell[][] {
  const first = new Date(year, month, 1)
  const lead = (first.getDay() - weekStart + 7) % 7
  const daysIn = new Date(year, month + 1, 0).getDate()
  const rows = Math.ceil((lead + daysIn) / 7)
  const out: MonthCell[][] = []
  for (let r = 0; r < rows; r++) {
    const row: MonthCell[] = []
    for (let c = 0; c < 7; c++) {
      const d = new Date(year, month, 1 - lead + r * 7 + c)
      row.push({ day: dayKey(d), n: d.getDate(), inMonth: d.getMonth() === month })
    }
    out.push(row)
  }
  return out
}

/** Two-letter weekday heads in the order the grid uses. */
export function weekdayHeads(weekStart: WeekStart, locale?: string): string[] {
  const out: string[] = []
  for (let i = 0; i < 7; i++) {
    // 2024-09-01 was a Sunday.
    const d = new Date(2024, 8, 1 + ((weekStart + i) % 7))
    out.push(d.toLocaleDateString(locale, { weekday: 'short' }).slice(0, 2))
  }
  return out
}
