import YAML from 'yaml'

export class SkillError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SkillError'
  }
}

export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

export interface ParsedSkill {
  name: string
  description: string
  meta: Record<string, unknown>
  body: string
}

/** Parses a Claude-format SKILL.md: YAML frontmatter (name, description, …) followed by Markdown instructions. */
export function parseSkillMd(text: string): ParsedSkill {
  const src = text.replace(/^﻿/, '').replace(/\r\n/g, '\n')
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src)
  if (!m) throw new SkillError('SKILL.md must start with a --- frontmatter block.')
  let data: unknown
  try {
    data = YAML.parse(m[1])
  } catch (e) {
    throw new SkillError(`SKILL.md frontmatter is not valid YAML: ${(e as Error).message}`)
  }
  if (!data || typeof data !== 'object') throw new SkillError('SKILL.md frontmatter is empty.')
  const { name, description, ...meta } = data as Record<string, unknown>
  if (typeof name !== 'string' || !name.trim()) throw new SkillError('SKILL.md needs a "name".')
  if (!SKILL_NAME.test(name)) throw new SkillError(`Skill name "${name}" must be lowercase letters, numbers and hyphens (max 64).`)
  if (typeof description !== 'string' || !description.trim()) throw new SkillError('SKILL.md needs a "description".')
  return { name, description: description.trim(), meta, body: m[2].trim() }
}

/** Rewrites the frontmatter name (used when keeping both copies of a clashing skill). */
export function renameSkillMd(text: string, newName: string): string {
  return text.replace(/^(﻿?---\r?\n[\s\S]*?^name:\s*)(.+)$/m, `$1${newName}`)
}
