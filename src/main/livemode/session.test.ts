import { EventEmitter } from 'events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FluxEvent } from '../voice/flux'
import { actionLabel, LiveSession, type BrainHooks, type LiveDeps } from './session'

class Ear extends EventEmitter {
  sent: Buffer[] = []
  closed = false
  audioSeconds = 2
  send(b: Buffer): void {
    this.sent.push(b)
  }
  close(): void {
    this.closed = true
  }
}
interface Thought { text: string; hooks: BrainHooks; signal: AbortSignal; done: () => void; fail: (e: Error) => void }

let ears: Ear[]
let thoughts: Thought[]
let log: string[]
let speaking: boolean
let running: boolean
let waiting: boolean
let paused: boolean
let spoken: string
let s: LiveSession
let ended: [string, number][]
let voiceOn: boolean

function make(): LiveSession {
  const deps: LiveDeps = {
    connect: () => {
      const e = new Ear()
      ears.push(e)
      return e as never
    },
    prepare: () => log.push('prepare'),
    think: (text, hooks, signal) => new Promise((done, fail) => thoughts.push({ text, hooks, signal, done, fail })),
    mark: (l) => log.push(`mark ${l}`),
    clearMarks: () => log.push('clearMarks'),
    sketch: (r) => log.push(`sketch ${r}`),
    open: async (t, fresh) => {
      log.push(`open ${t}${fresh ? ' new' : ''}`)
      return t === 'photoshop' ? () => log.push(`task for ${t}`) : null
    },
    answerApproval: (y, id) => log.push(`approve ${y} ${id}`),
    tasks: {
      start: (r) => log.push(`start ${r}`),
      quick: (a, q, said) => log.push(`quick ${a.map(actionLabel).join(', ')} for ${q} (${said})`),
      add: (t, id) => log.push(`add ${t} ${id ?? ''}`.trim()),
      stop: (id) => log.push(`stop ${id ?? 'all'}`),
      freeze: () => log.push('freeze'),
      resume: () => log.push('resume'),
      list: () => (running ? [{ id: 't1', text: 'find the pdf', step: 'Opening Downloads', paused }] : []),
      next: () => log.push('next'),
      waiting: () => waiting
    },
    voice: voiceOn
      ? {
          push: (t) => log.push(`say ${t}`),
          end: () => log.push('say end'),
          cancel: () => {
            speaking = false
            log.push('hush')
          },
          duck: (on) => log.push(`duck ${on}`),
          spoken: () => spoken,
          speaking: () => speaking
        }
      : null,
    show: () => {},
    turnDone: (t) => log.push(`done ${t.question} | ${t.reply}${t.actions.length ? ` | ${t.actions.map(actionLabel).join(', ')}` : ''}${t.cut ? ' | cut' : ''}`),
    ended: (r, sec) => ended.push([r, sec])
  }
  return new LiveSession(deps)
}
const turn = (event: FluxEvent, transcript = '', confidence = 0.9): void => {
  ears.at(-1)!.emit('turn', { event, turn: 0, transcript, words: transcript.split(' ').filter(Boolean).map((word) => ({ word, confidence })) })
}
const tick = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}
/** A complete question whose reply is being given. */
async function replying(q = 'what is this'): Promise<Thought> {
  turn('StartOfTurn', q)
  turn('EndOfTurn', q)
  const t = thoughts.at(-1)!
  t.hooks.text('It is a chart.')
  speaking = voiceOn
  log.length = 0
  return t
}

beforeEach(() => {
  vi.useFakeTimers()
  ears = []
  thoughts = []
  log = []
  ended = []
  speaking = running = waiting = paused = false
  spoken = ''
  voiceOn = true
  s = make()
  s.start()
  ears[0].emit('open')
})
afterEach(() => vi.useRealTimers())

describe('a turn', () => {
  it('prepares the screen once, when the user starts talking', () => {
    turn('StartOfTurn', 'what')
    turn('Update', 'what is')
    expect(log.filter((l) => l === 'prepare')).toHaveLength(1)
    expect(s.view).toMatchObject({ phase: 'hearing', heard: 'what is' })
  })

  it('drafts early, but holds back everything that cannot be undone', () => {
    turn('StartOfTurn', 'find my pdf')
    turn('EagerEndOfTurn', 'find my pdf')
    const { hooks } = thoughts[0]
    hooks.text('On it.')
    hooks.mark('m1')
    hooks.startTask('find the pdf')
    hooks.sketch('x')
    hooks.act([{ tool: 'click', args: { on: 'e1' } }])
    hooks.open('downloads')
    expect(s.view).toMatchObject({ reply: 'On it.', draft: true })
    expect(log).toEqual(['prepare', 'mark m1', 'open downloads'])
  })

  it('drops the draft when the user goes on', () => {
    turn('StartOfTurn', 'open the')
    turn('EagerEndOfTurn', 'open the')
    thoughts[0].hooks.text('Which one?')
    thoughts[0].hooks.mark('m1')
    turn('TurnResumed', 'open the')
    expect(thoughts[0].signal.aborted).toBe(true)
    expect(s.view.reply).toBe('')
    expect(log.at(-1)).toBe('clearMarks')
    thoughts[0].hooks.text('late')
    expect(s.view.reply).toBe('')
  })

  it('keeps the draft as the reply when the user was done, and then lets it act', async () => {
    turn('StartOfTurn', 'find my pdf')
    turn('EagerEndOfTurn', 'find my pdf')
    thoughts[0].hooks.text('On it.')
    thoughts[0].hooks.startTask('find the pdf')
    log.length = 0
    turn('EndOfTurn', 'find my pdf')
    expect(thoughts).toHaveLength(1)
    expect(log).toEqual(['say On it.', 'start find the pdf'])
    expect(s.view.draft).toBe(false)
    thoughts[0].hooks.text(' Done.')
    thoughts[0].done()
    await tick()
    expect(log.slice(2)).toEqual(['say  Done.', 'say end', 'done find my pdf | On it. Done. | start_task: find the pdf'])
    expect(s.view.final).toBe(true)
  })

  it('opens the same thing only once when a draft is thought again', () => {
    turn('StartOfTurn', 'open chrome')
    turn('EagerEndOfTurn', 'open chrome')
    thoughts[0].hooks.open('chrome')
    turn('TurnResumed', 'open chrome')
    turn('EndOfTurn', 'open chrome and search cats')
    thoughts[1].hooks.open('Chrome')
    expect(log.filter((l) => l.startsWith('open'))).toEqual(['open chrome'])
  })

  it('thinks at the end when there was no draft', () => {
    turn('StartOfTurn', 'hi there')
    turn('EndOfTurn', 'hi there')
    expect(thoughts.map((t) => t.text)).toEqual(['hi there'])
  })

  it('ignores listening noises', () => {
    turn('StartOfTurn', 'mm')
    turn('EagerEndOfTurn', 'mm')
    turn('EndOfTurn', 'mm hmm')
    expect(thoughts).toHaveLength(0)
    expect(s.view).toMatchObject({ phase: 'listening', heard: '' })
  })

  it('says nothing and records nothing when it was not meant for Margin', async () => {
    turn('StartOfTurn', 'mom I will call you')
    turn('EndOfTurn', 'mom I will call you')
    thoughts[0].hooks.notForMe()
    thoughts[0].done()
    await tick()
    expect(s.view).toMatchObject({ reply: '', heard: '', phase: 'listening' })
    expect(log.some((l) => l.startsWith('done') || l.startsWith('say'))).toBe(false)
  })

  it('takes typed text as a complete turn', () => {
    s.typed('what is this?')
    expect(thoughts[0].text).toBe('what is this?')
    expect(log).toContain('prepare')
  })

  it('tells the user when the AI could not answer', async () => {
    turn('StartOfTurn', 'hi there')
    turn('EndOfTurn', 'hi there')
    thoughts[0].fail(new Error('DeepSeek is very busy'))
    await tick()
    expect(s.view).toMatchObject({ notice: 'DeepSeek is very busy', phase: 'listening' })
  })
})

describe('interrupting', () => {
  it('lowers the voice, then stops it once there are real words', async () => {
    const t = await replying()
    turn('StartOfTurn', 'what')
    expect(log).toEqual(['prepare', 'duck true'])
    turn('Update', 'what about the other')
    expect(t.signal.aborted).toBe(true)
    expect(log).toContain('hush')
    expect(log).toContain('done what is this | It is a chart. | cut')
    turn('EndOfTurn', 'what about the other one')
    expect(thoughts.at(-1)!.text).toBe('what about the other one')
  })

  it('goes on talking when it was only a noise', async () => {
    const t = await replying()
    turn('StartOfTurn', 'mm')
    turn('EndOfTurn', 'mm')
    expect(t.signal.aborted).toBe(false)
    expect(log).toEqual(['prepare', 'duck true', 'duck false'])
    expect(thoughts).toHaveLength(1)
    expect(s.view.reply).toBe('It is a chart.')
  })

  it('does not interrupt itself with its own voice', async () => {
    const t = await replying()
    spoken = 'It is a chart of sales by month.'
    turn('StartOfTurn', 'a chart of sales')
    turn('EagerEndOfTurn', 'a chart of sales by month')
    turn('EndOfTurn', 'a chart of sales by month')
    expect(t.signal.aborted).toBe(false)
    expect(thoughts).toHaveLength(1)
    expect(log.at(-1)).toBe('duck false')
  })

  it('leaves running tasks alone', async () => {
    running = true
    await replying()
    turn('StartOfTurn', 'what about the other')
    turn('EndOfTurn', 'what about the other')
    expect(log.some((l) => /freeze|stop/.test(l))).toBe(false)
  })

  it('also works while it only writes', async () => {
    voiceOn = false
    s = make()
    s.start()
    const t = await replying()
    turn('StartOfTurn', 'what about the other')
    expect(t.signal.aborted).toBe(true)
  })
})

describe('stop and wait', () => {
  it('"stop" stops the reply and the tasks without asking the AI', async () => {
    running = true
    const t = await replying()
    turn('StartOfTurn', 'stop')
    expect(t.signal.aborted).toBe(true)
    expect(log).toContain('freeze')
    turn('EndOfTurn', 'stop')
    expect(log).toContain('stop all')
    expect(thoughts).toHaveLength(1)
  })

  it('"wait" freezes the task at once, even when Margin is silent, and keeps it paused', () => {
    running = true
    turn('StartOfTurn', 'wait')
    expect(log).toContain('freeze')
    turn('EndOfTurn', 'wait')
    expect(log).not.toContain('resume')
    expect(log.some((l) => l.startsWith('stop'))).toBe(false)
    expect(thoughts).toHaveLength(0)
    expect(s.view.notice).toMatch(/Paused/)
  })

  it('a correction freezes the task, reaches it, and lets it go on', async () => {
    running = true
    turn('StartOfTurn', 'no the')
    turn('EndOfTurn', 'no the other one')
    expect(log).toContain('freeze')
    thoughts[0].hooks.addToTask('use the other file', 't1')
    thoughts[0].done()
    await tick()
    expect(log.filter((l) => /^(add|resume)/.test(l))).toEqual(['add use the other file t1', 'resume'])
  })

  it('a paused task stays paused while the user asks something else, until told to go on', async () => {
    running = true
    turn('StartOfTurn', 'wait')
    turn('EndOfTurn', 'wait')
    turn('StartOfTurn', 'what is this')
    turn('EndOfTurn', 'what is this')
    thoughts[0].done()
    await tick()
    expect(log).not.toContain('resume')
    turn('StartOfTurn', 'okay go on')
    turn('EndOfTurn', 'okay go on')
    thoughts[1].hooks.resumeTask()
    expect(log).toContain('resume')
  })

  it('"stop listening" ends the session', () => {
    turn('StartOfTurn', 'stop listening')
    turn('EndOfTurn', 'Stop listening.')
    expect(ended).toEqual([['user', 2]])
    expect(ears[0].closed).toBe(true)
    expect(s.view.phase).toBe('off')
  })
})

describe('found in review', () => {
  it('"hold on" does not press Next for the user, "go on" does', async () => {
    running = true
    turn('StartOfTurn', 'hold on')
    turn('EndOfTurn', "hold on I'm not finished yet")
    thoughts[0].hooks.text('Take your time.')
    thoughts[0].done()
    await tick()
    expect(log).toContain('resume')
    expect(log).not.toContain('next')
    turn('StartOfTurn', 'okay go on')
    turn('EndOfTurn', 'okay go on')
    thoughts[1].hooks.resumeTask()
    expect(log).toContain('next')
  })

  it('"stop listening" leaves a task running, not frozen', () => {
    running = true
    turn('StartOfTurn', 'stop')
    turn('EndOfTurn', 'stop listening')
    expect(log.filter((l) => /freeze|resume|stop/.test(l))).toEqual(['freeze', 'resume'])
    expect(ended).toHaveLength(1)
  })

  it('a task the user had paused is given up when the session ends', () => {
    running = true
    turn('StartOfTurn', 'wait')
    turn('EndOfTurn', 'wait')
    s.stop('user')
    expect(log.at(-1)).toBe('stop all')
  })

  it.each(['paused', 'waiting'])('a %s task does not keep the microphone open for hours', (how) => {
    running = true
    if (how === 'paused') paused = true
    else waiting = true
    vi.advanceTimersByTime(11 * 60_000)
    expect(ended.map((e) => e[0])).toEqual(['idle'])
  })

  it('starting a task because an app is not installed waits until the user is done', async () => {
    turn('StartOfTurn', 'open photoshop')
    turn('EagerEndOfTurn', 'open photoshop')
    thoughts[0].hooks.open('photoshop')
    await tick()
    turn('TurnResumed', 'open photoshop')
    turn('EagerEndOfTurn', 'open photoshop no open photoshop')
    thoughts[1].hooks.open('photoshop')
    await tick()
    expect(log).not.toContain('task for photoshop')
    turn('EndOfTurn', 'open photoshop no open photoshop')
    expect(log.filter((l) => l === 'task for photoshop')).toHaveLength(1)
  })

  it('the voice always comes back to full volume', async () => {
    await replying()
    turn('StartOfTurn', 'what')
    speaking = false // the last word ended by itself
    thoughts[0].done()
    await tick()
    turn('Update', 'what about the other')
    expect(log.filter((l) => l.startsWith('duck')).at(-1)).toBe('duck false')
  })

  it('a message about a task leaves time to read the answer first', async () => {
    voiceOn = false
    s = make()
    s.start()
    turn('StartOfTurn', 'what is this')
    s.say('I found the PDF.')
    turn('EndOfTurn', 'what is this')
    thoughts[0].hooks.text('A chart.')
    thoughts[0].done()
    await tick()
    expect(s.view.reply).toBe('A chart.')
    vi.advanceTimersByTime(7000)
    expect(s.view.reply).toBe('I found the PDF.')
  })

  it('passes on which approval was answered', () => {
    waiting = true
    turn('StartOfTurn', 'yes')
    turn('EndOfTurn', 'yes')
    thoughts[0].hooks.answerApproval(true, 'a7')
    expect(log).toContain('approve true a7')
  })
})

describe('telling the user something by itself', () => {
  it('says it when nobody is talking, and remembers it', () => {
    s.say('I found the PDF.')
    expect(log).toEqual(['say I found the PDF.', 'say end', 'done  | I found the PDF.'])
    expect(s.view).toMatchObject({ reply: 'I found the PDF.', final: true })
  })

  it('waits for the user to finish, and for its own reply to be over', async () => {
    turn('StartOfTurn', 'what is this')
    s.say('I found the PDF.')
    expect(log.some((l) => l.includes('PDF'))).toBe(false)
    turn('EndOfTurn', 'what is this')
    speaking = true
    thoughts[0].hooks.text('A chart.')
    thoughts[0].done()
    await tick()
    expect(log.some((l) => l.includes('PDF'))).toBe(false)
    speaking = false
    s.refresh()
    expect(log).toContain('say I found the PDF.')
  })
})

describe('the session', () => {
  it('sends audio only while connected and not muted, and mute closes the ear', () => {
    s.audio(Buffer.from([1]))
    s.mute(true)
    s.audio(Buffer.from([2]))
    expect(ears[0].sent).toEqual([Buffer.from([1])])
    expect(ears[0].closed).toBe(true)
    expect(s.view.muted).toBe(true)
    s.mute(false)
    expect(ears).toHaveLength(2)
    ears[1].emit('open')
    s.audio(Buffer.from([3]))
    expect(ears[1].sent).toEqual([Buffer.from([3])])
  })

  it('ends after 10 quiet minutes, but not while a task runs', () => {
    running = true
    vi.advanceTimersByTime(11 * 60_000)
    expect(ended).toEqual([])
    running = false
    vi.advanceTimersByTime(9 * 60_000)
    expect(ended).toEqual([])
    vi.advanceTimersByTime(2 * 60_000)
    expect(ended.map((e) => e[0])).toEqual(['idle'])
  })

  it('talking starts the 10 minutes again', () => {
    vi.advanceTimersByTime(9 * 60_000)
    turn('StartOfTurn', 'hi there')
    vi.advanceTimersByTime(9 * 60_000)
    expect(ended).toEqual([])
  })

  it('reconnects three times, then gives up', () => {
    for (const wait of [500, 1000, 2000]) {
      ears.at(-1)!.emit('closed', null)
      const n = ears.length
      vi.advanceTimersByTime(wait - 1)
      expect(ears).toHaveLength(n)
      vi.advanceTimersByTime(1)
      expect(ears).toHaveLength(n + 1)
    }
    ears.at(-1)!.emit('closed', null)
    expect(ended).toEqual([['lost', 8]])
  })

  it('a connection that held for a while gets its three tries back', () => {
    ears.at(-1)!.emit('closed', null)
    vi.advanceTimersByTime(500)
    ears.at(-1)!.emit('open')
    vi.advanceTimersByTime(11_000)
    ears.at(-1)!.emit('closed', null)
    vi.advanceTimersByTime(500)
    expect(ears).toHaveLength(3)
  })

  it('does not retry a rejected key', () => {
    ears[0].emit('closed', new Error('Deepgram rejected the API key. Check it in Settings.'))
    expect(ended.map((e) => e[0])).toEqual(['lost'])
    expect(s.view.notice).toMatch(/API key/)
  })

  it('keeps the newest 5 seconds said while reconnecting, and sends them first', () => {
    ears[0].emit('closed', null)
    for (let i = 0; i < 70; i++) s.audio(Buffer.alloc(3200, i)) // 7 s
    vi.advanceTimersByTime(500)
    ears[1].emit('open')
    expect(ears[1].sent).toHaveLength(50)
    expect(ears[1].sent[0][0]).toBe(20)
  })

  it('ends once, with all the audio it used', () => {
    ears[0].emit('closed', null)
    vi.advanceTimersByTime(500)
    s.stop('user')
    s.stop('locked')
    expect(ended).toEqual([['user', 4]])
  })
})
