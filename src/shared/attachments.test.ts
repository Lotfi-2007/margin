import { describe, expect, it } from 'vitest'
import { attachmentKind, attachmentText, MAX_ATTACHMENTS, MAX_TEXT_CHARS, sanitizeAttachments } from './attachments'

describe('attachments', () => {
  it('reads images and text files, and refuses the rest', () => {
    expect(attachmentKind('photo.JPG', '')).toBe('image')
    expect(attachmentKind('notes.md', '')).toBe('text')
    expect(attachmentKind('data', 'application/json')).toBe('text')
    expect(attachmentKind('report.pdf', 'application/pdf')).toBeNull()
  })

  it('keeps only well-formed attachments within the limits', () => {
    const img = { name: 'a.png', kind: 'image', data: 'data:image/png;base64,AAAA' }
    const list = sanitizeAttachments([img, { name: 'x', kind: 'image', data: 'javascript:alert(1)' }, { name: 'n.txt', kind: 'text', data: 'x'.repeat(MAX_TEXT_CHARS + 10) }, null, 'nope'])
    expect(list.map((a) => a.name)).toEqual(['a.png', 'n.txt'])
    expect(list[1].data.length).toBe(MAX_TEXT_CHARS)
    expect(sanitizeAttachments(Array(9).fill(img)).length).toBe(MAX_ATTACHMENTS)
    expect(sanitizeAttachments('bad')).toEqual([])
  })

  it('describes text and images for the prompt', () => {
    const t = attachmentText([
      { name: 'n.txt', kind: 'text', data: 'hello' },
      { name: 'a.png', kind: 'image', data: 'data:image/png;base64,AA' }
    ])
    expect(t).toContain('ATTACHED FILE "n.txt":\nhello')
    expect(t).toContain('"a.png"')
  })
})
