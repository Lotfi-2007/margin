import { screen } from 'electron'
import { IPC } from '@shared/ipc'
import { getSettings } from './services'
import { getOverlayWindow, getOverlayWindows, getPillWindow } from './windows'
import { anyPairOpen } from './ask/panels'

/** On-screen marks stay until the user clears them (or asks something new); the pill offers a Clear button. */
let marksOnScreen = 0
let finished = false

export function noteMark(): void {
  marksOnScreen++
  updateExtras()
}

/** How many marks are on screen now. */
export function marksCount(): number {
  return marksOnScreen
}

export function hasMarks(): boolean {
  return marksOnScreen > 0
}

/** Clears the marks; `instant` skips the fade (used right before a screenshot). */
export function clearMarks(instant = false): void {
  for (const w of getOverlayWindows()) w.webContents.send(IPC.overlayClear, { instant })
  marksOnScreen = 0
  updateExtras()
}

/**
 * The user's Clear (the notch's button, the tray): removes Margin's marks and the user's own ink from every screen.
 * Not used when a new question starts, so ink drawn while talking stays until the answer is done.
 */
export function clearScreen(): void {
  clearMarks()
  for (const w of getOverlayWindows()) w.webContents.send('ink:clear')
}

/** Tells the pill what can be cleared or closed, so it can show its finish bar. */
export function updateExtras(justFinished?: boolean): void {
  if (justFinished !== undefined) finished = justFinished
  const answerOpen = anyPairOpen()
  if (!answerOpen && marksOnScreen === 0) finished = false
  getPillWindow()?.webContents.send('pill:extras', { marks: marksOnScreen, answerOpen, finished })
}

// ---- Buddy cursor: a colored companion cursor drawn on the overlay of the display under the mouse.

type BuddyMode = 'follow' | 'pen'
let mode: BuddyMode = 'follow'
let timer: NodeJS.Timeout | null = null
let lastKey = ''
let lastDisplay = -1

export function setBuddyMode(m: BuddyMode): void {
  if (mode === m) return
  mode = m
  lastKey = ''
}

function tick(): void {
  const { enabled, color } = getSettings().get().buddyCursor
  const p = screen.getCursorScreenPoint()
  const d = screen.getDisplayNearestPoint(p)
  if (d.id !== lastDisplay) {
    if (lastDisplay !== -1) getOverlayWindows().forEach((w) => w.webContents.send('buddy:pos', { visible: false }))
    lastDisplay = d.id
  }
  const key = `${enabled}${color}${mode}${p.x},${p.y}`
  if (key === lastKey) return
  lastKey = key
  getOverlayWindow(d.id).webContents.send('buddy:pos', {
    visible: enabled,
    x: p.x - d.bounds.x,
    y: p.y - d.bounds.y,
    color,
    mode
  })
}

export function startBuddy(): void {
  if (!timer) timer = setInterval(tick, 16)
}

export function stopBuddy(): void {
  if (timer) clearInterval(timer)
  timer = null
}
