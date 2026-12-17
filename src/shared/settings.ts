import { ACCENT_NAMES, COLOR_SCHEMES, type AccentName, type ColorScheme } from './chrome'
import { DEFAULT_NOTCH_LIVE, sanitizeNotchLive, type NotchLive } from './live'
import { ALL_IDLE_ON, MENU_LAYOUTS, NOTCH_SHRINKS, NOTCH_STYLES, sanitizeIdlePrefs, type IdlePrefs, type MenuLayout, type NotchShrink, type NotchStyle } from './notch'

export type { AccentName, ColorScheme, IdlePrefs, MenuLayout, NotchLive, NotchShrink, NotchStyle }
export type ThemeName = 'sketchbook' | 'blueprint' | 'glass'
/** Margin's app icon: the margin line (default), the notch, or the squiggle. */
export type AppIconName = 'margin' | 'notch' | 'squiggle'
export const APP_ICONS: AppIconName[] = ['margin', 'notch', 'squiggle']
export type ModelId = 'deepseek-flash' | 'deepseek-v4-pro'
export type Effort = 'none' | 'low' | 'high' | 'max'
export type ApprovalPreset = 'strict' | 'balanced' | 'relaxed'
export type KeyName = 'deepseek' | 'deepgram' | 'github'
/** auto: Margin decides when to do things for you; on: every request goes to an agent; off: it only explains. */
export type AgentMode = 'auto' | 'on' | 'off'

export interface Settings {
  /** Canvas style for drawings (Sketchbook, Blueprint, Glass). */
  theme: ThemeName
  /** Accent color of the app chrome. */
  accent: AccentName
  /** Light or dark chrome; 'system' follows Windows. */
  colorScheme: ColorScheme
  drawModel: ModelId
  agentModel: ModelId
  agentEffort: Effort
  /** How hard the drawer thinks before sketching (none = fastest). */
  drawEffort: Effort
  /** How hard the explainer thinks before answering (none = fastest). */
  explainEffort: Effort
  approval: ApprovalPreset
  maxAgents: number
  micDeviceId: string | null
  language: string
  startWithWindows: boolean
  onboarded: boolean
  /** Keep Margin running in the pill and tray after its main window closes. */
  runInBackground: boolean
  /** Check GitHub for new Margin releases (no AI involved). */
  checkForUpdates: boolean
  /** Whether the 'still running in the tray' tip has been shown. */
  backgroundTipShown: boolean
  /** Colored companion cursor that follows yours and turns into a pen while Margin draws. */
  buddyCursor: { enabled: boolean; color: string }
  /** Attached to the top edge (default) or floating just below it. */
  notchStyle: NotchStyle
  appIcon: AppIconName
  /** Shrink the resting notch to a thin handle: over apps (smart), never, or always. */
  notchShrink: NotchShrink
  /** Menu and Settings grow out of the notch, or open as a separate card and window. */
  menuLayout: MenuLayout
  /** The notch's interactive idle animations, each on or off. */
  idleAnimations: IdlePrefs
  /** What lives in the notch besides Margin: now playing and the calendar. */
  notchLive: NotchLive
  /** Whether Margin may act on the PC ("do it for me"). */
  agentMode: AgentMode
  /** While holding the talk shortcut, drag with the mouse to draw on the screen and show what you mean. */
  inkWhileTalking: boolean
  /** Spoken answers (Supertonic 3, on this PC). */
  voice: VoiceSettings
  hotkeys: { ask: string; /** Starts and ends live mode. */ live: string }
}

/** Shortcuts offered for live mode. */
export const LIVE_HOTKEYS = ['Control+Alt+L', 'Control+Alt+Space', 'Control+Shift+Space', 'Control+Alt+J'] as const

export interface VoiceSettings {
  /** Read answers aloud. */
  speak: boolean
  /** F1-F5, M1-M5, or custom:<file>.json */
  voiceId: string
  /** 0.7 (slow) - 1.6 (fast); 1.05 is the model's natural pace. */
  speed: number
  /** Show the written answer panel on the left while speaking. */
  showNotes: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'sketchbook',
  accent: 'terracotta',
  colorScheme: 'system',
  drawModel: 'deepseek-flash',
  agentModel: 'deepseek-flash',
  agentEffort: 'low',
  drawEffort: 'none',
  explainEffort: 'none',
  approval: 'balanced',
  maxAgents: 3,
  micDeviceId: null,
  language: 'en',
  startWithWindows: false,
  onboarded: false,
  runInBackground: true,
  checkForUpdates: true,
  backgroundTipShown: false,
  buddyCursor: { enabled: true, color: '#e8952b' },
  notchStyle: 'attached',
  appIcon: 'margin',
  notchShrink: 'smart',
  menuLayout: 'notch',
  idleAnimations: { ...ALL_IDLE_ON },
  notchLive: { ...DEFAULT_NOTCH_LIVE },
  agentMode: 'auto',
  inkWhileTalking: true,
  voice: { speak: true, voiceId: 'F1', speed: 1.05, showNotes: true },
  hotkeys: { ask: 'Control+Alt+X', live: 'Control+Alt+L' }
}

export const THEME_NAMES: ThemeName[] = ['sketchbook', 'blueprint', 'glass']
export const MODELS: ModelId[] = ['deepseek-flash', 'deepseek-v4-pro']
export const EFFORTS: Effort[] = ['none', 'low', 'high', 'max']
export const PRESETS: ApprovalPreset[] = ['strict', 'balanced', 'relaxed']
export const AGENT_MODES: AgentMode[] = ['auto', 'on', 'off']

/** Models that accept screenshots. */
export const VISION_MODELS: ModelId[] = ['deepseek-flash']

/** Drops invalid values so a bad write never corrupts settings. */
export function sanitizeSettings(input: Partial<Settings>, base: Settings): Settings {
  const out: Settings = { ...base, hotkeys: { ...base.hotkeys }, buddyCursor: { ...base.buddyCursor }, voice: { ...base.voice }, idleAnimations: { ...base.idleAnimations }, notchLive: { ...base.notchLive } }
  if (input.theme && THEME_NAMES.includes(input.theme)) out.theme = input.theme
  if (input.accent && ACCENT_NAMES.includes(input.accent)) out.accent = input.accent
  if (input.colorScheme && COLOR_SCHEMES.includes(input.colorScheme)) out.colorScheme = input.colorScheme
  if (input.drawModel && MODELS.includes(input.drawModel)) out.drawModel = input.drawModel
  if (input.agentModel && MODELS.includes(input.agentModel)) out.agentModel = input.agentModel
  if (input.agentEffort && EFFORTS.includes(input.agentEffort)) out.agentEffort = input.agentEffort
  if (input.drawEffort && EFFORTS.includes(input.drawEffort)) out.drawEffort = input.drawEffort
  if (input.explainEffort && EFFORTS.includes(input.explainEffort)) out.explainEffort = input.explainEffort
  if (input.approval && PRESETS.includes(input.approval)) out.approval = input.approval
  if (typeof input.maxAgents === 'number' && input.maxAgents >= 1 && input.maxAgents <= 8) {
    out.maxAgents = Math.round(input.maxAgents)
  }
  if (input.micDeviceId === null || typeof input.micDeviceId === 'string') out.micDeviceId = input.micDeviceId
  if (typeof input.language === 'string' && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(input.language)) out.language = input.language
  if (typeof input.startWithWindows === 'boolean') out.startWithWindows = input.startWithWindows
  if (typeof input.onboarded === 'boolean') out.onboarded = input.onboarded
  if (typeof input.runInBackground === 'boolean') out.runInBackground = input.runInBackground
  if (typeof input.checkForUpdates === 'boolean') out.checkForUpdates = input.checkForUpdates
  if (typeof input.backgroundTipShown === 'boolean') out.backgroundTipShown = input.backgroundTipShown
  if (input.buddyCursor && typeof input.buddyCursor === 'object') {
    if (typeof input.buddyCursor.enabled === 'boolean') out.buddyCursor.enabled = input.buddyCursor.enabled
    if (typeof input.buddyCursor.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.buddyCursor.color)) out.buddyCursor.color = input.buddyCursor.color
  }
  if (input.notchStyle && NOTCH_STYLES.includes(input.notchStyle)) out.notchStyle = input.notchStyle
  if (input.appIcon && APP_ICONS.includes(input.appIcon)) out.appIcon = input.appIcon
  if (input.notchShrink && NOTCH_SHRINKS.includes(input.notchShrink)) out.notchShrink = input.notchShrink
  if (input.menuLayout && MENU_LAYOUTS.includes(input.menuLayout)) out.menuLayout = input.menuLayout
  out.idleAnimations = sanitizeIdlePrefs(input.idleAnimations, base.idleAnimations)
  out.notchLive = sanitizeNotchLive(input.notchLive, base.notchLive ?? DEFAULT_NOTCH_LIVE)
  if (input.agentMode && AGENT_MODES.includes(input.agentMode)) out.agentMode = input.agentMode
  if (typeof input.inkWhileTalking === 'boolean') out.inkWhileTalking = input.inkWhileTalking
  if (input.voice && typeof input.voice === 'object') {
    const v = input.voice
    if (typeof v.speak === 'boolean') out.voice.speak = v.speak
    if (typeof v.showNotes === 'boolean') out.voice.showNotes = v.showNotes
    if (typeof v.speed === 'number' && Number.isFinite(v.speed)) out.voice.speed = Math.round(Math.min(1.6, Math.max(0.7, v.speed)) * 100) / 100
    if (typeof v.voiceId === 'string' && /^([FM][1-5]|custom:[\w.\- ]{1,80}\.json)$/.test(v.voiceId)) out.voice.voiceId = v.voiceId
  }
  if (input.hotkeys && typeof input.hotkeys.ask === 'string' && input.hotkeys.ask) out.hotkeys.ask = input.hotkeys.ask
  if (input.hotkeys && (LIVE_HOTKEYS as readonly string[]).includes(input.hotkeys.live)) out.hotkeys.live = input.hotkeys.live
  return out
}
