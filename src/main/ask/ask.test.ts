import { describe, expect, it, beforeEach } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { ExplainerParser } from './explainer'
import { placePair } from './placement'
import { HistoryStore } from '../history'

function run(deltas: string[]) {
  const p = new ExplainerParser()
  let text = ''
  const chips: string[] = []
  let agent = false
  for (const d of [...deltas, null]) {
    const r = d === null ? p.end() : p.push(d)
    text += r.textDelta
    chips.push(...r.chips)
    agent ||= r.agent
  }
  return { text, chips, agent }
}

describe('ExplainerParser', () => {
  it('splits chips off the explanation', () => {
    const r = run(['A heat pump moves heat.\nIt is efficient.\n>> Show it in 3D\n>> Why is it efficient?'])
    expect(r.text).toBe('A heat pump moves heat.\nIt is efficient.\n')
    expect(r.chips).toEqual(['Show it in 3D', 'Why is it efficient?'])
    expect(r.agent).toBe(false)
  })

  it('streams text before a line is complete', () => {
    const p = new ExplainerParser()
    expect(p.push('Hello the').textDelta).toBe('Hello the')
    expect(p.push('re').textDelta).toBe('re')
  })

  it('holds back a possible chip marker split across deltas', () => {
    const r = run(['Done.\n>', '> Next step\n'])
    expect(r.text).toBe('Done.\n')
    expect(r.chips).toEqual(['Next step'])
  })

  it('detects [[AGENT]] only on the first line', () => {
    expect(run(['[[AG', 'ENT]]\nopening it']).agent).toBe(true)
    expect(run(['[[AG', 'ENT]]\nopening it']).text).toBe('')
    // A late marker never hands off, and never shows up as text either.
    const late = run(['Sure.\n[[AGENT]]\nok'])
    expect(late.agent).toBe(false)
    expect(late.text).toBe('Sure.\nok')
  })

  it('does not hold back ordinary text that starts with ">"', () => {
    const r = run(['> quote here\n'])
    expect(r.text).toBe('> quote here\n')
  })
})

describe('placePair', () => {
  const work = { x: 0, y: 0, width: 1920, height: 1040 }

  it('puts the notes on the left and a larger sketch on the right', () => {
    const { notes, sketch } = placePair(work)
    expect(notes.x).toBe(16)
    expect(sketch.x + sketch.width).toBe(1920 - 16)
    expect(sketch.width).toBeGreaterThan(notes.width)
    expect(sketch.width).toBeGreaterThanOrEqual(720)
    expect(notes.x + notes.width).toBeLessThan(sketch.x)
  })

  it('keeps both windows on screen on a small display', () => {
    const small = { x: 0, y: 0, width: 1280, height: 680 }
    const { notes, sketch } = placePair(small)
    for (const r of [notes, sketch]) {
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y).toBeGreaterThanOrEqual(0)
      expect(r.x + r.width).toBeLessThanOrEqual(1280)
      expect(r.y + r.height).toBeLessThanOrEqual(680)
    }
    expect(notes.x + notes.width).toBeLessThanOrEqual(sketch.x)
  })

  it('respects a secondary display offset', () => {
    const d2 = { x: -1600, y: 100, width: 1600, height: 900 }
    const { notes, sketch } = placePair(d2)
    expect(notes.x).toBe(-1600 + 16)
    expect(sketch.x + sketch.width).toBe(-16)
    expect(notes.y).toBeGreaterThanOrEqual(100)
  })
})

describe('HistoryStore', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'margin-history-'))
  })

  it('saves, lists newest first, and gets conversations', () => {
    const h = new HistoryStore(dir)
    h.save({ id: 'a', createdAt: 1, title: 'Old', turns: [{ question: 'q', explanation: 'e', sceneLines: ['title "x"'] }] })
    h.save({ id: 'b', createdAt: 2, title: 'New', turns: [] })
    expect(h.list().map((c) => c.id)).toEqual(['b', 'a'])
    expect(h.get('a')?.turns[0].sceneLines).toEqual(['title "x"'])
  })

  it('never persists a screenshot even if one is passed', () => {
    const h = new HistoryStore(dir)
    h.save({ id: 'c', createdAt: 3, title: 'T', turns: [{ question: 'q', explanation: '', sceneLines: [], shot: 'BASE64' } as never], shot: 'X' } as never)
    const raw = readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('')
    expect(raw).not.toContain('BASE64')
    expect(raw).not.toContain('"shot"')
  })

  it('rejects ids that could escape the folder', () => {
    const h = new HistoryStore(dir)
    expect(() => h.save({ id: '../x', createdAt: 1, title: '', turns: [] })).toThrow()
    expect(h.get('../../etc')).toBeNull()
  })

  it('clears everything', () => {
    const h = new HistoryStore(dir)
    h.save({ id: 'a', createdAt: 1, title: 'x', turns: [] })
    h.clear()
    expect(h.list()).toEqual([])
  })
})
