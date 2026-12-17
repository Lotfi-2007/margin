/** The app chrome (windows, controls, menus): its accent preset and light/dark preference. Drawings keep their own canvas styles. */
export type AccentName = 'terracotta' | 'ochre' | 'blue'
export type ColorScheme = 'system' | 'light' | 'dark'

export const ACCENT_NAMES: AccentName[] = ['terracotta', 'ochre', 'blue']
export const COLOR_SCHEMES: ColorScheme[] = ['system', 'light', 'dark']

/** Swatch colors for the accent picker. The full token sets live in ui/tokens.css. */
export const ACCENTS: Record<AccentName, { label: string; light: string; dark: string }> = {
  terracotta: { label: 'Terracotta', light: '#A8492A', dark: '#E58B68' },
  ochre: { label: 'Pencil Ochre', light: '#E0A24C', dark: '#E0A24C' },
  blue: { label: 'Fountain-pen Blue', light: '#3D5F8F', dark: '#8FB0DE' }
}

export function resolveScheme(pref: ColorScheme, systemDark: boolean): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref
  return systemDark ? 'dark' : 'light'
}

/** What a window's minimize/maximize/close buttons ask the main process to do. */
export type WindowControl = 'minimize' | 'maximize' | 'close'
