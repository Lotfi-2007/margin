import { describe, expect, it, vi } from 'vitest'
import type { StreamFn } from '../ai/budget'
import { decideRoute, guessRoute, parseRoute, routeMessages, routerSystem } from './route'

const says = (text: string): StreamFn => async function* () {
  yield { type: 'text', delta: text }
}
const base = { key: 'k', model: 'm', question: 'q', agentsAllowed: true }

describe('decideRoute', () => {
  it('uses the one word the router answers', async () => {
    expect(await decideRoute({ ...base, stream: says('draw') })).toBe('draw')
    expect(await decideRoute({ ...base, stream: says(' Text.') })).toBe('text')
    expect(await decideRoute({ ...base, stream: says('agent') })).toBe('agent')
  })

  it('never hands off when "Do it for me" is off', async () => {
    expect(await decideRoute({ ...base, agentsAllowed: false, stream: says('agent') })).toBe('text')
    expect(routerSystem(false)).not.toContain('agent =')
  })

  it('falls back to the local guess when the router fails or rambles', async () => {
    const broken: StreamFn = async function* () {
      throw new Error('offline')
    }
    expect(await decideRoute({ ...base, question: 'draw a car', stream: broken })).toBe('draw')
    expect(await decideRoute({ ...base, question: 'what is the capital of Peru?', stream: broken })).toBe('text')
    expect(await decideRoute({ ...base, question: 'open spotify', stream: says('I think') })).toBe('agent')
  })

  it('does not wait for a slow router', async () => {
    const slow: StreamFn = async function* (o) {
      await new Promise((_, rej) => o.signal?.addEventListener('abort', () => rej(new DOMException('x', 'AbortError'))))
    }
    vi.useFakeTimers()
    const r = decideRoute({ ...base, question: 'tell me a joke', stream: slow })
    await vi.advanceTimersByTimeAsync(2600)
    expect(await r).toBe('text')
    vi.useRealTimers()
  })
})

describe('guessRoute', () => {
  it.each([
    ['draw a car', 'draw'],
    ['show me a 3D model of a bicycle', 'draw'],
    ['circle the 3D button', 'text'],
    ['hi there', 'text'],
    ['rename these files', 'agent']
  ])('"%s" -> %s', (q, want) => expect(guessRoute(q, true)).toBe(want))
})

it('parseRoute rejects anything that is not a route', () => {
  expect(parseRoute('', true)).toBeNull()
  expect(parseRoute('drawing', true)).toBeNull()
})

it('tells the router about earlier questions and attached files', () => {
  const [, user] = routeMessages({ question: 'in 3D', agentsAllowed: true, earlier: [{ question: 'how does a pump work?', drawn: true }], files: ['a.png'] })
  expect(user.content).toContain('how does a pump work? (answered with a drawing)')
  expect(user.content).toContain('a.png')
})
