import { useState, type ReactElement } from 'react'
import type { AccentName, ColorScheme } from '@shared/chrome'
import { AccentPicker, AskField, Badge, Button, Checkbox, Chip, IconButton, Input, Segmented, Select, Switch, Toast, WindowShell, type Attachment } from '../ui'

/** Dev-only gallery of the UI kit (route #/dev-ui?scheme=dark&accent=ochre), used for screenshots. */
export function DevUI(): ReactElement {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const [scheme, setScheme] = useState<ColorScheme>((params.get('scheme') as ColorScheme) ?? 'light')
  const [accent, setAccent] = useState<AccentName>((params.get('accent') as AccentName) ?? 'terracotta')
  const [model, setModel] = useState<'flash' | 'pro'>('flash')
  const [bg, setBg] = useState(true)
  const [allow, setAllow] = useState(true)
  const [mode, setMode] = useState<'2d' | '3d'>('2d')
  const [pinned, setPinned] = useState(false)
  const [ask, setAsk] = useState('')
  const [agent, setAgent] = useState(false)
  const [files, setFiles] = useState<Attachment[]>([{ id: '1', name: 'wiring-diagram.png' }])

  const resolved = scheme === 'dark' ? 'dark' : 'light'
  document.documentElement.dataset.scheme = resolved
  document.documentElement.dataset.accent = accent

  return (
    <div style={{ minHeight: '100vh', boxSizing: 'border-box', padding: 32, background: 'var(--m-bg)', color: 'var(--m-text)', font: 'var(--m-text-body)', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 32 }}>
      <div style={{ height: 420 }}>
        <WindowShell
          title="Bike drivetrain"
          surface="paper"
          toolbar={
            <>
              <Segmented size="sm" ariaLabel="View" value={mode} onChange={setMode} options={[{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }]} />
              <IconButton icon={pinned ? 'pinned' : 'pin'} label={pinned ? 'Unpin' : 'Pin window'} aria-pressed={pinned} onClick={() => setPinned(!pinned)} />
              <IconButton icon="export" label="Export drawing" />
            </>
          }
          footer={
            <AskField
              value={ask}
              onChange={setAsk}
              onSubmit={() => setAsk('')}
              placeholder="Ask a follow-up"
              onAttach={(f) => setFiles((x) => [...x, ...f.map((file, i) => ({ id: `${Date.now()}-${i}`, name: file.name }))])}
              attachments={files}
              onRemoveAttachment={(id) => setFiles((x) => x.filter((a) => a.id !== id))}
              agent={{ on: agent, onToggle: () => setAgent(!agent) }}
            />
          }
        >
          <div style={{ padding: 20, display: 'flex', flexWrap: 'wrap', gap: 8, alignContent: 'flex-end', height: '100%', boxSizing: 'border-box' }}>
            <Chip>Animate the chain</Chip>
            <Chip>Show gear shifting</Chip>
            <Chip>Why do bigger cogs feel easier?</Chip>
          </div>
        </WindowShell>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 24, background: 'var(--m-surface)', border: '1px solid var(--m-border)', borderRadius: 'var(--m-radius-lg)', padding: 24 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Segmented ariaLabel="Color scheme" value={scheme} onChange={setScheme} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          <AccentPicker value={accent} onChange={setAccent} scheme={resolved} />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button variant="primary">Save key</Button>
          <Button>Test</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger">Deny</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm">Small</Button>
          <Button variant="primary" size="lg">Get started</Button>
          <Button icon="export">Import skill</Button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}>
          <Input label="DeepSeek key" mono defaultValue="sk-••••••••3f2a" hint="Stored encrypted on this PC." />
          <Input label="Deepgram key" mono defaultValue="not-a-key" error="That key was rejected. Check it and try again." />
          <Select
            label="Drawing and explaining"
            value={model}
            onChange={setModel}
            options={[
              { value: 'flash', label: 'DeepSeek Flash', hint: 'Fastest, can see your screen' },
              { value: 'pro', label: 'DeepSeek V4 Pro', hint: 'Slower, more careful' }
            ]}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, justifyContent: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Keep running in the background</span>
              <Switch label="Keep running in the background" checked={bg} onChange={setBg} />
            </div>
            <Checkbox checked={allow} onChange={setAllow}>
              Allow this kind of action for the task
            </Checkbox>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Badge tone="accent">Listening</Badge>
          <Badge tone="info">Working</Badge>
          <Badge tone="warning">Needs your OK</Badge>
          <Badge tone="success">Done</Badge>
          <Badge tone="danger">Error</Badge>
        </div>
        <Toast tone="success" action={<Button size="sm" variant="primary">Restart</Button>} onDismiss={() => {}}>
          Margin 1.0.0 is ready
        </Toast>
      </div>
    </div>
  )
}
