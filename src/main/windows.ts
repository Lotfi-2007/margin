import { appIconPath } from './appIcon'
import { BrowserWindow, nativeTheme, screen, type Rectangle } from 'electron'
import { join } from 'path'
import { getSettings, resourcePath } from './services'

/** A Settings section ('settings' means the first one), or the first-run tour. */
export type ManagerTab = 'settings' | 'general' | 'appearance' | 'notch' | 'voice' | 'mic' | 'shortcuts' | 'ai' | 'agents' | 'skills' | 'history' | 'usage' | 'about' | 'onboarding'

/**
 * The pill window never changes size: resizing a transparent window on Windows flashes a stale frame, which made
 * the notch glitch when clicked. It is click-through except over the notch, the finish bar and the open drop-down.
 */
// Big enough for Settings grown out of the notch (800 x 560 plus shadow). Everything outside the notch is
// transparent and click-through.
const PILL_SIZE = { width: 860, height: 640 }

let pill: BrowserWindow | null = null
let manager: BrowserWindow | null = null
const overlays = new Map<number, BrowserWindow>()
/** Windows created with skipTaskbar (Electron can't report it). Minimizing one hides it, since the taskbar can't bring it back. */
const offTaskbar = new WeakSet<BrowserWindow>()

export function isOffTaskbar(win: BrowserWindow): boolean {
  return offTaskbar.has(win)
}

function load(win: BrowserWindow, route: string): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void win.loadURL(`${devUrl}#${route}`)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: route })
}

function webPreferences(): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: false,
    backgroundThrottling: false
  }
}

function pillBounds(): Rectangle {
  const d = screen.getPrimaryDisplay()
  const size = PILL_SIZE
  return {
    x: Math.round(d.bounds.x + (d.bounds.width - size.width) / 2),
    y: d.bounds.y,
    ...size
  }
}

export function createPillWindow(): BrowserWindow {
  pill = new BrowserWindow({
    ...pillBounds(),
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: webPreferences()
  })
  pill.setAlwaysOnTop(true, 'screen-saver')
  pill.setVisibleOnAllWorkspaces(true)
  pill.once('ready-to-show', () => pill?.showInactive())
  pill.on('closed', () => (pill = null))
  load(pill, '/pill')
  return pill
}

export function getPillWindow(): BrowserWindow | null {
  return pill
}

/**
 * Puts the pill window back where it belongs (top center of the primary display) if it is not there. Windows rounds
 * the size of a window on a scaled display (860 wide comes back as 861 or 865 at 125%), so comparing the size made
 * every click on the notch resize the window, and resizing a transparent window flashes. Only a real move or a size
 * that is off by more than rounding counts.
 */
export function placePill(): void {
  if (!pill || pill.isDestroyed()) return
  const want = pillBounds()
  const have = pill.getBounds()
  const sizeOff = Math.abs(want.width - have.width) > 8 || Math.abs(want.height - have.height) > 8
  if (sizeOff) pill.setBounds(want)
  else if (want.x !== have.x || want.y !== have.y) pill.setPosition(want.x, want.y)
}

/**
 * After the screen changes, the PC wakes or the session unlocks, the pill can be left behind another display's
 * edge, under other windows, or hidden: put it back on top, in place and visible.
 */
export function reviveWindows(): void {
  if (pill && !pill.isDestroyed()) {
    placePill()
    pill.setAlwaysOnTop(true, 'screen-saver')
    if (!pill.isVisible()) pill.showInactive()
  }
  for (const [id, win] of overlays) {
    if (win.isDestroyed()) continue
    const display = screen.getAllDisplays().find((d) => d.id === id)
    if (!display) {
      // That screen is gone: its overlay would sit off-screen, or over another screen, catching nothing useful.
      win.destroy()
      overlays.delete(id)
      continue
    }
    const b = win.getBounds()
    if (b.x !== display.bounds.x || b.y !== display.bounds.y || Math.abs(b.width - display.bounds.width) > 8) win.setBounds(display.bounds)
    win.setAlwaysOnTop(true, 'screen-saver')
  }
}

export function setPillExpanded(expanded: boolean, focus = true): void {
  if (!pill || pill.isDestroyed()) return
  pill.setFocusable(expanded)
  placePill()
  if (expanded && focus) pill.focus()
  pill.webContents.send('pill:expanded', expanded)
}

export type PanelRole = 'notes' | 'sketch'

/** One half of an answer: the notes window (left) or the sketch window (right). Created hidden. */
export function createPanelWindow(id: string, role: PanelRole, bounds: Rectangle): BrowserWindow {
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    resizable: true,
    minWidth: role === 'notes' ? 300 : 360,
    minHeight: 260,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: webPreferences()
  })
  win.setAlwaysOnTop(true, 'floating')
  offTaskbar.add(win)
  load(win, `/panel?id=${encodeURIComponent(id)}&role=${role}`)
  return win
}

export function getOverlayWindow(displayId: number): BrowserWindow {
  const existing = overlays.get(displayId)
  if (existing && !existing.isDestroyed()) return existing
  const display = screen.getAllDisplays().find((d) => d.id === displayId) ?? screen.getPrimaryDisplay()
  const win = new BrowserWindow({
    ...display.bounds,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: webPreferences()
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true)
  win.once('ready-to-show', () => win.showInactive())
  win.on('closed', () => overlays.delete(displayId))
  overlays.set(displayId, win)
  load(win, `/overlay?display=${displayId}`)
  return win
}

// ---- The live mode bubble, hanging under the notch.

const BUBBLE = { width: 460, min: 64, gap: 6 }
let bubble: BrowserWindow | null = null
/** Where the user dragged it, for this session. */
let bubbleMoved = false

export function getBubbleWindow(): BrowserWindow | null {
  return bubble && !bubble.isDestroyed() ? bubble : null
}

/** Shows the bubble on a display (under the notch, or where the user dragged it). It never takes the keyboard. */
export function showBubble(display: Electron.Display): BrowserWindow {
  let win = getBubbleWindow()
  if (!win) {
    win = new BrowserWindow({
      width: BUBBLE.width,
      height: BUBBLE.min,
      frame: false,
      transparent: true,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      webPreferences: webPreferences()
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true)
    // Left out of screenshots, so it never covers what Margin is looking at.
    win.setContentProtection(true)
    bubbleMoved = false
    win.on('closed', () => (bubble = null))
    load(win, '/bubble')
    bubble = win
  }
  if (!bubbleMoved) placeBubble(win, display)
  if (!win.isVisible()) win.showInactive()
  return win
}

function placeBubble(win: BrowserWindow, display: Electron.Display): void {
  const b = win.getBounds()
  const below = display.id === screen.getPrimaryDisplay().id ? 50 : 8
  const x = Math.round(display.bounds.x + (display.bounds.width - BUBBLE.width) / 2)
  const y = display.bounds.y + below + BUBBLE.gap
  if (Math.abs(b.x - x) > 2 || Math.abs(b.y - y) > 2) win.setPosition(x, y)
}

/** As tall as its content, at most 45% of the screen. */
export function sizeBubble(height: number): void {
  const win = getBubbleWindow()
  if (!win || !Number.isFinite(height)) return
  const b = win.getBounds()
  const max = Math.round(screen.getDisplayMatching(b).workArea.height * 0.45)
  const h = Math.max(BUBBLE.min, Math.min(max, Math.ceil(height)))
  if (Math.abs(h - b.height) > 1) win.setBounds({ x: b.x, y: b.y, width: BUBBLE.width, height: h })
}

export function moveBubble(dx: number, dy: number): void {
  const win = getBubbleWindow()
  if (!win || !Number.isFinite(dx) || !Number.isFinite(dy)) return
  bubbleMoved = true
  const b = win.getBounds()
  win.setBounds({ x: Math.round(b.x + dx), y: Math.round(b.y + dy), width: BUBBLE.width, height: b.height })
}

export function closeBubble(): void {
  getBubbleWindow()?.destroy()
  bubble = null
}

/** A task is about to click at a point: if the bubble is there, let the click through. Returns how to undo that. */
export function clearWay(x: number, y: number): () => void {
  const win = getBubbleWindow()
  const b = win?.getBounds()
  if (!win || !b || !win.isVisible() || x < b.x || y < b.y || x > b.x + b.width || y > b.y + b.height) return () => {}
  win.hide()
  return () => {
    if (!win.isDestroyed()) win.showInactive()
  }
}

function managerBackground(): string {
  const pref = getSettings().get().colorScheme
  const dark = pref === 'dark' || (pref === 'system' && nativeTheme.shouldUseDarkColors)
  return dark ? '#1a1917' : '#f7f5f1'
}

let managerClosedHandler: () => void = () => {}

/** Called whenever the main (Settings/Skills/History) window closes. */
export function onManagerClosed(fn: () => void): void {
  managerClosedHandler = fn
}

export function openManager(tab: ManagerTab = 'settings'): void {
  if (manager && !manager.isDestroyed()) {
    manager.webContents.send('manager:tab', tab)
    manager.show()
    manager.focus()
    return
  }
  manager = new BrowserWindow({
    width: 940,
    height: 680,
    minWidth: 720,
    minHeight: 520,
    title: 'Margin',
    icon: appIconPath(),
    backgroundColor: managerBackground(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: webPreferences()
  })
  manager.once('ready-to-show', () => manager?.show())
  manager.on('closed', () => {
    manager = null
    managerClosedHandler()
  })
  load(manager, `/manager?tab=${tab}`)
}

export function getOverlayWindows(): BrowserWindow[] {
  return [...overlays.values()].filter((w) => !w.isDestroyed())
}

export function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}
