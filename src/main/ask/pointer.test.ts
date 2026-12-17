import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ nativeImage: {} }))

import { cropToScreen, normalizeMarkLine, parseZoomReply } from './pointer'
import { parseLine } from '@shared/scene/parser'

describe('normalizeMarkLine', () => {
  it('keeps good lines as they are', () => {
    expect(normalizeMarkLine('mark circle on=i25 "Mute"')).toBe('mark circle on=i25 "Mute"')
  })

  it('adds a missing "mark" and a missing kind', () => {
    expect(parseLine(normalizeMarkLine('circle on=i59 "Attach"'))).toMatchObject({ op: 'mark', kind: 'circle', icon: 59 })
    expect(parseLine(normalizeMarkLine('mark on=i59 "Emoji"'))).toMatchObject({ op: 'mark', kind: 'circle', icon: 59, text: 'Emoji' })
  })

  it('reads grammar placeholders the model copied', () => {
    expect(parseLine(normalizeMarkLine('mark KIND on=i1 label="Close" what="close button"'))).toMatchObject({ kind: 'circle', icon: 1, text: 'Close', what: 'close button' })
    expect(parseLine(normalizeMarkLine('mark circle find="Mute" ["Mute"] what="bell"'))).toMatchObject({ kind: 'circle', find: 'Mute', text: 'Mute' })
    expect(parseLine(normalizeMarkLine('1. mark box find="21 files"'))).toMatchObject({ kind: 'box', find: '21 files' })
  })

  it('turns a bare point into a small box around it', () => {
    expect(parseLine(normalizeMarkLine('mark arrow 819 886 "Send"'))).toMatchObject({ op: 'mark', kind: 'arrow', x: 807, y: 874, w: 24, h: 24, text: 'Send' })
  })
})

describe('zoom helpers', () => {
  it('reads the zoom reply', () => {
    expect(parseZoomReply('box 400 380 120 150')).toEqual({ x: 400, y: 380, w: 120, h: 150 })
    expect(parseZoomReply('none')).toBeNull()
  })

  it('maps a box in the crop back onto the whole screen', () => {
    // Crop is the right half of a 1600x900 screen; the middle of the crop is 3/4 across the screen.
    const b = cropToScreen({ x: 450, y: 450, w: 100, h: 100 }, { x: 800, y: 0, w: 800, h: 900 }, 1600, 900)
    expect(b).toEqual({ x: 725, y: 450, w: 50, h: 100 })
  })
})
