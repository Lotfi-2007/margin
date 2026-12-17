import JSZip from 'jszip'
import { parseSkillMd, SkillError, type ParsedSkill } from './frontmatter'

export interface ZipLimits {
  maxBytes: number
  maxFiles: number
}

export const DEFAULT_LIMITS: ZipLimits = { maxBytes: 50 * 1024 * 1024, maxFiles: 2000 }

export interface InspectedZip {
  skill: ParsedSkill
  /** Paths relative to the skill root, with sizes. */
  files: { path: string; size: number }[]
  /** Prefix inside the archive where the skill lives ('' or 'folder/'). */
  root: string
  /** File contents keyed by path relative to the root. */
  contents: Map<string, Buffer>
}

function unsafe(name: string): boolean {
  const n = name.replace(/\\/g, '/')
  return n.startsWith('/') || /^[a-zA-Z]:/.test(n) || n.split('/').some((seg) => seg === '..') || n.includes('\0')
}

/** Validates a skill archive without writing anything: structure, paths, size, and SKILL.md. */
export async function inspectZip(buf: Buffer, limits: Partial<ZipLimits> = {}): Promise<InspectedZip> {
  const lim = { ...DEFAULT_LIMITS, ...limits }
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(buf, { createFolders: false })
  } catch {
    throw new SkillError("That file isn't a valid .zip archive.")
  }

  const entries = Object.values(zip.files)
  for (const e of entries) {
    const original = (e as unknown as { unsafeOriginalName?: string }).unsafeOriginalName ?? e.name
    if (unsafe(original) || unsafe(e.name)) throw new SkillError(`Unsafe path in archive: ${original}`)
  }
  const files = entries.filter((e) => !e.dir)
  if (files.length > lim.maxFiles) throw new SkillError(`The archive has too many files (${files.length}; max ${lim.maxFiles}).`)

  const declared = files.reduce((n, f) => n + ((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0), 0)
  if (declared > lim.maxBytes) throw new SkillError('The archive is too large.')

  let root: string
  if (zip.files['SKILL.md']) root = ''
  else {
    const tops = new Set(files.map((f) => f.name.split('/')[0]))
    const only = [...tops][0]
    if (tops.size === 1 && files.every((f) => f.name.includes('/')) && zip.files[`${only}/SKILL.md`]) root = `${only}/`
    else throw new SkillError('No SKILL.md found at the top of the archive (or inside a single top folder).')
  }

  const contents = new Map<string, Buffer>()
  let total = 0
  for (const f of files) {
    if (!f.name.startsWith(root)) continue
    const data = await f.async('nodebuffer')
    total += data.length
    if (total > lim.maxBytes) throw new SkillError('The archive is too large.')
    contents.set(f.name.slice(root.length), data)
  }

  const skill = parseSkillMd(contents.get('SKILL.md')!.toString('utf8'))
  return {
    skill,
    root,
    contents,
    files: [...contents.entries()].map(([path, data]) => ({ path, size: data.length }))
  }
}
