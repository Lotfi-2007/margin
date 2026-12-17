import { BrowserWindow, ipcMain, screen, type Rectangle } from 'electron'
import { IPC } from '@shared/ipc'
import type { WindowControl } from '@shared/chrome'
import { isOffTaskbar } from '../windows'

/** Transparent frameless windows can't use the system maximize, so Margin fills the work area itself. */
const restoreBounds = new WeakMap<BrowserWindow, Rectangle>()

function isMax(win: BrowserWindow): boolean {
  return isOffTaskbar(win) ? restoreBounds.has(win) : win.isMaximized()
}

function toggleMax(win: BrowserWindow): void {
  if (!isOffTaskbar(win)) return win.isMaximized() ? win.unmaximize() : win.maximize()
  const saved = restoreBounds.get(win)
  if (saved) {
    restoreBounds.delete(win)
    win.setBounds(saved)
  } else {
    restoreBounds.set(win, win.getBounds())
    win.setBounds(screen.getDisplayMatching(win.getBounds()).workArea)
  }
  sendState(win)
}

const watched = new WeakSet<BrowserWindow>()

function sendState(win: BrowserWindow): void {
  if (!win.isDestroyed()) win.webContents.send(IPC.winState, { maximized: isMax(win) })
}

/** Minimize / maximize-restore / close for Margin's frameless windows (the shared WindowShell header). */
export function registerWindowIpc(): void {
  ipcMain.on(IPC.winControl, (e, action: WindowControl) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || win.isDestroyed()) return
    if (action === 'minimize') {
      // Answer windows park in the notch from their own minimize button; anything else minimizes normally
      // (shown on the taskbar while minimized, since these windows skip it otherwise).
      if (isOffTaskbar(win)) {
        win.setSkipTaskbar(false)
        win.once('restore', () => win.setSkipTaskbar(true))
      }
      win.minimize()
    } else if (action === 'maximize') {
      toggleMax(win)
    } else if (action === 'close') {
      win.close()
    }
  })

  // A window asks once for its maximized state, then hears about every change (to swap the maximize/restore icon).
  ipcMain.handle(IPC.winWatch, (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return { maximized: false }
    if (!watched.has(win)) {
      watched.add(win)
      win.on('maximize', () => sendState(win))
      win.on('unmaximize', () => sendState(win))
    }
    return { maximized: isMax(win) }
  })
}
