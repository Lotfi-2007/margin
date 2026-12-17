import { useEffect, useState, type ReactElement } from 'react'
import { useTheme } from '../theme/useTheme'
import { useSettings } from './controls'
import { Onboarding } from './Onboarding'
import { SettingsPanel } from '../settings/SettingsPanel'
import { toSection, type SectionId } from '../settings/sections'
import './manager.css'

/** The Settings window (used when "Menu and Settings" is Separate), and the first-run tour. */
export function Manager({ initialTab }: { initialTab: string }): ReactElement {
  useTheme()
  const [settings, update] = useSettings()
  const [tour, setTour] = useState(initialTab === 'onboarding')
  const [section, setSection] = useState<SectionId>(toSection(initialTab === 'settings' ? 'general' : initialTab))

  useEffect(
    () =>
      window.margin.on('manager:tab', (t: string) => {
        if (t === 'onboarding') return setTour(true)
        setTour(false)
        setSection(toSection(t === 'settings' ? 'general' : t))
      }),
    []
  )

  if (tour) {
    if (!settings) return <div className="mgr" />
    return <Onboarding settings={settings} update={update} onDone={() => setTour(false)} />
  }
  return (
    <div className="mgr-window">
      <SettingsPanel variant="window" section={section} onSection={setSection} />
    </div>
  )
}
