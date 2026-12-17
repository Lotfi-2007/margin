import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'

export interface Turn {
  question: string
  explanation: string
  /** Raw scene lines so the drawing can be re-rendered later. */
  sceneLines: string[]
}

export interface Conversation {
  id: string
  createdAt: number
  title: string
  turns: Turn[]
}

export interface ConversationSummary {
  id: string
  createdAt: number
  title: string
  turns: number
}

const ID = /^[\w-]{1,64}$/

/** Local conversation history. Screenshots are never stored: only whitelisted text fields are written. */
export class HistoryStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true })
  }

  save(conv: Conversation): void {
    if (!ID.test(conv.id)) throw new Error('invalid conversation id')
    const clean: Conversation = {
      id: conv.id,
      createdAt: conv.createdAt,
      title: String(conv.title ?? ''),
      turns: (conv.turns ?? []).map((t) => ({
        question: String(t.question ?? ''),
        explanation: String(t.explanation ?? ''),
        sceneLines: (t.sceneLines ?? []).map(String)
      }))
    }
    writeFileSync(join(this.dir, `${conv.id}.json`), JSON.stringify(clean))
  }

  get(id: string): Conversation | null {
    if (!ID.test(id)) return null
    const f = join(this.dir, `${id}.json`)
    if (!existsSync(f)) return null
    try {
      return JSON.parse(readFileSync(f, 'utf8'))
    } catch {
      return null
    }
  }

  list(limit = 20): ConversationSummary[] {
    const out: ConversationSummary[] = []
    for (const f of readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue
      const c = this.get(f.slice(0, -5))
      if (c) out.push({ id: c.id, createdAt: c.createdAt, title: c.title, turns: c.turns.length })
    }
    return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit)
  }

  clear(): void {
    for (const f of readdirSync(this.dir)) if (f.endsWith('.json')) rmSync(join(this.dir, f))
  }
}
