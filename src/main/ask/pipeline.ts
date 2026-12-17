import { writeFileSync } from 'fs'
import { beginSpeech, isSpeaking } from '../voice/tts/speaker'
import { runPointer } from './pointer'
import { describeInk, type InkStroke } from './ink'
import { attachmentText, type AskAttachment } from '@shared/attachments'
import { looksLikeAgentCommand, refersToScreen } from './intent'
import { streamWithStallGuard, streamWithThinkingBudget, THINK_BUDGET_MS, type StreamFn } from '../ai/budget'
import { app, screen, type Display } from 'electron'
import { randomUUID } from 'crypto'
import { IPC } from '@shared/ipc'
import { VISION_MODELS, type ModelId } from '@shared/settings'
import type { MarkOp, SceneOp } from '@shared/scene/types'
import { SceneLineStream } from '@shared/scene/stream'
import { streamChat, type ChatMessage, type ContentPart } from '../ai/deepseek'
import type { Capture } from '../win/capture'
import { getHelper, getHistory, getSettings, getUsage } from '../services'
import { getOverlayWindow } from '../windows'
import { openSettings } from '../settingsRoute'
import { beginWork, endDrawing, setPill } from '../pill'
import type { Conversation } from '../history'
import { buildScreenContext } from './context'
import { ExplainerParser } from './explainer'
import { closePair, hasPair, isParked, onPairClosed, onWindowClosed, openPair, registerPanelIpc, requestModelViews, reveal, sendPanel } from './panels'
import { DRAWER_SYSTEM, explainerSystem, followUpContext, REVIEW_SYSTEM } from './prompts'
import { decideRoute } from './route'
import { resolveMark, type ElementRect, type OcrWord } from './snap'
import { clearMarks, noteMark, setBuddyMode, updateExtras } from '../marks'

const SHOW_FALLBACK_MS = 1200

export interface AskRequest {
  text: string
  shot: Capture | null
  conversationId?: string
  forceAgent?: boolean
  /** What the user drew on the screen while asking (they held the talk keys and dragged). */
  ink?: InkStroke[]
  /** Files attached in the ask field. */
  attachments?: AskAttachment[]
  /** Live mode talks for itself: only draw, in the sketch window, without an explanation. */
  sketchOnly?: boolean
}

interface Session {
  conv: Conversation
  panelId: string
  pinned: boolean
  abort: AbortController | null
  /** Stops only the drawing of the answer being made (the user closed its window). */
  stopDrawing: (() => void) | null
  display: Display
}

const sessions = new Map<string, Session>()
const keyedPanels = new Map<string, string>()
let startAgent: (text: string, shot: Capture | null) => void = () => {}

export function setAgentStarter(fn: (text: string, shot: Capture | null) => void): void {
  startAgent = fn
}

function newSession(display: Display, title: string, conv?: Conversation): Session {
  const panelId = openPair(display)
  const s: Session = {
    conv: conv ?? { id: randomUUID().slice(0, 12), createdAt: Date.now(), title: title.slice(0, 60), turns: [] },
    panelId,
    pinned: false,
    abort: null,
    stopDrawing: null,
    display
  }
  sessions.set(s.conv.id, s)
  sendPanel(panelId, IPC.panelInit, { conversationId: s.conv.id, question: title })
  return s
}

function closeUnpinned(): void {
  for (const s of sessions.values()) {
    // Pinned answers stay, and so do answers parked in the notch.
    if (s.pinned || isParked(s.panelId)) continue
    s.abort?.abort()
    closePair(s.panelId)
  }
}

function sendMark(display: Display, mark: MarkOp, elements: ElementRect[] = [], words: OcrWord[] = []): void {
  const resolved = resolveMark(mark, elements, words)
  getOverlayWindow(display.id).webContents.send(IPC.overlayMark, { mark: resolved })
  noteMark()
}

/** Routes stored/agent scene ops: marks to the overlay, drawing ops to the sketch window. */
function replayScene(panelId: string, display: Display, sceneText: string): boolean {
  let drew = false
  for (const op of new SceneLineStream().push(sceneText + '\n')) {
    if (op.op === 'mark') sendMark(display, op)
    else if (op.op !== 'focus' && op.op !== 'chip') {
      sendPanel(panelId, IPC.panelOp, { op })
      if (op.op !== 'title' && op.op !== 'mode') drew = true
    }
  }
  return drew
}

/** How many times the sketch artist looks at its 3D model and corrects it, per drawing effort. */
const REVIEW_ROUNDS: Record<string, number> = { none: 0, low: 1, high: 2, max: 3 }

/**
 * Shows the AI three renders of its 3D model next to its scene lines and asks for a corrected scene (or "ok").
 * The corrected version replaces the sketch. Returns the final scene text.
 */
async function reviewModel(
  panelId: string,
  question: string,
  sceneText: string,
  rounds: number,
  call: { key: string; model: ModelId; effort: 'none' | 'low' | 'high' | 'max'; signal: AbortSignal }
): Promise<string> {
  const header = sceneText.split('\n').filter((l) => /^\s*(title|mode)\b/.test(l))
  let current = sceneText
  for (let r = 0; r < rounds && !call.signal.aborted; r++) {
    setPill('drawing', r === 0 ? 'checking the 3D model…' : 'checking it again…')
    await new Promise((res) => setTimeout(res, 400))
    const images = await requestModelViews(panelId)
    if (images.length < 3 || call.signal.aborted) break
    const debugDir = !app.isPackaged ? process.env.MARGIN_DEBUG_REVIEW : undefined
    if (debugDir) images.forEach((img, i) => writeFileSync(`${debugDir}/review-r${r}-v${i}.jpg`, Buffer.from(img.split(',')[1], 'base64')))
    const content: ContentPart[] = [{ type: 'text', text: `USER ASKED: ${question}\n\nYOUR SCENE:\n${current}` }]
    ;['1: from the front (+z)', '2: from the right side (+x)', '3: three-quarter view from above'].forEach((label, i) => {
      content.push({ type: 'text', text: `Render ${label}` }, { type: 'image_url', image_url: { url: images[i], detail: 'high' } })
    })
    let out = ''
    const stream = streamWithThinkingBudget(
      guardedStream,
      {
        key: call.key,
        model: call.model,
        effort: call.effort,
        messages: [
          { role: 'system', content: REVIEW_SYSTEM },
          { role: 'user', content }
        ],
        maxTokens: call.effort === 'none' ? 4000 : 16000,
        signal: call.signal
      },
      THINK_BUDGET_MS.drawer[call.effort]
    )
    for await (const ev of stream) {
      if (ev.type === 'text') out += ev.delta
      else if (ev.type === 'usage') getUsage().add(call.model, ev.usage)
    }
    const reply = out.trim()
    if (debugDir) writeFileSync(`${debugDir}/review-r${r}-reply.txt`, `${current}\n\n=== REPLY ===\n${reply}`)
    if (!reply || /^ok\b[.!]?$/i.test(reply)) break
    const lines = new SceneLineStream()
    const ops = [...lines.push(reply + '\n'), ...lines.end()].filter((op) => !['title', 'mode', 'chip', 'mark', 'focus', 'none'].includes(op.op))
    if (ops.filter((op) => op.op === 'part').length < 3 || call.signal.aborted) break
    setPill('drawing', 'improving the 3D model…')
    sendPanel(panelId, 'panel:replace', { ops })
    current = [...header, ...reply.split('\n').filter((l) => l.trim())].join('\n')
  }
  return current
}

/** Every model call is stall-guarded: a queued or frozen DeepSeek request is retried or fails clearly. */
const guardedStream: StreamFn = (o) => streamWithStallGuard(streamChat, o)

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * Answers a question. The notch shows that work is going on for as long as this runs, whatever else changes its
 * status meanwhile (the spoken answer ending or being stopped, the menu opening).
 */
export async function ask(req: AskRequest): Promise<void> {
  const done = beginWork()
  try {
    await answer(req)
  } finally {
    done()
  }
}

const drewSomething = (sceneLines: string[]): boolean => sceneLines.some((l) => !/^\s*(none|title|mode)\b/.test(l))

/**
 * First decides what the request needs (an agent, words, or words and a sketch), then makes only that: an explainer
 * writes into the notes window and, when a sketch was chosen, a drawer streams into the sketch window in parallel.
 */
async function answer(req: AskRequest): Promise<void> {
  const store = getSettings()
  const key = store.getKey('deepseek')
  if (!key) {
    setPill('error', 'Add your DeepSeek key in Settings first.')
    openSettings('ai')
    return
  }
  const { agentMode } = store.get()
  // On: everything is done for you. Off: never act. Auto: the wrench, a clear "do this" request, or the explainer decides.
  if (!req.sketchOnly && (agentMode === 'on' || (agentMode === 'auto' && (req.forceAgent || looksLikeAgentCommand(req.text))))) {
    const files = attachmentText((req.attachments ?? []).filter((a) => a.kind === 'text'))
    startAgent(files ? `${req.text}\n\n${files}` : req.text, req.shot)
    return
  }

  const { drawModel, drawEffort, explainEffort } = store.get()
  const model: ModelId = drawModel
  setPill('thinking')
  // Spoken answers: sentences are read aloud as the explainer writes them. With the text panel turned off, the
  // notes window stays hidden (it still keeps the conversation, and shows up for errors).
  const speech = req.sketchOnly ? null : beginSpeech()
  const hideNotes = speech !== null && !store.get().voice.showNotes

  let session = req.conversationId ? sessions.get(req.conversationId) : undefined
  const display = req.shot?.display ?? session?.display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  if (session && hasPair(session.panelId)) {
    session.abort?.abort()
    sendPanel(session.panelId, 'panel:turn', { question: req.text })
  } else {
    closeUnpinned()
    if (!req.sketchOnly) clearMarks()
    session = newSession(display, req.text)
  }
  const s = session
  const abort = new AbortController()
  s.abort = abort

  // Decided while the screen is being read, so it costs little time. Nothing is drawn (or said to be) before this.
  const [ctx, route] = await Promise.all([
    buildScreenContext(req.shot, getHelper(), VISION_MODELS.includes(model)),
    req.sketchOnly ? ('draw' as const) : decideRoute({
      stream: guardedStream,
      key,
      model,
      question: req.text,
      agentsAllowed: agentMode !== 'off',
      earlier: s.conv.turns.map((t) => ({ question: t.question, drawn: drewSomething(t.sceneLines) })),
      files: (req.attachments ?? []).map((a) => a.name),
      signal: abort.signal,
      onUsage: (u) => getUsage().add(model, u)
    })
  ])
  if (!app.isPackaged) console.log(`[margin] route: ${route}`)
  if (abort.signal.aborted) {
    // Closed, or a newer question took over, before the answer began.
    if (s.abort === abort) speech?.cancel()
    return
  }
  const handOff = (): void => {
    speech?.cancel()
    if (s.conv.turns.length === 0) closePair(s.panelId)
    else {
      sendPanel(s.panelId, IPC.panelText, { delta: "I'm on it: an agent is doing this now. Watch the notch." })
      sendPanel(s.panelId, IPC.panelDone, {})
    }
    const files = attachmentText((req.attachments ?? []).filter((a) => a.kind === 'text'))
    startAgent(files ? `${req.text}\n\n${files}` : req.text, req.shot)
  }
  if (route === 'agent') {
    s.abort = null
    return handOff()
  }
  const wantsSketch = route === 'draw'
  const prior = followUpContext(s.conv.turns)
  // "Draw a car" is not about the screen: then the drawer sees no screen at all, so it can't sketch what's open,
  // and the explainer gets only the active window's name as background. The question is stated first and last so
  // a long screen description never buries it.
  const inkText = req.ink?.length ? describeInk(req.ink) : ''
  const attachments = req.attachments ?? []
  const aboutScreen = Boolean(inkText) || refersToScreen(req.text)
  const screenNote = "The user's screen is NOT part of this request: ignore whatever is open and do exactly what they asked."
  const contentFor = (role: 'drawer' | 'explainer'): ContentPart[] => {
    const screenText = aboutScreen
      ? ctx.text
      : role === 'explainer'
        ? `${screenNote}\n(Active window, for background only: ${ctx.foregroundTitle || 'unknown'})`
        : screenNote
    const files = attachmentText(attachments)
    const text = [`USER QUESTION: ${req.text}`, prior, files, screenText, inkText, `Answer exactly this request: ${req.text}`].filter(Boolean).join('\n\n')
    const parts: ContentPart[] = [{ type: 'text', text }]
    if (aboutScreen && ctx.image) parts.push(ctx.image)
    // Attached pictures go to models that can see; others get the file names only (from the text above).
    if (VISION_MODELS.includes(model)) for (const a of attachments) if (a.kind === 'image') parts.push({ type: 'image_url', image_url: { url: a.data, detail: 'high' } })
    return parts
  }
  const messages = (system: string, role: 'drawer' | 'explainer'): ChatMessage[] => [
    { role: 'system', content: system },
    { role: 'user', content: contentFor(role) }
  ]

  const t0 = Date.now()
  const firstLogged = new Set<string>()
  const show = (role: 'notes' | 'sketch', force = false): void => {
    if (!firstLogged.has(role) && !app.isPackaged) {
      firstLogged.add(role)
      console.log(`[margin] first ${role} after ${Date.now() - t0} ms`)
    }
    if (role === 'notes' && hideNotes && !force) return
    reveal(s.panelId, role)
  }
  // Only the notes appear on a timer; the sketch window opens when there is something to draw.
  const fallback = setTimeout(() => !req.sketchOnly && show('notes'), SHOW_FALLBACK_MS)

  let sceneText = ''
  let explanation = ''
  let handedOff = false
  const drawAbort = new AbortController()
  abort.signal.addEventListener('abort', () => drawAbort.abort())
  s.stopDrawing = () => {
    drawAbort.abort()
    setBuddyMode('follow')
    endDrawing()
  }

  const drawer = (async () => {
    if (!wantsSketch) return
    const lines = new SceneLineStream()
    const handle = (op: SceneOp): void => {
      switch (op.op) {
        case 'focus':
        case 'chip':
          return
        case 'mark':
          // Screen marks belong to the pointer teammate; the sketch artist only sketches.
          return
        case 'none':
          // There is nothing to sketch after all: stop drawing, keep explaining.
          drawAbort.abort()
          endDrawing()
          return
        case 'title':
          setPill('drawing', `drawing “${op.text}”`)
          sendPanel(s.panelId, IPC.panelOp, { op })
          return
        case 'mode':
          sendPanel(s.panelId, IPC.panelOp, { op })
          return
        default:
          show('sketch')
          setBuddyMode('pen')
          sendPanel(s.panelId, IPC.panelOp, { op })
      }
    }
    const drawStream = streamWithThinkingBudget(
      guardedStream,
      { key, model, messages: messages(DRAWER_SYSTEM, 'drawer'), effort: drawEffort, maxTokens: drawEffort === 'none' ? 4000 : 16000, signal: drawAbort.signal },
      THINK_BUDGET_MS.drawer[drawEffort],
      () => setPill('drawing', 'planning the sketch…')
    )
    for await (const ev of drawStream) {
      if (ev.type === 'text') {
        sceneText += ev.delta
        lines.push(ev.delta).forEach(handle)
      } else if (ev.type === 'usage') getUsage().add(model, ev.usage)
    }
    lines.end().forEach(handle)
    endDrawing()
  })()

  const explainer = (async () => {
    if (req.sketchOnly) return
    const parser = new ExplainerParser()
    const apply = (r: ReturnType<ExplainerParser['push']>): boolean => {
      if (r.agent) return agentMode !== 'off'
      if (r.textDelta) {
        explanation += r.textDelta
        show('notes')
        speech?.push(r.textDelta)
        sendPanel(s.panelId, IPC.panelText, { delta: r.textDelta })
      }
      if (r.chips.length) sendPanel(s.panelId, IPC.panelChips, { chips: r.chips })
      return false
    }
    const explainStream = streamWithThinkingBudget(
      guardedStream,
      { key, model, messages: messages(explainerSystem(agentMode !== 'off', wantsSketch), 'explainer'), effort: explainEffort, maxTokens: explainEffort === 'none' ? 800 : 8000, signal: abort.signal },
      THINK_BUDGET_MS.explainer[explainEffort]
    )
    for await (const ev of explainStream) {
      if (ev.type === 'text' && apply(parser.push(ev.delta))) {
        handedOff = true
        abort.abort()
        return
      } else if (ev.type === 'usage') getUsage().add(model, ev.usage)
    }
    apply(parser.end())
    speech?.end()
  })()

  // The pointer: its own agent, only for questions about the screen. It marks things on the real screen.
  const shot = req.shot
  const pointer = aboutScreen && shot && !req.sketchOnly
    ? (async () => {
        await runPointer({
          stream: guardedStream,
          base: { key, model, effort: drawEffort, signal: abort.signal },
          wrap: (stream, opts) => streamWithThinkingBudget(stream, opts, THINK_BUDGET_MS.drawer[drawEffort]),
          question: req.text,
          prior,
          shot,
          ctx,
          inkText,
          onMark: (m) => {
            setBuddyMode('pen')
            getOverlayWindow(s.display.id).webContents.send(IPC.overlayMark, { mark: m })
            noteMark()
          },
          onUsage: (u) => getUsage().add(model, u)
        })
      })().catch((e) => {
        if ((e as Error).name !== 'AbortError') console.error('[margin] pointer failed:', e)
      })
    : Promise.resolve()

  const [d, x] = await Promise.allSettled([drawer, explainer])
  await pointer

  // The sketch artist writes 3D coordinates blind. Let it look at renders of what it built and correct it.
  const rounds = REVIEW_ROUNDS[drawEffort]
  if (rounds > 0 && d.status === 'fulfilled' && /^\s*mode\s+3d\b/m.test(sceneText) && VISION_MODELS.includes(model) && !drawAbort.signal.aborted) {
    try {
      sceneText = await reviewModel(s.panelId, req.text, sceneText, rounds, { key, model, effort: drawEffort, signal: drawAbort.signal })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') console.error('[margin] model review failed:', e)
    }
  }
  clearTimeout(fallback)
  setBuddyMode('follow')

  if (handedOff) return handOff()
  if (abort.signal.aborted && s.abort !== abort) return // superseded by a newer question
  s.stopDrawing = null

  const failures = [d, x].filter((r): r is PromiseRejectedResult => r.status === 'rejected' && r.reason?.name !== 'AbortError')
  if (failures.length) {
    show('notes', true)
    speech?.end()
    const msg = errorMessage(failures[0].reason)
    sendPanel(s.panelId, IPC.panelError, { message: msg })
    setPill('error', msg)
  } else if (!isSpeaking()) {
    setPill('idle')
  }
  sendPanel(s.panelId, IPC.panelDone, {})
  s.abort = null
  updateExtras(true)

  if (!req.sketchOnly && (sceneText || explanation)) {
    s.conv.turns.push({ question: req.text, explanation, sceneLines: sceneText.split('\n').filter((l) => l.trim()) })
    try {
      getHistory().save(s.conv)
    } catch {
      /* history is best-effort */
    }
  }
}

function cursorDisplay(): Display {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
}

/** Re-opens a saved conversation's last sketch and notes. */
export function reopenConversation(conv: Conversation): void {
  const last = conv.turns.at(-1)
  const display = cursorDisplay()
  const s = newSession(display, last?.question ?? conv.title, conv)
  if (last) {
    if (replayScene(s.panelId, display, last.sceneLines.join('\n'))) reveal(s.panelId, 'sketch')
    sendPanel(s.panelId, IPC.panelText, { delta: last.explanation })
  }
  sendPanel(s.panelId, IPC.panelDone, {})
  reveal(s.panelId, 'notes')
}

/** Shows an agent's visual result (scene and/or summary). With a key, later calls update the same windows. */
export function showAgentResult(title: string, sceneText: string, summary: string, key?: string): void {
  const display = cursorDisplay()
  const existing = key ? keyedPanels.get(key) : undefined
  let panelId: string
  if (existing && hasPair(existing)) {
    panelId = existing
    sendPanel(panelId, 'panel:turn', { question: title })
  } else {
    panelId = newSession(display, title).panelId
    if (key) keyedPanels.set(key, panelId)
  }
  if (sceneText && replayScene(panelId, display, sceneText)) reveal(panelId, 'sketch')
  if (summary) {
    sendPanel(panelId, IPC.panelText, { delta: summary })
    reveal(panelId, 'notes')
  }
  sendPanel(panelId, IPC.panelDone, {})
}

/** Adds text to an existing keyed agent result. Returns false if those windows are gone. */
export function appendToKeyedPanel(key: string, text: string): boolean {
  const panelId = keyedPanels.get(key)
  if (!panelId || !hasPair(panelId)) return false
  sendPanel(panelId, IPC.panelText, { delta: `${text}\n` })
  reveal(panelId, 'notes')
  return true
}

export function sendMarks(marks: MarkOp[], display?: Display): void {
  const d = display ?? cursorDisplay()
  for (const m of marks) sendMark(d, m)
}

export function registerAskIpc(): void {
  registerPanelIpc((id, pinned) => {
    for (const s of sessions.values()) if (s.panelId === id) s.pinned = pinned
  })
  onWindowClosed((id, role) => {
    if (role !== 'sketch') return
    for (const s of sessions.values()) if (s.panelId === id) s.stopDrawing?.()
  })
  onPairClosed((id) => {
    for (const [cid, s] of sessions) if (s.panelId === id) {
      s.abort?.abort()
      sessions.delete(cid)
    }
    for (const [k, v] of keyedPanels) if (v === id) keyedPanels.delete(k)
  })
}
