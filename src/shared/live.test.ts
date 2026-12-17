import { describe, expect, it } from 'vitest'
import {
  appLabel,
  clock,
  dayKey,
  DEFAULT_NOTCH_LIVE,
  dueReminders,
  eventsOn,
  isDay,
  mediaPosition,
  monthGrid,
  nextEvent,
  normalizeTime,
  parseMediaLine,
  sanitizeEvent,
  sanitizeNotchLive,
  untilLabel,
  weekdayHeads,
  type CalEvent
} from './live'

const ev = (over: Partial<CalEvent>): CalEvent => ({ id: 'a1', title: 'Dentist', date: '2026-11-16', time: '15:00', ...over })

describe('notch live settings', () => {
  it('keeps valid values and drops the rest', () => {
    const out = sanitizeNotchLive({ media: false, rest: 'date', weekStart: 6, remindMin: 30, shelf: 'yes', calendar: 1 }, DEFAULT_NOTCH_LIVE)
    expect(out).toEqual({ ...DEFAULT_NOTCH_LIVE, media: false, rest: 'date', weekStart: 6, remindMin: 30 })
  })
  it('ignores junk', () => {
    expect(sanitizeNotchLive('nope', DEFAULT_NOTCH_LIVE)).toEqual(DEFAULT_NOTCH_LIVE)
    expect(sanitizeNotchLive({ rest: 'everything', weekStart: 3, remindMin: 7 }, DEFAULT_NOTCH_LIVE)).toEqual(DEFAULT_NOTCH_LIVE)
  })
})

describe('now playing', () => {
  it('names the app', () => {
    expect(appLabel('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify')).toBe('Spotify')
    expect(appLabel('Telegram.TelegramDesktop')).toBe('Telegram')
    expect(appLabel('chrome.exe')).toBe('Chrome')
    expect(appLabel('C:\\Apps\\quodlibet.exe')).toBe('Quodlibet')
    expect(appLabel('')).toBe('')
  })
  it('reads a line from the helper', () => {
    const m = parseMediaLine({ event: 'media', has: true, title: ' Snowman ', artist: 'Sia', album: '', app: 'Telegram.TelegramDesktop', playing: true, position: 12.5, duration: 200, at: 1000, canNext: true, canPrev: false, canSeek: true, track: 't', art: '' })
    expect(m).toMatchObject({ title: 'Snowman', artist: 'Sia', app: 'Telegram', playing: true, position: 12.5, duration: 200, canNext: true, canPrev: false, art: '' })
  })
  it('treats nothing playing, and junk, as nothing', () => {
    expect(parseMediaLine({ event: 'media', has: false })).toBeNull()
    expect(parseMediaLine({ event: 'media', has: true, title: '', artist: '' })).toBeNull()
    expect(parseMediaLine('x')).toBeNull()
    expect(parseMediaLine(null)).toBeNull()
  })
  it('only accepts a cover that is base64', () => {
    const base = { event: 'media', has: true, title: 'A', artist: 'B' }
    expect(parseMediaLine({ ...base, art: 'A'.repeat(200) })!.art).toBe(`data:image/jpeg;base64,${'A'.repeat(200)}`)
    expect(parseMediaLine({ ...base, art: '"><script>' + 'A'.repeat(200) })!.art).toBe('')
  })
  it('uses the artist as the title when there is no title, and never runs past the end', () => {
    const m = parseMediaLine({ event: 'media', has: true, title: '', artist: 'Radio', position: 500, duration: 100 })!
    expect(m.title).toBe('Radio')
    expect(m.artist).toBe('')
    expect(m.position).toBe(100)
  })
  it('counts on from the last report while playing', () => {
    const m = { position: 10, duration: 60, at: 1000, playing: true }
    expect(mediaPosition(m, 6000)).toBe(15)
    expect(mediaPosition(m, 999_000)).toBe(60)
    expect(mediaPosition({ ...m, playing: false }, 6000)).toBe(10)
    expect(mediaPosition({ ...m, duration: 0 }, 6000)).toBe(15)
  })
  it('writes times', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(75.9)).toBe('1:15')
    expect(clock(3700)).toBe('1:01:40')
  })
})

describe('calendar', () => {
  it('accepts only real days', () => {
    expect(isDay('2026-11-16')).toBe(true)
    expect(isDay('2026-02-30')).toBe(false)
    expect(isDay('16/11/2026')).toBe(false)
    expect(isDay(20261116)).toBe(false)
  })
  it('reads times the way people write them', () => {
    expect(normalizeTime('9:5')).toBe('09:05')
    expect(normalizeTime('3pm')).toBe('15:00')
    expect(normalizeTime('12am')).toBe('00:00')
    expect(normalizeTime('15h30')).toBe('15:30')
    expect(normalizeTime('3:30 PM')).toBe('15:30')
    expect(normalizeTime('25:00')).toBeNull()
    expect(normalizeTime('soon')).toBeNull()
    expect(normalizeTime('')).toBeNull()
  })
  it('cleans events from the file', () => {
    expect(sanitizeEvent({ id: 'x1', title: '  Exam \n maths ', date: '2026-11-20', time: '09:00', extra: 1 })).toEqual({ id: 'x1', title: 'Exam maths', date: '2026-11-20', time: '09:00' })
    expect(sanitizeEvent({ id: 'x1', title: 'Rent', date: '2026-11-20', time: '9am' })).toMatchObject({ time: null })
    expect(sanitizeEvent({ id: 'x1', title: '', date: '2026-11-20' })).toBeNull()
    expect(sanitizeEvent({ id: '../x', title: 'A', date: '2026-11-20' })).toBeNull()
    expect(sanitizeEvent({ id: 'x1', title: 'A', date: '2026-13-01' })).toBeNull()
  })
  it('lists a day in order, all-day first', () => {
    const list = [ev({ id: 'b', time: '15:00' }), ev({ id: 'c', time: null, title: 'Rent' }), ev({ id: 'a', time: '09:00', title: 'Gym' }), ev({ id: 'd', date: '2026-11-17' })]
    expect(eventsOn(list, '2026-11-16').map((e) => e.id)).toEqual(['c', 'a', 'b'])
  })
  it('finds what is next', () => {
    const now = new Date(2026, 10, 16, 14, 0)
    const list = [ev({ id: 'past', time: '09:00' }), ev({ id: 'allday', time: null }), ev({ id: 'next', time: '15:00' }), ev({ id: 'later', date: '2026-11-18', time: '08:00' })]
    expect(nextEvent(list, now)?.id).toBe('next')
    // Just started still counts for ten minutes.
    expect(nextEvent(list, new Date(2026, 10, 16, 15, 5))?.id).toBe('next')
    expect(nextEvent(list, new Date(2026, 10, 16, 15, 20))?.id).toBe('later')
    expect(nextEvent([], now)).toBeNull()
  })
  it('says how long until', () => {
    const now = new Date(2026, 10, 16, 14, 0)
    expect(untilLabel(new Date(2026, 10, 16, 14, 12), now)).toBe('in 12 min')
    expect(untilLabel(new Date(2026, 10, 16, 14, 0), now)).toBe('now')
    expect(untilLabel(new Date(2026, 10, 16, 16, 0), now)).toBe('in 2 h')
    expect(untilLabel(new Date(2026, 10, 16, 15, 30), now)).toBe('in 1 h 30 min')
    expect(untilLabel(new Date(2026, 10, 17, 9, 0), now)).toBe('tomorrow')
    expect(untilLabel(new Date(2026, 10, 16, 13, 0), now)).toBe('earlier')
  })
  it('knows which reminders are due', () => {
    const list = [ev({ id: 'soon', time: '14:08' }), ev({ id: 'far', time: '18:00' }), ev({ id: 'done', time: '14:05', reminded: true }), ev({ id: 'allday', time: null }), ev({ id: 'old', time: '09:00' })]
    const now = new Date(2026, 10, 16, 14, 0)
    expect(dueReminders(list, now, 10).map((e) => e.id)).toEqual(['soon'])
    expect(dueReminders(list, now, -1)).toEqual([])
    expect(dueReminders(list, now, 0)).toEqual([])
  })
  it('lays out a month', () => {
    // November 2026 starts on a Sunday.
    const mon = monthGrid(2026, 10, 1)
    expect(mon[0].map((c) => c.n)).toEqual([26, 27, 28, 29, 30, 31, 1])
    expect(mon[0][6]).toEqual({ day: '2026-11-01', n: 1, inMonth: true })
    expect(mon.length).toBe(6)
    const sun = monthGrid(2026, 10, 0)
    expect(sun[0][0]).toEqual({ day: '2026-11-01', n: 1, inMonth: true })
    expect(sun.length).toBe(5)
    const sat = monthGrid(2026, 10, 6)
    expect(sat[0].map((c) => c.n)).toEqual([31, 1, 2, 3, 4, 5, 6])
    expect(mon.flat().filter((c) => c.inMonth).length).toBe(30)
  })
  it('heads the week from its first day', () => {
    expect(weekdayHeads(1, 'en-US')).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'])
    expect(weekdayHeads(6, 'en-US')[0]).toBe('Sa')
  })
  it('keys days in local time', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})
