import { describe, expect, it } from 'vitest'
import { edgePoint, routePaths, shapePaths, seedFor } from './roughPaths'
import { THEMES } from '../theme/themes'
import type { NodeOp } from '@shared/scene/types'

const theme = THEMES.sketchbook

describe('edgePoint', () => {
  it('stops an arrow at the border of a box, not its center', () => {
    const box: NodeOp = { op: 'node', id: 'a', label: '', x: 50, y: 50, w: 20, h: 10 }
    expect(edgePoint(box, { x: 100, y: 50 })).toEqual({ x: 60, y: 50 })
    expect(edgePoint(box, { x: 50, y: 0 })).toEqual({ x: 50, y: 45 })
  })

  it('stops at the radius of a circle', () => {
    const c: NodeOp = { op: 'node', id: 'c', label: '', x: 0, y: 0, shape: 'circle', w: 10 }
    const p = edgePoint(c, { x: 0, y: 100 })
    expect(p.x).toBeCloseTo(0)
    expect(p.y).toBeCloseTo(5)
  })
})

describe('routePaths', () => {
  const op = { op: 'arrow' as const, from: 'a', to: 'b' }
  it('draws a curved route with an arrowhead at the end', () => {
    const paths = routePaths({ op, kind: 'quad', points: [{ x: 0, y: 0 }, { x: 5, y: -5 }, { x: 10, y: 0 }] }, theme, 1, 10)
    expect(paths.length).toBeGreaterThanOrEqual(2)
    expect(paths[0].d).toMatch(/[QC]/)
  })

  it('draws heads at both ends, or none', () => {
    const route = { kind: 'line' as const, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] }
    const one = routePaths({ op, ...route }, theme, 1, 10).length
    const both = routePaths({ op: { ...op, head: 'both' as const }, ...route }, theme, 1, 10).length
    const none = routePaths({ op: { ...op, head: 'none' as const }, ...route }, theme, 1, 10).length
    expect(both).toBeGreaterThan(one)
    expect(none).toBeLessThan(one)
  })

  it('draws an elbow route through its corners', () => {
    const paths = routePaths({ op, kind: 'elbow', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }, theme, 1, 10)
    expect(paths.length).toBeGreaterThan(0)
  })
})

describe('shapePaths', () => {
  const shapes: NodeOp['shape'][] = [
    'box', 'rounded', 'circle', 'ellipse', 'diamond', 'pill', 'text', 'hexagon', 'triangle',
    'parallelogram', 'cylinder', 'cloud', 'document', 'star', 'person'
  ]

  it.each(shapes)('returns paths for a %s node', (shape) => {
    const op: NodeOp = { op: 'node', id: 'n', label: 'L', x: 10, y: 10, shape }
    const paths = shapePaths(op, theme, 1, 10)
    if (shape === 'text') expect(paths).toEqual([])
    else expect(paths.length).toBeGreaterThan(0)
    for (const p of paths) expect(p.d).toMatch(/^M/)
  })

  it('returns paths for a line', () => {
    const paths = shapePaths({ op: 'line', x1: 0, y1: 0, x2: 10, y2: 10 }, theme, 1, 10)
    expect(paths.length).toBeGreaterThan(0)
  })

  it('is deterministic for the same seed', () => {
    const op: NodeOp = { op: 'node', id: 'n', label: 'L', x: 10, y: 10, shape: 'circle' }
    expect(shapePaths(op, theme, 42, 10)).toEqual(shapePaths(op, theme, 42, 10))
  })

  it('derives a stable positive seed from an id', () => {
    expect(seedFor('battery')).toBe(seedFor('battery'))
    expect(seedFor('battery')).not.toBe(seedFor('motor'))
    expect(seedFor('x')).toBeGreaterThan(0)
  })
})
