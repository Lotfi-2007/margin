import { spawn } from 'child_process'
import { app } from 'electron'
import type { WinHelper } from './helper'
import { appWindow, openWindows } from './windowList'

interface StartApp {
  name: string
  id: string
}

let apps: Promise<StartApp[]> | null = null

/** Every app in the Start menu, by the name the user sees. Read once; it takes about a second. */
function startApps(): Promise<StartApp[]> {
  apps ??= new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress'], { windowsHide: true })
    let out = ''
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')))
    const timer = setTimeout(() => child.kill(), 10_000)
    const done = (): void => {
      clearTimeout(timer)
      try {
        const list = [JSON.parse(out.replace(/^\uFEFF/, ''))].flat()
        resolve(list.map((a: any) => ({ name: String(a.Name ?? ''), id: String(a.AppID ?? '') })).filter((a) => a.name && a.id))
      } catch {
        apps = null
        resolve([])
      }
    }
    child.on('close', done)
    child.on('error', done)
  })
  return apps
}

/** Reads the list ahead of time, so the first "open ..." does not wait for it. */
export function warmUpApps(): void {
  void startApps()
}

const plain = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The app the user most likely means: the exact name, else the shortest name that contains every word. */
export function pickApp<T extends { name: string }>(list: T[], wanted: string): T | null {
  const want = plain(wanted.replace(/\b(the|app|application|program)\b/gi, ' '))
  if (!want) return null
  const words = want.split(' ')
  const hits = list
    .map((a) => ({ a, n: plain(a.name) }))
    .filter(({ n }) => words.every((w) => n.split(' ').some((x) => x.startsWith(w))) && !/\b(uninstall|readme|help|documentation)\b/.test(n))
  return hits.find(({ n }) => n === want)?.a ?? hits.sort((x, y) => x.n.length - y.n.length)[0]?.a ?? null
}

/** Whether this is what people call an installed app: its whole name, or the end of it ("chrome", "code"). */
export function isAppName(list: { name: string }[], name: string): boolean {
  const want = plain(name)
  return !!want && list.some((a) => plain(a.name) === want || plain(a.name).endsWith(` ${want}`))
}

export async function isInstalled(name: string): Promise<boolean> {
  return isAppName(await startApps(), name)
}

/** Brings an app that is already open to the front. False when it isn't open. */
export async function focusApp(helper: WinHelper, name: string): Promise<boolean> {
  const [list, installed] = await Promise.all([openWindows(helper), startApps()])
  const w = appWindow(list, pickApp(installed, name)?.name ?? name)
  return !!w && (await helper.call<boolean>('activate', { hwnd: w.hwnd, restore: true }, 2000).catch(() => false))
}

/** Starts an app by its Start menu name. False when there is none like it. */
export async function launchApp(name: string): Promise<boolean> {
  const hit = pickApp(await startApps(), name)
  if (!hit) return false
  spawn('explorer.exe', [`shell:AppsFolder\\${hit.id}`], { detached: true, stdio: 'ignore' }).unref()
  return true
}

const FOLDERS: Record<string, Parameters<typeof app.getPath>[0]> = { downloads: 'downloads', documents: 'documents', desktop: 'desktop', pictures: 'pictures', photos: 'pictures', music: 'music', videos: 'videos', home: 'home' }

/** Turns what people say into something that opens: "my downloads folder", "youtube.com". Unknown names come back as they are. */
export function spokenTarget(target: string, folder: (name: Parameters<typeof app.getPath>[0]) => string = (n) => app.getPath(n)): string {
  const t = target.trim()
  const name = plain(t).replace(/\b(my|the|folder)\b/g, ' ').replace(/\s+/g, ' ').trim()
  if (FOLDERS[name]) return folder(FOLDERS[name])
  if (/^(windows )?settings$/.test(name)) return 'ms-settings:'
  if (/^(?:[\w-]+\.)+(?:com|org|net|edu|gov|io|dev|app|ai|co|tv|me|info|dz|fr|uk|de|es|it|eu|ca|us)(?:[/?#]\S*)?$/i.test(t)) return `https://${t}`
  return t
}
