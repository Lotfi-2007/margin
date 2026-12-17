import { app, BrowserWindow } from 'electron'
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'fs'
import { randomUUID } from 'crypto'
import { dirname, extname, isAbsolute, join, resolve } from 'path'
import { pathToFileURL } from 'url'
import { escapeHtml, firstHeading, markdownToHtml } from '@shared/markdown'

export interface PdfRequest {
  /** Where to save it. A missing .pdf ending is added. */
  path: string
  /** The document, in Markdown. */
  content: string
  title?: string
  /** Smaller line under the title on the first page (author, date, course...). */
  subtitle?: string
  size?: 'A4' | 'Letter'
  landscape?: boolean
  /** Accent color for headings and rules (#rrggbb). */
  accent?: string
}

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp'])
const MAX_IMAGE_BYTES = 12_000_000

/** The page: quiet, readable, and the same in every PDF Margin makes. Works for Latin and Arabic text. */
function pageCss(accent: string): string {
  return `
  @page { margin: 0; }
  * { box-sizing: border-box; }
  html { font-size: 10.5pt; }
  body { margin: 0; color: #1d1b18; font-family: 'Segoe UI Variable Text', 'Segoe UI', 'Noto Sans Arabic', Tahoma, Arial, sans-serif; line-height: 1.55; -webkit-print-color-adjust: exact; }
  header.doc { margin: 0 0 22pt; padding-bottom: 12pt; border-bottom: 1.5pt solid ${accent}; }
  header.doc h1 { font: 600 24pt/1.15 Georgia, 'Times New Roman', serif; margin: 0; letter-spacing: -0.01em; border: 0; padding: 0; }
  header.doc p { margin: 6pt 0 0; color: #6b655c; font-size: 10pt; }
  h1, h2, h3, h4, h5, h6 { font-family: Georgia, 'Times New Roman', serif; font-weight: 600; line-height: 1.25; margin: 20pt 0 6pt; break-after: avoid; }
  h1 { font-size: 19pt; }
  h2 { font-size: 14.5pt; color: ${accent}; }
  h3 { font-size: 12pt; }
  h4, h5, h6 { font-size: 10.5pt; font-family: inherit; }
  p { margin: 0 0 8pt; orphans: 3; widows: 3; }
  a { color: ${accent}; text-decoration: none; border-bottom: 0.5pt solid currentColor; }
  ul, ol { margin: 0 0 8pt; padding-inline-start: 18pt; }
  li { margin: 2pt 0; }
  li.task { list-style: none; margin-inline-start: -16pt; }
  .box { display: inline-block; width: 8.5pt; height: 8.5pt; border: 1pt solid #6b655c; border-radius: 2pt; margin-inline-end: 6pt; vertical-align: -1pt; }
  .box.is-done { background: ${accent}; border-color: ${accent}; }
  blockquote { margin: 0 0 8pt; padding: 2pt 12pt; border-inline-start: 2.5pt solid ${accent}; color: #4a453e; }
  blockquote p:last-child { margin-bottom: 0; }
  code { font: 9pt/1.4 'Cascadia Mono', Consolas, 'Courier New', monospace; background: #f1eee8; padding: 0.5pt 3pt; border-radius: 2pt; }
  pre { background: #f6f3ee; border: 0.5pt solid #e2ddd3; border-radius: 4pt; padding: 8pt 10pt; margin: 0 0 10pt; white-space: pre-wrap; word-break: break-word; break-inside: avoid; }
  pre code { background: none; padding: 0; }
  table { width: 100%; border-collapse: collapse; margin: 4pt 0 12pt; font-size: 9.5pt; break-inside: auto; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th { text-align: start; font-weight: 600; border-bottom: 1pt solid #1d1b18; padding: 4pt 6pt; }
  td { border-bottom: 0.5pt solid #ddd7cc; padding: 4pt 6pt; vertical-align: top; }
  img { max-width: 100%; max-height: 220mm; display: block; margin: 6pt auto 10pt; break-inside: avoid; }
  hr { border: 0; border-top: 0.5pt solid #cfc8bb; margin: 14pt 0; }
  .pagebreak { break-after: page; }
  `
}

export function pdfHtml(req: PdfRequest, resolveImage: (src: string) => string | null): string {
  const accent = /^#[0-9a-fA-F]{6}$/.test(req.accent ?? '') ? req.accent! : '#b4542f'
  let md = req.content
  const title = (req.title ?? '').trim() || firstHeading(md)
  // The title is drawn once, in the header: drop a first heading that only repeats it.
  if (title) {
    const m = /^\s*#{1,2}\s+(.+?)\s*#*\s*\n/.exec(md)
    if (m && m[1].replace(/[*_`]/g, '').trim().toLowerCase() === title.toLowerCase()) md = md.slice(m[0].length)
  }
  const body = markdownToHtml(md, { resolveImage })
  const head = title ? `<header class="doc"><h1 dir="auto">${escapeHtml(title)}</h1>${req.subtitle ? `<p dir="auto">${escapeHtml(req.subtitle)}</p>` : ''}</header>` : ''
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: data: https: http:; style-src 'unsafe-inline'"><title>${escapeHtml(title || 'Document')}</title><style>${pageCss(accent)}</style></head><body>${head}<main>${body.replace(/<(p|h[1-6]|li|td|th|blockquote)>/g, '<$1 dir="auto">')}</main></body></html>`
}

/**
 * Writes a PDF from Markdown: the text is laid out as a page in a hidden window (scripts off) and printed with the
 * same engine that prints web pages. Returns the saved path and the page count.
 */
export async function makePdf(req: PdfRequest): Promise<{ path: string; pages: number }> {
  if (!req.content.trim()) throw new Error('The PDF has no content.')
  if (req.content.length > 1_500_000) throw new Error('That is too much text for one PDF (limit: about 1.5 million characters).')
  let out = req.path
  if (extname(out).toLowerCase() !== '.pdf') out += '.pdf'
  const baseDir = dirname(out)
  mkdirSync(baseDir, { recursive: true })

  // Pictures named by a path on this PC (absolute, or relative to where the PDF goes).
  const resolveImage = (src: string): string | null => {
    const p = isAbsolute(src) ? src : resolve(baseDir, src.replace(/^file:\/+/i, ''))
    try {
      if (!IMAGE_EXT.has(extname(p).toLowerCase()) || !existsSync(p) || statSync(p).size > MAX_IMAGE_BYTES) return null
      return pathToFileURL(p).href
    } catch {
      return null
    }
  }

  const tmp = join(app.getPath('temp'), `margin-pdf-${randomUUID().slice(0, 8)}.html`)
  writeFileSync(tmp, pdfHtml(req, resolveImage), 'utf8')
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    skipTaskbar: true,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'margin-pdf' }
  })
  try {
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    await Promise.race([
      win.loadFile(tmp),
      new Promise((_r, reject) => setTimeout(() => reject(new Error('Laying out the PDF took too long.')), 30_000))
    ])
    const footer = `<div style="width:100%;font:7.5pt 'Segoe UI',Arial,sans-serif;color:#8a8378;text-align:center;padding:0 18mm"><span class="pageNumber"></span> / <span class="totalPages"></span></div>`
    const data = await win.webContents.printToPDF({
      pageSize: req.size === 'Letter' ? 'Letter' : 'A4',
      landscape: !!req.landscape,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: footer,
      margins: { top: 0.8, bottom: 0.85, left: 0.8, right: 0.8 }
    })
    writeFileSync(out, data)
    // Count pages from the file itself ("/Type /Page" objects, not "/Pages").
    const pages = (data.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length
    return { path: out, pages: Math.max(1, pages) }
  } finally {
    if (!win.isDestroyed()) win.destroy()
    try {
      rmSync(tmp, { force: true })
    } catch {
      /* the temp folder is cleaned by Windows anyway */
    }
  }
}
