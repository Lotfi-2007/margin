import { app, ipcMain, Notification, shell } from 'electron'
import { getSettings } from './services'
import { notify as toast } from './notify'
import { checkForUpdate, RELEASES_PAGE, type UpdateResult } from './updates'
import { broadcast } from './windows'

const FIRST_CHECK_MS = 20_000
const EVERY_MS = 6 * 60 * 60 * 1000

let last: (UpdateResult & { checkedAt: number }) | null = null
let notifiedVersion: string | null = null
let timer: NodeJS.Timeout | null = null

function notify(version: string, url: string): void {
  if (notifiedVersion === version || !Notification.isSupported()) return
  notifiedVersion = version
  toast({
    title: `Margin ${version} is ready`,
    body: `You have ${app.getVersion()}. Download the new version from the release page.`,
    onClick: () => void shell.openExternal(url),
    actions: [{ text: 'Download', run: () => void shell.openExternal(url) }, { text: 'Later' }]
  })
}

/** Checks GitHub for a newer release. Plain HTTP; never touches the AI API. */
export async function runUpdateCheck(manual = false): Promise<UpdateResult & { checkedAt: number }> {
  const result = await checkForUpdate(app.getVersion(), getSettings().getKey('github'))
  last = { ...result, checkedAt: Date.now() }
  broadcast('updates:status', last)
  if (result.status === 'update' && (manual || getSettings().get().checkForUpdates)) notify(result.version, result.url)
  return last
}

export function startUpdateChecks(): void {
  const tick = (): void => {
    if (getSettings().get().checkForUpdates) void runUpdateCheck()
  }
  setTimeout(tick, FIRST_CHECK_MS)
  timer = setInterval(tick, EVERY_MS)
}

export function stopUpdateChecks(): void {
  if (timer) clearInterval(timer)
}

export function registerUpdateIpc(): void {
  ipcMain.handle('updates:status', () => ({ current: app.getVersion(), last }))
  ipcMain.handle('updates:check', () => runUpdateCheck(true))
  ipcMain.on('updates:open', (_e, url?: string) => void shell.openExternal(url || RELEASES_PAGE))
}
