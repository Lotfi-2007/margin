import { describe, expect, it } from 'vitest'
import { summarize, type UsageDay } from './usage'

const now = new Date(2026, 10, 4, 15)
const day = (d: number, ask: number, agent = 0, voice = 0, extra: Partial<UsageDay> = {}): UsageDay => ({ day: `2026-11-${String(d).padStart(2, '0')}`, ask, agent, voice, ...extra })

describe('summarize', () => {
  const days: UsageDay[] = [
    day(1, 0.1),
    day(2, 0.2, 0.1),
    day(3, 0.3, 0, 0.01, { hours: Array(24).fill(0).map((_, h) => (h === 9 ? [0.3, 0, 0.01] : 0)) }),
    day(4, 0.05, 0.02, 0.003, {
      hours: Array(24).fill(0).map((_, h) => (h === 14 ? [0.05, 0.02, 0.003] : 0)),
      providers: { deepseek: { usd: 0.07, tokensIn: 1000, tokensOut: 200, cacheHit: 600, savedUsd: 0.001, seconds: 0, models: { 'deepseek-flash': { usd: 0.07, tokensIn: 1000, tokensOut: 200 } } }, deepgram: { usd: 0.003, tokensIn: 0, tokensOut: 0, cacheHit: 0, savedUsd: 0, seconds: 24, models: {} } }
    })
  ]
  it('today is hour by hour and compares with yesterday', () => {
    const s = summarize(days, 'today', now)
    expect(s.bars).toHaveLength(24)
    expect(s.bars[14].split).toEqual([0.05, 0.02, 0.003])
    expect(s.usd).toBeCloseTo(0.073)
    expect(s.prevUsd).toBeCloseTo(0.31)
    expect(s.providers.deepgram?.seconds).toBe(24)
  })
  it('yesterday uses its own hours', () => {
    const s = summarize(days, 'yesterday', now)
    expect(s.bars[9].split[0]).toBeCloseTo(0.3)
    expect(s.usd).toBeCloseTo(0.31)
  })
  it('a week is seven daily bars ending today; old days count as DeepSeek', () => {
    const s = summarize(days, 'week', now)
    expect(s.bars).toHaveLength(7)
    expect(s.bars[6].key).toBe('2026-11-04')
    expect(s.kinds[1]).toBeCloseTo(0.12)
    expect(s.providers.deepseek!.usd).toBeCloseTo(0.1 + 0.3 + 0.3 + 0.07)
  })
  it('a year is twelve months ending this month', () => {
    const s = summarize(days, 'year', now)
    expect(s.bars).toHaveLength(12)
    expect(s.bars[11].split[0]).toBeCloseTo(0.65)
  })
})
