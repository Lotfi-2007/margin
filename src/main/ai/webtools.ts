import { DEEPSEEK_BASE } from './deepseek'

const MAX_FETCH_CHARS = 20_000

async function post(key: string, path: string, body: object, fetchImpl: typeof fetch, what: string): Promise<any> {
  let res: Response
  try {
    res = await fetchImpl(`${DEEPSEEK_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body)
    })
  } catch {
    throw new Error(`Web ${what} failed: couldn't reach DeepSeek.`)
  }
  if (!res.ok) {
    let msg = String(res.status)
    try {
      msg = (await res.json())?.error?.message ?? msg
    } catch {
      /* ignore */
    }
    throw new Error(`Web ${what} failed (${msg}).`)
  }
  return res.json()
}

/** DeepSeek Search API: live web results for a query. */
export async function webSearch(
  key: string,
  query: string,
  count = 8,
  fetchImpl: typeof fetch = fetch
): Promise<{ title: string; url: string; summary: string }[]> {
  const j = await post(key, '/v1/tools/search', { query: query.slice(0, 128), count }, fetchImpl, 'search')
  return (j.results ?? []).map((r: any) => ({ title: r.title ?? '', url: r.url ?? '', summary: r.summary || r.snippet || '' }))
}

/** DeepSeek Fetch API: one page as Markdown. */
export async function webFetch(
  key: string,
  url: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ title: string; content: string }> {
  const j = await post(key, '/v1/tools/fetch', { url }, fetchImpl, 'fetch')
  let content = String(j.content ?? '')
  if (content.length > MAX_FETCH_CHARS) content = content.slice(0, MAX_FETCH_CHARS) + '\n…(truncated)'
  return { title: String(j.title ?? ''), content }
}
