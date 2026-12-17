import { describe, expect, it } from 'vitest'
import { resolveMark, namedNear } from './snap'
import type { MarkOp } from '@shared/scene/types'

const els = [
  { id: 1, x: 100, y: 100, w: 80, h: 30 }, // Save button
  { id: 2, x: 400, y: 600, w: 200, h: 40 }, // search box
  { id: 3, x: 0, y: 0, w: 1000, h: 1000 } // whole window
]
const mark = (m: Partial<MarkOp>): MarkOp => ({ op: 'mark', kind: 'circle', x: 0, y: 0, w: 0, h: 0, ...m })

describe('resolveMark', () => {
  it('uses the exact rectangle of the element the model named', () => {
    expect(resolveMark(mark({ target: 2 }), els)).toMatchObject({ x: 400, y: 600, w: 200, h: 40 })
  })

  it('snaps a mark that is ~30% off onto the element it clearly meant', () => {
    // The owner's report: a circle drawn about 30% off its target.
    expect(resolveMark(mark({ x: 124, y: 109, w: 80, h: 30 }), els)).toMatchObject({ x: 100, y: 100, w: 80, h: 30 })
  })

  it('snaps a tiny point-mark to the element under it', () => {
    expect(resolveMark(mark({ x: 495, y: 615, w: 10, h: 10 }), els)).toMatchObject({ x: 400, y: 600, w: 200, h: 40 })
  })

  it('does not snap to a huge container like the whole window', () => {
    expect(resolveMark(mark({ x: 700, y: 200, w: 60, h: 60 }), els)).toMatchObject({ x: 700, y: 200, w: 60, h: 60 })
  })

  it('leaves a mark alone when no element is close, or there are no elements', () => {
    expect(resolveMark(mark({ x: 800, y: 900, w: 50, h: 20 }), els.slice(0, 2))).toMatchObject({ x: 800, y: 900 })
    expect(resolveMark(mark({ x: 5, y: 5, w: 5, h: 5 }), [])).toMatchObject({ x: 5, y: 5 })
  })

  describe('find="…" uses the words recognized on screen', () => {
    const words = [
      { t: 'Every', x: 100, y: 300, w: 40, h: 14, l: 0 },
      { t: 'type', x: 145, y: 300, w: 30, h: 14, l: 0 },
      { t: 'the', x: 100, y: 340, w: 25, h: 14, l: 1 },
      { t: 'one', x: 130, y: 340, w: 30, h: 14, l: 1 },
      { t: 'fact', x: 165, y: 340, w: 30, h: 14, l: 1 },
      { t: 'that', x: 200, y: 340, w: 30, h: 14, l: 1 },
      { t: 'Eni', x: 240, y: 338, w: 28, h: 18, l: 1 },
      { t: '=', x: 272, y: 340, w: 10, h: 14, l: 1 },
      { t: 'N.', x: 286, y: 340, w: 16, h: 14, l: 1 }
    ]

    it('circles exactly the matching words, even across OCR spacing', () => {
      const r = resolveMark(mark({ find: 'one fact that', x: 900, y: 900, w: 5, h: 5 }), els, words)
      expect(r).toMatchObject({ x: 130, y: 340, w: 100, h: 14 })
    })

    it('matches fuzzily when OCR misreads symbols (Σ read as E)', () => {
      const r = resolveMark(mark({ find: 'Σni = N', x: 0, y: 0, w: 0, h: 0 }), els, words)
      expect(r.x).toBe(240)
      expect(r.x + r.w).toBe(302)
      expect(r.y).toBe(338)
    })

    it('falls back to coordinates when the text is not on screen', () => {
      expect(resolveMark(mark({ find: 'completely absent phrase', x: 10, y: 20, w: 30, h: 40 }), [], words)).toMatchObject({ x: 10, y: 20 })
    })
  })

  it('falls back to its own coordinates when the named element is unknown', () => {
    expect(resolveMark(mark({ target: 99, x: 10, y: 20, w: 30, h: 40 }), els)).toMatchObject({ x: 10, y: 20, w: 30, h: 40 })
  })
})

describe('namedNear', () => {
  const el = (id: number, name: string, x: number, y = 400): { id: number; name: string; x: number; y: number; w: number; h: number } => ({ id, name, x, y, w: 40, h: 30 })
  const bar = [el(1, 'like this video along with 42,113 other people', 100), el(2, 'Dislike this video', 142), el(3, 'Share', 190), el(4, 'Like', 700, 900)]
  it.each([
    ['thumbs-up like button', { x: 160, y: 415 }, 1], ['dislike button', { x: 120, y: 415 }, 2], ['Share button', { x: 175, y: 410 }, 3], ['the like button', { x: 710, y: 915 }, 4],
    ['Download button', { x: 160, y: 415 }, undefined], ['like button', { x: 500, y: 100 }, undefined], ['button', { x: 160, y: 415 }, undefined], ['', { x: 160, y: 415 }, undefined]
  ])('"%s" near %o is %s', (target, at, id) => expect(namedNear(target, at, bar)?.id).toBe(id))
})
