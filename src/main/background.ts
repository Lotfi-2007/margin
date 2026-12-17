import { app, Notification } from 'electron'
import { getSettings } from './services'
import { notify } from './notify'

/** When the main window closes: quit, or keep running in the tray (telling the user once). */
export function handleManagerClosed(): void {
  const store = getSettings()
  const s = store.get()
  if (!s.runInBackground) {
    app.quit()
    return
  }
  if (!s.backgroundTipShown && Notification.isSupported()) {
    notify({
      title: 'Margin is still running',
      body: 'Hold Ctrl+Alt to talk, or find Margin in the tray by the clock. To quit when you close it, turn off "Keep running in the background" in Settings.'
    })
    store.update({ backgroundTipShown: true })
  }
}
