/** Settings and API-key status for any window. */
import { useEffect, useState } from 'react'
import { IPC } from '@shared/ipc'
import type { KeyName, Settings } from '@shared/settings'

export function useSettings(): [Settings | null, (patch: Partial<Settings>) => void] {
  const [settings, setSettings] = useState<Settings | null>(null)
  useEffect(() => {
    void window.margin.invoke(IPC.settingsGet).then(setSettings)
    return window.margin.on(IPC.settingsChanged, setSettings)
  }, [])
  const update = (patch: Partial<Settings>): void => {
    void window.margin.invoke(IPC.settingsUpdate, patch).then(setSettings)
  }
  return [settings, update]
}

export function useKeyStatus(): Record<KeyName, boolean> {
  const [status, setStatus] = useState<Record<KeyName, boolean>>({ deepseek: false, deepgram: false, github: false })
  useEffect(() => {
    void window.margin.invoke(IPC.keysStatus).then(setStatus)
    return window.margin.on(IPC.keysStatus, setStatus)
  }, [])
  return status
}
