import { nativeImage, type NativeImage } from 'electron'
import { encodeForAi } from '../win/encode'
import type { MarkOp } from '@shared/scene/types'
import { parseLine } from '@shared/scene/parser'
import type { ChatMessage, ContentPart, StreamChatOptions } from '../ai/deepseek'
import type { StreamFn } from '../ai/budget'
import type { Capture } from '../win/capture'
import type { ScreenContext } from './context'
import { findWords, resolveMark } from './snap'
import { drawLabel, drawTags, findIconCandidates, sheetLayout, zoomRect, type Box } from './vision'
import { POINTER_SYSTEM, SHEET_SYSTEM, ZOOM_SYSTEM } from './prompts'

type NormBox = { x: number; y: number; w: number; h: number }

export interface PointerJob {
  stream: StreamFn
  base: Pick<StreamChatOptions, 'key' | 'model' | 'effort' | 'signal'>
  /** Wraps the pointer's main request (e.g. with a thinking budget). */
  wrap?: (stream: StreamFn, opts: StreamChatOptions) => AsyncGenerator<import('../ai/deepseek').StreamEvent>
  question: string
  prior: string
  shot: Capture
  ctx: ScreenContext
  /** Text describing what the user drew on screen while asking, if anything. */
  inkText?: string
  onMark: (mark: MarkOp) => void
  onUsage?: (u: import('../ai/deepseek').Usage) => void
  debug?: (msg: string) => void
}

export interface PreparedScreen {
  image: NativeImage
  width: number
  height: number
  /** Detected icons, normalized 0-1000; icon id N is icons[N-1]. */
  icons: NormBox[]
  taggedJpegBase64: string
  /** Every detected icon cut out, enlarged and labeled iN in a grid (null when there are none). */
  sheetJpegBase64: string | null
}

/** The tagged copy is uploaded smaller (as WebP) but no blurrier: its tiny tag numbers must stay readable. */
const TAGGED_QUALITY = 0.82

const BLUE: [number, number, number] = [30, 110, 235]
const ORANGE: [number, number, number] = [235, 110, 20]

/** Finds icons on the screenshot and builds the tagged copy the pointer chooses from. */
export function prepareScreen(shot: Capture, ctx: ScreenContext): PreparedScreen {
  const image = nativeImage.createFromBuffer(Buffer.from(shot.jpegBase64, 'base64'))
  const { width: W, height: H } = image.getSize()
  const toPx = (b: NormBox): Box => ({ x: (b.x * W) / 1000, y: (b.y * H) / 1000, w: (b.w * W) / 1000, h: (b.h * H) / 1000 })
  const toNorm = (b: Box): NormBox => ({
    x: Math.round((b.x / W) * 1000),
    y: Math.round((b.y / H) * 1000),
    w: Math.max(1, Math.round((b.w / W) * 1000)),
    h: Math.max(1, Math.round((b.h / H) * 1000))
  })
  const bitmap = new Uint8Array(image.toBitmap())
  const avoid = [...ctx.words.map(toPx), ...ctx.elements.map(toPx)]
  const icons = findIconCandidates(bitmap, W, H, avoid)
  // Tag UI elements that are control-sized (not whole windows or panels), and every detected icon.
  const elementTags = ctx.elements
    .filter((e) => e.w * e.h < 40_000 && e.w > 2 && e.h > 2)
    .map((e) => ({ box: toPx(e), text: `e${e.id}`, color: BLUE }))
  // Orange icon tags show just the number: a drawn "i" reads as "1" (i60 became i160).
  const iconTags = icons.map((b, i) => ({ box: b, text: `${i + 1}`, color: ORANGE }))
  const sheetJpegBase64 = buildSheet(image, W, H, icons)
  drawTags(bitmap, W, H, [...elementTags, ...iconTags])
  const tagged = nativeImage.createFromBitmap(Buffer.from(bitmap.buffer), { width: W, height: H })
  return { image, width: W, height: H, icons: icons.map(toNorm), taggedJpegBase64: tagged.toJPEG(82).toString('base64'), sheetJpegBase64 }
}

/**
 * A contact sheet: each detected icon cut out with a little margin, enlarged into its own labeled cell.
 * A 20-pixel icon in a busy screenshot is hard to recognize; the same icon alone and 3x bigger is easy.
 */
function buildSheet(image: NativeImage, W: number, H: number, icons: Box[]): string | null {
  if (!icons.length) return null
  const L = sheetLayout(icons.length)
  const px = new Uint8Array(L.width * L.height * 4).fill(255)
  const labelH = 20
  const inner = L.cell - labelH - 4
  icons.forEach((b, i) => {
    const col = i % L.cols, row = Math.floor(i / L.cols)
    const pad = Math.max(3, Math.round(Math.max(b.w, b.h) * 0.25))
    const x = Math.max(0, Math.floor(b.x - pad)), y = Math.max(0, Math.floor(b.y - pad))
    const cw = Math.min(W - x, Math.ceil(b.w + pad * 2)), ch = Math.min(H - y, Math.ceil(b.h + pad * 2))
    if (cw < 2 || ch < 2) return
    const k = inner / Math.max(cw, ch)
    const piece = image.crop({ x, y, width: cw, height: ch }).resize({ width: Math.max(1, Math.round(cw * k)), height: Math.max(1, Math.round(ch * k)), quality: 'best' })
    const { width: iw, height: ih } = piece.getSize()
    const src = piece.toBitmap()
    const ox = col * L.cell + Math.round((L.cell - iw) / 2)
    const oy = row * L.cell + labelH + Math.round((inner - ih) / 2)
    for (let yy = 0; yy < ih; yy++) {
      const from = yy * iw * 4
      const to = ((oy + yy) * L.width + ox) * 4
      px.set(src.subarray(from, from + iw * 4), to)
    }
    drawLabel(px, L.width, L.height, col * L.cell + 2, row * L.cell + 2, `${i + 1}`, ORANGE)
  })
  // Light grid lines between cells.
  for (let c = 1; c < L.cols; c++) for (let y = 0; y < L.height; y++) px.fill(210, (y * L.width + c * L.cell) * 4, (y * L.width + c * L.cell) * 4 + 3)
  for (let r = 1; r < L.rows; r++) px.fill(210, r * L.cell * L.width * 4, (r * L.cell + 1) * L.width * 4)
  return nativeImage.createFromBitmap(Buffer.from(px.buffer), { width: L.width, height: L.height }).toJPEG(88).toString('base64')
}

const area = (b: NormBox): number => b.w * b.h

function overlapRatio(a: NormBox, b: NormBox): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const inter = ix * iy
  return inter / Math.max(1, area(a) + area(b) - inter)
}

const KINDS = 'circle|box|underline|arrow|badge|note'

/**
 * Forgives the pointer's common slips so a good answer isn't thrown away: a missing "mark", a missing kind
 * ("mark on=i5"), or a bare point ("mark arrow 819 886") which becomes a small box to zoom in on.
 */
export function normalizeMarkLine(line: string): string {
  let l = line.trim().replace(/^[-*\d.)\s]+(?=(mark|circle|box|underline|arrow|badge|note)\b)/i, '')
  // Placeholders copied from the grammar: "KIND", ["label"], label="…".
  l = l.replace(/^mark\s+KIND\b/i, 'mark circle').replace(/\["([^"]*)"\]/g, '"$1"')
  const named = l.match(/\blabel="([^"]*)"/i)
  if (named) {
    const rest = l.replace(named[0], '').replace(/\s+/g, ' ').trim()
    // Keep it as the label unless there already is a standalone "label" (not part of key="…").
    l = /(^|\s)"[^"]*"/.test(rest) ? rest : `${rest} "${named[1]}"`
  }
  if (new RegExp(`^(${KINDS})\\b`, 'i').test(l)) l = `mark ${l}`
  if (/^mark\s+(on=|find=)/i.test(l)) l = l.replace(/^mark\s+/i, 'mark circle ')
  const point = l.match(new RegExp(`^mark\\s+(${KINDS})\\s+(-?\\d+(?:\\.\\d+)?)\\s+(-?\\d+(?:\\.\\d+)?)(?=\\s*$|\\s+"|\\s+\\w+=)(.*)$`, 'i'))
  if (point) {
    const x = Number(point[2]), y = Number(point[3])
    l = `mark ${point[1]} ${Math.round(x - 12)} ${Math.round(y - 12)} 24 24${point[4]}`
  }
  return l
}

/** Parses the zoom model's "box X Y W H" reply. */
export function parseZoomReply(text: string): NormBox | null {
  const m = text.match(/box\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)/i)
  if (!m) return null
  const [x, y, w, h] = m.slice(1).map(Number)
  if (w <= 0 || h <= 0) return null
  return { x, y, w, h }
}

/** Maps a box given in 0-1000 of a crop back to 0-1000 of the whole screenshot. */
export function cropToScreen(b: NormBox, crop: Box, W: number, H: number): NormBox {
  const px = { x: crop.x + (b.x / 1000) * crop.w, y: crop.y + (b.y / 1000) * crop.h, w: (b.w / 1000) * crop.w, h: (b.h / 1000) * crop.h }
  return { x: Math.round((px.x / W) * 1000), y: Math.round((px.y / H) * 1000), w: Math.max(1, Math.round((px.w / W) * 1000)), h: Math.max(1, Math.round((px.h / H) * 1000)) }
}

async function collectText(gen: AsyncGenerator<import('../ai/deepseek').StreamEvent>, onUsage?: PointerJob['onUsage']): Promise<string> {
  let out = ''
  for await (const ev of gen) {
    if (ev.type === 'text') out += ev.delta
    else if (ev.type === 'usage') onUsage?.(ev.usage)
  }
  return out
}

/**
 * Zooms into the area around a rough mark (or looks at the whole screen when `whole`) and asks for the exact box of
 * the thing there. Returns null when it isn't there.
 */
async function zoomIn(job: PointerJob, screen: PreparedScreen, mark: MarkOp, whole = false): Promise<NormBox | null> {
  const { width: W, height: H } = screen
  const rough: Box = { x: (mark.x * W) / 1000, y: (mark.y * H) / 1000, w: Math.max(4, (mark.w * W) / 1000), h: Math.max(4, (mark.h * H) / 1000) }
  const crop = whole ? { x: 0, y: 0, w: W, h: H } : zoomRect(rough, W, H)
  const k = Math.min(3, 900 / Math.max(crop.w, crop.h))
  const img = screen.image.crop({ x: crop.x, y: crop.y, width: crop.w, height: crop.h }).resize({ width: Math.round(crop.w * k), height: Math.round(crop.h * k), quality: 'best' })
  const what = mark.what ?? mark.text ?? job.question
  const messages: ChatMessage[] = [
    { role: 'system', content: ZOOM_SYSTEM },
    {
      role: 'user',
      content: [
        { type: 'text', text: `Find: ${what}\n(The user asked: ${job.question})` },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${img.toJPEG(88).toString('base64')}`, detail: 'high' } }
      ]
    }
  ]
  try {
    const reply = await collectText(job.stream({ ...job.base, effort: 'none', messages, maxTokens: 60 }), job.onUsage)
    job.debug?.(`zoom${whole ? ' (whole screen)' : ''} "${what}": ${reply.trim()}`)
    const b = parseZoomReply(reply)
    // A "box" covering most of the crop means it didn't really find it.
    if (!b || b.w * b.h > 600_000) return null
    return cropToScreen(b, crop, W, H)
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    return null
  }
}

/** Tight close-up of one box: is this the described thing? */
async function isThe(job: PointerJob, screen: PreparedScreen, box: NormBox, what: string): Promise<boolean> {
  const { width: W, height: H } = screen
  const bw = (box.w * W) / 1000, bh = (box.h * H) / 1000
  const pad = Math.max(14, Math.max(bw, bh) * 0.6)
  const x = Math.max(0, Math.round((box.x * W) / 1000 - pad)), y = Math.max(0, Math.round((box.y * H) / 1000 - pad))
  const cw = Math.min(W - x, Math.round(bw + pad * 2)), ch = Math.min(H - y, Math.round(bh + pad * 2))
  if (cw < 4 || ch < 4) return false
  const k = Math.min(6, 320 / Math.max(cw, ch))
  const img = screen.image.crop({ x, y, width: cw, height: ch }).resize({ width: Math.round(cw * k), height: Math.round(ch * k), quality: 'best' })
  const messages: ChatMessage[] = [
    { role: 'system', content: 'You check one close-up of a computer screen. Reply with exactly yes or no.' },
    {
      role: 'user',
      content: [
        { type: 'text', text: `Is the thing in the middle of this image: ${what}?` },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${img.toJPEG(90).toString('base64')}`, detail: 'high' } }
      ]
    }
  ]
  try {
    const reply = await collectText(job.stream({ ...job.base, effort: 'none', messages, maxTokens: 5 }), job.onUsage)
    job.debug?.(`is it "${what}"? ${reply.trim()}`)
    return /^\s*yes/i.test(reply)
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    return true
  }
}

/** Asks which contact-sheet cell shows the thing; returns its icon number. */
async function pickFromSheet(job: PointerJob, screen: PreparedScreen, what: string): Promise<number | null> {
  if (!screen.sheetJpegBase64) return null
  const messages: ChatMessage[] = [
    { role: 'system', content: SHEET_SYSTEM },
    {
      role: 'user',
      content: [
        { type: 'text', text: `Which cell shows: ${what}\n(The user asked: ${job.question})` },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${screen.sheetJpegBase64}`, detail: 'high' } }
      ]
    }
  ]
  try {
    const reply = await collectText(job.stream({ ...job.base, effort: 'none', messages, maxTokens: 20 }), job.onUsage)
    job.debug?.(`sheet "${what}": ${reply.trim()}`)
    const m = reply.match(/\bi?(\d+)\b/i)
    const n = m ? Number(m[1]) : NaN
    return Number.isInteger(n) && n >= 1 && n <= screen.icons.length ? n : null
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    return null
  }
}

/**
 * The pointer agent: decides whether to mark anything on the real screen and where, choosing by text, UI element
 * or detected-icon tag, and zooming in to refine anything it can only place by coordinates.
 * Returns the raw mark lines it wrote (for history).
 */
export async function runPointer(job: PointerJob): Promise<string> {
  const screen = prepareScreen(job.shot, job.ctx)
  const iconLines = screen.icons.map((b, i) => `i${i + 1} ${b.x} ${b.y} ${b.w} ${b.h}`)
  const text = [
    `USER QUESTION: ${job.question}`,
    job.prior,
    job.ctx.text,
    iconLines.length ? `Detected icons/buttons/pictures (orange tag N in images 2 and 3 = iN; id x y w h):\n${iconLines.join('\n')}` : '',
    job.inkText ?? '',
    `Point for exactly this request (or write none): ${job.question}`
  ]
    .filter(Boolean)
    .join('\n\n')
  const content: ContentPart[] = [{ type: 'text', text }]
  if (job.ctx.image) content.push({ type: 'text', text: 'Image 1: the screen.' }, job.ctx.image)
  content.push(
    { type: 'text', text: 'Image 2: the same screen with blue eN tags and orange number tags (orange N = iN).' },
    { type: 'image_url', image_url: { url: (await encodeForAi(nativeImage.createFromBuffer(Buffer.from(screen.taggedJpegBase64, 'base64')), { quality: TAGGED_QUALITY })).dataUrl, detail: 'high' } }
  )
  if (screen.sheetJpegBase64) {
    content.push(
      { type: 'text', text: 'Image 3: every detected icon cut out and enlarged, labeled with its number N (= iN). Use it to recognize icons.' },
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${screen.sheetJpegBase64}`, detail: 'high' } }
    )
  }
  const opts: StreamChatOptions = {
    ...job.base,
    messages: [
      { role: 'system', content: POINTER_SYSTEM },
      { role: 'user', content }
    ],
    maxTokens: job.base.effort === 'none' ? 600 : 8000
  }

  const resolveOne = async (m: MarkOp): Promise<MarkOp | null> => {
    const pick = (b: NormBox): MarkOp => ({ ...m, x: b.x, y: b.y, w: b.w, h: b.h })
    // Text: OCR gives the exact bounds already.
    if (m.find) {
      const hit = findWords(m.find, job.ctx.words)
      if (hit) return pick(hit)
    }
    // A tag or a rough box is only the first look: zoom in around it and find the exact thing there. At ~3x the
    // neighbors are easy to tell apart, so picking the icon next door gets corrected here.
    let first: NormBox | null = null
    if (m.icon !== undefined && screen.icons[m.icon - 1]) first = screen.icons[m.icon - 1]
    else if (m.target !== undefined) first = job.ctx.elements.find((e) => e.id === m.target) ?? null
    else if (m.w > 0 && m.h > 0) first = m
    if (!first) return null // named something that isn't there
    const what = m.what ?? m.text ?? job.question
    let refined = await zoomIn(job, screen, { ...m, ...first })
    if (refined && (m.icon !== undefined || m.target !== undefined)) {
      // A close-up may fix a mix-up with the icon next door, but must not wander off to something unrelated:
      // keep the tagged box unless the close-up agrees with it or lands on another detected icon.
      const near = (a: NormBox, b: NormBox): boolean =>
        Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2)) < Math.max(a.w, a.h, b.w, b.h) * 0.9
      const agrees = overlapRatio(refined, first) > 0.1 || near(refined, first)
      const onIcon = screen.icons.some((b) => overlapRatio(refined!, b) > 0.35)
      // They disagree: a tight close-up of the tagged thing settles it.
      if (!agrees && !onIcon && (await isThe(job, screen, first, what))) refined = first
    }
    if (!refined) {
      // Not where the first look said. Ask the contact sheet (every icon, enlarged) which one it is…
      const n = await pickFromSheet(job, screen, what)
      if (n) refined = await zoomIn(job, screen, { ...m, ...screen.icons[n - 1] })
      // …or look over the whole screen once more. Every candidate must be confirmed by a close-up look.
      if (!refined) {
        const found = await zoomIn(job, screen, m, true)
        if (found) refined = await zoomIn(job, screen, { ...m, ...found })
      }
    }
    if (!refined) {
      // UI elements are named by Windows, so a named pick is trusted; an icon or a guess that nothing confirms is
      // dropped rather than drawn in the wrong place.
      if (m.target !== undefined) return pick(first)
      return null
    }
    const box = refined
    // Snap a refined box onto a detected icon or UI element it clearly matches.
    const icon = screen.icons.find((b) => overlapRatio(box, b) > 0.35)
    if (icon) return pick(icon)
    return resolveMark(pick(box), job.ctx.elements, job.ctx.words)
  }

  let raw = ''
  let buf = ''
  const pending: Promise<void>[] = []
  const handleLine = (line: string): void => {
    const op = parseLine(normalizeMarkLine(line))
    if (op?.op !== 'mark') return
    pending.push(
      resolveOne(op).then((m) => {
        if (m) job.onMark(m)
      })
    )
  }
  const gen = job.wrap ? job.wrap(job.stream, opts) : job.stream(opts)
  for await (const ev of gen) {
    if (ev.type === 'text') {
      raw += ev.delta
      buf += ev.delta
      const parts = buf.split('\n')
      buf = parts.pop() ?? ''
      parts.forEach(handleLine)
    } else if (ev.type === 'usage') job.onUsage?.(ev.usage)
  }
  if (buf.trim()) handleLine(buf)
  await Promise.allSettled(pending)
  return raw
}
