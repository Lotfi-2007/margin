import { randomUUID } from 'crypto'
import type { Risk } from './risk'
import type { Decision } from './runner'

export interface PendingApproval {
  id: string
  agentId: string
  agentText: string
  tool: string
  description: string
  details: string
  reason: string
  risk: Risk
}

export interface PendingWait {
  id: string
  agentId: string
  message: string
}

/** Approvals and "Next" waits that block agents until the user answers in the pill. */
export class ApprovalQueue {
  private approvals = new Map<string, { item: PendingApproval; resolve: (d: Decision) => void }>()
  private waits = new Map<string, { item: PendingWait; resolve: () => void; reject: (e: Error) => void }>()

  constructor(private readonly onChange: (approvals: PendingApproval[], waits: PendingWait[]) => void) {}

  request(item: Omit<PendingApproval, 'id'>): Promise<Decision> {
    const id = randomUUID().slice(0, 8)
    return new Promise((resolve) => {
      this.approvals.set(id, { item: { ...item, id }, resolve })
      this.emit()
    })
  }

  answer(id: string, d: Decision): void {
    const a = this.approvals.get(id)
    if (!a) return
    this.approvals.delete(id)
    a.resolve(d)
    this.emit()
  }

  wait(agentId: string, message: string): Promise<void> {
    const id = randomUUID().slice(0, 8)
    return new Promise((resolve, reject) => {
      this.waits.set(id, { item: { id, agentId, message }, resolve, reject })
      this.emit()
    })
  }

  continue(id: string, stop = false): void {
    const w = this.waits.get(id)
    if (!w) return
    this.waits.delete(id)
    if (stop) w.reject(new DOMException('Stopped by the user', 'AbortError'))
    else w.resolve()
    this.emit()
  }

  /** The user changed their mind about what an agent is waiting on: its request is off, and it hears why. */
  redirect(agentId: string, note: string): void {
    for (const [id, a] of this.approvals) if (a.item.agentId === agentId) {
      this.approvals.delete(id)
      a.resolve({ decision: 'deny', note })
    }
    for (const [id, w] of this.waits) if (w.item.agentId === agentId) {
      this.waits.delete(id)
      w.resolve()
    }
    this.emit()
  }

  /** Denies everything an agent is waiting on (when it is cancelled). */
  dropAgent(agentId: string): void {
    for (const [id, a] of this.approvals) if (a.item.agentId === agentId) {
      this.approvals.delete(id)
      a.resolve({ decision: 'deny', note: 'The task was cancelled.' })
    }
    for (const [id, w] of this.waits) if (w.item.agentId === agentId) {
      this.waits.delete(id)
      w.reject(new DOMException('Cancelled', 'AbortError'))
    }
    this.emit()
  }

  pending(): { approvals: PendingApproval[]; waits: PendingWait[] } {
    return { approvals: [...this.approvals.values()].map((a) => a.item), waits: [...this.waits.values()].map((w) => w.item) }
  }

  private emit(): void {
    const p = this.pending()
    this.onChange(p.approvals, p.waits)
  }
}
