import { useEffect, useRef, useState, type ReactElement } from 'react'
import { IPC } from '@shared/ipc'
import { Badge, Button, Icon, IconButton, Input } from '../ui'

export interface ApprovalView {
  id: string
  agentText: string
  description: string
  details: string
  reason: string
  risk: 'ask' | 'always'
}

export interface WaitView {
  id: string
  message: string
}

const LONG_DETAILS = 180

/**
 * An agent asking before a sensitive action. Risk first: what will happen in plain words, exactly what changes,
 * which task it is for, then allow once, allow for the rest of the task, or deny with an optional note.
 * High-risk actions ("always asks") start with Deny focused, so Enter never approves them by accident.
 */
export function ApprovalCard({ item, index = 1, total = 1 }: { item: ApprovalView; index?: number; total?: number }): ReactElement {
  const [note, setNote] = useState('')
  const [noting, setNoting] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const allowRef = useRef<HTMLButtonElement>(null)
  const denyRef = useRef<HTMLButtonElement>(null)
  const high = item.risk === 'always'
  const long = item.details.length > LONG_DETAILS || item.details.split('\n').length > 4

  useEffect(() => {
    ;(high ? denyRef : allowRef).current?.focus()
  }, [item.id, high])

  const answer = (decision: 'allow' | 'always' | 'deny'): void => {
    setLeaving(true)
    // Let the card fade out before it disappears from the list.
    setTimeout(() => window.margin.send(IPC.approvalAnswer, { id: item.id, decision, note: note.trim() || undefined }), 140)
  }

  return (
    <div className={`ap${high ? ' is-high' : ''}${leaving ? ' is-leaving' : ''}`} role="group" aria-label="Margin needs your OK">
      <div className="ap-top">
        <span className="ap-icon" aria-hidden="true">
          <Icon name="warning" size={16} />
        </span>
        <span className="ap-head">Margin wants to</span>
        <Badge tone={high ? 'danger' : 'warning'} dot={false}>
          {high ? 'Always asks' : 'Needs your OK'}
        </Badge>
        {total > 1 && (
          <span className="ap-count">
            {index} of {total}
          </span>
        )}
      </div>

      <div className="ap-what">{item.description}</div>

      {item.details && (
        <div className={`ap-details${long && !showAll ? ' is-clipped' : ''}`}>
          <pre>{item.details}</pre>
          {long && (
            <button type="button" className="ap-more" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show less' : 'Show everything'}
            </button>
          )}
        </div>
      )}

      <div className="ap-why">
        <span>{item.reason.replace(/\.$/, '')}.</span>
        <span className="ap-task">For “{item.agentText.slice(0, 90)}”</span>
      </div>

      {noting ? (
        <div className="ap-note">
          <Input
            autoFocus
            aria-label="What should Margin do instead"
            placeholder="What should Margin do instead? (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') answer('deny')
              if (e.key === 'Escape') {
                e.stopPropagation()
                setNoting(false)
              }
            }}
          />
          <div className="ap-buttons">
            <Button variant="danger" size="sm" onClick={() => answer('deny')}>
              Deny
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setNoting(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <div className="ap-buttons">
          <Button ref={allowRef} variant="primary" size="sm" onClick={() => answer('allow')}>
            Allow once
          </Button>
          {!high && (
            <Button size="sm" onClick={() => answer('always')}>
              Allow for this task
            </Button>
          )}
          <span className="ap-spacer" />
          <Button ref={denyRef} variant="ghost" size="sm" onClick={() => answer('deny')}>
            Deny
          </Button>
          <IconButton icon="note" label="Deny with a note" size="sm" onClick={() => setNoting(true)} />
        </div>
      )}
    </div>
  )
}

/** An agent guiding you step by step, waiting for you to do something before it carries on. */
export function WaitCard({ item }: { item: WaitView }): ReactElement {
  return (
    <div className="ap is-wait" role="group" aria-label="Margin is waiting for you">
      <div className="ap-top">
        <span className="ap-icon is-info" aria-hidden="true">
          <Icon name="info" size={16} />
        </span>
        <span className="ap-head">Your turn</span>
      </div>
      <div className="ap-what">{item.message}</div>
      <div className="ap-buttons">
        <Button variant="primary" size="sm" autoFocus onClick={() => window.margin.send(IPC.waitAnswer, { id: item.id })}>
          Done, next step
        </Button>
        <span className="ap-spacer" />
        <Button size="sm" variant="ghost" onClick={() => window.margin.send(IPC.waitAnswer, { id: item.id, stop: true })}>
          Stop guiding
        </Button>
      </div>
    </div>
  )
}
