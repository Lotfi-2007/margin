import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ ipc: {} as Record<string, (e: unknown, p: any) => void>, sent: [] as [string, any][], ptt: [] as Buffer[], errors: [] as string[] }))
vi.mock('electron', () => ({ ipcMain: { on: (c: string, f: any) => (h.ipc[c] = f) } }))
vi.mock('../services', () => ({ getSettings: () => ({ getKey: () => 'k', get: () => ({ language: 'en', micDeviceId: 'mic1' }) }), getUsage: () => ({ addVoice: vi.fn() }) }))
vi.mock('../windows', () => ({ getPillWindow: () => ({ webContents: { send: (c: string, p: any) => h.sent.push([c, p]) } }) }))
vi.mock('../pill', () => ({ sendTranscript: vi.fn(), setPill: (_s: string, t: string) => h.errors.push(t) }))
vi.mock('./deepgram', () => ({
  DeepgramSession: class {
    on(): void {}
    abort(): void {}
    send(b: Buffer): void {
      h.ptt.push(b)
    }
  }
}))
import { openLiveMic, registerVoiceIpc, startVoice } from './controller'

registerVoiceIpc()
beforeEach(() => {
  h.sent.length = h.ptt.length = h.errors.length = 0
})

it('live audio goes to live mode, never to push-to-talk, and the two do not mix', async () => {
  const got: Buffer[] = []
  const close = openLiveMic((b) => got.push(b), () => {})
  expect(h.sent.at(-1)).toEqual(['voice:start', { deviceId: 'mic1', chunkSamples: 1280, bufferSize: 512 }])
  h.ipc['voice:chunk'](null, new Uint8Array([1, 2]).buffer)
  expect(got).toEqual([Buffer.from([1, 2])])
  await expect(startVoice()).rejects.toThrow(/live mode/i)
  close()
  expect(h.sent.at(-1)![0]).toBe('voice:stop')
  h.ipc['voice:chunk'](null, new Uint8Array([3]).buffer)
  expect(got).toHaveLength(1)
  await startVoice()
  h.ipc['voice:chunk'](null, new Uint8Array([4]).buffer)
  expect(h.ptt).toEqual([Buffer.from([4])])
})

it('a microphone error in live mode is reported to live mode', () => {
  const errors: string[] = []
  const close = openLiveMic(() => {}, (m) => errors.push(m))
  h.ipc['voice:error'](null, 'blocked')
  expect(errors).toEqual(['blocked'])
  expect(h.errors).toEqual([])
  close()
})
