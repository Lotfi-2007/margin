import { getSettings } from './services'
import { expandPill } from './pill'
import { getPillWindow, openManager, type ManagerTab } from './windows'

/**
 * Opens Settings at a section. With "Menu and Settings: Part of the notch" the notch grows into the Settings panel;
 * otherwise it opens the Settings window. Onboarding always gets its own window.
 */
export function openSettings(section: ManagerTab = 'general'): void {
  if (section !== 'onboarding' && getSettings().get().menuLayout === 'notch') {
    expandPill(true)
    getPillWindow()?.webContents.send('pill:panel', { panel: 'settings', section })
    return
  }
  openManager(section)
}
