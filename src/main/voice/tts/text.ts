/** Text handling for Supertonic 3: speech-friendly cleanup, language tags, sentence splitting for streaming. */

export const TTS_LANGS = [
  'en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt',
  'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'
] as const
export type TtsLang = (typeof TTS_LANGS)[number]

/** Picks the language from the writing system, falling back to the user's language (or English). */
export function detectLang(text: string, fallback: string): TtsLang {
  if (/[؀-ۿ]/.test(text)) return 'ar'
  if (/[぀-ヿ]/.test(text)) return 'ja'
  if (/[가-힯ᄀ-ᇿ]/.test(text)) return 'ko'
  if (/[Ͱ-Ͽ]/.test(text)) return 'el'
  if (/[ऀ-ॿ]/.test(text)) return 'hi'
  if (/[Ѐ-ӿ]/.test(text)) return /[іїєґ]/i.test(text) ? 'uk' : 'ru'
  const base = fallback.slice(0, 2).toLowerCase()
  return (TTS_LANGS as readonly string[]).includes(base) && !['ar', 'ja', 'ko', 'el', 'hi', 'ru', 'uk', 'bg'].includes(base) ? (base as TtsLang) : 'en'
}

/** Turns a written answer into something pleasant to hear: no markdown, links, code or list markers. */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/^\s*(\d+)[.)]\s+/gm, '$1. ')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[*_#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The model's own preprocessing (from Supertone's reference): normalize, simplify symbols, end with punctuation. */
export function preprocessForModel(text: string, lang: TtsLang): string {
  let t = text.normalize('NFKD')
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu, '')
  const swaps: Record<string, string> = {
    '–': '-', '‑': '-', '—': '-', '_': ' ', '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'",
    '`': "'", '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' '
  }
  for (const [k, v] of Object.entries(swaps)) t = t.split(k).join(v)
  t = t.replace(/[♥☆♡©\\]/g, '')
  t = t.split('@').join(' at ').split('e.g.,').join('for example, ').split('i.e.,').join('that is, ')
  t = t.replace(/ ([,.!?;:'])/g, '$1')
  t = t.replace(/"{2,}/g, '"').replace(/'{2,}/g, "'")
  t = t.replace(/\s+/g, ' ').trim()
  if (!/[.!?;:,'")\]}…。」』】〉》›»]$/.test(t)) t += '.'
  return `<${lang}>${t}</${lang}>`
}

const ABBREV = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|Inc|Ltd|Co|Corp|e\.g|i\.e)|\b[A-Z])\.$/

/**
 * Collects streamed text and hands back complete sentences as soon as they end, so speech can start while the
 * answer is still being written. Short sentences are merged so each spoken piece sounds natural.
 */
export class SentenceSplitter {
  private buf = ''

  constructor(private readonly minChars = 24, private readonly maxChars = 260) {}

  push(delta: string): string[] {
    this.buf += delta
    const out: string[] = []
    for (;;) {
      const cut = this.findCut()
      if (cut < 0) break
      out.push(this.buf.slice(0, cut).trim())
      this.buf = this.buf.slice(cut)
    }
    return out.filter(Boolean)
  }

  /** Whatever is left when the answer is done. */
  end(): string[] {
    const rest = this.buf.trim()
    this.buf = ''
    return rest ? [rest] : []
  }

  private findCut(): number {
    const b = this.buf
    const re = /([.!?…。！？]+["')\]]*)(\s+)|\n+/g
    let m: RegExpExecArray | null
    while ((m = re.exec(b))) {
      const piece = b.slice(0, m.index + (m[1]?.length ?? 0))
      if (m[1] && ABBREV.test(piece)) continue
      // A short sentence waits to be merged with the next one (or for the end of the answer).
      if (piece.trim().length < this.minChars && !m[0].startsWith('\n')) continue
      return m.index + m[0].length
    }
    // Very long run-on sentence: break at a comma or space so speech doesn't wait forever.
    if (b.length > this.maxChars) {
      const at = Math.max(b.lastIndexOf(', ', this.maxChars), b.lastIndexOf(' ', this.maxChars))
      return at > 0 ? at + 1 : this.maxChars
    }
    return -1
  }
}
