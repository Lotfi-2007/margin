import { app, BrowserWindow, ipcMain } from 'electron'
import { getSettings } from '../../services'
import { getPillWindow } from '../../windows'
import { getPillStatus, setPill } from '../../pill'
import { SupertonicEngine, type VoiceStyle } from './engine'
import { detectLang, SentenceSplitter, speakable } from './text'
import { findModelDir, voiceFile } from './model'

/**
 * Speaks answers aloud. Text arrives in pieces while the explainer writes; complete sentences are synthesized one
 * after another and streamed to the pill window, which plays them back to back, so speech starts after the first
 * sentence instead of after the whole answer.
 */

let enginePromise: Promise<SupertonicEngine> | null = null
let engineDir: string | null = null
const voices = new Map<string, VoiceStyle>()
let current: Speech | null = null
let nextId = 1

function engine(): Promise<SupertonicEngine> {
  const dir = findModelDir()
  if (!dir) return Promise.reject(new Error('The voice model is not installed yet. Download it in Settings → Voice.'))
  if (!enginePromise || engineDir !== dir) {
    engineDir = dir
    voices.clear()
    enginePromise = SupertonicEngine.load(dir)
    enginePromise.catch(() => (enginePromise = null))
  }
  return enginePromise
}

/** Loads the model in the background so the first answer doesn't wait for it. */
export function warmUpVoice(): void {
  const v = getSettings().get().voice
  if (v.speak && findModelDir()) void engine().catch(() => {})
}

/** True while something is being spoken or is queued to be. */
export function isSpeaking(): boolean {
  return current !== null && !current.cancelled
}

export function stopSpeaking(): void {
  current?.cancel()
}

export class Speech {
  readonly id = nextId++
  cancelled = false
  /** Everything sent to the speakers so far, to recognize Margin's own voice in the microphone. */
  spoken = ''
  private splitter = new SentenceSplitter()
  private queue: string[] = []
  private running = false
  private ended = false
  private sent = 0

  constructor(private readonly opts: { voiceId: string; speed: number; lang: string }) {}

  push(delta: string): void {
    if (this.cancelled) return
    this.enqueue(this.splitter.push(delta))
  }

  end(): void {
    if (this.cancelled) return
    this.enqueue(this.splitter.end())
    this.ended = true
    void this.pump()
  }

  cancel(): void {
    if (this.cancelled) return
    this.cancelled = true
    announceEnded()
    this.queue = []
    getPillWindow()?.webContents.send('tts:stop', { id: this.id })
    if (current === this) current = null
    if (getPillStatus().state === 'speaking') setPill('idle')
    finishedListeners.forEach((f) => f())
  }

  private enqueue(sentences: string[]): void {
    for (const s of sentences) {
      const clean = speakable(s)
      if (/[\p{L}\p{N}]/u.test(clean)) this.queue.push(clean)
    }
    void this.pump()
  }

  private async pump(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      const eng = await engine()
      while (!this.cancelled && this.queue.length) {
        const text = this.queue.shift()!
        const voice = loadVoice(eng, this.opts.voiceId)
        const t0 = Date.now()
        const samples = await eng.synthesize(text, detectLang(text, this.opts.lang), voice, this.opts.speed)
        if (this.cancelled) return
        if (!app.isPackaged) console.log(`[margin] spoke ${(samples.length / eng.sampleRate).toFixed(1)} s in ${Date.now() - t0} ms: ${text.slice(0, 60)}`)
        this.sent++
        this.spoken += ` ${text}`
        getPillWindow()?.webContents.send('tts:chunk', { id: this.id, samples, sampleRate: eng.sampleRate })
        const st = getPillStatus().state
        if (st === 'idle' || st === 'thinking' || st === 'drawing' || st === 'speaking') setPill('speaking', 'speaking… click to stop')
      }
      if (this.ended && !this.cancelled) {
        // Tell the player nothing more is coming; it reports back when the last sound has played.
        getPillWindow()?.webContents.send('tts:end', { id: this.id, chunks: this.sent })
        if (this.sent === 0) this.finish()
      }
    } catch (e) {
      console.error('[margin] speech failed:', (e as Error).message)
      this.finish()
    } finally {
      this.running = false
    }
    if (!this.cancelled && this.queue.length) void this.pump()
  }

  /** Called when playback is over. */
  finish(): void {
    announceEnded()
    if (current === this) current = null
    if (getPillStatus().state === 'speaking') setPill('idle')
    finishedListeners.forEach((f) => f())
  }
}

/** Lowers (or restores) Margin's voice without stopping it. */
export function duckSpeech(on: boolean): void {
  getPillWindow()?.webContents.send('tts:duck', { on })
}

const finishedListeners: (() => void)[] = []
/** Called when an answer has been spoken to the end, or was stopped. */
export function onSpoken(fn: () => void): void {
  finishedListeners.push(fn)
}

/** Tells every window speech stopped (the notes window's Read aloud button resets). */
function announceEnded(): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('tts:ended')
}

function loadVoice(eng: SupertonicEngine, id: string): VoiceStyle {
  const cached = voices.get(id)
  if (cached) return cached
  const file = voiceFile(id, engineDir) ?? voiceFile('F1', engineDir)
  if (!file) throw new Error('No voice file found.')
  const v = eng.loadVoice(file)
  voices.set(id, v)
  return v
}

/** Starts speaking a new answer (stopping any earlier one). Returns null when speaking is off or unavailable. */
export function beginSpeech(): Speech | null {
  const s = getSettings().get()
  if (!s.voice.speak || !findModelDir()) return null
  current?.cancel()
  const sp = new Speech({ voiceId: s.voice.voiceId, speed: s.voice.speed, lang: s.language })
  current = sp
  return sp
}

export function registerSpeakerIpc(): void {
  ipcMain.on('tts:done', (_e, p: { id: number }) => {
    if (current?.id === p?.id) current.finish()
  })
  ipcMain.on('tts:user-stop', () => stopSpeaking())
  // "Read aloud" in the notes window: speak that answer now, or stop if Margin is already speaking.
  ipcMain.handle('tts:speak', async (_e, p: { text: string }) => {
    if (current) {
      stopSpeaking()
      return { speaking: false }
    }
    if (!findModelDir() || typeof p?.text !== 'string' || !p.text.trim()) return { speaking: false }
    const s = getSettings().get()
    const sp = new Speech({ voiceId: s.voice.voiceId, speed: s.voice.speed, lang: s.language })
    current = sp
    sp.push(p.text.slice(0, 6000))
    sp.end()
    return { speaking: true }
  })
  ipcMain.handle('tts:preview', async (_e, p: { voiceId: string; speed: number }) => {
    current?.cancel()
    const s = getSettings().get()
    const sp = new Speech({ voiceId: p.voiceId, speed: p.speed, lang: s.language })
    current = sp
    sp.push("Hi! I'm Margin. This is how I sound when I explain things to you.")
    sp.end()
  })
}

// ---- Model and voices, for the Settings page.

let download: { progress: number; doneBytes: number; totalBytes: number; file: string; error: string | null; ctl: AbortController; active: boolean } | null = null

export function registerVoiceModelIpc(broadcast: (channel: string, payload: unknown) => void): void {
  const status = (): unknown => ({
    installed: findModelDir() !== null,
    downloading: download?.active ?? false,
    progress: download?.progress ?? 0,
    doneMB: Math.round((download?.doneBytes ?? 0) / 1048576),
    totalMB: Math.round((download?.totalBytes ?? 401_420_000) / 1048576),
    error: download?.error ?? null
  })
  ipcMain.handle('tts:status', () => status())
  ipcMain.handle('tts:voices', async () => (await import('./model')).listVoices())
  ipcMain.handle('tts:download', async () => {
    if (download?.active) return status()
    const { downloadModel } = await import('./model')
    const ctl = new AbortController()
    const d = { progress: 0, doneBytes: 0, totalBytes: 383e6, file: '', error: null as string | null, ctl, active: true }
    download = d
    downloadModel((p) => {
      d.progress = p.fraction
      d.doneBytes = p.doneBytes
      d.totalBytes = p.totalBytes
      d.file = p.file
      broadcast('tts:status', status())
    }, ctl.signal)
      .then(() => {
        d.active = false
        broadcast('tts:status', status())
        warmUpVoice()
      })
      .catch((e: Error) => {
        d.active = false
        d.error = e.name === 'AbortError' ? 'Download cancelled.' : e.message
        console.error('[margin] voice model download failed:', e)
        broadcast('tts:status', status())
      })
    return status()
  })
  ipcMain.handle('tts:import', async () => {
    const { dialog } = await import('electron')
    const { importVoice } = await import('./model')
    const r = await dialog.showOpenDialog({ title: 'Import a Supertonic 3 voice', filters: [{ name: 'Voice style', extensions: ['json'] }], properties: ['openFile'] })
    if (r.canceled || !r.filePaths[0]) return null
    return importVoice(r.filePaths[0])
  })
}
