import { app, BrowserWindow, dialog, ipcMain, screen, type Display } from 'electron'
import { writeFileSync } from 'fs'
import { randomUUID } from 'crypto'
import { IPC } from '@shared/ipc'
import { createPanelWindow, getOverlayWindow, getPillWindow, type PanelRole } from '../windows'
import { placePair } from './placement'

const LEAVE_MS = 240

interface RoleWindow {
  win: BrowserWindow
  ready: boolean
  /** On screen, or minimized into the notch. */
  shown: boolean
  /** The user closed it: it stays away until the next question. */
  dismissed: boolean
  queue: [string, unknown][]
}

interface Pair {
  notes: RoleWindow
  sketch: RoleWindow
  closing: boolean
  /** The answer is still being made. */
  busy: boolean
  userSized: boolean
  /** What the windows show as their title (the drawing's title, else the latest question), for parking. */
  title: string
  question: string
}

const pairs = new Map<string, Pair>()
const closedListeners: ((id: string) => void)[] = []
const windowClosedListeners: ((id: string, role: PanelRole) => void)[] = []
/** Quitting closes every window for real; until then a window closed by Windows (Alt+F4) is only put away. */
let quitting = false

/** The whole answer ended: both windows are gone. */
export function onPairClosed(fn: (id: string) => void): void {
  closedListeners.push(fn)
}

/** The user closed one window of an answer that goes on. */
export function onWindowClosed(fn: (id: string, role: PanelRole) => void): void {
  windowClosedListeners.push(fn)
}

/** Creates a hidden notes + sketch window pair: notes on the left edge, sketch on the right. */
export function openPair(display: Display): string {
  const id = randomUUID().slice(0, 12)
  const bounds = placePair(display.workArea)
  const make = (role: PanelRole): RoleWindow => ({ win: createPanelWindow(id, role, bounds[role]), ready: false, shown: false, dismissed: false, queue: [] })
  const pair: Pair = { notes: make('notes'), sketch: make('sketch'), closing: false, busy: false, userSized: false, title: '', question: '' }
  pairs.set(id, pair)
  pair.sketch.win.on('will-resize', () => (pair.userSized = true))
  for (const role of ['notes', 'sketch'] as const) {
    // Windows' own minimize (Win+M, Win+Down, ...) would strand an answer window: it has no taskbar button to come
    // back from. Turn it into a park, like the window's minimize button, so the notch menu can bring it back.
    pair[role].win.on('minimize', () => {
      const win = pair[role].win
      if (pair.closing || win.isDestroyed() || parked.has(parkKey(id, role))) return
      win.restore()
      // Let it repaint before parkWindow captures it for the flight into the notch.
      setTimeout(() => void parkWindow(id, role, pair.title || pair.question), 150)
    })
    pair[role].win.on('close', (e) => {
      if (quitting || pair.closing || !pairs.has(id)) return
      e.preventDefault()
      closeWindow(id, role)
    })
    pair[role].win.on('closed', () => {
      if (!pairs.has(id)) return
      pairs.delete(id)
      const a = parked.delete(parkKey(id, 'notes'))
      const b = parked.delete(parkKey(id, 'sketch'))
      if (a || b) pushParked()
      const other = pair[role === 'notes' ? 'sketch' : 'notes'].win
      if (!other.isDestroyed()) other.close()
      closedListeners.forEach((fn) => fn(id))
    })
  }
  return id
}

export function hasPair(id: string): boolean {
  return pairs.has(id) && !pairs.get(id)!.closing
}

/** Sends a message to both windows of a pair (queued until each has loaded). */
export function sendPanel(id: string, channel: string, payload: Record<string, unknown>): void {
  const p = pairs.get(id)
  if (!p) return
  const msg = { id, ...payload }
  const op = (payload as { op?: { op?: string; text?: string } }).op
  if (op?.op === 'title' && op.text) p.title = op.text
  if (typeof payload.question === 'string') p.question = payload.question
  if (channel === IPC.panelInit || channel === 'panel:turn') {
    p.busy = true
    p.notes.dismissed = p.sketch.dismissed = false
  }
  for (const rw of [p.notes, p.sketch]) {
    if (rw.win.isDestroyed()) continue
    if (rw.ready) rw.win.webContents.send(channel, msg)
    else rw.queue.push([channel, msg])
  }
  if (channel === IPC.panelDone) {
    p.busy = false
    // Its drawing was closed while the answer was only being spoken: nothing is left on screen to come back to.
    if (p.sketch.dismissed && !p.notes.shown && !p.sketch.shown) closePair(id)
  }
}

/** Shows one window of the pair; its content slides in from its screen edge. */
export function reveal(id: string, role: PanelRole): void {
  const p = pairs.get(id)
  const rw = p?.[role]
  if (!p || !rw || rw.shown || rw.dismissed || p.closing || rw.win.isDestroyed()) return
  rw.shown = true
  rw.win.showInactive()
  const msg = { id, role }
  if (rw.ready) rw.win.webContents.send('panel:show', msg)
  else rw.queue.push(['panel:show', msg])
}

export function isRevealed(id: string, role: PanelRole): boolean {
  return pairs.get(id)?.[role].shown ?? false
}

/**
 * The user closed one window. Each closes on its own: putting the drawing away must not take the written answer with
 * it, nor the other way round. Closing the last one ends the answer.
 */
export function closeWindow(id: string, role: PanelRole): void {
  const p = pairs.get(id)
  if (!p || p.closing) return
  const rw = p[role]
  const other = p[role === 'notes' ? 'sketch' : 'notes']
  // With the notes hidden (answers read aloud), the drawing can be the only window of an answer still being given.
  const goesOn = other.shown || (role === 'sketch' && p.busy)
  if (!goesOn) return closePair(id)
  rw.shown = false
  rw.dismissed = true
  if (parked.delete(parkKey(id, role))) pushParked()
  if (!rw.win.isDestroyed() && rw.ready) rw.win.webContents.send('panel:leave', { id })
  setTimeout(() => {
    // A new question may have brought it back while it was sliding out.
    if (!rw.shown && !rw.win.isDestroyed()) rw.win.hide()
  }, LEAVE_MS)
  windowClosedListeners.forEach((fn) => fn(id, role))
}

/** Slides both windows out, then closes them. */
export function closePair(id: string): void {
  const p = pairs.get(id)
  if (!p || p.closing) return
  p.closing = true
  for (const rw of [p.notes, p.sketch]) if (!rw.win.isDestroyed() && rw.ready) rw.win.webContents.send('panel:leave', { id })
  setTimeout(() => {
    for (const rw of [p.notes, p.sketch]) if (!rw.win.isDestroyed()) rw.win.close()
  }, LEAVE_MS)
}

/** Resizes the sketch window to what its drawing needs, keeping its right edge and staying on screen. */
export function fitSketch(id: string, width: number, height: number): void {
  const p = pairs.get(id)
  if (!p || p.userSized || p.closing || p.sketch.win.isDestroyed()) return
  const cur = p.sketch.win.getBounds()
  const work = screen.getDisplayMatching(cur).workArea
  // Maximized by the user: leave it filling the screen.
  if (cur.width >= work.width - 2 && cur.height >= work.height - 2) return
  const w = Math.round(Math.max(420, Math.min(width, work.width * 0.62)))
  const h = Math.round(Math.max(320, Math.min(height, work.height - 32)))
  if (Math.abs(w - cur.width) < 24 && Math.abs(h - cur.height) < 24) return
  const right = cur.x + cur.width
  const x = Math.max(work.x + 8, Math.min(right - w, work.x + work.width - w - 8))
  const y = Math.max(work.y + 8, Math.min(cur.y, work.y + work.height - h - 8))
  p.sketch.win.setBounds({ x, y, width: w, height: h })
}

// ---- Parking: minimizing a window sucks it into the notch; the notch menu shows it floating until it's restored.
// Each window parks on its own: minimizing the sketch leaves the notes where they are.

const FLY_IN_MS = 560
const FLY_OUT_MS = 480

interface Parked {
  key: string
  id: string
  role: PanelRole
  title: string
  thumb: string
  at: number
  bounds: Electron.Rectangle
  /** Capture for the flight in and back out. */
  image: string
}

const parked = new Map<string, Parked>()
const parkKey = (id: string, role: PanelRole): string => `${id}:${role}`

/** True if either window of this answer is parked (it then survives the next question, like a pinned one). */
export function isParked(id: string): boolean {
  return parked.has(parkKey(id, 'notes')) || parked.has(parkKey(id, 'sketch'))
}

/** What the notch menu lists: newest first. */
export function parkedList(): { key: string; id: string; role: PanelRole; title: string; thumb: string; at: number }[] {
  return [...parked.values()].sort((a, b) => b.at - a.at).map(({ key, id, role, title, thumb, at }) => ({ key, id, role, title, thumb, at }))
}

function pushParked(): void {
  getPillWindow()?.webContents.send('notch:parked', parkedList())
}

/** Where the notch is, in the coordinates of the overlay on `display` (its own top center if the notch is elsewhere). */
function notchPoint(display: Electron.Display): { x: number; y: number } {
  const pill = getPillWindow()
  const b = pill?.getBounds()
  if (b && screen.getDisplayMatching(b).id === display.id) return { x: b.x + b.width / 2 - display.bounds.x, y: b.y + 12 - display.bounds.y }
  return { x: display.bounds.width / 2, y: 12 }
}

function fly(img: string, rect: Electron.Rectangle, dir: 'in' | 'out'): void {
  const display = screen.getDisplayMatching(rect)
  getOverlayWindow(display.id).webContents.send('overlay:fly', {
    key: `${Date.now()}-${Math.random()}`,
    img,
    from: { x: rect.x - display.bounds.x, y: rect.y - display.bounds.y, w: rect.width, h: rect.height },
    to: notchPoint(display),
    dir,
    ms: dir === 'in' ? FLY_IN_MS : FLY_OUT_MS
  })
}

/** Minimize one window into the notch: its picture is pulled in like light into a black hole; the window waits hidden. */
export async function parkWindow(id: string, role: PanelRole, title: string): Promise<void> {
  const p = pairs.get(id)
  const key = parkKey(id, role)
  const rw = p?.[role]
  if (!p || !rw || p.closing || parked.has(key) || rw.win.isDestroyed() || !rw.win.isVisible()) return
  const win = rw.win
  const shot = await win.webContents.capturePage().catch(() => null)
  const bounds = win.getBounds()
  const ok = shot && !shot.isEmpty()
  const image = ok ? shot.resize({ width: Math.min(bounds.width, 900) }).toDataURL() : ''
  const thumb = ok ? shot.resize({ width: 260 }).toDataURL() : ''
  parked.set(key, { key, id, role, title: title.slice(0, 80) || 'Answer', thumb, at: Date.now(), bounds, image })
  if (image) fly(image, bounds, 'in')
  win.hide()
  getPillWindow()?.webContents.send('notch:swallow', { ms: FLY_IN_MS })
  setTimeout(() => {
    getPillWindow()?.webContents.send('notch:gulp')
    pushParked()
  }, FLY_IN_MS - 40)
}

/** Bring a parked window back: it flies out of the notch to where it was. */
export function unparkWindow(key: string): void {
  const rec = parked.get(key)
  if (!rec) return
  parked.delete(key)
  pushParked()
  const p = pairs.get(rec.id)
  const rw = p?.[rec.role]
  if (!p || !rw || p.closing || rw.win.isDestroyed()) return
  if (rec.image) fly(rec.image, rec.bounds, 'out')
  setTimeout(() => {
    if (rw.win.isDestroyed()) return
    rw.win.setBounds(rec.bounds)
    rw.win.showInactive()
    rw.win.webContents.send('panel:restored', { id: rec.id })
  }, FLY_OUT_MS - 30)
}

/** True while an answer has a window on screen (or parked in the notch). */
export function anyPairOpen(): boolean {
  for (const p of pairs.values()) if (!p.closing && (p.notes.shown || p.sketch.shown)) return true
  return false
}

export function closeAllPairs(): void {
  for (const id of [...pairs.keys()]) closePair(id)
}

export function registerPanelIpc(onPin: (id: string, pinned: boolean) => void): void {
  app.on('before-quit', () => (quitting = true))
  ipcMain.handle('panel:export', async (e, req: { title: string; rect: Electron.Rectangle; svg: string | null }) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const safe = req.title.replace(/[\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'sketch'
    const filters = [{ name: 'PNG image', extensions: ['png'] }, ...(req.svg ? [{ name: 'SVG drawing', extensions: ['svg'] }] : [])]
    const r = win ? await dialog.showSaveDialog(win, { title: 'Export diagram', defaultPath: `${safe}.png`, filters }) : await dialog.showSaveDialog({ defaultPath: `${safe}.png`, filters })
    if (r.canceled || !r.filePath) return { canceled: true }
    if (r.filePath.toLowerCase().endsWith('.svg') && req.svg) writeFileSync(r.filePath, `<?xml version="1.0" encoding="UTF-8"?>
${req.svg}`)
    else writeFileSync(r.filePath, (await e.sender.capturePage(req.rect)).toPNG())
    return { path: r.filePath }
  })
  ipcMain.on('panel:fit', (_e, { id, width, height }: { id: string; width: number; height: number }) => fitSketch(id, width, height))
  ipcMain.on(IPC.panelReady, (_e, { id, role }: { id: string; role: PanelRole }) => {
    const rw = pairs.get(id)?.[role]
    if (!rw) return
    rw.ready = true
    for (const [ch, msg] of rw.queue) rw.win.webContents.send(ch, msg)
    rw.queue = []
  })
  ipcMain.on(IPC.panelClose, (_e, { id, role }: { id: string; role: PanelRole }) => closeWindow(id, role))
  ipcMain.on('panel:park', (_e, p: { id: string; role: PanelRole; title?: string }) => {
    if (p?.role === 'notes' || p?.role === 'sketch') void parkWindow(p.id, p.role, p.title ?? '')
  })
  ipcMain.on('panel:unpark', (_e, key: string) => unparkWindow(key))
  ipcMain.on('panel:discard', (_e, key: string) => {
    const rec = parked.get(key)
    if (rec) closeWindow(rec.id, rec.role)
  })
  ipcMain.handle('notch:parked', () => parkedList())
  ipcMain.on(IPC.panelPin, (_e, { id, pinned }: { id: string; pinned: boolean }) => {
    onPin(id, pinned)
    sendPanel(id, 'panel:pinned', { pinned })
  })
}

let viewReq = 0

/** Asks the sketch window to render its 3D model from fixed angles. Resolves to JPEG data URLs (empty on failure). */
export function requestModelViews(id: string, timeoutMs = 5000): Promise<string[]> {
  const req = ++viewReq
  return new Promise((resolve) => {
    const done = (images: string[]): void => {
      clearTimeout(timer)
      ipcMain.removeListener('panel:views:result', onResult)
      resolve(images)
    }
    const onResult = (_e: Electron.IpcMainEvent, p: { req: number; images: string[] }): void => {
      if (p?.req === req) done(Array.isArray(p.images) ? p.images.filter((s) => typeof s === 'string' && s.startsWith('data:image/jpeg')) : [])
    }
    const timer = setTimeout(() => done([]), timeoutMs)
    ipcMain.on('panel:views:result', onResult)
    sendPanel(id, 'panel:views', { req })
  })
}
