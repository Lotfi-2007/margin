import type { ReactNode } from 'react'

/** Inline **bold** and `code` as React nodes (never HTML). */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const t = m[0]
    out.push(t.startsWith('**') ? <strong key={`${key}b${i++}`}>{t.slice(2, -2)}</strong> : <code key={`${key}c${i++}`}>{t.slice(1, -1)}</code>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/**
 * Light formatting for streamed answers: paragraphs, "- " / "1. " lists, **bold** and `code`.
 * Any stray [[AGENT]] hand-off marker is removed, so it never shows as text.
 */
export function richText(raw: string): ReactNode[] {
  const text = raw.replace(/\[\[AGENT\]\]/g, '').replace(/\n{3,}/g, '\n\n').trim()
  if (!text) return []
  const blocks = text.split(/\n\s*\n/)
  return blocks.map((block, bi) => {
    const lines = block.split('\n')
    const bullets = lines.every((l) => /^\s*([-•*]|\d+[.)])\s+/.test(l))
    if (bullets) {
      const ordered = /^\s*\d/.test(lines[0])
      const items = lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-•*]|\d+[.)])\s+/, ''), `${bi}-${li}`)}</li>)
      return ordered ? <ol key={bi}>{items}</ol> : <ul key={bi}>{items}</ul>
    }
    return (
      <p key={bi}>
        {lines.map((l, li) => (
          <span key={li}>
            {li > 0 && <br />}
            {inline(l, `${bi}-${li}`)}
          </span>
        ))}
      </p>
    )
  })
}
