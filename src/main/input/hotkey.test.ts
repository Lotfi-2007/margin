import { describe, expect, it } from 'vitest'
import { PushToTalk } from './hotkey'

const LCTRL = 0xa2, LALT = 0xa4, RALT = 0xa5, X = 0x58, DEL = 0x2e, LMB = 0x01

function setup() {
  let t = 0
  const events: string[] = []
  const ptt = new PushToTalk(
    { onStart: () => events.push('start'), onStop: () => events.push('stop'), onCancel: () => events.push('cancel') },
    () => t
  )
  const advance = (ms: number) => {
    for (let i = 0; i < ms; i += 15) {
      t += 15
      ptt.tick()
    }
  }
  return { ptt, events, advance }
}

describe('PushToTalk', () => {
  it('starts after holding left Ctrl + left Alt for 250 ms, stops on release', () => {
    const { ptt, events, advance } = setup()
    ptt.key(LCTRL, true)
    ptt.key(LALT, true)
    advance(240)
    expect(events).toEqual([])
    advance(30)
    expect(events).toEqual(['start'])
    ptt.key(LALT, false)
    expect(events).toEqual(['start', 'stop'])
  })

  it('does nothing when released before 250 ms', () => {
    const { ptt, events, advance } = setup()
    ptt.key(LALT, true)
    ptt.key(LCTRL, true)
    advance(100)
    ptt.key(LCTRL, false)
    advance(300)
    expect(events).toEqual([])
  })

  describe('AltGr and chords never fire', () => {
    it('ignores left Ctrl + right Alt (AltGr)', () => {
      const { ptt, events, advance } = setup()
      ptt.key(LCTRL, true)
      ptt.key(RALT, true)
      advance(600)
      expect(events).toEqual([])
    })

    it('ignores Ctrl+Alt+X pressed within 250 ms, even if the modifiers stay held', () => {
      const { ptt, events, advance } = setup()
      ptt.key(LCTRL, true)
      ptt.key(LALT, true)
      advance(60)
      ptt.key(X, true)
      ptt.key(X, false)
      advance(800)
      expect(events).toEqual([])
    })

    it('ignores Ctrl+Alt+Del', () => {
      const { ptt, events, advance } = setup()
      ptt.key(LCTRL, true)
      ptt.key(LALT, true)
      ptt.key(DEL, true)
      advance(800)
      expect(events).toEqual([])
    })

    it('cancels (not stops) when another key is pressed while talking', () => {
      const { ptt, events, advance } = setup()
      ptt.key(LCTRL, true)
      ptt.key(LALT, true)
      advance(300)
      ptt.key(X, true)
      ptt.key(LCTRL, false)
      ptt.key(LALT, false)
      expect(events).toEqual(['start', 'cancel'])
    })

    it('does not arm when another key was already held', () => {
      const { ptt, events, advance } = setup()
      ptt.key(X, true)
      ptt.key(LCTRL, true)
      ptt.key(LALT, true)
      advance(600)
      expect(events).toEqual([])
    })
  })

  it('ignores mouse buttons while talking', () => {
    const { ptt, events, advance } = setup()
    ptt.key(LCTRL, true)
    ptt.key(LALT, true)
    advance(300)
    ptt.key(LMB, true)
    ptt.key(LMB, false)
    ptt.key(LCTRL, false)
    expect(events).toEqual(['start', 'stop'])
  })

  it('can be used again after a blocked chord once the modifiers are released', () => {
    const { ptt, events, advance } = setup()
    ptt.key(LCTRL, true)
    ptt.key(LALT, true)
    ptt.key(X, true)
    ptt.key(X, false)
    ptt.key(LCTRL, false)
    ptt.key(LALT, false)
    ptt.key(LCTRL, true)
    ptt.key(LALT, true)
    advance(300)
    expect(events).toEqual(['start'])
  })
})
