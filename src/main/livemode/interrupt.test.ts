import { describe, expect, it } from 'vitest'
import { bareStop, isFiller, judge, type Verdict } from './interrupt'

const words = (t: string, confidence = 0.9): { word: string; confidence: number }[] => t.split(/\s+/).filter(Boolean).map((word) => ({ word, confidence }))
type Row = [string, string, boolean, boolean, Verdict, number?]

describe('judge', () => {
  it.each<Row>([
    ['stop', '', false, false, 'stop'],
    ['Wait,', '', false, false, 'stop'],
    ['no', '', false, false, 'stop'],
    ['cancel', '', false, false, 'stop'],
    ['arrête', '', false, false, 'stop'],
    ['attends', '', false, false, 'stop'],
    ['hold on', '', false, false, 'stop'],
    ['okay stop', '', false, false, 'stop'],
    ['no the other one', '', false, false, 'stop'],
    ['stop', 'press stop to finish', false, false, 'wait'],
    ['press stop to finish', 'press stop to finish', false, true, 'ignore'],
    ['Click the blue button', "To save it, click the blue button at the top.", false, false, 'ignore'],
    ['It shows', 'This is a list. It shows many rows.', false, false, 'wait'],
    ['It shows', 'This is a list. It shows many rows.', false, true, 'ignore'],
    ['what rows', 'This is a list. It shows many rows.', false, false, 'interrupt'],
    ['mm', '', false, true, 'ignore'],
    ['uh huh', '', false, true, 'ignore'],
    ['yeah okay', '', false, true, 'ignore'],
    ['yeah', '', true, true, 'interrupt'],
    ['no', '', true, true, 'interrupt'],
    ['stop', '', true, false, 'stop'],
    ['what', '', false, false, 'wait'],
    ['what about this', '', false, false, 'interrupt'],
    ['what about', '', false, false, 'wait', 0.3],
    ['what about', '', false, true, 'ignore', 0.3],
    ['why', '', false, true, 'interrupt'],
    ['', '', false, true, 'ignore'],
    ['', '', false, false, 'wait']
  ])('"%s" while saying "%s" (asked %s, final %s) -> %s', (heard, spoken, asked, final, want, conf) => {
    expect(judge({ words: words(heard, conf), spoken, asked, final })).toBe(want)
  })
})

it('knows fillers from words', () => {
  expect(isFiller(['Mm-hmm.'])).toBe(true)
  expect(isFiller(['okay', 'open', 'chrome'])).toBe(false)
  expect(isFiller([])).toBe(true)
})

it('tells a bare stop from a correction', () => {
  expect(bareStop('Stop.')).toBe('halt')
  expect(bareStop('okay stop stop')).toBe('halt')
  expect(bareStop('stop the task')).toBe('halt')
  expect(bareStop('never mind')).toBe('halt')
  expect(bareStop('wait')).toBe('pause')
  expect(bareStop('hold on a second')).toBe('pause')
  expect(bareStop('no no no')).toBe('pause')
  expect(bareStop('no the other one')).toBeNull()
  expect(bareStop('stop listening')).toBeNull()
  expect(bareStop('yeah')).toBeNull()
})
