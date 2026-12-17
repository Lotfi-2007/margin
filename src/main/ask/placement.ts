export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Notes window on the left edge, a larger sketch window on the right edge of the work area. */
export function placePair(work: Rect): { notes: Rect; sketch: Rect } {
  const edge = 16
  const gap = 16
  const notesW = Math.min(400, Math.round(work.width * 0.3))
  const sketchW = Math.min(Math.round(work.width * 0.45), 880, work.width - notesW - edge * 2 - gap)
  const top = work.y + Math.min(64, Math.max(edge, Math.round(work.height * 0.06)))
  const avail = work.y + work.height - edge - top
  return {
    notes: { x: work.x + edge, y: top, width: notesW, height: Math.min(560, avail) },
    sketch: { x: work.x + work.width - edge - sketchW, y: top, width: sketchW, height: Math.min(640, avail) }
  }
}
