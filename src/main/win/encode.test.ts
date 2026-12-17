import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ listeners: [] as ((e: unknown, p: any) => void)[], sent: [] as any[], pill: true }))
vi.mock('electron', () => ({
  ipcMain: {
    on: (_ch: string, fn: any) => h.listeners.push(fn),
    removeListener: (_ch: string, fn: any) => (h.listeners = h.listeners.filter((x) => x !== fn))
  }
}))
vi.mock('../windows', () => ({ getPillWindow: () => (h.pill ? { isDestroyed: () => false, webContents: { send: (_ch: string, p: any) => h.sent.push(p) } } : null) }))

import { encodeForAi } from './encode'

const image = () => ({ getSize: () => ({ width: 2, height: 1 }), toBitmap: () => Buffer.alloc(8), toJPEG: vi.fn(() => Buffer.from('jpg')) })
const reply = (req: number, dataUrl: string | null): void => [...h.listeners].forEach((l) => l(null, { req, dataUrl }))
const webp = (s: string): string => `data:image/webp;base64,${Buffer.from(s).toString('base64')}`

beforeEach(() => {
  h.listeners = []
  h.sent.length = 0
  h.pill = true
})

describe('encodeForAi', () => {
  it('uses the WebP the pill window returns', async () => {
    const p = encodeForAi(image() as never)
    expect(h.sent[0]).toMatchObject({ width: 2, height: 1, quality: 0.5 })
    reply(h.sent[0].req, webp('abc'))
    expect(await p).toEqual({ dataUrl: webp('abc'), bytes: 3, format: 'webp' })
    expect(h.listeners).toHaveLength(0)
  })

  it('falls back to JPEG 50 when the pill does not answer in time', async () => {
    const img = image()
    const r = await encodeForAi(img as never, { timeoutMs: 20 })
    expect(r.format).toBe('jpeg')
    expect(img.toJPEG).toHaveBeenCalledWith(50)
  })

  it('falls back when there is no pill window', async () => {
    h.pill = false
    expect((await encodeForAi(image() as never)).format).toBe('jpeg')
  })

  it('falls back when the pill returns something that is not WebP', async () => {
    const p = encodeForAi(image() as never)
    reply(h.sent[0].req, 'data:image/png;base64,AAAA')
    expect((await p).format).toBe('jpeg')
  })

  it('two encodes at once get their own results', async () => {
    const a = encodeForAi(image() as never)
    const b = encodeForAi(image() as never)
    reply(h.sent[1].req, webp('b'))
    reply(h.sent[0].req, webp('a'))
    expect((await a).dataUrl).toBe(webp('a'))
    expect((await b).dataUrl).toBe(webp('b'))
  })
})
