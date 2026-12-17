import { describe, expect, it } from 'vitest'
import { EventEmitter } from 'events'
import { DeepgramSession, deepgramUrl } from './deepgram'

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
  result(text: string, isFinal: boolean): void {
    this.emit('message', Buffer.from(JSON.stringify({ type: 'Results', is_final: isFinal, channel: { alternatives: [{ transcript: text }] } })))
  }
}

describe('DeepgramSession', () => {
  it('connects with the live params and token auth', () => {
    new DeepgramSession('dg-key', 'fr', FakeWS as never)
    const u = new URL(FakeWS.last.url)
    expect(u.origin + u.pathname).toBe('wss://api.deepgram.com/v1/listen')
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      model: 'nova-3',
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      interim_results: 'true',
      smart_format: 'true',
      language: 'fr'
    })
    expect(FakeWS.last.opts.headers.Authorization).toBe('Token dg-key')
  })

  it('buffers audio until open, then streams it', () => {
    const s = new DeepgramSession('k', 'en', FakeWS as never)
    s.send(Buffer.from([1, 2]))
    expect(FakeWS.last.sent).toEqual([])
    FakeWS.last.open()
    s.send(Buffer.from([3]))
    expect(FakeWS.last.sent.length).toBe(2)
  })

  it('emits running interim text and joins finals in order', async () => {
    const s = new DeepgramSession('k', 'en', FakeWS as never)
    const interims: string[] = []
    s.on('interim', (t: string) => interims.push(t))
    FakeWS.last.open()
    FakeWS.last.result('how does', false)
    FakeWS.last.result('how does a', true)
    FakeWS.last.result('heat pump', false)
    FakeWS.last.result('heat pump work', true)
    const done = s.finish()
    expect(FakeWS.last.sent.at(-1)).toBe(JSON.stringify({ type: 'CloseStream' }))
    FakeWS.last.close()
    await expect(done).resolves.toBe('how does a heat pump work')
    expect(interims).toContain('how does a heat pump')
  })

  it('falls back to the latest partial text when it times out', async () => {
    const s = new DeepgramSession('k', 'en', FakeWS as never, { finishTimeoutMs: 20 })
    FakeWS.last.open()
    FakeWS.last.result('open my', true)
    FakeWS.last.result('downloads', false)
    await expect(s.finish()).resolves.toBe('open my downloads')
  })

  it('rejects with a readable error when the key is refused', async () => {
    const s = new DeepgramSession('bad', 'en', FakeWS as never)
    FakeWS.last.emit('unexpected-response', {}, { statusCode: 401 })
    await expect(s.finish()).rejects.toThrow(/Deepgram rejected/)
  })

  it('builds the URL helper deterministically', () => {
    expect(deepgramUrl('en')).toContain('model=nova-3')
  })
})
