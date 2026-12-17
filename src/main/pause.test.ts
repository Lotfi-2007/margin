import { afterEach, describe, expect, it, vi } from 'vitest'
import { isPaused, onPauseChange, pauseFor, resume } from './pause'

describe('pause', () => {
  afterEach(() => {
    resume()
    vi.useRealTimers()
  })
  it('pauses for the given time, then resumes by itself', () => {
    vi.useFakeTimers()
    const seen: boolean[] = []
    onPauseChange(() => seen.push(isPaused()))
    pauseFor(60_000)
    expect(isPaused()).toBe(true)
    vi.advanceTimersByTime(60_001)
    expect(isPaused()).toBe(false)
    expect(seen).toEqual([true, false])
  })
})
