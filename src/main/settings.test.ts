import { describe, expect, it, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { SettingsStore, type KeyCrypto } from './settings'
import { DEFAULT_SETTINGS } from '@shared/settings'

const fakeCrypto: KeyCrypto = {
  available: () => true,
  encrypt: (s) => Buffer.from(Buffer.from(s, 'utf8').map((b) => b ^ 0x5a)),
  decrypt: (b) => Buffer.from(b.map((x) => x ^ 0x5a)).toString('utf8')
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'margin-settings-'))
})

describe('SettingsStore', () => {
  it('returns defaults on first run', () => {
    expect(new SettingsStore(dir, fakeCrypto).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('persists updates across instances', () => {
    new SettingsStore(dir, fakeCrypto).update({ theme: 'blueprint', maxAgents: 2 })
    const s = new SettingsStore(dir, fakeCrypto).get()
    expect(s.theme).toBe('blueprint')
    expect(s.maxAgents).toBe(2)
    expect(s.approval).toBe('balanced')
  })

  it('fills in new default fields for an older settings file', () => {
    const a = new SettingsStore(dir, fakeCrypto)
    a.update({ theme: 'glass' })
    const b = new SettingsStore(dir, fakeCrypto)
    expect(b.get().hotkeys).toEqual(DEFAULT_SETTINGS.hotkeys)
  })

  it('stores keys encrypted, never in plaintext', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    s.setKey('deepseek', 'sk-secret-123')
    const raw = readFileSync(join(dir, 'keys.bin'))
    expect(raw.toString('utf8')).not.toContain('sk-secret-123')
    expect(new SettingsStore(dir, fakeCrypto).getKey('deepseek')).toBe('sk-secret-123')
    expect(s.hasKey('deepseek')).toBe(true)
    expect(s.hasKey('deepgram')).toBe(false)
  })

  it('clears a key when set to an empty string', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    s.setKey('deepgram', 'abc')
    s.setKey('deepgram', '')
    expect(s.getKey('deepgram')).toBeNull()
  })

  it('throws a readable error when encryption is unavailable', () => {
    const s = new SettingsStore(dir, { ...fakeCrypto, available: () => false })
    expect(() => s.setKey('deepseek', 'x')).toThrow(/encryption/i)
    expect(existsSync(join(dir, 'keys.bin'))).toBe(false)
  })

  it('runs in the background and checks for updates by default, and both can be turned off', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    expect(s.get().runInBackground).toBe(true)
    expect(s.get().checkForUpdates).toBe(true)
    s.update({ runInBackground: false, checkForUpdates: false })
    const t = new SettingsStore(dir, fakeCrypto).get()
    expect(t.runInBackground).toBe(false)
    expect(t.checkForUpdates).toBe(false)
  })

  it('has a buddy cursor and idle animations on by default, with a valid custom color kept', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    expect(s.get().buddyCursor).toEqual({ enabled: true, color: '#e8952b' })
    expect(s.get().idleAnimations).toEqual({ watch: true, peek: true, doze: true, wave: true, celebrate: true })
    s.update({ buddyCursor: { enabled: false, color: '#3a86ff' }, idleAnimations: { watch: true, peek: false, doze: true, wave: false, celebrate: true } })
    expect(new SettingsStore(dir, fakeCrypto).get()).toMatchObject({ buddyCursor: { enabled: false, color: '#3a86ff' }, idleAnimations: { peek: false, wave: false, watch: true } })
  })

  it('has agent mode on auto and draw-while-talking on by default, and rejects bad agent modes', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    expect(s.get().agentMode).toBe('auto')
    expect(s.get().inkWhileTalking).toBe(true)
    s.update({ agentMode: 'off', inkWhileTalking: false })
    expect(new SettingsStore(dir, fakeCrypto).get()).toMatchObject({ agentMode: 'off', inkWhileTalking: false })
    s.update({ agentMode: 'sometimes' as never })
    expect(s.get().agentMode).toBe('off')
  })

  it('has separate effort levels for the drawer and the explainer (fast by default)', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    expect(s.get()).toMatchObject({ drawEffort: 'none', explainEffort: 'none' })
    s.update({ drawEffort: 'high', explainEffort: 'low' })
    expect(new SettingsStore(dir, fakeCrypto).get()).toMatchObject({ drawEffort: 'high', explainEffort: 'low' })
    s.update({ drawEffort: 'extreme' as never })
    expect(s.get().drawEffort).toBe('high')
  })

  it('rejects a cursor color that is not a hex color', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    s.update({ buddyCursor: { enabled: true, color: 'url(evil)' } })
    expect(s.get().buddyCursor.color).toBe('#e8952b')
  })

  it('stores an optional GitHub token like the other keys', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    s.setKey('github', 'ghp_x')
    expect(new SettingsStore(dir, fakeCrypto).getKey('github')).toBe('ghp_x')
  })

  it('rejects unknown theme values instead of persisting garbage', () => {
    const s = new SettingsStore(dir, fakeCrypto)
    s.update({ theme: 'neon' as never })
    expect(s.get().theme).toBe('sketchbook')
  })
})

describe('app icon setting', () => {
  it('defaults to the margin line and only accepts known icons', async () => {
    const { DEFAULT_SETTINGS, sanitizeSettings } = await import('@shared/settings')
    expect(DEFAULT_SETTINGS.appIcon).toBe('margin')
    expect(sanitizeSettings({ appIcon: 'notch' }, DEFAULT_SETTINGS).appIcon).toBe('notch')
    expect(sanitizeSettings({ appIcon: 'nope' as never }, DEFAULT_SETTINGS).appIcon).toBe('margin')
  })
})
