const AGENT_MARK = '[[AGENT]]'

export interface ExplainerChunk {
  textDelta: string
  chips: string[]
  agent: boolean
}

/**
 * Incrementally splits the explainer stream into explanation text (streamed as early as possible),
 * follow-up chips (`>> text` lines), and the `[[AGENT]]` hand-off marker (first line only).
 */
export class ExplainerParser {
  private buf = ''
  private emitted = 0
  private firstLine = true
  private agent = false

  push(delta: string): ExplainerChunk {
    const out: ExplainerChunk = { textDelta: '', chips: [], agent: this.agent }
    if (this.agent) return out
    this.buf += delta
    let idx: number
    while ((idx = this.buf.indexOf('\n')) !== -1) {
      const line = this.buf.slice(0, idx)
      this.buf = this.buf.slice(idx + 1)
      this.completeLine(line, true, out)
      if (this.agent) return out
    }
    this.partial(out)
    return out
  }

  end(): ExplainerChunk {
    const out: ExplainerChunk = { textDelta: '', chips: [], agent: this.agent }
    if (!this.agent && this.buf) this.completeLine(this.buf, false, out)
    this.buf = ''
    return out
  }

  private completeLine(line: string, newline: boolean, out: ExplainerChunk): void {
    const clean = line.replace(/\r$/, '')
    if (clean.trim() === AGENT_MARK) {
      // Only a first-line marker hands off to an agent; a late one is dropped so it never shows as text.
      if (this.firstLine) {
        this.agent = true
        out.agent = true
      }
      this.emitted = 0
      return
    }
    this.firstLine = false
    if (clean.startsWith('>>')) {
      const chip = clean.slice(2).trim()
      if (chip) out.chips.push(chip)
    } else {
      out.textDelta += clean.slice(this.emitted) + (newline ? '\n' : '')
    }
    this.emitted = 0
  }

  private partial(out: ExplainerChunk): void {
    const b = this.buf
    if (!b) return
    const maybeAgent = AGENT_MARK.startsWith(b.trimStart())
    const maybeChip = b === '>' || b.startsWith('>>')
    if (maybeAgent || maybeChip) return
    out.textDelta += b.slice(this.emitted)
    this.emitted = b.length
  }
}
