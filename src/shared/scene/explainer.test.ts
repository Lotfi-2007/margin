import { describe, expect, it } from 'vitest'
import { parseLine } from './parser'
import { explainerLayout } from './explainer'
import { ICONS, ICON_ALIASES, ICON_NAMES, resolveIcon } from './iconSet'
import type { SceneOp } from './types'

const ops = (src: string): SceneOp[] => src.split('\n').map((l) => parseLine(l.trim())).filter((o): o is SceneOp => !!o)
const M = { font: 3.4, charEm: 0.42 }

describe('icon library', () => {
  it('has over a hundred icons and every alias points at one', () => {
    expect(ICON_NAMES.length).toBeGreaterThan(100)
    for (const [word, name] of Object.entries(ICON_ALIASES)) expect(ICONS[name], word).toBeTruthy()
  })

  it('finds icons by name, alias, plural, -ing and hyphenated parts', () => {
    expect(resolveIcon('rocket')).toBe('rocket')
    expect(resolveIcon('Developer')).toBe('code')
    expect(resolveIcon('trees')).toBe('tree')
    expect(resolveIcon('thinking')).toBe('brain')
    expect(resolveIcon('rocket-launch')).toBe('rocket')
    expect(resolveIcon('flux-capacitor')).toBeNull()
  })
})

describe('explainer commands', () => {
  it('parses headers and entries with optional icons', () => {
    expect(parseLine('list "The job in 3 parts"')).toEqual({ op: 'explainer', kind: 'list', title: 'The job in 3 parts' })
    expect(parseLine('item terminal "Teach developers" "docs, demos"')).toEqual({ op: 'entry', slot: 'item', icon: 'terminal', text: 'Teach developers', detail: 'docs, demos' })
    expect(parseLine('pro "no commute"')).toEqual({ op: 'entry', slot: 'pro', text: 'no commute' })
    expect(parseLine('compare "Laptop" "Desktop" left=laptop right=monitor')).toMatchObject({ kind: 'compare', a: 'Laptop', b: 'Desktop', iconA: 'laptop', iconB: 'monitor' })
    expect(parseLine('hub brain "Memory"')).toMatchObject({ kind: 'hub', icon: 'brain', title: 'Memory' })
    expect(parseLine('quadrant "Priorities" "effort" "impact"')).toMatchObject({ kind: 'quadrant', title: 'Priorities', a: 'effort', b: 'impact' })
    expect(parseLine('event "1969" "Moon landing"')).toMatchObject({ slot: 'event', text: '1969', detail: 'Moon landing' })
    expect(parseLine('icon flux-capacitor 10 10')).toMatchObject({ op: 'icon', name: 'flux-capacitor' })
  })
})

describe('explainer layouts', () => {
  const cases: Record<string, string> = {
    list: 'list "Parts"\nitem terminal "Teach"\nitem people "Community" "events"\nitem megaphone "Represent"',
    steps: 'steps "Mail"\nstep pencil "Write"\nstep mail "Post"\nstep truck "Carry"\nstep home "Deliver"',
    compare: 'compare "Laptop" "Desktop" left=laptop right=monitor\nleft "goes anywhere"\nright "more power"',
    proscons: 'proscons "Remote work"\npro "no commute"\ncon "lonely"',
    timeline: 'timeline "Space"\nevent rocket "1957" "Sputnik"\nevent "1969" "Moon landing"\nevent "2000" "ISS crew"',
    cycle: 'cycle "Water"\nstage sun "Evaporation"\nstage cloud "Condensation"\nstage drop "Rain"\nstage wave "Collection"',
    hub: 'hub brain "Memory"\nspoke eye "Seeing"\nspoke talk "Talking"\nspoke book "Reading"',
    funnel: 'funnel "Sales"\nlevel "Visitors" "10,000"\nlevel "Sign-ups" "1,200"\nlevel "Customers" "90"',
    quadrant: 'quadrant "Tasks" "effort" "impact"\ncell rocket "Quick wins"\ncell trophy "Big bets"\ncell "Fill-ins"\ncell "Skip"',
    stats: 'stats "This year"\nstat people "12k" "new users"\nstat growth "42%" "growth"'
  }

  for (const [kind, src] of Object.entries(cases)) {
    it(`lays out ${kind} with sensible bounds`, () => {
      const ex = explainerLayout(ops(src), M)
      expect(ex?.kind).toBe(kind)
      expect(ex!.texts.length).toBeGreaterThan(1)
      expect(ex!.bounds.w).toBeGreaterThan(10)
      expect(ex!.bounds.h).toBeGreaterThan(5)
      for (const t of ex!.texts) expect(Number.isFinite(t.x) && Number.isFinite(t.y)).toBe(true)
    })
  }

  it('keeps earlier entries in place as new ones stream in', () => {
    const base = ops(cases.list)
    const before = explainerLayout(base.slice(0, 3), M)!.texts.map((t) => [t.x, t.y])
    const after = explainerLayout(base, M)!.texts.map((t) => [t.x, t.y])
    expect(after.slice(0, before.length)).toEqual(before)
  })

  it('uses only the latest explainer in a scene', () => {
    expect(explainerLayout(ops(cases.list + '\n' + cases.stats), M)?.kind).toBe('stats')
    expect(explainerLayout(ops('node a "A" 10 10'), M)).toBeNull()
  })
})
