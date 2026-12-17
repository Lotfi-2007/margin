export {}

declare global {
  interface Window {
    margin: {
      invoke: (channel: string, payload?: unknown) => Promise<any>
      send: (channel: string, payload?: unknown) => void
      on: (channel: string, cb: (payload: any) => void) => () => void
    }
  }
}
