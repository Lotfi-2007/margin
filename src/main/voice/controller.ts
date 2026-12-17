import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { getSettings, getUsage } from '../services'
import { getPillWindow } from '../windows'
import { sendTranscript, setPill } from '../pill'
import { DeepgramSession } from './deepgram'

let session: DeepgramSession | null = null
/** While live mode is on, the microphone is its own. */
let live: { sink: (pcm: Buffer) => void; onError: (message: string) => void } | null = null

export const NO_DEEPGRAM_KEY = 'Add a Deepgram key in Settings to talk — or press Ctrl+Alt+X to type.'

/** Opens the microphone for live mode, in the 80 ms pieces Deepgram's live model wants. Returns how to close it. */
export function openLiveMic(sink: (pcm: Buffer) => void, onError: (message: string) => void): () => void {
  cancelVoice()
  const mine = { sink, onError }
  live = mine
  getPillWindow()?.webContents.send(IPC.voiceStart, { deviceId: getSettings().get().micDeviceId, chunkSamples: 1280, bufferSize: 512 })
  return () => {
    if (live !== mine) return
    live = null
    getPillWindow()?.webContents.send(IPC.voiceStop)
  }
}

export async function startVoice(): Promise<void> {
  if (live) throw new Error('Live mode is on: just talk.')
  const store = getSettings()
  const key = store.getKey('deepgram')
  if (!key) throw new Error(NO_DEEPGRAM_KEY)
  session?.abort()
  const s = new DeepgramSession(key, store.get().language)
  session = s
  s.on('interim', (t: string) => sendTranscript(t))
  getPillWindow()?.webContents.send(IPC.voiceStart, { deviceId: store.get().micDeviceId })
}

export async function stopVoice(): Promise<string> {
  getPillWindow()?.webContents.send(IPC.voiceStop)
  const s = session
  session = null
  if (!s) return ''
  // Give the renderer a moment to flush its last audio chunk.
  await new Promise((r) => setTimeout(r, 150))
  try {
    return await s.finish()
  } finally {
    getUsage().addVoice(s.audioSeconds)
  }
}

export function cancelVoice(): void {
  getPillWindow()?.webContents.send(IPC.voiceStop)
  if (session) getUsage().addVoice(session.audioSeconds)
  session?.abort()
  session = null
}

export function registerVoiceIpc(): void {
  ipcMain.on(IPC.voiceChunk, (_e, chunk: ArrayBuffer) => (live ? live.sink(Buffer.from(chunk)) : session?.send(Buffer.from(chunk))))
  ipcMain.on('voice:error', (_e, message: string) => {
    if (live) return live.onError(message)
    cancelVoice()
    setPill('error', message)
  })
}
