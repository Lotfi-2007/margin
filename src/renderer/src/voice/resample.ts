/** Streaming linear-interpolation resampler producing 16-bit PCM. */
export class Resampler {
  private readonly step: number
  private pos = 0
  private last = 0

  constructor(inRate: number, outRate: number) {
    this.step = inRate / outRate
  }

  push(input: Float32Array): Int16Array {
    const out: number[] = []
    // `pos` is the fractional read position relative to the start of `input`; -1 refers to `last`.
    while (this.pos < input.length) {
      const i = Math.floor(this.pos)
      const frac = this.pos - i
      const a = i < 0 ? this.last : input[i]
      const b = i + 1 < input.length ? input[i + 1] : a
      out.push(toInt16(a + (b - a) * frac))
      this.pos += this.step
    }
    this.pos -= input.length
    if (input.length) this.last = input[input.length - 1]
    return Int16Array.from(out)
  }
}

function toInt16(s: number): number {
  const c = Math.max(-1, Math.min(1, s))
  return c < 0 ? Math.round(c * 32768) : Math.round(c * 32767)
}
