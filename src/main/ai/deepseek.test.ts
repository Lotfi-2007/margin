import { describe, expect, it } from 'vitest'
import { parseSSE } from './sse'
import { streamChat, DeepSeekError, type StreamEvent } from './deepseek'
import { costOf, isPeak, UsageLedger } from './cost'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

describe('parseSSE', () => {
  it('returns data payloads across chunk boundaries and ignores [DONE]', () => {
    const state = { buf: '' }
    expect(parseSSE('data: {"a":1}\n\ndata: {"b"', state)).toEqual(['{"a":1}'])
    expect(parseSSE(':2}\n\ndata: [DONE]\n\n', state)).toEqual(['{"b":2}'])
  })

  it('handles CRLF line endings and keep-alive comments', () => {
    const state = { buf: '' }
    expect(parseSSE(': keep-alive\r\n\r\ndata: {"x":1}\r\n\r\n', state)).toEqual(['{"x":1}'])
  })
})

function sseResponse(events: object[], status = 200): Response {
  const body = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n'
  const enc = new TextEncoder()
  // Split into awkward chunks to exercise buffering.
  const bytes = enc.encode(body)
  const stream = new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7))
      c.close()
    }
  })
  return new Response(stream, { status, headers: { 'content-type': 'text/event-stream' } })
}

async function collect(gen: AsyncGenerator<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = []
  for await (const e of gen) out.push(e)
  return out
}

describe('streamChat', () => {
  it('streams text, accumulates tool calls by index and reports usage', async () => {
    let sentBody: any
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sentBody = JSON.parse(String(init.body))
      return sseResponse([
        { choices: [{ index: 0, delta: { content: 'Hel' } }] },
        { choices: [{ index: 0, delta: { content: 'lo' } }] },
        { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'look', arguments: '' } }] } }] },
        { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '{"why":' } }] } }] },
        { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"x"}' } }] } }] },
        { choices: [{ index: 0, delta: { tool_calls: [{ index: 1, id: 'c2', type: 'function', function: { name: 'open', arguments: '{}' } }] } }] },
        { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
        { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, prompt_cache_hit_tokens: 4, prompt_cache_miss_tokens: 6 } }
      ])
    }) as unknown as typeof fetch

    const events = await collect(
      streamChat({ key: 'k', model: 'deepseek-flash', messages: [{ role: 'user', content: 'hi' }], effort: 'none', fetchImpl })
    )
    expect(sentBody).toMatchObject({ model: 'deepseek-flash', stream: true, reasoning_effort: 'none', stream_options: { include_usage: true } })
    expect(events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join('')).toBe('Hello')
    expect(events.find((e) => e.type === 'tool_calls')).toEqual({
      type: 'tool_calls',
      calls: [
        { id: 'c1', name: 'look', arguments: '{"why":"x"}' },
        { id: 'c2', name: 'open', arguments: '{}' }
      ]
    })
    expect(events.find((e) => e.type === 'usage')).toMatchObject({ usage: { prompt_tokens: 10 } })
    expect(events.at(-1)).toEqual({ type: 'done' })
  })

  it('emits reasoning deltas separately', async () => {
    const fetchImpl = (async () =>
      sseResponse([{ choices: [{ index: 0, delta: { reasoning_content: 'think' } }] }])) as unknown as typeof fetch
    const events = await collect(streamChat({ key: 'k', model: 'deepseek-flash', messages: [], effort: 'low', fetchImpl }))
    expect(events[0]).toEqual({ type: 'reasoning', delta: 'think' })
  })

  it('surfaces HTTP errors with the server message', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: 'Authentication Fails' } }), { status: 401 })) as unknown as typeof fetch
    const run = collect(streamChat({ key: 'bad', model: 'deepseek-flash', messages: [], effort: 'none', fetchImpl }))
    await expect(run).rejects.toBeInstanceOf(DeepSeekError)
    await expect(
      collect(streamChat({ key: 'bad', model: 'deepseek-flash', messages: [], effort: 'none', fetchImpl }))
    ).rejects.toThrow(/Authentication Fails/)
  })

  it('surfaces network failures as DeepSeekError', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    await expect(
      collect(streamChat({ key: 'k', model: 'deepseek-flash', messages: [], effort: 'none', fetchImpl }))
    ).rejects.toThrow(/reach DeepSeek/)
  })
})

describe('cost', () => {
  const usage = {
    prompt_tokens: 2_000_000,
    completion_tokens: 1_000_000,
    prompt_cache_hit_tokens: 1_000_000,
    prompt_cache_miss_tokens: 1_000_000
  }

  it('detects peak hours (01-04, 06-10 UTC, weekdays)', () => {
    expect(isPeak(new Date('2026-11-02T07:30:00Z'))).toBe(true) // Monday
    expect(isPeak(new Date('2026-11-02T05:00:00Z'))).toBe(false)
    expect(isPeak(new Date('2026-11-07T07:30:00Z'))).toBe(false) // Saturday
  })

  it('prices flash at peak and off-peak', () => {
    expect(costOf('deepseek-flash', usage, new Date('2026-11-02T07:30:00Z'))).toBeCloseTo(0.006 + 0.3 + 1.2)
    expect(costOf('deepseek-flash', usage, new Date('2026-11-07T07:30:00Z'))).toBeCloseTo(0.003 + 0.15 + 0.6)
  })

  it('prices pro', () => {
    expect(costOf('deepseek-v4-pro', usage, new Date('2026-11-02T07:30:00Z'))).toBeCloseTo(0.044 + 1.32 + 3.96)
  })

  it('treats missing cache split as all misses', () => {
    expect(costOf('deepseek-flash', { prompt_tokens: 1_000_000, completion_tokens: 0 }, new Date('2026-11-02T07:30:00Z'))).toBeCloseTo(0.3)
  })

  it('ledger accumulates and persists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'margin-usage-'))
    const l = new UsageLedger(dir, () => new Date('2026-11-07T12:00:00Z'))
    l.add('deepseek-flash', { prompt_tokens: 100, completion_tokens: 50 })
    l.add('deepseek-flash', { prompt_tokens: 100, completion_tokens: 50 })
    const t = new UsageLedger(dir).totals()
    expect(t.tokensIn).toBe(200)
    expect(t.tokensOut).toBe(100)
    expect(t.usd).toBeGreaterThan(0)
  })

  it('ledger keeps a daily record split by answers and agents', () => {
    const dir = mkdtempSync(join(tmpdir(), 'margin-usage-'))
    let now = new Date(2026, 10, 6, 12)
    const l = new UsageLedger(dir, () => now)
    l.add('deepseek-flash', { prompt_tokens: 1000, completion_tokens: 500, prompt_cache_hit_tokens: 800 })
    l.add('deepseek-v4-pro', { prompt_tokens: 1000, completion_tokens: 500 }, 'agent')
    now = new Date(2026, 10, 7, 12)
    l.add('deepseek-flash', { prompt_tokens: 1000, completion_tokens: 500 })
    const t = new UsageLedger(dir).totals()
    expect(t.days?.map((d) => d.day)).toEqual(['2026-11-06', '2026-11-07'])
    expect(t.days?.[0].agent).toBeGreaterThan(0)
    expect(t.byKind!.ask + t.byKind!.agent).toBeCloseTo(t.usd)
    expect(Object.keys(t.byModel ?? {})).toEqual(['deepseek-flash', 'deepseek-v4-pro'])
    expect(t.cacheHit).toBe(800)
    expect(t.savedUsd).toBeGreaterThan(0)
    expect(t.days?.[0].providers?.deepseek?.models['deepseek-v4-pro'].tokensOut).toBe(500)
    expect(t.days?.[0].hours?.[12]).toBeTruthy()
  })

  it('ledger books voice as Deepgram minutes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'margin-usage-'))
    const l = new UsageLedger(dir, () => new Date(2026, 10, 6, 9))
    l.addVoice(120)
    const t = l.totals()
    expect(t.days?.[0].voice).toBeCloseTo(0.0154)
    expect(t.days?.[0].providers?.deepgram?.seconds).toBe(120)
    expect(t.usd).toBeCloseTo(0.0154)
  })
})
