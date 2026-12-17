import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { dirname, join, relative, resolve, sep } from 'path'
import JSZip from 'jszip'
import { parseSkillMd, renameSkillMd, SKILL_NAME, SkillError } from './frontmatter'
import { inspectZip } from './zip'

export type SkillSource = 'built-in' | 'imported' | 'created'

export interface SkillInfo {
  name: string
  description: string
  enabled: boolean
  source: SkillSource
  files: string[]
}

export interface SkillDetail extends SkillInfo {
  body: string
  meta: Record<string, unknown>
}

interface StoreMeta {
  enabled: Record<string, boolean>
  source: Record<string, SkillSource>
  seeded: string[]
}

const TEMPLATE = (name: string, description: string): string => `---
name: ${name}
description: ${description}
---

# ${name}

## When to use
Describe the situations where Margin should load this skill.

## Steps
1. First, …
2. Then, …

## Notes
- Put extra reference files next to this one (for example references/guide.md) and mention them here.
`

/** Installed skills in Claude Agent Skills format, one folder per skill. */
export class SkillStore {
  private meta: StoreMeta

  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true })
    try {
      this.meta = { enabled: {}, source: {}, seeded: [], ...JSON.parse(readFileSync(this.metaFile, 'utf8')) }
    } catch {
      this.meta = { enabled: {}, source: {}, seeded: [] }
    }
  }

  private get metaFile(): string {
    return join(this.dir, 'skills.json')
  }

  private save(): void {
    writeFileSync(this.metaFile, JSON.stringify(this.meta, null, 2))
  }

  private skillDir(name: string): string {
    if (!SKILL_NAME.test(name)) throw new SkillError(`Unknown skill "${name}".`)
    return join(this.dir, name)
  }

  private walk(root: string, base = root): string[] {
    const out: string[] = []
    for (const e of readdirSync(root, { withFileTypes: true })) {
      const full = join(root, e.name)
      if (e.isDirectory()) out.push(...this.walk(full, base))
      else out.push(relative(base, full).split(sep).join('/'))
    }
    return out
  }

  list(): SkillInfo[] {
    const out: SkillInfo[] = []
    for (const e of readdirSync(this.dir, { withFileTypes: true })) {
      if (!e.isDirectory() || !SKILL_NAME.test(e.name)) continue
      try {
        const d = this.get(e.name)
        out.push({ name: d.name, description: d.description, enabled: d.enabled, source: d.source, files: d.files })
      } catch {
        /* skip broken skill folders */
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }

  get(name: string): SkillDetail {
    const dir = this.skillDir(name)
    const file = join(dir, 'SKILL.md')
    if (!existsSync(file)) throw new SkillError(`Unknown skill "${name}".`)
    const parsed = parseSkillMd(readFileSync(file, 'utf8'))
    return {
      name,
      description: parsed.description,
      body: parsed.body,
      meta: parsed.meta,
      enabled: this.meta.enabled[name] ?? true,
      source: this.meta.source[name] ?? 'imported',
      files: this.walk(dir).sort()
    }
  }

  readFile(name: string, rel: string): string {
    const dir = resolve(this.skillDir(name))
    const target = resolve(dir, rel.replace(/\\/g, '/'))
    if (target !== dir && !target.startsWith(dir + sep)) throw new SkillError('That path is outside the skill folder.')
    if (!existsSync(target) || statSync(target).isDirectory()) throw new SkillError(`No file "${rel}" in skill "${name}".`)
    const buf = readFileSync(target)
    if (buf.subarray(0, 8000).includes(0)) return `(binary file, ${buf.length} bytes)`
    return buf.toString('utf8')
  }

  async install(buf: Buffer, onClash: 'replace' | 'keep-both'): Promise<SkillInfo> {
    const z = await inspectZip(buf)
    let name = z.skill.name
    let skillMd = z.contents.get('SKILL.md')!.toString('utf8')
    if (existsSync(join(this.dir, name))) {
      if (onClash === 'replace') rmSync(join(this.dir, name), { recursive: true, force: true })
      else {
        let i = 2
        while (existsSync(join(this.dir, `${z.skill.name}-${i}`))) i++
        name = `${z.skill.name}-${i}`
        skillMd = renameSkillMd(skillMd, name)
      }
    }
    const dir = resolve(this.skillDir(name))
    for (const [rel, data] of z.contents) {
      const target = resolve(dir, rel)
      if (!target.startsWith(dir + sep)) throw new SkillError(`Unsafe path in archive: ${rel}`)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, rel === 'SKILL.md' ? skillMd : data)
    }
    this.meta.source[name] = 'imported'
    this.meta.enabled[name] = true
    this.save()
    const d = this.get(name)
    return { name: d.name, description: d.description, enabled: d.enabled, source: d.source, files: d.files }
  }

  async exportZip(name: string): Promise<Buffer> {
    const dir = this.skillDir(name)
    const zip = new JSZip()
    for (const rel of this.walk(dir)) zip.file(rel, readFileSync(join(dir, rel)))
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  }

  setEnabled(name: string, on: boolean): void {
    this.skillDir(name)
    this.meta.enabled[name] = on
    this.save()
  }

  remove(name: string): void {
    rmSync(this.skillDir(name), { recursive: true, force: true })
    delete this.meta.enabled[name]
    delete this.meta.source[name]
    this.save()
  }

  createFromTemplate(name: string, description: string): SkillInfo {
    const dir = this.skillDir(name)
    if (existsSync(dir)) throw new SkillError(`A skill named "${name}" already exists.`)
    if (!description.trim()) throw new SkillError('Give the skill a short description.')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'SKILL.md'), TEMPLATE(name, description.trim().replace(/\n/g, ' ')))
    this.meta.source[name] = 'created'
    this.meta.enabled[name] = true
    this.save()
    const d = this.get(name)
    return { name: d.name, description: d.description, enabled: d.enabled, source: d.source, files: d.files }
  }

  /** Copies bundled skills in once; a skill the user deleted is not brought back. */
  seedBuiltins(builtinDir: string): void {
    if (!existsSync(builtinDir)) return
    for (const e of readdirSync(builtinDir, { withFileTypes: true })) {
      if (!e.isDirectory() || this.meta.seeded.includes(e.name) || existsSync(join(this.dir, e.name))) continue
      cpSync(join(builtinDir, e.name), join(this.dir, e.name), { recursive: true })
      this.meta.seeded.push(e.name)
      this.meta.source[e.name] = 'built-in'
      this.meta.enabled[e.name] = true
    }
    this.save()
  }

  /** "- name: description" lines for enabled skills, for the agent's system prompt. */
  promptIndex(): string {
    return this.list()
      .filter((s) => s.enabled)
      .map((s) => `- ${s.name}: ${s.description}`)
      .join('\n')
  }
}
