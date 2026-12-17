import { Component, type ErrorInfo, type ReactNode } from 'react'

/** Sends a page error to the main process, which writes it to margin.log. */
export function reportError(kind: string, error: unknown, extra = ''): void {
  try {
    const e = error as { message?: string; stack?: string } | undefined
    const text = `${kind}: ${e?.message ?? String(error)}\n${e?.stack ?? ''}${extra ? `\n${extra}` : ''}`
    window.margin?.send('renderer:error', text.slice(0, 4000))
  } catch {
    /* reporting must never throw */
  }
}

let installed = false

/** Errors outside React (event handlers, promises) used to vanish without a trace: log them too. */
export function installErrorReporting(): void {
  if (installed) return
  installed = true
  window.addEventListener('error', (e) => reportError('error', e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => reportError('unhandled promise', e.reason))
}

interface Props {
  children: ReactNode
  /** Shown if the content keeps failing. */
  fallback: (retry: () => void) => ReactNode
  /** Called after the content was restarted, so the window around it can reset too. */
  onRecover?: () => void
}

interface State {
  /** Bumped to remount the children from scratch. */
  round: number
  failed: boolean
}

/**
 * Without this, one error while drawing (bad data from a model, a state nobody thought of) removed the whole notch
 * until Margin was restarted. Now the error is logged, the content starts again clean, and only if it keeps failing
 * does a small "something went wrong" stay, with a way to try again.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { round: 0, failed: false }
  private recent: number[] = []
  private timer: ReturnType<typeof setTimeout> | null = null

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportError('render', error, info.componentStack ?? '')
    const now = Date.now()
    this.recent = this.recent.filter((t) => now - t < 30_000)
    this.recent.push(now)
    // Three failures in half a minute: stop restarting and show the fallback.
    if (this.recent.length >= 3) return
    this.timer = setTimeout(this.retry, 500)
  }

  componentWillUnmount(): void {
    if (this.timer) clearTimeout(this.timer)
  }

  private retry = (): void => {
    this.setState((s) => ({ round: s.round + 1, failed: false }))
    this.props.onRecover?.()
  }

  render(): ReactNode {
    if (this.state.failed) {
      return this.recent.length >= 3
        ? this.props.fallback(() => {
            this.recent = []
            this.retry()
          })
        : null
    }
    return <div key={this.state.round} style={{ display: 'contents' }}>{this.props.children}</div>
  }
}
