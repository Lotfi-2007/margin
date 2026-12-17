import { ipcMain, powerMonitor, screen } from 'electron'
import { IPC } from '@shared/ipc'
import { isOwnProcess } from '@shared/notch'
import type { PillState, PillStatus } from '@shared/pill'
import { getPillWindow, reviveWindows, setPillExpanded } from './windows'
import { getHelper } from './services'
import { logLine } from './crashLog'

const AUTO_RESET_MS: Partial<Record<PillState, number>> = { done: 7000, error: 9000 }

let status: PillStatus = { state: 'idle' }
let resetTimer: NodeJS.Timeout | null = null
let agentsRunning = 0
let live: { muted: boolean } | null = null
const expandListeners: ((on: boolean) => void)[] = []
let expanded = false
/** While a file picker opened from the menu is up, losing focus must not close the menu. */
let keepOpen = false

/**
 * Answers being written right now (a sketch, an explanation, a 3D review). While there is one, "idle" is not true:
 * something that ends early (the spoken answer is stopped with a click, a dictation turns out empty) must not make
 * the notch look finished while the drawing is still coming.
 */
let working = 0
let lastWork: PillStatus | null = null

/**
 * The pill window is click-through except over the notch. It used to learn about hovering through Electron's
 * mouse forwarding (`setIgnoreMouseEvents(true, { forward: true })`), but on Windows that forwards every mouse move
 * to this window, which then resets the cursor to an arrow: over Margin's other windows (the 3D view's grab hand,
 * the crosshair while talking) the cursor flickered between the two on every move. Instead, main watches the cursor
 * and makes the window clickable while it is over the notch's area, which the renderer reports.
 */
let hit: { x: number; y: number; width: number; height: number } | null = null
let interactive = false
/** About one frame, so a quick move-and-click on the notch still lands on it rather than on the app below. */
const HOVER_POLL_MS = 16

/** The window the user was in before the menu took the keyboard, so closing the menu can hand it back. */
let lastForeground: string | null = null
/** True while the keyboard is being handed back and the menu is about to close. */
let handingBack = false

/** Remembers which app is in front (never one of Margin's own windows). Cheap: the helper answers in a few ms. */
export async function noteForeground(): Promise<void> {
  try {
    const fg = await getHelper().call<{ process: string; hwnd?: string }>('foreground', {}, 300)
    if (fg?.hwnd && fg.hwnd !== '0' && fg.process && !isOwnProcess(fg.process)) lastForeground = fg.hwnd
  } catch {
    /* the helper is busy or restarting: keep what we knew */
  }
}

function setInteractive(on: boolean): void {
  interactive = on
  const win = getPillWindow()
  if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(!on)
}

function watchHover(): void {
  const win = getPillWindow()
  if (!win || win.isDestroyed() || expanded || !hit || !win.isVisible()) return
  const p = screen.getCursorScreenPoint()
  const b = win.getBounds()
  const x = p.x - b.x
  const y = p.y - b.y
  const over = x >= hit.x - 2 && x <= hit.x + hit.width + 2 && y >= hit.y - 2 && y <= hit.y + hit.height + 2
  if (over && !interactive) {
    setInteractive(true)
    // Chromium only fires mouseenter on the next move after the window turns clickable; tell the notch now, so a
    // cursor that stops on it still wakes it (as the old forwarded moves did).
    win.webContents.send('pill:hover-on')
    void noteForeground()
  } else if (!over && interactive) {
    setInteractive(false)
    win.webContents.send('pill:hover-off')
  }
}

function push(): void {
  const win = getPillWindow()
  if (win && !win.isDestroyed()) win.webContents.send(IPC.pillState, { ...status, agents: agentsRunning, live })
}

/** Sets what the pill shows. Transient states fall back to idle (or to the work still going on). */
export function setPill(state: PillState, text?: string): void {
  if (resetTimer) clearTimeout(resetTimer)
  resetTimer = null
  if ((state === 'thinking' || state === 'drawing') && working > 0) lastWork = { state, text }
  if (state === 'idle') {
    // "Idle" while an answer is still being made, or agents still run, would be a lie: show that work instead.
    if (working > 0 && lastWork) ({ state, text } = lastWork)
    else if (agentsRunning > 0) state = 'working'
  }
  status = { state, text }
  push()
  const ms = AUTO_RESET_MS[state]
  if (ms) resetTimer = setTimeout(() => setPill('idle'), ms)
}

/**
 * Marks the start of an answer. Call the returned function when it has ended (however it ended); the notch then
 * settles to idle if nothing else is going on.
 */
export function beginWork(): () => void {
  working++
  let ended = false
  return () => {
    if (ended) return
    ended = true
    working = Math.max(0, working - 1)
    if (working > 0) return
    lastWork = null
    if (status.state === 'thinking' || status.state === 'drawing') setPill('idle')
  }
}

/** The drawing is finished, was called off, or was closed: whatever is left of the answer is not drawing. */
export function endDrawing(): void {
  if (lastWork?.state === 'drawing') lastWork = { state: 'thinking' }
  if (status.state === 'drawing') setPill('thinking')
}

export function getPillStatus(): PillStatus {
  return { ...status, agents: agentsRunning, live }
}

/** Live mode went on, off, or was muted: the notch shows it the whole time. */
export function setPillLive(v: { muted: boolean } | null): void {
  if (live?.muted === v?.muted && !live === !v) return
  live = v
  push()
}

/** Called when the menu opens or closes. */
export function onPillExpand(fn: (on: boolean) => void): void {
  expandListeners.push(fn)
}

export function setAgentsRunning(n: number): void {
  agentsRunning = n
  if (n > 0 && status.state === 'idle') setPill('working')
  else if (n === 0 && status.state === 'working') setPill('idle')
  else push()
}

export function expandPill(on: boolean, focus = true): void {
  const win = getPillWindow()
  // Closing with the keyboard still in the menu (Esc, Enter, a click on the notch) would leave the focus in an
  // invisible window: typing would go nowhere until the user clicked an app. Hand it back to where they were.
  // Windows lets a process take the focus only while its parent (Margin) holds it, so the helper hands it back first
  // and the menu closes right after. Asked once it is closed, Windows refused and the keyboard went nowhere.
  if (!on && expanded && !handingBack && lastForeground && win && !win.isDestroyed() && win.isFocused()) {
    handingBack = true
    void getHelper()
      .call('activate', { hwnd: lastForeground }, 400)
      .catch(() => {})
      .finally(() => {
        // Closes even if the hand-off failed. Opened again meanwhile (a quick second click): leave it open.
        if (expanded && handingBack) expandPill(false, focus)
        handingBack = false
      })
    return
  }
  if (on) handingBack = false
  expanded = on
  setPillExpanded(on, focus)
  expandListeners.forEach((f) => f(on))
  // Open: the whole window takes the mouse. Closed: click-through until the hover watch sees the cursor on the notch.
  setInteractive(on)
  // With another app in front, Windows ignores focus() from a window that was not focusable a moment ago: the menu
  // opened and looked focused, but typing and Esc went to the app behind it, so the notch seemed stuck. The helper
  // brings it to the front for real.
  if (on && focus && win && !win.isDestroyed()) {
    const h = win.getNativeWindowHandle()
    const hwnd = h.length >= 8 ? h.readBigUInt64LE(0).toString() : h.readUInt32LE(0).toString()
    void getHelper().call('activate', { hwnd }, 600).catch(() => {})
  }
}

export function isPillExpanded(): boolean {
  return expanded
}

export function sendTranscript(text: string): void {
  getPillWindow()?.webContents.send(IPC.pillTranscript, text)
}

/** Everything the notch needs after its page (re)loads: closed, click-through, and showing the current status. */
function resetWindowState(): void {
  const win = getPillWindow()
  if (!win || win.isDestroyed()) return
  expanded = false
  keepOpen = false
  hit = null
  win.setFocusable(false)
  setInteractive(false)
  push()
}

export function registerPillIpc(): void {
  // The idle pill window is mostly transparent: let clicks fall through except over the pill itself.
  ipcMain.on('pill:interactive', (_e, on: boolean) => {
    if (!expanded) setInteractive(!!on)
  })
  ipcMain.on('pill:hit', (_e, r: typeof hit) => {
    if (r && [r.x, r.y, r.width, r.height].every(Number.isFinite)) hit = r
  })
  setInterval(watchHover, HOVER_POLL_MS)
  ipcMain.on(IPC.pillExpand, (_e, on: boolean) => expandPill(on))
  ipcMain.handle(IPC.pillState, () => getPillStatus())
  ipcMain.on('pill:keep-open', (_e, on: boolean) => (keepOpen = !!on))
  // Errors inside a window's page never reached margin.log before, so a notch that broke left no trace.
  ipcMain.on('renderer:error', (e, detail: unknown) => {
    const where = e.sender.getURL().split('#')[1] ?? ''
    logLine(`page error (${where.split('?')[0]})`, typeof detail === 'string' ? detail.slice(0, 4000) : JSON.stringify(detail).slice(0, 4000))
  })
  // The notch's own page asks for a fresh start after it recovered from an error.
  ipcMain.on('pill:recovered', () => resetWindowState())

  const win = getPillWindow()
  if (!win) return
  win.on('blur', () => expanded && !keepOpen && expandPill(false))
  win.on('focus', () => (keepOpen = false))
  win.webContents.on('did-finish-load', () => resetWindowState())

  // The notch is the one window that must always be there. If its page dies or hangs, bring it back instead of
  // leaving a dead (or missing) notch until Margin is restarted.
  let reloads: number[] = []
  const reload = (why: string): void => {
    const now = Date.now()
    reloads = reloads.filter((t) => now - t < 60_000)
    if (reloads.length >= 4 || win.isDestroyed()) return // something is badly wrong: don't loop
    reloads.push(now)
    logLine('notch reloaded', why)
    win.webContents.reload()
  }
  win.webContents.on('render-process-gone', (_e, d) => setTimeout(() => reload(`page process gone: ${d.reason}`), 400))
  let hung: NodeJS.Timeout | null = null
  win.on('unresponsive', () => {
    if (hung) return
    hung = setTimeout(() => {
      hung = null
      if (win.isDestroyed()) return
      try {
        win.webContents.forcefullyCrashRenderer()
      } catch {
        reload('page stopped responding')
      }
    }, 6000)
  })
  win.on('responsive', () => {
    if (hung) clearTimeout(hung)
    hung = null
  })

  // Screens change, the PC sleeps and wakes, the session locks: afterwards the notch must still be on top, in place,
  // and hover must still work (a stale "clickable" flag would leave an invisible window eating clicks).
  let reviveTimer: NodeJS.Timeout | null = null
  const revive = (): void => {
    if (reviveTimer) clearTimeout(reviveTimer)
    // Windows reports a display change in several steps; wait for it to settle.
    reviveTimer = setTimeout(() => {
      reviveTimer = null
      reviveWindows()
      if (!expanded) setInteractive(false)
      const w = getPillWindow()
      if (w && !w.isDestroyed()) {
        w.webContents.send('pill:hover-off')
        w.webContents.send('pill:report-hit')
      }
      push()
    }, 700)
  }
  screen.on('display-metrics-changed', revive)
  screen.on('display-added', revive)
  screen.on('display-removed', revive)
  powerMonitor.on('resume', revive)
  powerMonitor.on('unlock-screen', revive)
}
