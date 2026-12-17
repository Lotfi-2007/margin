import { describe, expect, it } from 'vitest'
import { classifyStroke, describeInk, type InkStroke } from './ink'

const circle = (cx: number, cy: number, r: number): InkStroke => ({
  points: Array.from({ length: 40 }, (_, i) => {
    const a = (i / 39) * Math.PI * 2.05
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.6] as [number, number]
  })
})

describe('classifyStroke', () => {
  it('reads a loop as circling an area', () => {
    const s = classifyStroke(circle(500, 400, 80))
    expect(s?.kind).toBe('circle')
    if (s?.kind === 'circle') {
      expect(s.x).toBeLessThanOrEqual(421)
      expect(s.x + s.w).toBeGreaterThanOrEqual(579)
    }
  })

  it('reads a flat stroke as an underline', () => {
    expect(classifyStroke({ points: [[100, 500], [200, 503], [300, 501]] })?.kind).toBe('underline')
  })

  it('reads an open stroke as pointing at its end', () => {
    expect(classifyStroke({ points: [[100, 100], [200, 200], [300, 320]] })).toEqual({ kind: 'line', from: [100, 100], to: [300, 320] })
  })

  it('reads a tiny stroke as a tap', () => {
    expect(classifyStroke({ points: [[500, 500], [502, 501]] })?.kind).toBe('dot')
  })
})

describe('describeInk', () => {
  it('tells the models what the user drew around', () => {
    const t = describeInk([circle(500, 400, 80)])
    expect(t).toContain('USER INK')
    expect(t).toContain('circled the area')
  })

  it('is empty without strokes', () => {
    expect(describeInk([])).toBe('')
  })
})
