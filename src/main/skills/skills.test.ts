import { describe, expect, it, beforeEach } from 'vitest'
import JSZip from 'jszip'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { parseSkillMd, SkillError } from './frontmatter'
import { inspectZip } from './zip'
import { SkillStore } from './store'

const md = (name: string, description = 'Does a thing.', body = 'Do the thing step by step.') =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${body}\n`

async function zipOf(files: Record<string, string | Buffer>): Promise<Buffer> {
  const z = new JSZip()
  for (const [p, c] of Object.entries(files)) z.file(p, c)
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

describe('parseSkillMd', () => {
  it('reads name, description, extra fields and body', () => {
    const s = parseSkillMd('---\nname: pdf-tools\ndescription: Work with PDFs.\nlicense: MIT\n---\nBody here')
    expect(s).toMatchObject({ name: 'pdf-tools', description: 'Work with PDFs.', body: 'Body here', meta: { license: 'MIT' } })
  })

  it('handles CRLF files', () => {
    expect(parseSkillMd('---\r\nname: a\r\ndescription: b\r\n---\r\nx').name).toBe('a')
  })

  it.each([
    ['no frontmatter', '# just markdown'],
    ['missing description', '---\nname: a\n---\nx'],
    ['missing name', '---\ndescription: d\n---\nx'],
    ['bad name', '---\nname: Bad Name!\ndescription: d\n---\nx'],
    ['broken yaml', '---\nname: [unclosed\ndescription: d\n---\nx']
  ])('rejects %s', (_label, text) => {
    expect(() => parseSkillMd(text)).toThrow(SkillError)
  })
})

describe('inspectZip', () => {
  it('accepts SKILL.md at the root', async () => {
    const r = await inspectZip(await zipOf({ 'SKILL.md': md('alpha'), 'scripts/run.py': 'print(1)' }))
    expect(r.skill.name).toBe('alpha')
    expect(r.root).toBe('')
    expect(r.files.map((f) => f.path).sort()).toEqual(['SKILL.md', 'scripts/run.py'])
  })

  it('accepts a single top-level folder containing SKILL.md', async () => {
    const r = await inspectZip(await zipOf({ 'beta/SKILL.md': md('beta'), 'beta/references/a.md': 'ref' }))
    expect(r.root).toBe('beta/')
    expect(r.files.map((f) => f.path).sort()).toEqual(['SKILL.md', 'references/a.md'])
  })

  describe('rejects traversal / oversize / no SKILL.md', () => {
    it.each(['../evil.txt', 'a/../../evil.txt', '/abs.txt', 'C:/x.txt', '..\\evil.txt'])('rejects entry %s', async (bad) => {
      await expect(inspectZip(await zipOf({ 'SKILL.md': md('a'), [bad]: 'x' }))).rejects.toThrow(SkillError)
    })

    it('rejects archives over the size limit', async () => {
      const buf = await zipOf({ 'SKILL.md': md('a'), 'big.bin': Buffer.alloc(5000) })
      await expect(inspectZip(buf, { maxBytes: 2000 })).rejects.toThrow(/too large/i)
    })

    it('rejects archives with too many files', async () => {
      const files: Record<string, string> = { 'SKILL.md': md('a') }
      for (let i = 0; i < 12; i++) files[`f${i}.txt`] = 'x'
      await expect(inspectZip(await zipOf(files), { maxFiles: 10 })).rejects.toThrow(/too many/i)
    })

    it('rejects a zip without SKILL.md', async () => {
      await expect(inspectZip(await zipOf({ 'README.md': 'hi' }))).rejects.toThrow(/SKILL\.md/)
    })

    it('rejects a SKILL.md without a description', async () => {
      await expect(inspectZip(await zipOf({ 'SKILL.md': '---\nname: a\n---\nx' }))).rejects.toThrow(/description/i)
    })

    it('rejects something that is not a zip', async () => {
      await expect(inspectZip(Buffer.from('not a zip'))).rejects.toThrow(SkillError)
    })
  })
})

describe('SkillStore', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'margin-skills-'))
  })

  it('installs, lists, reads and builds the prompt index', async () => {
    const s = new SkillStore(dir)
    await s.install(await zipOf({ 'SKILL.md': md('alpha', 'Alpha things.'), 'scripts/x.ps1': 'Write-Output 1' }), 'replace')
    expect(s.list().map((x) => x.name)).toEqual(['alpha'])
    expect(s.get('alpha').body).toContain('Do the thing')
    expect(s.readFile('alpha', 'scripts/x.ps1')).toBe('Write-Output 1')
    expect(s.promptIndex()).toBe('- alpha: Alpha things.')
  })

  it('never lets readFile escape the skill folder', async () => {
    const s = new SkillStore(dir)
    await s.install(await zipOf({ 'SKILL.md': md('alpha') }), 'replace')
    writeFileSync(join(dir, 'secret.txt'), 'nope')
    expect(() => s.readFile('alpha', '../secret.txt')).toThrow()
    expect(() => s.readFile('alpha', '..\\..\\secret.txt')).toThrow()
    expect(() => s.get('../x')).toThrow()
  })

  it('keeps both on a name clash by renaming and rewriting the frontmatter', async () => {
    const s = new SkillStore(dir)
    const z = await zipOf({ 'SKILL.md': md('alpha') })
    await s.install(z, 'replace')
    const second = await s.install(z, 'keep-both')
    expect(second.name).toBe('alpha-2')
    expect(readFileSync(join(dir, 'alpha-2', 'SKILL.md'), 'utf8')).toMatch(/name: alpha-2/)
    expect(s.list().map((x) => x.name).sort()).toEqual(['alpha', 'alpha-2'])
  })

  it('replaces on a clash when asked', async () => {
    const s = new SkillStore(dir)
    await s.install(await zipOf({ 'SKILL.md': md('alpha', 'Old.'), 'old.txt': 'x' }), 'replace')
    await s.install(await zipOf({ 'SKILL.md': md('alpha', 'New.') }), 'replace')
    expect(s.get('alpha').description).toBe('New.')
    expect(existsSync(join(dir, 'alpha', 'old.txt'))).toBe(false)
  })

  it('exports a zip that re-imports with the same name and files', async () => {
    const s = new SkillStore(dir)
    await s.install(await zipOf({ 'gamma/SKILL.md': md('gamma'), 'gamma/assets/a.txt': 'A' }), 'replace')
    const r = await inspectZip(await s.exportZip('gamma'))
    expect(r.root).toBe('')
    expect(r.skill.name).toBe('gamma')
    expect(r.files.map((f) => f.path).sort()).toEqual(['SKILL.md', 'assets/a.txt'])
  })

  it('toggles, removes, and excludes disabled skills from the prompt index', async () => {
    const s = new SkillStore(dir)
    await s.install(await zipOf({ 'SKILL.md': md('alpha') }), 'replace')
    s.setEnabled('alpha', false)
    expect(new SkillStore(dir).get('alpha').enabled).toBe(false)
    expect(s.promptIndex()).toBe('')
    s.remove('alpha')
    expect(s.list()).toEqual([])
  })

  it('creates a new skill from the template', () => {
    const s = new SkillStore(dir)
    const k = s.createFromTemplate('my-skill', 'Helps with my thing.')
    expect(k.name).toBe('my-skill')
    expect(s.get('my-skill').description).toBe('Helps with my thing.')
    expect(() => s.createFromTemplate('my-skill', 'again')).toThrow(/exists/)
  })

  it('seeds built-in skills once, and not again after the user deletes them', () => {
    const builtin = mkdtempSync(join(tmpdir(), 'margin-builtin-'))
    mkdirSync(join(builtin, 'teach'))
    writeFileSync(join(builtin, 'teach', 'SKILL.md'), md('teach'))
    const s = new SkillStore(dir)
    s.seedBuiltins(builtin)
    expect(s.list().map((x) => x.name)).toEqual(['teach'])
    expect(s.list()[0].source).toBe('built-in')
    s.remove('teach')
    new SkillStore(dir).seedBuiltins(builtin)
    expect(new SkillStore(dir).list()).toEqual([])
  })
})
