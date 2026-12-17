import { describe, expect, it } from 'vitest'
import { runAgent, type AgentDeps } from './runner'
import { AgentManager, InputLock } from './manager'
import { classify } from './risk'
import type { ChatMessage, StreamEvent } from '../ai/deepseek'

type Script = (messages: ChatMessage[], round: number) => StreamEvent[]

function chatFrom(script: Script) {
  const seen: ChatMessage[][] = []
  let round = 0
  const chat: AgentDeps['chat'] = async function* (messages) {
    seen.push(structuredClone(messages))
    for (const e of script(messages, round++)) yield e
    yield { type: 'done' }
  }
  return { chat, seen }
}

const call = (name: string, args: object, id = `c_${name}`): StreamEvent => ({
  type: 'tool_calls',
  calls: [{ id, name, arguments: JSON.stringify(args) }]
})

function deps(over: Partial<AgentDeps> & Pick<AgentDeps, 'chat'>): AgentDeps & { approvals: string[]; executed: string[] } {
  const approvals: string[] = []
  const executed: string[] = []
  return {
    approvals,
    executed,
    exec: async (c) => {
      executed.push(c.name)
      return { text: `ok:${c.name}` }
    },
    approve: async (c) => {
      approvals.push(c.name)
      return { decision: 'allow' }
    },
    classify: (c, grants) =>
      classify(c, { preset: 'balanced', workspace: 'C:\\ws', foregroundTitle: '', focusedIsPassword: false, grants }),
    onStep: () => {},
    signal: new AbortController().signal,
    ...over
  }
}

const task = { id: 't1', system: 'sys', content: [{ type: 'text' as const, text: 'do it' }] }

describe('runAgent', () => {
  it('executes safe calls without approval and returns the final text', async () => {
    const { chat } = chatFrom((_m, r) => (r === 0 ? [call('list_dir', { path: 'C:\\ws' })] : [{ type: 'text', delta: 'All done.' }]))
    const d = deps({ chat })
    const res = await runAgent(task, d)
    expect(d.executed).toEqual(['list_dir'])
    expect(d.approvals).toEqual([])
    expect(res.summary).toBe('All done.')
  })

  it('asks before risky calls', async () => {
    const { chat } = chatFrom((_m, r) => (r === 0 ? [call('write_file', { path: 'C:\\Desktop\\a.txt', content: 'x' })] : [{ type: 'text', delta: 'ok' }]))
    const d = deps({ chat })
    await runAgent(task, d)
    expect(d.approvals).toEqual(['write_file'])
    expect(d.executed).toEqual(['write_file'])
  })

  it('reports a denial back to the model instead of executing', async () => {
    const { chat, seen } = chatFrom((_m, r) => (r === 0 ? [call('delete_path', { path: 'C:\\ws\\a' })] : [{ type: 'text', delta: 'ok' }]))
    const d = deps({ chat, approve: async () => ({ decision: 'deny', note: 'keep it' }) })
    await runAgent(task, d)
    expect(d.executed).toEqual([])
    const toolMsg = seen[1].find((m) => m.role === 'tool') as { content: string }
    expect(toolMsg.content).toContain('User denied')
    expect(toolMsg.content).toContain('keep it')
  })

  it('stops re-asking once the user chose "always for this task"', async () => {
    const { chat } = chatFrom((_m, r) =>
      r < 3 ? [call('write_file', { path: `C:\\Desktop\\f${r}.txt`, content: '' }, `c${r}`)] : [{ type: 'text', delta: 'done' }]
    )
    const d = deps({ chat, approve: async (c) => (d.approvals.push(c.name), { decision: 'always' }) })
    await runAgent(task, d)
    expect(d.approvals.length).toBe(1)
    expect(d.executed.length).toBe(3)
  })

  it('returns tool errors to the model as text', async () => {
    const { chat, seen } = chatFrom((_m, r) => (r === 0 ? [call('read_file', { path: 'nope' })] : [{ type: 'text', delta: 'ok' }]))
    const d = deps({
      chat,
      exec: async () => {
        throw new Error('ENOENT: no such file')
      }
    })
    await runAgent(task, d)
    expect((seen[1].find((m) => m.role === 'tool') as { content: string }).content).toMatch(/Error: ENOENT/)
  })

  it('reports malformed tool arguments without crashing', async () => {
    const { chat, seen } = chatFrom((_m, r) =>
      r === 0 ? [{ type: 'tool_calls', calls: [{ id: 'x', name: 'read_file', arguments: '{bad json' }] }] : [{ type: 'text', delta: 'ok' }]
    )
    await runAgent(task, deps({ chat }))
    expect((seen[1].find((m) => m.role === 'tool') as { content: string }).content).toMatch(/arguments/i)
  })

  it('attaches screenshots from tools as a follow-up user message', async () => {
    const { chat, seen } = chatFrom((_m, r) => (r === 0 ? [call('look', {})] : [{ type: 'text', delta: 'ok' }]))
    const d = deps({ chat, exec: async () => ({ text: 'screen captured', image: { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AA' } } }) })
    await runAgent(task, d)
    const last = seen[1].at(-1) as { role: string; content: unknown[] }
    expect(last.role).toBe('user')
    expect(JSON.stringify(last.content)).toContain('image_url')
  })

  it('keeps reasoning_content on assistant messages within the task', async () => {
    const { chat, seen } = chatFrom((_m, r) =>
      r === 0 ? [{ type: 'reasoning', delta: 'plan' }, call('list_dir', {})] : [{ type: 'text', delta: 'ok' }]
    )
    await runAgent(task, deps({ chat }))
    const asst = seen[1].find((m) => m.role === 'assistant') as { reasoning_content?: string }
    expect(asst.reasoning_content).toBe('plan')
  })

  it('stops after 40 steps', async () => {
    const { chat, seen } = chatFrom((_m, r) => [call('list_dir', {}, `c${r}`)])
    const res = await runAgent(task, deps({ chat }))
    expect(seen.length).toBe(40)
    expect(res.summary).toMatch(/40 steps/)
  })

  it('stops when cancelled', async () => {
    const ac = new AbortController()
    const { chat, seen } = chatFrom((_m, r) => {
      if (r === 1) ac.abort()
      return [call('list_dir', {}, `c${r}`)]
    })
    const res = await runAgent(task, deps({ chat, signal: ac.signal }))
    expect(seen.length).toBeLessThanOrEqual(2)
    expect(res.summary).toMatch(/cancel/i)
  })
})

describe('AgentManager', () => {
  it('queues agents beyond the limit and starts them as others finish', async () => {
    const resolvers: (() => void)[] = []
    const m = new AgentManager({
      maxAgents: () => 3,
      run: () => new Promise<string>((r) => resolvers.push(() => r('done'))),
      onUpdate: () => {}
    })
    for (let i = 0; i < 4; i++) m.start(`task ${i}`, null)
    expect(m.list().map((a) => a.status)).toEqual(['running', 'running', 'running', 'queued'])
    resolvers[0]()
    await new Promise((r) => setTimeout(r, 5))
    expect(m.list().filter((a) => a.status === 'running').length).toBe(3)
    expect(m.list()[0].status).toBe('done')
  })

  it('cancels a running agent through its abort signal', async () => {
    let signal: AbortSignal | null = null
    const m = new AgentManager({
      maxAgents: () => 3,
      run: (_info, s) => {
        signal = s
        return new Promise<string>((_r, reject) => s.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))))
      },
      onUpdate: () => {}
    })
    const id = m.start('t', null)
    m.cancel(id)
    await new Promise((r) => setTimeout(r, 5))
    expect(signal!.aborted).toBe(true)
    expect(m.list()[0].status).toBe('cancelled')
  })

  it('records failures', async () => {
    const m = new AgentManager({ maxAgents: () => 1, run: async () => Promise.reject(new Error('boom')), onUpdate: () => {} })
    m.start('t', null)
    await new Promise((r) => setTimeout(r, 5))
    expect(m.list()[0]).toMatchObject({ status: 'failed', summary: 'boom' })
  })
})

describe('InputLock', () => {
  it('lets only one agent hold the mouse and keyboard at a time', async () => {
    const lock = new InputLock()
    const order: string[] = []
    const r1 = await lock.acquire('a')
    const p2 = lock.acquire('b').then((rel) => {
      order.push('b')
      return rel
    })
    await new Promise((r) => setTimeout(r, 5))
    expect(order).toEqual([])
    expect(lock.holder).toBe('a')
    r1()
    const r2 = await p2
    expect(order).toEqual(['b'])
    expect(lock.holder).toBe('b')
    r2()
    expect(lock.holder).toBeNull()
  })

  it('releaseAll frees the lock and drops waiters', async () => {
    const lock = new InputLock()
    await lock.acquire('a')
    const waiting = lock.acquire('b')
    lock.releaseAll()
    expect(lock.holder).toBeNull()
    await expect(waiting).rejects.toThrow(/stopped/)
  })
})
