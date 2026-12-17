import { app, Menu, nativeImage, nativeTheme, Tray, type MenuItemConstructorOptions } from 'electron'
import { summarize } from '@shared/usage'
import { getUsage, resourcePath } from './services'
import { openSettings } from './settingsRoute'
import { openAskBar } from './conductor'
import { getPillStatus } from './pill'
import { clearScreen, marksCount } from './marks'
import { parkedList, unparkWindow } from './ask/panels'
import { isLive, toggleLive } from './livemode/service'
import { runUpdateCheck } from './updateService'
import { isPaused, onPauseChange, pausedUntil, pauseFor, resume } from './pause'

let tray: Tray | null = null

const STATUS: Record<string, string> = {
  idle: 'Ready · Hold Ctrl+Alt to talk',
  listening: 'Listening…',
  thinking: 'Thinking…',
  drawing: 'Drawing…',
  speaking: 'Speaking…',
  working: 'Working on a task',
  'needs-approval': 'Needs your OK',
  done: 'Ready · Hold Ctrl+Alt to talk',
  error: 'Something went wrong. Open the notch to see.'
}

/** A light mark on a dark taskbar, a dark one on a light taskbar (16 px, with a 32 px copy for high-DPI). */
function trayIcon(): Electron.NativeImage {
  const mode = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? 'dark' : 'light'
  const img = nativeImage.createFromPath(resourcePath(`icons/tray-${mode}.png`))
  return img.isEmpty() ? nativeImage.createFromPath(resourcePath('icon.png')).resize({ width: 16, height: 16 }) : img
}

function money(n: number): string {
  return n === 0 ? '$0' : n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`
}

function statusLine(): string {
  if (isPaused()) {
    const at = new Date(pausedUntil()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    return `Paused until ${at}`
  }
  const s = getPillStatus()
  if (s.state === 'working' && s.agents) return `Working on ${s.agents} ${s.agents === 1 ? 'task' : 'tasks'}`
  return STATUS[s.state] ?? STATUS.idle
}

/** Built fresh each time it opens, so it only offers what applies right now. */
function buildMenu(): Menu {
  const marks = marksCount()
  const parked = parkedList()
  let month = 0
  try {
    month = summarize(getUsage().totals().days, 'month').usd
  } catch {
    /* usage is best-effort */
  }
  const items: MenuItemConstructorOptions[] = [
    { label: `Margin  ·  ${statusLine()}`, enabled: false },
    { type: 'separator' },
    { label: 'Ask Margin…', accelerator: 'Ctrl+Alt+X', registerAccelerator: false, enabled: !isPaused(), click: () => void openAskBar() },
    { label: isLive() ? 'End live mode' : 'Start live mode', enabled: !isPaused(), click: () => toggleLive() }
  ]
  if (marks > 0) items.push({ label: marks === 1 ? 'Clear the mark on screen' : `Clear ${marks} marks`, click: () => clearScreen() })
  if (parked.length > 0)
    items.push({
      label: parked.length === 1 ? `Bring back “${parked[0].title.slice(0, 40)}”` : `Bring back ${parked.length} parked windows`,
      click: () => parked.forEach((p) => unparkWindow(p.key))
    })
  items.push(
    { type: 'separator' },
    { label: 'Settings', click: () => openSettings('general') },
    { label: 'Skills', click: () => openSettings('skills') },
    { label: 'History', click: () => openSettings('history') },
    { label: `Usage · ${money(month)} in the last 30 days`, click: () => openSettings('usage') },
    { type: 'separator' },
    { label: 'Check for updates', click: () => void runUpdateCheck(true).then(() => openSettings('about')) },
    isPaused() ? { label: 'Resume Margin', click: () => resume() } : { label: 'Pause Margin for 1 hour', click: () => pauseFor(60 * 60 * 1000) },
    { label: 'Quit Margin', click: () => app.quit() }
  )
  return Menu.buildFromTemplate(items)
}

function tooltip(): string {
  return isPaused() ? `Margin · ${statusLine()}` : 'Margin · Hold Ctrl+Alt to talk, Ctrl+Alt+X to type'
}

export function createTray(): void {
  tray = new Tray(trayIcon())
  tray.setToolTip(tooltip())
  tray.on('click', () => {
    if (!isPaused()) void openAskBar()
  })
  tray.on('right-click', () => tray?.popUpContextMenu(buildMenu()))
  nativeTheme.on('updated', refreshTray)
  onPauseChange(refreshTray)
}

/** Re-reads the taskbar theme and pause state. */
export function refreshTray(): void {
  if (!tray || tray.isDestroyed()) return
  tray.setImage(trayIcon())
  tray.setToolTip(tooltip())
}
