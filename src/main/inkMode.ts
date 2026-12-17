import { ipcMain, screen, type Display } from 'electron'
import type { InkStroke } from './ask/ink'
import { getOverlayWindow } from './windows'
import { getSettings } from './services'

/**
 * "Draw while talking": while the talk keys are held, the overlay of the display under the mouse stops being
 * click-through so the user can drag to draw on the screen. On release the strokes come back to the main process
 * (normalized 0-1000) and the overlay goes back to click-through. The ink stays visible until the answer is done.
 */
let active: Display | null = null

export function startInk(): void {
  if (!getSettings().get().inkWhileTalking) return
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  // A second start without a stop (a missed key release) on another screen: give that one its clicks back first,
  // or it would sit over everything there, notch included, catching every click.
  if (active && active.id !== d.id) getOverlayWindow(active.id).setIgnoreMouseEvents(true)
  active = d
  const w = getOverlayWindow(d.id)
  w.setIgnoreMouseEvents(false)
  w.webContents.send('ink:start')
}

/** Ends drawing and returns what was drawn (empty if nothing, or if the feature is off). */
export async function stopInk(): Promise<{ display: Display; strokes: InkStroke[] } | null> {
  const d = active
  active = null
  if (!d) return null
  const w = getOverlayWindow(d.id)
  w.setIgnoreMouseEvents(true)
  const strokes = await new Promise<InkStroke[]>((resolve) => {
    const timer = setTimeout(() => {
      ipcMain.removeListener('ink:strokes', onStrokes)
      resolve([])
    }, 500)
    const onStrokes = (e: Electron.IpcMainEvent, s: InkStroke[]): void => {
      if (e.sender !== w.webContents) return
      clearTimeout(timer)
      ipcMain.removeListener('ink:strokes', onStrokes)
      resolve(Array.isArray(s) ? s.filter((x) => Array.isArray(x?.points) && x.points.length > 0).slice(0, 20) : [])
    }
    ipcMain.on('ink:strokes', onStrokes)
    w.webContents.send('ink:stop')
  })
  if (strokes.length) return { display: d, strokes }
  // Nothing usable came back (no drawing, or the overlay answered too late): callers only clear ink they were
  // given, so clear here or a late drawing would stay on screen with nothing left to remove it.
  w.webContents.send('ink:clear')
  return null
}

/** Fades the user's ink away (after the answer, or when the question is cancelled). */
export function clearInk(display?: Display): void {
  const d = display ?? active
  if (d) getOverlayWindow(d.id).webContents.send('ink:clear')
}

/** Ends a drawing that has no question coming (the talk keys were released while Margin was paused). */
export function cancelInk(): void {
  if (active) void stopInk().then((ink) => ink && clearInk(ink.display))
}
