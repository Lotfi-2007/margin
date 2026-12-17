import { describe, expect, it } from 'vitest'
import { labelAnchor, markGeometry, markOutline, markPaths } from './marks'
import { THEMES } from '../theme/themes'
import type { MarkKind, MarkOp } from '@shared/scene/types'

const theme = THEMES.sketchbook

describe('markGeometry', () => {
  it('maps normalized coordinates onto the overlay size', () => {
    const g = markGeometry({ op: 'mark', kind: 'box', x: 500, y: 250, w: 100, h: 100 }, 2000, 1000)
    expect(g).toEqual({ x: 1000, y: 250, w: 200, h: 100 })
  })

  it('gives tiny marks a minimum visible size', () => {
    const g = markGeometry({ op: 'mark', kind: 'circle', x: 10, y: 10, w: 0, h: 0 }, 1000, 1000)
    expect(g.w).toBeGreaterThanOrEqual(24)
    expect(g.h).toBeGreaterThanOrEqual(24)
  })
})

describe('markOutline and labelAnchor', () => {
  const wide: MarkOp = { op: 'mark', kind: 'circle', x: 300, y: 500, w: 200, h: 20, text: 'the rule' }

  it('makes a circle that fully encloses the whole target, corners included', () => {
    const g = markGeometry(wide, 1000, 1000)
    const o = markOutline(wide, 1000, 1000)
    const rx = o.w / 2, ry = o.h / 2, cx = o.x + rx, cy = o.y + ry
    for (const [px, py] of [[g.x, g.y], [g.x + g.w, g.y], [g.x, g.y + g.h], [g.x + g.w, g.y + g.h]]) {
      expect(((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2).toBeLessThan(1)
    }
  })

  it('puts the label clearly outside the drawn outline', () => {
    const o = markOutline(wide, 1000, 1000)
    const a = labelAnchor(wide, 1000, 1000, 20)
    expect(a.y + 10).toBeLessThanOrEqual(o.y - 8)
  })

  it('moves the label below when the mark touches the top of the screen', () => {
    const top: MarkOp = { ...wide, y: 5 }
    const o = markOutline(top, 1000, 1000)
    expect(labelAnchor(top, 1000, 1000, 20).y - 10).toBeGreaterThanOrEqual(o.y + o.h + 8)
  })

  it('draws each mark as a single stroke (no doubled outline)', () => {
    const paths = markPaths(wide, theme, 1000, 1000)
    expect(paths.length).toBe(1)
    expect((paths[0].d.match(/M/g) ?? []).length).toBe(1)
  })
})

describe('markPaths', () => {
  it.each<MarkKind>(['circle', 'box', 'underline', 'arrow', 'badge'])('draws a %s', (kind) => {
    const op: MarkOp = { op: 'mark', kind, x: 100, y: 100, w: 200, h: 80 }
    expect(markPaths(op, theme, 1920, 1080).length).toBeGreaterThan(0)
  })

  it('draws no strokes for a note (it is text only)', () => {
    expect(markPaths({ op: 'mark', kind: 'note', x: 1, y: 1, w: 10, h: 10, text: 'hi' }, theme, 100, 100)).toEqual([])
  })
})
