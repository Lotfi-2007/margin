import { describe, expect, it } from 'vitest'
import { Resampler } from './resample'

describe('Resampler', () => {
  it('downsamples 48 kHz to 16 kHz with the right length across chunks', () => {
    const r = new Resampler(48000, 16000)
    let total = 0
    for (let i = 0; i < 10; i++) total += r.push(new Float32Array(4800).fill(0.5)).length
    expect(total).toBeGreaterThanOrEqual(15998)
    expect(total).toBeLessThanOrEqual(16000)
  })

  it('converts to 16-bit and clamps out-of-range samples', () => {
    const r = new Resampler(16000, 16000)
    const out = r.push(new Float32Array([0, 1, -1, 2, -2, 0.5]))
    expect(Array.from(out)).toEqual([0, 32767, -32768, 32767, -32768, 16384])
  })

  it('handles 44.1 kHz input', () => {
    const r = new Resampler(44100, 16000)
    const out = r.push(new Float32Array(44100))
    expect(Math.abs(out.length - 16000)).toBeLessThanOrEqual(2)
  })
})
