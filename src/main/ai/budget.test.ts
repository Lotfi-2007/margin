import { describe, expect, it } from 'vitest'
import { streamWithStallGuard, streamWithThinkingBudget, type StreamFn } from './budget'
import type { StreamChatOptions, StreamEvent } from './deepseek'

const base: StreamChatOptions = { key: 'k', model: 'deepseek-flash', messages: [{ role: 'user', content: 'draw a car' }], effort: 'high' }

/** A model that thinks forever (until aborted) when thinking is on, and answers at once when it is off. */
function slowThinker(calls: StreamChatOptions[]): StreamFn {
  return async function* (opts) {
    calls.push(opts)
    if (opts.effort === 'none') {
      yield { type: 'text', delta: 'title "Car"' }
      return
    }
    yield { type: 'reasoning', delta: 'plan: body, wheels, windows' }
    await new Promise<void>((_, reject) => {
      opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })
  }
}

async function collect(gen: AsyncGenerator<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = []
  for await (const ev of gen) out.push(ev)
  return out
}

describe('streamWithThinkingBudget', () => {
  it('stops thinking when the budget runs out and answers from the notes', async () => {
    const calls: StreamChatOptions[] = []
    let planning = 0
    const t0 = Date.now()
    const events = await collect(streamWithThinkingBudget(slowThinker(calls), base, 60, () => planning++))
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(events.filter((e) => e.type === 'text')).toEqual([{ type: 'text', delta: 'title "Car"' }])
    expect(calls).toHaveLength(2)
    expect(calls[1].effort).toBe('none')
    const last = calls[1].messages[calls[1].messages.length - 1]
    expect(String(last.content)).toContain('plan: body, wheels, windows')
    expect(planning).toBe(1)
  })

  it('keeps the thinking answer when it starts answering in time', async () => {
    const calls: StreamChatOptions[] = []
    const quick: StreamFn = async function* (opts) {
      calls.push(opts)
      yield { type: 'reasoning', delta: 'hm' }
      yield { type: 'text', delta: 'answer' }
    }
    const events = await collect(streamWithThinkingBudget(quick, base, 5000))
    expect(events.map((e) => e.type)).toEqual(['reasoning', 'text'])
    expect(calls).toHaveLength(1)
  })

  it('passes straight through with no thinking', async () => {
    const calls: StreamChatOptions[] = []
    await collect(streamWithThinkingBudget(slowThinker(calls), { ...base, effort: 'none' }, 60))
    expect(calls).toHaveLength(1)
  })

  it('does not retry when the user cancels', async () => {
    const calls: StreamChatOptions[] = []
    const ctl = new AbortController()
    setTimeout(() => ctl.abort(), 20)
    await expect(collect(streamWithThinkingBudget(slowThinker(calls), { ...base, signal: ctl.signal }, 5000))).rejects.toThrow()
    expect(calls).toHaveLength(1)
  })
})

describe('streamWithStallGuard', () => {
  const limits = { firstMs: 40, idleMs: 40, retries: 2 }
  const hang = (signal?: AbortSignal): Promise<never> =>
    new Promise((_, reject) => signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))

  it('retries a request that never starts, then answers', async () => {
    let calls = 0
    const flaky: StreamFn = async function* (opts) {
      calls++
      if (calls < 3) await hang(opts.signal)
      yield { type: 'text', delta: 'hi' }
    }
    const events = await collect(streamWithStallGuard(flaky, base, limits))
    expect(events).toEqual([{ type: 'text', delta: 'hi' }])
    expect(calls).toBe(3)
  })

  it('gives up with a clear error after the retries', async () => {
    const dead: StreamFn = async function* (opts) {
      await hang(opts.signal)
    }
    await expect(collect(streamWithStallGuard(dead, base, limits))).rejects.toThrow(/busy/)
  })

  it('fails clearly when an answer goes silent midway', async () => {
    const half: StreamFn = async function* (opts) {
      yield { type: 'text', delta: 'Half an' }
      await hang(opts.signal)
    }
    await expect(collect(streamWithStallGuard(half, base, limits))).rejects.toThrow(/stopped responding/)
  })
})
