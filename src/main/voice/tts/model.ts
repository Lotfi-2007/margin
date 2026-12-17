import { app } from 'electron'
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync } from 'fs'
import { basename, dirname, join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { resourcePath } from '../../services'
import { isVoiceStyleJson } from './engine'

/** The Supertonic 3 files Margin needs, as published at huggingface.co/Supertone/supertonic-3. */
export const MODEL_FILES = [
  'LICENSE',
  'onnx/tts.json',
  'onnx/unicode_indexer.json',
  'onnx/duration_predictor.onnx',
  'onnx/text_encoder.onnx',
  'onnx/vector_estimator.onnx',
  'onnx/vocoder.onnx',
  ...['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'].map((v) => `voice_styles/${v}.json`)
]
/** Pinned to one revision so the sizes below stay right. */
const BASE = 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/'

export const MODEL_SIZES: Record<string, number> = {
  'LICENSE': 15007,
  'onnx/tts.json': 8253,
  'onnx/unicode_indexer.json': 277676,
  'onnx/duration_predictor.onnx': 3700147,
  'onnx/text_encoder.onnx': 36416150,
  'onnx/vector_estimator.onnx': 256534781,
  'onnx/vocoder.onnx': 101424195,
  'voice_styles/F1.json': 292046,
  'voice_styles/F2.json': 292423,
  'voice_styles/F3.json': 290794,
  'voice_styles/F4.json': 291808,
  'voice_styles/F5.json': 291479,
  'voice_styles/M1.json': 291748,
  'voice_styles/M2.json': 292055,
  'voice_styles/M3.json': 290198,
  'voice_styles/M4.json': 291522,
  'voice_styles/M5.json': 291469
}

export const BUILT_IN_VOICES = [
  { id: 'F1', label: 'Female 1' }, { id: 'F2', label: 'Female 2' }, { id: 'F3', label: 'Female 3' },
  { id: 'F4', label: 'Female 4' }, { id: 'F5', label: 'Female 5' }, { id: 'M1', label: 'Male 1' },
  { id: 'M2', label: 'Male 2' }, { id: 'M3', label: 'Male 3' }, { id: 'M4', label: 'Male 4' }, { id: 'M5', label: 'Male 5' }
]

/** Every file present at its full size (a cut-off download never counts as installed). */
function complete(dir: string): boolean {
  return MODEL_FILES.every((f) => {
    const p = join(dir, f)
    return existsSync(p) && statSync(p).size === MODEL_SIZES[f]
  })
}

/** Where a downloaded copy lives (the portable build keeps it in "Margin Data"). */
export function downloadDir(): string {
  return join(app.getPath('userData'), 'tts')
}

/** The model folder to use: a downloaded copy first, then the one shipped with the installer (or the dev copy). */
export function findModelDir(): string | null {
  for (const d of [downloadDir(), resourcePath('tts')]) if (complete(d)) return d
  return null
}

export interface DownloadProgress {
  fraction: number
  doneBytes: number
  totalBytes: number
  file: string
}

const sizeOf = (p: string): number => (existsSync(p) ? statSync(p).size : 0)

/**
 * Downloads the model (~383 MB) into the user's data folder. Starts at once (sizes are known), resumes a file
 * that was cut off (HTTP Range), and retries each file a few times before giving up.
 */
export async function downloadModel(onProgress: (p: DownloadProgress) => void, signal?: AbortSignal): Promise<string> {
  const dir = downloadDir()
  const total = MODEL_FILES.reduce((a, f) => a + MODEL_SIZES[f], 0)
  let done = MODEL_FILES.reduce((a, f) => a + Math.min(MODEL_SIZES[f], sizeOf(join(dir, f)) || sizeOf(join(dir, `${f}.part`))), 0)
  let last = 0
  const report = (file: string, force = false): void => {
    const now = Date.now()
    if (!force && now - last < 250) return
    last = now
    onProgress({ fraction: Math.min(1, done / total), doneBytes: done, totalBytes: total, file })
  }
  report('', true)

  for (const f of MODEL_FILES) {
    const dest = join(dir, f)
    if (sizeOf(dest) === MODEL_SIZES[f]) continue
    mkdirSync(dirname(dest), { recursive: true })
    const tmp = `${dest}.part`
    for (let attempt = 1; ; attempt++) {
      const have = sizeOf(tmp)
      try {
        const res = await fetch(BASE + f, { signal, headers: have > 0 ? { Range: `bytes=${have}-` } : {} })
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
        // 206 continues the partial file; a plain 200 means the server sent it all again.
        const resumed = res.status === 206 && have > 0
        if (!resumed) done -= have
        const body = Readable.fromWeb(res.body as import('stream/web').ReadableStream)
        body.on('data', (c: Buffer) => {
          done += c.length
          report(f)
        })
        await pipeline(body, createWriteStream(tmp, { flags: resumed ? 'a' : 'w' }))
        const got = sizeOf(tmp)
        if (got !== MODEL_SIZES[f]) throw new Error(`got ${got} of ${MODEL_SIZES[f]} bytes`)
        renameSync(tmp, dest)
        break
      } catch (e) {
        if ((e as Error).name === 'AbortError' || signal?.aborted) throw e
        // Recount from disk, then try again (resuming), unless we've tried enough.
        done = MODEL_FILES.reduce((a, x) => a + Math.min(MODEL_SIZES[x], sizeOf(join(dir, x)) || sizeOf(join(dir, `${x}.part`))), 0)
        if (attempt >= 4) throw new Error(`Couldn't download ${basename(f)} (${(e as Error).message}). Check your connection and press Download again; it continues where it stopped.`)
        await new Promise((r) => setTimeout(r, 1500 * attempt))
      }
    }
    report(f, true)
  }
  onProgress({ fraction: 1, doneBytes: total, totalBytes: total, file: '' })
  return dir
}

// ---- Voices: the ten built in, plus any Supertonic 3 voice file the user imports.

export function customVoiceDir(): string {
  return join(app.getPath('userData'), 'voices')
}

export interface VoiceInfo {
  id: string
  label: string
  custom: boolean
}

export function listVoices(): VoiceInfo[] {
  const custom: VoiceInfo[] = []
  const dir = customVoiceDir()
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      if (f.toLowerCase().endsWith('.json')) custom.push({ id: `custom:${f}`, label: f.replace(/\.json$/i, ''), custom: true })
    }
  }
  return [...BUILT_IN_VOICES.map((v) => ({ ...v, custom: false })), ...custom]
}

/** Path of a voice's style file, or null if it doesn't exist. */
export function voiceFile(id: string, modelDir: string | null): string | null {
  if (id.startsWith('custom:')) {
    const name = basename(id.slice(7))
    const p = join(customVoiceDir(), name)
    return existsSync(p) ? p : null
  }
  if (!modelDir || !BUILT_IN_VOICES.some((v) => v.id === id)) return null
  const p = join(modelDir, 'voice_styles', `${id}.json`)
  return existsSync(p) ? p : null
}

/** Copies a voice file the user picked into Margin's voices folder after checking it is a Supertonic 3 voice. */
export function importVoice(file: string): VoiceInfo {
  const j = JSON.parse(readFileSync(file, 'utf8'))
  if (!isVoiceStyleJson(j)) throw new Error("That file isn't a Supertonic 3 voice (it needs style_ttl and style_dp).")
  mkdirSync(customVoiceDir(), { recursive: true })
  const name = basename(file).replace(/[^\w.\- ]/g, '_')
  copyFileSync(file, join(customVoiceDir(), name))
  return { id: `custom:${name}`, label: name.replace(/\.json$/i, ''), custom: true }
}
