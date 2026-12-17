import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage, StreamEvent } from '../ai/deepseek'
import { runAgent, type AgentDeps } from './runner'
import { Steering } from './steering'

const calls = (...c: [string, object][]): StreamEvent => ({ type: 'tool_calls', calls: c.map(([name, a], i) => ({ id: `${name}${i}`, name, arguments: JSON.stringify(a) })) })
const say = (delta: string): StreamEvent => ({ type: 'text', delta })
const task = { id: 't', system: 's', content: [{ type: 'text' as const, text: 'do it' }] }
const textOf = (m: ChatMessage[]): string => JSON.stringify(m)

function setup(rounds: (StreamEvent[] | ((s: AbortSignal) => AsyncGenerator<StreamEvent>))[], over: Partial<AgentDeps> = {}) {
  const steering = new Steering()
  const done: string[] = []
  const seen: ChatMessage[][] = []
  const struggling: boolean[] = []
  let r = 0
  let looks = 0
  const deps: AgentDeps = {
    chat: async function* (m, signal, hard) {
      seen.push(structuredClone(m))
      struggling.push(!!hard)
      const x = rounds[r++]
      if (typeof x === 'function') yield* x(signal)
      else yield* x
    },
    exec: async (c) => {
      done.push(c.name)
      return { text: 'ok' }
    },
    approve: async () => ({ decision: 'allow' }),
    classify: () => ({ risk: 'safe', reason: '' }),
    onStep: () => {},
    signal: new AbortController().signal,
    steering,
    observe: async () => ({ text: `screen ${++looks}`, image: { type: 'image_url', image_url: { url: `img${looks}` } } }),
    ...over
  }
  return { steering, done, seen, struggling, deps, looks: () => looks }
}

describe('a quick action (already decided by the live AI)', () => {
  const quick = { ...task, first: [{ id: 'q0', name: 'mouse', arguments: '{"on":"e8"}' }, { id: 'q1', name: 'press_keys', arguments: '{}' }] }

  it('is done at once, without asking the AI at all', async () => {
    const t = setup([])
    expect(await runAgent(quick, t.deps)).toEqual({ summary: '' })
    expect(t.done).toEqual(['mouse', 'press_keys'])
    expect(t.seen).toHaveLength(0)
    expect(t.looks()).toBe(0)
  })

  it('goes on from there when that was only the start of it', async () => {
    const t = setup([[calls(['type_text', {}])], [say('Typed, not published.')]])
    expect((await runAgent({ ...quick, first: quick.first.slice(0, 1), more: true }, t.deps)).summary).toBe('Typed, not published.')
    expect(t.done).toEqual(['mouse', 'type_text'])
    expect(textOf(t.seen[0])).toContain('screen 1')
  })

  it('says nothing when it turns out that nothing was left', async () => {
    const t = setup([[say('ok')]])
    expect((await runAgent({ ...quick, more: true }, t.deps)).summary).toBe('')
    expect(t.done).toEqual(['mouse', 'press_keys'])
    const v = setup([[calls(['mouse', {}])], [say('ok')]])
    expect((await runAgent({ ...quick, more: true }, v.deps)).summary).toBe('')
    const u = setup([[say('I can\'t find the second tab.')]])
    expect((await runAgent({ ...quick, more: true }, u.deps)).summary).toBe("I can't find the second tab.")
  })

  it('still opens the next thing when closing a page brought another window up', async () => {
    const t = setup([])
    t.deps.exec = async (c) => (t.done.push(c.name), { text: 'ok', changed: true })
    const first = [{ id: 'q0', name: 'press_keys', arguments: '{}' }, { id: 'q1', name: 'open', arguments: '{}' }]
    expect((await runAgent({ ...task, first }, t.deps)).summary).toBe('')
    expect(t.done).toEqual(['press_keys', 'open'])
  })

  it('goes on as an ordinary task when it fails', async () => {
    const t = setup([[calls(['mouse', {}])], [say('Liked it.')]])
    let n = 0
    t.deps.exec = async (c) => {
      t.done.push(c.name)
      if (!n++) throw new Error('There is no element e8')
      return { text: 'ok' }
    }
    expect((await runAgent(quick, t.deps)).summary).toBe('Liked it.')
    expect(t.done).toEqual(['mouse', 'mouse'])
    expect(textOf(t.seen[0])).toMatch(/no element e8/)
    expect(textOf(t.seen[0])).toContain('screen 1')
  })

  it('goes on when the window changed halfway, but not when it changed at the end', async () => {
    const t = setup([[say('Done.')]])
    t.deps.exec = async (c) => (t.done.push(c.name), { text: 'ok', changed: true })
    expect((await runAgent(quick, t.deps)).summary).toBe('Done.')
    const u = setup([])
    u.deps.exec = async () => ({ text: 'ok', changed: true })
    expect((await runAgent({ ...quick, first: quick.first.slice(0, 1) }, u.deps)).summary).toBe('')
  })

  it('gives up after a few steps instead of trying everything', async () => {
    const t = setup(Array.from({ length: 30 }, () => [calls(['mouse', {}])]))
    expect((await runAgent({ ...quick, more: true, maxSteps: 6 }, t.deps)).summary).toMatch(/couldn't finish/)
    expect(t.seen.length).toBeLessThan(7)
  })

  it('is told no, without bothering the user, when it reaches for the wrong tool', async () => {
    const asked: string[] = []
    const t = setup([[calls(['run_command', {}])], [say('Used the mouse instead.')]], { refuse: (c) => (c.name === 'run_command' ? 'Use the tools for the screen.' : null), approve: async (c) => (asked.push(c.name), { decision: 'allow' }) })
    await runAgent(task, t.deps)
    expect(asked).toEqual([])
    expect(t.done).toEqual([])
    expect(textOf(t.seen[1])).toContain('Use the tools for the screen.')
  })

  it('does not ask again about what the user just told it to do, only about what is always sensitive', async () => {
    const asked: string[] = []
    const t = setup([], { classify: () => ({ risk: 'ask', reason: 'Submitting' }), approve: async (c) => (asked.push(c.name), { decision: 'deny' }) })
    expect((await runAgent({ ...quick, ordered: true }, t.deps)).summary).toBe('')
    expect(asked).toEqual([])
    // The steps after those were not ordered one by one.
    const u = setup([[calls(['mouse', {}])], [say('ok')]], { classify: () => ({ risk: 'ask', reason: 'Submitting' }), approve: async (c) => (asked.push(c.name), { decision: 'deny' }) })
    await runAgent({ ...quick, ordered: true, more: true }, u.deps)
    expect(asked).toEqual(['mouse'])
  })

  it('still asks before anything sensitive, and drops it when refused', async () => {
    const asked: string[] = []
    const t = setup([], { classify: () => ({ risk: 'always', reason: 'Sending' }), approve: async (c) => (asked.push(c.name), { decision: 'deny' }) })
    expect((await runAgent(quick, t.deps)).summary).toBe('Okay, I left it.')
    expect(asked).toEqual(['mouse'])
    expect(t.done).toEqual([])
  })

  it('goes on when the user added something meanwhile', async () => {
    const t = setup([[say('Both done.')]])
    t.deps.exec = async (c) => {
      if (c.name === 'press_keys') t.steering.tell('and subscribe')
      return { text: 'ok' }
    }
    expect((await runAgent(quick, t.deps)).summary).toBe('Both done.')
    expect(textOf(t.seen[0])).toContain('and subscribe')
  })
})

describe('a live task', () => {
  it('gets the new screen with the result of each step, without asking for it', async () => {
    const t = setup([[calls(['mouse', {}], ['type_text', {}], ['press_keys', {}])], [say('Done.')]])
    const r = await runAgent(task, t.deps)
    expect(r.summary).toBe('Done.')
    expect(t.done).toEqual(['mouse', 'type_text', 'press_keys'])
    expect(t.looks()).toBe(1)
    expect(textOf(t.seen[1])).toContain('screen 1')
  })

  it('does not look after steps that leave the screen alone', async () => {
    const t = setup([[calls(['list_dir', {}])], [say('Done.')]])
    await runAgent(task, t.deps)
    expect(t.looks()).toBe(0)
  })

  it('drops the rest of a step when the window changed', async () => {
    const t = setup([[calls(['mouse', {}], ['type_text', {}])], [say('Done.')]])
    t.deps.exec = async (c) => {
      t.done.push(c.name)
      return { text: 'ok', changed: c.name === 'mouse' }
    }
    await runAgent(task, t.deps)
    expect(t.done).toEqual(['mouse'])
    expect(textOf(t.seen[1])).toMatch(/Not done: the window changed/)
  })

  it('drops the rest of a step after a failure, and thinks harder after two failed steps', async () => {
    const t = setup([[calls(['mouse', {}], ['type_text', {}])], [calls(['mouse', {}])], [say('Done.')]])
    t.deps.exec = async (c) => {
      t.done.push(c.name)
      throw new Error('nope')
    }
    await runAgent(task, t.deps)
    expect(t.done).toEqual(['mouse', 'mouse'])
    expect(t.struggling).toEqual([false, false, true])
  })

  it('hears what the user adds before the next step', async () => {
    const t = setup([[calls(['list_dir', {}])], [say('Done.')]])
    t.deps.exec = async () => {
      t.steering.tell('also email it to Sara')
      return { text: 'ok' }
    }
    await runAgent(task, t.deps)
    expect(textOf(t.seen[1])).toContain('also email it to Sara')
  })

  it('a correction drops the AI call in progress and the actions still to do', async () => {
    const t = setup([
      async function* (signal) {
        yield say('Opening the wrong one')
        t.steering.tell('no, the other one')
        if (signal.aborted) throw new DOMException('x', 'AbortError')
        yield calls(['mouse', {}])
      },
      [calls(['mouse', {}], ['type_text', {}])],
      [say('Done.')]
    ])
    t.deps.exec = async (c) => {
      t.done.push(c.name)
      t.steering.tell('wait, not that')
      return { text: 'ok' }
    }
    const r = await runAgent(task, t.deps)
    expect(r.summary).toBe('Done.')
    expect(textOf(t.seen[1])).toContain('no, the other one')
    expect(t.done).toEqual(['mouse'])
    expect(textOf(t.seen[2])).toMatch(/Not done: the user said something new/)
  })

  it('also hears news that arrives with the final answer', async () => {
    const t = setup([[say('All done.')], [say('Emailed too.')]])
    const chat = t.deps.chat
    let first = true
    t.deps.chat = async function* (m, s, h) {
      yield* chat(m, s, h)
      if (first) t.steering.tell('and email it')
      first = false
    }
    expect((await runAgent(task, t.deps)).summary).toBe('Emailed too.')
  })

  it('holds still, and goes on when released', async () => {
    const t = setup([[calls(['mouse', {}])], [say('Done.')]])
    t.steering.hold('user')
    const p = runAgent(task, t.deps)
    await new Promise((r) => setTimeout(r, 10))
    expect(t.done).toEqual([])
    t.steering.release('user')
    await p
    expect(t.done).toEqual(['mouse'])
  })

  it('looks again after the user used the mouse, instead of doing what it had planned', async () => {
    const t = setup([[calls(['mouse', {}], ['type_text', {}])], [say('Done.')]])
    t.deps.exec = async (c) => {
      t.done.push(c.name)
      t.steering.hold('hands')
      setTimeout(() => t.steering.release('hands'), 5)
      return { text: 'ok' }
    }
    await runAgent(task, t.deps)
    expect(t.done).toEqual(['mouse'])
    expect(textOf(t.seen[1])).toMatch(/used the mouse or keyboard/)
    expect(t.looks()).toBe(1)
  })

  it('can be cancelled while held', async () => {
    const ctl = new AbortController()
    const t = setup([[calls(['mouse', {}])]], { signal: ctl.signal })
    t.steering.hold('user')
    const p = runAgent(task, t.deps)
    ctl.abort()
    expect((await p).summary).toBe('Cancelled.')
  })

  it('does not act when it is stopped or corrected while waiting for an OK', async () => {
    const t = setup([[calls(['mouse', {}])], [say('Done.')]])
    t.deps.classify = () => ({ risk: 'ask', reason: 'x' })
    t.deps.approve = async () => {
      t.steering.tell('never mind that')
      return { decision: 'allow' }
    }
    await runAgent(task, t.deps)
    expect(t.done).toEqual([])
  })

  it('does what was allowed, although clicking Allow moved the mouse', async () => {
    const t = setup([[calls(['mouse', {}])], [say('Done.')]])
    t.deps.classify = () => ({ risk: 'ask', reason: 'x' })
    let asked = 0
    t.deps.approve = async () => {
      asked++
      t.steering.hold('hands')
      setTimeout(() => t.steering.release('hands'), 5)
      return { decision: 'allow' }
    }
    await runAgent(task, t.deps)
    expect(asked).toBe(1)
    expect(t.done).toEqual(['mouse'])
  })

  it('keeps only the newest pictures in a long task', async () => {
    const t = setup([...Array.from({ length: 9 }, () => [calls(['mouse', {}])] as StreamEvent[]), [say('Done.')]])
    await runAgent(task, t.deps)
    const pictures = (m: ChatMessage[]): number => (textOf(m).match(/"image_url":\{"url"/g) ?? []).length
    expect(Math.max(...t.seen.map(pictures))).toBeLessThanOrEqual(5)
    expect(textOf(t.seen.at(-1)!)).toContain('img9')
  })
})

it('tell() frees a task the user had put on hold', () => {
  const change = vi.fn()
  const s = new Steering(change)
  s.hold('user')
  s.tell('go left')
  expect(s.held).toBe(false)
  expect(change).toHaveBeenCalled()
})
