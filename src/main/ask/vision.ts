/**
 * Small, dependency-free image helpers for pointing at things on screen.
 * Pixel buffers are BGRA (what Electron's nativeImage.toBitmap() returns), row-major, 4 bytes per pixel.
 */

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

/**
 * Finds things that look like icons, buttons, avatars and small pictures: compact clusters of edges sitting on a
 * calm background. Many apps (Telegram, games, Electron apps) expose almost no UI elements to Windows, so this is
 * what lets the pointer name "the send button" by number instead of guessing pixels.
 * `avoid` boxes (OCR words, known UI elements) are skipped. Returns at most `max` boxes, calmest surroundings first.
 */
export function findIconCandidates(px: Uint8Array, w: number, h: number, avoid: Box[] = [], max = 60): Box[] {
  const n = w * h
  const lum = new Uint8Array(n)
  for (let i = 0, j = 0; i < n; i++, j += 4) lum[i] = (px[j + 2] * 77 + px[j + 1] * 150 + px[j] * 29) >> 8

  // Edge map.
  const edge = new Uint8Array(n)
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x
      const g = Math.abs(lum[i + 1] - lum[i]) + Math.abs(lum[i + w] - lum[i])
      if (g > 38) edge[i] = 1
    }
  }
  // Dilate (radius 2) so an icon's strokes join into one blob.
  const R = 2
  const tmp = new Uint8Array(n)
  for (let y = 0; y < h; y++) {
    let run = 0
    for (let x = 0; x < w + R; x++) {
      if (x < w && edge[y * w + x]) run = 2 * R + 1
      if (run > 0) {
        const tx = x - R
        if (tx >= 0 && tx < w) tmp[y * w + tx] = 1
        run--
      }
    }
  }
  const mask = new Uint8Array(n)
  for (let x = 0; x < w; x++) {
    let run = 0
    for (let y = 0; y < h + R; y++) {
      if (y < h && tmp[y * w + x]) run = 2 * R + 1
      if (run > 0) {
        const ty = y - R
        if (ty >= 0 && ty < h) mask[ty * w + x] = 1
        run--
      }
    }
  }

  // Connected components (4-connected) with bounding boxes.
  const scale = w / 1600
  const minS = Math.max(8, Math.round(10 * scale))
  const maxS = Math.round(80 * scale)
  const seen = new Uint8Array(n)
  const stack = new Int32Array(n)
  const found: { box: Box; calm: number }[] = []
  for (let start = 0; start < n; start++) {
    if (!mask[start] || seen[start]) continue
    let top = 0
    stack[top++] = start
    seen[start] = 1
    let x0 = w, y0 = h, x1 = 0, y1 = 0, count = 0
    let tooBig = false
    while (top > 0) {
      const i = stack[--top]
      const x = i % w, y = (i - x) / w
      count++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      if (x1 - x0 > maxS * 2 || y1 - y0 > maxS * 2) tooBig = true
      if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1 }
      if (x < w - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1 }
      if (y > 0 && mask[i - w] && !seen[i - w]) { seen[i - w] = 1; stack[top++] = i - w }
      if (y < h - 1 && mask[i + w] && !seen[i + w]) { seen[i + w] = 1; stack[top++] = i + w }
    }
    if (tooBig) continue
    // The dilation grew the blob by R on each side.
    const box = { x: x0 + R, y: y0 + R, w: x1 - x0 + 1 - 2 * R, h: y1 - y0 + 1 - 2 * R }
    if (box.w < minS || box.h < minS || box.w > maxS || box.h > maxS) continue
    if (box.w / box.h > 3.5 || box.h / box.w > 3.5) continue
    if (count < box.w * box.h * 0.25) continue
    const area = box.w * box.h
    if (avoid.some((a) => overlapArea(a, box) > area * 0.4)) continue
    found.push({ box, calm: ringStd(lum, w, h, box) })
  }
  // Calm surroundings first: real controls sit on flat panels; texture in photos does not.
  return found
    .filter((f) => f.calm < 22)
    .sort((a, b) => a.calm - b.calm)
    .slice(0, max)
    .map((f) => f.box)
    .sort((a, b) => a.y - b.y || a.x - b.x)
}

/** Standard deviation of brightness in a thin ring just outside the box. */
function ringStd(lum: Uint8Array, w: number, h: number, b: Box): number {
  const pad = 4
  let s = 0, s2 = 0, k = 0
  const add = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return
    const v = lum[y * w + x]
    s += v
    s2 += v * v
    k++
  }
  const x0 = b.x - pad, x1 = b.x + b.w + pad, y0 = b.y - pad, y1 = b.y + b.h + pad
  for (let x = x0; x <= x1; x += 2) {
    add(x, y0)
    add(x, y1)
  }
  for (let y = y0; y <= y1; y += 2) {
    add(x0, y)
    add(x1, y)
  }
  if (k === 0) return 999
  const mean = s / k
  return Math.sqrt(Math.max(0, s2 / k - mean * mean))
}

// 5×7 glyphs for tags like "e12" and "i7".
const GLYPHS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  e: ['00000', '00000', '01110', '10001', '11111', '10000', '01110'],
  i: ['00100', '00000', '01100', '00100', '00100', '00100', '01110']
}

export interface Tag {
  box: Box
  text: string
  /** [r, g, b] */
  color: [number, number, number]
}

type RGB = [number, number, number]

function setPx(px: Uint8Array, w: number, h: number, x: number, y: number, [r, g, b]: RGB): void {
  if (x < 0 || y < 0 || x >= w || y >= h) return
  const j = (y * w + x) * 4
  px[j] = b
  px[j + 1] = g
  px[j + 2] = r
  px[j + 3] = 255
}

function fillRect(px: Uint8Array, w: number, h: number, x0: number, y0: number, rw: number, rh: number, c: RGB, outline = false): void {
  for (let y = y0; y < y0 + rh; y++) {
    for (let x = x0; x < x0 + rw; x++) {
      if (!outline || y < y0 + 2 || y >= y0 + rh - 2 || x < x0 + 2 || x >= x0 + rw - 2) setPx(px, w, h, x, y, c)
    }
  }
}

/** Size of a label drawn by drawLabel. */
export function labelSize(text: string, glyphScale = 2): { w: number; h: number } {
  return { w: text.length * 6 * glyphScale + 2 * glyphScale, h: 9 * glyphScale }
}

/** A filled label with white text, top-left at (x, y). */
export function drawLabel(px: Uint8Array, w: number, h: number, x: number, y: number, text: string, color: RGB, glyphScale = 2): void {
  const { w: tw, h: th } = labelSize(text, glyphScale)
  fillRect(px, w, h, x, y, tw, th, color)
  const cw = 6 * glyphScale
  text.split('').forEach((ch, k) => {
    const g = GLYPHS[ch]
    if (!g) return
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (g[gy][gx] !== '1') continue
        for (let sy = 0; sy < glyphScale; sy++) {
          for (let sx = 0; sx < glyphScale; sx++) {
            setPx(px, w, h, x + glyphScale + k * cw + gx * glyphScale + sx, y + glyphScale + gy * glyphScale + sy, [255, 255, 255])
          }
        }
      }
    }
  })
}

/** Draws each box outline and a readable label tag into the BGRA buffer (in place). */
export function drawTags(px: Uint8Array, w: number, h: number, tags: Tag[], glyphScale = 2): void {
  for (const t of tags) {
    fillRect(px, w, h, Math.round(t.box.x) - 1, Math.round(t.box.y) - 1, Math.round(t.box.w) + 2, Math.round(t.box.h) + 2, t.color, true)
    const { w: tw, h: th } = labelSize(t.text, glyphScale)
    // Tag above the box, or below when there's no room.
    const tx = Math.max(0, Math.min(w - tw, Math.round(t.box.x) - 1))
    const ty = t.box.y - th - 1 >= 0 ? Math.round(t.box.y) - th - 1 : Math.min(h - th, Math.round(t.box.y + t.box.h) + 1)
    drawLabel(px, w, h, tx, ty, t.text, t.color, glyphScale)
  }
}

/** Layout of a contact sheet: `count` cells of `cell` px in a grid `cols` wide. */
export function sheetLayout(count: number, cell = 76, cols = 8): { cols: number; rows: number; width: number; height: number; cell: number } {
  const c = Math.max(1, Math.min(cols, count))
  const rows = Math.max(1, Math.ceil(count / c))
  return { cols: c, rows, width: c * cell, height: rows * cell, cell }
}

/** A crop around a rough box, padded generously so the target is surely inside, kept within the image. */
export function zoomRect(b: Box, w: number, h: number): Box {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2
  const side = Math.min(Math.max(Math.max(b.w, b.h) * 3, w * 0.2), w * 0.5, h)
  const cw = Math.min(w, side * 1.4), ch = Math.min(h, side)
  const x = Math.max(0, Math.min(w - cw, cx - cw / 2))
  const y = Math.max(0, Math.min(h - ch, cy - ch / 2))
  return { x: Math.round(x), y: Math.round(y), w: Math.round(cw), h: Math.round(ch) }
}
