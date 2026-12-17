import { desktopCapturer, screen, type Display } from 'electron'
import { encodeForAi, type AiImage } from './encode'

export interface Capture {
  /** For Margin's own use (finding icons, tagging). What is uploaded is `image`. */
  jpegBase64: string
  /** The same picture made small for the AI, ready a moment after the capture. */
  image?: Promise<AiImage>
  display: Display
  width: number
  height: number
  /** Cursor position on that display, normalized 0-1000. */
  cursor: { x: number; y: number }
  /** Window info and UI elements, fetched in parallel with the screenshot when available. */
  prefetched?: Promise<PrefetchedContext>
}

export interface PrefetchedContext {
  foreground: { title: string; process: string; hwnd?: string } | null
  elements: { id: number; name: string; role: string; x: number; y: number; w: number; h: number }[]
  /** Words recognized on screen (0-1000), empty when OCR is unavailable. */
  words: import('../ask/snap').OcrWord[]
}

const MAX_SIDE = 1600

/** Screenshot of the display under the cursor (or a given display), kept in memory only. */
export async function captureScreen(displayId?: number): Promise<Capture> {
  const point = screen.getCursorScreenPoint()
  const display =
    (displayId !== undefined && screen.getAllDisplays().find((d) => d.id === displayId)) ||
    screen.getDisplayNearestPoint(point)
  const physW = Math.round(display.bounds.width * display.scaleFactor)
  const physH = Math.round(display.bounds.height * display.scaleFactor)
  const k = Math.min(1, MAX_SIDE / Math.max(physW, physH))
  const size = { width: Math.round(physW * k), height: Math.round(physH * k) }

  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
  const src = sources.find((s) => s.display_id === String(display.id)) ?? sources[0]
  if (!src) throw new Error('Screen capture is unavailable.')
  const img = src.thumbnail
  const actual = img.getSize()
  return {
    jpegBase64: img.toJPEG(80).toString('base64'),
    image: encodeForAi(img),
    display,
    width: actual.width,
    height: actual.height,
    cursor: {
      x: Math.round(((point.x - display.bounds.x) / display.bounds.width) * 1000),
      y: Math.round(((point.y - display.bounds.y) / display.bounds.height) * 1000)
    }
  }
}
