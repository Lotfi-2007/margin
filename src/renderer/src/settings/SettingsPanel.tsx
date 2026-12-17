import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { useSettings } from '../manager/controls'
import { IconButton } from '../ui'
import { Page, useScheme } from './pages'
import { GROUPS, SECTIONS, searchSettings, type SectionId } from './sections'
import '../manager/manager.css'
import './settings.css'

/**
 * Margin's Settings: a searchable sidebar of sections and the chosen page. The same panel is grown out of the notch
 * (`variant="notch"`) or fills the Settings window (`variant="window"`); both follow the light or dark theme.
 */
export function SettingsPanel({
  variant,
  section,
  onSection,
  onClose
}: {
  variant: 'notch' | 'window'
  section: SectionId
  onSection: (s: SectionId) => void
  onClose?: () => void
}): ReactElement {
  const [settings, update] = useSettings()
  const scheme = useScheme(settings)
  const [query, setQuery] = useState('')
  const results = searchSettings(query)

  // The selection highlight slides between sidebar items.
  const nav = useRef<HTMLElement>(null)
  const [mark, setMark] = useState<{ y: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>(`[data-section="${section}"]`)
    if (el) setMark({ y: el.offsetTop, h: el.offsetHeight })
  }, [section, query])

  // Scroll the page back to the top when switching sections. Block body on purpose: Chromium's scrollTo returns a
  // Promise, and an effect that returns it makes React call the Promise as a cleanup and tear down the whole window.
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    body.current?.scrollTo({ top: 0 })
  }, [section])

  const go = (s: SectionId): void => {
    setQuery('')
    onSection(s)
  }

  return (
    <div className={`sp sp--${variant}${variant === 'notch' && scheme === 'dark' ? ' m-dark' : ''}`}>
      <nav className="sp-nav" ref={nav} aria-label="Settings sections">
        <label className="sp-search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input value={query} placeholder="Search settings" aria-label="Search settings" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && results[0] && go(results[0].section)} />
        </label>
        {query ? (
          <div className="sp-results" role="listbox" aria-label="Search results">
            {results.length === 0 && <p className="sp-results__empty">Nothing matches “{query}”.</p>}
            {results.map((r, i) => (
              <button key={i} type="button" role="option" aria-selected={false} className="sp-result" onClick={() => go(r.section)}>
                <span>{r.label}</span>
                <span className="sp-result__where">{SECTIONS[r.section].label}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="sp-groups">
            {mark && <span className="sp-mark" aria-hidden="true" style={{ transform: `translateY(${mark.y}px)`, height: mark.h }} />}
            {GROUPS.map((g, gi) => (
              <div key={gi} className="sp-group">
                {g.name && <span className="sp-group__name">{g.name}</span>}
                {g.items.map((id) => (
                  <button key={id} type="button" data-section={id} aria-current={id === section ? 'page' : undefined} className={`sp-item${id === section ? ' is-current' : ''}`} onClick={() => go(id)}>
                    {SECTIONS[id].label}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        <span className="sp-version">Margin</span>
      </nav>

      <section className="sp-main">
        <header className="sp-head">
          <div className="sp-head__text">
            <h2>{SECTIONS[section].label}</h2>
            <p>{SECTIONS[section].desc}</p>
          </div>
          {onClose && <IconButton icon="close" label="Close settings" shortcut="Esc" variant="filled" onClick={onClose} />}
        </header>
        <div className="sp-body" ref={body}>
          {settings ? (
            <div key={section} className="sp-page">
              <Page section={section} settings={settings} update={update} scheme={scheme} />
            </div>
          ) : (
            <div className="sp-loading" aria-label="Loading settings" />
          )}
        </div>
      </section>
    </div>
  )
}
