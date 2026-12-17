/** Settings sections, how the sidebar groups them, and what the search box can find. */
export type SectionId = 'general' | 'appearance' | 'notch' | 'voice' | 'mic' | 'shortcuts' | 'ai' | 'agents' | 'skills' | 'history' | 'usage' | 'about'

export const SECTIONS: Record<SectionId, { label: string; desc: string }> = {
  general: { label: 'General', desc: 'How Margin starts and stays around.' },
  appearance: { label: 'Appearance', desc: 'Colors for Margin, and the style of its drawings.' },
  notch: { label: 'Notch', desc: 'Where Margin lives at the top of your screen.' },
  voice: { label: 'Voice', desc: 'Spoken answers, read out on this PC.' },
  mic: { label: 'Microphone', desc: 'Talking to Margin.' },
  shortcuts: { label: 'Shortcuts', desc: 'Keys that call Margin from anywhere.' },
  ai: { label: 'Keys and models', desc: 'Margin runs on your own DeepSeek key.' },
  agents: { label: 'Agents', desc: 'When Margin does things for you, and what it asks first.' },
  skills: { label: 'Skills', desc: 'Teach Margin how you like things done.' },
  history: { label: 'History and privacy', desc: 'What Margin keeps, and what it sends.' },
  usage: { label: 'Usage', desc: 'What Margin costs you, by provider and task.' },
  about: { label: 'About', desc: 'Version and updates.' }
}

export const GROUPS: { name?: string; items: SectionId[] }[] = [
  { items: ['general', 'appearance', 'notch'] },
  { name: 'Talking', items: ['voice', 'mic', 'shortcuts'] },
  { name: 'AI', items: ['ai', 'agents'] },
  { name: 'Library', items: ['skills', 'history'] },
  { items: ['usage', 'about'] }
]

/** Every setting by name, so search can jump to its section. */
export const SEARCH: { section: SectionId; label: string; words?: string }[] = [
  { section: 'general', label: 'Start with Windows', words: 'startup login boot' },
  { section: 'general', label: 'Keep running in the background', words: 'tray close quit' },
  { section: 'appearance', label: 'Theme', words: 'dark light mode system' },
  { section: 'appearance', label: 'Accent color', words: 'terracotta ochre blue colour' },
  { section: 'appearance', label: 'App icon', words: 'taskbar logo margin line notch squiggle' },
  { section: 'appearance', label: 'Drawing style', words: 'sketchbook blueprint glass canvas' },
  { section: 'appearance', label: 'Buddy cursor', words: 'pointer pen color' },
  { section: 'notch', label: 'Notch style', words: 'attached floating island' },
  { section: 'notch', label: 'Shrink over apps', words: 'small handle hide smart compact' },
  { section: 'notch', label: 'Menu and Settings', words: 'layout part of the notch separate window' },
  { section: 'notch', label: 'Now playing', words: 'music media song video spotify play pause skip controls cover' },
  { section: 'notch', label: 'Calendar', words: 'date events agenda month reminder remind week starts' },
  { section: 'notch', label: 'Open on hover', words: 'shelf controls hover peek' },
  { section: 'notch', label: 'Idle animations', words: 'watch peek doze welcome celebrate eyes doodles' },
  { section: 'voice', label: 'Read answers aloud', words: 'speak tts speech' },
  { section: 'voice', label: 'Voice', words: 'supertonic import download' },
  { section: 'voice', label: 'Speaking speed', words: 'rate fast slow' },
  { section: 'voice', label: 'Show the written answer', words: 'notes panel text' },
  { section: 'mic', label: 'Microphone', words: 'input device audio' },
  { section: 'mic', label: 'Language you speak', words: 'dictation english french arabic' },
  { section: 'mic', label: 'Draw while talking', words: 'ink circle' },
  { section: 'mic', label: 'Deepgram key', words: 'voice api' },
  { section: 'shortcuts', label: 'Talk shortcut', words: 'ctrl alt hotkey push to talk' },
  { section: 'shortcuts', label: 'Type a question', words: 'ctrl alt x hotkey' },
  { section: 'ai', label: 'DeepSeek key', words: 'api key token' },
  { section: 'ai', label: 'Models', words: 'flash pro v4' },
  { section: 'ai', label: 'Thinking effort', words: 'reasoning slower deeper' },
  { section: 'agents', label: 'Do it for me', words: 'agent mode auto' },
  { section: 'agents', label: 'Ask before', words: 'approval permissions safety' },
  { section: 'agents', label: 'Agents at once', words: 'parallel' },
  { section: 'skills', label: 'Skills', words: 'import export zip skill.md' },
  { section: 'history', label: 'Clear history', words: 'delete conversations privacy' },
  { section: 'usage', label: 'Usage and cost', words: 'tokens spend money price' },
  { section: 'about', label: 'Check for updates', words: 'version github release token' }
]

export function searchSettings(query: string): typeof SEARCH {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return SEARCH.filter((s) => `${s.label} ${s.words ?? ''} ${SECTIONS[s.section].label}`.toLowerCase().includes(q)).slice(0, 8)
}

export function toSection(tab: string | null | undefined): SectionId {
  if (tab && tab in SECTIONS) return tab as SectionId
  return 'general'
}
