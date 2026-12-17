import { ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { randomUUID } from 'crypto'
import { join } from 'path'
import { dayKey, dueReminders, eventStart, isDay, normalizeTime, sanitizeEvent, sortEvents, type CalEvent } from '@shared/live'
import { dataDir, getSettings } from './services'
import { broadcast, getPillWindow } from './windows'
import { notify } from './notify'

/** Events older than this are dropped when the file is saved, so it never grows without limit. */
const KEEP_PAST_DAYS = 400
const MAX_EVENTS = 2000

/**
 * Margin's own calendar: events kept in calendar.json in Margin's data folder, on this PC only. The notch shows the
 * date and what is next, the menu shows the month, and agents can add events when asked ("remind me on Friday...").
 */
export class CalendarStore {
  private events: CalEvent[]

  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true })
    this.events = this.load()
  }

  private get file(): string {
    return join(this.dir, 'calendar.json')
  }

  private load(): CalEvent[] {
    if (!existsSync(this.file)) return []
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as { events?: unknown[] }
      return (Array.isArray(raw?.events) ? raw.events : []).map(sanitizeEvent).filter((e): e is CalEvent => e !== null).slice(0, MAX_EVENTS)
    } catch {
      return []
    }
  }

  private save(now = new Date()): void {
    const cutoff = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP_PAST_DAYS))
    this.events = sortEvents(this.events.filter((e) => e.date >= cutoff)).slice(-MAX_EVENTS)
    writeFileSync(this.file, JSON.stringify({ events: this.events }, null, 1))
  }

  /** Events from `from` to `to` (YYYY-MM-DD, inclusive); everything when no range is given. */
  list(from?: string, to?: string): CalEvent[] {
    return sortEvents(this.events.filter((e) => (!from || e.date >= from) && (!to || e.date <= to))).map((e) => ({ ...e }))
  }

  add(input: { title: unknown; date: unknown; time?: unknown; notes?: unknown }): CalEvent {
    if (!isDay(input.date)) throw new Error('The date must be a real day written as YYYY-MM-DD.')
    const time = input.time == null || input.time === '' ? null : normalizeTime(String(input.time))
    if (input.time != null && input.time !== '' && !time) throw new Error('The time must look like 14:30 (or leave it out for an all-day event).')
    const ev = sanitizeEvent({ id: randomUUID().slice(0, 10), title: input.title, date: input.date, time, notes: input.notes })
    if (!ev) throw new Error('An event needs a title.')
    // A reminder for something already under way would fire the moment it is added.
    if (ev.time && eventStart(ev).getTime() < Date.now() - 5 * 60_000) ev.reminded = true
    this.events.push(ev)
    this.save()
    return { ...ev }
  }

  remove(id: string): CalEvent | null {
    const i = this.events.findIndex((e) => e.id === id)
    if (i === -1) return null
    const [gone] = this.events.splice(i, 1)
    this.save()
    return gone
  }

  /** Marks reminders as shown and returns the events they were for. */
  takeDue(now: Date, remindMin: number): CalEvent[] {
    const due = dueReminders(this.events, now, remindMin)
    if (!due.length) return []
    for (const e of due) e.reminded = true
    this.save(now)
    return due.map((e) => ({ ...e }))
  }
}

let store: CalendarStore | null = null

export function getCalendar(): CalendarStore {
  if (!store) store = new CalendarStore(dataDir())
  return store
}

function changed(): void {
  broadcast('calendar:changed', getCalendar().list())
}

/** Adds an event and tells every window. Used by the menu and by agents. */
export function addEvent(input: { title: unknown; date: unknown; time?: unknown; notes?: unknown }): CalEvent {
  const ev = getCalendar().add(input)
  changed()
  return ev
}

export function removeEvent(id: string): CalEvent | null {
  const gone = getCalendar().remove(id)
  if (gone) changed()
  return gone
}

let timer: NodeJS.Timeout | null = null

function checkReminders(): void {
  const live = getSettings().get().notchLive
  if (!live.calendar) return
  const due = getCalendar().takeDue(new Date(), live.remindMin)
  if (!due.length) return
  changed()
  for (const e of due) {
    const mins = Math.round((eventStart(e).getTime() - Date.now()) / 60_000)
    const when = mins > 0 ? `In ${mins} minute${mins === 1 ? '' : 's'}, at ${e.time}` : `Now, at ${e.time}`
    notify({ title: e.title, body: e.notes ? `${when}. ${e.notes}` : `${when}.` })
    // The notch itself announces it too, for a few seconds.
    getPillWindow()?.webContents.send('calendar:reminder', { id: e.id, title: e.title, time: e.time, mins })
  }
}

export function startCalendar(): void {
  if (timer) return
  timer = setInterval(checkReminders, 20_000)
}

export function stopCalendar(): void {
  if (timer) clearInterval(timer)
  timer = null
}

export function registerCalendarIpc(): void {
  ipcMain.handle('calendar:list', () => getCalendar().list())
  ipcMain.handle('calendar:add', (_e, input: { title: unknown; date: unknown; time?: unknown; notes?: unknown }) => {
    try {
      return { event: addEvent(input ?? ({} as never)) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Could not add that event.' }
    }
  })
  ipcMain.handle('calendar:remove', (_e, id: unknown) => (typeof id === 'string' ? removeEvent(id) !== null : false))
}
