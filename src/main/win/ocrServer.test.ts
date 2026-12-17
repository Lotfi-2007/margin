import { EventEmitter } from 'events'
import { expect, it, vi } from 'vitest'
import { OcrServer } from './ocrServer'

class Child extends EventEmitter {
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  got: string[] = []
  stdin = Object.assign(new EventEmitter(), { write: (s: string) => this.got.push(s) })
  kill = vi.fn()
}

it('reads one after another on the same process, whatever the chunks', async () => {
  const kids: Child[] = []
  const s = new OcrServer(() => (kids.push(new Child()), kids.at(-1)!) as never)
  const a = s.read(0, 0, 10, 10)
  const b = s.read(1, 1, 5, 5)
  expect(kids[0].got).toEqual(['0 0 10 10\n'])
  kids[0].stdout.emit('data', Buffer.from('{"wor'))
  kids[0].stdout.emit('data', Buffer.from('ds":[]}\n'))
  expect(await a).toBe('{"words":[]}')
  expect(kids[0].got[1]).toBe('1 1 5 5\n')
  kids[0].stdout.emit('data', Buffer.from('2\n'))
  expect(await b).toBe('2')
  expect(kids).toHaveLength(1)
})

it('a crash fails that read only; the next one starts it again', async () => {
  const kids: Child[] = []
  const s = new OcrServer(() => (kids.push(new Child()), kids.at(-1)!) as never)
  const a = s.read(0, 0, 10, 10)
  kids[0].emit('exit')
  expect(await a).toBeNull()
  const b = s.read(0, 0, 10, 10)
  kids[1].stdout.emit('data', 'x\n')
  expect(await b).toBe('x')
})

it('a hang is cut off', async () => {
  vi.useFakeTimers()
  const kid = new Child()
  const s = new OcrServer(() => kid as never)
  const a = s.read(0, 0, 10, 10)
  vi.advanceTimersByTime(6001)
  expect(await a).toBeNull()
  expect(kid.kill).toHaveBeenCalled()
  vi.useRealTimers()
})
