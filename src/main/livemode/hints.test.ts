import { describe, expect, it } from 'vitest'
import { hintTerms, soundsLike, withRecent } from './hints'

const line = (l: number, text: string) => text.split(' ').map((t, i) => ({ t, x: i * 10, y: l * 20, w: 9, h: 10, l }))
const screen = (lines: string[], elements: string[] = [], title = '') => hintTerms({ title, elements, words: lines.flatMap((t, i) => line(i, t)) })

describe('soundsLike', () => {
  const names = ['Adan', 'Aheme Salim', 'Munir', 'Yacine', 'Khadidja', 'Relatives', 'Discord']
  it.each([
    ['Now, um, go to Ahem.', { Ahem: ['Aheme Salim'] }],
    ['Go to Yasin', { Yasin: ['Yacine'] }],
    ['open the chat with Kadija', { Kadija: ['Khadidja'] }],
    ['go to Adan', {}],
    ['go to the relatives folder', {}],
    ['close this tab and open YouTube', {}]
  ])('"%s"', (said, want) => expect(Object.fromEntries(soundsLike(said, names))).toEqual(want))
})

describe('hintTerms', () => {
  it('picks the names on the screen, written as they are there', () => {
    const t = screen(['Yacine', 'ok see you tomorrow', 'Karim Bouzid', 'typing a message to Khadidja about DeepSeek', 'Everything Is An AD Now by Dubibubi'], ['Relatives', 'Search', 'Quillcraft - Visual Studio Code'], 'Telegram')
    expect(t).toEqual(expect.arrayContaining(['Yacine', 'Karim Bouzid', 'Khadidja', 'DeepSeek', 'Dubibubi', 'Relatives', 'Quillcraft', 'Telegram', 'Visual Studio Code']))
    expect(t).not.toEqual(expect.arrayContaining(['Search']))
    expect(t.join(' ')).not.toMatch(/tomorrow|typing|message|Everything/)
  })

  it('leaves out what is private or no word at all', () => {
    const t = screen(['someone@Mail.com', 'https://Example.com/Path', 'Card 4417 Code AB12CD', 'C:\\Users\\Someone', '+213 555 12 34', 'Xk', 'Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'Yacine,'])
    expect(t).toEqual(['Yacine', 'Margin'])
  })

  it('stays well inside what Deepgram takes, best ones first', () => {
    const many = Array.from({ length: 300 }, (_, i) => `Zorb${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}anko`)
    const t = screen(many, [], 'Telegram')
    expect(t.length).toBeLessThanOrEqual(60)
    expect(t.join('').length).toBeLessThan(900)
    expect(t).toContain('Telegram')
    expect(new Set(t.map((x) => x.toLowerCase())).size).toBe(t.length)
  })

  it('keeps names seen a moment ago, after the ones on the screen now', () => {
    expect(withRecent(['Brave', 'Margin'], ['Yacine', 'brave', 'Margin'])).toEqual(['Brave', 'Margin', 'Yacine'])
    const long = Array.from({ length: 200 }, (_, i) => `Name${i}`)
    const t = withRecent(['Brave'], long)
    expect(t[0]).toBe('Brave')
    expect(t.length).toBeLessThanOrEqual(90)
    expect(t.join('').length).toBeLessThanOrEqual(1000)
  })

  it('knows its own name even on an empty screen', () => expect(screen([])).toEqual(['Margin']))
})
