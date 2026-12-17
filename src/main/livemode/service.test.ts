import { EventEmitter } from 'events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  keys: {} as Record<string, boolean>,
  s: { language: 'en', drawModel: 'deepseek-flash', agentMode: 'auto', approval: 'balanced', voice: { speak: false, showNotes: false }, hotkeys: { live: 'Control+Alt+L' } } as any,
  model: null as string | null,
  pill: [] as [string, string | undefined][],
  live: [] as any[],
  opened: [] as string[],
  ears: [] as any[],
  mic: [] as string[],
  power: {} as Record<string, () => void>,
  bubble: [] as any[],
  shownOn: [] as number[],
  sent: [] as any[],
  usage: [] as number[][],
  saved: [] as any[],
  display: { id: 1, bounds: { x: 0, y: 0, width: 100, height: 100 } },
  captured: [] as number[],
  stopped: 0,
  think: [] as any[],
  paused: null as null | (() => void),
  isPaused: false,
  speech: [] as string[],
  reg: true,
  open: false,
  elements: [] as any[],
  zoom: null as any,
  launched: [] as string[],
  hints: [] as string[][],
  words: [] as any[],
  started: [] as any[],
  hook: null as null | ((hooks: any) => void)
}))

vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: () => 'X' },
  ipcMain: { on: vi.fn(), handle: vi.fn() },
  globalShortcut: { register: () => h.reg, unregister: vi.fn() },
  powerMonitor: { on: (e: string, f: () => void) => (h.power[e] = f) },
  shell: { openExternal: vi.fn() },
  screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => h.display }
}))
vi.mock('../ai/deepseek', () => ({ streamChat: vi.fn() }))
vi.mock('../agent/service', () => ({
  answerByVoice: vi.fn(), dropWaitingSteps: vi.fn(), continueWaiting: vi.fn(), holdTasks: vi.fn(), isWaitingForNext: () => false, liveTasks: () => [], onAgentsChange: vi.fn(), onApprovalAsked: vi.fn(), onLiveTaskDone: vi.fn(),
  pendingApproval: () => null, startAgent: (...a: any[]) => h.started.push(a), stopLiveTasks: () => h.stopped++, tellTask: vi.fn(), watchHands: vi.fn()
}))
vi.mock('../ask/context', () => ({ prefetchContext: async () => ({ foreground: null, elements: [], words: h.words }), buildScreenContext: async () => ({ text: '', image: null, foregroundTitle: '', elements: h.elements, words: [] }) }))
vi.mock('../ask/pipeline', () => ({ ask: vi.fn(), reopenConversation: vi.fn(), sendMarks: vi.fn() }))
vi.mock('../ask/pointer', () => ({ normalizeMarkLine: (l: string) => l, runPointer: async (j: any) => h.zoom && j.onMark(h.zoom) }))
vi.mock('../marks', () => ({ clearMarks: vi.fn(), hasMarks: () => false, setBuddyMode: vi.fn() }))
vi.mock('../pause', () => ({ isPaused: () => h.isPaused, onPauseChange: (f: () => void) => (h.paused = f) }))
vi.mock('../pill', () => ({ isPillExpanded: () => false, onPillExpand: vi.fn(), setPill: (s: string, t?: string) => h.pill.push([s, t]), setPillLive: (v: any) => h.live.push(v) }))
vi.mock('../services', () => ({
  getHelper: () => ({}), workspaceDir: () => 'W',
  getHistory: () => ({ save: (c: any) => h.saved.push(structuredClone(c)) }),
  getSettings: () => ({ get: () => h.s, getKey: (k: string) => (h.keys[k] ? 'k' : undefined) }),
  getUsage: () => ({ add: vi.fn(), addVoice: (...a: number[]) => h.usage.push(a) })
}))
vi.mock('../settingsRoute', () => ({ openSettings: (s: string) => h.opened.push(s) }))
vi.mock('../voice/controller', () => ({ openLiveMic: () => (h.mic.push('open'), () => h.mic.push('close')) }))
vi.mock('../voice/flux', async (orig) => ({
  ...(await orig<typeof import('../voice/flux')>()),
  FluxConnection: class extends EventEmitter {
    audioSeconds = 60
    constructor() {
      super()
      h.ears.push(this)
    }
    hint(t: string[]): void {
      h.hints.push(t)
    }
    send(): void {}
    close(): void {}
  }
}))
vi.mock('../voice/tts/speaker', () => ({ beginSpeech: () => ({ push: (t: string) => h.speech.push(t), end: vi.fn(), cancel: vi.fn(), spoken: '' }), duckSpeech: vi.fn(), isSpeaking: () => false, onSpoken: vi.fn(), stopSpeaking: vi.fn() }))
vi.mock('../voice/tts/model', () => ({ findModelDir: () => h.model }))
vi.mock('../win/capture', () => ({ captureScreen: async (id: number) => (h.captured.push(id), { jpegBase64: '', display: h.display }) }))
vi.mock('../win/apps', () => ({ isInstalled: async () => false, focusApp: async () => h.open, launchApp: async (n: string) => (h.launched.push(n), true), spokenTarget: (t: string) => t, warmUpApps: vi.fn() }))
vi.mock('../windows', () => ({
  closeBubble: vi.fn(), moveBubble: vi.fn(), sizeBubble: vi.fn(),
  getBubbleWindow: () => ({ hide: vi.fn(), webContents: { send: (_c: string, v: any) => h.sent.push(v) } }),
  showBubble: (d: any) => h.shownOn.push(d.id)
}))
vi.mock('./brain', () => ({ think: async (i: any, hooks: any) => (h.think.push(i), hooks.text('A chart.'), h.hook?.(hooks)) }))

import { isLive, registerLive, startLive, stopLive, toggleLive } from './service'

const helper = new EventEmitter()
registerLive(helper as never)
const say = async (q: string): Promise<void> => {
  const words = q.split(' ').map((word) => ({ word, confidence: 0.9 }))
  h.ears.at(-1).emit('turn', { event: 'StartOfTurn', turn: 0, transcript: q, words })
  h.ears.at(-1).emit('turn', { event: 'EndOfTurn', turn: 0, transcript: q, words })
  await new Promise((r) => setTimeout(r, 5))
}

beforeEach(() => {
  stopLive()
  for (const k of ['pill', 'live', 'opened', 'ears', 'mic', 'shownOn', 'sent', 'usage', 'saved', 'captured', 'think', 'speech', 'launched', 'started'] as const) h[k].length = 0
  h.keys = { deepseek: true, deepgram: true }
  h.s.language = 'en'
  h.s.voice = { speak: false, showNotes: false }
  h.model = null
  h.stopped = 0
  h.isPaused = h.open = false
  h.hook = h.zoom = null
  h.elements = []
  h.words = []
  h.hints.length = 0
  h.display = { ...h.display, id: 1 }
})

describe('live mode', () => {
  it('needs a Deepgram key', () => {
    h.keys.deepgram = false
    startLive()
    expect(h.pill).toEqual([['error', 'Add a Deepgram key in Settings to use live mode.']])
    expect(h.opened).toEqual(['ai'])
    expect(h.mic).toEqual([])
    expect(isLive()).toBe(false)
  })

  it('says so when the language is not supported', () => {
    h.s.language = 'ar'
    startLive()
    expect(h.pill[0][1]).toBe("Live mode doesn't work in this language yet.")
    expect(h.mic).toEqual([])
  })

  it('opens the microphone, shows Live, and closes both at the end', () => {
    toggleLive()
    expect(isLive()).toBe(true)
    expect(h.mic).toEqual(['open'])
    expect(h.live.at(-1)).toEqual({ muted: false })
    toggleLive()
    expect(isLive()).toBe(false)
    expect(h.mic).toEqual(['open', 'close'])
    expect(h.live.at(-1)).toBeNull()
    expect(h.usage[0][0]).toBe(60)
    expect(h.usage[0][1]).toBeCloseTo(0.0065)
  })

  it.each(['lock-screen', 'suspend'])('closes the microphone and stops tasks on %s', (ev) => {
    startLive()
    h.power[ev]()
    expect(isLive()).toBe(false)
    expect(h.mic.at(-1)).toBe('close')
    expect(h.stopped).toBe(1)
  })

  it('locking or pausing stops tasks even when live mode has already ended', () => {
    h.power['lock-screen']()
    expect(h.stopped).toBe(1)
    h.isPaused = true
    h.paused!()
    expect(h.stopped).toBe(2)
  })

  it('ends when Margin is paused, and does not start while it is', () => {
    startLive()
    h.isPaused = true
    h.paused!()
    expect(isLive()).toBe(false)
    startLive()
    expect(isLive()).toBe(false)
  })

  it('Esc twice ends it and stops the tasks; once does nothing', () => {
    startLive()
    helper.emit('key', 0x1b, true)
    helper.emit('key', 0x1b, false)
    expect(isLive()).toBe(true)
    helper.emit('key', 0x1b, true)
    expect(isLive()).toBe(false)
    expect(h.stopped).toBe(1)
  })

  it('writes the reply in the bubble when read aloud is off', async () => {
    startLive()
    await say('what is this')
    expect(h.sent.at(-1)).toMatchObject({ reply: 'A chart.', heard: 'what is this' })
    expect(h.speech).toEqual([])
  })

  it('writes it too when read aloud is on but no voice is installed', async () => {
    h.s.voice = { speak: true, showNotes: false }
    startLive()
    await say('what is this')
    expect(h.sent.at(-1).reply).toBe('A chart.')
  })

  it('only speaks when read aloud is on and the written answer is off', async () => {
    h.s.voice = { speak: true, showNotes: false }
    h.model = 'dir'
    startLive()
    await say('what is this')
    expect(h.speech).toEqual(['A chart.'])
    expect(h.sent.at(-1)).toMatchObject({ reply: '', heard: '' })
  })

  it('looks at, and answers on, the screen the mouse is on when the user starts talking', async () => {
    startLive()
    h.display = { ...h.display, id: 2 }
    h.captured.length = h.shownOn.length = 0
    await say('what is this')
    expect(h.captured).toEqual([2])
    expect(h.shownOn.at(-1)).toBe(2)
  })

  it('keeps one conversation in History and remembers it for the next turn', async () => {
    startLive()
    await say('what is this')
    await say('and why is that')
    expect(h.saved.at(-1).turns.map((t: any) => t.question)).toEqual(['what is this', 'and why is that'])
    expect(new Set(h.saved.map((c: any) => c.id)).size).toBe(1)
    expect(h.think[1].turns[0]).toMatchObject({ question: 'what is this', reply: 'A chart.' })
  })

  it('brings an app that is already open to the front, unless a new window is asked for', async () => {
    startLive()
    h.hook = (k) => k.open('brave')
    await say('open brave')
    expect(h.launched).toEqual(['brave'])
    h.open = true
    await say('open brave')
    expect(h.launched).toEqual(['brave'])
    h.hook = (k) => k.open('brave', true)
    await say('open a new brave window')
    expect(h.launched).toEqual(['brave', 'brave'])
  })

  it('tells the speech recognition which names are on the screen, as soon as the user speaks', async () => {
    startLive()
    h.words = [{ t: 'Yacine', x: 1, y: 1, w: 1, h: 1, l: 0 }]
    await say('open yes seen')
    expect(h.hints.at(-1)).toEqual(['Yacine', 'Margin'])
  })

  it('never clicks a position guessed from the picture', async () => {
    startLive()
    h.hook = (k) => k.act([{ tool: 'click', args: { x: 160, y: 415, target: 'thumbs-up like button', effect: 'navigate' } }])
    const where = (): any => (({ x, y }) => [x, y])(JSON.parse(h.started.at(-1)[3].calls[0].arguments))
    h.elements = [{ id: 1, name: 'like this video', x: 100, y: 400, w: 40, h: 30 }, { id: 2, name: 'Dislike this video', x: 142, y: 400, w: 40, h: 30 }]
    await say('drop a like')
    expect(where()).toEqual([120, 415])
    h.elements = []
    h.zoom = { op: 'mark', kind: 'circle', x: 102, y: 402, w: 36, h: 26 }
    await say('drop a like')
    expect(where()).toEqual([120, 415])
    h.zoom = null
    await say('drop a like')
    expect(h.started.at(-1)[3]).toBeUndefined()
  })

  it('goes on with the rest when only part of the request was decided', async () => {
    startLive()
    h.hook = (k) => k.act([{ tool: 'keys', args: { combo: 'ctrl+t', effect: 'navigate' } }])
    await say('go into youtube on a new page')
    expect(h.started[0][3]).toMatchObject({ more: true, reply: 'A chart.' })
    h.hook = (k) => k.act([{ tool: 'click', args: { find: 'Like', target: 'like', effect: 'navigate' } }])
    await say('drop a like')
    expect(h.started[1][3].more).toBe(false)
  })

  it('does small things right away, as decided steps of a task', async () => {
    startLive()
    h.hook = (k) => k.act([{ tool: 'click', args: { find: 'Like', target: 'like', effect: 'navigate' } }])
    await say('drop a like')
    const [said, , live, quick] = h.started[0]
    expect([said, live]).toEqual(['drop a like', true])
    expect(quick.display.id).toBe(1)
    expect(quick.calls).toEqual([{ id: 'q0', name: 'mouse', arguments: '{"action":"click","find":"Like","target":"like","effect":"navigate"}' }])
    expect(h.saved.at(-1).turns[0].explanation).toBe('A chart.\n(click: find Like, target like)')
  })
})
