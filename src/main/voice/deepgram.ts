import { EventEmitter } from 'events'
import WebSocket from 'ws'

interface WsLike extends EventEmitter {
  readyState: number
  send(data: unknown): void
  close(): void
}

type WsCtor = new (url: string, opts: { headers: Record<string, string> }) => WsLike

export function deepgramUrl(language: string): string {
  const q = new URLSearchParams({
    model: 'nova-3',
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    interim_results: 'true',
    smart_format: 'true',
    language
  })
  return `wss://api.deepgram.com/v1/listen?${q}`
}

/** One push-to-talk utterance streamed to Deepgram. Emits 'interim' with the running transcript. */
export class DeepgramSession extends EventEmitter {
  private ws: WsLike
  private queue: unknown[] = []
  private finals: string[] = []
  private partial = ''
  private error: Error | null = null
  private closed = false
  private readonly finishTimeoutMs: number

  constructor(key: string, language: string, WS: WsCtor = WebSocket as unknown as WsCtor, opts: { finishTimeoutMs?: number } = {}) {
    super()
    this.finishTimeoutMs = opts.finishTimeoutMs ?? 2000
    this.ws = new WS(deepgramUrl(language), { headers: { Authorization: `Token ${key}` } })
    this.ws.on('open', () => {
      for (const q of this.queue) this.ws.send(q)
      this.queue = []
    })
    this.ws.on('message', (data: Buffer) => this.onMessage(data))
    this.ws.on('unexpected-response', (_req: unknown, res: { statusCode?: number }) => {
      const code = res?.statusCode ?? 0
      this.error = new Error(
        code === 401 || code === 403
          ? 'Deepgram rejected the API key. Check it in Settings.'
          : `Deepgram refused the connection (${code}).`
      )
      this.closed = true
      this.emit('closed')
    })
    this.ws.on('error', (e: Error) => {
      if (!this.error) this.error = new Error(`Voice connection failed: ${e.message}`)
    })
    this.ws.on('close', () => {
      this.closed = true
      this.emit('closed')
    })
  }

  private onMessage(data: Buffer): void {
    let msg: any
    try {
      msg = JSON.parse(data.toString())
    } catch {
      return
    }
    if (msg.type !== 'Results') return
    const text: string = msg.channel?.alternatives?.[0]?.transcript ?? ''
    if (msg.is_final) {
      if (text) this.finals.push(text)
      this.partial = ''
    } else {
      this.partial = text
    }
    this.emit('interim', this.text())
  }

  private text(): string {
    return [...this.finals, this.partial].filter(Boolean).join(' ').trim()
  }

  /** Seconds of audio sent so far (16 kHz, 16-bit mono), which is what Deepgram bills. */
  get audioSeconds(): number {
    return this.bytesSent / 32000
  }
  private bytesSent = 0

  send(pcm: Buffer): void {
    if (this.closed) return
    this.bytesSent += pcm.length
    if (this.ws.readyState === 1) this.ws.send(pcm)
    else this.queue.push(pcm)
  }

  /** Ends the utterance and resolves with the final transcript. */
  finish(): Promise<string> {
    if (this.error) return Promise.reject(this.error)
    return new Promise((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer)
        this.off('closed', done)
        if (this.error && !this.text()) reject(this.error)
        else resolve(this.text())
        try {
          this.ws.close()
        } catch {
          /* already closed */
        }
      }
      const timer = setTimeout(done, this.finishTimeoutMs)
      if (this.closed) return done()
      this.on('closed', done)
      if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'CloseStream' }))
    })
  }

  abort(): void {
    this.closed = true
    try {
      this.ws.close()
    } catch {
      /* ignore */
    }
  }
}
