import { describe, expect, it } from 'vitest'
import { ACCENTS, ACCENT_NAMES, resolveScheme } from './chrome'
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings'

describe('chrome', () => {
  it('follows Windows only when set to system', () => {
    expect(resolveScheme('system', true)).toBe('dark')
    expect(resolveScheme('system', false)).toBe('light')
    expect(resolveScheme('light', true)).toBe('light')
    expect(resolveScheme('dark', false)).toBe('dark')
  })

  it('has a light and dark swatch for every accent', () => {
    for (const name of ACCENT_NAMES) {
      expect(ACCENTS[name].light).toMatch(/^#[0-9A-F]{6}$/i)
      expect(ACCENTS[name].dark).toMatch(/^#[0-9A-F]{6}$/i)
    }
  })

  it('defaults to Terracotta following the system', () => {
    expect(DEFAULT_SETTINGS.accent).toBe('terracotta')
    expect(DEFAULT_SETTINGS.colorScheme).toBe('system')
  })

  it('keeps valid accent and scheme choices and drops bad ones', () => {
    expect(sanitizeSettings({ accent: 'ochre', colorScheme: 'dark' }, DEFAULT_SETTINGS)).toMatchObject({ accent: 'ochre', colorScheme: 'dark' })
    const bad = sanitizeSettings({ accent: 'pink' as never, colorScheme: 'sepia' as never }, DEFAULT_SETTINGS)
    expect(bad.accent).toBe('terracotta')
    expect(bad.colorScheme).toBe('system')
  })
})
