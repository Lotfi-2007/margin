import type { ContentPart } from '../ai/deepseek'
import type { Capture, PrefetchedContext } from '../win/capture'
import { physicalRectToNorm } from '../win/coords'
import type { UiaElement, WinHelper } from '../win/helper'
import type { Display } from 'electron'
import type { OcrWord } from './snap'
import { ocrLines, runOcr } from '../win/ocr'
import { resourcePath } from '../services'

export interface ScreenContext {
  /** Plain-text description: active window, cursor, visible UI elements in 0-1000 coordinates. */
  text: string
  /** Screenshot as an image content part, when available and the model has vision. */
  image: ContentPart | null
  foregroundTitle: string
  /** Visible UI elements in 0-1000 coordinates, for snapping marks. */
  elements: { id: number; x: number; y: number; w: number; h: number; name?: string }[]
  /** Words recognized on screen (0-1000), for find="…" marks. */
  words: OcrWord[]
}

/** Active window + visible UI elements. Started at hotkey time so it's ready when the question arrives. */
export async function prefetchContext(helper: WinHelper | null, withElements = true, display?: Display): Promise<PrefetchedContext> {
  const [foreground, elements, words] = await Promise.all([
    helper ? helper.call<{ title: string; process: string; hwnd?: string }>('foreground', {}, 1500).catch(() => null) : Promise.resolve(null),
    helper && withElements ? helper.call<UiaElement[]>('uia', { max: 120 }, 3500).catch(() => []) : Promise.resolve([] as UiaElement[]),
    display ? runOcr(display, resourcePath('ocr.ps1')) : Promise.resolve([] as OcrWord[])
  ])
  return { foreground, elements, words }
}

/** Gathers what Margin knows about the screen right now. Every source is optional and time-boxed. */
export async function buildScreenContext(shot: Capture | null, helper: WinHelper | null, withImage: boolean): Promise<ScreenContext> {
  const { foreground: fg, elements, words } = await (shot?.prefetched ?? prefetchContext(helper, Boolean(shot), shot?.display))

  const lines: string[] = []
  const normalized: ScreenContext['elements'] = []
  if (fg) lines.push(`Active window: "${fg.title}" (${fg.process})`)
  if (shot) {
    lines.push(`Screen: ${shot.display.bounds.width}x${shot.display.bounds.height}; coordinates below are normalized 0-1000.`)
    lines.push(`Cursor at ${shot.cursor.x},${shot.cursor.y}.`)
    const visible = elements
      .map((e) => ({ e, r: physicalRectToNorm(shot.display, e) }))
      .filter(({ r }) => r.w > 0 && r.h > 0)
    if (visible.length) {
      lines.push('Visible UI elements (id role "name" x y w h):')
      for (const { e, r } of visible) normalized.push({ id: e.id, name: e.name, ...r })
      for (const { e, r } of visible) lines.push(`e${e.id} ${e.role} "${e.name.replace(/"/g, "'")}" ${r.x} ${r.y} ${r.w} ${r.h}`)
    }
    const text = ocrLines(words)
    if (text.length) {
      lines.push('Text on screen (line "text" x y w h) — to point at words, use mark … find="exact words":')
      lines.push(...text)
    }
  } else {
    lines.push('No screenshot for this question.')
  }

  const small = shot && withImage ? await shot.image?.catch(() => null) : null
  return {
    text: lines.join('\n'),
    image: shot && withImage ? { type: 'image_url', image_url: { url: small?.dataUrl ?? `data:image/jpeg;base64,${shot.jpegBase64}`, detail: 'high' } } : null,
    foregroundTitle: fg?.title ?? '',
    elements: normalized,
    words
  }
}
