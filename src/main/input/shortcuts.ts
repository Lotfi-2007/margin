import { globalShortcut } from 'electron'
import type { WinHelper } from '../win/helper'
import { PushToTalk } from './hotkey'

export interface ShortcutHandlers {
  onTalkStart(): void
  onTalkStop(): void
  onTalkCancel(): void
  onAsk(): void
  /** Any mouse button pressed anywhere (used to clear screen marks). */
  onMouseDown?(): void
}

const MOUSE_VKS = new Set([0x01, 0x02, 0x04])

/** Wires hold-Ctrl+Alt (via the helper's key polling) and Ctrl+Alt+X. */
export function registerShortcuts(helper: WinHelper, h: ShortcutHandlers, askAccelerator: string): () => void {
  const ptt = new PushToTalk({ onStart: h.onTalkStart, onStop: h.onTalkStop, onCancel: h.onTalkCancel })
  const onKey = (vk: number, down: boolean): void => {
    if (down && MOUSE_VKS.has(vk)) h.onMouseDown?.()
    ptt.key(vk, down)
  }
  helper.on('key', onKey)
  const timer = setInterval(() => ptt.tick(), 15)

  let registered = false
  try {
    registered = globalShortcut.register(askAccelerator, h.onAsk)
  } catch {
    registered = false
  }
  if (!registered) console.warn(`[margin] could not register ${askAccelerator}; another app may be using it`)

  return () => {
    helper.off('key', onKey)
    clearInterval(timer)
    if (registered) globalShortcut.unregister(askAccelerator)
  }
}
