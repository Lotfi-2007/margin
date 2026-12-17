import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, cpSync } from 'fs'
import { dirname, join, win32 } from 'path'

const MAX_LIST = 300
const MAX_SEARCH_FILES = 8000
const MAX_RESULTS = 100
const SKIP_DIRS = new Set(['node_modules', '.git', '$Recycle.Bin', 'AppData', 'Windows'])

/** Resolves a path the model gave: `~` → home, relative → workspace. */
export function resolvePath(p: string, workspace: string, home: string): string {
  const t = String(p ?? '').trim()
  if (t === '~' || t.startsWith('~\\') || t.startsWith('~/')) return win32.join(home, t.slice(1))
  return win32.resolve(workspace, t)
}

function size(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

export function listDir(dir: string): string {
  const entries = readdirSync(dir, { withFileTypes: true })
  const lines = entries.slice(0, MAX_LIST).map((e) => {
    if (e.isDirectory()) return `${e.name}/`
    try {
      return `${e.name} (${size(statSync(join(dir, e.name)).size)})`
    } catch {
      return e.name
    }
  })
  if (entries.length > MAX_LIST) lines.push(`…and ${entries.length - MAX_LIST} more`)
  return lines.length ? lines.join('\n') : '(empty folder)'
}

export function readText(file: string, maxChars = 20_000): string {
  const buf = readFileSync(file)
  if (buf.subarray(0, 8000).includes(0)) return `This is a binary file (${size(buf.length)}); it can't be read as text.`
  const text = buf.toString('utf8')
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n…(truncated, ${text.length} characters total)` : text
}

function matcher(pattern: string): (name: string) => boolean {
  const p = pattern.trim().toLowerCase()
  if (!p || p === '*') return () => true
  if (p.includes('*') || p.includes('?')) {
    const re = new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$')
    return (n) => re.test(n.toLowerCase())
  }
  return (n) => n.toLowerCase().includes(p)
}

/** Finds files under `dir` whose name matches `pattern` (substring or glob) and, optionally, whose text contains `content`. */
export function searchFiles(dir: string, pattern: string, content?: string): string[] {
  const match = matcher(pattern)
  const needle = content?.toLowerCase()
  const results: string[] = []
  let seen = 0
  const walk = (d: string, depth: number): void => {
    if (depth > 8 || results.length >= MAX_RESULTS || seen > MAX_SEARCH_FILES) return
    let entries
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (results.length >= MAX_RESULTS) return
      const full = join(d, e.name)
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(full, depth + 1)
        continue
      }
      seen++
      if (!match(e.name)) continue
      if (needle) {
        try {
          if (statSync(full).size > 2_000_000) continue
          const buf = readFileSync(full)
          if (buf.subarray(0, 8000).includes(0) || !buf.toString('utf8').toLowerCase().includes(needle)) continue
        } catch {
          continue
        }
      }
      results.push(full)
    }
  }
  walk(dir, 0)
  return results
}

export function writeText(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
}

export function movePath(from: string, to: string): void {
  if (!existsSync(from)) throw new Error(`${from} does not exist`)
  if (existsSync(to)) throw new Error(`${to} already exists`)
  mkdirSync(dirname(to), { recursive: true })
  try {
    renameSync(from, to)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
    if (statSync(from).isDirectory()) cpSync(from, to, { recursive: true })
    else copyFileSync(from, to)
    rmSync(from, { recursive: true, force: true })
  }
}
