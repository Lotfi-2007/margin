import { cloneElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Icon, type IconName } from './icons'

/** Hover/focus tooltip shown after a short delay, placed below the target (above when `side="top"`). */
export function Tooltip({ label, shortcut, side = 'bottom', children }: { label: string; shortcut?: string; side?: 'top' | 'bottom'; children: ReactElement<any> }): ReactElement {
  const [open, setOpen] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const id = useId()
  const show = (): void => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(true), 450)
  }
  const hide = (): void => {
    window.clearTimeout(timer.current)
    setOpen(false)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <span className="m-tooltip-anchor" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onMouseDown={hide}>
      {cloneElement(children, { 'aria-describedby': open ? id : undefined })}
      {open && (
        <span role="tooltip" id={id} className={`m-tooltip m-tooltip--${side}`}>
          {label}
          {shortcut && <kbd className="m-tooltip__kbd">{shortcut}</kbd>}
        </span>
      )}
    </span>
  )
}

/** A suggestion the user can click to ask next (follow-up chips). */
export function Chip({ children, onClick, disabled }: { children: ReactNode; onClick?: () => void; disabled?: boolean }): ReactElement {
  return (
    <button type="button" className="m-chip" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  )
}

export type BadgeTone = 'accent' | 'info' | 'warning' | 'success' | 'danger' | 'neutral'

/** Small status label: listening, working, needs your OK, done, error. */
export function Badge({ tone = 'neutral', dot = true, children }: { tone?: BadgeTone; dot?: boolean; children: ReactNode }): ReactElement {
  return (
    <span className={`m-badge m-badge--${tone}`}>
      {dot && <span className="m-badge__dot" aria-hidden="true" />}
      {children}
    </span>
  )
}

const TOAST_ICON: Record<'info' | 'success' | 'warning' | 'error', IconName> = { info: 'info', success: 'success', warning: 'warning', error: 'error' }

/** Inline notification card. Position it with the parent (e.g. bottom-right of a window). */
export function Toast({
  tone = 'info',
  children,
  action,
  onDismiss
}: {
  tone?: 'info' | 'success' | 'warning' | 'error'
  children: ReactNode
  action?: ReactNode
  onDismiss?: () => void
}): ReactElement {
  return (
    <div className={`m-toast m-toast--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={TOAST_ICON[tone]} size={16} className="m-toast__icon" />
      <div className="m-toast__body">{children}</div>
      {action}
      {onDismiss && (
        <button type="button" className="m-icon-btn m-icon-btn--ghost m-icon-btn--sm" aria-label="Dismiss" onClick={onDismiss}>
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  )
}
