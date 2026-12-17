import { isPaused } from './pause'
import { applyAppIcon } from './appIcon'
import { app, ipcMain, screen } from 'electron'
import { IPC } from '@shared/ipc'
import { broadcast, createPillWindow, getOverlayWindow, getOverlayWindows, onManagerClosed, openManager } from './windows'
import { registerSpeakerIpc, registerVoiceModelIpc, warmUpVoice } from './voice/tts/speaker'
import { applyLoginItem, registerSettingsIpc } from './ipc/settingsIpc'
import { getHelper, getSettings, getSkills } from './services'
import { registerPillIpc, setPill } from './pill'
import { onTalkCancel, onTalkStart, onTalkStop, openAskBar, registerConductorIpc } from './conductor'
import { registerShortcuts } from './input/shortcuts'
import { cancelVoice, registerVoiceIpc, startVoice, stopVoice } from './voice/controller'
import { setHandlers } from './conductor'
import { ask, registerAskIpc, setAgentStarter } from './ask/pipeline'
import { registerAgentIpc, setSkillsProvider, startAgent, watchEscape } from './agent/service'
import { registerSkillsIpc } from './ipc/skillsIpc'
import { registerHistoryIpc } from './ipc/historyIpc'
import { registerWindowIpc } from './ipc/windowIpc'
import { startNotchMotion } from './notchMotion'
import { openSettings } from './settingsRoute'
import { createTray } from './tray'
import { runDevHooks } from './dev'
import { clearScreen, startBuddy, stopBuddy, updateExtras } from './marks'
import { cancelInk } from './inkMode'
import { closeAllPairs, onPairClosed, onWindowClosed } from './ask/panels'
import { isLive, registerLive, stopLive, typedLive } from './livemode/service'
import { stopOcr } from './win/ocrServer'
import { portableDataDir } from './portable'
import { registerUpdateIpc, startUpdateChecks, stopUpdateChecks } from './updateService'
import { handleManagerClosed } from './background'
import { installCrashLog } from './crashLog'
import { registerMediaIpc, stopMedia, syncMedia } from './media'
import { registerCalendarIpc, startCalendar, stopCalendar } from './calendar'

app.setName('Margin')
const portableDir = portableDataDir(process.env)
if (portableDir) app.setPath('userData', portableDir)
installCrashLog()

// Toasts come from "Margin" (matching the installer's app id), not "electron.app.Margin".
app.setAppUserModelId('app.margin.desktop')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.whenReady().then(async () => {
    registerSettingsIpc()
    registerConductorIpc()
    registerVoiceIpc()
    registerAskIpc()
    registerAgentIpc()
    registerSkillsIpc()
    registerHistoryIpc()
    registerWindowIpc()
    registerUpdateIpc()
    registerSpeakerIpc()
    registerVoiceModelIpc(broadcast)
    registerMediaIpc()
    registerCalendarIpc()
    onManagerClosed(handleManagerClosed)
    setSkillsProvider(() => {
      const store = getSkills()
      const index = store.promptIndex()
      if (!index) return null
      return {
        index,
        access: {
          load: (name) => {
            const d = store.get(name)
            if (!d.enabled) throw new Error(`The skill "${name}" is turned off.`)
            const others = d.files.filter((f) => f !== 'SKILL.md')
            const listing = others.length ? `\n\nFiles in this skill (read with read_skill_file):\n${others.join('\n')}` : ''
            return store.readFile(name, 'SKILL.md') + listing
          },
          readFile: (name, rel) => store.readFile(name, rel)
        }
      }
    })
    setAgentStarter((text, shot) => void startAgent(text, shot))
    setHandlers({
      startVoice,
      stopVoice,
      cancelVoice,
      // While live, what is typed in the notch belongs to the live conversation.
      ask: async (req) => (isLive() && !req.conversationId && !req.forceAgent && !req.attachments?.length ? typedLive(req.text) : ask(req))
    })
    createPillWindow()
    createTray()
    applyAppIcon(true)
    applyLoginItem(getSettings().get())
    registerPillIpc()
    startNotchMotion()
    syncMedia()
    startCalendar()
    // Load the voice model in the background a little after start, so the first spoken answer is quick.
    setTimeout(warmUpVoice, 4000)
    if (!getSettings().get().onboarded) openManager('onboarding')
    // Overlays for on-screen marks: one per display, created up front so the first mark is instant.
    for (const d of screen.getAllDisplays()) getOverlayWindow(d.id)
    screen.on('display-added', (_e, d) => getOverlayWindow(d.id))

    const helper = getHelper()
    try {
      await helper.start()
    } catch (e) {
      console.error('[margin] Windows helper failed to start:', e)
    }
    // The live mode shortcut starts with the talk keys. Held a moment too long, talking has already begun: its drawing
    // layer must come down again, or it would go on catching every click on that screen.
    const dropTalk = (): void => {
      cancelInk()
      setPill('idle')
    }
    registerShortcuts(
      helper,
      {
        // Paused from the tray: the keys do nothing until the hour is up.
        onTalkStart: () => {
          // Live mode is already listening.
          if (!isPaused() && !isLive()) void onTalkStart()
        },
        onTalkStop: () => {
          // Paused while the talk keys were held: still end the drawing started on key-down, or the overlay would
          // keep catching every click on that screen (the notch's included).
          if (isLive()) return dropTalk()
          if (!isPaused()) void onTalkStop()
          else cancelInk()
        },
        onTalkCancel: () => {
          if (isLive()) dropTalk()
          else onTalkCancel()
        },
        onAsk: () => {
          if (!isPaused()) void openAskBar()
        },
      },
      getSettings().get().hotkeys.ask
    )
    watchEscape((cb) => helper.on('key', cb))
    registerLive(helper)
    startUpdateChecks()
    startBuddy()
    ipcMain.on('marks:clear', () => clearScreen())
    ipcMain.on('answers:close', () => closeAllPairs())
    ipcMain.on('finish:dismiss', () => updateExtras(false))
    onPairClosed(() => setTimeout(() => updateExtras(), 300))
    onWindowClosed(() => updateExtras())
    if (!app.isPackaged) runDevHooks()
  })

  app.on('second-instance', () => openSettings())
  app.on('will-quit', () => {
    stopUpdateChecks()
    stopBuddy()
    stopMedia()
    stopCalendar()
    stopLive('user')
    stopOcr()
    getHelper().stop()
  })

  // Margin lives in the pill and tray; closing every panel must not quit it.
  app.on('window-all-closed', () => {})
}
