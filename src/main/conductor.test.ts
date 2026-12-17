import { describe, expect, it, vi, beforeEach } from 'vitest'

const pill = vi.hoisted(() => ({ states: [] as [string, string | undefined][], expanded: [] as boolean[] }))

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ id: 1 }) }
}))
vi.mock('./win/capture', () => ({ captureScreen: vi.fn(async () => ({ jpegBase64: 'AA', display: { id: 1 }, cursor: { x: 0, y: 0 } })) }))
vi.mock('./pill', () => ({
  setPill: (s: string, t?: string) => pill.states.push([s, t]),
  expandPill: (on: boolean) => pill.expanded.push(on),
  isPillExpanded: () => false,
  noteForeground: async () => {}
}))
vi.mock('./windows', () => ({ getPillWindow: () => ({ webContents: { send: vi.fn() } }), getOverlayWindows: () => [] }))
vi.mock('./services', () => ({ getHelper: () => null }))
vi.mock('./ask/context', () => ({ prefetchContext: async () => ({ foreground: null, elements: [] }) }))
vi.mock('./marks', () => ({ hasMarks: () => false, clearMarks: vi.fn() }))
vi.mock('./voice/tts/speaker', () => ({ stopSpeaking: vi.fn() }))
vi.mock('./inkMode', () => ({ startInk: vi.fn(), stopInk: vi.fn(async () => null), clearInk: vi.fn() }))

import { onTalkStart, onTalkStop, openAskBar, setHandlers, takeAskShot } from './conductor'

beforeEach(() => {
  pill.states.length = 0
  pill.expanded.length = 0
})

describe('conductor', () => {
  it('keeps the voice error visible after the keys are released', async () => {
    setHandlers({
      startVoice: async () => {
        throw new Error('Add a Deepgram key in Settings to talk')
      },
      stopVoice: async () => '',
      ask: vi.fn(async () => {})
    })
    await onTalkStart()
    await onTalkStop()
    expect(pill.states.at(-1)).toEqual(['error', 'Add a Deepgram key in Settings to talk'])
  })

  it('sends the screenshot with a question typed after clicking the pill', async () => {
    const ask = vi.fn(async () => {})
    setHandlers({ ask })
    await takeAskShot()
    const { consumeAskShot } = await import('./conductor')
    const shot = await consumeAskShot()
    expect(shot?.jpegBase64).toBe('AA')
  })

  it('takes a screenshot before expanding the pill for Ctrl+Alt+X', async () => {
    await openAskBar()
    expect(pill.expanded).toEqual([true])
    const { consumeAskShot } = await import('./conductor')
    expect((await consumeAskShot())?.jpegBase64).toBe('AA')
  })
})
