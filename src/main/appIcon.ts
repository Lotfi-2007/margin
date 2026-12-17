import { BrowserWindow, nativeImage, type NativeImage } from 'electron'
import { existsSync } from 'fs'
import type { AppIconName } from '@shared/settings'
import { getSettings, resourcePath } from './services'

/** The chosen app icon as a file path (falls back to the one shipped with the installer). */
export function appIconPath(name: AppIconName = getSettings().get().appIcon): string {
  const p = resourcePath(`icons/app-${name}.png`)
  return existsSync(p) ? p : resourcePath('icon.png')
}

export function appIconImage(): NativeImage {
  return nativeImage.createFromPath(appIconPath())
}

let applied: AppIconName | null = null

/**
 * Puts the chosen icon on every open window, which is what Windows shows in the taskbar and Alt+Tab.
 * (The installer and the Start menu shortcut keep the icon Margin was installed with.)
 */
export function applyAppIcon(force = false): void {
  const name = getSettings().get().appIcon
  if (!force && name === applied) return
  applied = name
  const img = appIconImage()
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.setIcon(img)
}
