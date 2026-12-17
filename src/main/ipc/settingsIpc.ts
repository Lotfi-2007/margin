import { applyAppIcon } from '../appIcon'
import { refreshTray } from '../tray'
import { app, ipcMain, shell } from 'electron'
import { IPC } from '@shared/ipc'
import type { KeyName, Settings } from '@shared/settings'
import { getSettings } from '../services'
import { broadcast, type ManagerTab } from '../windows'
import { openSettings } from '../settingsRoute'
import { loginItemPath } from '../portable'
import { syncMedia } from '../media'
import { registerLiveShortcut } from '../livemode/service'

export async function testKey(name: KeyName, key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res =
      name === 'deepseek'
        ? await fetch('https://api.deepseek.com/models', { headers: { Authorization: `Bearer ${key}` } })
        : name === 'deepgram'
          ? await fetch('https://api.deepgram.com/v1/projects', { headers: { Authorization: `Token ${key}` } })
          : await fetch('https://api.github.com/repos/Lotfi-2007/margin', {
              headers: { Authorization: `Bearer ${key}`, 'User-Agent': 'Margin-update-check', Accept: 'application/vnd.github+json' }
            })
    if (res.ok) return { ok: true, message: 'Key works.' }
    if (name === 'github' && res.status === 404) {
      return { ok: false, message: 'That token works but cannot see the Margin repo. Give it read access to Lotfi-2007/margin.' }
    }
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'That key was rejected.' }
    return { ok: false, message: `The service answered ${res.status}. Try again in a moment.` }
  } catch {
    return { ok: false, message: "Couldn't reach the service. Check your internet connection." }
  }
}

export function applyLoginItem(s: Settings): void {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.startWithWindows, path: loginItemPath(process.env, process.execPath) })
}

function keyStatus(): Record<KeyName, boolean> {
  const store = getSettings()
  return { deepseek: store.hasKey('deepseek'), deepgram: store.hasKey('deepgram'), github: store.hasKey('github') }
}

export function registerSettingsIpc(): void {
  // Links the first-run setup opens in the browser: only the pages where you get a key.
  ipcMain.on('open:link', (_e, url: string) => {
    if (typeof url === 'string' && /^https:\/\/(platform\.deepseek\.com|console\.deepgram\.com)(\/|$)/.test(url)) void shell.openExternal(url)
  })
  const store = getSettings()

  ipcMain.handle(IPC.settingsGet, () => store.get())

  ipcMain.handle(IPC.settingsUpdate, (_e, patch: Partial<Settings>) => {
    const next = store.update(patch)
    applyLoginItem(next)
    applyAppIcon()
    refreshTray()
    syncMedia()
    registerLiveShortcut()
    broadcast(IPC.settingsChanged, next)
    return next
  })

  ipcMain.handle(IPC.keysStatus, () => keyStatus())

  ipcMain.handle(IPC.keysSet, (_e, { name, value }: { name: KeyName; value: string }) => {
    store.setKey(name, value)
    const status = keyStatus()
    broadcast(IPC.keysStatus, status)
    return status
  })

  ipcMain.handle(IPC.keysTest, (_e, { name, value }: { name: KeyName; value?: string }) => {
    const key = value?.trim() || store.getKey(name)
    if (!key) return { ok: false, message: 'No key entered yet.' }
    return testKey(name, key)
  })

  ipcMain.handle(IPC.managerOpen, (_e, tab?: ManagerTab) => openSettings(tab))
}
