import { spawn } from 'child_process'
import type { ChildLike } from './helper'

interface Job {
  region: string
  resolve: (json: string | null) => void
}

const TIMEOUT_MS = 6000

/**
 * A text reader that stays running. Starting PowerShell and Windows' text recognition anew took about 0.6 s of every
 * 0.85 s read. Reads are done one at a time, in order; null means it failed (the caller shows no text then).
 */
export class OcrServer {
  private child: ChildLike | null = null
  private jobs: Job[] = []
  private buf = ''
  private timer: NodeJS.Timeout | null = null

  constructor(private readonly start: () => ChildLike) {}

  read(x: number, y: number, w: number, h: number): Promise<string | null> {
    return new Promise((resolve) => {
      this.jobs.push({ region: `${x} ${y} ${w} ${h}`, resolve })
      if (this.jobs.length === 1) this.next()
    })
  }

  private next(): void {
    const job = this.jobs[0]
    if (!job) return
    try {
      this.child ??= this.launch()
      this.timer = setTimeout(() => this.reset(), TIMEOUT_MS)
      this.child.stdin.write(`${job.region}\n`)
    } catch {
      this.reset()
    }
  }

  private finish(result: string | null): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.jobs.shift()?.resolve(result)
    this.next()
  }

  private launch(): ChildLike {
    const child = this.start()
    this.buf = ''
    child.stdout.setEncoding?.('utf8')
    child.stdout.on('data', (b: Buffer | string) => {
      if (this.child !== child) return
      this.buf += b.toString()
      let i: number
      while ((i = this.buf.indexOf('\n')) !== -1) {
        const line = this.buf.slice(0, i).replace(/^\uFEFF/, '').trim()
        this.buf = this.buf.slice(i + 1)
        if (line && this.jobs.length) this.finish(line)
      }
    })
    const gone = (): void => {
      if (this.child === child) this.reset()
    }
    child.on('exit', gone)
    child.on('error', gone)
    child.stdin.on('error', gone)
    return child
  }

  /** It died or hung: give up on this read and start a new one for the next. */
  private reset(): void {
    const c = this.child
    this.child = null
    c?.kill()
    if (this.jobs.length) this.finish(null)
  }

  stop(): void {
    const c = this.child
    this.child = null
    c?.kill()
    const jobs = this.jobs
    this.jobs = []
    if (this.timer) clearTimeout(this.timer)
    jobs.forEach((j) => j.resolve(null))
  }
}

let server: OcrServer | null = null

export function ocrServer(script: string): OcrServer {
  server ??= new OcrServer(
    () => spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Serve'], { windowsHide: true }) as unknown as ChildLike
  )
  return server
}

export function stopOcr(): void {
  server?.stop()
  server = null
}
