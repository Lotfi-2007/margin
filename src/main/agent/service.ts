import { notify } from '../notify'
import { app, BrowserWindow, ipcMain, screen, type Display } from 'electron'
import { homedir } from 'os'
import { mkdirSync } from 'fs'
import { IPC } from '@shared/ipc'
import { VISION_MODELS } from '@shared/settings'
import { streamChat, type ChatMessage, type ContentPart } from '../ai/deepseek'
import { streamWithStallGuard } from '../ai/budget'
import type { Capture } from '../win/capture'
import { getHelper, getSettings, getUsage, workspaceDir } from '../services'
import { expandPill, getPillStatus, isPillExpanded, setAgentsRunning, setPill } from '../pill'
import { getPillWindow } from '../windows'
import { openSettings } from '../settingsRoute'
import type { WinHelper } from '../win/helper'
import { buildScreenContext } from '../ask/context'
import { appendToKeyedPanel, sendMarks, showAgentResult } from '../ask/pipeline'
import { AgentManager, InputLock, type AgentInfo, type Quick } from './manager'
import { ApprovalQueue } from './approvals'
import { classify, notForCommands } from './risk'
import { describeCall, runAgent, type ToolResult } from './runner'
import { TOOL_DEFS, executeTool, type SkillsAccess, type ToolContext } from './tools'
import type { LiveTask } from '@shared/livemode'
import { captureScreen } from '../win/capture'
import { prefetchContext } from '../ask/context'
import { clearWay } from '../windows'
import { openWindows } from '../win/windowList'
import { agentSystemPrompt } from './prompt'

const VK_ESCAPE = 0x1b
/** Going on with something small never takes a command line; with one at hand, the AI reaches for it. */
const QUICK_TOOLS = TOOL_DEFS.filter((t) => !['run_command', 'wait_for_user', 'draw', 'point'].includes(t.function.name))
const INPUT_TOOLS = new Set(['mouse', 'type_text', 'press_keys'])

let skillsProvider: () => { access: SkillsAccess; index: string } | null = () => null

export function setSkillsProvider(fn: typeof skillsProvider): void {
  skillsProvider = fn
}

const inputLock = new InputLock()
let lastResult: AgentInfo | null = null
let autoExpanded = false

function pushToPill(channel: string, payload: unknown): void {
  getPillWindow()?.webContents.send(channel, payload)
}

const approvals = new ApprovalQueue((items, waits) => {
  pushToPill(IPC.approvalRequest, { approvals: items, waits })
  if (items.length) approvalAsked()
  if (items.length || waits.length) {
    setPill('needs-approval', waits.length && !items.length ? 'waiting for you — click Next' : items.length === 1 ? 'needs your OK' : `${items.length} actions need your OK`)
    if (!isPillExpanded()) {
      autoExpanded = true
      expandPill(true, false)
    }
  } else {
    if (getPillStatus().state === 'needs-approval') setPill(manager.running() > 0 ? 'working' : 'idle')
    if (autoExpanded) expandPill(false)
    autoExpanded = false
  }
})

function details(name: string, a: any): string {
  switch (name) {
    case 'run_command':
      return String(a.command ?? '')
    case 'write_file':
      return `${a.path}\n\n${String(a.content ?? '').slice(0, 600)}`
    case 'make_pdf':
      return `${a.path}\n\n${String(a.content ?? '').slice(0, 600)}`
    case 'type_text':
      return String(a.text ?? '')
    case 'delete_path':
      return String(a.path ?? '')
    case 'move_path':
      return `${a.from}\n→ ${a.to}`
    default:
      return ''
  }
}

const manager: AgentManager<Capture | null> = new AgentManager<Capture | null>({
  maxAgents: () => getSettings().get().maxAgents,
  onUpdate: (agents) => {
    pushToPill(IPC.agentsUpdate, agents)
    agentsChanged()
    setAgentsRunning(agents.filter((a) => a.status === 'running').length)
  },
  onFinish: (info) => {
    approvals.dropAgent(info.id)
    lastResult = info
    if (info.live && !info.quiet) liveDone(info)
    if (info.status === 'done' && !info.quiet) appendToKeyedPanel(info.id, info.summary)
    if (info.quiet) {
      if (getPillStatus().state === 'working') setPill(manager.running() > 0 ? 'working' : 'idle')
    } else if (info.status === 'done') setPill('done', info.summary.split('\n')[0].slice(0, 90))
    else if (info.status === 'failed') setPill('error', info.summary.slice(0, 90))
    // A longer task that finishes while you are in another app gets a note, so you don't have to watch the notch.
    if ((info.status === 'done' || info.status === 'failed') && !info.live && Date.now() - info.startedAt > 20_000 && !BrowserWindow.getFocusedWindow()) {
      const first = info.summary.split('\n')[0].trim()
      notify({
        title: info.status === 'done' ? first.slice(0, 64) || 'Task finished' : 'The task did not finish',
        body: info.status === 'done' ? 'Margin finished this while you were away. Click to see what it did.' : first.slice(0, 120) || 'Click to see what happened.',
        onClick: () => showAgentResult(info.text.slice(0, 60), '', info.summary, `${info.id}:result`)
      })
    }
  },
  run: (info, signal, shot, quick) => runOne(info, signal, shot, quick)
})

async function runOne(info: AgentInfo, signal: AbortSignal, shot: Capture | null, quick?: Quick): Promise<string> {
  const store = getSettings()
  const key = store.getKey('deepseek')
  if (!key) {
    openSettings('ai')
    throw new Error('Add your DeepSeek key in Settings first.')
  }
  const settings = store.get()
  const model = settings.agentModel
  const vision = VISION_MODELS.includes(model)
  const workspace = workspaceDir()
  mkdirSync(workspace, { recursive: true })
  const helper = getHelper()

  let display: Display = shot?.display ?? quick?.display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  // Already decided: no time is spent on a picture. Should it go wrong, the agent gets a fresh one anyway.
  const ctx = quick ? null : await buildScreenContext(shot, helper, vision)
  const windowsLine = async (): Promise<string> => {
    const list = await openWindows(helper)
    return list.length ? `\nOpen windows, front to back: ${list.slice(0, 12).map((w) => `"${w.title.slice(0, 70)}" (${w.process})`).join(', ')}` : ''
  }
  const content: ContentPart[] = [{ type: 'text', text: ctx ? `${ctx.text}${manager.steering(info.id) ? await windowsLine() : ''}\n\nTask from the user: ${info.text}` : `Task from the user: ${info.text}${quick?.more ? `\nWhen they said this, "${quick.title}" was in front: that is what "this" means. You told them: "${quick.reply}". Your first steps follow. They may be only part of it: compare the new screen with everything they asked for, and do what is still missing. Don't repeat what worked. If nothing is missing, reply with just "ok".` : ''}` }]
  if (ctx?.image) content.push(ctx.image)
  const skills = skillsProvider()
  let releaseInput: (() => void) | null = null
  const steering = manager.steering(info.id)
  let seen: ToolContext['seen'] = null
  /** Opening a page a second time, because it was still loading, gives two of them. */
  const openedSites = new Set<string>()

  // ---- Live tasks: wait for the screen to settle rather than for a fixed time, and bring it back with each result.
  let front = steering ? await helper.call<{ hwnd?: string }>('foreground', {}, 1000).then((f) => f.hwnd ?? '').catch(() => '') : ''
  const settle = async (max: number): Promise<{ changed: boolean }> => {
    const b = display.bounds
    const k = display.scaleFactor
    const r = await helper.call<{ hwnd: string }>('settle', { x: Math.round(b.x * k), y: Math.round(b.y * k), w: Math.round(b.width * k), h: Math.round(b.height * k), max }, max + 2000).catch(() => null)
    const changed = !!r && !!front && r.hwnd !== front
    if (r) front = r.hwnd
    return { changed }
  }
  const observe = async (): Promise<ToolResult> => {
    // Windows and buttons take about 30 ms. The text takes longer, so it is read while the AI decides.
    const [prefetched, capture] = await Promise.all([prefetchContext(helper, true), captureScreen(display.id)])
    display = capture.display
    const now = await buildScreenContext({ ...capture, prefetched: Promise.resolve(prefetched) }, helper, vision)
    seen = { ctx: now, words: prefetchContext(null, false, display).then((p) => p.words) }
    return { text: now.text + (await windowsLine()), image: now.image ?? undefined }
  }
  if (quick?.ctx) seen = { ctx: quick.ctx, words: quick.words }
  else if (steering && shot && ctx) seen = { ctx, words: Promise.resolve(ctx.words) }
  // Another window came up since the live AI looked: what it wanted to click is not there any more. Look, then decide.
  const moved = !!quick?.hwnd && !!front && quick.hwnd !== front
  if (moved) {
    const now = await observe()
    content.splice(0, content.length, { type: 'text', text: `${now.text}\n\nTask from the user: ${info.text}` }, ...(now.image ? [now.image] : []))
  }

  try {
    const res = await runAgent(
      {
        id: info.id,
        system: agentSystemPrompt({ workspace, home: homedir(), vision, skillsIndex: skills?.index ?? '', now: new Date(), live: !!steering }),
        content,
        first: moved ? undefined : quick?.calls,
        more: quick?.more,
        ordered: !!quick && settings.approval !== 'strict',
        maxSteps: quick ? 10 : undefined
      },
      {
        signal,
        steering: steering ?? undefined,
        observe: steering ? observe : undefined,
        chat: (messages: ChatMessage[], s: AbortSignal, struggling?: boolean) =>
          (async function* () {
            // Live: no thinking, for speed, until steps start to fail.
            const effort = !steering ? settings.agentEffort : struggling ? (settings.agentEffort === 'none' ? 'low' : settings.agentEffort) : 'none'
            for await (const ev of streamWithStallGuard(streamChat, { key, model, messages, effort, tools: quick ? QUICK_TOOLS : TOOL_DEFS, signal: s, maxTokens: 8000 }, { firstMs: 45_000, idleMs: 60_000, retries: 2 })) {
              if (ev.type === 'usage') getUsage().add(model, ev.usage, 'agent')
              yield ev
            }
          })(),
        refuse: (call) => {
          if (!steering) return null
          if (call.name === 'run_command' && notForCommands(String(call.args?.command ?? ''))) return 'commands are not for apps, windows, tabs or web pages. Use open, tab, switch_window, mouse and press_keys.'
          if (call.name !== 'open') return null
          const site = /^https?:\/\/(?:www\.)?([^/?#]+)/i.exec(String(call.args?.target ?? ''))?.[1]?.toLowerCase()
          if (!site) return null
          if (openedSites.has(site)) return `${site} is open already from a moment ago. It may still be loading, which looks blank: leave it, or go on in that tab.`
          openedSites.add(site)
          return null
        },
        classify: async (call, grants) => {
          let foregroundTitle = ''
          let foregroundProcess = ''
          let focusedIsPassword = false
          if (INPUT_TOOLS.has(call.tool)) {
            ;[foregroundTitle, focusedIsPassword] = await Promise.all([
              helper
                .call<{ title: string; process?: string }>('foreground', {}, 1500)
                .then((f) => {
                  foregroundProcess = f.process ?? ''
                  return f.title
                })
                .catch(() => ''),
              helper.call<boolean>('focusedIsPassword', {}, 1500).catch(() => true)
            ])
          }
          const label = typeof call.args?.on === 'string' ? seen?.ctx.elements.find((e) => `e${e.id}` === call.args.on)?.name : undefined
          return classify(label ? { ...call, args: { ...call.args, label } } : call, { preset: getSettings().get().approval, workspace, foregroundTitle, foregroundProcess, focusedIsPassword, grants })
        },
        approve: async (call, reason, risk) => {
          if (call.name === 'mouse' && Number.isFinite(call.args?.x)) {
            sendMarks([{ op: 'mark', kind: 'circle', x: call.args.x, y: call.args.y, w: 30, h: 30 }], display)
          }
          const place = steering && INPUT_TOOLS.has(call.name) ? await inFront(helper) : null
          const d = await approvals.request({
            agentId: info.id,
            agentText: info.text,
            tool: call.name,
            description: describeCall(call.name, call.args),
            details: details(call.name, call.args),
            reason,
            risk
          })
          // They said yes to sending it there, not to wherever they have gone since.
          if (place && d.decision !== 'deny' && !(await stillThere(helper, place))) return { decision: 'deny', note: 'Another window or chat was in front by then, so nothing was done. Say so.' }
          return d
        },
        exec: (call) =>
          executeTool(call, {
            agentId: info.id,
            workspace,
            helper,
            deepseekKey: key,
            vision,
            display: () => display,
            setDisplay: (d) => (display = d),
            acquireInput: async () => {
              if (releaseInput) return
              // Stopped while waiting for another task to let go of the mouse: hand it straight on when it comes.
              const lock = inputLock.acquire(info.id)
              releaseInput = await new Promise<() => void>((resolve, reject) => {
                const stop = (): void => {
                  reject(new DOMException('Stopped', 'AbortError'))
                  void lock.then((release) => release(), () => {})
                }
                if (signal.aborted) return stop()
                signal.addEventListener('abort', stop, { once: true })
                lock.then(
                  (release) => {
                    signal.removeEventListener('abort', stop)
                    if (!signal.aborted) resolve(release)
                  },
                  (e) => reject(e)
                )
              })
              setPill('working', 'controlling your mouse — press Esc twice to stop')
              if (steering) void helper.call('hands', { on: true }, 4000).catch(() => {})
            },
            draw: (title, scene) => showAgentResult(title, scene, '', info.id),
            point: (marks, d) => sendMarks(marks, d),
            wait: (message) => approvals.wait(info.id, message),
            skills: skills?.access ?? null,
            seen,
            setSeen: (x) => (seen = x),
            settle: steering ? settle : undefined,
            clearWay,
            signal,
            interrupted: steering ? () => (steering.held || steering.hasNews() ? 'the user said something new or used the PC' : null) : undefined
          }),
        onStep: (step) => {
          if (!app.isPackaged) console.log(`[agent ${info.id}] ${step.kind}: ${step.text.slice(0, 160)}`)
          manager.addStep(info.id, step)
        }
      }
    )
    return res.summary
  } finally {
    if (releaseInput) {
      ;(releaseInput as () => void)()
      if (steering) void helper.call('hands', { on: false }, 4000).catch(() => {})
      if (getPillStatus().state === 'working') setPill(manager.running() > 1 ? 'working' : 'idle')
    }
  }
}

/** The window in front and what it shows, without the counters that change by themselves ("(3) Inbox"). */
async function inFront(helper: WinHelper): Promise<string> {
  const f = await helper.call<{ hwnd: string; title: string }>('foreground', {}, 1500).catch(() => null)
  return f ? `${f.hwnd} ${f.title.replace(/[\d().•●*]+/g, '').replace(/\s+/g, ' ').trim()}` : ''
}

/** The click on Allow may have the focus for a moment. */
async function stillThere(helper: WinHelper, place: string): Promise<boolean> {
  for (let k = 0; k < 12; k++) {
    if ((await inFront(helper)) === place) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}

/** The user has gone on to something else: small steps still waiting for an OK are off, or they would pile up. */
export function dropWaitingSteps(): void {
  const waiting = new Set(approvals.pending().approvals.map((a) => a.agentId))
  for (const a of manager.list()) {
    if (!a.quick || !active(a) || !waiting.has(a.id)) continue
    manager.cancel(a.id)
    approvals.dropAgent(a.id)
  }
}

export function startAgent(text: string, shot: Capture | null, live = false, quick?: Quick): string {
  setPill('working', 'on it…')
  return manager.start(text, shot, live, quick)
}

// ---- Live mode: steering tasks by voice.

let liveDone: (info: AgentInfo) => void = () => {}
let agentsChanged: () => void = () => {}
/** Called whenever a task starts, moves on or ends. */
export function onAgentsChange(fn: () => void): void {
  agentsChanged = fn
}

const liveWait = (): { id: string } | undefined => approvals.pending().waits.find((w) => liveTasks().some((t) => t.id === w.agentId))

/** "Go on" for a task started by voice that is waiting for its Next button. */
export function continueWaiting(): void {
  const w = liveWait()
  if (w) approvals.continue(w.id)
}

/** Whether a task started by voice can't go on without the user. */
export const isWaitingForNext = (): boolean => liveWait() !== undefined

/** Called when a task started by voice ends, however it ended. */
export function onLiveTaskDone(fn: (info: AgentInfo) => void): void {
  liveDone = fn
}

const active = (a: AgentInfo): boolean => a.status === 'running' || a.status === 'queued'

export function liveTasks(): LiveTask[] {
  return manager
    .list()
    .filter((a) => a.live && active(a))
    .map((a) => ({ id: a.id, text: a.text, step: a.steps.filter((s) => s.kind === 'tool').at(-1)?.text ?? '', paused: !!a.paused }))
}

/** Adds to, or corrects, a running task (the latest one when no id, or an unknown one, is given). */
export function tellTask(text: string, id?: string): boolean {
  const tasks = liveTasks()
  const t = tasks.find((x) => x.id === id) ?? tasks.at(-1)
  const s = t && manager.steering(t.id)
  if (!s) return false
  s.tell(text)
  // Waiting for an OK or for Next, it would not hear this: what it was going to do is off, and it decides again.
  approvals.redirect(t.id, text)
  return true
}

export function holdTasks(on: boolean): void {
  for (const t of liveTasks()) {
    const s = manager.steering(t.id)
    if (on) s?.hold('user')
    else s?.release('user')
  }
}

export function stopLiveTasks(id?: string): void {
  const tasks = liveTasks()
  for (const t of id && tasks.some((x) => x.id === id) ? tasks.filter((x) => x.id === id) : tasks) {
    manager.cancel(t.id)
    approvals.dropAgent(t.id)
  }
}

/** The first action waiting for an OK. What always asks can only be allowed with a click, never by a voice. */
export function pendingApproval(): { id: string; description: string; clickOnly: boolean } | null {
  const a = approvals.pending().approvals[0]
  if (!a) return null
  // Nobody wants a command read out loud: the notch shows it in full.
  const what = a.tool === 'run_command' ? a.reason : `${a.reason}: ${a.description}`
  return { id: a.id, description: what.length > 110 ? `${what.slice(0, 109)}…` : what, clickOnly: a.risk !== 'ask' }
}

/** A spoken answer to one particular request: the one the user was told about, not whichever is first by now. */
export function answerByVoice(yes: boolean, id: string): void {
  const a = approvals.pending().approvals.find((x) => x.id === id)
  if (!a || (yes && a.risk !== 'ask')) return
  approvals.answer(a.id, { decision: yes ? 'allow' : 'deny' })
}

let approvalAsked: () => void = () => {}
export function onApprovalAsked(fn: () => void): void {
  approvalAsked = fn
}

const HANDS_QUIET_MS = 2000
let handsTimer: NodeJS.Timeout | null = null

/** The user's own mouse and keyboard come first: a live task that is driving waits until they are quiet again. */
export function watchHands(helper: { on(ev: 'hands', fn: () => void): unknown }): void {
  helper.on('hands', () => {
    const id = inputLock.holder
    const s = id ? manager.steering(id) : null
    if (!s) return
    s.hold('hands')
    if (handsTimer) clearTimeout(handsTimer)
    handsTimer = setTimeout(() => s.release('hands'), HANDS_QUIET_MS)
  })
}

export function cancelAllAgents(): void {
  manager.cancelAll()
  inputLock.releaseAll()
}

export function listAgents(): AgentInfo[] {
  return manager.list()
}

/** Esc pressed twice within 600 ms while an agent holds the mouse/keyboard stops every agent. */
export function watchEscape(onKey: (cb: (vk: number, down: boolean) => void) => void): void {
  let last = 0
  onKey((vk, down) => {
    if (!down || vk !== VK_ESCAPE || inputLock.holder === null) return
    const now = Date.now()
    if (now - last < 600) {
      cancelAllAgents()
      setPill('done', 'Stopped. You have the controls back.')
      last = 0
    } else last = now
  })
}

export function registerAgentIpc(): void {
  ipcMain.on(IPC.agentsCancel, (_e, id?: string) => {
    if (id) {
      manager.cancel(id)
      approvals.dropAgent(id)
    } else cancelAllAgents()
  })
  ipcMain.on(IPC.approvalAnswer, (_e, { id, decision, note }: { id: string; decision: 'allow' | 'always' | 'deny'; note?: string }) =>
    approvals.answer(id, { decision, note })
  )
  ipcMain.on(IPC.waitAnswer, (_e, { id, stop }: { id: string; stop?: boolean }) => approvals.continue(id, stop))
  ipcMain.handle(IPC.agentsUpdate, () => ({ agents: manager.list(), ...approvals.pending() }))
  ipcMain.on('agents:show-result', (_e, id?: string) => {
    const info = (id && manager.list().find((a) => a.id === id)) || lastResult
    if (info) showAgentResult(info.text.slice(0, 60), '', info.summary, `${info.id}:result`)
  })
}

