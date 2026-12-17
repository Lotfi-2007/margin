import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { getHistory, getUsage } from '../services'
import { reopenConversation } from '../ask/pipeline'
import { broadcast } from '../windows'

export function registerHistoryIpc(): void {
  ipcMain.handle(IPC.historyList, (_e, limit?: number) => getHistory().list(limit ?? 50))
  ipcMain.handle(IPC.historyOpen, (_e, id: string) => {
    const conv = getHistory().get(id)
    if (conv) reopenConversation(conv)
    return Boolean(conv)
  })
  ipcMain.handle(IPC.historyClear, () => {
    getHistory().clear()
    broadcast(IPC.historyList, [])
    return []
  })
  ipcMain.handle(IPC.usageGet, () => getUsage().totals())
  ipcMain.handle('usage:reset', () => {
    getUsage().reset()
    return getUsage().totals()
  })
}
