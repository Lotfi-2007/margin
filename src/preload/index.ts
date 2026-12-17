import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

const api = {
  invoke: (channel: string, payload?: unknown): Promise<any> => ipcRenderer.invoke(channel, payload),
  send: (channel: string, payload?: unknown): void => ipcRenderer.send(channel, payload),
  on: (channel: string, cb: (payload: any) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: unknown): void => cb(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

contextBridge.exposeInMainWorld('margin', api)

export type MarginApi = typeof api
