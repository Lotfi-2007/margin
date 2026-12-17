import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'fs'
import { join } from 'path'
import { DEFAULT_SETTINGS, sanitizeSettings, type KeyName, type Settings } from '@shared/settings'

export interface KeyCrypto {
  available(): boolean
  encrypt(s: string): Buffer
  decrypt(b: Buffer): string
}

/** Settings in settings.json; API keys encrypted (DPAPI via safeStorage) in keys.bin. */
export class SettingsStore {
  private settings: Settings
  private keys: Partial<Record<KeyName, string>>

  constructor(private readonly dir: string, private readonly crypto: KeyCrypto) {
    mkdirSync(dir, { recursive: true })
    this.settings = this.loadSettings()
    this.keys = this.loadKeys()
  }

  private get settingsFile(): string {
    return join(this.dir, 'settings.json')
  }

  private get keysFile(): string {
    return join(this.dir, 'keys.bin')
  }

  private loadSettings(): Settings {
    try {
      const raw = JSON.parse(readFileSync(this.settingsFile, 'utf8')) as Partial<Settings>
      return sanitizeSettings(raw, DEFAULT_SETTINGS)
    } catch {
      return sanitizeSettings({}, DEFAULT_SETTINGS)
    }
  }

  private loadKeys(): Partial<Record<KeyName, string>> {
    if (!existsSync(this.keysFile) || !this.crypto.available()) return {}
    try {
      return JSON.parse(this.crypto.decrypt(readFileSync(this.keysFile)))
    } catch {
      return {}
    }
  }

  get(): Settings {
    return { ...this.settings, hotkeys: { ...this.settings.hotkeys }, buddyCursor: { ...this.settings.buddyCursor }, voice: { ...this.settings.voice }, idleAnimations: { ...this.settings.idleAnimations }, notchLive: { ...this.settings.notchLive } }
  }

  update(patch: Partial<Settings>): Settings {
    this.settings = sanitizeSettings(patch, this.settings)
    writeFileSync(this.settingsFile, JSON.stringify(this.settings, null, 2))
    return this.get()
  }

  setKey(name: KeyName, value: string): void {
    if (!this.crypto.available()) {
      throw new Error('Windows encryption is unavailable, so Margin cannot store keys safely on this account.')
    }
    const next = { ...this.keys }
    const trimmed = value.trim()
    if (trimmed) next[name] = trimmed
    else delete next[name]
    if (Object.keys(next).length === 0) {
      if (existsSync(this.keysFile)) unlinkSync(this.keysFile)
    } else {
      writeFileSync(this.keysFile, this.crypto.encrypt(JSON.stringify(next)))
    }
    this.keys = next
  }

  getKey(name: KeyName): string | null {
    return this.keys[name] ?? null
  }

  hasKey(name: KeyName): boolean {
    return Boolean(this.keys[name])
  }
}
