import { useEffect, useState } from 'react'
import { IPC } from '@shared/ipc'
import { THEMES, type Theme, type ThemeName } from './themes'

function applyCssVars(t: Theme): void {
  const s = document.documentElement.style
  s.setProperty('--paper', t.paper)
  s.setProperty('--paper-pattern', t.paperPattern)
  s.setProperty('--ink', t.ink)
  s.setProperty('--ink-soft', t.inkSoft)
  s.setProperty('--accent', t.accent)
  s.setProperty('--highlight', t.highlight)
  s.setProperty('--chip-bg', t.chipBg)
  s.setProperty('--chip-border', t.chipBorder)
  s.setProperty('--chip-ink', t.chipInk)
  s.setProperty('--pill-bg', t.pillBg)
  s.setProperty('--pill-ink', t.pillInk)
  s.setProperty('--font-hand', t.font)
  s.setProperty('--font-ui', t.uiFont)
  s.setProperty('--radius', t.radius)
  s.setProperty('--shadow', t.shadow)
  document.documentElement.dataset.theme = t.name
}

function initialName(): ThemeName {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('theme')
  return q && q in THEMES ? (q as ThemeName) : 'sketchbook'
}

/** Current theme from settings; re-renders when the user switches themes. */
export function useTheme(): Theme {
  const [name, setName] = useState<ThemeName>(initialName)

  useEffect(() => {
    const api = window.margin
    if (!api) return
    api.invoke(IPC.settingsGet).then((s) => s?.theme && setName(s.theme)).catch(() => {})
    return api.on(IPC.settingsChanged, (s) => s?.theme && setName(s.theme))
  }, [])

  const theme = THEMES[name]
  useEffect(() => applyCssVars(theme), [theme])
  return theme
}
