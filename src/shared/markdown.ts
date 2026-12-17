/**
 * A small Markdown to HTML converter for documents Margin's agents write (PDFs). Everything is escaped first, so
 * text from the model or the web can never inject markup. Covers what documents need: headings, paragraphs, bold,
 * italic, code, links, images, lists (nested, numbered, checkboxes), quotes, tables, rules and page breaks.
 */

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Only links a document can safely carry. */
function safeUrl(url: string, image: boolean, resolveImage?: (src: string) => string | null): string | null {
  const u = url.trim()
  if (image) {
    if (/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(u)) return u
    if (/^https?:\/\//i.test(u)) return u
    return resolveImage ? resolveImage(u) : null
  }
  return /^(https?:\/\/|mailto:)/i.test(u) ? u : null
}

export interface MarkdownOptions {
  /** Turns a local image path into a URL the page can load, or null to drop the image. */
  resolveImage?: (src: string) => string | null
}

/** Inline formatting on text that is already HTML-escaped. */
function inline(escaped: string, opts: MarkdownOptions): string {
  const codes: string[] = []
  let s = escaped.replace(/`([^`]+)`/g, (_m, c: string) => {
    codes.push(`<code>${c}</code>`)
    return `\u0000${codes.length - 1}\u0000`
  })
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^)]*&quot;)?\)/g, (_m, alt: string, url: string) => {
    const u = safeUrl(url.replace(/&amp;/g, '&'), true, opts.resolveImage)
    return u ? `<img src="${escapeHtml(u)}" alt="${alt}">` : alt
  })
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text: string, url: string) => {
    const u = safeUrl(url.replace(/&amp;/g, '&'), false)
    return u ? `<a href="${escapeHtml(u)}">${text}</a>` : text
  })
  s = s
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
  // A bare link becomes clickable.
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '$1<a href="$2">$2</a>')
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codes[+i])
}

interface ListItem {
  indent: number
  ordered: boolean
  text: string
}

function renderList(items: ListItem[], opts: MarkdownOptions): string {
  let html = ''
  const stack: { indent: number; tag: string }[] = []
  for (const it of items) {
    while (stack.length && it.indent < stack[stack.length - 1].indent) html += `</li></${stack.pop()!.tag}>`
    const top = stack[stack.length - 1]
    if (!top || it.indent > top.indent) {
      const tag = it.ordered ? 'ol' : 'ul'
      html += `<${tag}>`
      stack.push({ indent: it.indent, tag })
    } else html += '</li>'
    const box = /^\[( |x|X)\]\s+/.exec(it.text)
    const body = box ? it.text.slice(box[0].length) : it.text
    html += box ? `<li class="task"><span class="box${box[1] === ' ' ? '' : ' is-done'}"></span>${inline(body, opts)}` : `<li>${inline(body, opts)}`
  }
  while (stack.length) html += `</li></${stack.pop()!.tag}>`
  return html
}

const cells = (row: string): string[] =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim())

export function markdownToHtml(md: string, opts: MarkdownOptions = {}): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let para: string[] = []
  const flush = (): void => {
    if (para.length) out.push(`<p>${inline(escapeHtml(para.join('\n')), opts).replace(/\n/g, '<br>')}</p>`)
    para = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    const fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line)
    if (fence) {
      flush()
      const body: string[] = []
      for (i++; i < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[i]); i++) body.push(lines[i])
      out.push(`<pre><code>${escapeHtml(body.join('\n'))}</code></pre>`)
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    if (/^\s*(<!--\s*pagebreak\s*-->|\\pagebreak|\\newpage)\s*$/i.test(line)) {
      flush()
      out.push('<div class="pagebreak"></div>')
      continue
    }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (h) {
      flush()
      out.push(`<h${h[1].length}>${inline(escapeHtml(h[2]), opts)}</h${h[1].length}>`)
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush()
      out.push('<hr>')
      continue
    }
    if (/^\s*>/.test(line)) {
      flush()
      const body: string[] = []
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ''))
      i--
      out.push(`<blockquote>${markdownToHtml(body.join('\n'), opts)}</blockquote>`)
      continue
    }
    // A table: a row of cells, then a row of dashes.
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      flush()
      const head = cells(line)
      const align = cells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''))
      const rows: string[][] = []
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(cells(lines[i]))
      i--
      const cell = (tag: string, text: string, col: number): string => `<${tag}${align[col] ? ` style="text-align:${align[col]}"` : ''}>${inline(escapeHtml(text ?? ''), opts)}</${tag}>`
      out.push(
        `<table><thead><tr>${head.map((c, n) => cell('th', c, n)).join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${head.map((_c, n) => cell('td', r[n] ?? '', n)).join('')}</tr>`)
          .join('')}</tbody></table>`
      )
      continue
    }
    const li = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/.exec(line)
    if (li) {
      flush()
      const items: ListItem[] = []
      for (; i < lines.length; i++) {
        const m = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/.exec(lines[i])
        if (m) items.push({ indent: m[1].replace(/\t/g, '  ').length, ordered: /\d/.test(m[2]), text: escapeHtml(m[3]) })
        else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) items[items.length - 1].text += ' ' + escapeHtml(lines[i].trim())
        else break
      }
      i--
      out.push(renderList(items, opts))
      continue
    }
    para.push(line.trim())
  }
  flush()
  return out.join('\n')
}

/** The first heading of a document, for its title. */
export function firstHeading(md: string): string {
  const m = /^#{1,3}\s+(.+?)\s*#*\s*$/m.exec(md)
  return m ? m[1].replace(/[*_`]/g, '').trim() : ''
}
