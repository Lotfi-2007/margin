import { describe, expect, it } from 'vitest'
import { EventEmitter } from 'events'
import { FluxConnection, fluxUrl, type FluxTurn } from './flux'

class FakeWS extends EventEmitter {
  static last: FakeWS
  sent: unknown[] = []
  readyState = 0
  constructor(public url: string, public opts: { headers: Record<string, string> }) {
    super()
    FakeWS.last = this
  }
  send(d: unknown): void {
    this.sent.push(d)
  }
  close(): void {
    this.readyState = 3
    this.emit('close')
  }
  open(): void {
    this.readyState = 1
    this.emit('open')
  }
  say(m: object): void {
    this.emit('message', Buffer.from(JSON.stringify(m)))
  }
}
const make = (lang = 'en'): FluxConnection => new FluxConnection('k', lang, FakeWS as never)
const params = (l: string): URLSearchParams => new URL(fluxUrl(l)!).searchParams

describe('fluxUrl', () => {
  it('uses the English model for English', () => {
    expect(fluxUrl('en')).toMatch(/^wss:\/\/api\.deepgram\.com\/v2\/listen\?/)
    expect(Object.fromEntries(params('en'))).toEqual({ model: 'flux-general-en', encoding: 'linear16', sample_rate: '16000', eot_threshold: '0.7', eager_eot_threshold: '0.5', redact_usage: 'true' })
  })
  it('uses the multilingual model with a hint for its other languages', () => {
    for (const l of ['fr', 'fr-CA']) expect(Object.fromEntries(params(l))).toMatchObject({ model: 'flux-general-multi', language_hint: 'fr' })
  })
  it('is null for a language Flux does not know', () => {
    expect(fluxUrl('ar')).toBeNull()
  })
})

describe('FluxConnection', () => {
  it('turns TurnInfo messages into turns and ignores everything else', () => {
    const c = make()
    const got: FluxTurn[] = []
    c.on('turn', (t) => got.push(t))
    FakeWS.last.open()
    FakeWS.last.say({ type: 'Connected' })
    FakeWS.last.emit('message', Buffer.from('{oops'))
    FakeWS.last.say({ type: 'TurnInfo', event: 'StartOfTurn', turn_index: 2, transcript: 'Hi I', words: [{ word: 'Hi', confidence: 0.95 }, { word: 'I', confidence: 0.92 }] })
    FakeWS.last.say({ type: 'TurnInfo', event: 'SomethingNew', turn_index: 2, transcript: 'x' })
    expect(got).toEqual([{ event: 'StartOfTurn', turn: 2, transcript: 'Hi I', words: [{ word: 'Hi', confidence: 0.95 }, { word: 'I', confidence: 0.92 }] }])
  })

  it('delivers audio sent before the socket opens, in order', () => {
    const c = make()
    c.send(Buffer.from([1]))
    c.send(Buffer.from([2]))
    expect(FakeWS.last.sent).toEqual([])
    FakeWS.last.open()
    c.send(Buffer.from([3]))
    expect(FakeWS.last.sent).toEqual([Buffer.from([1]), Buffer.from([2]), Buffer.from([3])])
  })

  it('passes on the names to listen for, at once or when the socket opens, and only when they changed', () => {
    const c = make()
    c.hint(['Yacine'])
    expect(FakeWS.last.sent).toEqual([])
    FakeWS.last.open()
    c.hint(['Yacine'])
    c.hint(['Yacine', 'DeepSeek'])
    expect(FakeWS.last.sent).toEqual(['{"type":"Configure","keyterms":["Yacine"]}', '{"type":"Configure","keyterms":["Yacine","DeepSeek"]}'])
    const closed: unknown[] = []
    c.on('closed', (e) => closed.push(e))
    FakeWS.last.say({ type: 'ConfigureFailure', code: 'X' })
    expect(closed).toEqual([])
  })

  it('explains a rejected key', () => {
    const c = make()
    let err: Error | null = null
    c.on('closed', (e) => (err = e))
    FakeWS.last.emit('unexpected-response', {}, { statusCode: 401 })
    expect(err!.message).toBe('Deepgram rejected the API key. Check it in Settings.')
  })

  it('reports a fatal error once, and nothing after close()', () => {
    const c = make()
    const closed: unknown[] = []
    c.on('closed', (e) => closed.push(e))
    FakeWS.last.open()
    FakeWS.last.say({ type: 'Error', code: 'X', description: 'bad' })
    FakeWS.last.close()
    expect(closed).toHaveLength(1)
    const d = make()
    d.on('closed', (e) => closed.push(e))
    FakeWS.last.open()
    d.close()
    expect(closed).toHaveLength(1)
    expect(FakeWS.last.sent.at(-1)).toBe('{"type":"CloseStream"}')
  })

  it('counts seconds of audio', () => {
    const c = make()
    FakeWS.last.open()
    c.send(Buffer.alloc(32000))
    expect(c.audioSeconds).toBe(1)
  })
})
