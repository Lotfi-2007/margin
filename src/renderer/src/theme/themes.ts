import type { ThemeName } from '@shared/settings'

export type { ThemeName }

export interface Theme {
  name: ThemeName
  /** Panel paper color and CSS background pattern. */
  paper: string
  paperPattern: string
  ink: string
  inkSoft: string
  /** Default fill for 3D parts. */
  part: string
  accent: string
  highlight: string
  chipBg: string
  chipBorder: string
  chipInk: string
  pillBg: string
  pillInk: string
  /** Font for sketch labels and handwriting. */
  font: string
  /** Font for UI chrome and body text. */
  uiFont: string
  fontScale: number
  /** Average glyph width of `font`, as a fraction of its size (for laying out labels). */
  charEm: number
  roughness: number
  bowing: number
  strokeWidth: number
  radius: string
  shadow: string
  /** Named colors usable from the scene language. */
  palette: Record<string, string>
}

const basePalette = {
  red: '#d1462f',
  blue: '#2f6fd1',
  green: '#3c9a5f',
  yellow: '#e2b33c',
  purple: '#7b5cd6',
  gray: '#8a8a8a'
}

export const THEMES: Record<ThemeName, Theme> = {
  sketchbook: {
    name: 'sketchbook',
    paper: '#fbf8f0',
    paperPattern: 'radial-gradient(#e2dccb 1px, transparent 1px) 0 0 / 14px 14px',
    ink: '#2b2b2b',
    inkSoft: '#6b665c',
    part: '#e7e3da',
    accent: '#b5502f',
    highlight: '#b5502f',
    chipBg: '#f6dfa6',
    chipBorder: '#c99a2e',
    chipInk: '#3a2c0c',
    pillBg: '#111111',
    pillInk: '#f4efe2',
    font: '"Caveat", "Aref Ruqaa", "Segoe Print", cursive',
    uiFont: '"Inter", "Segoe UI", sans-serif',
    fontScale: 1.25,
    charEm: 0.42,
    roughness: 1.1,
    bowing: 0.9,
    strokeWidth: 1.9,
    radius: '12px',
    shadow: '0 10px 34px rgba(0,0,0,.28)',
    palette: { ink: '#2b2b2b', accent: '#b5502f', ...basePalette }
  },
  blueprint: {
    name: 'blueprint',
    paper: '#0f2a52',
    paperPattern:
      'linear-gradient(#1c3d6e 1px, transparent 1px) 0 0 / 16px 16px, linear-gradient(90deg, #1c3d6e 1px, transparent 1px) 0 0 / 16px 16px',
    ink: '#cfe6ff',
    inkSoft: '#8fb4dd',
    part: '#1d4880',
    accent: '#ffb35c',
    highlight: '#4da3ff',
    chipBg: 'transparent',
    chipBorder: '#6fb2ff',
    chipInk: '#9fd0ff',
    pillBg: '#0b1a33',
    pillInk: '#9fd0ff',
    font: '"JetBrains Mono", Consolas, monospace',
    uiFont: '"JetBrains Mono", Consolas, monospace',
    fontScale: 0.9,
    charEm: 0.6,
    roughness: 0.35,
    bowing: 0.2,
    strokeWidth: 1.3,
    radius: '4px',
    shadow: '0 10px 34px rgba(0,0,0,.45)',
    palette: { ink: '#cfe6ff', accent: '#ffb35c', ...basePalette, blue: '#6fb2ff', gray: '#8fb4dd' }
  },
  glass: {
    name: 'glass',
    paper: 'rgba(255,255,255,.86)',
    paperPattern: 'none',
    ink: '#1d1d22',
    inkSoft: '#5d5d6b',
    part: '#eeebff',
    accent: '#7b6cff',
    highlight: '#7b6cff',
    chipBg: '#ece9ff',
    chipBorder: '#d4cfff',
    chipInk: '#4b3fd1',
    pillBg: 'rgba(20,20,24,.88)',
    pillInk: '#ffffff',
    font: '"Inter", "Segoe UI", sans-serif',
    uiFont: '"Inter", "Segoe UI", sans-serif',
    fontScale: 0.95,
    charEm: 0.55,
    roughness: 0,
    bowing: 0,
    strokeWidth: 1.6,
    radius: '16px',
    shadow: '0 16px 44px rgba(20,16,60,.22)',
    palette: { ink: '#1d1d22', accent: '#7b6cff', ...basePalette }
  }
}

export function resolveColor(theme: Theme, color: string | undefined, fallback: string): string {
  if (!color) return fallback
  if (color.startsWith('#')) return color
  return theme.palette[color] ?? fallback
}
