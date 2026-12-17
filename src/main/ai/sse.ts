/** Extracts complete `data:` payloads from a server-sent-events stream, buffering partial events. */
export function parseSSE(chunk: string, state: { buf: string }): string[] {
  state.buf += chunk.replace(/\r\n/g, '\n')
  const out: string[] = []
  let idx: number
  while ((idx = state.buf.indexOf('\n\n')) !== -1) {
    const event = state.buf.slice(0, idx)
    state.buf = state.buf.slice(idx + 2)
    const data = event
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).replace(/^ /, ''))
      .join('\n')
    if (data && data !== '[DONE]') out.push(data)
  }
  return out
}
