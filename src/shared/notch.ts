/** The notch: its style and the five interactive idle animations. Pure logic, shared by main, renderer and tests. */
export type NotchStyle = 'attached' | 'floating'
export const NOTCH_STYLES: NotchStyle[] = ['attached', 'floating']

export type IdleName = 'watch' | 'peek' | 'doze' | 'wave' | 'celebrate'
export const IDLE_NAMES: IdleName[] = ['watch', 'peek', 'doze', 'wave', 'celebrate']
export type IdlePrefs = Record<IdleName, boolean>

export const IDLE_INFO: Record<IdleName, { label: string; hint: string; ms: number }> = {
  watch: { label: 'Watch', hint: 'Its eyes follow your mouse while it moves, then it settles back.', ms: 2600 },
  peek: { label: 'Peek', hint: 'Smiles when your mouse comes close to the notch.', ms: 2200 },
  doze: { label: 'Doze', hint: 'Falls asleep after 5 minutes away and wakes when you move.', ms: 3600 },
  wave: { label: 'Welcome back', hint: 'Waves hello when you come back to your PC.', ms: 2200 },
  celebrate: { label: 'Celebrate', hint: 'A little sparkle when an agent finishes a task.', ms: 2400 }
}

export const ALL_IDLE_ON: IdlePrefs = { watch: true, peek: true, doze: true, wave: true, celebrate: true }

/** Accepts the old single on/off switch or the per-animation map; anything else keeps `base`. */
export function sanitizeIdlePrefs(input: unknown, base: IdlePrefs): IdlePrefs {
  if (typeof input === 'boolean') return Object.fromEntries(IDLE_NAMES.map((n) => [n, input])) as IdlePrefs
  const out = { ...base }
  if (input && typeof input === 'object') {
    for (const n of IDLE_NAMES) {
      const v = (input as Record<string, unknown>)[n]
      if (typeof v === 'boolean') out[n] = v
    }
  }
  return out
}

/** Seconds without input before Margin dozes off, and the absence that earns a wave on return. */
export const DOZE_AFTER_S = 300
export const WELCOME_AFTER_S = 120

/** Cursor position relative to the notch: dx from its center, dy from the top of the screen, in DIPs. */
export interface CursorRel {
  dx: number
  dy: number
  /** Cursor is on the notch's display. */
  here: boolean
}

export type IdleFace = 'rest' | 'hover' | 'watch' | 'peek' | 'doze' | 'wave'

export const PEEK_RADIUS = 170
/** After this long without mouse movement the eyes fade back to the resting "Margin". */
export const STILL_AFTER_MS = 4000

/** What the resting notch shows, in priority order: a one-shot (preview, wave), sleep, hover, peek, watch. */
export function pickIdleFace(o: {
  prefs: IdlePrefs
  hovered: boolean
  cursor: CursorRel | null
  away: boolean
  oneShot: IdleName | null
  /** The mouse moved in the last few seconds. Watch and Peek only react to a moving mouse. */
  moving?: boolean
}): IdleFace {
  const { prefs, hovered, cursor, away, oneShot, moving = true } = o
  if (oneShot === 'wave' && prefs.wave) return 'wave'
  if (oneShot === 'doze' && prefs.doze) return 'doze'
  if (oneShot === 'peek' && prefs.peek) return 'peek'
  if (oneShot === 'watch' && prefs.watch) return 'watch'
  if (away && prefs.doze) return 'doze'
  if (hovered) return 'hover'
  if (cursor?.here && moving) {
    if (prefs.peek && Math.hypot(cursor.dx, cursor.dy) < PEEK_RADIUS) return 'peek'
    if (prefs.watch) return 'watch'
  }
  return 'rest'
}

/** Pupil offset in SVG units (-3.2..3.2 across, -1.2..2.4 down) for a cursor at dx/dy from the notch. */
export function eyeOffset(dx: number, dy: number): { x: number; y: number } {
  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
  // Ease out with distance so the eyes move a lot nearby and settle at the edges far away.
  const x = 3.2 * Math.tanh(dx / 260)
  const y = clamp(2.4 * Math.tanh(dy / 300), -1.2, 2.4)
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }
}

/** Tracks system idle time and reports when the user goes away and when they come back. */
export function presenceStep(prevIdleS: number, idleS: number): { away: boolean; welcomeBack: boolean } {
  return { away: idleS >= DOZE_AFTER_S, welcomeBack: prevIdleS >= WELCOME_AFTER_S && idleS < 2 }
}

/** Notch corner radius for its style and height. Single-line notches are pill-ended; taller ones get 20px. */
export function notchRadius(style: NotchStyle, h: number): string {
  const multi = h > 40
  if (style === 'attached') {
    const r = multi ? 20 : Math.round(h * 0.55)
    return `0 0 ${r}px ${r}px`
  }
  return `${multi ? 20 : Math.round(h / 2)}px`
}

/** "drawing “Bike drivetrain”" → "Bike drivetrain"; "planning the sketch…" → "Planning the sketch". */
export function tidyStatus(text: string | undefined): string {
  if (!text) return ''
  const quoted = text.match(/[“"]([^”"]+)[”"]/)
  const t = (quoted ? quoted[1] : text).replace(/[….]+$/u, '').trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Smart: a thin handle over the desktop and native apps, full size in browsers. */
export type NotchShrink = 'smart' | 'full' | 'small'
export const NOTCH_SHRINKS: NotchShrink[] = ['smart', 'full', 'small']

/** Where the menu and Settings open: grown out of the notch itself, or as a separate card and window. */
export type MenuLayout = 'notch' | 'separate'
export const MENU_LAYOUTS: MenuLayout[] = ['notch', 'separate']

const BROWSERS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'opera_gx', 'vivaldi', 'arc', 'zen', 'librewolf', 'waterfox', 'chromium', 'thorium', 'floorp', 'yandex'])

/** "C:\\...\\Chrome.exe" or "chrome" → "chrome". */
export function processKey(process: string): string {
  return process.split(/[\\/]/).pop()!.replace(/\.exe$/i, '').toLowerCase()
}

export function isBrowserProcess(process: string): boolean {
  return BROWSERS.has(processKey(process))
}

/** Processes that are Margin itself: its own windows never change the notch. */
export function isOwnProcess(process: string): boolean {
  const k = processKey(process)
  return k === 'margin' || k === 'electron'
}

/** Should the resting notch shrink to a handle while this app is in front? */
export function shouldShrink(pref: NotchShrink, process: string | null): boolean {
  if (pref === 'small') return true
  if (pref === 'full') return false
  if (!process) return false
  return !isBrowserProcess(process)
}
