/** Files attached to a question in the ask field: images go to the model as pictures, text files as text. */
export interface AskAttachment {
  name: string
  kind: 'image' | 'text'
  /** Image: a data: URL. Text: the file's contents. */
  data: string
}

export const MAX_ATTACHMENTS = 5
export const MAX_TEXT_CHARS = 40_000
export const MAX_IMAGE_CHARS = 8_000_000 // about 6 MB of image as base64

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|css|js|jsx|ts|tsx|py|java|c|cc|cpp|h|hpp|cs|go|rs|rb|php|sh|ps1|bat|ya?ml|toml|ini|cfg|log|sql|srt|vtt|tex)$/i
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i

/** How Margin would read a file, or null if it can't. */
export function attachmentKind(name: string, mime: string): AskAttachment['kind'] | null {
  if (mime.startsWith('image/') || IMAGE_EXT.test(name)) return 'image'
  if (mime.startsWith('text/') || mime === 'application/json' || TEXT_EXT.test(name)) return 'text'
  return null
}

/** Drops anything malformed, oversized or beyond the limit (input arrives over IPC). */
export function sanitizeAttachments(input: unknown): AskAttachment[] {
  if (!Array.isArray(input)) return []
  const out: AskAttachment[] = []
  for (const a of input) {
    if (out.length >= MAX_ATTACHMENTS) break
    if (!a || typeof a !== 'object') continue
    const { name, kind, data } = a as Record<string, unknown>
    if (typeof name !== 'string' || typeof data !== 'string' || !name.trim()) continue
    if (kind === 'image' && /^data:image\/(png|jpeg|gif|webp|bmp);base64,/.test(data) && data.length <= MAX_IMAGE_CHARS) {
      out.push({ name: name.slice(0, 120), kind, data })
    } else if (kind === 'text') {
      out.push({ name: name.slice(0, 120), kind, data: data.slice(0, MAX_TEXT_CHARS) })
    }
  }
  return out
}

/** The text attachments as one block for the prompt (images are sent separately as pictures). */
export function attachmentText(list: AskAttachment[]): string {
  const texts = list.filter((a) => a.kind === 'text')
  const images = list.filter((a) => a.kind === 'image')
  const parts = texts.map((a) => `ATTACHED FILE "${a.name}":\n${a.data}${a.data.length >= MAX_TEXT_CHARS ? '\n[… cut off]' : ''}`)
  if (images.length) parts.push(`ATTACHED IMAGES: ${images.map((a) => `"${a.name}"`).join(', ')} (shown to you as pictures).`)
  return parts.join('\n\n')
}
