import { beforeEach, describe, expect, it, vi } from 'vitest'

/** What each model call answers, by the role its system prompt gives it. */
const h = vi.hoisted(() => ({
  route: 'text',
  drawer: ['title "Pump"\nmode 2d\n', 'rect 0 0 8 4 r=1\n'],
  calls: [] as { role: string; system: string }[],
  pill: [] as string[],
  shown: [] as string[],
  sent: [] as string[],
  windowClosed: null as null | ((id: string, role: string) => void),
  drawerGate: null as null | Promise<void>,
  agents: [] as string[],
  closedPairs: 0,
  saved: [] as any[]
}))

vi.mock('electron', () => ({ app: { isPackaged: true }, ipcMain: { on: vi.fn(), handle: vi.fn() }, screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ id: 1 }) } }))
vi.mock('../ai/deepseek', () => ({
  streamChat: async function* (o: any) {
    const system = o.messages[0].content as string
    const role = /dispatcher/.test(system) ? 'router' : /sketch artist/.test(system) ? 'drawer' : 'explainer'
    h.calls.push({ role, system })
    if (role === 'router') yield { type: 'text', delta: h.route }
    else if (role === 'explainer') yield { type: 'text', delta: 'Because it does.\n' }
    else {
      yield { type: 'reasoning', delta: 'hmm' }
      for (const d of h.drawer) {
        yield { type: 'text', delta: d }
        if (h.drawerGate) await h.drawerGate
        if (o.signal?.aborted) throw new DOMException('aborted', 'AbortError')
      }
    }
  }
}))
vi.mock('../services', () => ({
  getHelper: () => null,
  getHistory: () => ({ save: (c: any) => h.saved.push(structuredClone(c)) }),
  getUsage: () => ({ add: vi.fn() }),
  getSettings: () => ({
    getKey: () => 'k',
    get: () => ({ agentMode: 'auto', drawModel: 'deepseek-flash', drawEffort: 'high', explainEffort: 'none', voice: { showNotes: true } })
  })
}))
vi.mock('../pill', () => ({ setPill: (s: string) => h.pill.push(s), beginWork: () => () => {}, endDrawing: () => h.pill.push('endDrawing') }))
vi.mock('../marks', () => ({ clearMarks: vi.fn(), noteMark: vi.fn(), setBuddyMode: vi.fn(), updateExtras: vi.fn() }))
vi.mock('../windows', () => ({ getOverlayWindow: vi.fn() }))
vi.mock('../settingsRoute', () => ({ openSettings: vi.fn() }))
vi.mock('../voice/tts/speaker', () => ({ beginSpeech: () => null, isSpeaking: () => false }))
vi.mock('./pointer', () => ({ runPointer: vi.fn() }))
vi.mock('./context', () => ({ buildScreenContext: async () => ({ text: '', image: null, foregroundTitle: '', elements: [], words: [] }) }))
vi.mock('./panels', () => ({
  openPair: () => 'p1',
  hasPair: () => true,
  isParked: () => false,
  closePair: () => h.closedPairs++,
  onPairClosed: vi.fn(),
  onWindowClosed: (fn: any) => (h.windowClosed = fn),
  registerPanelIpc: vi.fn(),
  requestModelViews: async () => [],
  reveal: (_id: string, role: string) => h.shown.push(role),
  sendPanel: (_id: string, ch: string) => h.sent.push(ch)
}))

import { ask, registerAskIpc, setAgentStarter } from './pipeline'

registerAskIpc()
setAgentStarter((t) => h.agents.push(t))
const roles = (): string[] => h.calls.map((c) => c.role)

beforeEach(() => {
  h.calls.length = h.pill.length = h.shown.length = h.sent.length = h.agents.length = h.saved.length = 0
  h.closedPairs = 0
  h.drawerGate = null
})

describe('ask', () => {
  it('a question that needs no sketch never starts one or says it is drawing', async () => {
    h.route = 'text'
    await ask({ text: 'what is the capital of Peru?', shot: null })
    expect(roles()).toEqual(['router', 'explainer'])
    expect(h.pill).not.toContain('drawing')
    expect(h.shown).not.toContain('sketch')
    expect(h.calls[1].system).toContain('there is no sketch')
    expect(h.calls[1].system).not.toMatch(/\{\{|see how the arrow/)
  })

  it('a question that needs a sketch gets one', async () => {
    h.route = 'draw'
    await ask({ text: 'how does a pump work?', shot: null })
    expect(roles()[0]).toBe('router')
    expect(roles().slice(1).sort()).toEqual(['drawer', 'explainer'])
    expect(h.pill).toContain('drawing')
    expect(h.shown).toContain('sketch')
    expect(h.calls.find((c) => c.role === 'explainer')!.system).toContain('is drawing a sketch')
  })

  it('a task goes straight to an agent: nothing is drawn or explained', async () => {
    h.route = 'agent'
    await ask({ text: 'my downloads are a mess, sort them', shot: null })
    expect(roles()).toEqual(['router'])
    expect(h.agents).toEqual(['my downloads are a mess, sort them'])
    expect(h.pill).not.toContain('drawing')
    expect(h.closedPairs).toBeGreaterThan(0)
  })

  it('draws without a word when live mode asks for a sketch', async () => {
    h.route = 'text'
    await ask({ text: 'a pump', shot: null, sketchOnly: true })
    expect(roles()).toEqual(['drawer'])
    expect(h.shown).toEqual(['sketch'])
    expect(h.saved).toEqual([])
  })

  it('closing the drawing while it is made stops the drawing, not the answer', async () => {
    h.route = 'draw'
    let open = (): void => {}
    h.drawerGate = new Promise((r) => (open = r))
    const done = ask({ text: 'how does a pump work?', shot: null })
    await vi.waitFor(() => expect(h.pill).toContain('drawing'))
    h.windowClosed!('p1', 'sketch')
    expect(h.pill.at(-1)).toBe('endDrawing')
    open()
    await done
    expect(h.saved.at(-1).turns.at(-1).explanation).toContain('Because it does.')
    expect(h.sent).not.toContain('panel:error')
    expect(h.sent.at(-1)).toBe('panel:done')
  })
})
