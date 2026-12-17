import { ipcMain, type NativeImage } from 'electron'
import { getPillWindow } from '../windows'

/** A picture ready to send to the AI. */
export interface AiImage {
  dataUrl: string
  bytes: number
  format: 'webp' | 'jpeg'
}

/** Measured: 66% smaller than JPEG 80 at the same 1600 px, and small text reads just as well. */
const WEBP_QUALITY = 0.5
const FALLBACK_JPEG_QUALITY = 50

let nextReq = 1

function viaPill(img: NativeImage, timeoutMs: number, quality: number): Promise<string | null> {
  const win = getPillWindow()
  if (!win || win.isDestroyed()) return Promise.resolve(null)
  const req = nextReq++
  const { width, height } = img.getSize()
  return new Promise((resolve) => {
    const finish = (url: string | null): void => {
      clearTimeout(timer)
      ipcMain.removeListener('image:encoded', onReply)
      resolve(url)
    }
    const onReply = (_e: unknown, p: { req: number; dataUrl: string | null }): void => {
      if (p?.req === req) finish(typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image/webp;base64,') ? p.dataUrl : null)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    ipcMain.on('image:encoded', onReply)
    win.webContents.send('image:encode', { req, bgra: img.toBitmap(), width, height, quality })
  })
}

/**
 * Makes a screenshot as small as it can be without the AI reading it worse. Electron's main process can't write
 * WebP, so the pill window (which always exists) does it; JPEG is the fallback if it can't, or takes too long.
 */
export async function encodeForAi(img: NativeImage, opts: { timeoutMs?: number; quality?: number } = {}): Promise<AiImage> {
  const dataUrl = await viaPill(img, opts.timeoutMs ?? 400, opts.quality ?? WEBP_QUALITY).catch(() => null)
  if (dataUrl) return { dataUrl, bytes: Buffer.byteLength(dataUrl.split(',')[1], 'base64'), format: 'webp' }
  const jpg = img.toJPEG(opts.quality ? Math.round(opts.quality * 100) : FALLBACK_JPEG_QUALITY)
  return { dataUrl: `data:image/jpeg;base64,${jpg.toString('base64')}`, bytes: jpg.length, format: 'jpeg' }
}
