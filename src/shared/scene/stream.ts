import { parseLine } from './parser'
import type { SceneOp } from './types'

/** Turns a streamed text response into scene ops, one complete line at a time. */
export class SceneLineStream {
  private buf = ''

  push(chunk: string): SceneOp[] {
    this.buf += chunk
    const lines = this.buf.split('\n')
    this.buf = lines.pop() ?? ''
    return parseAll(lines)
  }

  end(): SceneOp[] {
    const rest = this.buf
    this.buf = ''
    return parseAll([rest])
  }
}

function parseAll(lines: string[]): SceneOp[] {
  const ops: SceneOp[] = []
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '')
    if (line.trim().startsWith('```')) continue
    const op = parseLine(line)
    if (op) ops.push(op)
  }
  return ops
}
