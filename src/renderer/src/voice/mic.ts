import { Resampler } from './resample'

const RATE = 16000
const CHUNK_SAMPLES = 1600 // 100 ms at 16 kHz

/** Captures the microphone as 16 kHz mono Int16 PCM, delivered in ~100 ms chunks (or as asked). Returns a stop function. */
export async function startMic(
  deviceId: string | null,
  onChunk: (pcm: ArrayBuffer) => void,
  opts: { chunkSamples?: number; bufferSize?: number } = {}
): Promise<() => void> {
  const size = opts.chunkSamples ?? CHUNK_SAMPLES
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      channelCount: 1,
      echoCancellation: true,
      // Speech recognition copes with noise itself. Suppressing it first garbles short words, names and accents.
      noiseSuppression: false,
      autoGainControl: true
    }
  })
  // Chromium brings the sound down to 16 kHz properly. Merely skipping samples would smear every "s" and "c".
  let ctx: AudioContext
  try {
    ctx = new AudioContext({ sampleRate: RATE })
  } catch {
    ctx = new AudioContext()
  }
  const source = ctx.createMediaStreamSource(stream)
  // ScriptProcessor keeps this working under the strict CSP (an AudioWorklet would need a module URL).
  const node = ctx.createScriptProcessor(opts.bufferSize ?? 1024, 1, 1)
  const resampler = new Resampler(ctx.sampleRate, RATE)
  let pending: number[] = []

  node.onaudioprocess = (e) => {
    const pcm = resampler.push(e.inputBuffer.getChannelData(0))
    for (const s of pcm) pending.push(s)
    while (pending.length >= size) {
      onChunk(Int16Array.from(pending.slice(0, size)).buffer)
      pending = pending.slice(size)
    }
  }
  source.connect(node)
  node.connect(ctx.destination)

  return () => {
    if (pending.length) onChunk(Int16Array.from(pending).buffer)
    pending = []
    node.disconnect()
    source.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
  }
}
