import { randomUUID } from 'crypto'
import { app, globalShortcut, ipcMain, powerMonitor, screen, shell, type Display } from 'electron'
import type { LiveView } from '@shared/livemode'
import { VISION_MODELS } from '@shared/settings'
import { parseLine } from '@shared/scene/parser'
import type { MarkOp } from '@shared/scene/types'
import { FLUX_USD_PER_MIN } from '@shared/usage'
import { streamChat } from '../ai/deepseek'
import { answerByVoice, continueWaiting, dropWaitingSteps, holdTasks, isWaitingForNext, liveTasks, onAgentsChange, onApprovalAsked, onLiveTaskDone, pendingApproval, startAgent, stopLiveTasks, tellTask, watchHands } from '../agent/service'
import { classify } from '../agent/risk'
import { buildScreenContext, prefetchContext, type ScreenContext } from '../ask/context'
import { ask, reopenConversation, sendMarks } from '../ask/pipeline'
import { normalizeMarkLine, runPointer } from '../ask/pointer'
import { findWords, namedNear, resolveMark, type OcrWord } from '../ask/snap'
import type { Conversation } from '../history'
import { clearMarks, hasMarks, setBuddyMode } from '../marks'
import { isPaused, onPauseChange } from '../pause'
import { isPillExpanded, onPillExpand, setPill, setPillLive } from '../pill'
import { getHelper, getHistory, getSettings, getUsage, workspaceDir } from '../services'
import { openSettings } from '../settingsRoute'
import { openLiveMic } from '../voice/controller'
import { FluxConnection, fluxUrl } from '../voice/flux'
import { beginSpeech, duckSpeech, isSpeaking, onSpoken, stopSpeaking, type Speech } from '../voice/tts/speaker'
import { findModelDir } from '../voice/tts/model'
import { captureScreen, type Capture } from '../win/capture'
import { focusApp, isInstalled, launchApp, spokenTarget, warmUpApps } from '../win/apps'
import { closeBubble, getBubbleWindow, moveBubble, showBubble, sizeBubble } from '../windows'
import { steps, unfinished, type LiveAction } from './act'
import { think, type LiveTurn } from './brain'
import { hintTerms, withRecent } from './hints'
import { actionLabel, LiveSession, type EndReason, type TurnRecord } from './session'

/** What the screen looked like when the user started talking. */
interface Look {
  display: Display
  at: number
  capture: Promise<Capture | null>
  quick: ReturnType<typeof prefetchContext>
  /** Just the window in front, which is known at once. */
  front: ReturnType<typeof prefetchContext>
  words: Promise<OcrWord[]>
  /** What the live AI was shown of it. */
  ctx?: Promise<ScreenContext>
}

/** Older than this, the screen has probably moved on: look again. */
const FRESH_MS = 4000
/** Some pages take long to list their buttons. The picture shows them too, so the answer does not wait longer than this. */
const BUTTONS_MS = 350
/** What was asked for has usually appeared by now, and the names on it may be said next. */
const LOOK_AGAIN_MS = 1200
const HELLO = 'Listening. Just talk.'

let session: LiveSession | null = null
let closeMic: (() => void) | null = null
let look: Look | null = null
/** The screen the current answer is about: button numbers only mean something on this one. */
let answering: Look | null = null
let turns: (TurnRecord & { at: number })[] = []
let conv: Conversation | null = null
let speech: Speech | null = null
/** A reply is being spoken. Stopped by the user, the rest of that reply stays silent; the next one is spoken again. */
let replyOpen = false
let view: LiveView | null = null
let lastContent = ''
let hideTimer: NodeJS.Timeout | null = null
/** Bumped when marks are cleared, so one still being worked out is not drawn afterwards. */
let markGen = 0
let shortcut: { accelerator: string; ok: boolean } = { accelerator: '', ok: false }
let ear: FluxConnection | null = null
/** Names on the screen, for a new connection to start with. */
let hints: string[] = []
/** For the delay log in development builds. */
let stoppedTalkingAt = 0

export function isLive(): boolean {
  return session !== null
}

/** Replies are spoken when read aloud is on and the voice is installed; otherwise they are written in the bubble. */
const speaksReplies = (): boolean => getSettings().get().voice.speak && findModelDir() !== null
const showsText = (): boolean => !speaksReplies() || getSettings().get().voice.showNotes

// ---- The screen

function takeLook(): Look {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const helper = getHelper()
  return {
    display,
    at: Date.now(),
    capture: captureScreen(display.id).catch(() => null),
    quick: prefetchContext(helper, true),
    front: prefetchContext(helper, false),
    words: prefetchContext(null, false, display).then((p) => p.words)
  }
}

function currentLook(): Look {
  if (!look || Date.now() - look.at > FRESH_MS) look = takeLook()
  return look
}

/** What the brain sees. The text on screen is left out (the picture has it), since reading it takes longest. */
async function screenContext(l: Look, withWords = false): Promise<{ shot: Capture | null; ctx: ScreenContext }> {
  const late = new Promise<null>((r) => setTimeout(() => r(null), BUTTONS_MS))
  const [shot, quick] = await Promise.all([l.capture, Promise.race([l.quick, late]).then((q) => q ?? l.front)])
  const prefetched = Promise.resolve({ ...quick, words: withWords ? await l.words : [] })
  const full = shot ? { ...shot, prefetched } : null
  return { shot: full, ctx: await buildScreenContext(full, getHelper(), VISION_MODELS.includes(getSettings().get().drawModel)) }
}

/** Tells the speech recognition which names are on the screen, so it writes them right when they are said. */
async function giveHints(l: Look): Promise<void> {
  const [words, quick] = await Promise.all([l.words.catch(() => []), l.quick])
  if (!session || (!words.length && !quick.foreground)) return
  hints = withRecent(hintTerms({ title: quick.foreground?.title ?? '', elements: quick.elements.map((e) => e.name), words }), hints)
  if (!app.isPackaged) console.log(`[live] listening for ${hints.length} names; in front: ${quick.foreground?.process ?? '?'}`)
  ear?.hint(hints)
}

function dropMarks(): void {
  markGen++
  if (hasMarks()) clearMarks()
}

/** Draws one mark: by words or button at once, else with the slower pointer that zooms in to find the thing. */
async function drawMark(line: string): Promise<void> {
  const gen = markGen
  const l = currentLook()
  const op = parseLine(normalizeMarkLine(line.startsWith('mark') ? line : `mark ${line}`))
  if (op?.op !== 'mark') return
  const draw = (m: MarkOp): void => {
    if (gen === markGen) sendMarks([m], l.display)
  }
  const { ctx } = await screenContext(l)
  if (op.find) {
    const hit = findWords(op.find, await l.words)
    if (hit) return draw({ ...op, find: undefined, x: hit.x, y: hit.y, w: hit.w, h: hit.h })
  }
  const snapped = op.find ? op : resolveMark(op, ctx.elements)
  if (snapped !== op || op.kind === 'note') return draw(snapped)
  const what = op.what ?? op.find ?? op.text
  const found = what && gen === markGen ? await zoomTo(l, what, op.kind) : null
  if (found) draw({ ...found, kind: op.kind, text: op.text ?? found.text })
  else if (op.w > 0 && op.h > 0) draw(op)
}

/** Finds something on the screen by looking closer: slower, but it doesn't end up on the thing beside it. */
async function zoomTo(l: Look, what: string, kind: MarkOp['kind']): Promise<MarkOp | null> {
  const { shot, ctx } = await screenContext(l, true)
  const key = getSettings().getKey('deepseek')
  if (!shot || !key) return null
  setBuddyMode('pen')
  const model = getSettings().get().drawModel
  let found: MarkOp | null = null
  await runPointer({
    stream: streamChat,
    base: { key, model, effort: 'none' },
    question: `${kind === 'badge' ? 'point at' : kind} this: ${what}`,
    prior: '',
    shot,
    ctx,
    onMark: (m) => (found ??= m),
    onUsage: (u) => getUsage().add(model, u)
  }).catch(() => {})
  setBuddyMode('follow')
  return found
}

// ---- Doing things

/** Opens an app, site or folder. Returns a task instead when it takes more than that (an OK, or finding the app). */
async function openTarget(spoken: string, fresh: boolean): Promise<(() => void) | null> {
  const target = spokenTarget(spoken)
  const { approval } = getSettings().get()
  const verdict = classify({ tool: 'open', args: { target } }, { preset: approval, workspace: workspaceDir(), foregroundTitle: '', focusedIsPassword: false, grants: new Set() })
  // Programs and scripts by path need an OK, which a task can ask for.
  if (verdict.risk !== 'safe') return () => void startAgent(`Open ${target}`, null, true)
  if (/^(https?:|ms-settings:)/i.test(target)) {
    await shell.openExternal(target)
    return null
  }
  if (/[\\/]/.test(target) && !(await shell.openPath(target))) return null
  if (!fresh && (await focusApp(getHelper(), target))) return null
  if (await launchApp(target)) return null
  return () => void shotForTask().then((shot) => startAgent(`Open ${spoken}`, shot, true))
}

async function shotForTask(): Promise<Capture | null> {
  return (await screenContext(currentLook(), true)).shot
}

/**
 * The live AI sometimes answers before the browser has listed its buttons, and then only guesses a position from the
 * picture. A guess is never clicked: it becomes the button of that name close by, or the thing is looked for up close.
 * False when it can't be found for sure.
 */
async function aim(c: { name: string; arguments: string }, l: Look, ctx: ScreenContext | null): Promise<boolean> {
  const a = JSON.parse(c.arguments)
  const places = (c.name === 'mouse' && a.action !== 'scroll') || (c.name === 'type_text' && Number.isFinite(a.x))
  if (!places || a.find || (a.on && ctx?.elements.some((e) => `e${e.id}` === String(a.on).toLowerCase()))) return true
  const what = String(a.target ?? '')
  const at = { x: Number(a.x ?? NaN), y: Number(a.y ?? NaN) }
  if (!what) return false
  // "his message \"see you tomorrow\"": the words themselves say where it is.
  const quoted = /["“”]([^"“”]{3,})["“”]/.exec(what)?.[1]
  const written = quoted ? findWords(quoted, await l.words) : null
  if (written) {
    c.arguments = JSON.stringify({ ...a, on: undefined, x: Math.round(written.x + written.w / 2), y: Math.round(written.y + written.h / 2) })
    return true
  }
  const { elements } = await buildScreenContext({ ...(await l.capture)!, prefetched: prefetchContext(getHelper(), true) }, getHelper(), false).catch(() => ({ elements: [] }))
  const hit = (Number.isFinite(at.x) && namedNear(what, at, elements)) || (await zoomTo(l, what, 'circle'))
  if (!hit) return false
  c.arguments = JSON.stringify({ ...a, on: undefined, x: Math.round(hit.x + hit.w / 2), y: Math.round(hit.y + hit.h / 2) })
  return true
}

/** Does what the live AI decided right away: the agent's tools and safety rules, without its thinking. */
async function quickly(actions: LiveAction[], said: string, reply: string): Promise<void> {
  dropWaitingSteps()
  const l = answering ?? currentLook()
  const [ctx, front] = await Promise.all([l.ctx ?? null, l.front])
  const calls = steps(actions, ctx?.elements ?? [])?.map((c, i) => ({ id: `q${i}`, name: c.name, arguments: JSON.stringify(c.args) }))
  // One of them says too little to be done (a click with no place): then all of it takes some looking first.
  if (!calls) return void startAgent(said, await shotForTask(), true)
  for (const c of calls) if (!(await aim(c, l, ctx))) return void startAgent(said, await shotForTask(), true)
  startAgent(said, null, true, { calls, more: unfinished(said, actions), reply, title: front.foreground?.title ?? '', display: l.display, ctx, words: l.words, hwnd: front.foreground?.hwnd ?? '' })
}

function remember(t: TurnRecord): void {
  turns.push({ ...t, at: Date.now() })
  if (turns.length > 24) turns = turns.slice(-24)
  conv ??= { id: randomUUID().slice(0, 12), createdAt: Date.now(), title: `Live: ${t.question || t.reply}`.slice(0, 60), turns: [] }
  const did = t.actions.filter((a) => a.tool !== 'mark' && a.tool !== 'resume_task').map((a) => `(${actionLabel(a).replace('start_task: ', 'task: ').replace('add_to_task: ', 'added to the task: ')})`)
  conv.turns.push({ question: t.question, explanation: [t.reply, ...did].filter(Boolean).join('\n'), sceneLines: [] })
  try {
    getHistory().save(conv)
  } catch {
    /* history is best-effort */
  }
}

// ---- The bubble

function showView(v: LiveView): void {
  view = v
  if (v.phase !== 'off') setPillLive({ muted: v.muted })
  const text = showsText()
  const shown: LiveView = text ? v : { ...v, heard: '', reply: '', tasks: [] }
  const content = JSON.stringify([shown.heard, shown.reply, shown.notice, shown.tasks, shown.draft])
  const fresh = content !== lastContent
  lastContent = content
  const something = shown.notice || shown.heard || shown.reply || shown.tasks.length > 0
  // A bubble that has faded stays away until there is something new to read.
  if (something && fresh && !isPillExpanded()) showBubble(look?.display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()))
  getBubbleWindow()?.webContents.send('live:view', shown)
}

// ---- The session

export function startLive(): void {
  if (session || isPaused()) return
  const store = getSettings()
  const key = store.getKey('deepgram')
  if (!store.getKey('deepseek')) {
    setPill('error', 'Add your DeepSeek key in Settings first.')
    return openSettings('ai')
  }
  if (!key) {
    setPill('error', 'Add a Deepgram key in Settings to use live mode.')
    return openSettings('ai')
  }
  const { language } = store.get()
  if (!fluxUrl(language)) return setPill('error', "Live mode doesn't work in this language yet.")
  stopSpeaking()
  if (hideTimer) clearTimeout(hideTimer)
  look = null
  turns = []
  conv = null
  speech = null
  replyOpen = false
  warmUpApps()
  // Wakes the text reader, so the first question does not wait for it.
  const firstLook = takeLook()
  void firstLook.words

  const voice = {
    push: (t: string): void => {
      if (!replyOpen) {
        replyOpen = true
        speech = beginSpeech()
      }
      speech?.push(t)
    },
    end: (): void => {
      if (replyOpen) speech?.end()
      replyOpen = false
    },
    cancel: (): void => {
      replyOpen = false
      speech?.cancel()
      speech = null
      duckSpeech(false)
    },
    duck: duckSpeech,
    spoken: (): string => speech?.spoken ?? '',
    speaking: (): boolean => speech !== null && !speech.cancelled && isSpeaking()
  }
  const s = new LiveSession({
    connect: () => {
      ear = new FluxConnection(key, language)
      if (hints.length) ear.hint(hints)
      if (!app.isPackaged) ear.on('turn', (t) => /EndOfTurn/.test(t.event) && (stoppedTalkingAt = Date.now()))
      return ear
    },
    prepare: () => {
      look = takeLook()
      void giveHints(look)
    },
    think: async (text, hooks, signal) => {
      dropMarks()
      const { drawModel, agentMode } = getSettings().get()
      const started = Date.now()
      const on = (answering = currentLook())
      let first = true
      const now = Date.now()
      await think(
        {
          stream: streamChat,
          key: getSettings().getKey('deepseek') ?? '',
          model: drawModel,
          language,
          text,
          names: hints,
          turns: turns.map((t): LiveTurn => ({ ...t, secondsAgo: Math.round((now - t.at) / 1000) })),
          tasks: liveTasks(),
          approval: pendingApproval(),
          screen: () => (on.ctx ??= screenContext(on).then((x) => x.ctx)),
          front: async () => (await on.front).foreground?.process ?? '',
          installed: isInstalled,
          agentsAllowed: agentMode !== 'off',
          signal,
          onUsage: (u) => getUsage().add(drawModel, u)
        },
        {
          ...hooks,
          text: (d) => {
            if (first && !app.isPackaged) console.log(`[live] first words ${Date.now() - started} ms after thinking began, ${stoppedTalkingAt ? `${Date.now() - stoppedTalkingAt} ms after the last likely end of speech` : 'typed'}`)
            first = false
            hooks.text(d)
          }
        }
      )
    },
    mark: (line) => void drawMark(line),
    clearMarks: dropMarks,
    sketch: (request) => void ask({ text: `Draw this: ${request}`, shot: null, sketchOnly: true }),
    open: (target, fresh) =>
      openTarget(target, fresh).catch(() => {
        session?.say(`I couldn't open ${target}.`)
        return null
      }),
    answerApproval: answerByVoice,
    tasks: {
      quick: (actions, said, reply) => void quickly(actions, said, reply),
      start: (request) => {
        dropWaitingSteps()
        void shotForTask().then((shot) => startAgent(request, shot, true))
      },
      add: (text, id) => {
        if (!tellTask(text, id)) void shotForTask().then((shot) => startAgent(text, shot, true))
      },
      stop: stopLiveTasks,
      freeze: () => holdTasks(true),
      resume: () => holdTasks(false),
      next: continueWaiting,
      list: liveTasks,
      waiting: () => pendingApproval() !== null || isWaitingForNext()
    },
    get voice() {
      return speaksReplies() ? voice : null
    },
    show: showView,
    turnDone: (t) => {
      remember(t)
      if (t.actions.length || !t.question) setTimeout(() => session && void giveHints(takeLook()), LOOK_AGAIN_MS)
    },
    ended
  })
  session = s
  setPillLive({ muted: false })
  openMic()
  s.start()
  s.hint(HELLO)
  void giveHints(firstLook)
}

function openMic(): void {
  closeMic ??= openLiveMic(
    (pcm) => session?.audio(pcm),
    (message) => session?.stop('lost', message)
  )
}

function ended(reason: EndReason, seconds: number): void {
  closeMic?.()
  closeMic = null
  session = ear = null
  hints = []
  look = answering = null
  speech = null
  setPillLive(null)
  setBuddyMode('follow')
  const english = getSettings().get().language.startsWith('en')
  getUsage().addVoice(seconds, english ? FLUX_USD_PER_MIN.en : FLUX_USD_PER_MIN.multi)
  if (reason === 'idle' && view) showView({ ...view, notice: 'Live mode ended after 10 quiet minutes.' })
  hideTimer = setTimeout(closeBubble, reason === 'user' ? 250 : 6000)
}

export function stopLive(reason: EndReason = 'user'): void {
  session?.stop(reason)
}

export function toggleLive(): void {
  if (session) stopLive('user')
  else startLive()
}

function mute(on: boolean): void {
  if (!session) return
  if (on) {
    closeMic?.()
    closeMic = null
  }
  session.mute(on)
  if (!on) openMic()
}

/** Text from the ask field while live goes into the same conversation. */
export function typedLive(text: string): void {
  session?.typed(text)
}

// ---- Starting, stopping, shortcuts

/** (Re)registers the shortcut from Settings. */
export function registerLiveShortcut(): void {
  const { live } = getSettings().get().hotkeys
  if (shortcut.ok && shortcut.accelerator === live) return
  if (shortcut.ok) globalShortcut.unregister(shortcut.accelerator)
  let ok = false
  try {
    ok = globalShortcut.register(live, toggleLive)
  } catch {
    ok = false
  }
  shortcut = { accelerator: live, ok }
  if (!ok) console.warn(`[margin] could not register ${live} for live mode; another app may be using it`)
}

const VK_ESCAPE = 0x1b

export function registerLive(helper: { on(ev: 'key', fn: (vk: number, down: boolean) => void): unknown; on(ev: 'hands', fn: () => void): unknown }): void {
  registerLiveShortcut()
  watchHands(helper)
  let lastEsc = 0
  helper.on('key', (vk, down) => {
    if (!down || vk !== VK_ESCAPE || !session) return
    const now = Date.now()
    if (now - lastEsc < 600) {
      stopLiveTasks()
      stopLive('user')
      lastEsc = 0
    } else lastEsc = now
  })
  // Tasks started by voice end too, even those that outlived their live session: nobody is watching any more.
  const away = (): void => {
    stopLiveTasks()
    stopLive('locked')
  }
  powerMonitor.on('lock-screen', away)
  powerMonitor.on('suspend', away)
  onPauseChange(() => isPaused() && away())
  onSpoken(() => {
    if (speech?.cancelled || !isSpeaking()) speech = null
    // Not from inside whatever stopped it.
    queueMicrotask(() => session?.refresh())
  })
  onAgentsChange(() => session?.refresh())
  onLiveTaskDone((info) => {
    if (info.status === 'done') session?.say(info.summary.replace(/\s+/g, ' ').slice(0, 280))
    else if (info.status === 'failed') session?.say(`That didn't work: ${info.summary.replace(/\s+/g, ' ').slice(0, 200)}`)
  })
  onApprovalAsked(() => {
    const a = pendingApproval()
    if (a) session?.say(a.clickOnly ? `I need a click for this one. ${a.description}. Allow it in the notch.` : `Can I go on? ${a.description}. Say yes or no.`)
  })
  // The open menu covers the bubble's place.
  onPillExpand((on) => {
    const b = getBubbleWindow()
    if (!b) return
    if (on) b.hide()
    else if (session && view) {
      lastContent = ''
      showView(view)
    }
  })

  ipcMain.on('live:toggle', () => toggleLive())
  ipcMain.on('live:mute', (_e, on: boolean) => mute(!!on))
  ipcMain.on('live:stop-task', (_e, id?: string) => stopLiveTasks(id))
  ipcMain.on('live:open', () => conv && conv.turns.length > 0 && reopenConversation(conv))
  ipcMain.handle('live:view', () => view)
  ipcMain.handle('live:shortcut', () => shortcut)
  ipcMain.on('bubble:size', (_e, h: number) => sizeBubble(h))
  ipcMain.on('bubble:drag', (_e, p: { dx: number; dy: number }) => moveBubble(p?.dx, p?.dy))
  ipcMain.on('bubble:hide', () => getBubbleWindow()?.hide())
}
