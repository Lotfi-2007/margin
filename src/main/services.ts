import { app, safeStorage } from 'electron'
import { spawn } from 'child_process'
import { join } from 'path'
import { SettingsStore } from './settings'
import { WinHelper, type ChildLike } from './win/helper'
import { HistoryStore } from './history'
import { UsageLedger } from './ai/cost'
import { SkillStore } from './skills/store'

/** Lazily created app-wide services. Main-process only. */
let settings: SettingsStore | null = null
let helper: WinHelper | null = null
let history: HistoryStore | null = null
let usage: UsageLedger | null = null
let skills: SkillStore | null = null

export function dataDir(): string {
  return app.getPath('userData')
}

export function getSettings(): SettingsStore {
  if (!settings) {
    settings = new SettingsStore(dataDir(), {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (s) => safeStorage.encryptString(s),
      decrypt: (b) => safeStorage.decryptString(b)
    })
  }
  return settings
}

export function workspaceDir(): string {
  return join(app.getPath('home'), 'Margin')
}

/** Path to a file shipped in resources/ (dev: repo folder; packaged: process.resourcesPath/resources). */
export function resourcePath(...parts: string[]): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'resources', ...parts)
    : join(app.getAppPath(), 'resources', ...parts)
}

export function getHelper(): WinHelper {
  if (!helper) {
    helper = new WinHelper(
      () =>
        spawn(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', resourcePath('win-helper.ps1')],
          { windowsHide: true }
        ) as unknown as ChildLike
    )
    helper.on('log', (l: string) => console.warn('[win-helper]', l.trim()))
  }
  return helper
}

export function getHistory(): HistoryStore {
  if (!history) history = new HistoryStore(join(dataDir(), 'history'))
  return history
}

export function getUsage(): UsageLedger {
  if (!usage) usage = new UsageLedger(dataDir())
  return usage
}

export function getSkills(): SkillStore {
  if (!skills) {
    skills = new SkillStore(join(dataDir(), 'skills'))
    skills.seedBuiltins(resourcePath('skills'))
  }
  return skills
}
