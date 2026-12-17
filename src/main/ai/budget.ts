import type { ChatMessage, StreamChatOptions, StreamEvent } from './deepseek'

export type Effort = StreamChatOptions['effort']
export type StreamFn = (opts: StreamChatOptions) => AsyncGenerator<StreamEvent>

/** How long each effort level may think before it must start answering (ms). */
export const THINK_BUDGET_MS: Record<'drawer' | 'explainer', Record<Effort, number>> = {
  drawer: { none: 0, low: 8_000, high: 16_000, max: 35_000 },
  explainer: { none: 0, low: 5_000, high: 10_000, max: 22_000 }
}

const NOTES_CHARS = 6000

/**
 * Streams with thinking, but never thinks longer than `budgetMs` before answering. DeepSeek has no thinking
 * limit and shows nothing until it stops reasoning, so when the budget runs out with no answer yet, the request
 * is stopped and re-asked without thinking, handing over the reasoning so far as notes, so the thinking isn't lost.
 */
export async function* streamWithThinkingBudget(
  stream: StreamFn,
  opts: StreamChatOptions,
  budgetMs: number,
  onPlanning?: () => void
): AsyncGenerator<StreamEvent> {
  if (opts.effort === 'none' || budgetMs <= 0) {
    yield* stream(opts)
    return
  }
  const inner = new AbortController()
  const onOuterAbort = (): void => inner.abort()
  opts.signal?.addEventListener('abort', onOuterAbort)
  let answering = false
  let budgetHit = false
  let notes = ''
  let planningShown = false
  const timer = setTimeout(() => {
    if (!answering) {
      budgetHit = true
      inner.abort()
    }
  }, budgetMs)
  try {
    for await (const ev of stream({ ...opts, signal: inner.signal })) {
      if (ev.type === 'reasoning') {
        notes += ev.delta
        if (!planningShown) {
          planningShown = true
          onPlanning?.()
        }
      }
      if (ev.type === 'text' || ev.type === 'tool_calls') answering = true
      yield ev
    }
    return
  } catch (e) {
    if (!budgetHit || opts.signal?.aborted) throw e
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onOuterAbort)
  }

  // Out of thinking time: answer now, from the notes.
  const trimmed = notes.length > NOTES_CHARS ? '…' + notes.slice(-NOTES_CHARS) : notes
  const messages: ChatMessage[] = trimmed.trim()
    ? [
        ...opts.messages,
        {
          role: 'user',
          content: `Your planning notes so far (time is up, do not repeat them):\n${trimmed}\n\nNow write the final output immediately, following the original instructions exactly.`
        }
      ]
    : opts.messages
  yield* stream({ ...opts, messages, effort: 'none' })
}

export interface StallLimits {
  /** Max wait for the first event (text, reasoning, tool call) of a request. */
  firstMs: number
  /** Max silence between events once it has started. */
  idleMs: number
  /** Fresh attempts when a request never starts (DeepSeek can sit on a queued request for minutes). */
  retries: number
}

export const STALL_LIMITS: StallLimits = { firstMs: 15_000, idleMs: 25_000, retries: 2 }

/**
 * Never lets a stream hang: a request that sends nothing for `firstMs` is cancelled and sent again (up to
 * `retries` times); one that goes silent mid-answer for `idleMs` fails with a clear error instead of spinning.
 */
export async function* streamWithStallGuard(stream: StreamFn, opts: StreamChatOptions, limits: StallLimits = STALL_LIMITS): AsyncGenerator<StreamEvent> {
  for (let attempt = 0; ; attempt++) {
    const inner = new AbortController()
    const onOuterAbort = (): void => inner.abort()
    opts.signal?.addEventListener('abort', onOuterAbort)
    let started = false
    let stalled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const arm = (ms: number): void => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        stalled = true
        inner.abort()
      }, ms)
    }
    arm(limits.firstMs)
    try {
      for await (const ev of stream({ ...opts, signal: inner.signal })) {
        if (ev.type === 'text' || ev.type === 'reasoning' || ev.type === 'tool_calls') started = true
        arm(started ? limits.idleMs : limits.firstMs)
        yield ev
      }
      return
    } catch (e) {
      if (!stalled || opts.signal?.aborted) throw e
      if (started) throw new Error('DeepSeek stopped responding in the middle of the answer. Try again.')
      if (attempt >= limits.retries) throw new Error('DeepSeek is very busy right now and did not answer. Try again in a moment.')
    } finally {
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onOuterAbort)
    }
  }
}
