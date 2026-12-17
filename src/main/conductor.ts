import { ipcMain, screen } from 'electron'
import { IPC } from '@shared/ipc'
import { captureScreen, type Capture } from './win/capture'
import { expandPill, isPillExpanded, noteForeground, setPill } from './pill'
import { getOverlayWindows, getPillWindow } from './windows'
import { getHelper } from './services'
import { prefetchContext } from './ask/context'
import { clearMarks, hasMarks } from './marks'
import { clearInk, startInk, stopInk } from './inkMode'
import type { InkStroke } from './ask/ink'
import { stopSpeaking } from './voice/tts/speaker'
import { sanitizeAttachments, type AskAttachment } from '@shared/attachments'

/**
 * Coordinates the user-facing flow: hotkeys → screenshot → voice/ask bar → answer pipeline.
 * Later stages plug in through `setHandlers`.
 */
export interface FlowHandlers {
  /** Begin dictation; resolves once audio is flowing. */
  startVoice(): Promise<void>
  /** Stop dictation and return the final transcript. */
  stopVoice(): Promise<string>
  cancelVoice(): void
  /** Answer a question (draw/explain or hand off to an agent). */
  ask(req: { text: string; shot: Capture | null; conversationId?: string; forceAgent?: boolean; ink?: InkStroke[]; attachments?: AskAttachment[] }): Promise<void>
}

let handlers: FlowHandlers = {
  startVoice: async () => {},
  stopVoice: async () => '',
  cancelVoice: () => {},
  ask: async () => {}
}
let pendingShot: Capture | null = null
let shotPromise: Promise<Capture | null> | null = null
let voiceFailed = false

export function setHandlers(h: Partial<FlowHandlers>): void {
  handlers = { ...handlers, ...h }
}

/**
 * Takes the screenshot a question will be answered from. Old marks would hide what's under them from the screenshot
 * and the text reader. A spoken question is a new question, so its marks are cleared (`clearOld`). Opening the menu
 * is not a question yet: clicking the notch used to wipe the marks of the answer on screen (even one still being
 * drawn), so there they are only hidden for the moment of the capture and stay until a question is really asked.
 */
function takeShot(clearOld = true): void {
  const hadMarks = hasMarks()
  let restore = (): void => {}
  if (hadMarks && clearOld) clearMarks(true)
  else if (hadMarks) {
    const wins = getOverlayWindows()
    for (const w of wins) w.setOpacity(0)
    let done = false
    restore = (): void => {
      if (done) return
      done = true
      for (const w of wins) if (!w.isDestroyed()) w.setOpacity(1)
    }
    // Whatever happens to the capture, the marks come back.
    setTimeout(restore, 1500)
  }
  const settle = hadMarks ? new Promise((r) => setTimeout(r, 90)) : Promise.resolve()
  shotPromise = settle.then(() => {
    const prefetched = prefetchContext(getHelper(), true, screen.getDisplayNearestPoint(screen.getCursorScreenPoint()))
    return captureScreen()
      .then((c) => (pendingShot = { ...c, prefetched }))
      .catch(() => (pendingShot = null))
      .finally(restore)
  })
}

/** Captures the screen for a typed question and waits (briefly) until the capture is done. */
export async function takeAskShot(): Promise<void> {
  takeShot(false)
  await Promise.race([shotPromise, new Promise((r) => setTimeout(r, 600))])
}

export async function consumeAskShot(): Promise<Capture | null> {
  return consumeShot()
}

async function consumeShot(): Promise<Capture | null> {
  if (shotPromise) await shotPromise
  const s = pendingShot
  pendingShot = null
  shotPromise = null
  return s
}

export async function onTalkStart(): Promise<void> {
  stopSpeaking()
  takeShot()
  startInk()
  voiceFailed = false
  setPill('listening')
  try {
    await handlers.startVoice()
  } catch (e) {
    voiceFailed = true
    setPill('error', (e as Error).message)
  }
}

export async function onTalkStop(): Promise<void> {
  const ink = await stopInk()
  if (voiceFailed) {
    // Keep the error message on screen; there's nothing to send.
    voiceFailed = false
    void consumeShot()
    if (ink) clearInk(ink.display)
    return
  }
  let text = ''
  try {
    setPill('thinking', 'listening…')
    text = (await handlers.stopVoice()).trim()
  } catch (e) {
    setPill('error', (e as Error).message)
    if (ink) clearInk(ink.display)
    return
  }
  let shot = await consumeShot()
  if (!text) {
    setPill('idle')
    if (ink) clearInk(ink.display)
    return
  }
  if (ink) {
    // Re-capture with the user's ink on screen, so the models see exactly what they drew around. The text and
    // UI elements read at key-down (before the ink covered anything) are kept.
    const withInk = await captureScreen(ink.display.id).catch(() => null)
    if (withInk) shot = { ...withInk, prefetched: shot?.display.id === ink.display.id ? shot.prefetched : undefined }
  }
  try {
    await submit(text, shot, { ink: ink?.strokes })
  } finally {
    if (ink) clearInk(ink.display)
  }
}

export function onTalkCancel(): void {
  void stopInk().then((ink) => ink && clearInk(ink.display))
  handlers.cancelVoice()
  void consumeShot()
  setPill('idle')
}

/** Ctrl+Alt+X, tray, or clicking the pill: capture the screen first, then open the ask bar over it. */
let openingAsk = false

export async function openAskBar(): Promise<void> {
  // Already open (or a second click while the first is still taking its screenshot): just put the cursor in the
  // ask field. Opening twice made the menu reopen right after the user had closed it.
  if (isPillExpanded()) {
    getPillWindow()?.webContents.send(IPC.pillFocusAsk)
    return
  }
  if (openingAsk) return
  openingAsk = true
  try {
    stopSpeaking()
    await Promise.all([takeAskShot(), noteForeground()])
    expandPill(true)
    getPillWindow()?.webContents.send(IPC.pillFocusAsk)
  } finally {
    openingAsk = false
  }
}

export async function submit(
  text: string,
  shot: Capture | null,
  opts: { conversationId?: string; forceAgent?: boolean; ink?: InkStroke[]; attachments?: AskAttachment[] } = {}
): Promise<void> {
  try {
    await handlers.ask({ text, shot, ...opts })
  } catch (e) {
    setPill('error', (e as Error).message)
  }
}

export function registerConductorIpc(): void {
  ipcMain.on('pill:open', () => void openAskBar())
  ipcMain.handle(IPC.ask, async (_e, req: { text: string; forceAgent?: boolean; conversationId?: string; withScreen?: boolean; attachments?: unknown }) => {
    const shot = req.conversationId && !req.withScreen ? null : await consumeShot()
    expandPill(false)
    await submit(req.text, shot, { conversationId: req.conversationId, forceAgent: req.forceAgent, attachments: sanitizeAttachments(req.attachments) })
  })
}
