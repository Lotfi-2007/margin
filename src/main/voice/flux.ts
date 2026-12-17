import { EventEmitter } from 'events'
import WebSocket from 'ws'

type WsLike = EventEmitter & { readyState: number; send(data: unknown): void; close(): void }
type WsCtor = new (url: string, opts: { headers: Record<string, string> }) => WsLike

const EVENTS = ['StartOfTurn', 'Update', 'EagerEndOfTurn', 'TurnResumed', 'EndOfTurn'] as const
export type FluxEvent = (typeof EVENTS)[number]

export interface FluxTurn {
  event: FluxEvent
  turn: number
  transcript: string
  words: { word: string; confidence: number }[]
}

/** Languages of Deepgram's multilingual Flux model besides English. */
const MULTI = new Set(['es', 'fr', 'de', 'hi', 'ru', 'pt', 'ja', 'it', 'nl'])

/** The address of a live listening session, or null when Flux does not support the language. */
export function fluxUrl(language: string): string | null {
  const lang = language.slice(0, 2).toLowerCase()
  if (lang !== 'en' && !MULTI.has(lang)) return null
  const q = new URLSearchParams({
    model: lang === 'en' ? 'flux-general-en' : 'flux-general-multi',
    encoding: 'linear16',
    sample_rate: '16000',
    eot_threshold: '0.7',
    // Lets a reply start while the last words are still settling; taken back if the user goes on (TurnResumed).
    eager_eot_threshold: '0.5',
    // Names from the screen are sent as hints: keep them out of Deepgram's usage records.
    redact_usage: 'true'
  })
  if (lang !== 'en') q.set('language_hint', lang)
  return `wss://api.deepgram.com/v2/listen?${q}`
}

/**
 * One open ear: microphone audio in, turn events out. Flux decides from the words themselves when the user starts and
 * finishes, so it only reports a turn when it has recognized some.
 * Emits 'open', 'turn' (FluxTurn) and 'closed' (Error | null), the last only when it was not closed on purpose.
 */
export class FluxConnection extends EventEmitter {
  private ws: WsLike
  private queue: Buffer[] = []
  private over = false
  private bytes = 0
  private hints = ''

  constructor(key: string, language: string, WS: WsCtor = WebSocket as unknown as WsCtor) {
    super()
    const url = fluxUrl(language)
    if (!url) throw new Error("Live mode doesn't work in this language yet.")
    this.ws = new WS(url, { headers: { Authorization: `Token ${key}` } })
    this.ws.on('open', () => {
      if (this.over) return
      if (this.hints) this.ws.send(this.hints)
      for (const q of this.queue) this.ws.send(q)
      this.queue = []
      this.emit('open')
    })
    this.ws.on('message', (data: Buffer) => this.onMessage(data))
    this.ws.on('unexpected-response', (_req: unknown, res: { statusCode?: number }) => {
      const code = res?.statusCode ?? 0
      this.fail(new Error(code === 401 || code === 403 ? 'Deepgram rejected the API key. Check it in Settings.' : `Deepgram refused the connection (${code}).`))
    })
    this.ws.on('error', (e: Error) => this.fail(new Error(`Voice connection failed: ${e.message}`)))
    this.ws.on('close', () => this.fail(null))
  }

  private fail(e: Error | null): void {
    if (this.over) return
    this.over = true
    this.emit('closed', e)
    try {
      this.ws.close()
    } catch {
      /* already closed */
    }
  }

  private onMessage(data: Buffer): void {
    if (this.over) return
    let m: any
    try {
      m = JSON.parse(data.toString())
    } catch {
      return
    }
    if (m.type === 'Error') return this.fail(new Error(`Deepgram stopped listening: ${m.description ?? m.code ?? 'unknown error'}`))
    if (m.type !== 'TurnInfo' || !EVENTS.includes(m.event)) return
    const words = Array.isArray(m.words) ? m.words.map((w: any) => ({ word: String(w.word ?? ''), confidence: Number(w.confidence ?? 0) })) : []
    this.emit('turn', { event: m.event, turn: Number(m.turn_index ?? 0), transcript: String(m.transcript ?? '').trim(), words } satisfies FluxTurn)
  }

  /** Names to listen for. They count from the next words on, even in the middle of a sentence. */
  hint(keyterms: string[]): void {
    const message = JSON.stringify({ type: 'Configure', keyterms })
    if (this.over || message === this.hints) return
    this.hints = message
    if (this.ws.readyState === 1) this.ws.send(message)
  }

  /** Seconds of audio sent (16 kHz, 16-bit mono), which is what Deepgram bills. */
  get audioSeconds(): number {
    return this.bytes / 32000
  }

  send(pcm: Buffer): void {
    if (this.over) return
    this.bytes += pcm.length
    if (this.ws.readyState === 1) this.ws.send(pcm)
    else this.queue.push(pcm)
  }

  close(): void {
    if (this.over) return
    this.over = true
    try {
      if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'CloseStream' }))
      this.ws.close()
    } catch {
      /* already closed */
    }
  }
}
