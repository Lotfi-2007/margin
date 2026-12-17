import { describe, expect, it } from 'vitest'
import { existsSync, writeFileSync } from 'fs'
import { join } from 'path'
import { fadeEdges, isVoiceStyleJson, SupertonicEngine } from './engine'

describe('voice files', () => {
  it('accepts a Supertonic 3 style and rejects anything else', () => {
    const style = { style_ttl: { dims: [1, 2, 2], data: [[[1, 2], [3, 4]]] }, style_dp: { dims: [1, 1, 2], data: [[[1, 2]]] } }
    expect(isVoiceStyleJson(style)).toBe(true)
    expect(isVoiceStyleJson({ style_ttl: style.style_ttl })).toBe(false)
    expect(isVoiceStyleJson({ hello: 1 })).toBe(false)
  })

  it('fades the edges so joined sentences never click', () => {
    const w = fadeEdges(new Float32Array(1000).fill(1), 44100)
    expect(w[0]).toBe(0)
    expect(w[999]).toBe(0)
    expect(w[500]).toBe(1)
  })
})

// Real synthesis with the downloaded model (node scripts/fetch-tts.cjs). Opt in: TTS_E2E=1
const MODEL = join(__dirname, '../../../../resources/tts')
describe.runIf(process.env.TTS_E2E === '1' && existsSync(join(MODEL, 'onnx/vocoder.onnx')))('Supertonic 3 on this PC', () => {
  it('speaks a sentence, and faster speed makes it shorter', async () => {
    const eng = await SupertonicEngine.load(MODEL)
    const voice = eng.loadVoice(join(MODEL, 'voice_styles/F1.json'))
    const text = 'Hello! I am Margin, and this is my new voice.'
    let t0 = Date.now()
    const normal = await eng.synthesize(text, 'en', voice, 1.05)
    const msNormal = Date.now() - t0
    t0 = Date.now()
    const fast = await eng.synthesize(text, 'en', voice, 1.5)
    const secs = normal.length / eng.sampleRate
    let peak = 0, energy = 0
    for (const v of normal) {
      peak = Math.max(peak, Math.abs(v))
      energy += v * v
    }
    console.log(`normal ${secs.toFixed(2)} s audio in ${msNormal} ms, fast ${(fast.length / eng.sampleRate).toFixed(2)} s in ${Date.now() - t0} ms, peak ${peak.toFixed(2)}, rms ${Math.sqrt(energy / normal.length).toFixed(3)}`)
    expect(secs).toBeGreaterThan(1.5)
    expect(secs).toBeLessThan(6)
    expect(peak).toBeGreaterThan(0.05)
    expect(fast.length).toBeLessThan(normal.length * 0.85)
    if (process.env.TTS_WAV) writeFileSync(process.env.TTS_WAV, wav16(normal, eng.sampleRate))
  }, 120_000)
})

function wav16(s: Float32Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + s.length * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + s.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(s.length * 2, 40)
  s.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2))
  return b
}
