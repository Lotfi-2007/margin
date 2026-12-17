/**
 * Decides whether what the microphone picked up while Margin is replying is the user cutting in. Flux already drops
 * sounds without words (coughs, typing, doors); this sorts out the words.
 */
export type Verdict = 'stop' | 'interrupt' | 'ignore' | 'wait'

export interface Heard {
  words: { word: string; confidence: number }[]
  /** What Margin has said aloud in this reply; '' when it is silent. */
  spoken: string
  /** Margin just asked the user something, so a short answer counts. */
  asked: boolean
  /** The user finished this turn. */
  final: boolean
}

export const MIN_WORDS = 2
export const MIN_CONFIDENCE = 0.6
const ECHO_WINDOW = 40
const ECHO_SHARE = 0.7

/** Give it up. */
const HALT = new Set(['stop', 'cancel', 'arrête', 'arrete', 'arrêtez', 'annule', 'para', 'halt', 'stopp', 'fermati', 'nevermind'])
/** Not like that, or not yet. After a question from Margin these are answers instead. */
const PAUSE = new Set(['wait', 'no', 'nope', 'attends', 'attendez', 'non', 'espera', 'warte', 'nein', 'aspetta'])
const HALT_PHRASES = ['shut up', 'be quiet', 'never mind', 'forget it']
const PAUSE_PHRASES = ['hold on', 'hang on']
const FILLERS = new Set(['mm', 'mmm', 'mhm', 'mmhmm', 'mmhm', 'hm', 'hmm', 'uh', 'um', 'umm', 'uhh', 'huh', 'uhhuh', 'ah', 'oh', 'eh', 'er', 'yeah', 'yep', 'yes', 'ok', 'okay', 'right', 'sure', 'cool', 'nice', 'wow', 'so', 'and', 'euh', 'ouais', 'oui', 'daccord', 'bon', 'ja', 'si', 'sí', 'vale'])

const clean = (w: string): string => w.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '')
const split = (t: string): string[] => t.split(/\s+/).map(clean).filter(Boolean)

/** Only "mm", "uh huh", "yeah okay"...: listening noises, not a request. */
export function isFiller(words: string[]): boolean {
  return words.flatMap(split).every((w) => FILLERS.has(w))
}

function startsWithStop(words: string[]): boolean {
  const rest = words.slice(words.findIndex((w) => !FILLERS.has(w)))
  if (!words.some((w) => !FILLERS.has(w))) return false
  return HALT.has(rest[0]) || PAUSE.has(rest[0]) || [...HALT_PHRASES, ...PAUSE_PHRASES].some((p) => rest.join(' ').startsWith(p))
}

const startsWithHalt = (words: string[]): boolean => {
  const rest = words.slice(Math.max(0, words.findIndex((w) => !FILLERS.has(w))))
  return HALT.has(rest[0]) || HALT_PHRASES.some((p) => rest.join(' ').startsWith(p))
}

const PADDING = new Set(['it', 'that', 'please', 'margin', 'now', 'a', 'second', 'sec', 'minute', 'moment', 'everything', 'the', 'task', 'tasks'])

/**
 * A bare "stop" or "wait", with nothing else to act on: 'halt' gives up, 'pause' holds still until the user says more.
 * Null for anything with content ("no, the other one"), which needs an answer.
 */
export function bareStop(text: string): 'halt' | 'pause' | null {
  const w = split(text)
  if (!startsWithStop(w)) return null
  const left = [...HALT_PHRASES, ...PAUSE_PHRASES].reduce((t, p) => t.replace(p, ' '), w.join(' '))
  if (!split(left).every((x) => HALT.has(x) || PAUSE.has(x) || FILLERS.has(x) || PADDING.has(x))) return null
  return w.some((x) => HALT.has(x)) || HALT_PHRASES.some((p) => w.join(' ').includes(p)) ? 'halt' : 'pause'
}

/** Margin's own voice coming back through the microphone: the words appear, in order, in what it just said. */
function isEcho(words: string[], spoken: string): boolean {
  if (words.length < 3) return false
  const said = split(spoken).slice(-ECHO_WINDOW)
  let at = 0
  let hits = 0
  for (const w of words) {
    const i = said.indexOf(w, at)
    if (i === -1) continue
    hits++
    at = i + 1
  }
  return hits / words.length >= ECHO_SHARE
}

export function judge(h: Heard): Verdict {
  const words = h.words.flatMap((w) => split(w.word))
  const unsure: Verdict = h.final ? 'ignore' : 'wait'
  if (!words.length) return unsure
  const confidence = h.words.reduce((s, w) => s + w.confidence, 0) / h.words.length
  if (isEcho(words, h.spoken)) return 'ignore'
  // The first words of an echo: one or two that Margin just said next to each other. Wait for more before deciding.
  if (words.length === 2 && ` ${split(h.spoken).slice(-ECHO_WINDOW).join(' ')} `.includes(` ${words.join(' ')} `) && !startsWithStop(words)) return unsure
  // Margin asked something: "no" is the answer, not an order to stop.
  const answers = h.asked && !startsWithHalt(words)
  if (answers && h.final && confidence >= MIN_CONFIDENCE) return 'interrupt'
  if (startsWithStop(words) && confidence >= MIN_CONFIDENCE) {
    // "Press stop to finish" can come back as a lone "stop": wait for more before believing it.
    if (words.length < 3 && words.every((w) => split(h.spoken).slice(-12).includes(w))) return h.final ? 'stop' : 'wait'
    return answers ? 'wait' : 'stop'
  }
  if (isFiller(words)) return unsure
  if (confidence < MIN_CONFIDENCE) return unsure
  if (words.length >= MIN_WORDS || h.final) return 'interrupt'
  return 'wait'
}
