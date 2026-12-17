import { basename } from 'path'
import type { WinHelper } from './helper'

export interface OpenWindow {
  hwnd: string
  title: string
  process: string
}

const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The open window the words most likely mean: the exact title, else the first that has every word in its title or app. */
export function pickWindow(list: OpenWindow[], wanted: string): OpenWindow | null {
  const want = plain(wanted.replace(/\b(the|my|window|app|tab)\b/gi, ' '))
  if (!want) return null
  const words = want.split(' ')
  return list.find((w) => plain(w.title) === plain(wanted)) ?? list.find((w) => words.every((x) => ` ${plain(`${w.title} ${w.process}`)} `.includes(` ${x}`))) ?? null
}

/**
 * The window of an app that is already open, by the app's Start menu name ("Brave", "Visual Studio Code"). Stricter than
 * pickWindow: a document that merely mentions the name is not the app.
 */
export function appWindow(list: OpenWindow[], app: string): OpenWindow | null {
  const name = plain(app)
  if (!name) return null
  const titled = list.find((w) => {
    const t = plain(w.title)
    return t === name || t.endsWith(` ${name}`)
  })
  if (titled) return titled
  const last = name.split(' ').at(-1)!
  return (
    list.find((w) => {
      const p = w.process.toLowerCase()
      return p === name.replace(/ /g, '') || p === last || (last.length >= 4 && p.endsWith(last))
    }) ?? null
  )
}

export function openWindows(helper: WinHelper): Promise<OpenWindow[]> {
  return helper.call<OpenWindow[]>('windows', {}, 1500).catch(() => [])
}

export type WindowAction = 'maximize' | 'minimize' | 'restore'

/** Margin's own windows are never what the user means by "the window". */
const OWN = basename(process.execPath).replace(/\.exe$/i, '').toLowerCase()

/** Maximizes, minimizes or restores the window named, or the one in front. Returns its title; throws when it didn't work. */
export async function setWindow(helper: WinHelper, action: WindowAction, name?: string, own = OWN): Promise<string> {
  if (!['maximize', 'minimize', 'restore'].includes(action)) throw new Error('action must be maximize, minimize or restore.')
  const [all, front] = await Promise.all([openWindows(helper), helper.call<OpenWindow>('foreground', {}, 1500).catch(() => null)])
  const list = all.filter((w) => w.process.toLowerCase() !== own)
  const w = name ? (appWindow(list, name) ?? pickWindow(list, name)) : (list.find((x) => x.hwnd === front?.hwnd) ?? list[0])
  if (!w) throw new Error(name ? `No open window is called "${name}". Open windows: ${list.map((x) => `"${x.title}"`).join(', ') || 'none'}.` : 'There is no window open.')
  if (!(await helper.call<boolean>('window', { hwnd: w.hwnd, action }, 2500))) throw new Error(`Windows would not ${action} "${w.title}".`)
  return w.title
}
