import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { WinHelper, type ChildLike } from './helper'
import { normToPhysical, normToScreen, screenToNorm } from './coords'

function fakeChild(): ChildLike & { stdinLines: string[]; reply(obj: object): void } {
  const ee = new EventEmitter() as any
  ee.stdout = new PassThrough()
  ee.stderr = new PassThrough()
  ee.stdin = new PassThrough()
  ee.stdinLines = []
  ee.stdin.on('data', (b: Buffer) => ee.stdinLines.push(...b.toString().split('\n').filter(Boolean)))
  ee.kill = vi.fn()
  ee.reply = (obj: object) => ee.stdout.write(JSON.stringify(obj) + '\n')
  return ee
}

describe('WinHelper', () => {
  it('matches replies to requests by id, even out of order and split across chunks', async () => {
    const child = fakeChild()
    const h = new WinHelper(() => child)
    await h.start({ waitReady: false })
    const a = h.call<string>('foreground')
    const b = h.call<number>('ping')
    await new Promise((r) => setTimeout(r, 5))
    const [ra, rb] = child.stdinLines.map((l) => JSON.parse(l))
    expect(ra).toMatchObject({ cmd: 'foreground' })
    const text = JSON.stringify({ id: rb.id, ok: true, result: 7 }) + '\n' + JSON.stringify({ id: ra.id, ok: true, result: 'win' }) + '\n'
    ;(child.stdout as PassThrough).write(text.slice(0, 10))
    ;(child.stdout as PassThrough).write(text.slice(10))
    await expect(a).resolves.toBe('win')
    await expect(b).resolves.toBe(7)
  })

  it('rejects with the helper error message', async () => {
    const child = fakeChild()
    const h = new WinHelper(() => child)
    await h.start({ waitReady: false })
    const p = h.call('mouse')
    await new Promise((r) => setTimeout(r, 5))
    const req = JSON.parse(child.stdinLines[0])
    child.reply({ id: req.id, ok: false, error: 'bad coords' })
    await expect(p).rejects.toThrow('bad coords')
  })

  it('emits key events', async () => {
    const child = fakeChild()
    const h = new WinHelper(() => child)
    await h.start({ waitReady: false })
    const seen: [number, boolean][] = []
    h.on('key', (vk: number, down: boolean) => seen.push([vk, down]))
    child.reply({ event: 'key', vk: 162, down: true })
    child.reply({ event: 'key', vk: 162, down: false })
    await new Promise((r) => setTimeout(r, 5))
    expect(seen).toEqual([[162, true], [162, false]])
  })

  it('times out calls that never get a reply', async () => {
    const child = fakeChild()
    const h = new WinHelper(() => child, { timeoutMs: 20 })
    await h.start({ waitReady: false })
    await expect(h.call('uia')).rejects.toThrow(/timed out/)
  })

  it('rejects pending calls and restarts when the helper exits', async () => {
    const children: ReturnType<typeof fakeChild>[] = []
    const h = new WinHelper(() => {
      const c = fakeChild()
      children.push(c)
      return c
    }, { restartDelayMs: 1 })
    await h.start({ waitReady: false })
    const p = h.call('ping')
    children[0].emit('exit', 1)
    await expect(p).rejects.toThrow(/stopped/)
    await new Promise((r) => setTimeout(r, 20))
    expect(children.length).toBe(2)
    h.stop()
  })
})

describe('coords', () => {
  const display = { bounds: { x: 1920, y: 0, width: 1280, height: 800 }, scaleFactor: 1.5 }

  it('maps normalized 0-1000 to DIP screen coordinates', () => {
    expect(normToScreen(display, 500, 250)).toEqual({ x: 1920 + 640, y: 200 })
  })

  it('maps normalized to physical pixels', () => {
    expect(normToPhysical(display, 500, 250)).toEqual({ x: (1920 + 640) * 1.5, y: 300 })
  })

  it('clamps out-of-range values and inverts with screenToNorm', () => {
    expect(normToScreen(display, 1500, -20)).toEqual({ x: 1920 + 1280, y: 0 })
    expect(screenToNorm(display, 1920 + 640, 200)).toEqual({ x: 500, y: 250 })
  })
})
