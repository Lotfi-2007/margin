/** Encodes raw BGRA pixels (Electron's NativeImage.toBitmap) as WebP. Returns a data URL. */
export async function encodeWebp(bgra: Uint8Array, width: number, height: number, quality: number): Promise<string> {
  const px = new Uint32Array(width * height)
  // The pixels can arrive at any offset in their buffer; 32-bit access needs a multiple of 4.
  const bytes = bgra.byteOffset % 4 === 0 ? bgra : bgra.slice()
  const src = new Uint32Array(bytes.buffer, bytes.byteOffset, width * height)
  // BGRA -> RGBA, opaque: swap the red and blue bytes of each little-endian pixel.
  for (let i = 0; i < src.length; i++) {
    const p = src[i]
    px[i] = 0xff000000 | (p & 0x0000ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff)
  }
  const canvas = new OffscreenCanvas(width, height)
  const g = canvas.getContext('2d')
  if (!g) throw new Error('no canvas')
  g.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), width, height), 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality })
  return await new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}
