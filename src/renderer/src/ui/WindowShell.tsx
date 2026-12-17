import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { IPC } from '@shared/ipc'
import type { WindowControl } from '@shared/chrome'
import { IconButton } from './Button'

function control(action: WindowControl): void {
  window.margin?.send(IPC.winControl, action)
}

/** Plays the maximize/restore morph whenever the maximized state flips. */
function useMorph(maximized: boolean): boolean {
  const [morph, setMorph] = useState(false)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setMorph(true)
    const t = setTimeout(() => setMorph(false), 300)
    return () => clearTimeout(t)
  }, [maximized])
  return morph
}

/** Whether this window is maximized, kept in sync with the main process (for the maximize/restore icon). */
export function useMaximized(): boolean {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    const api = window.margin
    if (!api) return
    api.invoke(IPC.winWatch).then((s) => setMaximized(!!s?.maximized)).catch(() => {})
    return api.on(IPC.winState, (s) => setMaximized(!!s?.maximized))
  }, [])
  return maximized
}

export interface WindowShellProps {
  title: ReactNode
  /** Window-specific buttons shown before the window controls (2D/3D switch, pin, export). */
  toolbar?: ReactNode
  /** Which window controls to show. All on by default. */
  controls?: { minimize?: boolean; maximize?: boolean; close?: boolean }
  /** Replaces the default close (e.g. a panel that closes its pair). */
  onClose?: () => void
  /** Runs before minimize or maximize; call `go` when ready (lets a window animate out first). */
  beforeControl?: (action: 'minimize' | 'maximize', go: () => void) => void
  /** Pinned bottom area (ask field, actions). */
  footer?: ReactNode
  /** Fill the shell with the plain surface or the drawing paper. */
  surface?: 'surface' | 'paper'
  className?: string
  children: ReactNode
}

/**
 * The frame every Margin window shares: a draggable header with the title, the window's own toolbar and
 * minimize / maximize-restore / close, then the body and an optional footer.
 */
export function WindowShell({ title, toolbar, controls = {}, onClose, beforeControl, footer, surface = 'surface', className, children }: WindowShellProps): ReactElement {
  const maximized = useMaximized()
  const morph = useMorph(maximized)
  const run = (a: 'minimize' | 'maximize'): void => (beforeControl ? beforeControl(a, () => control(a)) : control(a))
  const { minimize = true, maximize = true, close = true } = controls
  const hasControls = minimize || maximize || close
  return (
    <div className={`m-window m-window--${surface}${maximized ? ' is-maximized' : ''}${morph ? ' is-morphing' : ''}${className ? ` ${className}` : ''}`}>
      <header className="m-window__header" onDoubleClick={(e) => maximize && e.target === e.currentTarget && run('maximize')}>
        <h1 className="m-window__title">{title}</h1>
        {toolbar && <div className="m-window__toolbar">{toolbar}</div>}
        {toolbar && hasControls && <span className="m-window__divider" aria-hidden="true" />}
        {hasControls && (
          <div className="m-window__controls">
            {minimize && <IconButton icon="minimize" label="Minimize" onClick={() => run('minimize')} />}
            {maximize && <IconButton icon={maximized ? 'restore' : 'maximize'} label={maximized ? 'Restore' : 'Maximize'} onClick={() => run('maximize')} />}
            {close && <IconButton icon="close" label="Close" className="m-window__close" onClick={() => (onClose ? onClose() : control('close'))} />}
          </div>
        )}
      </header>
      <div className="m-window__body">{children}</div>
      {footer && <footer className="m-window__footer">{footer}</footer>}
    </div>
  )
}
