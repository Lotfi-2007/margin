import { describe, expect, it } from 'vitest'
import { layout2d, rectsOverlap, sampleRoute, type Rect } from './layout2d'
import { parseLine } from './parser'
import type { SceneOp } from './types'

const M = { font: 3.4, charEm: 0.45 }
const scene = (src: string): SceneOp[] => src.trim().split('\n').map((l) => parseLine(l)).filter((o): o is SceneOp => o !== null)

function nodeRect(l: ReturnType<typeof layout2d>, id: string): Rect {
  const n = l.byId.get(id)!
  return { x: n.cx - n.w / 2, y: n.cy - n.h / 2, w: n.w, h: n.h }
}

function hitsRect(points: { x: number; y: number }[], r: Rect): boolean {
  return points.some((p) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h)
}

describe('layout2d', () => {
  it('grows a box so its label fits inside', () => {
    const l = layout2d(scene('node a "A rather long label for a small box" 50 30 w=12 h=8'), M)
    const n = l.byId.get('a')!
    const longest = Math.max(...n.lines.map((s) => s.length))
    expect(n.w).toBeGreaterThanOrEqual(longest * M.font * M.charEm)
    expect(n.h).toBeGreaterThanOrEqual(n.lines.length * M.font)
  })

  it('splits labels on \\n', () => {
    const l = layout2d(scene('node v "Voice files\\n(~few MB)" 10 10'), M)
    expect(l.byId.get('v')!.lines).toEqual(['Voice files', '(~few MB)'])
  })

  it('pushes overlapping boxes apart', () => {
    const l = layout2d(scene('node a "Alpha" 30 30\nnode b "Beta" 32 31\nnode c "Gamma" 31 29'), M)
    const rs = ['a', 'b', 'c'].map((id) => nodeRect(l, id))
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) expect(rectsOverlap(rs[i], rs[j])).toBe(false)
  })

  it('keeps earlier boxes still when a later one overlaps them (no jitter while streaming)', () => {
    const before = layout2d(scene('node a "Alpha" 30 30'), M).byId.get('a')!
    const after = layout2d(scene('node a "Alpha" 30 30\nnode b "Beta" 31 30'), M).byId.get('a')!
    expect([after.cx, after.cy]).toEqual([before.cx, before.cy])
  })

  it('routes an arrow around a box that sits in its way', () => {
    const l = layout2d(scene('node a "Start" 10 30\nnode b "Middle" 50 30\nnode c "End" 90 30\narrow a c'), M)
    const route = l.arrows[0]
    expect(route.kind).not.toBe('line')
    expect(hitsRect(sampleRoute(route, 40), nodeRect(l, 'b'))).toBe(false)
  })

  it('keeps a straight arrow when nothing is in the way', () => {
    const l = layout2d(scene('node a "A" 10 30\nnode b "B" 60 30\narrow a b'), M)
    expect(l.arrows[0].kind).toBe('line')
  })

  it('draws elbow arrows with only horizontal and vertical segments', () => {
    const l = layout2d(scene('node a "A" 10 10\nnode b "B" 60 50\narrow a b route=elbow'), M)
    const pts = l.arrows[0].points
    expect(l.arrows[0].kind).toBe('elbow')
    for (let i = 1; i < pts.length; i++) expect(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y).toBe(true)
  })

  it('ends an elbow arrow on the near side of a box that is level with it, never inside it', () => {
    const l = layout2d(scene('node u "You" 0 40\nnode p "Python 3.9+" 40 41\narrow u p route=elbow'), M)
    const p = nodeRect(l, 'p')
    const inner = { x: p.x + 1, y: p.y + 1, w: p.w - 2, h: p.h - 2 }
    expect(hitsRect(sampleRoute(l.arrows[0], 40), inner)).toBe(false)
  })

  it('places arrow labels clear of every box', () => {
    const l = layout2d(scene('node a "kokoro-82M" 20 20\nnode b "GPU optional" 50 20\nnode c "CPU fine" 80 20\narrow a c "runs here"'), M)
    const lab = l.arrows[0].label!
    for (const id of ['a', 'b', 'c']) expect(rectsOverlap(lab.rect, nodeRect(l, id))).toBe(false)
  })

  it('moves a note that would cover a box or another note', () => {
    const l = layout2d(scene('node a "Box" 40 40 w=30 h=14\ntext "Apache-2.0: free" 40 40\ntext "82M params" 42 40'), M)
    const [t1, t2] = l.texts
    expect(rectsOverlap(t1.rect, nodeRect(l, 'a'))).toBe(false)
    expect(rectsOverlap(t2.rect, nodeRect(l, 'a'))).toBe(false)
    expect(rectsOverlap(t1.rect, t2.rect)).toBe(false)
  })

  it('moves an icon off the label of the box it was dropped on', () => {
    const l = layout2d(scene('node a "CPU fine" 50 30\nicon bolt 50 30 size=6'), M)
    expect(rectsOverlap(l.icons[0].rect, nodeRect(l, 'a'))).toBe(false)
  })

  it('reports bounds that contain every box, label and note', () => {
    const l = layout2d(scene('node a "A" -20 10\nnode b "B" 140 90\narrow a b "far"\ntext "note" 60 120'), M)
    const inside = (r: Rect) =>
      r.x >= l.bounds.x && r.y >= l.bounds.y && r.x + r.w <= l.bounds.x + l.bounds.w && r.y + r.h <= l.bounds.y + l.bounds.h
    expect(inside(nodeRect(l, 'a'))).toBe(true)
    expect(inside(nodeRect(l, 'b'))).toBe(true)
    expect(inside(l.texts[0].rect)).toBe(true)
    expect(inside(l.arrows[0].label!.rect)).toBe(true)
  })

  it('is deterministic', () => {
    const src = 'node a "A" 10 10\nnode b "B" 11 11\nnode c "C" 50 10\narrow a c "x"\ntext "t" 30 10'
    expect(JSON.stringify(layout2d(scene(src), M).nodes)).toBe(JSON.stringify(layout2d(scene(src), M).nodes))
  })

  it('ignores arrows whose ends are missing (still streaming)', () => {
    expect(layout2d(scene('node a "A" 10 10\narrow a zz'), M).arrows).toEqual([])
  })

  it('returns sensible bounds for an empty scene', () => {
    const b = layout2d([], M).bounds
    expect(b.w).toBeGreaterThan(0)
    expect(b.h).toBeGreaterThan(0)
  })
})

describe('layout2d v5', () => {
  it('keeps a star round and big enough for its words', () => {
    const n = layout2d(scene('node s "Brazil holds Trump backs off" 50 50 shape=star'), M).byId.get('s')!
    expect(n.w / n.h).toBeGreaterThan(0.9)
    expect(n.w / n.h).toBeLessThan(1.15)
    const longest = Math.max(...n.lines.map((l) => l.length)) * M.font * M.charEm
    expect(n.w).toBeGreaterThan(longest * 2)
  })

  it('detours an arrow around a wall of boxes instead of cutting through', () => {
    const l = layout2d(scene([
      'node a "Start" 0 50', 'node b "End" 100 50',
      'node w1 "Wall one" 50 30', 'node w2 "Wall two" 50 50', 'node w3 "Wall three" 50 70',
      'arrow a b'
    ].join('\n')), M)
    const route = l.arrows[0]
    const walls = ['w1', 'w2', 'w3'].map((id) => {
      const n = l.byId.get(id)!
      return { x: n.cx - n.w / 2, y: n.cy - n.h / 2, w: n.w, h: n.h }
    })
    const inside = sampleRoute(route, 64).filter((p) => walls.some((r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h))
    expect(inside.length).toBe(0)
  })

  it('keeps illustration shapes in writing order and inside the bounds', () => {
    const l = layout2d(scene('circle 10 10 5\npath "M 0 0 L 4 4"\nrect 200 100 10 10'), M)
    expect(l.drawings.map((d) => d.op)).toEqual(['fig', 'path', 'fig'])
    expect(l.bounds.x + l.bounds.w).toBeGreaterThanOrEqual(210)
  })
})
