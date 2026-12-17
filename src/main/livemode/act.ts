import type { ToolDef } from '../ai/deepseek'

/** One thing Margin did, or is about to do, in a live turn: the tool the live AI called, and how. */
export interface LiveAction {
  tool: string
  args: Record<string, unknown>
}

const EFFECT = {
  type: 'string',
  enum: ['navigate', 'input', 'submit', 'confirm', 'send', 'purchase'],
  description:
    'Honest effect: navigate (harmless and easily undone: open, select, go to, search, like, react with an emoji, play, switch something on a page), input (a field), submit (hands in a form), confirm (OK/Yes in a dialog), send (sends or publishes a message, post or comment), purchase.'
}
const WHERE = {
  on: { type: 'string', description: 'Element id from the list, e.g. "e12" (best).' },
  find: { type: 'string', description: 'Or the exact words on it.' },
  x: { type: 'number', description: 'Or its middle, 0-1000.' },
  y: { type: 'number' }
}
const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDef => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } })

/** What the live AI does with its own hands, at once, instead of handing it to an agent that would have to look and think again. */
export const ACT_TOOLS: ToolDef[] = [
  tool('click', 'Click something you can see. Always say where: on; or find, with words written on it (best for messages, names in a list and links); or x and y.', { ...WHERE, target: { type: 'string', description: 'What it is, in a few words.' }, kind: { type: 'string', enum: ['click', 'double', 'right'] }, effect: EFFECT }, ['target', 'effect']),
  tool('type', 'Type text, into a field if you say which.', { text: { type: 'string' }, ...WHERE, target: { type: 'string', description: 'The field, in a few words.' }, replace: { type: 'boolean', description: 'Replace what is in the field.' }, enter: { type: 'boolean', description: 'Press Enter after it.' }, effect: { ...EFFECT, description: `What Enter does. ${EFFECT.description}` } }, ['text']),
  tool('keys', 'Press a key or shortcut, e.g. "ctrl+t", "alt+left", "f11".', { combo: { type: 'string' }, effect: EFFECT }, ['combo', 'effect']),
  tool('scroll', 'Scroll the page.', { dy: { type: 'number', description: 'Notches; positive is down. 5 is most of a screen.' } }, ['dy']),
  tool('window', 'Change the size of a window: only when they ask to maximize, minimize or restore it. To bring an app up, use open.', { action: { type: 'string', enum: ['maximize', 'minimize', 'restore'] }, name: { type: 'string', description: 'Its title or app; leave out for the one in front.' } }, ['action']),
  tool('tab', 'Close or show a browser tab by its name. Use this for every tab that is not the one in front.', { action: { type: 'string', enum: ['close', 'show'] }, name: { type: 'string', description: 'Words from its title, e.g. "Discord" or "New Tab".' }, all: { type: 'boolean', description: 'Close every tab of that name; otherwise one.' } }, ['action', 'name']),
  tool('media', 'Control the music or video that is playing.', { action: { type: 'string', enum: ['play', 'pause', 'next', 'prev'] } }, ['action'])
]
const ACTS = new Set(ACT_TOOLS.map((t) => t.function.name))
export const isAct = (name: string): boolean => ACTS.has(name)

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The same thing as calls of the agent's own tools, so it goes through the same safety rules and approvals. */
export function agentCalls({ tool, args: a }: LiveAction): { name: string; args: Record<string, unknown> }[] {
  const where = Object.fromEntries(Object.keys(WHERE).filter((k) => a[k] !== undefined && a[k] !== null && a[k] !== '').map((k) => [k, a[k]]))
  const effect = text(a.effect) || 'submit'
  switch (tool) {
    case 'click':
      if (!where.on && !where.find && !(Number.isFinite(where.x) && Number.isFinite(where.y))) return []
      return [{ name: 'mouse', args: { action: a.kind === 'double' || a.kind === 'right' ? a.kind : 'click', ...where, ...(text(a.target) ? { target: text(a.target) } : {}), effect } }]
    case 'type':
      if (typeof a.text !== 'string' || !a.text) return []
      return [
        { name: 'type_text', args: { text: a.text, ...where, ...(text(a.target) ? { target: text(a.target) } : {}), ...(a.replace === true ? { replace: true } : {}), effect: 'input' } },
        ...(a.enter === true ? [{ name: 'press_keys', args: { combo: 'enter', effect, ...(text(a.target) ? { target: text(a.target) } : {}), text: a.text } }] : [])
      ]
    case 'keys':
      return text(a.combo) ? [{ name: 'press_keys', args: { combo: text(a.combo), effect } }] : []
    case 'scroll': {
      const dy = Math.round(Number(a.dy ?? NaN))
      return dy ? [{ name: 'mouse', args: { action: 'scroll', dy, x: 500, y: 500, effect: 'navigate' } }] : []
    }
    case 'window':
      return ['maximize', 'minimize', 'restore'].includes(text(a.action)) ? [{ name: 'window', args: { action: text(a.action), ...(text(a.name) ? { title: text(a.name) } : {}) } }] : []
    case 'tab':
      return text(a.name) && (a.action === 'close' || a.action === 'show') ? [{ name: 'tab', args: { action: a.action, title: text(a.name), ...(a.all === true ? { all: true } : {}) } }] : []
    case 'media':
      return ['play', 'pause', 'next', 'prev'].includes(text(a.action)) ? [{ name: 'media_control', args: { action: text(a.action) } }] : []
    case 'open':
      return text(a.target) ? [{ name: 'open', args: { target: text(a.target), ...(a.new_window === true ? { new_window: true } : {}) } }] : []
    default:
      return []
  }
}

/** "Yo, can you please": what people say before what they want. */
export const LEAD = '\\W*(?:(?:ok(?:ay)?|hey|yo|hi|alright|margin|please|now|and|then|so|um+|uh+|can you|could you|will you|would you|just|go ahead and|i want you to)\\W+)*'
const TAIL = '(?:\\W+(?:for me|please|now|real quick|margin|thanks|thank you))*\\W*$'
const WINDOW = new RegExp(`^${LEAD}(maximi[sz]e|minimi[sz]e)\\s+(.+?)${TAIL}`, 'i')
const SCROLL = new RegExp(`^${LEAD}scroll\\s+(up|down)(?:\\s+(a (?:little )?bit|a little|some more|more|a lot))?${TAIL}`, 'i')
const MEDIA = new RegExp(`^${LEAD}(?:(pause|resume|unpause)\\s+(?:it|(?:the|this|my)\\s+(?:video|music|song|track|movie))|(next|previous)\\s+(?:song|track)|skip\\s+(?:this|the)\\s+(?:song|track))${TAIL}`, 'i')
const THIS_WINDOW = /^(?:it|this|that|(?:the|this|that|my|current|the current)\s+(?:window|app|screen|page|browser))$/i

/**
 * The few commands that mean the same thing whatever is on the screen. They are done straight away, with no AI in
 * between, so they take no noticeable time. Only whole sentences count: anything more is left to the AI.
 */
export function reflex(said: string): LiveAction | null {
  const s = SCROLL.exec(said)
  if (s) {
    const size = /lot/.test(s[2] ?? '') ? 12 : /bit|little/.test(s[2] ?? '') ? 3 : 5
    return { tool: 'scroll', args: { dy: s[1].toLowerCase() === 'up' ? -size : size } }
  }
  const m = MEDIA.exec(said)
  if (m) return { tool: 'media', args: { action: m[1] ? (m[1].toLowerCase() === 'pause' ? 'pause' : 'play') : m[2]?.toLowerCase() === 'previous' ? 'prev' : 'next' } }
  const w = WINDOW.exec(said)
  if (!w) return null
  const action = w[1].toLowerCase().startsWith('max') ? 'maximize' : 'minimize'
  if (THIS_WINDOW.test(w[2])) return { tool: 'window', args: { action } }
  // "the brave window", or just "spotify". Not "the number of words".
  const name = /^(?:the\s+|my\s+)?([\p{L}\p{N}.+-]+(?:\s+[\p{L}\p{N}.+-]+){0,2})\s+(?:window|app)$/iu.exec(w[2])?.[1] ?? /^(?!(?:the|my|your|this|that|these|all|every\w*)\b)[\p{L}\p{N}.+-]+$/iu.exec(w[2])?.[0]
  return name ? { tool: 'window', args: { action, name } } : null
}

const PAGE = '(?:\\s+to\\s+(?:the\\s+)?(?:last|previous)\\s+page|\\s+(?:a|one)\\s+page)?'
const BROWSER: [RegExp, string][] = (
  [
    [`go\\s+back${PAGE}`, 'alt+left'],
    [`go\\s+forward${PAGE}`, 'alt+right'],
    ['(?:open\\s+)?(?:a\\s+)?new\\s+tab', 'ctrl+t'],
    ['close\\s+(?:this|the|that|the\\s+current)\\s+tab', 'ctrl+w'],
    ['reopen\\s+(?:this|the|that|the\\s+(?:last|closed))\\s+tab', 'ctrl+shift+t'],
    ['(?:refresh|reload)(?:\\s+(?:it|(?:this|the)\\s+(?:page|tab|site)))?', 'f5'],
    ['(?:go\\s+to\\s+the\\s+)?next\\s+tab', 'ctrl+tab'],
    ['(?:go\\s+to\\s+the\\s+)?previous\\s+tab', 'ctrl+shift+tab']
  ] as [string, string][]
).map(([re, combo]) => [new RegExp(`^${LEAD}${re}${TAIL}`, 'i'), combo])

/** The same, for a browser in front: every browser has these shortcuts. */
export function browserReflex(said: string): LiveAction | null {
  const hit = BROWSER.find(([re]) => re.test(said))
  return hit ? { tool: 'keys', args: { combo: hit[1], effect: 'navigate' } } : null
}

const BROWSER_FIRST = /\b(?:open|launch|start|go to)\s+(?:up\s+)?(?:the\s+|my\s+)?(?:brave|chrome|google chrome|edge|firefox|browser)(?:\s+browser)?(?:\s+app)?[\s,.]*(?:and(?:\s+then)?|then)?\s+(?=(?:go|open|navigate|take)\b)/i

const SITES: Record<string, string> = {
  youtube: 'www.youtube.com', google: 'www.google.com', gmail: 'mail.google.com', github: 'github.com', reddit: 'www.reddit.com', wikipedia: 'www.wikipedia.org',
  chatgpt: 'chatgpt.com', netflix: 'www.netflix.com', instagram: 'www.instagram.com', facebook: 'www.facebook.com', twitter: 'x.com', linkedin: 'www.linkedin.com'
}
const OPEN = new RegExp(`^${LEAD}(open|launch|start|go (?:in)?to)\\s+(?:the\\s+)?([\\p{L}\\p{N}.+-]+(?:\\s+[\\p{L}\\p{N}.+-]+){0,3}?)(?:\\s+(?:app|website))?${TAIL}`, 'iu')

/** "Open brave", "go to youtube": a name on its own. Whether it is an app that is installed is for the caller to check. */
export function openReflex(said: string): string | null {
  const inBrowser = BROWSER_FIRST.test(said)
  const m = OPEN.exec(inBrowser ? said.replace(BROWSER_FIRST, ' ') : said)
  if (!m) return null
  const name = m[2].replace(/[.]+$/, '')
  if (inBrowser && /^discord$/i.test(name)) return 'https://discord.com/app'
  const site = SITES[name.toLowerCase().replace(/ /g, '')]
  if (site) return `https://${site}`
  if (/^[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|ai)$/i.test(name)) return name
  if (inBrowser || m[1].toLowerCase().startsWith('go') || /\b(it|this|that|these|a|an|my|new|another|and|in|on|with|first|second|last|next)\b/i.test(name)) return null
  return name
}

export const VERB = new RegExp(`^${LEAD}(?:click|double[- ]?click|right[- ]?click|press|tap|hit|type|write|put|enter|paste|scroll|drag|select|choose|pick|check|uncheck|fill|go|open|close|search|find|play|pause|mute|unmute|like|subscribe|send|post|save|add|drop|switch|maximi[sz]e|minimi[sz]e|remove|delete|clear|get|take|leave|exit|turn|move|copy|rename|tell(?! me)|reply|answer|call|undo|refresh|reload|zoom|skip|stop|react)\\b`, 'i')

/** Words that say nothing about what is wanted. */
const PADDING = new Set(
  'a an the this that these those it its he his him her she them they their me my mine you your i we us our to in into on onto at of for from with by up down out off over and or but so if then now just also please can could would will should do does did not no yes yeah yo hey ok okay alright um uh like well look see let lets here there one ones again right some more thing page tab window button icon go get give drop put make open close show click press tap hit select choose find want need know mean back is are was be been being have has had video screen okay'.split(' ')
)
const content = (s: string): string[] => (s.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !PADDING.has(w))
const FALSE_START = new RegExp(`^${LEAD}(?:go|open|click|get)(?:\\s+(?:in|on|to|into|the|a))*\\W*$`, 'i')
const stem = (w: string): string => w.slice(0, Math.max(4, w.length - 2))

/** How many things a sentence asks for: "go to the comments and write hello" is two. Never less than one. */
export function parts(said: string): number {
  const all = said.split(/[.,;!?]+|\b(?:and|then)\b/i).filter((p) => VERB.test(p.trim()))
  // People say things twice: "click on that comment, come on, click on that comment".
  // "Go in... go to Ahem": a false start asks for nothing.
  const meant = all.filter((p) => !FALSE_START.test(p))
  const pieces = [...new Set(meant.map((p) => content(p).slice(0, 2).join(' ') || p.trim().toLowerCase()))]
  // "The play and pause button" names one thing.
  return Math.max(1, /\bplay and pause\b/i.test(said) ? pieces.length - 1 : pieces.length)
}

const PLACE = /\b(?:(?:go|get|head|navigate|switch)\s+(?:back\s+)?(?:in)?to|take\s+me\s+to|open(?:\s+up)?|search(?:\s+for)?)\s+(?!(?:the\s+|a\s+|an\s+|my\s+|this\s+)?(?:very\s+)?(?:top|bottom|end|start|beginning|next|previous|last|first|new\s+(?:tab|window|page))\b)\S/i
/** These change what is in front, but lead nowhere by themselves. */
const NOWHERE = new Set(['keys', 'scroll', 'window', 'media'])

/**
 * Whether more was asked for than these actions do. The live AI often plans only the first step ("go into YouTube, new
 * page": it opens an empty tab) and says it did everything; then someone has to look and do the rest.
 */
export function unfinished(said: string, actions: LiveAction[]): boolean {
  const calls = actions.flatMap(agentCalls)
  // Opening a website opens the browser.
  const web = actions.some((a) => a.tool === 'open' && /^https?:/i.test(text(a.args.target)))
  if (parts(web ? said.replace(BROWSER_FIRST, ' ') : said) > calls.length) return true
  // After the first click of several, the others may not be where they were.
  if (actions.filter((a) => a.tool === 'click').length > 1) return true
  const last = actions.at(-1)
  // Steps on the way: a menu that was opened, a menu that was closed, a search field that was clicked.
  if (last?.tool === 'click' && last.args.kind === 'right' && !/\b(right[- ]?click|menu)\b/i.test(said)) return true
  if (last?.tool === 'keys' && /^esc(ape)?$/i.test(text(last.args.combo)) && !/\b(esc(ape)?|close|cancel|exit|leave|quit|out|dismiss|hide)\b/i.test(said)) return true
  if (last?.tool === 'click' && /\b(search|field|box|bar|menu|input)\b/i.test(text(last.args.target)) && !/\b(search|field|box|bar|menu|input|click|focus)\b/i.test(said)) return true
  // One click, and most of what was asked has nothing to do with it: "react with a crying emoji".
  if (last?.tool === 'click' && actions.length === 1 && text(last.args.target) && !/\bclick\b/i.test(said)) {
    const about = content(`${text(last.args.target)} ${text(last.args.find)}`).map(stem)
    if (new Set(content(said).filter((w) => !about.some((t) => t === stem(w))).map(stem)).size > 2) return true
  }
  if (/\b(both|all|each|every)\b/i.test(said) && calls.length < 2 && actions.every((a) => a.tool === 'click' || a.tool === 'keys')) return true
  if (actions.some((a) => /^ms-settings:/i.test(String(a.args.target ?? '')))) return !/\b(settings?|open|show)\b/i.test(said)
  return PLACE.test(said) && actions.every((a) => NOWHERE.has(a.tool))
}

const CLOSING = /\b(close|remove|delete|dismiss|x button)\b/i

/** The agent's calls for what was decided, ready to be done one after the other. Null when one of them says too little. */
export function steps(actions: LiveAction[], elements: { id: number; x: number; y: number }[]): { name: string; args: Record<string, unknown> }[] | null {
  const each = actions.map(agentCalls)
  if (each.some((c) => !c.length)) return null
  const calls = each.flat()
  const closes = (c: (typeof calls)[number] | undefined): boolean => c?.name === 'mouse' && CLOSING.test(String(c.args.target ?? ''))
  const at = (c: (typeof calls)[number], k: 'x' | 'y'): number => Number(elements.find((e) => `e${e.id}` === String(c.args.on ?? '').toLowerCase())?.[k] ?? c.args[k] ?? 0)
  for (let i = 0; i < calls.length; i++) {
    let end = i
    while (closes(calls[end])) end++
    // Closing a tab moves those to its right: starting at the right, the others stay where they are.
    if (end - i > 1) calls.splice(i, end - i, ...calls.slice(i, end).sort((a, b) => at(b, 'x') - at(a, 'x') || at(b, 'y') - at(a, 'y')))
    i = Math.max(i, end - 1)
  }
  return calls
}
