import { useState, type Dispatch, type SetStateAction } from 'react'
import { attachmentKind, MAX_ATTACHMENTS, MAX_IMAGE_CHARS, MAX_TEXT_CHARS, type AskAttachment } from '@shared/attachments'
import type { Attachment } from './AskField'

export interface Picked extends Attachment {
  file: AskAttachment
}

/** Reads a picked file the way Margin sends it: images as data URLs, text files as text. */
export function readFile(f: File): Promise<AskAttachment> {
  const kind = attachmentKind(f.name, f.type)
  if (!kind) return Promise.reject(new Error(`Margin can read images and text files. “${f.name}” isn't one yet.`))
  if (kind === 'text') return f.text().then((data) => ({ name: f.name, kind, data: data.slice(0, MAX_TEXT_CHARS) }))
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => {
      const data = String(r.result)
      if (data.length > MAX_IMAGE_CHARS) reject(new Error(`“${f.name}” is too large. Images up to about 6 MB work.`))
      else resolve({ name: f.name, kind, data })
    }
    r.onerror = () => reject(new Error(`Couldn't read “${f.name}”.`))
    r.readAsDataURL(f)
  })
}

/** Attachments for an ask field: picked files, a friendly error, and the limit of five per question. */
export function useAttachments(afterPick?: () => void): {
  files: Picked[]
  setFiles: Dispatch<SetStateAction<Picked[]>>
  error: string | null
  attach: (picked: File[]) => Promise<void>
} {
  const [files, setFiles] = useState<Picked[]>([])
  const [error, setError] = useState<string | null>(null)
  const attach = async (picked: File[]): Promise<void> => {
    setError(null)
    const room = MAX_ATTACHMENTS - files.length
    const added: Picked[] = []
    for (const f of picked.slice(0, Math.max(0, room))) {
      try {
        const file = await readFile(f)
        added.push({ id: `${Date.now()}-${f.name}`, name: f.name, thumb: file.kind === 'image' ? file.data : undefined, file })
      } catch (e) {
        setError((e as Error).message)
      }
    }
    if (picked.length > room) setError(`Up to ${MAX_ATTACHMENTS} files per question.`)
    setFiles((x) => [...x, ...added])
    afterPick?.()
  }
  return { files, setFiles, error, attach }
}
