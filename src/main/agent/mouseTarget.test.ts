import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ clipboard: {}, shell: {}, desktopCapturer: {}, screen: {}, ipcMain: { on: vi.fn(), handle: vi.fn() }, app: { getPath: () => '.' }, BrowserWindow: class {}, safeStorage: {}, nativeTheme: {}, Notification: class {} }))
import { executeTool, mouseTarget } from './tools'

const seen = { ctx: { elements: [{ id: 3, x: 100, y: 200, w: 40, h: 20 }] }, words: Promise.resolve([{ t: 'Save', x: 500, y: 600, w: 30, h: 10, l: 0 }]) } as never

describe('mouseTarget', () => {
  it('clicks the middle of an element, or of words, or a point', async () => {
    expect(await mouseTarget({ on: 'e3' }, seen)).toEqual({ x: 120, y: 210 })
    expect(await mouseTarget({ find: 'save' }, seen)).toEqual({ x: 515, y: 605 })
    expect(await mouseTarget({ x: 5, y: 6 }, seen)).toEqual({ x: 5, y: 6 })
  })
  it('falls back to the coordinates given with a name that is gone', async () => {
    expect(await mouseTarget({ on: 'e9', x: 5, y: 6 }, seen)).toEqual({ x: 5, y: 6 })
    expect(await mouseTarget({ find: 'nothing like it', x: 5, y: 6 }, seen)).toEqual({ x: 5, y: 6 })
  })
  it('clicks the button that has the name, not the one beside it', async () => {
    const bar = { ctx: { elements: [{ id: 1, name: 'like this video', x: 100, y: 400, w: 40, h: 30 }, { id: 2, name: 'Dislike this video', x: 142, y: 400, w: 40, h: 30 }] }, words: Promise.resolve([]) } as never
    expect(await mouseTarget({ x: 160, y: 415, target: 'thumbs-up like button' }, bar)).toEqual({ x: 120, y: 415 })
  })
  it('never guesses', async () => {
    await expect(mouseTarget({ on: 'e9' }, seen)).rejects.toThrow(/no element e9/)
    await expect(mouseTarget({ find: 'nothing like it' }, seen)).rejects.toThrow(/was not found/)
    await expect(mouseTarget({}, seen)).rejects.toThrow(/Say where/)
    await expect(mouseTarget({ x: null, y: 3 }, seen)).rejects.toThrow(/Say where/)
  })
})

describe('typing into a field', () => {
  const setup = (changed = false, over: object = {}) => {
    const did: string[] = []
    const ctx = {
      display: () => ({ bounds: { x: 0, y: 0, width: 1000, height: 1000 }, scaleFactor: 1 }),
      helper: { call: async (cmd: string, a: any) => cmd !== 'focusedIsPassword' && did.push(cmd === 'mouse' ? `${a.action} ${a.x},${a.y}` : `${cmd} ${a.text ?? a.combo}`) },
      acquireInput: async () => {},
      settle: async () => ({ changed }),
      seen,
      ...over
    } as never
    return { did, ctx }
  }
  it('clicks the field and types, in one step', async () => {
    const { did, ctx } = setup()
    await executeTool({ name: 'type_text', args: { text: 'Sara', on: 'e3', replace: true } }, ctx)
    expect(did).toEqual(['click 120,210', 'keys ctrl+a', 'type Sara'])
  })
  it('types where the cursor is when no field is named', async () => {
    const { did, ctx } = setup()
    await executeTool({ name: 'type_text', args: { text: 'Sara' } }, ctx)
    expect(did).toEqual(['type Sara'])
  })
  it('types nothing when the click brought up another window', async () => {
    const { did, ctx } = setup(true)
    expect(await executeTool({ name: 'type_text', args: { text: 'Sara', on: 'e3' } }, ctx)).toMatchObject({ changed: true })
    expect(did).toEqual(['click 120,210'])
  })
  it('stops before typing when the click landed in a password field', async () => {
    const did: string[] = []
    const { ctx } = setup(false, { helper: { call: async (cmd: string) => (did.push(cmd), cmd === 'focusedIsPassword') } })
    await expect(executeTool({ name: 'type_text', args: { text: 'secret', on: 'e3' } }, ctx)).rejects.toThrow(/password field/)
    expect(did).not.toContain('type')
  })
  it('long text stops when the task is stopped or the user takes over', async () => {
    const typed: string[] = []
    let n = 0
    const { ctx } = setup(false, { helper: { call: async (cmd: string, a: any) => cmd === 'type' && typed.push(a.text) }, interrupted: () => (++n > 3 ? 'the user used the PC' : null) })
    const r = await executeTool({ name: 'type_text', args: { text: 'x'.repeat(400) } }, ctx)
    expect(typed.join('').length).toBeLessThan(200)
    expect(r).toMatchObject({ changed: true })
    expect(r.text).toMatch(/Typed only the first \d+ of 400/)
  })
  it('does nothing once the task is stopped while it waited for the mouse', async () => {
    const ctl = new AbortController()
    const { did, ctx } = setup(false, { signal: ctl.signal, acquireInput: async () => ctl.abort() })
    await expect(executeTool({ name: 'mouse', args: { action: 'click', x: 1, y: 1 } }, ctx)).rejects.toThrow()
    expect(did).toEqual([])
  })
})

describe('tabs by name', () => {
  // Tabs down the side, as in Brave: clicking one shows it, ctrl+w closes the one shown.
  const browser = (tabs: string[], at = 0, stuck = false) => {
    const did: string[] = []
    const helper = {
      call: async (cmd: string, a: any) => {
        if (cmd === 'uia') return [{ id: 99, name: 'News', role: 'TabItem', x: 400, y: 100, w: 90, h: 37 }, ...tabs.map((name, i) => ({ id: i + 1, name: `${name} - Memory usage - 90 MB`, role: 'TabItem', x: 0, y: i * 20, w: 40, h: 20 }))]
        if (cmd === 'foreground') return { title: `${tabs[at]} - Brave`, process: 'brave', hwnd: '1' }
        if (cmd === 'mouse' && !stuck) at = Math.floor(a.y / 20)
        if (cmd === 'keys') {
          tabs.splice(at, 1)
          at = Math.max(0, Math.min(at, tabs.length - 1))
        }
        did.push(cmd)
        return true
      }
    }
    const ctx = { helper, acquireInput: async () => {}, settle: async () => ({ changed: false }) } as never
    return { tabs, did, close: (args: object) => executeTool({ name: 'tab', args: { action: 'close', ...args } }, ctx) }
  }
  it('closes one, or all of them, wherever they are', async () => {
    const a = browser(['Docs', '(639) Discord | Friends', '(639) Discord | Friends', 'GitHub'], 3)
    await a.close({ title: 'discord' })
    expect(a.tabs).toEqual(['Docs', '(639) Discord | Friends', 'GitHub'])
    const b = browser(['New Tab', 'Docs', 'New Tab'], 1)
    expect((await b.close({ title: 'new tab', all: true })).text).toMatch(/Closed 2 tabs/)
    expect(b.tabs).toEqual(['Docs'])
  })
  it('leaves the buttons of the page alone, even those that call themselves tabs', async () => {
    await expect(browser(['Docs', 'GitHub']).close({ title: 'news' })).rejects.toThrow(/No tab is called/)
  })
  it('never closes a tab it could not bring up, and says which ones there are', async () => {
    const a = browser(['Docs', 'News'], 0, true)
    await expect(a.close({ title: 'news' })).rejects.toThrow(/could not/i)
    expect(a.tabs).toEqual(['Docs', 'News'])
    await expect(a.close({ title: 'discord' })).rejects.toThrow(/"Docs", "News"/)
  })
})
