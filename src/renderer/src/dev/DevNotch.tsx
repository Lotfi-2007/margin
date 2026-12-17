import { useState, type ReactElement } from 'react'
import type { PillStatus } from '@shared/pill'
import { ALL_IDLE_ON, IDLE_NAMES, type NotchStyle } from '@shared/notch'
import { Notch, type NotchProps } from '../pill/Notch'
import { IdlePreview } from '../pill/IdleFace'
import '../pill/notch.css'
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from '@shared/settings'
import { Menu } from '../pill/Menu'
import { SettingsPanel } from '../settings/SettingsPanel'

// Outside Electron there is no preload bridge: give the notch a stand-in that the page can drive.
const listeners = new Map<string, Set<(p: unknown) => void>>()
export function emit(channel: string, payload: unknown): void {
  listeners.get(channel)?.forEach((cb) => cb(payload))
}
let DEV_SKILLS = [
  { name: 'weekly-report', description: 'Formats my weekly team report: three wins, blockers with owners, and next week’s focus.', enabled: true, source: 'created', files: ['SKILL.md'] },
  { name: 'code-review', description: 'Reviews a diff for bugs and risky changes before it ships, then suggests small fixes.', enabled: true, source: 'imported', files: ['SKILL.md', 'checklist.md', 'scripts/lint.ps1'] },
  { name: 'photo-tidy', description: 'Renames and sorts photos into folders by the date they were taken.', enabled: false, source: 'built-in', files: ['SKILL.md', 'rename.ps1'] },
  { name: 'travel-planner', description: 'Plans a trip day by day with travel times, and keeps it under budget.', enabled: true, source: 'imported', files: ['SKILL.md', 'template.md'] }
]
let devSettings: Settings = { ...DEFAULT_SETTINGS }
const DEV_REPLIES: Record<string, (p: unknown) => unknown> = {
  'settings:get': () => devSettings,
  'settings:update': (p) => {
    devSettings = sanitizeSettings(p as Partial<Settings>, devSettings)
    emit('settings:changed', devSettings)
    return devSettings
  },
  'keys:status': () => ({ deepseek: !window.location.hash.includes('nokeys'), deepgram: false, github: false }),
  'history:list': () => [
    { id: 'a', title: 'Bike drivetrain', createdAt: Date.now() - 0.3 * 3600e3, turns: 2 },
    { id: 'c', title: 'How a heat pump moves heat', createdAt: Date.now() - 1.2 * 3600e3, turns: 1 },
    { id: 'b', title: 'Electric car power flow', createdAt: Date.now() - 26 * 3600e3, turns: 1 },
    { id: 'd', title: 'Why the sky is blue', createdAt: Date.now() - 27 * 3600e3, turns: 3 },
    { id: 'e', title: 'Compare SQL and NoSQL databases', createdAt: Date.now() - 3 * 86400e3, turns: 1 },
    { id: 'f', title: 'Photosynthesis in five steps', createdAt: Date.now() - 4 * 86400e3, turns: 2 },
    { id: 'g', title: 'Rename my holiday photos by date', createdAt: Date.now() - 12 * 86400e3, turns: 1 }
  ],
  'usage:get': () => {
    // A year of made-up use: quiet weekends, busy agent days, a little voice, today so far by the hour.
    const days = []
    const p = (n: number): string => String(n).padStart(2, '0')
    const now = new Date()
    for (let i = 300; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
      const weekend = d.getDay() === 0 || d.getDay() === 6
      const ask = (weekend ? 0.01 : 0.04) + ((i * 37) % 11) / 260
      const agent = i % 9 === 4 ? 0.09 + (i % 5) / 50 : i % 4 === 1 ? 0.015 : 0
      const voice = weekend ? 0.002 : 0.004 + (i % 3) * 0.002
      const split = (k: number): number => (i === 0 ? k * 0.6 : k)
      const hours = i < 2 ? Array.from({ length: 24 }, (_, h) => (h >= 8 && h <= (i === 0 ? now.getHours() : 22) && h % 3 !== 1 ? [ask / 8, h === 14 ? agent : 0, voice / 8] : 0)) : undefined
      const providers = {
        deepseek: { usd: split(ask + agent), tokensIn: Math.round((ask + agent) * 1.6e6), tokensOut: Math.round((ask + agent) * 1.4e5), cacheHit: Math.round((ask + agent) * 1.0e6), savedUsd: (ask + agent) * 0.2, seconds: 0, models: { 'deepseek-flash': { usd: split(ask * 0.9 + agent * 0.2), tokensIn: Math.round(ask * 1.4e6), tokensOut: Math.round(ask * 1.2e5) }, 'deepseek-v4-pro': { usd: split(ask * 0.1 + agent * 0.8), tokensIn: Math.round(agent * 2e5), tokensOut: Math.round(agent * 2e4) } } },
        deepgram: { usd: split(voice), tokensIn: 0, tokensOut: 0, cacheHit: 0, savedUsd: 0, seconds: Math.round((voice / 0.0077) * 60), models: {} }
      }
      days.push({ day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, ask: split(ask), agent: split(agent), voice: split(voice), hours, providers })
    }
    const usd = days.reduce((s, d) => s + d.ask + d.agent + d.voice, 0)
    return { tokensIn: 0, tokensOut: 0, usd, since: new Date(now.getTime() - 300 * 86400e3).toISOString(), days }
  },

  'tts:status': () => ({ installed: true, downloading: false, progress: 1, error: null }),
  'tts:voices': () => [{ id: 'F1', label: 'F1 · Warm', custom: false }, { id: 'M1', label: 'M1 · Calm', custom: false }],
  'updates:status': () => ({ current: '1.0.0', last: { status: 'current', version: '1.0.0', checkedAt: Date.now() } }),
  'skills:list': () => DEV_SKILLS,
  'skills:get': (n) => ({ ...DEV_SKILLS.find((s) => s.name === n), skillMd: `---\nname: ${n}\ndescription: ${DEV_SKILLS.find((s) => s.name === n)?.description}\n---\n\n# Weekly report\n\n1. Start with three wins, one line each.\n2. Then blockers, with who can unblock them.\n3. End with next week's focus.\n\nKeep it under 200 words. No emoji.` }),
  'skills:toggle': (p) => {
    const { name, enabled } = p as { name: string; enabled: boolean }
    DEV_SKILLS = DEV_SKILLS.map((s) => (s.name === name ? { ...s, enabled } : s))
    return DEV_SKILLS
  }
}
if (!window.margin) {
  // Lets dev screenshots drive any window (overlay flights, panels) from the browser.
  ;(window as unknown as { __devEmit: typeof emit }).__devEmit = emit
  ;(window as unknown as { margin: unknown }).margin = {
    invoke: async (ch: string, p: unknown) => DEV_REPLIES[ch]?.(p) ?? null,
    send: () => {},
    on: (ch: string, cb: (p: unknown) => void) => {
      if (!listeners.has(ch)) listeners.set(ch, new Set())
      listeners.get(ch)!.add(cb)
      return () => listeners.get(ch)!.delete(cb)
    }
  }
}

const approval = { id: 'a1', agentText: 'tidy my photos', description: 'Move 48 files to Photos\\2026', details: '', reason: 'Moves files', risk: 'ask' as const }

const CASES: { name: string; status: PillStatus; extra?: Partial<NotchProps> }[] = [
  { name: 'Resting', status: { state: 'idle' } },
  { name: 'Hover', status: { state: 'idle' }, extra: { hovered: true } },
  { name: 'Listening', status: { state: 'listening' }, extra: { transcript: 'how does the rear derailleur move the chain onto a bigger cog', micLevel: 0.55 } },
  { name: 'Thinking', status: { state: 'thinking' } },
  { name: 'Drawing', status: { state: 'drawing', text: 'drawing “Bike drivetrain”' } },
  { name: 'Drawing, marks already on screen', status: { state: 'drawing', text: 'checking the 3D model…' }, extra: { finish: { show: true, marks: 2, answer: false } } },
  { name: 'Speaking', status: { state: 'speaking', text: 'speaking… click to stop' } },
  { name: 'Working', status: { state: 'working', text: 'Renaming photos', agents: 2 } },
  { name: 'Needs your OK', status: { state: 'needs-approval', text: 'needs your OK' }, extra: { approvals: [approval] } },
  { name: 'Live', status: { state: 'idle', live: { muted: false } }, extra: { micLevel: 0.5 } },
  { name: 'Live, hovered', status: { state: 'idle', live: { muted: false } }, extra: { micLevel: 0.3, hovered: true } },
  { name: 'Live, muted', status: { state: 'idle', live: { muted: true } } },
  { name: 'Live, working', status: { state: 'working', text: 'Opening Downloads', agents: 1, live: { muted: false } }, extra: { micLevel: 0.4 } },
  { name: 'Done', status: { state: 'done', text: 'Renamed 48 photos' } },
  { name: 'Error', status: { state: 'error', text: 'Deepgram key rejected' } },
  { name: 'After an answer', status: { state: 'idle' }, extra: { finish: { show: true, marks: 3, answer: true } } }
]

function base(style: NotchStyle): NotchProps {
  return {
    status: { state: 'idle' },
    transcript: '',
    micLevel: 0,
    style,
    idle: ALL_IDLE_ON,
    inkHint: true,
    expanded: false,
    opening: false,
    hovered: false,
    approvals: [],
    waits: [],
    finish: { show: false, marks: 0, answer: false },
    onHover: () => {},
    onActivate: () => {}
  }
}

function DevSettings(): ReactElement {
  const [section, setSection] = useState<import('../settings/sections').SectionId>(
    (new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('section') as import('../settings/sections').SectionId) ?? 'notch'
  )
  return <SettingsPanel variant="notch" section={section} onSection={setSection} onClose={() => {}} />
}

/** Dev-only: every notch state in both styles, plus a live strip where the eyes follow the mouse (#/dev-notch). */
export function DevNotch(): ReactElement {
  const [liveStyle, setLiveStyle] = useState<NotchStyle>('attached')
  return (
    <div style={{ padding: 24, background: 'var(--m-bg)', color: 'var(--m-text)', font: 'var(--m-text-body)', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div
        style={{ position: 'relative', height: 240, borderRadius: 12, overflow: 'hidden', background: 'linear-gradient(160deg, #23262b 0%, #3a3630 100%)', display: 'flex', justifyContent: 'center' }}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          emit('notch:cursor', { dx: (e.clientX - r.left - r.width / 2) * 3, dy: (e.clientY - r.top) * 3, here: true })
        }}
        onMouseLeave={() => emit('notch:cursor', { dx: 0, dy: 0, here: false })}
        onClick={() => setLiveStyle((s) => (s === 'attached' ? 'floating' : 'attached'))}
      >
        <Notch {...base(liveStyle)} />
        <span style={{ position: 'absolute', bottom: 10, left: 14, color: '#d8d2c6', fontSize: 12 }}>Live: move the mouse here; click to switch style</span>
      </div>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
        {IDLE_NAMES.map((n) => (
          <span key={n} style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 4, fontSize: 12 }}>
            <IdlePreview face={n} />
            {n}
          </span>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        {[
          { name: 'Handle over apps', extra: { compact: true } },
          { name: 'Menu in the notch', extra: { expanded: true, panel: { kind: 'menu' as const, title: 'Margin', node: <Menu variant="notch" agentMode="auto" agents={[{ id: '1', text: 'Rename my October photos by date', status: 'running' as const, steps: [{ kind: 'info', text: 'Renaming files by date (31 of 48)' }], summary: '' }]} approvals={[]} waits={[]} focusSignal={0} onOpen={() => {}} onCollapse={() => {}} /> } } }
        ].map((c) => (
          <div key={c.name} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--m-text-2)' }}>{c.name}</span>
            <div data-case={c.name} style={{ width: 560, height: c.extra.panel ? 520 : 90, borderRadius: 10, overflow: 'hidden', display: 'flex', justifyContent: 'center', background: 'linear-gradient(160deg, #d9dee2 0%, #ede7dc 100%)' }}>
              <Notch {...base('attached')} {...c.extra} />
            </div>
          </div>
        ))}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, color: 'var(--m-text-2)' }}>Menu as a separate card</span>
          <div style={{ width: 460, height: 520, borderRadius: 10, overflow: 'hidden', display: 'flex', flexDirection: 'column', alignItems: 'center', background: 'linear-gradient(160deg, #d9dee2 0%, #ede7dc 100%)' }}>
            <Notch {...base('attached')} />
            <Menu variant="card" agentMode="auto" agents={[]} approvals={[]} waits={[]} focusSignal={0} onOpen={() => {}} onCollapse={() => {}} />
          </div>
        </div>
      </div>
      <div data-case="approvals" style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ width: 460, padding: '0 0 20px', borderRadius: 10, display: 'flex', flexDirection: 'column', alignItems: 'center', background: 'linear-gradient(160deg, #d9dee2 0%, #ede7dc 100%)' }}>
          <Notch {...base('attached')} />
          <Menu
            variant="card"
            agentMode="auto"
            agents={[]}
            approvals={[
              { id: 'p1', agentText: 'Rename my October photos by date', description: 'Move 48 files to Photos\\2026\\October', details: 'C:\\Users\\Lotfi\\Downloads\\IMG_2041.jpg → Photos\\2026\\October\\2026-10-03 IMG_2041.jpg\nC:\\Users\\Lotfi\\Downloads\\IMG_2042.jpg → Photos\\2026\\October\\2026-10-03 IMG_2042.jpg\nC:\\Users\\Lotfi\\Downloads\\IMG_2043.jpg → Photos\\2026\\October\\2026-10-04 IMG_2043.jpg\n… 45 more', reason: 'Moves files on your PC', risk: 'ask' },
              { id: 'p2', agentText: 'x', description: 'y', details: '', reason: 'z', risk: 'ask' }
            ]}
            waits={[]}
            focusSignal={0}
            onOpen={() => {}}
            onCollapse={() => {}}
          />
        </div>
        <div style={{ width: 520, height: 470, borderRadius: 10, overflow: 'hidden', display: 'flex', justifyContent: 'center', background: 'linear-gradient(160deg, #23262b 0%, #3a3630 100%)' }}>
          <Notch
            {...base('attached')}
            expanded
            panel={{
              kind: 'menu',
              title: 'Margin',
              node: (
                <Menu
                  variant="notch"
                  agentMode="auto"
                  agents={[]}
                  approvals={[{ id: 'p3', agentText: 'Pay my electricity bill', description: 'Submit a payment of 64.20 EUR on sonelgaz.dz', details: 'Card ending 4417 · Pay now', reason: 'Sends a payment', risk: 'always' }]}
                  waits={[]}
                  focusSignal={0}
                  onOpen={() => {}}
                  onCollapse={() => {}}
                />
              )
            }}
          />
        </div>
      </div>
      <div data-case="settings" style={{ height: 600, borderRadius: 10, overflow: 'hidden', display: 'flex', justifyContent: 'center', background: 'linear-gradient(160deg, #23262b 0%, #3a3630 100%)' }}>
        <Notch {...base('attached')} expanded panel={{ kind: 'settings', title: 'Margin · Settings', node: <DevSettings /> }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}>
        {(['attached', 'floating'] as NotchStyle[]).map((style) => (
          <div key={style} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 14 }}>{style === 'attached' ? 'A · Attached' : 'B · Floating'}</strong>
            {CASES.map((c, i) => (
              <div key={c.name} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <span style={{ width: 110, fontSize: 12, paddingTop: 8, color: 'var(--m-text-2)' }}>{c.name}</span>
                <div style={{ flex: 1, height: 96, borderRadius: 10, overflow: 'hidden', display: 'flex', justifyContent: 'center', background: i % 2 ? 'linear-gradient(160deg, #23262b 0%, #3a3630 100%)' : 'linear-gradient(160deg, #d9dee2 0%, #ede7dc 100%)' }}>
                  <Notch {...base(style)} status={c.status} {...c.extra} />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
