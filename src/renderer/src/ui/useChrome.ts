import { useEffect, useState } from 'react'
import { IPC } from '@shared/ipc'
import { resolveScheme, type AccentName, type ColorScheme } from '@shared/chrome'

interface ChromePrefs {
  accent: AccentName
  colorScheme: ColorScheme
}

const DARK_QUERY = '(prefers-color-scheme: dark)'

function apply(prefs: ChromePrefs, systemDark: boolean): void {
  const root = document.documentElement
  root.dataset.accent = prefs.accent
  root.dataset.scheme = resolveScheme(prefs.colorScheme, systemDark)
}

/**
 * Applies the chrome accent and light/dark scheme to this window (<html data-accent data-scheme>), following the
 * settings and, for 'system', the Windows app mode. Returns the scheme in effect.
 */
export function useChrome(): 'light' | 'dark' {
  // Null until settings arrive; tokens.css already defaults to light Terracotta, so nothing is applied before then.
  const [prefs, setPrefs] = useState<ChromePrefs | null>(null)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.(DARK_QUERY).matches ?? false)

  useEffect(() => {
    const api = window.margin
    if (!api) return
    const take = (s: Partial<ChromePrefs> | null): void => {
      if (s?.accent && s?.colorScheme) setPrefs({ accent: s.accent, colorScheme: s.colorScheme })
    }
    api.invoke(IPC.settingsGet).then(take).catch(() => {})
    return api.on(IPC.settingsChanged, take)
  }, [])

  useEffect(() => {
    const mq = window.matchMedia?.(DARK_QUERY)
    if (!mq) return
    const onChange = (e: MediaQueryListEvent): void => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (prefs) apply(prefs, systemDark)
  }, [prefs, systemDark])
  return resolveScheme(prefs?.colorScheme ?? 'system', systemDark)
}
