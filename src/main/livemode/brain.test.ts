import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage, StreamChatOptions, StreamEvent } from '../ai/deepseek'
import { liveSystem, needsScreen, think, type LiveTurn, type ThinkInput } from './brain'
import type { BrainHooks } from './session'

const image = { type: 'image_url' as const, image_url: { url: 'data:image/webp;base64,W', detail: 'high' as const } }
const call = (name: string, args: unknown): StreamEvent => ({ type: 'tool_calls', calls: [{ id: `c_${name}`, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) }] })

function run(text: string, rounds: StreamEvent[][], over: Partial<ThinkInput> = {}) {
  const sent: StreamChatOptions[] = []
  const log: string[] = []
  const hooks: BrainHooks = {
    text: (d) => log.push(`text ${d}`),
    mark: (l) => log.push(`mark ${l}`),
    sketch: (r) => log.push(`sketch ${r}`),
    open: (t, fresh) => log.push(`open ${t}${fresh ? ' new' : ''}`),
    act: (a, said) => log.push(`act ${JSON.stringify(a)}${said && said !== text ? ` for ${said}` : ''}`),
    startTask: (r) => log.push(`start ${r}`),
    addToTask: (t, id) => log.push(`add ${t} ${id}`),
    stopTask: (id) => log.push(`stop ${id}`),
    resumeTask: () => log.push('resume'),
    answerApproval: (y, id) => log.push(`approve ${y} ${id}`),
    notForMe: () => log.push('not for me')
  }
  const screen = vi.fn(async () => ({ text: 'Active window: "Word"', image, foregroundTitle: 'Word', elements: [], words: [] }))
  let r = 0
  const done = think(
    {
      stream: async function* (o) {
        sent.push(structuredClone({ ...o, signal: undefined }))
        yield* rounds[r++] ?? []
      },
      key: 'k', model: 'deepseek-flash', language: 'en', text, turns: [], tasks: [], approval: null, screen, agentsAllowed: true, signal: new AbortController().signal, ...over
    },
    hooks
  )
  const images = (i: number): number => (sent[i].messages.at(-1) as any).content.filter?.((p: any) => p.type === 'image_url').length ?? 0
  const tools = (i: number): string[] => (sent[i].tools ?? []).map((t) => t.function.name)
  return { done, sent, log, screen, images, tools }
}
const say = (delta: string): StreamEvent => ({ type: 'text', delta })

describe('acting', () => {
  const liked: LiveTurn = { question: 'click the first video', reply: 'On it.', actions: [{ tool: 'start_task', args: { request: 'click the first video' } }], cut: false, secondsAgo: 30 }

  it('remembers what it did as real tool calls, never as words it could copy', async () => {
    const r = run('drop a like', [[say('Liking it.'), call('click', { on: 'e8', effect: 'navigate' })]], { turns: [liked, { ...liked, question: 'and', reply: 'Su', actions: [], cut: true }] })
    await r.done
    const m = r.sent[0].messages as any[]
    expect(JSON.stringify(m.filter((x) => x.role === 'assistant').map((x) => x.content))).not.toMatch(/you did|start_task|cut off/)
    const did = m.find((x) => x.tool_calls)
    expect(did.tool_calls[0].function).toEqual({ name: 'start_task', arguments: '{"request":"click the first video"}' })
    expect(m[m.indexOf(did) + 1]).toMatchObject({ role: 'tool', tool_call_id: did.tool_calls[0].id })
    expect(JSON.stringify(m.at(-1))).toContain('cut off')
  })

  it('does small things itself, all in one go', async () => {
    const r = run('search for cats', [[say('Searching.'), { type: 'tool_calls', calls: [{ id: '1', name: 'click', arguments: '{"find":"Search"}' }, { id: '2', name: 'type', arguments: '{"text":"cats","enter":true,"effect":"navigate"}' }] }]])
    await r.done
    expect(r.log).toEqual(['text Searching.', 'act [{"tool":"click","args":{"find":"Search"}},{"tool":"type","args":{"text":"cats","enter":true,"effect":"navigate"}}]'])
  })

  it('needs no AI for the simplest commands, unless a task is running', async () => {
    const a = run('Yo. Maximize it for me.', [])
    await a.done
    expect(a.sent).toHaveLength(0)
    expect(a.log).toEqual(['act [{"tool":"window","args":{"action":"maximize"}}]', 'text Maximizing it.'])
    const b = run('scroll down', [[say('ok')]], { tasks: [{ id: 't1', text: 'x', step: '', paused: false }] })
    await b.done
    expect(b.sent.length).toBeGreaterThan(0)
    const c = run('maximize it', [[say('It is turned off.')]], { agentsAllowed: false })
    await c.done
    expect(c.log).toEqual(['text It is turned off.'])
  })

  it('uses the browser\'s own shortcuts at once, but only in a browser', async () => {
    const a = run('close this tab', [], { front: async () => 'brave' })
    await a.done
    expect(a.sent).toHaveLength(0)
    expect(a.log).toEqual(['act [{"tool":"keys","args":{"combo":"ctrl+w","effect":"navigate"}}]', 'text On it.'])
    const b = run('close this tab', [[say('ok')], []], { front: async () => 'Code' })
    await b.done
    expect(b.sent.length).toBeGreaterThan(0)
  })

  it('opens an app that is installed, or a well-known site, without the AI', async () => {
    const installed = async (n: string): Promise<boolean> => n === 'brave'
    const a = run('open brave', [], { installed })
    await a.done
    expect([a.sent.length, a.log]).toEqual([0, ['open brave', 'text Opening it.']])
    const b = run('go to youtube', [], { installed })
    await b.done
    expect(b.log[0]).toBe('open https://www.youtube.com')
    const c = run('open insert', [[say('ok'), call('click', { on: 'e4' })]], { installed })
    await c.done
    expect(c.sent).toHaveLength(1)
  })

  it('asks again when it only said it would do something', async () => {
    const r = run('can you drop a like for this video', [[say('On it, liking it now.')], [say('Sorry!'), call('click', { on: 'e8' })]])
    await r.done
    expect(r.sent).toHaveLength(2)
    expect(r.log).toEqual(['text On it, liking it now.', 'act [{"tool":"click","args":{"on":"e8"}}]'])
  })

  it('says so when it still did nothing', async () => {
    const r = run('can you drop a like for this video', [[say('On it.')], []])
    await r.done
    expect(r.log).toEqual(['text On it.', 'start can you drop a like for this video'])
    const q = run('what is this', [[say('Done is a word here.')]])
    await q.done
    expect(q.sent).toHaveLength(1)
  })

  it.each(['like this video', 'mute the video', 'subscribe to this channel', 'go back', 'yo close this tab', 'drop a like'])('"%s" is done, not pointed at', async (text) => {
    const r = run(text, [[say('x'), call('mark', { line: 'mark circle on=e1' })], [call('click', { on: 'e1' })]])
    await r.done
    expect(r.tools(0)).not.toContain('mark')
    expect(r.log.join()).not.toContain('mark circle')
  })

  it.each(['hey what does this mean', 'what happens if I click insert', 'is it safe to delete row four', 'how do I close a tab', "where's the button", "don't click anything yet", 'qu\'est-ce que ça veut dire', 'should I press yes'])('"%s" is a question: nothing is touched', async (text) => {
    const r = run(text, [[say('It is a chart.'), call('click', { x: 5, y: 5, effect: 'navigate' })]])
    await r.done
    expect(r.tools(0)).not.toContain('click')
    expect(r.log).toEqual(['text It is a chart.'])
  })

  it('starts no task for "what happens if" or "don\'t", but may look something up', async () => {
    for (const q of ['what happens if I click insert', 'how do I close a tab', "don't click anything yet", 'should I delete it', 'why is it red']) {
      const r = run(q, [[say('x'), call('start_task', { request: 'click insert' })]])
      await r.done
      expect(r.tools(0)).not.toContain('start_task')
      expect(r.log).toEqual(['text x'])
    }
    const r = run('what files are in my downloads', [[say('x'), call('start_task', { request: 'list downloads' })]])
    await r.done
    expect(r.log).toEqual(['text x', 'start list downloads'])
  })

  it('draws nothing on a screen it was not shown', async () => {
    const r = run('what is the capital of Peru', [[say('Lima.'), call('mark', { line: 'note 500 500 "Lima"' })]])
    await r.done
    expect(r.log).toEqual(['text Lima.'])
  })

  it('closes the page first and opens the next one after it, not the other way round', async () => {
    const r = run('close this page and go to youtube', [[say('ok'), { type: 'tool_calls', calls: [{ id: '1', name: 'keys', arguments: '{"combo":"ctrl+w","effect":"navigate"}' }, { id: '2', name: 'open', arguments: '{"target":"https://www.youtube.com"}' }] }]])
    await r.done
    expect(r.log).toEqual(['text ok', 'act [{"tool":"keys","args":{"combo":"ctrl+w","effect":"navigate"}},{"tool":"open","args":{"target":"https://www.youtube.com"}}]'])
  })

  it('never does the same thing twice, as a task and by itself', async () => {
    const r = run('alright. open brave and go to discord and write hi', [[say('On it.'), { type: 'tool_calls', calls: [{ id: '1', name: 'start_task', arguments: '{"request":"open Discord in Brave and write hi"}' }, { id: '2', name: 'open', arguments: '{"target":"Brave"}' }, { id: '3', name: 'keys', arguments: '{"combo":"ctrl+t"}' }] }]])
    await r.done
    expect(r.log).toEqual(['text On it.', 'start open Discord in Brave and write hi'])
  })

  it('a request that starts over knows what was talked about', async () => {
    const r = run('right click it and then click the crying emoji', [[], []], { turns: [{ question: 'react to the last message of Yacine', reply: 'x', actions: [], cut: false, secondsAgo: 9 }] })
    await r.done
    expect(r.log[0]).toBe('start right click it and then click the crying emoji (just before, they said: "react to the last message of Yacine")')
  })

  it('tells the AI which name on the screen sounds like the one that was heard', async () => {
    const r = run('go to Ahem', [[say('ok'), call('click', { on: 'e2' })]], { names: ['Adan', 'Aheme Salim'] })
    await r.done
    expect(JSON.stringify(r.sent[0].messages.at(-1))).toContain('\\"Ahem\\" may be Aheme Salim')
  })

  it('"send it" does not ask for the same OK a second time', async () => {
    const r = run('Send it.', [], { approval: { id: 'a', description: 'Sending a message', clickOnly: true } })
    await r.done
    expect(r.sent).toHaveLength(0)
    expect(r.log[0]).toMatch(/press Allow/)
  })

  it('takes a sentence with a pause in it as one request', async () => {
    const cut: LiveTurn = { question: 'go to youtube', reply: '', actions: [], cut: true, secondsAgo: 2 }
    const r = run('and search for cats', [[say('ok'), call('open', { target: 'https://www.youtube.com' })]], { turns: [cut] })
    await r.done
    expect(r.log).toEqual(['text ok', 'act [{"tool":"open","args":{"target":"https://www.youtube.com"}}] for go to youtube and search for cats'])
    // What the first half asked for was done already.
    const d = run('and scroll down', [[say('ok'), call('scroll', { dy: 5 })]], { turns: [{ ...cut, actions: [{ tool: 'open', args: { target: 'youtube' } }] }] })
    await d.done
    expect(d.log[0]).toBe('act [{"tool":"scroll","args":{"dy":5}}]')
    // The quick way would open YouTube and forget the first half.
    const h = run('and go to youtube', [[say('ok'), { type: 'tool_calls', calls: [{ id: '1', name: 'keys', arguments: '{"combo":"ctrl+w"}' }, { id: '2', name: 'open', arguments: '{"target":"https://www.youtube.com"}' }] }]], { turns: [{ ...cut, question: 'close this page' }] })
    await h.done
    expect(h.log.at(-1)).toBe('act [{"tool":"keys","args":{"combo":"ctrl+w"}},{"tool":"open","args":{"target":"https://www.youtube.com"}}] for close this page and go to youtube')
  })

  it('hands on a request of which it only opened the app, so the rest gets done too', async () => {
    for (const [q, target] of [['open notepad and write a shopping list', 'Notepad'], ['turn on dark mode in windows', 'ms-settings:colors'], ['close this page and go to youtube', 'https://www.youtube.com']]) {
      const r = run(q, [[say('ok'), call('open', { target })]])
      await r.done
      expect(r.log).toEqual(['text ok', `act [{"tool":"open","args":{"target":"${target}"}}]`])
    }
    const c = run('open the windows settings', [[say('ok'), call('open', { target: 'ms-settings:' })]])
    await c.done
    expect(c.log).toEqual(['text ok', 'open ms-settings:'])
  })

  it.each(['Do not copy it. I said react to it. Right click the message and then click the crying emoji.', "No. No. Don't send it. Tell him this is a test", "Let's see. What is that? Click on it."])('"%s" has an order in it', async (text) => {
    const r = run(text, [[say('ok')], []])
    await r.done
    expect(r.tools(0)).toEqual(expect.arrayContaining(['click', 'start_task']))
    expect(r.tools(0)).not.toContain('mark')
  })

  it.each(['can you press escape', 'click the first one', 'okay now close it', 'um type hello'])('"%s" is not', async (text) => {
    const r = run(text, [[say('ok')], []])
    await r.done
    expect(r.tools(0)).toContain('click')
  })

  it('asks again when told to do something and nothing at all comes back', async () => {
    const r = run('click on the edit menu', [[], [call('click', { on: 'e2' })]])
    await r.done
    expect(r.log).toEqual(['act [{"tool":"click","args":{"on":"e2"}}]', 'text On it.'])
  })

  it('opens a new window only when asked for one', async () => {
    const r = run('open another brave window', [[say('x'), call('open', { target: 'brave', new_window: true })]])
    await r.done
    expect(r.log[1]).toBe('open brave new')
  })
})

describe('think', () => {
  it('passes words on as they come, and every tool to its hook', async () => {
    const r = run('circle this and open chrome', [[say('Here'), say(' it is.'), {
      type: 'tool_calls',
      calls: [
        { id: '1', name: 'mark', arguments: '{"line":"mark circle on=e3"}' },
        { id: '2', name: 'open', arguments: '{"target":"chrome"}' },
        { id: '4', name: 'sketch', arguments: '{"request":"a pump"}' }
      ]
    }]])
    await r.done
    expect(r.log).toEqual(['text Here', 'text  it is.', 'mark mark circle on=e3', 'open chrome', 'sketch a pump'])
  })

  it('skips broken arguments', async () => {
    const r = run('circle this', [[say('ok'), call('mark', '{"line":')]])
    await r.done
    expect(r.log).toEqual(['text ok'])
  })

  it('says something short when it only acted', async () => {
    const r = run('circle this', [[call('mark', { line: 'mark circle on=e3' })]])
    await r.done
    expect(r.log).toEqual(['mark mark circle on=e3', 'text Here.'])
  })

  it('asks once more when the AI answers nothing at all', async () => {
    const r = run('is this right', [[], [say('Yes.')]])
    await r.done
    expect(r.log).toEqual(['text Yes.'])
  })

  it('never leaves the user without an answer', async () => {
    const r = run('is this right', [[]])
    await r.done
    expect(r.log).toEqual(["text Sorry, I didn't get that. Say it again?"])
  })

  it('stays silent when the words were not for Margin', async () => {
    const r = run('mom I am coming', [[call('not_for_me', {})]])
    await r.done
    expect(r.log).toEqual(['not for me'])
  })

  it('sends the screen only when the question may be about it', async () => {
    const a = run('what does this mean', [[say('x')]])
    await a.done
    expect(a.images(0)).toBe(1)
    const b = run('what is the capital of Peru', [[say('Lima.')]])
    await b.done
    expect(b.images(0)).toBe(0)
    expect(b.screen).not.toHaveBeenCalled()
  })

  it('can ask for the screen once', async () => {
    const r = run('what is the capital of Peru', [[call('look', {})], [call('look', {})]])
    await r.done
    expect(r.sent).toHaveLength(2)
    expect(JSON.stringify(r.sent[1].messages)).toContain('data:image/webp')
    expect(r.tools(0)).toContain('look')
    expect(r.tools(1)).not.toContain('look')
  })

  it('always sees the screen while a task runs, and can steer it', async () => {
    const r = run('what is the capital of Peru', [[call('add_to_task', { text: 'also mail it', id: 't1' }), ]], { tasks: [{ id: 't1', text: 'find pdf', step: 'Opening Downloads', paused: false }] })
    await r.done
    expect(r.images(0)).toBe(1)
    expect(JSON.stringify(r.sent[0].messages)).toContain('t1')
    expect(r.tools(0)).toEqual(expect.arrayContaining(['add_to_task', 'stop_task', 'resume_task']))
    expect(r.log).toEqual(['add also mail it t1', 'text Got it.'])
  })

  it('offers no task tools without tasks, and no acting at all with agents off', async () => {
    const a = run('hi', [[say('hi')]])
    await a.done
    expect(a.tools(0)).not.toContain('add_to_task')
    expect(a.tools(0)).not.toContain('answer_approval')
    const b = run('hi', [[say('hi')]], { agentsAllowed: false })
    await b.done
    expect(b.tools(0)).toEqual(expect.not.arrayContaining(['start_task', 'open']))
    expect(liveSystem(false)).toMatch(/never act on the PC/)
  })

  it('does what it is told to click, instead of pointing at it', async () => {
    const a = run('can you click on the edit menu', [[say('x')]])
    await a.done
    expect(a.tools(0)).not.toContain('mark')
    expect(a.tools(0)).toContain('start_task')
    const b = run('where do I click', [[say('x')]])
    await b.done
    expect(b.tools(0)).toContain('mark')
  })

  it('starts the task itself when told to click and the AI answers nothing, or only points', async () => {
    const a = run('click on the insert menu', [[]])
    await a.done
    expect(a.log).toEqual(['start click on the insert menu', 'text On it.'])
    const b = run('click on the insert menu', [[call('mark', { line: 'mark circle on=e1' })]])
    await b.done
    expect(b.log).toEqual(['start click on the insert menu', 'text On it.'])
  })

  it('lets a spoken yes answer an ordinary request, and asks for a click on a sensitive one', async () => {
    const a = run('yes do it', [[call('answer_approval', { yes: true })]], { approval: { id: 'a1', description: 'Writing notes.txt', clickOnly: false } })
    await a.done
    expect(a.log[0]).toBe('approve true a1')
    const y = run('yes do it', [[call('answer_approval', { yes: true })]], { approval: { id: 'a1', description: 'Deleting notes.txt', clickOnly: true } })
    await y.done
    expect(y.sent).toHaveLength(0)
    expect(y.log).toEqual(['text That one needs a click from you: press Allow in the notch.'])
    // However it is put, the AI can't turn it into a yes; a no is always fine.
    const b = run('I guess you may', [[call('answer_approval', { yes: true })]], { approval: { id: 'a1', description: 'Deleting notes.txt', clickOnly: true } })
    await b.done
    expect(b.log).toEqual(['text That one needs a click from you: press Allow in the notch.'])
    const c = run('no leave it', [[call('answer_approval', { yes: false })]], { approval: { id: 'a1', description: 'Deleting notes.txt', clickOnly: true } })
    await c.done
    expect(c.log[0]).toBe('approve false a1')
    expect(JSON.stringify(b.sent[0].messages)).toMatch(/must click Allow/)
  })

  it('remembers the conversation, and that a sentence may go on after a pause', async () => {
    const turns: LiveTurn[] = [
      { question: 'hello', reply: 'Hi!', actions: [], cut: false, secondsAgo: 60 },
      { question: 'open the', reply: 'Which', actions: [{ tool: 'mark', args: { line: 'x' } }], cut: true, secondsAgo: 3 }
    ]
    const r = run('biology notes', [[say('ok')]], { turns })
    await r.done
    const text = (r.sent[0].messages as ChatMessage[]).map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n')
    expect(text.indexOf('hello')).toBeLessThan(text.indexOf('open the'))
    expect(text).toContain('(just before, may be the same sentence)')
    expect(text).toContain('cut off')
    expect(text).toContain('biology notes')
  })
})

it('needsScreen errs on the side of looking', () => {
  for (const q of ['what does it mean', 'circle the button', 'explain this', 'read that to me', 'scroll down']) expect(needsScreen(q, 'en')).toBe(true)
  for (const q of ['what is the capital of Peru', 'tell me a joke', 'hi there']) expect(needsScreen(q, 'en')).toBe(false)
  // The word list is English: in other languages, always look.
  expect(needsScreen('quelle est la capitale du Pérou', 'fr')).toBe(true)
})
