import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { IPC } from '@shared/ipc'
import type { KeyName } from '@shared/settings'
import { Badge, Button, Input } from '../ui'

/** A titled group of setting rows. */
export function Card({ title, children }: { title?: string; children: ReactNode }): ReactElement {
  return (
    <section className="sp-card">
      {title && <h3 className="sp-card__title">{title}</h3>}
      <div className="sp-card__body">{children}</div>
    </section>
  )
}

/** One setting: a label and a one-line explanation on the left, its control on the right. */
export function SRow({ label, hint, children, stack }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; stack?: boolean }): ReactElement {
  return (
    <div className={`sp-row${stack ? ' is-stacked' : ''}`}>
      <div className="sp-row__text">
        <span className="sp-row__label">{label}</span>
        {hint && <span className="sp-row__hint">{hint}</span>}
      </div>
      {children !== undefined && <div className="sp-row__control">{children}</div>}
    </div>
  )
}

const PLACEHOLDERS: Record<KeyName, string> = {
  deepseek: 'sk-…',
  deepgram: 'Paste your Deepgram key',
  github: 'github_pat_…'
}

/** Paste, test and save an API key. A saved key is never shown again. */
export function KeyRow({ name, label, hint, saved }: { name: KeyName; label: string; hint?: string; saved: boolean }): ReactElement {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [editing, setEditing] = useState(!saved)
  // Key status loads after the first render: once a key turns out to be saved, close the field instead of
  // leaving it open as if the user had asked to replace the key.
  const wasSaved = useRef(saved)
  useEffect(() => {
    if (saved && !wasSaved.current) setEditing(false)
    wasSaved.current = saved
  }, [saved])

  async function test(): Promise<boolean> {
    setBusy(true)
    const r = await window.margin.invoke(IPC.keysTest, { name, value })
    setBusy(false)
    setMsg({ ok: r.ok, text: r.message })
    return r.ok
  }
  async function save(): Promise<void> {
    if (!(await test())) return
    try {
      await window.margin.invoke(IPC.keysSet, { name, value })
      setValue('')
      setEditing(false)
      setMsg({ ok: true, text: 'Saved. The key is stored encrypted on this PC.' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Could not save.' })
    }
  }

  return (
    <div className="sp-row is-stacked">
      <div className="sp-row__head">
        <div className="sp-row__text">
          <span className="sp-row__label">{label}</span>
          {hint && <span className="sp-row__hint">{hint}</span>}
        </div>
        <div className="sp-row__control">
          <Badge tone={saved ? 'success' : 'neutral'}>{saved ? 'Saved' : 'Not set'}</Badge>
          {saved && !editing && (
            <Button size="sm" onClick={() => setEditing(true)}>
              Replace
            </Button>
          )}
          {saved && !editing && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void test()}>
              Test
            </Button>
          )}
        </div>
      </div>
      {editing && (
        <div className="sp-key">
          <Input
            type="password"
            mono
            aria-label={label}
            placeholder={PLACEHOLDERS[name]}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && value && void save()}
            spellCheck={false}
            autoComplete="off"
          />
          <Button variant="primary" disabled={busy || !value} onClick={() => void save()}>
            {busy ? 'Testing…' : 'Test and save'}
          </Button>
          {saved && (
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          )}
        </div>
      )}
      {msg && <p className={`sp-msg ${msg.ok ? 'is-ok' : 'is-bad'}`}>{msg.text}</p>}
    </div>
  )
}

/** Keyboard keys shown as chips. */
export function Keys({ keys }: { keys: string[] }): ReactElement {
  return (
    <span className="sp-keys">
      {keys.map((k, i) => (
        <kbd key={i}>{k}</kbd>
      ))}
    </span>
  )
}
