import { useEffect, useState, type ReactElement } from 'react'
import { IPC } from '@shared/ipc'
import { IDLE_INFO, IDLE_NAMES } from '@shared/notch'
import { DEFAULT_NOTCH_LIVE, type NotchLive, type RestShow, type WeekStart } from '@shared/live'
import { resolveScheme } from '@shared/chrome'
import { LIVE_HOTKEYS, type Settings, type ThemeName, type VoiceSettings } from '@shared/settings'
import { AccentPicker, Button, Segmented, Select, Switch } from '../ui'
import { IdlePreview } from '../pill/IdleFace'
import { THEMES } from '../theme/themes'
import { useKeyStatus } from '../manager/controls'
import { HistoryList, SkillsPage } from './library'
import { UsagePage } from './usage'
import { AppIconPicker } from './appIcons'
import { Card, KeyRow, Keys, SRow } from './parts'
import type { SectionId } from './sections'

export interface PageProps {
  settings: Settings
  update: (p: Partial<Settings>) => void
  /** Light or dark as drawn (the notch panel is always dark). */
  scheme: 'light' | 'dark'
}

const LANGUAGES: [string, string][] = [
  ['en', 'English'], ['fr', 'French'], ['ar', 'Arabic'], ['es', 'Spanish'], ['de', 'German'],
  ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['tr', 'Turkish'], ['ru', 'Russian'],
  ['hi', 'Hindi'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']
]
const CURSOR_COLORS = ['#e8952b', '#e5484d', '#3a86ff', '#30a46c', '#8e4ec6', '#f76b15', '#111111']
const MODEL_OPTIONS = [
  { value: 'deepseek-flash' as const, label: 'DeepSeek Flash', hint: 'Fastest, and can see your screen' },
  { value: 'deepseek-v4-pro' as const, label: 'DeepSeek V4 Pro', hint: 'More careful, cannot see the screen' }
]

function General({ settings, update }: PageProps): ReactElement {
  return (
    <Card>
      <SRow label="Start with Windows">
        <Switch label="Start with Windows" checked={settings.startWithWindows} onChange={(v) => update({ startWithWindows: v })} />
      </SRow>
      <SRow label="Keep running in the background" hint="Closing Settings leaves Margin in the notch and the tray, so Ctrl+Alt still works.">
        <Switch label="Keep running in the background" checked={settings.runInBackground} onChange={(v) => update({ runInBackground: v })} />
      </SRow>
      <SRow label="Welcome tour" hint="The short first-run guide.">
        <Button size="sm" onClick={() => void window.margin.invoke(IPC.managerOpen, 'onboarding')}>
          Show again
        </Button>
      </SRow>
    </Card>
  )
}

export function ThemeCards({ value, onChange }: { value: ThemeName; onChange: (t: ThemeName) => void }): ReactElement {
  const labels: Record<ThemeName, string> = { sketchbook: 'Sketchbook', blueprint: 'Blueprint', glass: 'Glass' }
  return (
    <div className="sp-themes" role="radiogroup" aria-label="Drawing style">
      {(Object.keys(THEMES) as ThemeName[]).map((name) => {
        const t = THEMES[name]
        return (
          <button key={name} type="button" role="radio" aria-checked={value === name} className={`sp-theme${value === name ? ' is-selected' : ''}`} onClick={() => onChange(name)}>
            <span className="sp-theme__swatch" style={{ background: `${t.paperPattern === 'none' ? '' : t.paperPattern + ','} ${name === 'glass' ? '#f1efff' : t.paper}` }}>
              <svg width="100%" height="52" viewBox="0 0 120 52" aria-hidden="true">
                <rect x="10" y="14" width="34" height="20" rx={name === 'glass' ? 6 : 2} fill="none" stroke={t.ink} strokeWidth="1.6" />
                <path d="M46 24 L74 24" stroke={t.ink} strokeWidth="1.6" />
                <path d="M69 20 L75 24 L69 28" stroke={t.ink} strokeWidth="1.6" fill="none" />
                <circle cx="92" cy="24" r="10" fill="none" stroke={t.ink} strokeWidth="1.6" />
              </svg>
            </span>
            <span className="sp-theme__name">{labels[name]}</span>
          </button>
        )
      })}
    </div>
  )
}

function Appearance({ settings, update, scheme }: PageProps): ReactElement {
  return (
    <>
      <Card title="Margin">
        <SRow label="Theme" hint="System follows your Windows light or dark mode.">
          <Segmented
            ariaLabel="Theme"
            value={settings.colorScheme}
            onChange={(colorScheme) => update({ colorScheme })}
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' }
            ]}
          />
        </SRow>
        <SRow label="Accent color">
          <AccentPicker value={settings.accent} onChange={(accent) => update({ accent })} scheme={scheme} />
        </SRow>
      </Card>
      <Card title="App icon">
        <SRow label="Icon" hint="Shown in the taskbar and Alt+Tab. The installer and Start menu keep the margin line." stack>
          <AppIconPicker value={settings.appIcon} onChange={(appIcon) => update({ appIcon })} />
        </SRow>
      </Card>
      <Card title="Drawings">
        <SRow label="Drawing style" hint="Hand-drawn, technical, or clean." stack>
          <ThemeCards value={settings.theme} onChange={(theme) => update({ theme })} />
        </SRow>
        <SRow label="Buddy cursor" hint="A colored cursor that follows yours and turns into a pen while Margin draws.">
          <Switch label="Buddy cursor" checked={settings.buddyCursor.enabled} onChange={(v) => update({ buddyCursor: { ...settings.buddyCursor, enabled: v } })} />
        </SRow>
        {settings.buddyCursor.enabled && (
          <SRow label="Cursor color">
            <div className="sp-swatches" role="radiogroup" aria-label="Cursor color">
              {CURSOR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={settings.buddyCursor.color.toLowerCase() === c}
                  aria-label={c}
                  className={`sp-swatch${settings.buddyCursor.color.toLowerCase() === c ? ' is-selected' : ''}`}
                  style={{ background: c }}
                  onClick={() => update({ buddyCursor: { ...settings.buddyCursor, color: c } })}
                />
              ))}
              <input type="color" className="sp-color" aria-label="Custom color" value={settings.buddyCursor.color} onChange={(e) => update({ buddyCursor: { ...settings.buddyCursor, color: e.target.value } })} />
            </div>
          </SRow>
        )}
      </Card>
    </>
  )
}

const REMIND_OPTIONS = [
  { value: '-1', label: 'Never' },
  { value: '0', label: 'When it starts' },
  { value: '5', label: '5 minutes before' },
  { value: '10', label: '10 minutes before' },
  { value: '30', label: '30 minutes before' },
  { value: '60', label: '1 hour before' }
]

function Notch({ settings, update }: PageProps): ReactElement {
  const live = settings.notchLive ?? DEFAULT_NOTCH_LIVE
  const setLive = (patch: Partial<NotchLive>): void => update({ notchLive: { ...live, ...patch } })
  return (
    <>
      <Card title="Look">
        <SRow label="Style" hint="Attached hangs from the top edge. Floating sits just below it.">
          <Segmented ariaLabel="Notch style" value={settings.notchStyle} onChange={(notchStyle) => update({ notchStyle })} options={[{ value: 'attached', label: 'Attached' }, { value: 'floating', label: 'Floating' }]} />
        </SRow>
        <SRow label="Shrink over apps" hint="Smart: a thin handle over the desktop and apps, full size in browsers. Hover it to bring it back.">
          <Segmented
            ariaLabel="Shrink over apps"
            value={settings.notchShrink}
            onChange={(notchShrink) => update({ notchShrink })}
            options={[
              { value: 'smart', label: 'Smart' },
              { value: 'full', label: 'Always full' },
              { value: 'small', label: 'Always small' }
            ]}
          />
        </SRow>
        <SRow label="Menu and Settings" hint="Open them inside the notch, or as their own card and window.">
          <Segmented ariaLabel="Menu and Settings" value={settings.menuLayout} onChange={(menuLayout) => update({ menuLayout })} options={[{ value: 'notch', label: 'Part of the notch' }, { value: 'separate', label: 'Separate' }]} />
        </SRow>
      </Card>
      <Card title="Live in the notch">
        <SRow label="Now playing" hint="Shows the music or video playing on this PC, with play, pause and skip. Margin reads only the title, artist and cover, and keeps none of it.">
          <Switch label="Now playing" checked={live.media} onChange={(media) => setLive({ media })} />
        </SRow>
        <SRow label="Calendar" hint="Today's date in the notch and your events in the menu. Add them there, or tell Margin: “remind me about the dentist on Friday at 3”.">
          <Switch label="Calendar" checked={live.calendar} onChange={(calendar) => setLive({ calendar })} />
        </SRow>
        <SRow label="At rest, show" hint="Auto shows the music while it plays, and the date the rest of the time.">
          <Segmented
            ariaLabel="At rest, show"
            value={live.rest}
            onChange={(rest: RestShow) => setLive({ rest })}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'media', label: 'Music' },
              { value: 'date', label: 'Date' },
              { value: 'none', label: 'Just Margin' }
            ]}
          />
        </SRow>
        <SRow label="Open on hover" hint="Rest the mouse on the notch to get the controls and today's next event without clicking.">
          <Switch label="Open on hover" checked={live.shelf} onChange={(shelf) => setLive({ shelf })} />
        </SRow>
        <SRow label="Remind me" hint="A Windows notification, and the notch says it too.">
          <Select ariaLabel="Remind me" value={String(live.remindMin)} onChange={(v) => setLive({ remindMin: Number(v) })} options={REMIND_OPTIONS} />
        </SRow>
        <SRow label="Week starts on">
          <Segmented
            ariaLabel="Week starts on"
            value={String(live.weekStart) as '0' | '1' | '6'}
            onChange={(v) => setLive({ weekStart: Number(v) as WeekStart })}
            options={[
              { value: '1', label: 'Monday' },
              { value: '0', label: 'Sunday' },
              { value: '6', label: 'Saturday' }
            ]}
          />
        </SRow>
      </Card>
      <Card title="Idle animations">
        {IDLE_NAMES.map((name) => {
          const on = settings.idleAnimations[name]
          return (
            <div key={name} className={`sp-idle${on ? '' : ' is-off'}`}>
              <IdlePreview face={name} off={!on} />
              <div className="sp-row__text">
                <span className="sp-row__label">{IDLE_INFO[name].label}</span>
                <span className="sp-row__hint">{IDLE_INFO[name].hint}</span>
              </div>
              <Button size="sm" variant="ghost" disabled={!on} onClick={() => window.margin.send('notch:preview', name)}>
                Preview
              </Button>
              <Switch label={IDLE_INFO[name].label} checked={on} onChange={(v) => update({ idleAnimations: { ...settings.idleAnimations, [name]: v } })} />
            </div>
          )
        })}
      </Card>
    </>
  )
}

interface ModelStatus {
  installed: boolean
  downloading: boolean
  progress: number
  doneMB?: number
  totalMB?: number
  error: string | null
}

function Voice({ settings, update }: PageProps): ReactElement {
  const [status, setStatus] = useState<ModelStatus | null>(null)
  const [voices, setVoices] = useState<{ id: string; label: string; custom: boolean }[]>([])
  const [importError, setImportError] = useState<string | null>(null)
  const v = settings.voice
  const set = (patch: Partial<VoiceSettings>): void => update({ voice: { ...v, ...patch } })

  useEffect(() => {
    void window.margin.invoke('tts:status').then(setStatus)
    void window.margin.invoke('tts:voices').then((l) => setVoices(l ?? []))
    return window.margin.on('tts:status', setStatus)
  }, [])

  const preview = (): void => void window.margin.invoke('tts:preview', { voiceId: v.voiceId, speed: v.speed })
  const importVoice = async (): Promise<void> => {
    setImportError(null)
    window.margin.send('pill:keep-open', true)
    try {
      const added = await window.margin.invoke('tts:import')
      if (!added) return
      setVoices((await window.margin.invoke('tts:voices')) ?? [])
      set({ voiceId: added.id })
    } catch (e) {
      setImportError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }
  const installed = status?.installed ?? false

  return (
    <>
      {!installed && (
        <Card title="Voice model">
          <SRow label="Supertonic 3" hint="Runs on your PC, offline and free. A one-time download of about 400 MB.">
            {status?.downloading ? (
              <span className="sp-progress">
                <span className="sp-progress__bar">
                  <span style={{ width: `${Math.round(status.progress * 100)}%` }} />
                </span>
                {status.doneMB ?? 0} / {status.totalMB ?? 383} MB
              </span>
            ) : (
              <Button variant="primary" size="sm" onClick={() => void window.margin.invoke('tts:download').then(setStatus)}>
                {status?.error ? 'Continue download' : 'Download voice'}
              </Button>
            )}
          </SRow>
          {status?.error && <p className="sp-msg is-bad">{status.error}</p>}
        </Card>
      )}
      <Card>
        <SRow label="Read answers aloud" hint="Click the notch, or ask something new, to stop.">
          <Switch label="Read answers aloud" checked={v.speak} onChange={(speak) => set({ speak })} />
        </SRow>
        <SRow label="Voice" hint="Ten built-in voices, plus any Supertonic 3 voice file you import.">
          <div className="sp-inline">
            <Select ariaLabel="Voice" value={v.voiceId} onChange={(voiceId) => set({ voiceId })} options={voices.map((x) => ({ value: x.id, label: x.custom ? `${x.label} (imported)` : x.label }))} />
            <Button size="sm" disabled={!installed} onClick={preview}>
              Try
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void importVoice()}>
              Import
            </Button>
          </div>
        </SRow>
        {importError && <p className="sp-msg is-bad">{importError}</p>}
        <SRow label="Speaking speed" hint="1.05× is the voice's natural pace.">
          <div className="sp-inline">
            <input className="sp-range" type="range" min={0.7} max={1.6} step={0.05} value={v.speed} aria-label="Speaking speed" onChange={(e) => set({ speed: Number(e.target.value) })} onMouseUp={preview} />
            <span className="sp-num">{v.speed.toFixed(2)}×</span>
          </div>
        </SRow>
        <SRow label="Show the written answer" hint="Turn off to just listen. It still appears if something goes wrong.">
          <Switch label="Show the written answer" checked={v.showNotes} onChange={(showNotes) => set({ showNotes })} />
        </SRow>
      </Card>
    </>
  )
}

function Mic({ settings, update }: PageProps): ReactElement {
  const keys = useKeyStatus()
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  useEffect(() => {
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((d) => setMics(d.filter((x) => x.kind === 'audioinput')))
      .catch(() => {})
  }, [])
  return (
    <>
      <Card>
        <SRow label="Microphone">
          <Select
            ariaLabel="Microphone"
            value={settings.micDeviceId ?? ''}
            onChange={(id) => update({ micDeviceId: id || null })}
            options={[{ value: '', label: 'System default' }, ...mics.filter((m) => m.deviceId && m.deviceId !== 'default').map((m) => ({ value: m.deviceId, label: m.label || 'Microphone' }))]}
          />
        </SRow>
        <SRow label="Language you speak">
          <Select ariaLabel="Language you speak" value={settings.language} onChange={(language) => update({ language })} options={LANGUAGES.map(([value, label]) => ({ value, label }))} />
        </SRow>
        <SRow label="Draw while talking" hint="While holding Ctrl+Alt, drag with the mouse to circle what you mean.">
          <Switch label="Draw while talking" checked={settings.inkWhileTalking} onChange={(inkWhileTalking) => update({ inkWhileTalking })} />
        </SRow>
      </Card>
      <Card title="Speech to text">
        <KeyRow name="deepgram" label="Deepgram key" hint="Turns your voice into text while you hold Ctrl+Alt. Optional." saved={keys.deepgram} />
      </Card>
    </>
  )
}

function Shortcuts({ settings, update }: PageProps): ReactElement {
  const [live, setLive] = useState<{ accelerator: string; ok: boolean } | null>(null)
  const chosen = settings.hotkeys.live
  useEffect(() => {
    void window.margin.invoke('live:shortcut').then(setLive)
  }, [chosen])
  const taken = live !== null && live.accelerator === chosen && !live.ok
  return (
    <Card>
      <SRow
        label="Live mode"
        hint={taken ? 'Another app already uses this shortcut. Pick a different one, or start live mode from the notch menu.' : 'Press once and just talk. Margin answers, points, and does things while you speak. Press again to end it.'}
      >
        <Select ariaLabel="Live mode shortcut" value={chosen} onChange={(k) => update({ hotkeys: { ...settings.hotkeys, live: k } })} options={LIVE_HOTKEYS.map((k) => ({ value: k as string, label: k.replace('Control', 'Ctrl').split('+').join(' + ') }))} />
      </SRow>
      <SRow label="Talk" hint="Hold the left Ctrl and left Alt keys, speak, then let go. AltGr still types as usual.">
        <Keys keys={['Hold', 'Ctrl', 'Alt']} />
      </SRow>
      <SRow label="Type a question">
        <Keys keys={['Ctrl', 'Alt', 'X']} />
      </SRow>
      <SRow label="Close the menu or Settings">
        <Keys keys={['Esc']} />
      </SRow>
      <SRow label="Take back the mouse and keyboard from an agent">
        <Keys keys={['Esc', 'Esc']} />
      </SRow>
    </Card>
  )
}

const EFFORT = (secs: [number, number, number]) => [
  { value: 'none' as const, label: 'Fastest', hint: 'No thinking' },
  { value: 'low' as const, label: 'Low', hint: `Thinks up to ${secs[0]} s` },
  { value: 'high' as const, label: 'High', hint: `Thinks up to ${secs[1]} s` },
  { value: 'max' as const, label: 'Max', hint: `Thinks up to ${secs[2]} s` }
]

function Ai({ settings, update }: PageProps): ReactElement {
  const keys = useKeyStatus()
  return (
    <>
      <Card>
        <KeyRow name="deepseek" label="DeepSeek key" hint="Powers drawing, explaining, agents and web search. Stored encrypted with Windows." saved={keys.deepseek} />
      </Card>
      <Card title="Models">
        <SRow label="Drawing and explaining">
          <Select ariaLabel="Drawing and explaining model" value={settings.drawModel} onChange={(drawModel) => update({ drawModel })} options={MODEL_OPTIONS} />
        </SRow>
        <SRow label="Agents">
          <Select ariaLabel="Agent model" value={settings.agentModel} onChange={(agentModel) => update({ agentModel })} options={MODEL_OPTIONS} />
        </SRow>
      </Card>
      <Card title="Thinking effort">
        <SRow label="Drawing" hint="Thinking is capped, so a sketch always starts in time.">
          <Select ariaLabel="Drawing effort" value={settings.drawEffort} onChange={(drawEffort) => update({ drawEffort })} options={EFFORT([8, 16, 35])} />
        </SRow>
        <SRow label="Explaining">
          <Select ariaLabel="Explaining effort" value={settings.explainEffort} onChange={(explainEffort) => update({ explainEffort })} options={EFFORT([5, 10, 22])} />
        </SRow>
        <SRow label="Agents" hint="More thinking is slower but better at long tasks.">
          <Select
            ariaLabel="Agent thinking"
            value={settings.agentEffort}
            onChange={(agentEffort) => update({ agentEffort })}
            options={[
              { value: 'none', label: 'Off' },
              { value: 'low', label: 'Low' },
              { value: 'high', label: 'High' },
              { value: 'max', label: 'Max' }
            ]}
          />
        </SRow>
      </Card>
    </>
  )
}

function Agents({ settings, update }: PageProps): ReactElement {
  return (
    <>
      <Card>
        <SRow label="Do it for me" hint="Auto: Margin decides when a request needs it to act. Always: every request goes to an agent. Never: it only explains and points.">
          <Segmented
            ariaLabel="Do it for me"
            value={settings.agentMode}
            onChange={(agentMode) => update({ agentMode })}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'on', label: 'Always' },
              { value: 'off', label: 'Never' }
            ]}
          />
        </SRow>
        <SRow label="Ask before">
          <Select
            ariaLabel="Ask before"
            value={settings.approval}
            onChange={(approval) => update({ approval })}
            options={[
              { value: 'strict', label: 'Anything that changes something' },
              { value: 'balanced', label: 'Sensitive actions only' },
              { value: 'relaxed', label: 'Almost nothing' }
            ]}
          />
        </SRow>
        <SRow label="Agents at once" hint="Only one controls the mouse and keyboard at a time.">
          <Select ariaLabel="Agents at once" value={String(settings.maxAgents)} onChange={(n) => update({ maxAgents: Number(n) })} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))} />
        </SRow>
      </Card>
      <Card title="Always asks first">
        <SRow label="Under every setting" hint="Deleting or moving files, installing software, registry and system changes, passwords, sending messages, and payments." />
      </Card>
    </>
  )
}

function History(): ReactElement {
  const [cleared, setCleared] = useState(false)
  const [clears, setClears] = useState(0)
  return (
    <>
      <section className="sp-card">
        <h3 className="sp-card__title">Your questions</h3>
        <HistoryList cleared={clears} />
      </section>
      <Card title="Privacy">
        <SRow
          label="What Margin sends"
          hint="Margin only looks at your screen when you call it, or when an agent you started needs a fresh look. The screenshot, the active window's name and its visible buttons go to DeepSeek with your question. Your voice goes to Deepgram only while you hold Ctrl+Alt, or while live mode is on. In live mode Margin also looks at your screen each time you speak, and sends the names it finds there (people, chats, apps) to Deepgram so it hears them right. Screenshots and sound are never saved."
        />
        <SRow label="Clear history" hint="Removes every saved question, answer and sketch.">
          <Button size="sm" variant="danger" disabled={cleared} onClick={() => void window.margin.invoke(IPC.historyClear).then(() => {
            setCleared(true)
            setClears((n) => n + 1)
          })}>
            {cleared ? 'Cleared' : 'Clear'}
          </Button>
        </SRow>
      </Card>
    </>
  )
}

type UpdateStatus =
  | { status: 'update'; version: string; url: string; checkedAt: number }
  | { status: 'current'; version: string; checkedAt: number }
  | { status: 'needs-token' | 'error'; message: string; checkedAt: number }

function About({ settings, update }: PageProps): ReactElement {
  const keys = useKeyStatus()
  const [current, setCurrent] = useState('')
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void window.margin.invoke('updates:status').then((r) => {
      setCurrent(r?.current ?? '')
      setStatus(r?.last ?? null)
    })
    return window.margin.on('updates:status', setStatus)
  }, [])
  const when = status ? new Date(status.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
  const line = !status
    ? 'Not checked yet.'
    : status.status === 'update'
      ? `Margin ${status.version} is available (checked ${when}).`
      : status.status === 'current'
        ? `You're up to date (checked ${when}).`
        : `${status.message} (checked ${when})`
  return (
    <>
      <Card>
        <SRow label={`Margin ${current}`} hint={line}>
          <div className="sp-inline">
            {status?.status === 'update' && (
              <Button size="sm" variant="primary" onClick={() => window.margin.send('updates:open', status.url)}>
                Get {status.version}
              </Button>
            )}
            <Button
              size="sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setStatus(await window.margin.invoke('updates:check'))
                setBusy(false)
              }}
            >
              {busy ? 'Checking…' : 'Check now'}
            </Button>
          </div>
        </SRow>
        <SRow label="Tell me when a new version is out" hint="Checks GitHub every few hours. Never uses your DeepSeek tokens.">
          <Switch label="Update notifications" checked={settings.checkForUpdates} onChange={(checkForUpdates) => update({ checkForUpdates })} />
        </SRow>
      </Card>
      <Card title="GitHub">
        <KeyRow name="github" label="GitHub token" hint="Only needed while the Margin repo is private: a token with read access to Lotfi-2007/margin." saved={keys.github} />
      </Card>
    </>
  )
}

export function Page({ section, ...p }: PageProps & { section: SectionId }): ReactElement {
  switch (section) {
    case 'general':
      return <General {...p} />
    case 'appearance':
      return <Appearance {...p} />
    case 'notch':
      return <Notch {...p} />
    case 'voice':
      return <Voice {...p} />
    case 'mic':
      return <Mic {...p} />
    case 'shortcuts':
      return <Shortcuts {...p} />
    case 'ai':
      return <Ai {...p} />
    case 'agents':
      return <Agents {...p} />
    case 'skills':
      return <SkillsPage />
    case 'history':
      return <History />
    case 'usage':
      return <UsagePage />
    case 'about':
      return <About {...p} />
  }
}

export function useScheme(settings: Settings | null): 'light' | 'dark' {
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const on = (e: MediaQueryListEvent): void => setSystemDark(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return resolveScheme(settings?.colorScheme ?? 'system', systemDark)
}

