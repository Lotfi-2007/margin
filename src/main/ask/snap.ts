import type { MarkOp } from '@shared/scene/types'

/** A word recognized on screen (0-1000 coordinates) with its line index. */
export interface OcrWord {
  t: string
  x: number
  y: number
  w: number
  h: number
  l: number
}

const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}=+\-*/<>%]/gu, '')

function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j]
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return d[b.length]
}

/** Finds the run of on-screen words that best matches `query` (exact first, then fuzzy) and returns its bounds. */
export function findWords(query: string, words: OcrWord[]): { x: number; y: number; w: number; h: number } | null {
  const q = norm(query)
  if (!q) return null
  const lines = new Map<number, OcrWord[]>()
  for (const w of words) lines.set(w.l, [...(lines.get(w.l) ?? []), w])
  let best: OcrWord[] | null = null
  let bestScore = 0.6
  for (const line of lines.values()) {
    for (let i = 0; i < line.length; i++) {
      let text = ''
      for (let j = i; j < line.length && j < i + 14; j++) {
        text += norm(line[j].t)
        if (text.length < q.length * 0.6) continue
        if (text.length > q.length * 1.6) break
        const score = text === q ? 1 : 1 - lev(text, q) / Math.max(text.length, q.length)
        if (score > bestScore) {
          bestScore = score
          best = line.slice(i, j + 1)
        }
      }
    }
  }
  if (!best) return null
  const x1 = Math.min(...best.map((w) => w.x)), y1 = Math.min(...best.map((w) => w.y))
  const x2 = Math.max(...best.map((w) => w.x + w.w)), y2 = Math.max(...best.map((w) => w.y + w.h))
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

export interface ElementRect {
  id: number
  x: number
  y: number
  w: number
  h: number
}

/** Words that say what kind of thing it is, not which one. */
const KIND = new Set('the a an this that of on in to for with and or at by button btn icon link field box tab menu item video page thumb thumbs up down first top bottom left right'.split(' '))
const nameWords = (s: string): string[] => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !KIND.has(w))
/** How far off a position read from a picture can be, 0-1000. */
const REACH = 70

/**
 * The button that is really meant by a position guessed from a picture: close by, and called that. Guesses are often
 * just beside the thing, which is how "like" ends up on Dislike. Null when nothing close by has such a name.
 */
export function namedNear<T extends ElementRect & { name?: string }>(target: string, at: { x: number; y: number }, elements: T[]): T | null {
  const want = nameWords(target)
  if (!want.length) return null
  let best: { e: T; score: number } | null = null
  for (const e of elements) {
    const dx = Math.max(e.x - at.x, 0, at.x - e.x - e.w)
    const dy = Math.max(e.y - at.y, 0, at.y - e.y - e.h)
    if (dx > REACH || dy > REACH) continue
    const has = new Set(nameWords(e.name ?? ''))
    const hits = want.filter((w) => has.has(w)).length
    if (!hits) continue
    // The right name counts first, the distance decides between two of them.
    const score = hits - (dx + dy) / (REACH * 4)
    if (!best || score > best.score) best = { e, score }
  }
  return best?.e ?? null
}

function iou(a: ElementRect | MarkOp, b: ElementRect): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const inter = ix * iy
  const union = a.w * a.h + b.w * b.h - inter
  return union > 0 ? inter / union : 0
}

/**
 * Makes screen marks land on real UI: a named element (`on=e12`) gives its exact bounds; otherwise a mark that
 * clearly overlaps one element (or a point-mark inside a small one) snaps to it. Coordinates are 0-1000.
 */
export function resolveMark(mark: MarkOp, elements: ElementRect[], words: OcrWord[] = []): MarkOp {
  const pick = (e: { x: number; y: number; w: number; h: number }): MarkOp => ({ ...mark, x: e.x, y: e.y, w: e.w, h: e.h })
  if (mark.find) {
    const hit = findWords(mark.find, words)
    if (hit) return pick(hit)
  }
  if (mark.target !== undefined) {
    const named = elements.find((e) => e.id === mark.target)
    if (named) return pick(named)
  }
  if (!elements.length) return mark

  const markArea = Math.max(1, mark.w * mark.h)
  const cx = mark.x + mark.w / 2
  const cy = mark.y + mark.h / 2
  // Ignore containers far bigger than what was marked (window, page, panel).
  const plausible = elements.filter((e) => e.w * e.h <= Math.max(markArea * 12, 6000))

  let best: ElementRect | null = null
  let bestScore = 0.3
  for (const e of plausible) {
    const s = iou(mark, e)
    if (s > bestScore) {
      best = e
      bestScore = s
    }
  }
  if (best) return pick(best)

  const tiny = mark.w * mark.h < 400
  if (tiny) {
    // A point-mark means "this thing here": the smallest element under it, if it isn't a whole region.
    const under = elements
      .filter((e) => e.w * e.h <= 50_000)
      .filter((e) => cx >= e.x && cx <= e.x + e.w && cy >= e.y && cy <= e.y + e.h)
      .sort((a, b) => a.w * a.h - b.w * b.h)[0]
    if (under) return pick(under)
  }
  return mark
}
