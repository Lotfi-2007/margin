export interface DisplayLike {
  bounds: { x: number; y: number; width: number; height: number }
  scaleFactor: number
}

const clamp = (n: number): number => Math.max(0, Math.min(1000, n))

/** Normalized 0-1000 (relative to the display) → DIP screen coordinates. */
export function normToScreen(d: DisplayLike, nx: number, ny: number): { x: number; y: number } {
  return {
    x: Math.round(d.bounds.x + (clamp(nx) / 1000) * d.bounds.width),
    y: Math.round(d.bounds.y + (clamp(ny) / 1000) * d.bounds.height)
  }
}

/** Normalized 0-1000 → physical pixels (what the DPI-aware helper expects). */
export function normToPhysical(d: DisplayLike, nx: number, ny: number): { x: number; y: number } {
  const p = normToScreen(d, nx, ny)
  return { x: Math.round(p.x * d.scaleFactor), y: Math.round(p.y * d.scaleFactor) }
}

/** DIP screen coordinates → normalized 0-1000 for the display. */
export function screenToNorm(d: DisplayLike, x: number, y: number): { x: number; y: number } {
  return {
    x: Math.round(clamp(((x - d.bounds.x) / d.bounds.width) * 1000)),
    y: Math.round(clamp(((y - d.bounds.y) / d.bounds.height) * 1000))
  }
}

/** Physical-pixel rectangle (from UI Automation) → normalized 0-1000 for the display. */
export function physicalRectToNorm(
  d: DisplayLike,
  r: { x: number; y: number; w: number; h: number }
): { x: number; y: number; w: number; h: number } {
  const tl = screenToNorm(d, r.x / d.scaleFactor, r.y / d.scaleFactor)
  const br = screenToNorm(d, (r.x + r.w) / d.scaleFactor, (r.y + r.h) / d.scaleFactor)
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y }
}
