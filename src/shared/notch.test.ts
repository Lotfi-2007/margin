import { describe, expect, it } from 'vitest'
import { ALL_IDLE_ON, eyeOffset, notchRadius, pickIdleFace, presenceStep, sanitizeIdlePrefs, tidyStatus } from './notch'
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings'

const near = { dx: 40, dy: 20, here: true }
const far = { dx: 600, dy: 500, here: true }

describe('notch settings', () => {
  it('defaults to the attached notch with all five animations on', () => {
    expect(DEFAULT_SETTINGS.notchStyle).toBe('attached')
    expect(DEFAULT_SETTINGS.idleAnimations).toEqual(ALL_IDLE_ON)
  })

  it('switches to floating and rejects unknown styles', () => {
    expect(sanitizeSettings({ notchStyle: 'floating' }, DEFAULT_SETTINGS).notchStyle).toBe('floating')
    expect(sanitizeSettings({ notchStyle: 'island' as never }, DEFAULT_SETTINGS).notchStyle).toBe('attached')
  })

  it('migrates the old on/off switch and keeps per-animation choices', () => {
    expect(sanitizeIdlePrefs(false, ALL_IDLE_ON)).toEqual({ watch: false, peek: false, doze: false, wave: false, celebrate: false })
    expect(sanitizeIdlePrefs({ doze: false, bogus: true }, ALL_IDLE_ON)).toEqual({ ...ALL_IDLE_ON, doze: false })
    expect(sanitizeSettings({ idleAnimations: false as never }, DEFAULT_SETTINGS).idleAnimations.watch).toBe(false)
  })
})

describe('idle face', () => {
  const base = { prefs: ALL_IDLE_ON, hovered: false, cursor: null, away: false, oneShot: null }

  it('rests when the cursor is elsewhere', () => {
    expect(pickIdleFace(base)).toBe('rest')
    expect(pickIdleFace({ ...base, cursor: { ...far, here: false } })).toBe('rest')
  })

  it('watches from afar, peeks up close, and shows the hint when hovered', () => {
    expect(pickIdleFace({ ...base, cursor: far })).toBe('watch')
    expect(pickIdleFace({ ...base, cursor: near })).toBe('peek')
    expect(pickIdleFace({ ...base, cursor: near, hovered: true })).toBe('hover')
  })

  it('fades back to resting when the mouse is still', () => {
    expect(pickIdleFace({ ...base, cursor: far, moving: false })).toBe('rest')
    expect(pickIdleFace({ ...base, cursor: near, moving: false })).toBe('rest')
    expect(pickIdleFace({ ...base, cursor: near, moving: false, hovered: true })).toBe('hover')
  })

  it('respects animations that are turned off', () => {
    const prefs = { ...ALL_IDLE_ON, peek: false, watch: false, doze: false }
    expect(pickIdleFace({ ...base, prefs, cursor: near })).toBe('rest')
    expect(pickIdleFace({ ...base, prefs, away: true })).toBe('rest')
    expect(pickIdleFace({ ...base, prefs: { ...ALL_IDLE_ON, wave: false }, oneShot: 'wave' })).toBe('rest')
  })

  it('dozes while away and plays one-shots first', () => {
    expect(pickIdleFace({ ...base, away: true, cursor: far })).toBe('doze')
    expect(pickIdleFace({ ...base, away: true, oneShot: 'wave' })).toBe('wave')
  })
})

describe('notch helpers', () => {
  it('keeps the eyes inside the notch', () => {
    expect(eyeOffset(0, 0)).toEqual({ x: 0, y: 0 })
    const f = eyeOffset(10_000, 10_000)
    expect(f.x).toBeLessThanOrEqual(3.2)
    expect(f.y).toBeLessThanOrEqual(2.4)
    expect(eyeOffset(-10_000, 0).x).toBeGreaterThanOrEqual(-3.2)
  })

  it('reports going away and coming back', () => {
    expect(presenceStep(10, 400).away).toBe(true)
    expect(presenceStep(400, 0)).toEqual({ away: false, welcomeBack: true })
    expect(presenceStep(30, 0).welcomeBack).toBe(false)
  })

  it('rounds the corners by style', () => {
    expect(notchRadius('attached', 28)).toBe('0 0 15px 15px')
    expect(notchRadius('floating', 28)).toBe('14px')
    expect(notchRadius('attached', 70)).toBe('0 0 20px 20px')
  })

  it('tidies status text', () => {
    expect(tidyStatus('drawing “Bike drivetrain”')).toBe('Bike drivetrain')
    expect(tidyStatus('planning the sketch…')).toBe('Planning the sketch')
    expect(tidyStatus(undefined)).toBe('')
  })
})

describe('adaptive notch', () => {
  it('shrinks over the desktop and native apps but not browsers', async () => {
    const { shouldShrink, isOwnProcess } = await import('./notch')
    expect(shouldShrink('smart', 'explorer')).toBe(true)
    expect(shouldShrink('smart', 'WINWORD.EXE')).toBe(true)
    expect(shouldShrink('smart', 'C:\\Program Files\\Google\\Chrome\\chrome.exe')).toBe(false)
    expect(shouldShrink('smart', 'msedge')).toBe(false)
    expect(shouldShrink('smart', null)).toBe(false)
    expect(shouldShrink('full', 'explorer')).toBe(false)
    expect(shouldShrink('small', 'firefox')).toBe(true)
    expect(isOwnProcess('Margin.exe')).toBe(true)
  })

  it('defaults to Smart with the menu inside the notch', () => {
    expect(DEFAULT_SETTINGS.notchShrink).toBe('smart')
    expect(DEFAULT_SETTINGS.menuLayout).toBe('notch')
    expect(sanitizeSettings({ menuLayout: 'separate', notchShrink: 'full' }, DEFAULT_SETTINGS)).toMatchObject({ menuLayout: 'separate', notchShrink: 'full' })
    expect(sanitizeSettings({ menuLayout: 'popup' as never }, DEFAULT_SETTINGS).menuLayout).toBe('notch')
  })
})
