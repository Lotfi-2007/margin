/**
 * Plays spoken answers: chunks of mono samples arrive one sentence at a time and are scheduled back to back on
 * one AudioContext, so there are no gaps between sentences. Reports when the last sound of an answer has played.
 */
export class SpeechPlayer {
  private ctx: AudioContext | null = null
  private gain: GainNode | null = null
  private low = false
  private id = 0
  private nextAt = 0
  private sources = new Set<AudioBufferSourceNode>()
  private expected = -1
  private played = 0

  constructor(private readonly onDone: (id: number) => void) {}

  play(id: number, samples: Float32Array, sampleRate: number): void {
    if (id !== this.id) this.reset(id)
    this.ctx ??= new AudioContext()
    const ctx = this.ctx
    if (!this.gain) {
      this.gain = ctx.createGain()
      this.gain.connect(ctx.destination)
      this.gain.gain.value = this.low ? 0.2 : 1
    }
    if (ctx.state === 'suspended') void ctx.resume()
    const buf = ctx.createBuffer(1, samples.length, sampleRate)
    buf.copyToChannel(new Float32Array(samples), 0)
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.connect(this.gain)
    // A short pause between sentences sounds natural.
    const at = Math.max(ctx.currentTime + 0.03, this.nextAt)
    src.start(at)
    this.nextAt = at + buf.duration + 0.12
    this.sources.add(src)
    src.onended = () => {
      this.sources.delete(src)
      this.played++
      this.check()
    }
  }

  /** Quiet for a moment, while it becomes clear whether the user is interrupting. */
  duck(on: boolean): void {
    this.low = on
    if (!this.ctx || !this.gain) return
    const now = this.ctx.currentTime
    this.gain.gain.cancelScheduledValues(now)
    this.gain.gain.setTargetAtTime(on ? 0.2 : 1, now, on ? 0.02 : 0.05)
  }

  /** No more chunks are coming for this answer; `chunks` were sent in total. */
  end(id: number, chunks: number): void {
    if (id !== this.id) return
    this.expected = chunks
    this.check()
  }

  stop(): void {
    for (const s of this.sources) {
      s.onended = null
      try {
        s.stop()
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear()
    this.nextAt = 0
    this.expected = -1
    this.played = 0
  }

  private reset(id: number): void {
    this.stop()
    this.id = id
  }

  private check(): void {
    if (this.expected >= 0 && this.played >= this.expected && this.sources.size === 0) {
      this.expected = -1
      this.onDone(this.id)
    }
  }
}
