import type { ChatMessage, ContentPart, StreamEvent, ToolCall, ToolCallMsg } from '../ai/deepseek'
import { grantKey, type Risk, type ToolCallLike } from './risk'
import type { Steering } from './steering'

export const MAX_STEPS = 40

export interface AgentTask {
  id: string
  system: string
  content: ContentPart[]
  /** Already decided by the live AI: done at once, and if it all works that is the whole task. The summary is then ''. */
  first?: ToolCall[]
  /** That was only the beginning: go on from there. */
  more?: boolean
  /** The user told it to do exactly these first steps, so only what is always sensitive still needs an OK. */
  ordered?: boolean
  /** Something small that takes longer than this has gone wrong. */
  maxSteps?: number
}

export interface ToolResult {
  text: string
  image?: ContentPart
  /** Another window came to the front, so actions planned for the old one no longer apply. */
  changed?: boolean
}

export type Decision = { decision: 'allow' | 'always' | 'deny'; note?: string }

export interface AgentStep {
  kind: 'thinking' | 'tool' | 'denied' | 'error' | 'message'
  text: string
  tool?: string
}

export interface AgentDeps {
  /** `struggling`: the last steps failed, so think harder about this one. */
  chat: (messages: ChatMessage[], signal: AbortSignal, struggling?: boolean) => AsyncGenerator<StreamEvent>
  exec: (call: { id: string; name: string; args: any }) => Promise<ToolResult>
  approve: (call: { name: string; args: any }, reason: string, risk: Risk) => Promise<Decision>
  classify: (call: ToolCallLike, grants: Set<string>) => { risk: Risk; reason: string } | Promise<{ risk: Risk; reason: string }>
  /** Why a call is not done at all; the AI hears it and finds another way. The user is not asked. */
  refuse?: (call: { name: string; args: any }) => string | null
  onStep: (step: AgentStep) => void
  signal: AbortSignal
  /** Live tasks: the user can add to, correct and hold the task while it runs. */
  steering?: Steering
  /** Live tasks: the screen after a step, once it has settled. Saves a whole AI call per step. */
  observe?: () => Promise<ToolResult>
}

const WINDOW_CHANGED = 'the window changed'
/** Tools that change what is on screen. */
const SCREEN_TOOLS = new Set(['mouse', 'type_text', 'press_keys', 'open', 'switch_window', 'window', 'tab', 'media_control'])
/** Old pictures only cost time: past MAX, all but the newest KEEP are dropped (in batches, which keeps the AI's cache warm). */
const MAX_PICTURES = 5
const KEEP_PICTURES = 2

function prunePictures(messages: ChatMessage[]): void {
  const at: [ContentPart[], number][] = []
  for (const m of messages) if (m.role === 'user' && Array.isArray(m.content)) m.content.forEach((p, i) => p.type === 'image_url' && at.push([m.content as ContentPart[], i]))
  if (at.length <= MAX_PICTURES) return
  for (const [parts, i] of at.slice(0, -KEEP_PICTURES)) parts[i] = { type: 'text', text: '(an older picture of the screen)' }
}

/** The agent loop: model ↔ tools, with every risky call gated by approval. Tool errors go back to the model. */
export async function runAgent(task: AgentTask, deps: AgentDeps): Promise<{ summary: string }> {
  const messages: ChatMessage[] = [
    { role: 'system', content: task.system },
    { role: 'user', content: task.content }
  ]
  const grants = new Set<string>()
  const cancelled = { summary: 'Cancelled.' }

  const { steering } = deps
  let failed = 0
  /** Passes on what the user said or did meanwhile. Returns true if there was anything. */
  const hear = async (): Promise<boolean> => {
    if (!steering?.hasNews()) return false
    const { news, stale } = steering.take()
    const parts: ContentPart[] = []
    if (news.length) parts.push({ type: 'text', text: `The user just said: ${news.join('\n')}\nThis changes or adds to the task. Follow it from here, and don't undo finished work unless they ask.` })
    if (stale) {
      const now = await deps.observe?.()
      parts.push({ type: 'text', text: `The user used the mouse or keyboard themselves, so the screen may be different now.${now ? `\n\n${now.text}` : ''}` })
      if (now?.image) parts.push(now.image)
    }
    messages.push({ role: 'user', content: parts })
    return true
  }

  const limit = task.maxSteps ?? MAX_STEPS
  for (let step = 0; step < limit; step++) {
    await steering?.ready(deps.signal)
    if (deps.signal.aborted) return cancelled
    await hear()
    prunePictures(messages)
    let text = ''
    let reasoning = ''
    let calls: ToolCall[] = []
    const quick = step === 0 && !!task.first?.length
    if (quick) calls = task.first!
    const turn = quick ? undefined : steering?.forStep(deps.signal)
    try {
      if (!quick) for await (const ev of deps.chat(messages, turn?.signal ?? deps.signal, failed >= 2)) {
        if (ev.type === 'text') text += ev.delta
        else if (ev.type === 'reasoning') reasoning += ev.delta
        else if (ev.type === 'tool_calls') calls = ev.calls
      }
    } catch (e) {
      // The user said something new while the AI was deciding: decide again, knowing it.
      if (!deps.signal.aborted && turn?.signal.aborted) continue
      throw e
    } finally {
      turn?.done()
    }
    if (deps.signal.aborted) return cancelled
    if (turn?.signal.aborted) continue

    const assistant: ChatMessage = { role: 'assistant', content: text || null }
    if (calls.length) {
      assistant.tool_calls = calls.map<ToolCallMsg>((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } }))
    }
    if (reasoning) assistant.reasoning_content = reasoning
    messages.push(assistant)

    if (!calls.length) {
      await steering?.ready(deps.signal)
      if (deps.signal.aborted) return cancelled
      if (steering?.hasNews()) continue
      // Only looked whether anything was left to do, and nothing was: the user has seen it happen.
      if (task.more && /^\W*(ok|okay|done)\W*$/i.test(text)) return { summary: '' }
      return { summary: text.trim() || 'Done.' }
    }
    if (text.trim()) deps.onStep({ kind: 'message', text: text.trim() })

    const images: ContentPart[] = []
    /** Why the rest of this step is not done any more. */
    let skip = ''
    let error = false
    let touched = false
    let undone = false
    for (const c of calls) {
      await steering?.ready(deps.signal)
      if (deps.signal.aborted) return cancelled
      if (!skip && steering?.hasNews()) skip = 'the user said something new or used the PC'
      // Opening something doesn't depend on which window is in front.
      if (skip === WINDOW_CHANGED && c.name === 'open') skip = ''
      if (skip) {
        undone = true
        messages.push({ role: 'tool', tool_call_id: c.id, content: `Not done: ${skip}. Decide again from here.` })
        continue
      }
      let args: any
      try {
        args = c.arguments ? JSON.parse(c.arguments) : {}
      } catch {
        undone = true
        messages.push({ role: 'tool', tool_call_id: c.id, content: 'Error: the tool arguments were not valid JSON. Try again with valid JSON.' })
        continue
      }

      const no = deps.refuse?.({ name: c.name, args })
      if (no) {
        undone = true
        messages.push({ role: 'tool', tool_call_id: c.id, content: `Not done: ${no}` })
        continue
      }

      const verdict = await deps.classify({ tool: c.name, args }, grants)
      if (verdict.risk === 'always' || (verdict.risk === 'ask' && !(quick && task.ordered))) {
        const d = await deps.approve({ name: c.name, args }, verdict.reason, verdict.risk)
        if (deps.signal.aborted) return cancelled
        if (d.decision === 'deny') {
          deps.onStep({ kind: 'denied', text: verdict.reason, tool: c.name })
          messages.push({ role: 'tool', tool_call_id: c.id, content: `User denied this action.${d.note ? ` Their note: ${d.note}` : ''} Do not retry it; find another way or ask.` })
          if (quick) return { summary: 'Okay, I left it.' }
          if (steering) skip = 'an action before it was denied'
          continue
        }
        await steering?.ready(deps.signal)
        if (deps.signal.aborted) return cancelled
        steering?.allowed()
        if (steering?.hasNews()) {
          skip = 'the user said something new or used the PC'
          undone = true
          messages.push({ role: 'tool', tool_call_id: c.id, content: `Not done: ${skip}. Decide again from here.` })
          continue
        }
        if (d.decision === 'always' && verdict.risk === 'ask') grants.add(grantKey({ tool: c.name, args }))
      }

      deps.onStep({ kind: 'tool', text: describeCall(c.name, args), tool: c.name })
      try {
        const r = await deps.exec({ id: c.id, name: c.name, args })
        messages.push({ role: 'tool', tool_call_id: c.id, content: r.text })
        if (r.image) images.push(r.image)
        if (SCREEN_TOOLS.has(c.name)) touched = true
        if (steering && r.changed) skip = WINDOW_CHANGED
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        deps.onStep({ kind: 'error', text: msg, tool: c.name })
        messages.push({ role: 'tool', tool_call_id: c.id, content: `Error: ${msg}` })
        error = true
        if (steering) skip = 'the action before it failed'
      }
    }
    // The user sees it happen: nothing is gained by asking the AI to look and say so.
    if (quick && !task.more && !error && !undone && !steering?.told()) return { summary: '' }
    failed = error ? failed + 1 : 0
    if (images.length) {
      messages.push({ role: 'user', content: [{ type: 'text', text: 'Here is what the screen looks like now.' }, ...images] })
    } else if ((touched || error) && deps.observe && !steering?.hasNews()) {
      if (deps.signal.aborted) return cancelled
      const now = await deps.observe().catch(() => null)
      if (now) messages.push({ role: 'user', content: [{ type: 'text', text: `The screen now:\n${now.text}` }, ...(now.image ? [now.image] : [])] })
    }
  }
  if (task.maxSteps) return { summary: "I couldn't finish that. Tell me what's still missing." }
  return { summary: `I stopped after ${MAX_STEPS} steps without finishing. Tell me how to continue.` }
}

/** Plain-words description of a tool call, for step logs and approval cards. */
export function describeCall(name: string, a: any): string {
  const q = (s: unknown, n = 80): string => {
    const t = String(s ?? '')
    return t.length > n ? `${t.slice(0, n)}…` : t
  }
  switch (name) {
    case 'look':
      return 'Looking at the screen'
    case 'switch_window':
      return `Switching to ${q(a.title, 60)}`
    case 'tab':
      return `${a.action === 'show' ? 'Showing' : 'Closing'} ${a.all ? 'every tab' : 'the tab'} "${q(a.title, 50)}"`
    case 'window':
      return `${a.action === 'minimize' ? 'Minimizing' : a.action === 'restore' ? 'Restoring' : 'Maximizing'} ${q(a.title || 'the window', 60)}`
    case 'draw':
      return 'Drawing a sketch'
    case 'point':
      return 'Pointing at the screen'
    case 'list_dir':
      return `Listing ${q(a.path)}`
    case 'read_file':
      return `Reading ${q(a.path)}`
    case 'search_files':
      return `Searching ${q(a.dir)} for "${q(a.pattern, 40)}"`
    case 'write_file':
      return `Writing ${q(a.path)}`
    case 'delete_path':
      return `Deleting ${q(a.path)}`
    case 'move_path':
      return `Moving ${q(a.from)} → ${q(a.to)}`
    case 'run_command':
      return `Running: ${q(a.command, 120)}`
    case 'open':
      return `Opening ${q(a.target)}`
    case 'mouse':
      return `${a.action === 'double' ? 'Double-clicking' : a.action === 'right' ? 'Right-clicking' : a.action === 'scroll' ? 'Scrolling' : a.action === 'drag' ? 'Dragging' : a.action === 'move' ? 'Moving the mouse' : 'Clicking'}${a.target || a.find ? ` "${q(a.target || a.find, 40)}"` : ''}`
    case 'type_text':
      return `Typing "${q(a.text, 60)}"${a.target ? ` in ${q(a.target, 40)}` : ''}`
    case 'press_keys':
      return a.text && a.effect === 'send' ? `Send "${q(a.text, 60)}"${a.target ? ` in ${q(a.target, 40)}` : ''}` : `Pressing ${q(a.combo)}`
    case 'web_search':
      return `Searching the web for "${q(a.query, 60)}"`
    case 'web_fetch':
      return `Reading ${q(a.url)}`
    case 'clipboard_read':
      return 'Reading the clipboard'
    case 'clipboard_write':
      return 'Copying to the clipboard'
    case 'load_skill':
      return `Using skill "${q(a.name)}"`
    case 'read_skill_file':
      return `Reading ${q(a.path)} from skill "${q(a.name)}"`
    case 'wait_for_user':
      return q(a.message, 100)
    case 'make_pdf':
      return `Making the PDF ${q(a.path)}`
    case 'calendar_add':
      return `Adding "${q(a.title, 50)}" to your calendar on ${q(a.date, 12)}${a.time ? ` at ${q(a.time, 6)}` : ''}`
    case 'calendar_list':
      return 'Checking your calendar'
    case 'calendar_remove':
      return 'Removing a calendar event'
    case 'now_playing':
      return 'Checking what is playing'
    case 'media_control':
      return ({ toggle: 'Playing or pausing', play: 'Playing', pause: 'Pausing', next: 'Skipping to the next track', prev: 'Going back a track' } as Record<string, string>)[String(a.action)] ?? 'Controlling playback'
    default:
      return name
  }
}
