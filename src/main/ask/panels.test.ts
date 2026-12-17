import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  class FakeWindow {
    visible = false
    destroyed = false
    sent: [string, any][] = []
    handlers: Record<string, ((e: any) => void)[]> = {}
    webContents = { send: (ch: string, m: any) => this.sent.push([ch, m]), capturePage: async () => null }
    on(ev: string, fn: (e: any) => void): void {
      ;(this.handlers[ev] ??= []).push(fn)
    }
    emit(ev: string): boolean {
      let prevented = false
      for (const fn of this.handlers[ev] ?? []) fn({ preventDefault: () => (prevented = true) })
      return prevented
    }
    isDestroyed = (): boolean => this.destroyed
    isVisible = (): boolean => this.visible
    getBounds = (): object => ({ x: 0, y: 0, width: 400, height: 400 })
    setBounds(): void {}
    showInactive(): void {
      this.visible = true
    }
    hide(): void {
      this.visible = false
    }
    close(): void {
      if (this.destroyed || this.emit('close')) return
      this.destroyed = true
      this.visible = false
      this.emit('closed')
    }
  }
  return { FakeWindow, wins: {} as Record<string, InstanceType<typeof FakeWindow>>, ipc: {} as Record<string, (e: any, p: any) => void> }
})

vi.mock('electron', () => ({
  app: { on: vi.fn() },
  BrowserWindow: class {},
  dialog: {},
  ipcMain: { on: (ch: string, fn: any) => (h.ipc[ch] = fn), handle: vi.fn(), removeListener: vi.fn() },
  screen: { getDisplayMatching: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) }
}))
vi.mock('../windows', () => ({
  createPanelWindow: (_id: string, role: string) => (h.wins[role] = new h.FakeWindow()),
  getOverlayWindow: () => ({ webContents: { send: vi.fn() } }),
  getPillWindow: () => null
}))

import { IPC } from '@shared/ipc'
import { anyPairOpen, closeAllPairs, closePair, hasPair, isParked, onPairClosed, onWindowClosed, openPair, parkWindow, registerPanelIpc, reveal, sendPanel } from './panels'

const closed: string[] = []
const windowClosed: string[] = []
registerPanelIpc(() => {})
onPairClosed((id) => closed.push(id))
onWindowClosed((_id, role) => windowClosed.push(role))

/** An answer whose windows have loaded. `show` lists the ones on screen. */
function answer(show: ('notes' | 'sketch')[], done = true): string {
  const id = openPair({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } } as never)
  for (const role of ['notes', 'sketch']) h.ipc[IPC.panelReady](null, { id, role })
  sendPanel(id, IPC.panelInit, { conversationId: 'c', question: 'q' })
  for (const r of show) reveal(id, r)
  if (done) sendPanel(id, IPC.panelDone, {})
  return id
}
const close = (id: string, role: string): void => {
  h.ipc[IPC.panelClose](null, { id, role })
  vi.advanceTimersByTime(1000)
}

beforeEach(() => {
  vi.useFakeTimers()
  closeAllPairs()
  vi.advanceTimersByTime(1000)
  closed.length = windowClosed.length = 0
})

describe('closing answer windows', () => {
  it('closing the drawing leaves the written answer open', () => {
    const id = answer(['notes', 'sketch'])
    close(id, 'sketch')
    expect(h.wins.sketch.visible).toBe(false)
    expect(h.wins.notes.visible).toBe(true)
    expect(hasPair(id)).toBe(true)
    expect(closed).toEqual([])
    expect(windowClosed).toEqual(['sketch'])
  })

  it('closing the written answer leaves the drawing open', () => {
    const id = answer(['notes', 'sketch'])
    close(id, 'notes')
    expect(h.wins.notes.visible).toBe(false)
    expect(h.wins.sketch.visible).toBe(true)
    expect(hasPair(id)).toBe(true)
  })

  it('closing the last open window ends the answer', () => {
    const id = answer(['notes', 'sketch'])
    close(id, 'sketch')
    close(id, 'notes')
    expect(hasPair(id)).toBe(false)
    expect(closed).toEqual([id])
    expect(h.wins.notes.destroyed && h.wins.sketch.destroyed).toBe(true)
  })

  it('closing the only window that was ever shown ends the answer, even while it is being written', () => {
    const id = answer(['notes'], false)
    close(id, 'notes')
    expect(closed).toEqual([id])
  })

  it('closing the drawing does not cut off an answer that is only spoken', () => {
    const id = answer(['sketch'], false)
    close(id, 'sketch')
    expect(h.wins.sketch.visible).toBe(false)
    expect(closed).toEqual([])
    // Nothing is left on screen once it is complete, so the answer ends then.
    sendPanel(id, IPC.panelDone, {})
    vi.advanceTimersByTime(1000)
    expect(closed).toEqual([id])
  })

  it('a closed drawing stays closed for this answer and comes back for the next question', () => {
    const id = answer(['notes', 'sketch'], false)
    close(id, 'sketch')
    reveal(id, 'sketch')
    expect(h.wins.sketch.visible).toBe(false)
    sendPanel(id, 'panel:turn', { question: 'next' })
    reveal(id, 'sketch')
    expect(h.wins.sketch.visible).toBe(true)
  })

  it('a new drawing that arrives while the old one slides out is not hidden', () => {
    const id = answer(['notes', 'sketch'])
    h.ipc[IPC.panelClose](null, { id, role: 'sketch' })
    sendPanel(id, 'panel:turn', { question: 'next' })
    reveal(id, 'sketch')
    vi.advanceTimersByTime(1000)
    expect(h.wins.sketch.visible).toBe(true)
  })

  it('Alt+F4 on the drawing behaves like its close button', () => {
    const id = answer(['notes', 'sketch'])
    h.wins.sketch.close()
    vi.advanceTimersByTime(1000)
    expect(h.wins.sketch.visible).toBe(false)
    expect(h.wins.notes.visible).toBe(true)
    expect(hasPair(id)).toBe(true)
  })

  it('discarding a minimized drawing keeps the written answer', async () => {
    const id = answer(['notes', 'sketch'])
    await parkWindow(id, 'sketch', 't')
    expect(isParked(id)).toBe(true)
    h.ipc['panel:discard'](null, `${id}:sketch`)
    vi.advanceTimersByTime(1000)
    expect(isParked(id)).toBe(false)
    expect(h.wins.notes.visible).toBe(true)
    expect(hasPair(id)).toBe(true)
  })

  it('a minimized window counts as open', async () => {
    const id = answer(['notes', 'sketch'])
    await parkWindow(id, 'notes', 't')
    close(id, 'sketch')
    expect(hasPair(id)).toBe(true)
    expect(isParked(id)).toBe(true)
  })

  it('the notch\'s Close answer still closes both', () => {
    const id = answer(['notes', 'sketch'])
    closePair(id)
    vi.advanceTimersByTime(1000)
    expect(closed).toEqual([id])
    expect(h.wins.notes.destroyed && h.wins.sketch.destroyed).toBe(true)
  })

  it('an answer with nothing on screen is not offered for closing', () => {
    answer([])
    expect(anyPairOpen()).toBe(false)
  })
})
