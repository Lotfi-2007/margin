/** "Pause Margin for 1 hour" from the tray: the talk keys and Ctrl+Alt+X do nothing until it ends. */
let until = 0
let timer: NodeJS.Timeout | null = null
const listeners = new Set<() => void>()

export function isPaused(): boolean {
  return Date.now() < until
}

export function pausedUntil(): number {
  return isPaused() ? until : 0
}

export function pauseFor(ms: number): void {
  until = Date.now() + ms
  if (timer) clearTimeout(timer)
  timer = setTimeout(resume, ms)
  listeners.forEach((f) => f())
}

export function resume(): void {
  until = 0
  if (timer) clearTimeout(timer)
  timer = null
  listeners.forEach((f) => f())
}

export function onPauseChange(f: () => void): void {
  listeners.add(f)
}
