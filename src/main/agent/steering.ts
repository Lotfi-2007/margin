/**
 * Lets the user steer a task while it runs: add to it, correct it, hold it still, or take the mouse back.
 * The agent loop asks it before every step and every action.
 */
export class Steering {
  private news: string[] = []
  private holds = new Set<string>()
  private waiters: (() => void)[] = []
  private step: AbortController | null = null
  /** The screen changed under the agent (the user used it), so what it planned no longer holds. */
  private stale = false

  constructor(private readonly onChange: () => void = () => {}) {}

  /** Something new from the user. The AI call in progress is dropped, so the very next action already follows it. */
  tell(text: string): void {
    this.news.push(text)
    this.step?.abort()
    this.holds.delete('user')
    this.wake()
  }

  hold(why: 'user' | 'hands'): void {
    if (this.holds.has(why)) return
    this.holds.add(why)
    if (why === 'hands') this.stale = true
    this.onChange()
  }

  release(why: 'user' | 'hands'): void {
    if (this.holds.delete(why)) this.wake()
  }

  private wake(): void {
    if (!this.holds.size) {
      const w = this.waiters
      this.waiters = []
      w.forEach((f) => f())
    }
    this.onChange()
  }

  get held(): boolean {
    return this.holds.size > 0
  }

  /** Resolves when nothing holds the task, or when it is cancelled. */
  ready(signal: AbortSignal): Promise<void> {
    if (!this.holds.size || signal.aborted) return Promise.resolve()
    return new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true })
      this.waiters.push(resolve)
    })
  }

  hasNews(): boolean {
    return this.news.length > 0 || this.stale
  }

  /** The user said something new (not just used the PC). */
  told(): boolean {
    return this.news.length > 0
  }

  /** The user just allowed an action: the hand that clicked Allow is not a reason to drop it. */
  allowed(): void {
    this.stale = false
  }

  take(): { news: string[]; stale: boolean } {
    const r = { news: this.news, stale: this.stale }
    this.news = []
    this.stale = false
    return r
  }

  /** A signal for one AI call: ends with the task, or when the user says something new. */
  forStep(signal: AbortSignal): { signal: AbortSignal; done: () => void } {
    const ctl = new AbortController()
    const stop = (): void => ctl.abort()
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop)
    this.step = ctl
    return {
      signal: ctl.signal,
      done: () => {
        signal.removeEventListener('abort', stop)
        if (this.step === ctl) this.step = null
      }
    }
  }
}
