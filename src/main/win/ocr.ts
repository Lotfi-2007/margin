import type { Display } from 'electron'
import type { OcrWord } from '../ask/snap'
import { physicalRectToNorm } from './coords'
import { ocrServer } from './ocrServer'

/**
 * Reads the text on a display with Windows' built-in OCR (resources/ocr.ps1).
 * Returns words in 0-1000 coordinates for that display; empty on any failure.
 */
export async function runOcr(display: Display, scriptPath: string): Promise<OcrWord[]> {
  const s = display.scaleFactor
  const px = (n: number): number => Math.round(n * s)
  const json = await ocrServer(scriptPath).read(px(display.bounds.x), px(display.bounds.y), px(display.bounds.width), px(display.bounds.height))
  if (!json) return []
  try {
    const words = (JSON.parse(json).words ?? []) as OcrWord[]
    return words.map((w) => ({ ...physicalRectToNorm(display, w), t: w.t, l: w.l })).filter((w) => w.w > 0 && w.h > 0)
  } catch {
    return []
  }
}

/** Groups words into lines for the prompt: `t<line> "text" x y w h`. */
export function ocrLines(words: OcrWord[], max = 140): string[] {
  const lines = new Map<number, OcrWord[]>()
  for (const w of words) lines.set(w.l, [...(lines.get(w.l) ?? []), w])
  const out: string[] = []
  for (const [l, ws] of lines) {
    if (out.length >= max) break
    const x1 = Math.min(...ws.map((w) => w.x)), y1 = Math.min(...ws.map((w) => w.y))
    const x2 = Math.max(...ws.map((w) => w.x + w.w)), y2 = Math.max(...ws.map((w) => w.y + w.h))
    const text = ws.map((w) => w.t).join(' ').slice(0, 90).replace(/"/g, "'")
    out.push(`t${l} "${text}" ${x1} ${y1} ${x2 - x1} ${y2 - y1}`)
  }
  return out
}
