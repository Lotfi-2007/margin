/** What the user drew on the screen while holding the talk keys. Points are normalized 0-1000 on that display. */
export interface InkStroke {
  points: [number, number][]
}

export type InkShape =
  | { kind: 'circle'; x: number; y: number; w: number; h: number }
  | { kind: 'underline'; x: number; y: number; w: number; h: number }
  | { kind: 'line'; from: [number, number]; to: [number, number] }
  | { kind: 'dot'; x: number; y: number }

/** Reads one stroke as a gesture: an enclosing loop, an underline, a line pointing somewhere, or a tap. */
export function classifyStroke(s: InkStroke): InkShape | null {
  const p = s.points
  if (p.length === 0) return null
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  const w = Math.max(...xs) - x, h = Math.max(...ys) - y
  const diag = Math.hypot(w, h)
  if (diag < 8) return { kind: 'dot', x: Math.round(x + w / 2), y: Math.round(y + h / 2) }
  const [sx, sy] = p[0]
  const [ex, ey] = p[p.length - 1]
  let length = 0
  for (let i = 1; i < p.length; i++) length += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])
  const closed = Math.hypot(ex - sx, ey - sy) < Math.max(25, diag * 0.35) && length > diag * 1.8
  if (closed) return { kind: 'circle', x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
  if (w > h * 4) return { kind: 'underline', x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.max(1, Math.round(h)) }
  return { kind: 'line', from: [Math.round(sx), Math.round(sy)], to: [Math.round(ex), Math.round(ey)] }
}

/** Plain-text description of the user's ink for the models. */
export function describeInk(strokes: InkStroke[]): string {
  const shapes = strokes.map(classifyStroke).filter((s): s is InkShape => s !== null)
  if (!shapes.length) return ''
  const lines = shapes.map((s) => {
    switch (s.kind) {
      case 'circle':
        return `- circled the area ${s.x} ${s.y} ${s.w} ${s.h} (x y w h): they mean what is inside it`
      case 'underline':
        return `- underlined ${s.x} ${s.y} ${s.w} ${s.h}: they mean the text just above/on that line`
      case 'line':
        return `- drew a line from ${s.from[0]},${s.from[1]} to ${s.to[0]},${s.to[1]}: they are pointing at what is at ${s.to[0]},${s.to[1]}`
      case 'dot':
        return `- tapped at ${s.x},${s.y}: they mean the thing right there`
    }
  })
  return [
    'USER INK: while asking, the user drew on their screen with the mouse (red ink, visible in the screenshot).',
    '"This", "that" or "here" refers to what they drew on:',
    ...lines
  ].join('\n')
}
