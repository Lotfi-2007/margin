import { describe, expect, it } from 'vitest'
import { ApprovalQueue } from './approvals'

const item = { agentId: 'a1', agentText: 't', tool: 'delete_path', description: 'Deleting x', details: 'x', reason: 'Deleting files', risk: 'always' as const }

describe('ApprovalQueue', () => {
  it('blocks until answered and reports pending items', async () => {
    const changes: number[] = []
    const q = new ApprovalQueue((a) => changes.push(a.length))
    const p = q.request(item)
    const [pending] = q.pending().approvals
    expect(pending.description).toBe('Deleting x')
    q.answer(pending.id, { decision: 'deny', note: 'no' })
    await expect(p).resolves.toEqual({ decision: 'deny', note: 'no' })
    expect(changes).toEqual([1, 0])
  })

  it('denies everything for a cancelled agent', async () => {
    const q = new ApprovalQueue(() => {})
    const p = q.request(item)
    const w = q.wait('a1', 'next?')
    q.dropAgent('a1')
    await expect(p).resolves.toMatchObject({ decision: 'deny' })
    await expect(w).rejects.toThrow()
    expect(q.pending()).toEqual({ approvals: [], waits: [] })
  })

  it('resolves a wait on Next and rejects on Stop', async () => {
    const q = new ApprovalQueue(() => {})
    const next = q.wait('a1', 'step 1')
    q.continue(q.pending().waits[0].id)
    await expect(next).resolves.toBeUndefined()
    const stop = q.wait('a1', 'step 2')
    q.continue(q.pending().waits[0].id, true)
    await expect(stop).rejects.toThrow(/Stopped/)
  })
})
