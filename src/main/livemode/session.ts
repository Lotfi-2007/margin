import { OFF_VIEW, type LivePhase, type LiveTask, type LiveView } from '@shared/livemode'
import type { FluxTurn } from '../voice/flux'
import type { LiveAction } from './act'
import { bareStop, isFiller, judge } from './interrupt'

export interface LiveStt {
  send(pcm: Buffer): void
  close(): void
  on(ev: 'turn' | 'open' | 'closed', fn: (x: any) => void): unknown
  readonly audioSeconds: number
}

/** What the brain can do during one turn. Each call is ignored once the turn is over or taken back. */
export interface BrainHooks {
  text(delta: string): void
  mark(line: string): void
  sketch(request: string): void
  open(target: string, fresh?: boolean): void
  /** Clicks, keys, windows...: done at once, without an agent. */
  act(actions: LiveAction[], said?: string): void
  startTask(request: string): void
  addToTask(text: string, id?: string): void
  stopTask(id?: string): void
  resumeTask(): void
  answerApproval(yes: boolean, id: string): void
  notForMe(): void
}

export interface TurnRecord {
  question: string
  reply: string
  /** What was done, as the tools that were called. */
  actions: LiveAction[]
  /** The user cut in before it was complete. */
  cut: boolean
}

/** "start_task: find the pdf": an action in one line, for History. */
export function actionLabel(a: LiveAction): string {
  const v = Object.entries(a.args).filter(([k, x]) => x !== undefined && x !== null && x !== '' && k !== 'effect' && k !== 'id')
  return v.length ? `${a.tool}: ${v.length === 1 ? String(v[0][1]) : v.map(([k, x]) => `${k} ${String(x)}`).join(', ')}` : a.tool
}

export type EndReason = 'user' | 'idle' | 'lost' | 'locked'

export interface LiveDeps {
  connect(): LiveStt
  /** The user started talking: look at the screen now, so it is ready when they finish. */
  prepare(): void
  think(text: string, hooks: BrainHooks, signal: AbortSignal): Promise<void>
  mark(line: string): void
  clearMarks(): void
  sketch(request: string): void
  /** Opens it, or returns a task that would: that one may only start when the user is done talking. */
  open(target: string, fresh: boolean): Promise<(() => void) | null>
  answerApproval(yes: boolean, id: string): void
  tasks: {
    start(request: string): void
    /** Does this right now. `said` is what the user asked and `reply` what Margin answered, should it take more after all. */
    quick(actions: LiveAction[], said: string, reply: string): void
    add(text: string, id?: string): void
    stop(id?: string): void
    /** Hold still before the next action. */
    freeze(): void
    resume(): void
    /** "Go on" for a task that waits for its Next button. */
    next(): void
    list(): LiveTask[]
    /** A task is waiting for the user's yes or no. */
    waiting(): boolean
  }
  voice: { push(t: string): void; end(): void; cancel(): void; duck(on: boolean): void; spoken(): string; speaking(): boolean } | null
  show(v: LiveView): void
  turnDone(t: TurnRecord): void
  ended(reason: EndReason, audioSeconds: number): void
}

const IDLE_MS = 10 * 60_000
const RETRY_MS = [500, 1000, 2000]
/** A connection that lasted this long was a good one: the next drop gets all its retries. */
const STABLE_MS = 10_000
/** 5 s of 16 kHz 16-bit audio, kept while reconnecting. */
const KEEP_BYTES = 160_000
const GOODBYE = /^\W*(?:ok(?:ay)?\W+)?(?:please\W+)?(?:stop listening|(?:end|stop|turn off|close|exit) live(?: mode)?|(?:good)?bye margin|arr[êe]te d['’ ]?[ée]couter)\W*$/i
/** Without a voice, a message about a task leaves this long to read the answer it would replace. */
const READ_MS = 6000
const PAUSED = 'Paused. Tell me what to change, or say “go on”.'

interface Thinking {
  question: string
  ctl: AbortController
  draft: boolean
  text: string
  /** What may not happen before the user is done talking, in order. */
  held: (() => void)[]
  actions: LiveAction[]
  finished: boolean
  ignored: boolean
}

/**
 * One live conversation. Flux says when the user starts, pauses and finishes; a reply is drafted at the first likely
 * end, taken back if they go on, and acted on only once they are done. Speech while Margin is replying is judged
 * before it interrupts, and "stop" or "wait" holds running tasks still at once, without asking the AI.
 */
export class LiveSession {
  private ear: LiveStt | null = null
  private connected = false
  private backlog: Buffer[] = []
  private backlogBytes = 0
  private attempts = 0
  private retryTimer: NodeJS.Timeout | null = null
  private stableTimer: NodeJS.Timeout | null = null
  private idleTimer: NodeJS.Timeout | null = null
  private lastActive = 0
  private seconds = 0
  private over = true

  private turnOpen = false
  /** The user spoke over a reply and it is not clear yet whether they mean to interrupt. */
  private judging = false
  /** Things opened during this turn, so a second draft does not open them again. */
  private opened = new Set<string>()
  private now: Thinking | null = null
  private asked = false
  /** Tasks were held still by this turn's words, and go on when it has been dealt with. */
  private frozen = false
  /** The user said "wait": tasks stay still until told otherwise. */
  private paused = false
  /** Things to tell the user (a task is done) once nobody is talking. */
  private toSay: string[] = []
  private hello: string | null = null
  private answeredAt = 0
  private sayTimer: NodeJS.Timeout | null = null
  private v: LiveView = { ...OFF_VIEW }

  constructor(private readonly deps: LiveDeps) {}

  get view(): LiveView {
    return { ...this.v, tasks: this.deps.tasks.list() }
  }

  private show(p: Partial<LiveView> = {}): void {
    this.v = { ...this.v, ...p }
    this.deps.show(this.view)
  }

  /** Something outside changed (a task's step, the end of speech): show it. */
  refresh(): void {
    if (this.over) return
    this.show({ phase: this.v.phase === 'replying' && !this.busy() ? 'listening' : this.v.phase })
    this.speakUp()
  }

  /** A line shown until the user says something. */
  hint(notice: string): void {
    if (!this.over) {
      this.hello = notice
      this.show({ notice })
    }
  }

  /** Tells the user something by itself: a task is done, or needs an OK. Waits until nobody is talking. */
  say(text: string): void {
    if (this.over || !text.trim()) return
    this.toSay.push(text.trim())
    this.speakUp()
  }

  private speakUp(): void {
    if (this.over || !this.toSay.length || this.turnOpen || this.busy() || this.now?.draft) return
    const wait = this.deps.voice ? 0 : this.answeredAt + READ_MS - Date.now()
    if (wait > 0) {
      if (this.sayTimer) clearTimeout(this.sayTimer)
      this.sayTimer = setTimeout(() => this.speakUp(), wait)
      return
    }
    const text = this.toSay.shift()!
    const n: Thinking = { question: '', ctl: new AbortController(), draft: false, text, held: [], actions: [], finished: true, ignored: false }
    this.now = n
    this.deps.voice?.push(text)
    this.show({ heard: '', reply: text, draft: false, final: false, notice: null, phase: 'replying' })
    this.close(n)
  }

  // ---- The session

  start(): void {
    this.over = false
    this.lastActive = Date.now()
    this.idleTimer = setInterval(() => {
      // A task that is paused, or waits for the user, is no reason to keep the microphone open.
      if (this.deps.tasks.list().some((t) => !t.paused) && !this.deps.tasks.waiting()) this.lastActive = Date.now()
      else if (Date.now() - this.lastActive >= IDLE_MS) this.stop('idle')
    }, 15_000)
    this.show({ ...OFF_VIEW, phase: 'connecting' })
    this.connect()
  }

  stop(reason: EndReason = 'user', notice: string | null = null): void {
    if (this.over) return
    this.over = true
    if (this.idleTimer) clearInterval(this.idleTimer)
    if (this.sayTimer) clearTimeout(this.sayTimer)
    this.dropEar()
    this.cutReply()
    // Nobody is left to say "go on": a task the user paused is given up, one held by the last words goes on.
    if (this.paused && this.deps.tasks.list().length) this.deps.tasks.stop()
    else this.thaw()
    this.paused = this.frozen = false
    this.show({ ...OFF_VIEW, notice })
    this.deps.ended(reason, this.seconds)
  }

  mute(on: boolean): void {
    if (this.over || on === this.v.muted) return
    this.lastActive = Date.now()
    if (on) {
      this.dropEar()
      this.forgetTurn()
      this.show({ muted: true, heard: '', phase: this.restPhase() })
    } else {
      this.attempts = 0
      this.show({ muted: false, phase: 'connecting' })
      this.connect()
    }
  }

  audio(pcm: Buffer): void {
    if (this.over || this.v.muted) return
    if (this.connected) return this.ear?.send(pcm)
    this.backlog.push(pcm)
    this.backlogBytes += pcm.length
    while (this.backlogBytes > KEEP_BYTES) this.backlogBytes -= this.backlog.shift()!.length
  }

  private connect(): void {
    let ear: LiveStt
    try {
      ear = this.deps.connect()
    } catch (e) {
      return this.stop('lost', (e as Error).message)
    }
    this.ear = ear
    ear.on('open', () => {
      if (this.ear !== ear) return
      this.connected = true
      for (const b of this.backlog) ear.send(b)
      this.backlog = []
      this.backlogBytes = 0
      this.stableTimer = setTimeout(() => (this.attempts = 0), STABLE_MS)
      this.show({ notice: this.hello, phase: this.v.phase === 'connecting' ? 'listening' : this.v.phase })
    })
    ear.on('turn', (t: FluxTurn) => {
      if (this.ear === ear) this.onTurn(t)
    })
    ear.on('closed', (e: Error | null) => {
      if (this.ear !== ear) return
      this.dropEar()
      this.forgetTurn()
      const hopeless = e !== null && /key|language/i.test(e.message)
      if (hopeless || this.attempts >= RETRY_MS.length) return this.stop('lost', e?.message ?? 'The voice connection was lost, so live mode ended.')
      this.show({ notice: 'Reconnecting…', phase: 'connecting', heard: '' })
      this.retryTimer = setTimeout(() => this.connect(), RETRY_MS[this.attempts++])
    })
  }

  private dropEar(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.stableTimer) clearTimeout(this.stableTimer)
    this.retryTimer = this.stableTimer = null
    const ear = this.ear
    this.ear = null
    this.connected = false
    if (!ear) return
    ear.close()
    this.seconds += ear.audioSeconds
  }

  /** The line went dead mid-sentence: whatever was half heard is gone. */
  private forgetTurn(): void {
    if (this.judging) this.deps.voice?.duck(false)
    this.judging = this.turnOpen = false
    if (this.now?.draft) this.dropDraft()
    this.thaw()
  }

  // ---- Turns

  private busy(): boolean {
    return !!this.now && !this.now.draft && !this.now.ignored && (!this.now.finished || !!this.deps.voice?.speaking())
  }

  private restPhase(): LivePhase {
    return this.busy() ? 'replying' : 'listening'
  }

  private expectsAnswer(): boolean {
    return this.asked || this.paused || this.deps.tasks.waiting()
  }

  private onTurn(t: FluxTurn): void {
    if (t.event === 'StartOfTurn') {
      this.turnOpen = true
      this.opened.clear()
      this.lastActive = Date.now()
      this.hello = null
      if (!this.deps.tasks.list().length) this.paused = false
      this.deps.prepare()
      if (this.busy()) {
        this.judging = true
        this.deps.voice?.duck(true)
      }
    }
    if (!this.turnOpen) return
    const final = t.event === 'EndOfTurn'
    const verdict = judge({ words: t.words, spoken: this.judging ? (this.deps.voice?.spoken() ?? '') : '', asked: this.expectsAnswer(), final })
    if (verdict === 'stop' && !this.frozen && this.deps.tasks.list().length) {
      this.frozen = true
      this.deps.tasks.freeze()
    }
    if (this.judging) {
      if (verdict === 'stop' || verdict === 'interrupt') {
        this.judging = false
        this.cutReply()
      } else {
        // Not an interruption, or not clearly one yet.
        if (final) {
          this.judging = this.turnOpen = false
          this.deps.voice?.duck(false)
          this.speakUp()
        }
        return
      }
    }
    switch (t.event) {
      case 'StartOfTurn':
      case 'Update':
        return this.hear(t.transcript)
      case 'EagerEndOfTurn':
        this.hear(t.transcript)
        if (this.worthAnswering(t.transcript) && !bareStop(t.transcript) && !GOODBYE.test(t.transcript)) this.think(t.transcript, true)
        return
      case 'TurnResumed':
        this.dropDraft()
        return this.hear(t.transcript)
      case 'EndOfTurn':
        this.turnOpen = false
        return this.finish(t.transcript)
    }
  }

  private hear(text: string): void {
    this.show({ heard: text, phase: 'hearing', notice: null, ...(this.now?.draft ? {} : { reply: '', final: false }) })
  }

  private worthAnswering(text: string): boolean {
    return text.length > 0 && (this.expectsAnswer() || !isFiller([text]))
  }

  /** A complete turn. */
  private finish(text: string): void {
    if (GOODBYE.test(text)) return this.stop('user')
    const bare = this.expectsAnswer() && !/stop|cancel/i.test(text) ? null : bareStop(text)
    if (bare) {
      this.dropDraft()
      const tasks = this.deps.tasks.list().length > 0
      if (tasks && bare === 'halt') {
        this.deps.tasks.stop()
        this.frozen = this.paused = false
      } else if (tasks) {
        this.frozen = false
        this.paused = true
      }
      this.asked = false
      this.show({ heard: '', reply: '', final: false, phase: 'listening', notice: !tasks ? null : bare === 'halt' ? 'Stopped.' : PAUSED })
      return
    }
    if (!this.worthAnswering(text)) {
      this.dropDraft()
      this.thaw()
      this.show({ heard: '', phase: this.restPhase() })
      return this.speakUp()
    }
    const n = this.now
    if (n?.draft && n.question === text) return this.commit(n)
    this.think(text, false)
  }

  /** Text typed into the ask field while live: a complete turn that cuts in on whatever is being said. */
  typed(text: string): void {
    const q = text.trim()
    if (this.over || !q) return
    this.lastActive = Date.now()
    this.turnOpen = this.judging = false
    this.opened.clear()
    if (this.busy()) this.cutReply()
    this.dropDraft()
    this.deps.prepare()
    this.show({ heard: q, notice: null })
    this.finish(q)
  }

  // ---- Replies

  private think(question: string, draft: boolean): void {
    this.dropDraft()
    const n: Thinking = { question, ctl: new AbortController(), draft, text: '', held: [], actions: [], finished: false, ignored: false }
    this.now = n
    this.show({ heard: question, reply: '', final: false, draft, phase: draft ? 'hearing' : 'thinking', notice: null })
    const live = (): boolean => this.now === n && !n.ctl.signal.aborted && !n.ignored
    /** Something to do now, or as soon as the user is done talking. */
    const act = (done: LiveAction | LiveAction[], run: () => void): void => {
      if (!live()) return
      const go = (): void => {
        n.actions.push(...[done].flat())
        run()
      }
      if (n.draft) n.held.push(go)
      else go()
    }
    const hooks: BrainHooks = {
      text: (delta) => {
        if (!live() || !delta) return
        n.text += delta
        if (n.draft) n.held.push(() => this.deps.voice?.push(delta))
        else this.deps.voice?.push(delta)
        this.show({ reply: n.text, draft: n.draft, phase: n.draft ? 'hearing' : 'replying' })
      },
      mark: (line) => {
        if (!live()) return
        n.actions.push({ tool: 'mark', args: { line } })
        this.deps.mark(line)
      },
      open: (target, fresh = false) => {
        const key = target.trim().toLowerCase()
        if (!live() || !key || this.opened.has(key)) return
        this.opened.add(key)
        n.actions.push({ tool: 'open', args: { target } })
        void this.deps.open(target, fresh).then((task) => {
          if (!task) return
          // Not something that simply opens. A draft may be taken back, and a task could not be.
          this.opened.delete(key)
          if (!n.draft) task()
          else if (!n.ctl.signal.aborted) n.held.push(task)
        })
      },
      sketch: (request) => act({ tool: 'sketch', args: { request } }, () => this.deps.sketch(request)),
      act: (actions, said = question) => act(actions, () => this.deps.tasks.quick(actions, said, n.text)),
      startTask: (request) => act({ tool: 'start_task', args: { request } }, () => this.deps.tasks.start(request)),
      addToTask: (text, id) =>
        act({ tool: 'add_to_task', args: { text, ...(id ? { id } : {}) } }, () => {
          this.deps.tasks.add(text, id)
          this.paused = false
        }),
      stopTask: (id) =>
        act({ tool: 'stop_task', args: id ? { id } : {} }, () => {
          this.deps.tasks.stop(id)
          this.paused = false
        }),
      resumeTask: () =>
        act({ tool: 'resume_task', args: {} }, () => {
          this.paused = this.frozen = false
          this.deps.tasks.resume()
          this.deps.tasks.next()
        }),
      answerApproval: (yes, id) => act({ tool: 'answer_approval', args: { yes } }, () => this.deps.answerApproval(yes, id)),
      notForMe: () => {
        if (!live()) return
        n.ignored = true
        n.held = []
        n.text = ''
        this.deps.voice?.cancel()
        this.show({ reply: '', heard: '', draft: false, phase: 'listening' })
      }
    }
    this.deps.think(question, hooks, n.ctl.signal).then(
      () => this.thought(n),
      (e: Error) => this.thought(n, e)
    )
  }

  /** The user was done: the draft is the reply, and what it wanted to do happens now. */
  private commit(n: Thinking): void {
    n.draft = false
    const held = n.held
    n.held = []
    if (n.ignored) {
      this.thaw()
      return this.show({ heard: '', reply: '', draft: false, phase: 'listening' })
    }
    this.show({ draft: false, phase: n.text ? 'replying' : 'thinking' })
    for (const f of held) f()
    if (n.finished) this.close(n)
  }

  private thought(n: Thinking, error?: Error): void {
    if (this.now !== n || n.ctl.signal.aborted) return
    n.finished = true
    if (error && !n.draft) {
      this.now = null
      this.deps.voice?.end()
      this.thaw()
      return this.show({ heard: '', notice: error.message, phase: 'listening' })
    }
    // A draft that failed is simply thought again when the turn ends.
    if (error) return this.dropDraft()
    if (!n.draft) this.close(n)
  }

  /** A complete reply. */
  private close(n: Thinking): void {
    this.lastActive = Date.now()
    this.thaw()
    if (n.ignored) return
    this.asked = /[?？؟]\s*$/.test(n.text)
    this.deps.voice?.end()
    this.deps.turnDone({ question: n.question, reply: n.text, actions: n.actions, cut: false })
    this.answeredAt = Date.now()
    this.show({ final: true, phase: this.restPhase() })
    if (n.question) this.speakUp()
  }

  /** Tasks held still by what was just said go on, unless the user told them to wait. */
  private thaw(): void {
    if (!this.frozen) return
    this.frozen = false
    if (!this.paused) this.deps.tasks.resume()
  }

  private dropDraft(): void {
    const n = this.now
    if (!n?.draft) return
    this.now = null
    n.ctl.abort()
    if (n.actions.some((a) => a.tool === 'mark')) this.deps.clearMarks()
    this.show({ reply: '', draft: false })
  }

  /** The user cut in: stop talking and writing. What was said so far is kept, so "and also..." still makes sense. */
  private cutReply(): void {
    this.dropDraft()
    // It may have been lowered just as it finished by itself: the next reply must not whisper.
    this.deps.voice?.duck(false)
    const n = this.now
    this.now = null
    if (!n) return
    n.ctl.abort()
    if (this.deps.voice?.speaking() || !n.finished) this.deps.voice?.cancel()
    if (!n.finished && !n.ignored) this.deps.turnDone({ question: n.question, reply: n.text, actions: n.actions, cut: true })
    this.asked = false
  }
}
