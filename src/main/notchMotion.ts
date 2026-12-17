import { ipcMain, powerMonitor, screen } from 'electron'
import { IDLE_NAMES, isOwnProcess, presenceStep, shouldShrink, type IdleName } from '@shared/notch'
import { getPillWindow } from './windows'
import { getPillStatus, isPillExpanded } from './pill'
import { getHelper, getSettings } from './services'

const CURSOR_MS = 40
const PRESENCE_MS = 2000
const FOREGROUND_MS = 1000

let cursorTimer: NodeJS.Timeout | null = null
let presenceTimer: NodeJS.Timeout | null = null
let foregroundTimer: NodeJS.Timeout | null = null
let compact: boolean | null = null
let lastProcess: string | null = null
let checking = false
let last = { dx: NaN, dy: NaN, here: false }
let lastIdle = 0
let away = false

/**
 * Feeds the notch's idle animations: where the cursor is relative to the notch (Watch, Peek) and whether the user
 * is away or just came back (Doze, Welcome back). Only system idle time is read, never keystrokes, and the cursor is
 * only polled while the notch is resting and one of those animations is on.
 */
export function startNotchMotion(): void {
  stopNotchMotion()
  // "Preview on notch" in Settings plays that animation once on the real notch.
  ipcMain.removeHandler('notch:compact')
  ipcMain.handle('notch:compact', () => currentCompact())
  ipcMain.removeAllListeners('notch:preview')
  ipcMain.on('notch:preview', (_e, name: IdleName) => {
    if (IDLE_NAMES.includes(name)) getPillWindow()?.webContents.send('notch:one-shot', name)
  })
  cursorTimer = setInterval(() => {
    const win = getPillWindow()
    if (!win || win.isDestroyed()) return
    const prefs = getSettings().get().idleAnimations
    if (!(prefs.watch || prefs.peek) || isPillExpanded() || getPillStatus().state !== 'idle') return
    const b = win.getBounds()
    const p = screen.getCursorScreenPoint()
    const d = screen.getDisplayNearestPoint(p)
    const pillDisplay = screen.getDisplayMatching(b)
    const next = { dx: Math.round(p.x - (b.x + b.width / 2)), dy: Math.round(p.y - b.y), here: d.id === pillDisplay.id }
    if (Math.abs(next.dx - last.dx) < 2 && Math.abs(next.dy - last.dy) < 2 && next.here === last.here) return
    last = next
    win.webContents.send('notch:cursor', next)
  }, CURSOR_MS)

  presenceTimer = setInterval(() => {
    const idle = powerMonitor.getSystemIdleTime()
    const step = presenceStep(lastIdle, idle)
    lastIdle = idle
    const win = getPillWindow()
    if (!win || win.isDestroyed()) return
    if (step.away !== away) {
      away = step.away
      win.webContents.send('notch:presence', { away })
    }
    if (step.welcomeBack) win.webContents.send('notch:welcome')
  }, PRESENCE_MS)

  // Smart shrink: which app is in front decides whether the resting notch becomes a thin handle. Only the process
  // name is read. Margin's own windows (the open menu, Settings) keep whatever the app behind them decided.
  const pushCompact = (): void => {
    const pref = getSettings().get().notchShrink
    const next = shouldShrink(pref, lastProcess)
    if (next === compact) return
    compact = next
    getPillWindow()?.webContents.send('notch:compact', compact)
  }
  foregroundTimer = setInterval(() => {
    if (getSettings().get().notchShrink !== 'smart') return pushCompact()
    if (checking || isPillExpanded()) return
    checking = true
    getHelper()
      .call<{ title: string; process: string }>('foreground', {}, 800)
      .then((fg) => {
        if (fg?.process && !isOwnProcess(fg.process)) lastProcess = fg.process
        pushCompact()
      })
      .catch(() => {})
      .finally(() => (checking = false))
  }, FOREGROUND_MS)
}

/** The pill reloaded or asked: tell it the current shrink state. */
export function currentCompact(): boolean {
  return compact ?? false
}

export function stopNotchMotion(): void {
  if (cursorTimer) clearInterval(cursorTimer)
  if (presenceTimer) clearInterval(presenceTimer)
  if (foregroundTimer) clearInterval(foregroundTimer)
  cursorTimer = presenceTimer = foregroundTimer = null
}
