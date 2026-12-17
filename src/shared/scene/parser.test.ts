import { describe, expect, it } from 'vitest'
import { parseLine } from './parser'
import { SceneLineStream } from './stream'

describe('parseLine', () => {
  it('parses a node with shape', () => {
    expect(parseLine('node a "Battery" 10 20 shape=box')).toEqual({
      op: 'node',
      id: 'a',
      label: 'Battery',
      x: 10,
      y: 20,
      shape: 'box'
    })
  })

  it('parses an arrow with label and flags', () => {
    expect(parseLine('arrow a b "power" dashed curve=0.3')).toEqual({
      op: 'arrow',
      from: 'a',
      to: 'b',
      label: 'power',
      dashed: true,
      curve: 0.3
    })
  })

  it('parses a 3D part with rotation and parent', () => {
    expect(parseLine('part wheel cylinder 1 0.4 1 2 0 -1 rot=0,1.5,0 color=ink parent=body')).toEqual({
      op: 'part',
      id: 'wheel',
      kind: 'cylinder',
      size: [1, 0.4, 1],
      pos: [2, 0, -1],
      rot: [0, 1.5, 0],
      color: 'ink',
      parent: 'body'
    })
  })

  it('parses a screen mark with text', () => {
    expect(parseLine('mark circle 100 200 50 50 "click"')).toEqual({
      op: 'mark',
      kind: 'circle',
      x: 100,
      y: 200,
      w: 50,
      h: 50,
      text: 'click'
    })
  })

  it('parses a chip', () => {
    expect(parseLine('chip "Show it in 3D"')).toEqual({ op: 'chip', text: 'Show it in 3D' })
  })

  it('parses title, mode, focus, label, anim, camera, text, icon, line', () => {
    expect(parseLine('title "Electric drive"')).toEqual({ op: 'title', text: 'Electric drive' })
    expect(parseLine('mode 3d')).toEqual({ op: 'mode', mode: '3d' })
    expect(parseLine('focus 10 20 300 400')).toEqual({ op: 'focus', x: 10, y: 20, w: 300, h: 400 })
    expect(parseLine('label wheel "Drive motor" side=right')).toEqual({
      op: 'label',
      part: 'wheel',
      text: 'Drive motor',
      side: 'right'
    })
    expect(parseLine('anim wheel spin axis=x speed=2')).toEqual({
      op: 'anim',
      part: 'wheel',
      kind: 'spin',
      axis: 'x',
      speed: 2
    })
    expect(parseLine('camera 4 3 6')).toEqual({ op: 'camera', pos: [4, 3, 6] })
    expect(parseLine('text "note" 5 6 size=4')).toEqual({ op: 'text', text: 'note', x: 5, y: 6, size: 4 })
    expect(parseLine('icon battery 5 6 size=8')).toEqual({ op: 'icon', name: 'battery', x: 5, y: 6, size: 8 })
    expect(parseLine('line 1 2 3 4 dashed')).toEqual({ op: 'line', x1: 1, y1: 2, x2: 3, y2: 4, dashed: true })
  })

  it('handles escaped quotes in labels', () => {
    expect(parseLine('node q "say \\"hi\\"" 1 2')).toMatchObject({ label: 'say "hi"' })
  })

  it('returns null for blanks, comments, unknown verbs and bad values', () => {
    expect(parseLine('')).toBeNull()
    expect(parseLine('   # just a comment')).toBeNull()
    expect(parseLine('blorp 1 2')).toBeNull()
    expect(parseLine('node a "x" 1')).toBeNull()
    expect(parseLine('node a "x" 1 abc')).toBeNull()
    expect(parseLine('part p 9blob 1 1 1 0 0 0')).toBeNull()
    expect(parseLine('mode 4d')).toBeNull()
  })

  it('never throws on garbage', () => {
    for (const s of ['"', 'node "', 'arrow', 'part', '\u0000\u0001', 'mark circle x', 'node a "unterminated 1 2']) {
      expect(() => parseLine(s)).not.toThrow()
    }
  })
})

describe('parseLine v2 vocabulary', () => {
  it('turns \\n in strings into real line breaks', () => {
    expect(parseLine('node v "Voice files\\n(~few MB)" 10 10')).toMatchObject({ label: 'Voice files\n(~few MB)' })
  })

  it.each(['rounded', 'hexagon', 'triangle', 'parallelogram', 'cylinder', 'cloud', 'document', 'star', 'person'])('accepts shape=%s', (shape) => {
    expect(parseLine(`node a "A" 1 2 shape=${shape}`)).toMatchObject({ shape })
  })

  it('parses arrow routing and head options', () => {
    expect(parseLine('arrow a b route=elbow head=none thick')).toEqual({
      op: 'arrow', from: 'a', to: 'b', route: 'elbow', head: 'none', thick: true
    })
  })

  it('parses a free curve with an arrowhead', () => {
    expect(parseLine('curve 10 10 30 0 50 10 arrow dashed color=red')).toEqual({
      op: 'curve', x1: 10, y1: 10, cx: 30, cy: 0, x2: 50, y2: 10, arrow: true, dashed: true, color: 'red'
    })
  })

  it('parses a group container', () => {
    expect(parseLine('group g1 "Backend" 10 10 40 30 color=blue')).toEqual({
      op: 'group', id: 'g1', label: 'Backend', x: 10, y: 10, w: 40, h: 30, color: 'blue'
    })
  })

  it('parses a safe SVG path and rejects anything else', () => {
    expect(parseLine('path "M 0 0 C 10 20, 30 20, 40 0" fill=yellow')).toEqual({ op: 'path', d: 'M 0 0 C 10 20, 30 20, 40 0', fill: 'yellow' })
    expect(parseLine('path "M 0 0 url(javascript:x)"')).toBeNull()
  })

  it('parses "none" (no sketch needed)', () => {
    expect(parseLine('none')).toEqual({ op: 'none' })
  })

  it('parses a mark aimed at words on screen, with spaces and = inside the quotes', () => {
    expect(parseLine('mark circle find="Σ ni = N" "the rule"')).toEqual({
      op: 'mark', kind: 'circle', x: 0, y: 0, w: 0, h: 0, find: 'Σ ni = N', text: 'the rule'
    })
  })

  it('parses a mark aimed at a UI element', () => {
    expect(parseLine('mark circle on=e12 "Save"')).toEqual({ op: 'mark', kind: 'circle', x: 0, y: 0, w: 0, h: 0, target: 12, text: 'Save' })
    expect(parseLine('mark box 10 10 20 20 on=e3')).toMatchObject({ target: 3, x: 10 })
  })
})

describe('parseLine 3D v3 vocabulary', () => {
  it('parses new part kinds with material and corner radius', () => {
    expect(parseLine('part cab rounded 2 1 1.6 0 1 0 mat=glass r=0.3')).toEqual({
      op: 'part', id: 'cab', kind: 'rounded', size: [2, 1, 1.6], pos: [0, 1, 0], mat: 'glass', round: 0.3
    })
    expect(parseLine('part fl wheel 1 0.4 0 1.4 0.5 0.9')?.op).toBe('part')
  })

  it('parses an extruded side profile', () => {
    expect(parseLine('shape body "-2,0 2,0 2,1 -1,1.5" 1.8 0 0.3 0 color=red r=0.1')).toEqual({
      op: 'part', id: 'body', kind: 'profile', size: [1, 1, 1.8], pos: [0, 0.3, 0],
      points: [[-2, 0], [2, 0], [2, 1], [-1, 1.5]], color: 'red', round: 0.1
    })
  })

  it('parses a lathe outline', () => {
    expect(parseLine('lathe vase "0.5,0 1,1 0.4,2" 0 0 0 mat=glass')).toMatchObject({ op: 'part', kind: 'lathe', points: [[0.5, 0], [1, 1], [0.4, 2]], mat: 'glass' })
  })

  it('rejects malformed outlines', () => {
    expect(parseLine('shape b "1,2 3" 1 0 0 0')).toBeNull()
    expect(parseLine('shape b "1,2 3,4" 1 0 0 0')).toBeNull()
  })
})

describe('SceneLineStream', () => {
  it('skips garbage and keeps going', () => {
    const s = new SceneLineStream()
    const ops = s.push(['node a "x" 1', 'blorp 1 2', 'arrow a', 'node b "y" 5 5', ''].join('\n'))
    expect(ops).toEqual([{ op: 'node', id: 'b', label: 'y', x: 5, y: 5 }])
  })

  it('buffers a line split mid-token across chunks', () => {
    const s = new SceneLineStream()
    expect(s.push('node a "Bat')).toEqual([])
    const ops = s.push('tery" 1 2\nnode b "c" 3 4\n')
    expect(ops.map((o) => (o as { id: string }).id)).toEqual(['a', 'b'])
    expect(ops[0]).toMatchObject({ label: 'Battery' })
  })

  it('flushes the last unterminated line on end()', () => {
    const s = new SceneLineStream()
    s.push('chip "one"\nchip "two"')
    expect(s.end()).toEqual([{ op: 'chip', text: 'two' }])
  })

  it('handles CRLF and strips markdown fences', () => {
    const s = new SceneLineStream()
    const ops = s.push('```\r\ntitle "T"\r\n```\r\n')
    expect(ops).toEqual([{ op: 'title', text: 'T' }])
  })
})

describe('grammar examples', () => {
  it('every line of the car example parses', async () => {
    const { CAR_EXAMPLE } = await import('./grammar')
    for (const line of CAR_EXAMPLE.split('\n')) expect(parseLine(line), line).not.toBeNull()
  })
})

describe('parseLine 2D illustration shapes', () => {
  it('parses circle, ellipse, rect and poly with fills', () => {
    expect(parseLine('circle 10 20 5 fill=red')).toEqual({ op: 'fig', kind: 'circle', x: 10, y: 20, w: 10, h: 10, fill: 'red' })
    expect(parseLine('ellipse 10 20 6 3 hatch color=blue')).toEqual({ op: 'fig', kind: 'ellipse', x: 10, y: 20, w: 12, h: 6, color: 'blue', hatch: true })
    expect(parseLine('rect 0 0 8 4 r=1 dashed')).toEqual({ op: 'fig', kind: 'rect', x: 0, y: 0, w: 8, h: 4, round: 1, dashed: true })
    expect(parseLine('poly "0,0 4,0 2,3" fill=#abc')).toMatchObject({ op: 'fig', kind: 'poly', points: [[0, 0], [4, 0], [2, 3]], fill: '#abc' })
  })

  it('parses a node background tint', () => {
    expect(parseLine('node a "A" 1 2 fill=yellow')).toMatchObject({ fill: 'yellow' })
  })
})

describe('parseLine 3D copies and shells', () => {
  it('parses mirror, ring and arc', () => {
    expect(parseLine('part fin wedge 0.1 1 0.6 0.5 0.3 0 ring=4 color=gray')).toMatchObject({ kind: 'wedge', ring: 4 })
    expect(parseLine('part wheel wheel 0.9 0.4 0 1.4 0.45 0.9 mirror=z')).toMatchObject({ mirror: 'z' })
    expect(parseLine('part shield tube 3.04 6 2.96 0 3 0 arc=150')).toMatchObject({ kind: 'tube', arc: 150 })
    expect(parseLine('lathe body "0,0 1,0 1,8 0,10" 0 0 0 ring=1')).not.toHaveProperty('ring')
    expect(parseLine('part x box 1 1 1 0 0 0 arc=400')).not.toHaveProperty('arc')
  })
})

describe('parseLine round parts with two sizes', () => {
  it('accepts SX SY X Y Z for round parts (the third size is unused)', () => {
    expect(parseLine('part raptor cone 0.09 0.22 0.27 -5.4 0 ring=20')).toMatchObject({ kind: 'cone', size: [0.09, 0.22, 0.09], pos: [0.27, -5.4, 0], ring: 20 })
    expect(parseLine('part mount cylinder 0.62 0.1 0 -5.24 0')).toMatchObject({ size: [0.62, 0.1, 0.62], pos: [0, -5.24, 0] })
    expect(parseLine('part c cylinder 1 2 1 0 0 0')).toMatchObject({ size: [1, 2, 1], pos: [0, 0, 0] })
    expect(parseLine('part b box 1 2 0 0 0')).toBeNull()
  })
})

describe('parseLine lathe/shape written as part kinds', () => {
  it('reads "part ID lathe …" and "part ID shape …" as the lathe and shape verbs', () => {
    expect(parseLine('part superheavy lathe "0,0 1.6,0 1.6,9 0,11" 0 0.2 0 color=#d8dde3 mat=metal')).toMatchObject({ op: 'part', id: 'superheavy', kind: 'lathe', pos: [0, 0.2, 0], mat: 'metal' })
    expect(parseLine('part flaps shape "-1.2,13.4 -1.2,14.2 0,13.9" 0.06 0 0 0 parent=ship')).toMatchObject({ op: 'part', id: 'flaps', kind: 'profile', size: [1, 1, 0.06], parent: 'ship' })
  })
})

describe('parseLine figure language', () => {
  it('attaches a part to another with on= and at=, with no position', () => {
    expect(parseLine('part gauge dial 0.9 0.2 on=arm at=right')).toEqual({ op: 'part', id: 'gauge', kind: 'dial', size: [0.9, 0.2, 0.9], pos: [0, 0, 0], on: 'arm', at: 'right' })
  })

  it('reads the numbers after the size as an offset from the centered spot', () => {
    expect(parseLine('part stand rounded 1 0.7 1 on=base at=top -2 0 0.5 r=0.1')).toMatchObject({ on: 'base', at: 'top', pos: [-2, 0, 0.5], round: 0.1 })
  })

  it('still needs a position when the part is not attached', () => {
    expect(parseLine('part a box 1 1 1')).toBeNull()
  })

  it('maps other words for the detailed kinds, and takes one number for a sphere', () => {
    expect(parseLine('part b bolt 0.2 0.1 1 2 3')).toMatchObject({ kind: 'screw', pos: [1, 2, 3] })
    expect(parseLine('part p propeller 1 0.1 on=motor blades=4')).toMatchObject({ kind: 'fan', count: 4 })
    expect(parseLine('part tip sphere 0.12 on=stem at=below')).toMatchObject({ kind: 'sphere', size: [0.12, 0.12, 0.12], at: 'bottom' })
  })

  it('parses a pipe through 3D points', () => {
    expect(parseLine('pipe hose "0,0,0 0,1,0 2,1,0" 0.2 color=accent')).toEqual({ op: 'part', id: 'hose', kind: 'pipe', size: [0.2, 0.2, 0.2], pos: [0, 0, 0], path: [[0, 0, 0], [0, 1, 0], [2, 1, 0]], color: 'accent' })
    expect(parseLine('pipe hose "0,0 1,1" 0.2')).toBeNull()
  })

  it('draws a made-up kind as the plain solid its numbers describe', () => {
    expect(parseLine('part ball float 0.5 on=arm at=left')).toMatchObject({ kind: 'sphere', size: [0.5, 0.5, 0.5] })
    expect(parseLine('part tank reservoir 2 3 2 0 0 0')).toMatchObject({ kind: 'rounded', size: [2, 3, 2] })
  })

  it('accepts a pipe written as a part, with the diameter first', () => {
    expect(parseLine('part inlet pipe 0.14 "2,1,1 1,2,0" color=blue')).toMatchObject({ kind: 'pipe', size: [0.14, 0.14, 0.14], path: [[2, 1, 1], [1, 2, 0]] })
  })

  it('seats a part inside a housing', () => {
    expect(parseLine('part valve cylinder 0.3 1.2 on=tank at=inside -1 0 0')).toMatchObject({ on: 'tank', at: 'inside', pos: [-1, 0, 0] })
    expect(parseLine('part valve cylinder 0.3 1.2 on=tank at=floor')).toMatchObject({ at: 'inside' })
  })

  it('parses tweaks, and acts that follow one', () => {
    expect(parseLine('tweak level slider "Water level" 0 100 60 unit=%')).toEqual({ op: 'tweak', id: 'level', kind: 'slider', label: 'Water level', min: 0, max: 100, value: 60, unit: '%' })
    expect(parseLine('tweak lid toggle "Lid off" on')).toEqual({ op: 'tweak', id: 'lid', kind: 'toggle', label: 'Lid off', min: 0, max: 1, value: 1 })
    expect(parseLine('tweak bad slider "X" 5 5')).toBeNull()
    expect(parseLine('act water slide axis=y by=1 with=level')).toEqual({ op: 'act', part: 'water', kind: 'slide', axis: 'y', by: 1, with: 'level' })
  })

  it('parses acts, the control, the readout, the hint and explode', () => {
    expect(parseLine('act carriage slide axis=x by=-0.9')).toEqual({ op: 'act', part: 'carriage', kind: 'slide', axis: 'x', by: -0.9 })
    expect(parseLine('act lamp glow')).toEqual({ op: 'act', part: 'lamp', kind: 'glow' })
    expect(parseLine('control button "IGNITE" "SHUT DOWN"')).toEqual({ op: 'control', kind: 'button', label: 'IGNITE', off: 'SHUT DOWN' })
    expect(parseLine('control loop')).toEqual({ op: 'control', kind: 'loop' })
    expect(parseLine('readout "reads {0..14.0} mm"')).toEqual({ op: 'readout', text: 'reads {0..14.0} mm' })
    expect(parseLine('hint "HOVER TO SLIDE"')).toEqual({ op: 'hint', text: 'HOVER TO SLIDE' })
    expect(parseLine('explode')).toEqual({ op: 'explode' })
  })
})
