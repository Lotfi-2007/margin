import { describe, expect, it, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { listDir, movePath, readText, resolvePath, searchFiles, writeText } from './fsTools'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'margin-fs-'))
  mkdirSync(join(root, 'docs', 'deep'), { recursive: true })
  writeFileSync(join(root, 'docs', 'plan.md'), '# Plan\nship the sketch panel')
  writeFileSync(join(root, 'docs', 'deep', 'notes.txt'), 'remember the heat pump')
  writeFileSync(join(root, 'photo.jpg'), Buffer.from([0xff, 0xd8, 0x00, 0x01, 0x02]))
})

describe('fs tools', () => {
  it('resolves relative paths against the workspace and expands ~', () => {
    expect(resolvePath('a\\b.txt', 'C:\\ws', 'C:\\Users\\me')).toBe('C:\\ws\\a\\b.txt')
    expect(resolvePath('~\\Desktop', 'C:\\ws', 'C:\\Users\\me')).toBe('C:\\Users\\me\\Desktop')
    expect(resolvePath('D:\\x', 'C:\\ws', 'C:\\Users\\me')).toBe('D:\\x')
  })

  it('lists a folder with folders marked', () => {
    const out = listDir(root)
    expect(out).toContain('docs/')
    expect(out).toMatch(/photo\.jpg \(5 B\)/)
  })

  it('reads text and refuses binary files', () => {
    expect(readText(join(root, 'docs', 'plan.md'))).toContain('ship the sketch panel')
    expect(readText(join(root, 'photo.jpg'))).toMatch(/binary/i)
  })

  it('truncates long files', () => {
    writeFileSync(join(root, 'big.txt'), 'x'.repeat(50_000))
    expect(readText(join(root, 'big.txt'), 1000).length).toBeLessThan(1100)
  })

  it('searches by file name and by content', () => {
    expect(searchFiles(root, '*.md')).toEqual([join(root, 'docs', 'plan.md')])
    expect(searchFiles(root, 'notes')).toEqual([join(root, 'docs', 'deep', 'notes.txt')])
    expect(searchFiles(root, '*', 'heat pump')).toEqual([join(root, 'docs', 'deep', 'notes.txt')])
  })

  it('writes files, creating folders', () => {
    const p = join(root, 'new', 'dir', 'a.txt')
    writeText(p, 'hello')
    expect(readFileSync(p, 'utf8')).toBe('hello')
  })

  it('moves files without overwriting an existing target', () => {
    const from = join(root, 'docs', 'plan.md')
    const to = join(root, 'plan-moved.md')
    movePath(from, to)
    expect(existsSync(to)).toBe(true)
    expect(existsSync(from)).toBe(false)
    writeFileSync(from, 'again')
    expect(() => movePath(from, to)).toThrow(/already exists/)
  })
})
