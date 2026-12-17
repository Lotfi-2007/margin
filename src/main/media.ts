import { ipcMain } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { MEDIA_COMMANDS, parseMediaLine, type MediaCommand, type MediaInfo } from '@shared/live'
import { getSettings, resourcePath } from './services'
import { getPillWindow } from './windows'

/**
 * Now playing: a small PowerShell helper (resources/media.ps1) watches Windows' media session, the one the volume
 * flyout shows, and this module passes what it reports to the notch and sends the notch's play/pause/skip back.
 * It only runs while "Now playing" is on in Settings.
 */
let child: ChildProcessWithoutNullStreams | null = null
let current: MediaInfo | null = null
let buf = ''
let wanted = false
let restartTimer: NodeJS.Timeout | null = null
let failures = 0

function push(): void {
  const win = getPillWindow()
  if (win && !win.isDestroyed()) win.webContents.send('media:update', current)
}

function onLine(line: string): void {
  let msg: unknown
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  const event = (msg as { event?: string })?.event
  if (event === 'ready') failures = 0
  if (event === 'unsupported') {
    // This Windows has no media session API: stop trying.
    wanted = false
    return
  }
  if (event !== 'media') return
  current = parseMediaLine(msg)
  push()
}

function launch(): void {
  if (child || !wanted) return
  const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', resourcePath('media.ps1')], { windowsHide: true })
  child = c
  buf = ''
  c.stdout.on('data', (b: Buffer) => {
    buf += b.toString('utf8')
    let i: number
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (line) onLine(line)
    }
    // A line that never ends (it should not happen) must not grow without limit.
    if (buf.length > 2_000_000) buf = ''
  })
  c.stderr.on('data', () => {})
  c.on('error', () => {})
  c.on('exit', () => {
    if (child !== c) return
    child = null
    if (current) {
      current = null
      push()
    }
    // Come back after a crash, but give up on a helper that keeps dying.
    if (wanted && ++failures <= 5) restartTimer = setTimeout(launch, 2000 * failures)
  })
}

function stop(): void {
  wanted = false
  if (restartTimer) clearTimeout(restartTimer)
  restartTimer = null
  const c = child
  child = null
  if (c) {
    try {
      c.stdin.end()
    } catch {
      /* already gone */
    }
    c.kill()
  }
  if (current) {
    current = null
    push()
  }
}

/** Starts or stops the helper to match Settings. Call at startup and whenever settings change. */
export function syncMedia(): void {
  const on = getSettings().get().notchLive.media
  if (on && !wanted) {
    wanted = true
    failures = 0
    launch()
  } else if (!on && (wanted || child)) stop()
}

export function stopMedia(): void {
  stop()
}

export function getMedia(): MediaInfo | null {
  return current
}

/** play / pause / next / prev / toggle, or a seek to a position in seconds. False when nothing can take it. */
export function mediaCommand(cmd: MediaCommand | { seek: number }): boolean {
  if (!child || !current) return false
  let line: string
  if (typeof cmd === 'string') {
    if (!MEDIA_COMMANDS.includes(cmd)) return false
    line = cmd
  } else {
    if (!Number.isFinite(cmd.seek) || cmd.seek < 0) return false
    line = `seek ${Math.min(cmd.seek, current.duration || cmd.seek).toFixed(2)}`
  }
  try {
    child.stdin.write(line + '\n')
    return true
  } catch {
    return false
  }
}

export function registerMediaIpc(): void {
  ipcMain.handle('media:get', () => current)
  ipcMain.on('media:command', (_e, cmd: unknown) => {
    if (typeof cmd === 'string') mediaCommand(cmd as MediaCommand)
    else if (cmd && typeof cmd === 'object' && typeof (cmd as { seek?: unknown }).seek === 'number') mediaCommand({ seek: (cmd as { seek: number }).seek })
  })
}
