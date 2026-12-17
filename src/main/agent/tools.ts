import { clipboard, shell, type Display } from 'electron'
import { spawn } from 'child_process'
import { homedir } from 'os'
import type { MarkOp } from '@shared/scene/types'
import type { ToolDef } from '../ai/deepseek'
import { webFetch, webSearch } from '../ai/webtools'
import { captureScreen } from '../win/capture'
import { normToPhysical } from '../win/coords'
import { focusApp, launchApp, spokenTarget } from '../win/apps'
import { openWindows, pickWindow, setWindow, type WindowAction } from '../win/windowList'
import type { UiaElement, WinHelper } from '../win/helper'
import { buildScreenContext, prefetchContext, type ScreenContext } from '../ask/context'
import { findWords, namedNear } from '../ask/snap'
import type { ToolResult } from './runner'
import { listDir, movePath, readText, resolvePath, searchFiles, writeText } from './fsTools'
import { makePdf } from './pdf'
import { addEvent, getCalendar, removeEvent } from '../calendar'
import { getMedia, mediaCommand } from '../media'
import { getSettings } from '../services'
import { clock, dayKey, isDay, mediaPosition, MEDIA_COMMANDS, type MediaCommand } from '@shared/live'

const EFFECT = {
  type: 'string',
  enum: ['navigate', 'input', 'submit', 'confirm', 'send', 'purchase'],
  description:
    'Honest effect of this action: navigate (focus/open/scroll), input (typing into a field), submit (submits a form/search), confirm (OK/Yes in a dialog), send (sends a message/email/post), purchase (buys/pays).'
}

const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolDef => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } }
})

export const TOOL_DEFS: ToolDef[] = [
  fn('look', 'Take a fresh screenshot plus the list of visible UI elements (with 0-1000 coordinates). Use before clicking and after actions to verify.', {}),
  fn('draw', 'Show the user a sketch in a floating panel, written in the scene language (2D diagrams or 3D models).', {
    title: { type: 'string' },
    scene: { type: 'string', description: 'Scene language lines.' }
  }, ['scene']),
  fn('point', 'Draw highlight marks on the real screen (0-1000 coordinates of the latest look).', {
    marks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['circle', 'box', 'underline', 'arrow', 'badge', 'note'] },
          x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
          text: { type: 'string' }
        },
        required: ['kind', 'x', 'y', 'w', 'h']
      }
    }
  }, ['marks']),
  fn('list_dir', 'List a folder. Paths may be absolute, start with ~ (home), or be relative to the Margin workspace.', { path: { type: 'string' } }, ['path']),
  fn('read_file', 'Read a text file.', { path: { type: 'string' } }, ['path']),
  fn('search_files', 'Find files by name (substring or glob like *.pdf), optionally containing some text.', {
    dir: { type: 'string' }, pattern: { type: 'string' }, content: { type: 'string' }
  }, ['dir', 'pattern']),
  fn('write_file', 'Create or overwrite a text file (creates folders).', { path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content']),
  fn('delete_path', 'Move a file or folder to the Recycle Bin.', { path: { type: 'string' } }, ['path']),
  fn('move_path', 'Move or rename a file or folder.', { from: { type: 'string' }, to: { type: 'string' } }, ['from', 'to']),
  fn('run_command', 'Run a PowerShell command (60s timeout). Prefer file tools for simple file work.', {
    command: { type: 'string' }, cwd: { type: 'string' }
  }, ['command']),
  fn('open', 'Open a URL in the browser, a file/folder with its default app, or an app by name (e.g. "notepad", "calc"). An app that is already open comes to the front; new_window opens another.', { target: { type: 'string' }, new_window: { type: 'boolean' } }, ['target']),
  fn('switch_window', 'Bring a window that is already open to the front, by its title or app name (see the open windows).', { title: { type: 'string' } }, ['title']),
  fn('window', 'Maximize, minimize or restore a window.', {
    action: { type: 'string', enum: ['maximize', 'minimize', 'restore'] },
    title: { type: 'string', description: 'Its title or app name; leave out for the one in front.' }
  }, ['action']),
  fn('tab', 'Close or show a tab of the browser in front, by words from its title.', {
    action: { type: 'string', enum: ['close', 'show'] }, title: { type: 'string' }, all: { type: 'boolean', description: 'Close every tab of that name.' }
  }, ['action', 'title']),
  fn('mouse', 'Use the mouse. Say where with on (an element from the latest list, best), or find (words on the screen, copied exactly), or x and y (0-1000 coordinates).', {
    action: { type: 'string', enum: ['move', 'click', 'double', 'right', 'scroll', 'drag'] },
    on: { type: 'string', description: 'Element id, e.g. "e12".' },
    find: { type: 'string', description: 'The exact words to click on.' },
    x: { type: 'number' }, y: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' },
    dy: { type: 'number', description: 'Scroll notches; positive scrolls down.' },
    target: { type: 'string', description: 'What you are clicking, in a few words.' },
    effect: EFFECT
  }, ['action', 'effect']),
  fn('type_text', 'Type text. Say which field with on or find (or x and y) and it is clicked first, all in one step; leave them out to type where the cursor is.', {
    text: { type: 'string' },
    on: { type: 'string', description: 'The field\'s element id, e.g. "e12".' },
    find: { type: 'string', description: 'The exact words in or on the field.' },
    x: { type: 'number' }, y: { type: 'number' },
    replace: { type: 'boolean', description: 'Replace what is already in the field.' },
    target: { type: 'string', description: 'The field, in a few words.' },
    effect: EFFECT
  }, ['text', 'effect']),
  fn('press_keys', 'Press a key or shortcut like "enter", "ctrl+s", "alt+tab".', { combo: { type: 'string' }, effect: EFFECT }, ['combo', 'effect']),
  fn('web_search', 'Search the web.', { query: { type: 'string' }, count: { type: 'number' } }, ['query']),
  fn('web_fetch', 'Read a web page as Markdown.', { url: { type: 'string' } }, ['url']),
  fn('clipboard_read', 'Read text from the clipboard.', {}),
  fn('clipboard_write', 'Put text on the clipboard.', { text: { type: 'string' } }, ['text']),
  fn('load_skill', 'Load a skill\'s full instructions (see the skills list in your instructions).', { name: { type: 'string' } }, ['name']),
  fn('read_skill_file', 'Read a file bundled with a skill (path relative to the skill folder).', { name: { type: 'string' }, path: { type: 'string' } }, ['name', 'path']),
  fn('make_pdf', 'Write a designed PDF document from Markdown (headings, lists, tables, quotes, code, images by local path or https URL, <!-- pagebreak -->). Use it for reports, summaries, CVs, letters, study notes: anything the user wants as a PDF.', {
    path: { type: 'string', description: 'Where to save, e.g. "report.pdf" (in the workspace) or "~/Desktop/report.pdf".' },
    content: { type: 'string', description: 'The whole document in Markdown.' },
    title: { type: 'string', description: 'Shown large at the top of the first page.' },
    subtitle: { type: 'string', description: 'Small line under the title: author, date, course...' },
    landscape: { type: 'boolean' }
  }, ['path', 'content']),
  fn('calendar_add', "Add an event to the user's Margin calendar (shown in the notch; Margin reminds them before it starts).", {
    title: { type: 'string' },
    date: { type: 'string', description: 'YYYY-MM-DD' },
    time: { type: 'string', description: '24-hour HH:MM. Leave out for an all-day event.' },
    notes: { type: 'string' }
  }, ['title', 'date']),
  fn('calendar_list', "List events in the user's Margin calendar between two days (default: today and the next 14 days).", {
    from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' }
  }),
  fn('calendar_remove', 'Remove an event from the calendar by its id (from calendar_list).', { id: { type: 'string' } }, ['id']),
  fn('now_playing', 'What music or video is playing on this PC right now (title, artist, app, position).', {}),
  fn('media_control', 'Control what is playing on this PC.', { action: { type: 'string', enum: ['toggle', 'play', 'pause', 'next', 'prev'] } }, ['action']),
  fn('wait_for_user', 'Show the user a message with a Next button and wait until they click it. Use between guided steps.', { message: { type: 'string' } }, ['message'])
]

export interface SkillsAccess {
  load(name: string): string
  readFile(name: string, rel: string): string
}

export interface ToolContext {
  agentId: string
  workspace: string
  helper: WinHelper
  deepseekKey: string
  vision: boolean
  /** Display used for 0-1000 coordinates; updated by look. */
  display: () => Display
  setDisplay: (d: Display) => void
  acquireInput: () => Promise<void>
  draw: (title: string, scene: string) => void
  point: (marks: MarkOp[], display: Display) => void
  wait: (message: string) => Promise<void>
  skills: SkillsAccess | null
  /** The latest look, for clicking by element or by words. Its words may still be on their way. */
  seen?: { ctx: ScreenContext; words: Promise<ScreenContext['words']> } | null
  setSeen?: (s: { ctx: ScreenContext; words: Promise<ScreenContext['words']> }) => void
  /** Live tasks wait for the screen to settle instead of for a fixed time, and learn whether the window changed. */
  settle?: (maxMs: number) => Promise<{ changed: boolean }>
  /** Lets a click through Margin's own bubble if it is in the way. Returns how to put it back. */
  clearWay?: (x: number, y: number) => () => void
  /** Ends when the task is stopped. */
  signal?: AbortSignal
  /** Why a long action should break off now (the user took over, or said something new); null to go on. */
  interrupted?: () => string | null
}

function stopIfAborted(ctx: ToolContext): void {
  if (ctx.signal?.aborted) throw new DOMException('Stopped', 'AbortError')
}

/** Text goes out in pieces this long, so "stop" and the user's own hands cut it off at once. */
const TYPE_PIECE = 40

/** Where a mouse action goes, in 0-1000 coordinates. */
export async function mouseTarget(a: any, seen: ToolContext['seen']): Promise<{ x: number; y: number }> {
  const middle = (b: { x: number; y: number; w: number; h: number }): { x: number; y: number } => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
  if (typeof a.on === 'string' && a.on) {
    const el = seen?.ctx.elements.find((e) => `e${e.id}` === a.on.trim().toLowerCase())
    if (el) return middle(el)
    if (!a.find && !Number.isFinite(Number(a.x ?? NaN))) throw new Error(`There is no element ${a.on} on the screen now. Pick one from the latest list, or use find or x and y.`)
  }
  if (typeof a.find === 'string' && a.find.trim()) {
    const hit = findWords(a.find, (await seen?.words.catch(() => [])) ?? [])
    if (hit) return middle(hit)
    if (!Number.isFinite(Number(a.x ?? NaN))) throw new Error(`"${a.find}" was not found on the screen. Use on, or x and y.`)
  }
  const x = Number(a.x ?? NaN)
  const y = Number(a.y ?? NaN)
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Say where: on, find, or x and y.')
  const named = typeof a.target === 'string' && seen ? namedNear(a.target, { x, y }, seen.ctx.elements) : null
  return named ? middle(named) : { x, y }
}

function runPowerShell(command: string, cwd: string, timeoutMs = 60_000, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], {
      cwd,
      windowsHide: true
    })
    let out = ''
    const cap = (b: Buffer): void => {
      if (out.length < 20_000) out += b.toString('utf8')
    }
    child.stdout.on('data', cap)
    child.stderr.on('data', cap)
    const timer = setTimeout(() => {
      child.kill()
      out += '\n(timed out after 60s)'
    }, timeoutMs)
    const stop = (): void => {
      out += '\n(stopped by the user)'
      child.kill()
    }
    if (signal?.aborted) stop()
    signal?.addEventListener('abort', stop, { once: true })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      const text = out.length > 20_000 ? out.slice(0, 20_000) + '\n…(output truncated)' : out
      resolve(`exit code ${code}\n${text.trim() || '(no output)'}`)
    })
    child.on('error', (e) => {
      clearTimeout(timer)
      resolve(`Error starting PowerShell: ${e.message}`)
    })
  })
}

/** One mouse action at a point in 0-1000 coordinates, through Margin's own bubble if that is in the way. */
async function clickAt(ctx: ToolContext, at: { x: number; y: number }, args: Record<string, unknown>): Promise<void> {
  const d = ctx.display()
  const pt = normToPhysical(d, at.x, at.y)
  const restore = ctx.clearWay?.(pt.x / d.scaleFactor, pt.y / d.scaleFactor)
  try {
    await ctx.helper.call('mouse', { ...args, x: pt.x, y: pt.y })
  } finally {
    restore?.()
  }
}

const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Closes or shows browser tabs by name. A tab is only closed once the window's title shows that it is the one in front. */
async function useTab(ctx: ToolContext, action: string, title: string, all: boolean): Promise<ToolResult> {
  const want = plain(title).split(' ').filter(Boolean)
  if (!want.length || !['close', 'show'].includes(action)) throw new Error('Say which tab, and close or show.')
  await ctx.acquireInput()
  const front = async (): Promise<string> => plain((await ctx.helper.call<{ title: string }>('foreground', {}, 1500)).title.replace(/ [-–—] [^-–—]*$/, ''))
  const isFront = (name: string, page: string): boolean => !!page && plain(name).startsWith(page)
  let closed = 0
  for (; closed < 12; ) {
    stopIfAborted(ctx)
    const page = await front()
    const found = (await ctx.helper.call<UiaElement[]>('uia', { max: 150 }, 3500)).filter((e) => e.role === 'TabItem')
    // Websites have tabs of their own. The browser's look like the one that is in front now.
    const current = found.find((e) => isFront(e.name, page))
    const tabs = current ? found.filter((e) => Math.abs(e.h - current.h) <= 3) : found
    const hits = tabs.filter((t) => want.every((w) => ` ${plain(t.name)}`.includes(` ${w}`)))
    if (!hits.length) {
      if (closed) break
      throw new Error(`No tab is called "${title}". Tabs: ${tabs.map((t) => `"${t.name.replace(/ - Memory usage.*$/, '').slice(0, 60)}"`).join(', ') || 'none found in the window in front'}.`)
    }
    const t = hits.find((h) => isFront(h.name, page)) ?? hits[0]
    if (!isFront(t.name, page)) {
      await ctx.helper.call('mouse', { action: 'click', x: Math.round(t.x + t.w / 2), y: Math.round(t.y + t.h / 2) })
      let shown = false
      for (let k = 0; k < 12 && !shown; k++) {
        shown = isFront(t.name, await front())
        if (!shown) await sleep(60)
      }
      if (!shown) throw new Error(`The tab "${title}" could not be brought to the front, so nothing was closed.`)
    }
    if (action === 'show') return { text: `"${t.name}" is in front.`, ...(ctx.settle ? await ctx.settle(900) : {}) }
    await ctx.helper.call('keys', { combo: 'ctrl+w' })
    closed++
    if (!all) break
    await (ctx.settle?.(500) ?? sleep(300))
  }
  const after = ctx.settle ? await ctx.settle(900) : { changed: false }
  return { text: `Closed ${closed} tab${closed === 1 ? '' : 's'} called "${title}".`, ...after }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Executes one agent tool call. Throws on failure; the runner reports errors back to the model. */
export async function executeTool(call: { name: string; args: any }, ctx: ToolContext): Promise<ToolResult> {
  const a = call.args ?? {}
  const home = homedir()
  const p = (x: unknown): string => resolvePath(String(x ?? ''), ctx.workspace, home)

  switch (call.name) {
    case 'look': {
      const prefetched = prefetchContext(ctx.helper, true, ctx.display())
      const shot = await captureScreen(ctx.display().id).then((c) => ({ ...c, prefetched }))
      ctx.setDisplay(shot.display)
      const sc = await buildScreenContext(shot, ctx.helper, ctx.vision)
      ctx.setSeen?.({ ctx: sc, words: Promise.resolve(sc.words) })
      return { text: sc.text, image: sc.image ?? undefined }
    }
    case 'draw':
      ctx.draw(String(a.title ?? 'Sketch'), String(a.scene ?? ''))
      return { text: 'The sketch is showing in a panel.' }
    case 'point': {
      const marks: MarkOp[] = (Array.isArray(a.marks) ? a.marks : []).map((m: any) => ({
        op: 'mark', kind: m.kind, x: Number(m.x), y: Number(m.y), w: Number(m.w ?? 0), h: Number(m.h ?? 0), text: m.text
      }))
      ctx.point(marks, ctx.display())
      return { text: `Drew ${marks.length} mark(s).` }
    }
    case 'list_dir':
      return { text: listDir(p(a.path)) }
    case 'read_file':
      return { text: readText(p(a.path)) }
    case 'search_files': {
      const found = searchFiles(p(a.dir), String(a.pattern ?? '*'), a.content ? String(a.content) : undefined)
      return { text: found.length ? found.join('\n') : 'No matching files.' }
    }
    case 'write_file':
      writeText(p(a.path), String(a.content ?? ''))
      return { text: `Wrote ${p(a.path)}` }
    case 'delete_path':
      await shell.trashItem(p(a.path))
      return { text: `Moved ${p(a.path)} to the Recycle Bin.` }
    case 'move_path':
      movePath(p(a.from), p(a.to))
      return { text: `Moved to ${p(a.to)}` }
    case 'run_command':
      return { text: await runPowerShell(String(a.command ?? ''), a.cwd ? p(a.cwd) : ctx.workspace, 60_000, ctx.signal) }
    case 'open': {
      const opened = async (text: string): Promise<ToolResult> => (ctx.settle ? { text, ...(await ctx.settle(2500)) } : { text })
      const t = spokenTarget(String(a.target ?? ''))
      if (/^(https?:|mailto:|ms-settings:)/i.test(t)) {
        await shell.openExternal(t)
        return opened(`Opened ${t}`)
      }
      if (a.new_window !== true && !/[\\/:.]/.test(t) && (await focusApp(ctx.helper, t))) return opened(`${t} was already open and is in front now.`)
      const path = p(t)
      const err = await shell.openPath(path)
      if (!err) return opened(`Opened ${path}`)
      const out = await runPowerShell(`Start-Process -FilePath '${t.replace(/'/g, "''")}'`, ctx.workspace, 15_000)
      if (/exit code 0/.test(out)) return opened(`Started ${t}`)
      if (await launchApp(t)) return opened(`Started ${t}`)
      throw new Error(`Couldn't open "${t}": ${err}`)
    }
    case 'switch_window': {
      const list = await openWindows(ctx.helper)
      const w = pickWindow(list, String(a.title ?? ''))
      if (!w) throw new Error(`No open window is called "${a.title}". Open windows: ${list.map((x) => `"${x.title}"`).join(', ') || 'none'}. Use open to start an app.`)
      if (!(await ctx.helper.call<boolean>('activate', { hwnd: w.hwnd, restore: true }, 2000))) throw new Error(`Windows would not bring "${w.title}" to the front.`)
      const r = ctx.settle ? await ctx.settle(900) : (await sleep(350), { changed: true })
      return { text: `"${w.title}" is in front now.`, ...r }
    }
    case 'window': {
      const action = String(a.action ?? '') as WindowAction
      const title = await setWindow(ctx.helper, action, a.title ? String(a.title) : undefined)
      const r = ctx.settle ? await ctx.settle(900) : (await sleep(350), { changed: true })
      return { text: `"${title}": ${action} done.`, ...r }
    }
    case 'tab':
      return useTab(ctx, String(a.action ?? ''), String(a.title ?? ''), a.all === true)
    case 'mouse': {
      const at = await mouseTarget(a, ctx.seen)
      await ctx.acquireInput()
      stopIfAborted(ctx)
      const d = ctx.display()
      const args: Record<string, unknown> = { action: a.action }
      if (a.action === 'drag') {
        const p2 = normToPhysical(d, Number(a.x2), Number(a.y2))
        args.x2 = p2.x
        args.y2 = p2.y
      }
      if (a.action === 'scroll') args.dy = Math.round(Number(a.dy ?? 3))
      await clickAt(ctx, at, args)
      if (ctx.settle) return { text: 'Done.', ...(await ctx.settle(a.action === 'scroll' || a.action === 'move' ? 500 : 1200)) }
      await sleep(350)
      return { text: `Done (${a.action} at ${Math.round(at.x)},${Math.round(at.y)}). Call look to check the result.` }
    }
    case 'type_text': {
      const into = a.on || a.find || (Number.isFinite(Number(a.x ?? NaN)) && Number.isFinite(Number(a.y ?? NaN)))
      const at = into ? await mouseTarget(a, ctx.seen) : null
      await ctx.acquireInput()
      stopIfAborted(ctx)
      if (at) {
        await clickAt(ctx, at, { action: 'click' })
        const moved = ctx.settle ? await ctx.settle(300) : (await sleep(250), { changed: false })
        // Another window came up instead of the field: typing would land in the wrong place.
        if (moved.changed) return { text: 'Clicked the field, but another window opened, so nothing was typed.', changed: true }
        // Whether this is a password was checked before the click, for the field that had the cursor then.
        if ((await ctx.helper.call<boolean>('focusedIsPassword', {}, 1500).catch(() => true)) === true) {
          throw new Error('That is a password field. The cursor is in it now: call type_text again without on, find, x or y, so the user can be asked.')
        }
      }
      if (a.replace === true) await ctx.helper.call('keys', { combo: 'ctrl+a' })
      const text = String(a.text ?? '')
      for (let i = 0; i < text.length; i += TYPE_PIECE) {
        stopIfAborted(ctx)
        const why = ctx.interrupted?.()
        if (why) return { text: `Typed only the first ${i} of ${text.length} characters: ${why}. Look before going on.`, changed: true }
        await ctx.helper.call('type', { text: text.slice(i, i + TYPE_PIECE) }, 60_000)
      }
      if (ctx.settle) return { text: 'Typed.', ...(await ctx.settle(400)) }
      return { text: 'Typed.' }
    }
    case 'press_keys':
      await ctx.acquireInput()
      stopIfAborted(ctx)
      await ctx.helper.call('keys', { combo: String(a.combo ?? '') })
      if (ctx.settle) return { text: `Pressed ${a.combo}.`, ...(await ctx.settle(1500)) }
      await sleep(250)
      return { text: `Pressed ${a.combo}.` }
    case 'web_search': {
      const r = await webSearch(ctx.deepseekKey, String(a.query ?? ''), Math.min(15, Number(a.count ?? 8)))
      return { text: r.length ? r.map((x, i) => `${i + 1}. ${x.title}\n${x.url}\n${x.summary}`).join('\n\n') : 'No results.' }
    }
    case 'web_fetch': {
      const r = await webFetch(ctx.deepseekKey, String(a.url ?? ''))
      return { text: `# ${r.title}\n\n${r.content}` }
    }
    case 'clipboard_read':
      return { text: (await clipboard.readText()) || '(clipboard is empty)' }
    case 'clipboard_write':
      await clipboard.writeText(String(a.text ?? ''))
      return { text: 'Copied to the clipboard.' }
    case 'load_skill':
      if (!ctx.skills) throw new Error('No skills are installed.')
      return { text: ctx.skills.load(String(a.name ?? '')) }
    case 'read_skill_file':
      if (!ctx.skills) throw new Error('No skills are installed.')
      return { text: ctx.skills.readFile(String(a.name ?? ''), String(a.path ?? '')) }
    case 'make_pdf': {
      const accent = ({ terracotta: '#b4542f', ochre: '#a8741a', blue: '#2f5fa8' } as Record<string, string>)[getSettings().get().accent] ?? '#b4542f'
      const r = await makePdf({
        path: p(a.path || 'document.pdf'),
        content: String(a.content ?? ''),
        title: a.title ? String(a.title) : undefined,
        subtitle: a.subtitle ? String(a.subtitle) : undefined,
        landscape: a.landscape === true,
        accent
      })
      return { text: `Saved the PDF (${r.pages} page${r.pages === 1 ? '' : 's'}) to ${r.path}. Use open to show it to the user if they would want to see it.` }
    }
    case 'calendar_add': {
      const ev = addEvent({ title: a.title, date: a.date, time: a.time, notes: a.notes })
      return { text: `Added "${ev.title}" on ${ev.date}${ev.time ? ` at ${ev.time}` : ' (all day)'} (id ${ev.id}).` }
    }
    case 'calendar_list': {
      const today = new Date()
      const from = isDay(a.from) ? a.from : dayKey(today)
      const to = isDay(a.to) ? a.to : dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 14))
      const list = getCalendar().list(from, to)
      return { text: list.length ? list.map((e) => `${e.id}  ${e.date} ${e.time ?? 'all day'}  ${e.title}${e.notes ? `  (${e.notes})` : ''}`).join('\n') : `No events from ${from} to ${to}.` }
    }
    case 'calendar_remove': {
      const gone = removeEvent(String(a.id ?? ''))
      if (!gone) throw new Error('No event has that id. Call calendar_list to see the ids.')
      return { text: `Removed "${gone.title}" (${gone.date}).` }
    }
    case 'now_playing': {
      if (!getSettings().get().notchLive.media) return { text: 'Now playing is turned off in Settings (Notch), so Margin does not look at what is playing.' }
      const m = getMedia()
      if (!m) return { text: 'Nothing is playing.' }
      const pos = m.duration ? ` ${clock(mediaPosition(m, Date.now()))} of ${clock(m.duration)}` : ''
      return { text: `${m.playing ? 'Playing' : 'Paused'}: "${m.title}"${m.artist ? ` by ${m.artist}` : ''}${m.album ? ` (${m.album})` : ''} in ${m.app || 'an app'}.${pos}` }
    }
    case 'media_control': {
      const action = String(a.action ?? '') as MediaCommand
      if (!MEDIA_COMMANDS.includes(action)) throw new Error('action must be toggle, play, pause, next or prev.')
      if (mediaCommand(action)) return { text: `Sent "${action}" to ${getMedia()?.app || 'the player'}.` }
      // Nothing is registered as playing (or now playing is off): the keyboard's media keys still reach most players.
      const key = { toggle: 'playpause', play: 'playpause', pause: 'playpause', next: 'nexttrack', prev: 'prevtrack' }[action]
      await ctx.helper.call('keys', { combo: key })
      return { text: `Pressed the ${key} media key.` }
    }
    case 'wait_for_user':
      await ctx.wait(String(a.message ?? 'Ready for the next step?'))
      return { text: 'The user clicked Next.' }
    default:
      throw new Error(`Unknown tool ${call.name}`)
  }
}
