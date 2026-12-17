import type { OcrWord } from '../ask/snap'

/** Words that are often capitalized on a screen and that the speech model hears well by itself. */
const COMMON = new Set(
  `a about accept account actions active activity add added after again agree all also always an and another any app apply apps archive are as ask at attach auto back be been before best better between block book bookmarks both bottom browse build but button buy by call calls can cancel card case change changes channel channels chat chats check choose city clear click clip close code color come comment comments community company complete connect contact contacts contents continue control copy could create current customize cut daily dark data date day days default delete description desktop details developer did dislike display do document documents done don down download downloads draft drive drop each edit email emoji empty end enter error even ever every everything example exit explore export extensions false favorites features feed feedback few file files fill filter find first folder folders follow followers following font for format forward free friends from full game games general get go going good got great group groups guide had has have he hello help her here hi hidden hide high him his history home hot hour hours how i icon if image images import in inbox info insert install into is it item items its join just keep key keyboard know language large last later latest layout learn left less library light like likes link links list little live load loading local location log login long look looking low made mail main make manage many map mark maximize may me media medium member members menu message messages microphone minimize minutes mode monday month more most move movies music mute my name navigate need network never new news next no none normal not note notes notifications now number of off official ok old on once one online only open options or order other our out over page pages paid paste pause people photo photos pin pinned play playlist please popular post posts premium preview previous price pricing print privacy private profile project projects properties public quick read ready recent recommended redo refresh related reload remove rename repeat replace reply report reset restore results resume right run same saturday save saved screen scroll search second section security see seen select send sent settings share shared she shop shorts show sidebar sign simple since site size skip small so some sort sound source space start started status stay still stop stories store style subscribe subscribed subscriptions such sunday support switch system tab table take tell terminal terms test text than thank thanks that the their them then there these they thing things think this three through thursday time title to today toggle tomorrow too tool tools top total translate trash trending true try tuesday turn two type under undo unread until up update updated updates upload us use used user users using verified version very video videos view views volume wait want was watch watched way we web website wednesday week welcome well went were what when where which while who why wild will window windows with without word work world would write year years yes yesterday you your zoom
  january february march april june july august september october november december friday mon tue wed thu fri sat sun jan feb mar apr jun jul aug sep oct nov dec am pm`
    .split(/\s+/)
)
const MAX_TERMS = 60
const MAX_CHARS = 800

/** A word someone could say as a name: letters only, not too short or long, capitalized somewhere. */
const NAME = /^(?=.{3,20}$)\p{Lu}[\p{L}'’-]*$|^(?=.{3,20}$)\p{Ll}+\p{Lu}[\p{L}]*$/u
const tidy = (w: string): string => w.replace(/^[^\p{L}\p{N}@+/\\:]+|[^\p{L}\p{N}]+$/gu, '')
const isName = (w: string): boolean => NAME.test(w) && !/^\p{Lu}+$/u.test(w) && !COMMON.has(w.toLowerCase())
const capital = (w: string): boolean => /^\p{Lu}[\p{L}'’-]*$/u.test(w) && !/^\p{Lu}{2,}$/u.test(w)

export interface HintSource {
  /** The window in front. */
  title: string
  /** Names of buttons, chats, tabs. */
  elements: string[]
  /** Text read from the screen. */
  words: OcrWord[]
}

/**
 * The names the user may well say, taken from their screen, so "open Yacine" is not heard as "open yes seen". Speech
 * recognition knows ordinary words; what it can't know is how the people, channels and projects of this user are called.
 * Only words that look like names are used: no addresses, numbers, or whole sentences.
 */
export function hintTerms(s: HintSource): string[] {
  const lines = new Map<number, string[]>()
  for (const w of s.words) lines.set(w.l, [...(lines.get(w.l) ?? []), w.t])
  const found = new Map<string, { term: string; score: number }>()
  const add = (term: string, score: number): void => {
    const k = term.toLowerCase()
    const had = found.get(k)
    if (!had) found.set(k, { term, score })
    else had.score += score
  }
  const read = (text: string[], weight: number): void => {
    const words = text.map(tidy)
    let run: string[] = []
    const flush = (): void => {
      // "Karim Bouzid", "Visual Studio Code" go together. Longer runs are headlines, whose words only count one by one.
      if (run.some(isName)) {
        if (run.length > 1 && run.length <= 3) add(run.join(' '), weight + 1)
        else run.filter(isName).forEach((w) => add(w, weight + (/\p{Ll}\p{Lu}/u.test(w) ? 1 : 0)))
      }
      run = []
    }
    words.forEach((w, i) => {
      if (w && (capital(w) || isName(w))) run.push(w)
      else flush()
      // Punctuation ends a name too: "Yacine, Amine".
      if (/[^\p{L}\p{N}'’)]$/u.test(text[i])) flush()
    })
    flush()
  }
  read(s.title.split(/\s+/), 4)
  for (const e of s.elements) read(e.split(/\s+/), 2)
  // A line of a few words is an entry in a list: a chat, a folder, a channel.
  for (const l of lines.values()) read(l, l.length <= 4 ? 2 : 1)
  const out: string[] = []
  let chars = 0
  for (const { term } of [...found.values()].sort((a, b) => b.score - a.score)) {
    if (out.length >= MAX_TERMS - 1 || chars + term.length > MAX_CHARS) break
    out.push(term)
    chars += term.length
  }
  return out.includes('Margin') ? out : [...out, 'Margin']
}

/** Names from a moment ago stay on the list while there is room (Deepgram takes 100, or 500 tokens): people talk about what they just saw. */
export function withRecent(now: string[], before: string[]): string[] {
  const have = new Set(now.map((t) => t.toLowerCase()))
  const out = [...now]
  let chars = now.join('').length
  for (const t of before) {
    if (have.has(t.toLowerCase())) continue
    if (out.length >= 90 || chars + t.length > 1000) break
    have.add(t.toLowerCase())
    out.push(t)
    chars += t.length
  }
  return out
}

/** How a name sounds, roughly: its consonants, with letters that sound alike made the same. "Yasin" and "Yacine" are both "ysn". */
function sound(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/kh|ck|q/g, 'k')
    .replace(/ph/g, 'f')
    .replace(/dj|g(?=[eiy])/g, 'j')
    .replace(/c(?=[eiy])|z/g, 's')
    .replace(/c/g, 'k')
    .replace(/ou|w/g, 'u')
    .replace(/(?!^)[aeiouy]/g, '')
    .replace(/^[aeiou]/, 'a')
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1')
}

/** For each name that was heard but is not on the screen, the ones there that sound like it. */
export function soundsLike(said: string, names: string[]): [string, string[]][] {
  const known = new Set(names.flatMap((n) => n.toLowerCase().split(/\s+/)))
  const heard = said.split(/\s+/).map(tidy).filter((w) => /^\p{Lu}\p{L}{2,}$/u.test(w) && !COMMON.has(w.toLowerCase()) && !known.has(w.toLowerCase()))
  return [...new Set(heard)].flatMap((w): [string, string[]][] => {
    const s = sound(w)
    const like = s.length < 2 ? [] : names.filter((n) => n.split(/\s+/).some((p) => p.length > 2 && sound(p) === s))
    return like.length ? [[w, like.slice(0, 3)]] : []
  })
}
