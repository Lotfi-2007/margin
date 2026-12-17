import type { StreamFn } from '../ai/budget'
import type { ChatMessage, Usage } from '../ai/deepseek'
import { looksLikeAgentCommand } from './intent'

/**
 * What an answer needs, decided before any of it is made:
 *   agent  something has to be done on the PC or online
 *   draw   an explanation with a sketch next to it
 *   text   words (and marks on the screen) are enough
 */
export type Route = 'agent' | 'draw' | 'text'

/** Longer than this and the local guess decides, so a slow network never holds the answer back. */
export const ROUTE_TIMEOUT_MS = 2500

const AGENT_LINE = `agent = the user wants something DONE on their computer or online: open, create, write or edit a file, move, rename,
  delete, organize, install, send, fill in, click, type, download, play music, set a reminder, change a setting,
  look things up on the web and compile them. A plan, schedule, list, text or piece of code they just want to read
  in the answer is not agent.`

const ROUTER_TEMPLATE = `You are the dispatcher of Margin, an assistant on the user's Windows PC. Read the request and decide how it must be
answered. You never answer it yourself. Reply with exactly one word:

{{AGENT}}draw = the user asks for a drawing, diagram, chart, map or 3D model; or they want to understand how something works,
  is built, flows or is structured, and SEEING its parts, steps or relations explains it clearly better than a few
  sentences would.
text = everything else: facts, definitions, yes/no, numbers, dates, translations, rewording, summaries, opinions, advice,
  recommendations, small talk, short how-to steps, fixing an error, questions about what is on the screen, and
  "circle / highlight / point at / show me where X is" (those get marks on the real screen, not a drawing).

A drawing takes time and opens a window, so it must earn its place: if you hesitate between draw and text, choose text.
The request can be in any language. Judge the latest request; earlier ones are only context (for example "in 3D" or
"draw that" after an explanation is draw, "why?" is usually text).
Reply with the one word only.`

export function routerSystem(agentsAllowed: boolean): string {
  return ROUTER_TEMPLATE.replace('{{AGENT}}', agentsAllowed ? `${AGENT_LINE}\n` : '')
}

/** The router's answer, or null when it said something else. */
export function parseRoute(reply: string, agentsAllowed: boolean): Route | null {
  const word = reply.toLowerCase().match(/\b(agent|draw|text)\b/)?.[1] as Route | undefined
  if (!word) return null
  return word === 'agent' && !agentsAllowed ? 'text' : word
}

const DRAW_ASK = /\b(draw|sketch|diagram|flow ?chart|mind ?map|visuali[sz]e|illustrat\w*|infographic|2d|3d)\b/i
const MARK_ASK = /^\s*(circle|highlight|underline|point|mark|where)\b/i

/** The local guess, for when the router can't be reached: it draws only when a drawing is asked for by name. */
export function guessRoute(text: string, agentsAllowed: boolean): Route {
  if (agentsAllowed && looksLikeAgentCommand(text)) return 'agent'
  return DRAW_ASK.test(text) && !MARK_ASK.test(text) ? 'draw' : 'text'
}

export interface RouteRequest {
  stream: StreamFn
  key: string
  model: string
  question: string
  agentsAllowed: boolean
  /** Earlier questions in this conversation, oldest first, and whether each was answered with a sketch. */
  earlier?: { question: string; drawn: boolean }[]
  /** Names of attached files. */
  files?: string[]
  signal?: AbortSignal
  timeoutMs?: number
  onUsage?: (u: Usage) => void
}

export function routeMessages(r: Pick<RouteRequest, 'question' | 'agentsAllowed' | 'earlier' | 'files'>): ChatMessage[] {
  const lines = [
    ...(r.earlier ?? []).slice(-3).map((t) => `Earlier request: ${t.question} (answered ${t.drawn ? 'with a drawing' : 'in text'})`),
    ...(r.files?.length ? [`Attached files: ${r.files.join(', ')}`] : []),
    `Request: ${r.question}`
  ]
  return [
    { role: 'system', content: routerSystem(r.agentsAllowed) },
    { role: 'user', content: lines.join('\n') }
  ]
}

/** Decides what the answer needs: one tiny model call, with the local guess as the safety net. Never throws. */
export async function decideRoute(r: RouteRequest): Promise<Route> {
  const inner = new AbortController()
  const stop = (): void => inner.abort()
  if (r.signal?.aborted) stop()
  r.signal?.addEventListener('abort', stop)
  const timer = setTimeout(stop, r.timeoutMs ?? ROUTE_TIMEOUT_MS)
  let out = ''
  try {
    const stream = r.stream({ key: r.key, model: r.model, effort: 'none', maxTokens: 8, messages: routeMessages(r), signal: inner.signal })
    for await (const ev of stream) {
      if (ev.type === 'text') out += ev.delta
      else if (ev.type === 'usage') r.onUsage?.(ev.usage)
    }
  } catch {
    /* slow, offline or a bad key: the guess below decides, and the answer's own calls report the problem */
  } finally {
    clearTimeout(timer)
    r.signal?.removeEventListener('abort', stop)
  }
  return parseRoute(out, r.agentsAllowed) ?? guessRoute(r.question, r.agentsAllowed)
}
