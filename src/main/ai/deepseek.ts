import { parseSSE } from './sse'

export const DEEPSEEK_BASE = 'https://api.deepseek.com'

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'auto' } }

export interface ToolCallMsg {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCallMsg[]; reasoning_content?: string }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ToolDef {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export interface ToolCall {
  id: string
  name: string
  arguments: string
}

export interface Usage {
  prompt_tokens: number
  completion_tokens: number
  prompt_cache_hit_tokens?: number
  prompt_cache_miss_tokens?: number
}

export type StreamEvent =
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string }
  | { type: 'tool_calls'; calls: ToolCall[] }
  | { type: 'usage'; usage: Usage }
  | { type: 'done' }

export class DeepSeekError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'DeepSeekError'
  }
}

export interface StreamChatOptions {
  key: string
  model: string
  messages: ChatMessage[]
  effort: 'none' | 'low' | 'high' | 'max'
  tools?: ToolDef[]
  maxTokens?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

function friendly(status: number, serverMessage: string): string {
  if (status === 401) return `DeepSeek rejected the API key (${serverMessage}). Check it in Settings.`
  if (status === 402) return 'Your DeepSeek balance is empty. Top up at platform.deepseek.com.'
  if (status === 429) return 'DeepSeek is rate-limiting requests. Try again in a moment.'
  if (status >= 500) return `DeepSeek is having trouble right now (${status}). Try again shortly.`
  return `DeepSeek error ${status}: ${serverMessage}`
}

/** Streams a chat completion from DeepSeek as text, reasoning, tool-call and usage events. */
export async function* streamChat(opts: StreamChatOptions): AsyncGenerator<StreamEvent> {
  const doFetch = opts.fetchImpl ?? fetch
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    stream: true,
    stream_options: { include_usage: true },
    reasoning_effort: opts.effort
  }
  if (opts.tools?.length) body.tools = opts.tools
  if (opts.maxTokens) body.max_tokens = opts.maxTokens

  let res: Response
  try {
    res = await doFetch(`${DEEPSEEK_BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.key}` },
      body: JSON.stringify(body),
      signal: opts.signal
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new DeepSeekError("Couldn't reach DeepSeek. Check your internet connection.", 0)
  }

  if (!res.ok || !res.body) {
    let msg = res.statusText || 'request failed'
    try {
      const j = await res.json()
      msg = j?.error?.message ?? msg
    } catch {
      /* non-JSON error body */
    }
    throw new DeepSeekError(friendly(res.status, msg), res.status)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  const state = { buf: '' }
  const calls = new Map<number, ToolCall>()
  let emittedCalls = false

  const flushCalls = (): StreamEvent | null => {
    if (emittedCalls || calls.size === 0) return null
    emittedCalls = true
    return { type: 'tool_calls', calls: [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c) }
  }

  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    for (const data of parseSSE(decoder.decode(value, { stream: true }), state)) {
      let j: any
      try {
        j = JSON.parse(data)
      } catch {
        continue
      }
      if (j.usage) yield { type: 'usage', usage: j.usage }
      const choice = j.choices?.[0]
      if (!choice) continue
      const d = choice.delta ?? {}
      if (d.reasoning_content) yield { type: 'reasoning', delta: d.reasoning_content }
      if (d.content) yield { type: 'text', delta: d.content }
      for (const tc of d.tool_calls ?? []) {
        const cur = calls.get(tc.index) ?? { id: '', name: '', arguments: '' }
        if (tc.id) cur.id = tc.id
        if (tc.function?.name) cur.name += tc.function.name
        if (tc.function?.arguments) cur.arguments += tc.function.arguments
        calls.set(tc.index, cur)
      }
      if (choice.finish_reason) {
        const ev = flushCalls()
        if (ev) yield ev
      }
    }
  }
  const ev = flushCalls()
  if (ev) yield ev
  yield { type: 'done' }
}
