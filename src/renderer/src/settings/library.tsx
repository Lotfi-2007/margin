import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { IPC } from '@shared/ipc'
import { ICONS, resolveIcon } from '@shared/scene/iconSet'
import { Badge, Button, IconButton, Input, Segmented, Switch, Toast } from '../ui'
import './library.css'

// ---------------------------------------------------------------------------------------------- shared bits

/** A hand-drawn icon from Margin's sketch library, picked from the words given (falls back to a lightbulb). */
function Doodle({ words, size = 22 }: { words: string[]; size?: number }): ReactElement {
  let key: string | null = null
  for (const w of words) {
    for (const part of w.toLowerCase().split(/[^a-z0-9]+/)) {
      if (part.length < 3) continue
      key = resolveIcon(part)
      if (key) break
    }
    if (key) break
  }
  const paths = ICONS[key ?? 'lightbulb'] ?? []
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  )
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }): ReactElement {
  return (
    <label className="lb-search">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4.5 4.5" />
      </svg>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && (
        <button type="button" className="lb-search__clear" aria-label="Clear search" onClick={() => onChange('')}>
          ×
        </button>
      )}
    </label>
  )
}

function Empty({ words, title, children }: { words: string[]; title: string; children?: ReactNode }): ReactElement {
  return (
    <div className="lb-empty">
      <span className="lb-empty__art">
        <Doodle words={words} size={34} />
      </span>
      <span className="lb-empty__title">{title}</span>
      {children}
    </div>
  )
}

type Msg = { ok: boolean; text: string } | null

function Notice({ msg, onDismiss }: { msg: Msg; onDismiss: () => void }): ReactElement | null {
  if (!msg) return null
  return (
    <div className="lb-notice">
      <Toast tone={msg.ok ? 'success' : 'error'} onDismiss={onDismiss}>
        {msg.text}
      </Toast>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------- Skills

interface Skill {
  name: string
  description: string
  enabled: boolean
  source: 'built-in' | 'imported' | 'created'
  files: string[]
}
interface Preview {
  name: string
  description: string
  files: { path: string; size: number }[]
  clash: boolean
}

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const SOURCE: Record<Skill['source'], { label: string; tone: 'neutral' | 'info' | 'accent' }> = {
  'built-in': { label: 'Built-in', tone: 'neutral' },
  imported: { label: 'Imported', tone: 'info' },
  created: { label: 'Yours', tone: 'accent' }
}

function fmtSize(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`
}

export function SkillsPage(): ReactElement {
  const [skills, setSkills] = useState<Skill[] | null>(null)
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [onClash, setOnClash] = useState<'replace' | 'keep-both'>('keep-both')
  const [viewing, setViewing] = useState<(Skill & { skillMd: string }) | null>(null)
  const [creating, setCreating] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const [msg, setMsg] = useState<Msg>(null)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')

  const refresh = (): void => void window.margin.invoke(IPC.skillsList).then((s: Skill[]) => setSkills(s ?? []))
  useEffect(refresh, [])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = skills ?? []
    return q ? all.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(q)) : all
  }, [skills, query])

  async function startImport(): Promise<void> {
    setMsg(null)
    const r = await window.margin.invoke(IPC.skillsInspectZip)
    if (r?.canceled) return
    if (r?.error) setMsg({ ok: false, text: r.error })
    else {
      setCreating(false)
      setOnClash('keep-both')
      setPreview(r)
    }
  }
  async function install(): Promise<void> {
    const r = await window.margin.invoke(IPC.skillsInstall, preview?.clash ? onClash : 'replace')
    setPreview(null)
    if (r?.error) setMsg({ ok: false, text: r.error })
    else {
      setMsg({ ok: true, text: `Installed “${r.name}”.` })
      refresh()
    }
  }
  async function exportSkill(name: string): Promise<void> {
    const r = await window.margin.invoke(IPC.skillsExport, name)
    if (r?.error) setMsg({ ok: false, text: r.error })
    else if (r?.path) setMsg({ ok: true, text: `Exported to ${r.path}` })
  }
  async function view(name: string): Promise<void> {
    const r = await window.margin.invoke(IPC.skillsGet, name)
    if (r?.error) setMsg({ ok: false, text: r.error })
    else setViewing(r)
  }
  async function create(): Promise<void> {
    const r = await window.margin.invoke(IPC.skillsCreate, { name: newName, description: newDesc })
    if (r?.error) setMsg({ ok: false, text: r.error })
    else {
      setCreating(false)
      setNewName('')
      setNewDesc('')
      setMsg({ ok: true, text: `Created “${r.name}”. Edit its SKILL.md to teach it.` })
      refresh()
    }
  }
  function remove(name: string): void {
    setConfirmDelete(null)
    setViewing(null)
    // Let the row fold away before the list changes under it.
    setLeaving(name)
    setTimeout(() => {
      void window.margin.invoke(IPC.skillsRemove, name).then((s: Skill[]) => {
        setSkills(s ?? [])
        setLeaving(null)
      })
    }, 240)
  }
  const toggle = (s: Skill, v: boolean): void => {
    setSkills((all) => all?.map((x) => (x.name === s.name ? { ...x, enabled: v } : x)) ?? null)
    void window.margin.invoke(IPC.skillsToggle, { name: s.name, enabled: v }).then((r: Skill[]) => r && setSkills(r))
  }

  if (viewing) {
    const src = SOURCE[viewing.source] ?? SOURCE.imported
    return (
      <div className="lb lb-detail" key={`view-${viewing.name}`}>
        <Notice msg={msg} onDismiss={() => setMsg(null)} />
        <button type="button" className="lb-back" onClick={() => setViewing(null)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
          All skills
        </button>
        <div className="lb-detail__head">
          <span className="lb-tile is-lg">
            <Doodle words={[viewing.name, viewing.description]} size={28} />
          </span>
          <div className="lb-detail__title">
            <h3>{viewing.name}</h3>
            <p>{viewing.description}</p>
            <div className="lb-meta">
              <Badge tone={src.tone} dot={false}>
                {src.label}
              </Badge>
              <span>
                {viewing.files.length} file{viewing.files.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>
          <div className="lb-detail__actions">
            <Button size="sm" icon="export" onClick={() => void exportSkill(viewing.name)}>
              Export
            </Button>
            {confirmDelete === viewing.name ? (
              <Button size="sm" variant="danger" onClick={() => remove(viewing.name)}>
                Yes, delete
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(viewing.name)}>
                Delete
              </Button>
            )}
          </div>
        </div>
        {viewing.files.length > 1 && (
          <div className="lb-files">
            {viewing.files.map((f) => (
              <span key={f} className="lb-file">
                {f}
              </span>
            ))}
          </div>
        )}
        <div className="lb-md">
          <div className="lb-md__bar">SKILL.md</div>
          {/* The name and description are shown above, so the front matter is left out. */}
          <pre>{viewing.skillMd.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, '')}</pre>
        </div>
      </div>
    )
  }

  return (
    <div className="lb">
      <Notice msg={msg} onDismiss={() => setMsg(null)} />
      <p className="lb-lead">
        Skills use the same format as Claude skills, so a skill .zip made for Claude works here too. Switch one off to keep
        it without Margin using it.
      </p>
      <div className="lb-toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder="Search skills" />
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setPreview(null)
            setCreating((c) => !c)
          }}
        >
          New skill
        </Button>
        <Button size="sm" variant="primary" icon="attach" onClick={() => void startImport()}>
          Import .zip
        </Button>
      </div>

      {creating && (
        <div className="lb-sheet">
          <div className="lb-sheet__title">New skill</div>
          <Input
            label="Name"
            hint={newName && !NAME_RE.test(newName) ? undefined : 'Lowercase letters, numbers and hyphens.'}
            error={newName && !NAME_RE.test(newName) ? 'Use lowercase letters, numbers and hyphens, starting with a letter or number.' : undefined}
            placeholder="weekly-report"
            value={newName}
            autoFocus
            onChange={(e) => setNewName(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
          />
          <label className="lb-field">
            <span className="lb-field__label">When should Margin use it?</span>
            <textarea
              className="m-input lb-textarea"
              rows={2}
              placeholder="Format my weekly report the way my team likes."
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
            />
          </label>
          <div className="lb-sheet__actions">
            <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" disabled={!NAME_RE.test(newName) || !newDesc.trim()} onClick={() => void create()}>
              Create skill
            </Button>
          </div>
        </div>
      )}

      {preview && (
        <div className="lb-sheet">
          <div className="lb-sheet__head">
            <span className="lb-tile">
              <Doodle words={[preview.name, preview.description]} />
            </span>
            <div className="lb-sheet__text">
              <div className="lb-sheet__title">Install “{preview.name}”?</div>
              <div className="lb-sheet__desc">{preview.description}</div>
            </div>
          </div>
          <div className="lb-files">
            {preview.files.map((f) => (
              <span key={f.path} className="lb-file">
                {f.path}
                <em>{fmtSize(f.size)}</em>
              </span>
            ))}
          </div>
          <div className="lb-safe">
            <Doodle words={['shield']} size={16} />
            Nothing inside a skill runs when you install it. If Margin runs a script later, it asks first.
          </div>
          {preview.clash && (
            <div className="lb-clash">
              <span>You already have a skill called “{preview.name}”.</span>
              <Segmented
                size="sm"
                ariaLabel="When the name is taken"
                value={onClash}
                onChange={setOnClash}
                options={[
                  { value: 'keep-both', label: 'Keep both' },
                  { value: 'replace', label: 'Replace it' }
                ]}
              />
            </div>
          )}
          <div className="lb-sheet__actions">
            <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={() => void install()}>
              {preview.clash && onClash === 'replace' ? 'Replace' : 'Install'}
            </Button>
          </div>
        </div>
      )}

      {skills === null ? (
        <div className="lb-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="lb-skel" />
          ))}
        </div>
      ) : skills.length === 0 && !preview && !creating ? (
        <Empty words={['puzzle']} title="No skills yet">
          <span className="lb-empty__text">Import a skill .zip, or make one and teach it in plain words.</span>
        </Empty>
      ) : shown.length === 0 && query ? (
        <Empty words={['search']} title={`No skills match “${query}”`} />
      ) : (
        <div className="lb-list">
          {shown.map((s, i) => {
            const src = SOURCE[s.source] ?? SOURCE.imported
            return (
              <div
                key={s.name}
                className={`lb-skill${s.enabled ? '' : ' is-off'}${leaving === s.name ? ' is-leaving' : ''}`}
                style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}
              >
                <button type="button" className="lb-skill__main" onClick={() => void view(s.name)} title={`Open ${s.name}`}>
                  <span className="lb-tile">
                    <Doodle words={[s.name, s.description]} />
                  </span>
                  <span className="lb-skill__text">
                    <span className="lb-skill__name">
                      {s.name}
                      <Badge tone={src.tone} dot={false}>
                        {src.label}
                      </Badge>
                    </span>
                    <span className="lb-skill__desc">{s.description}</span>
                  </span>
                </button>
                {confirmDelete === s.name ? (
                  <span className="lb-confirm">
                    <span>Delete?</span>
                    <Button size="sm" variant="danger" onClick={() => remove(s.name)}>
                      Delete
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                      Keep
                    </Button>
                  </span>
                ) : (
                  <span className="lb-skill__tools">
                    <IconButton icon="export" label="Export as .zip" size="sm" onClick={() => void exportSkill(s.name)} />
                    <button type="button" className="lb-del" aria-label={`Delete ${s.name}`} title="Delete" onClick={() => setConfirmDelete(s.name)}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />
                      </svg>
                    </button>
                  </span>
                )}
                <Switch checked={s.enabled} onChange={(v) => toggle(s, v)} label={`Use ${s.name}`} />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------- History

interface Summary {
  id: string
  createdAt: number
  title: string
  turns: number
}

const DAY = 86400e3
function dayGroup(ts: number, now = Date.now()): string {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const t = start.getTime()
  if (ts >= t) return 'Today'
  if (ts >= t - DAY) return 'Yesterday'
  if (ts >= t - 6 * DAY) return 'This week'
  if (ts >= t - 29 * DAY) return 'This month'
  return 'Older'
}
function when(ts: number): string {
  const d = new Date(ts)
  const today = d.toDateString() === new Date().toDateString()
  return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
}

/** Past questions grouped by day, searchable, each one a click away from its sketch. */
export function HistoryList({ cleared }: { cleared: number }): ReactElement {
  const [items, setItems] = useState<Summary[] | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    void window.margin.invoke(IPC.historyList, 200).then((r: Summary[]) => setItems(r ?? []))
  }, [cleared])

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (items ?? []).filter((c) => !q || (c.title || 'Untitled').toLowerCase().includes(q))
    const out: { name: string; items: Summary[] }[] = []
    for (const c of list) {
      const g = dayGroup(c.createdAt)
      const last = out[out.length - 1]
      if (last?.name === g) last.items.push(c)
      else out.push({ name: g, items: [c] })
    }
    return out
  }, [items, query])

  if (items === null) {
    return (
      <div className="lb-list">
        {[0, 1, 2].map((i) => (
          <div key={i} className="lb-skel is-short" />
        ))}
      </div>
    )
  }
  if (items.length === 0) {
    return (
      <Empty words={['clock']} title="Nothing here yet">
        <span className="lb-empty__text">Hold Ctrl+Alt and ask Margin something. Your questions and sketches show up here.</span>
      </Empty>
    )
  }
  let n = 0
  return (
    <div className="lb">
      <div className="lb-toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder="Search history" />
        <span className="lb-count">
          {items.length} {items.length === 1 ? 'question' : 'questions'}
        </span>
      </div>
      {groups.length === 0 ? (
        <Empty words={['search']} title={`Nothing matches “${query}”`} />
      ) : (
        groups.map((g) => (
          <section key={g.name} className="lb-day">
            <h4 className="lb-day__name">{g.name}</h4>
            <div className="lb-list is-tight">
              {g.items.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="lb-hist"
                  style={{ animationDelay: `${Math.min(n++, 10) * 30}ms` }}
                  onClick={() => void window.margin.invoke(IPC.historyOpen, c.id)}
                >
                  <span className="lb-tile is-sm">
                    <Doodle words={[c.title]} size={17} />
                  </span>
                  <span className="lb-hist__title">{c.title || 'Untitled'}</span>
                  <span className="lb-hist__meta">
                    {c.turns > 1 && <span className="lb-hist__turns">{c.turns} answers</span>}
                    {when(c.createdAt)}
                  </span>
                  <span className="lb-hist__open">
                    Open
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  )
}
