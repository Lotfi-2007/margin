import { describe, expect, it } from 'vitest'
import { appWindow, pickWindow, setWindow } from './windowList'

const list = [
  { hwnd: '1', title: 'Biology notes - Word', process: 'WINWORD' },
  { hwnd: '2', title: 'Inbox - Gmail - Google Chrome', process: 'chrome' },
  { hwnd: '3', title: 'Margin test form', process: 'electron' }
]
it.each([
  ['Margin test form', '3'],
  ['gmail', '2'],
  ['chrome', '2'],
  ['word', '1'],
  ['the biology notes window', '1'],
  ['WINWORD', '1'],
  ['photoshop', undefined]
])('"%s" is window %s', (t, want) => expect(pickWindow(list, t)?.hwnd).toBe(want))


const open = [
  { hwnd: '1', title: 'Brave new world notes - Word', process: 'WINWORD' },
  { hwnd: '2', title: 'YouTube', process: 'brave' },
  { hwnd: '3', title: 'Everything Is An AD Now. - YouTube - Brave', process: 'brave' },
  { hwnd: '4', title: 'Some Song - Some Artist', process: 'Spotify' },
  { hwnd: '5', title: 'Downloads - File Explorer', process: 'explorer' },
  { hwnd: '6', title: 'main.ts - margin - Visual Studio Code', process: 'Code' },
  { hwnd: '7', title: 'Inbox - Google Chrome', process: 'chrome' },
  { hwnd: '8', title: 'New tab - Work - Microsoft​ Edge', process: 'msedge' }
]
it.each([
  ['Brave', '3'], ['Spotify', '4'], ['File Explorer', '5'], ['Visual Studio Code', '6'], ['Google Chrome', '7'], ['Word', '1'], ['Microsoft Edge', '8'],
  ['Notes', undefined], ['Chrome Remote Desktop', undefined], ['WordPad', undefined], ['YouTube Music', undefined]
])('the app "%s" is already open in window %s', (name, want) => expect(appWindow(open, name)?.hwnd).toBe(want))

describe('setWindow', () => {
  const helper = (front: string, ok = true) => {
    const did: object[] = []
    const call = async (cmd: string, args: object): Promise<unknown> => (cmd === 'windows' ? [{ hwnd: '9', title: 'Margin', process: 'Margin' }, ...open] : cmd === 'foreground' ? { hwnd: front } : (did.push(args), ok))
    return { did, h: { call } as never }
  }
  it('takes the window in front, the one named, and never one of its own', async () => {
    const a = helper('3')
    expect(await setWindow(a.h, 'maximize')).toBe('Everything Is An AD Now. - YouTube - Brave')
    await setWindow(a.h, 'minimize', 'BRAVE')
    await setWindow(a.h, 'minimize', 'downloads')
    expect(a.did).toEqual([{ hwnd: '3', action: 'maximize' }, { hwnd: '3', action: 'minimize' }, { hwnd: '5', action: 'minimize' }])
    const b = helper('9')
    await setWindow(b.h, 'maximize', undefined, 'margin')
    expect(b.did).toEqual([{ hwnd: '1', action: 'maximize' }])
  })
  it('never claims what did not happen', async () => {
    await expect(setWindow(helper('3', false).h, 'maximize')).rejects.toThrow(/would not maximize/)
    await expect(setWindow(helper('3').h, 'maximize', 'photoshop')).rejects.toThrow(/No open window/)
  })
})
