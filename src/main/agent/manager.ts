import { randomUUID } from 'crypto'
import type { ToolCall } from '../ai/deepseek'
import type { Display } from 'electron'
import type { ScreenContext } from '../ask/context'
import type { OcrWord } from '../ask/snap'
import type { AgentStep } from './runner'
import { Steering } from './steering'

export type AgentStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

/** What the live AI already decided to do, with the screen it decided it on. */
export interface Quick {
  calls: ToolCall[]
  /** More was asked for than these do. */
  more: boolean
  /** What the live AI told the user it was doing. */
  reply: string
  /** The window they were looking at when they said it. */
  title: string
  display: Display
  /** The buttons it chose from, by the numbers it knows them by; null when it did not need to see the screen. */
  ctx: ScreenContext | null
  words: Promise<OcrWord[]>
  /** The window that was in front then. */
  hwnd: string
}

export interface AgentInfo {
  id: string
  text: string
  status: AgentStatus
  steps: AgentStep[]
  summary: string
  startedAt: number
  /** Started by voice in live mode: it can be steered while it runs. */
  live?: boolean
  paused?: boolean
  /** Done at once, with nothing to report. */
  quiet?: boolean
  /** Small steps the live AI decided itself. */
  quick?: boolean
}

interface Entry<S> {
  info: AgentInfo
  shot: S
  abort: AbortController
  steering: Steering | null
  quick?: Quick
}

/** Runs agents in the background with a concurrency limit and a queue. */
export class AgentManager<S = unknown> {
  private entries: Entry<S>[] = []

  constructor(
    private readonly deps: {
      maxAgents: () => number
      run: (info: AgentInfo, signal: AbortSignal, shot: S, quick?: Quick) => Promise<string>
      onUpdate: (agents: AgentInfo[]) => void
      onFinish?: (info: AgentInfo) => void
    }
  ) {}

  start(text: string, shot: S, live = false, quick?: Quick): string {
    const info: AgentInfo = { id: randomUUID().slice(0, 8), text, status: 'queued', steps: [], summary: '', startedAt: Date.now() }
    if (live) info.live = true
    if (quick) info.quick = true
    const steering = live
      ? new Steering(() => {
          info.paused = steering?.held ?? false
          this.emit()
        })
      : null
    this.entries.push({ info, shot, abort: new AbortController(), steering, quick })
    this.pump()
    this.emit()
    return info.id
  }

  /** How to steer a live task; null for other tasks, and for finished ones. */
  steering(id: string): Steering | null {
    const e = this.entries.find((x) => x.info.id === id)
    return e && (e.info.status === 'running' || e.info.status === 'queued') ? e.steering : null
  }

  addStep(id: string, step: AgentStep): void {
    const e = this.entries.find((x) => x.info.id === id)
    if (!e) return
    e.info.steps.push(step)
    if (e.info.steps.length > 60) e.info.steps.splice(0, e.info.steps.length - 60)
    this.emit()
  }

  cancel(id: string): void {
    const e = this.entries.find((x) => x.info.id === id)
    if (!e || (e.info.status !== 'running' && e.info.status !== 'queued')) return
    e.abort.abort()
    if (e.info.status === 'queued') e.info.status = 'cancelled'
    this.emit()
    this.pump()
  }

  cancelAll(): void {
    for (const e of this.entries) if (e.info.status === 'running' || e.info.status === 'queued') this.cancel(e.info.id)
  }

  list(): AgentInfo[] {
    return this.entries.map((e) => ({ ...e.info, steps: [...e.info.steps] }))
  }

  running(): number {
    return this.entries.filter((e) => e.info.status === 'running').length
  }

  /** Drops finished agents beyond the most recent `keep`. */
  prune(keep = 8): void {
    const finished = this.entries.filter((e) => !['running', 'queued'].includes(e.info.status))
    const drop = new Set(finished.slice(0, Math.max(0, finished.length - keep)))
    this.entries = this.entries.filter((e) => !drop.has(e))
  }

  private pump(): void {
    while (this.running() < this.deps.maxAgents()) {
      const next = this.entries.find((e) => e.info.status === 'queued')
      if (!next) return
      next.info.status = 'running'
      void this.deps
        .run(next.info, next.abort.signal, next.shot, next.quick)
        .then((summary) => {
          next.info.status = next.abort.signal.aborted ? 'cancelled' : 'done'
          next.info.quiet = !next.abort.signal.aborted && !summary
          next.info.summary = next.abort.signal.aborted ? 'Cancelled.' : summary || 'Done.'
        })
        .catch((e: Error) => {
          next.info.status = next.abort.signal.aborted || e?.name === 'AbortError' ? 'cancelled' : 'failed'
          next.info.summary = next.info.status === 'cancelled' ? 'Cancelled.' : e?.message ?? String(e)
        })
        .finally(() => {
          this.deps.onFinish?.(next.info)
          this.prune()
          this.emit()
          this.pump()
        })
    }
  }

  private emit(): void {
    this.deps.onUpdate(this.list())
  }
}

/** One agent at a time may drive the mouse and keyboard. */
export class InputLock {
  holder: string | null = null
  private waiters: { id: string; resolve: (release: () => void) => void; reject: (e: Error) => void }[] = []

  acquire(id: string): Promise<() => void> {
    if (this.holder === id) return Promise.resolve(() => this.release(id))
    if (this.holder === null) {
      this.holder = id
      return Promise.resolve(() => this.release(id))
    }
    return new Promise((resolve, reject) => this.waiters.push({ id, resolve, reject }))
  }

  private release(id: string): void {
    if (this.holder !== id) return
    const next = this.waiters.shift()
    this.holder = next?.id ?? null
    next?.resolve(() => this.release(next.id))
  }

  releaseAll(): void {
    this.holder = null
    const w = this.waiters
    this.waiters = []
    for (const x of w) x.reject(new Error('Input control was stopped'))
  }
}
