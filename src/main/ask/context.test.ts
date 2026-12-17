import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({}))
vi.mock('../services', () => ({ resourcePath: (p: string) => p }))
vi.mock('../win/ocr', () => ({ runOcr: async () => [], ocrLines: () => [] }))
import { buildScreenContext } from './context'

const shot = (image?: Promise<unknown>): never =>
  ({ jpegBase64: 'JPG', image, display: { bounds: { x: 0, y: 0, width: 100, height: 100 }, scaleFactor: 1 }, cursor: { x: 0, y: 0 }, prefetched: Promise.resolve({ foreground: null, elements: [], words: [] }) }) as never
const url = async (s: never): Promise<string> => ((await buildScreenContext(s, null, true)).image as any).image_url.url

it('sends the small WebP, and the JPEG only when there is none', async () => {
  expect(await url(shot(Promise.resolve({ dataUrl: 'data:image/webp;base64,W', bytes: 1, format: 'webp' })))).toBe('data:image/webp;base64,W')
  expect(await url(shot())).toBe('data:image/jpeg;base64,JPG')
  expect(await url(shot(Promise.reject(new Error('x'))))).toBe('data:image/jpeg;base64,JPG')
})
