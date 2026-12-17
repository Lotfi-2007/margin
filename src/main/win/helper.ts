import { EventEmitter } from 'events'
import type { Readable, Writable } from 'stream'

export interface ChildLike extends EventEmitter {
  stdout: Readable
  stderr: Readable
  stdin: Writable
  kill(): void
}

interface Pending {
  resolve(v: unknown): void
  reject(e: Error): void
  timer: NodeJS.Timeout
}

export interface UiaElement {
  id: number
  name: string
  role: string
  x: number
  y: number
  w: number
  h: number
}

/**
 * Client for the PowerShell/C# sidecar (resources/win-helper.ps1).
 * JSON lines both ways; emits 'key' (vk, down) for global key state changes, and
 * 'hands' when the user moves the mouse or types while that is being watched.
 */
export class WinHelper extends EventEmitter {
  private child: ChildLike | null = null
  private pending = new Map<number, Pending>()
  private nextId = 1
  private buf = ''
  private stopped = false
  private readonly timeoutMs: number
  private readonly restartDelayMs: number

  constructor(
    private readonly spawnChild: () => ChildLike,
    opts: { timeoutMs?: number; restartDelayMs?: number } = {}
  ) {
    super()
    this.timeoutMs = opts.timeoutMs ?? 10_000
    this.restartDelayMs = opts.restartDelayMs ?? 1500
  }

  async start(opts: { waitReady?: boolean } = {}): Promise<void> {
    this.stopped = false
    this.launch()
    if (opts.waitReady !== false) await this.call('ping', {}, 30_000)
  }

  private launch(): void {
    const child = this.spawnChild()
    this.child = child
    this.buf = ''
    child.stdout.on('data', (b: Buffer) => this.onData(b.toString('utf8')))
    child.stderr.on('data', (b: Buffer) => this.emit('log', b.toString('utf8')))
    child.on('exit', () => {
      if (this.child !== child) return
      this.child = null
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer)
        p.reject(new Error('Windows helper stopped'))
        this.pending.delete(id)
      }
      if (!this.stopped) setTimeout(() => !this.stopped && this.launch(), this.restartDelayMs)
    })
    child.on('error', (e) => this.emit('log', String(e)))
  }

  private onData(text: string): void {
    this.buf += text
    let idx: number
    while ((idx = this.buf.indexOf('\n')) !== -1) {
      const line = this.buf.slice(0, idx).trim()
      this.buf = this.buf.slice(idx + 1)
      if (!line) continue
      let msg: any
      try {
        msg = JSON.parse(line)
      } catch {
        this.emit('log', line)
        continue
      }
      if (msg.event === 'key') {
        this.emit('key', msg.vk, msg.down)
        continue
      }
      if (msg.event === 'hands') {
        this.emit('hands')
        continue
      }
      const p = this.pending.get(msg.id)
      if (!p) continue
      clearTimeout(p.timer)
      this.pending.delete(msg.id)
      if (msg.ok) p.resolve(msg.result)
      else p.reject(new Error(msg.error || 'Windows helper error'))
    }
  }

  call<T = unknown>(cmd: string, args: object = {}, timeoutMs = this.timeoutMs): Promise<T> {
    const child = this.child
    if (!child) return Promise.reject(new Error('Windows helper is not running'))
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Windows helper timed out on "${cmd}"`))
      }, timeoutMs)
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      child.stdin.write(JSON.stringify({ id, cmd, args }) + '\n')
    })
  }

  stop(): void {
    this.stopped = true
    this.child?.kill()
    this.child = null
  }
}
