import { describe, expect, it } from 'vitest'
import { detectLang, preprocessForModel, SentenceSplitter, speakable } from './text'

describe('detectLang', () => {
  it('reads the writing system', () => {
    expect(detectLang('مرحبا بك', 'en')).toBe('ar')
    expect(detectLang('Привет', 'en')).toBe('ru')
    expect(detectLang('こんにちは', 'en')).toBe('ja')
  })
  it('uses the user language for Latin text, or English', () => {
    expect(detectLang('Bonjour tout le monde', 'fr')).toBe('fr')
    expect(detectLang('Hello there', 'en')).toBe('en')
    expect(detectLang('Hello there', 'zz')).toBe('en')
  })
})

describe('speakable', () => {
  it('drops markdown, code, links and list markers', () => {
    expect(speakable('**Click** the `Save` button, see [docs](https://x.y).\n- one\n1) two')).toBe('Click the Save button, see docs. one 1. two')
  })
})

describe('preprocessForModel', () => {
  it('wraps in language tags and ends with punctuation', () => {
    expect(preprocessForModel('Hello — world', 'en')).toBe('<en>Hello - world.</en>')
  })
})

describe('SentenceSplitter', () => {
  it('hands back sentences as they complete while text streams in', () => {
    const s = new SentenceSplitter()
    expect(s.push('That blue Export button is at the top ')).toEqual([])
    expect(s.push('right of the window. Click it and pick ')).toEqual(['That blue Export button is at the top right of the window.'])
    expect(s.push('PNG.')).toEqual([])
    expect(s.end()).toEqual(['Click it and pick PNG.'])
  })

  it('does not split on abbreviations or tiny sentences', () => {
    const s = new SentenceSplitter()
    expect(s.push('Ask Dr. Smith about it, he knows a lot. Yes. ')).toEqual(['Ask Dr. Smith about it, he knows a lot.'])
    expect(s.end()).toEqual(['Yes.'])
  })

  it('breaks a very long run-on sentence', () => {
    const s = new SentenceSplitter(24, 60)
    const out = s.push('word '.repeat(30))
    expect(out.length).toBeGreaterThan(0)
    expect(out[0].length).toBeLessThanOrEqual(60)
  })
})
