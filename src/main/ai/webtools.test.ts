import { describe, expect, it } from 'vitest'
import { webFetch, webSearch } from './webtools'

describe('webSearch', () => {
  it('posts the query and maps results to title/url/summary', async () => {
    let call: { url: string; body: any; auth: string } | null = null
    const fetchImpl = (async (url: string, init: RequestInit) => {
      call = { url, body: JSON.parse(String(init.body)), auth: (init.headers as Record<string, string>).Authorization }
      return new Response(
        JSON.stringify({ results: [{ title: 'T', url: 'https://x.dev', summary: 'S', snippet: 'sn', rerank_score: 2 }] })
      )
    }) as unknown as typeof fetch
    const r = await webSearch('key', 'best mics', 5, fetchImpl)
    expect(call).toEqual({ url: 'https://api.deepseek.com/v1/tools/search', body: { query: 'best mics', count: 5 }, auth: 'Bearer key' })
    expect(r).toEqual([{ title: 'T', url: 'https://x.dev', summary: 'S' }])
  })

  it('truncates queries to the 128-character limit', async () => {
    let body: any
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body))
      return new Response(JSON.stringify({ results: [] }))
    }) as unknown as typeof fetch
    await webSearch('k', 'q'.repeat(300), 3, fetchImpl)
    expect(body.query.length).toBe(128)
  })

  it('throws a readable error on failure', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch
    await expect(webSearch('k', 'x', 3, fetchImpl)).rejects.toThrow(/search failed/i)
  })
})

describe('webFetch', () => {
  it('returns title and markdown content, capped in length', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ title: 'Page', content: 'a'.repeat(50_000) }))) as unknown as typeof fetch
    const r = await webFetch('k', 'https://x.dev', fetchImpl)
    expect(r.title).toBe('Page')
    expect(r.content.length).toBeLessThanOrEqual(20_100)
  })
})
