import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildPart, figureTones, ownBox } from './build3d'
import { THEMES } from '../theme/themes'
import type { PartKind, PartOp } from '@shared/scene/types'

const theme = THEMES.sketchbook

function size(obj: THREE.Object3D): THREE.Vector3 {
  const mesh = obj.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh
  mesh.geometry.computeBoundingBox()
  return mesh.geometry.boundingBox!.getSize(new THREE.Vector3())
}

describe('buildPart', () => {
  it('builds a box with the requested dimensions, position and name', () => {
    const op: PartOp = { op: 'part', id: 'body', kind: 'box', size: [4, 1, 2], pos: [1, 2, 3] }
    const g = buildPart(op, theme)
    expect(g.name).toBe('body')
    expect(g.position.toArray()).toEqual([1, 2, 3])
    const s = size(g)
    expect(s.x).toBeCloseTo(4)
    expect(s.y).toBeCloseTo(1)
    expect(s.z).toBeCloseTo(2)
  })

  it('uses SX as diameter and SY as height for cylinders', () => {
    const s = size(buildPart({ op: 'part', id: 'w', kind: 'cylinder', size: [2, 0.5, 2], pos: [0, 0, 0] }, theme))
    expect(s.x).toBeCloseTo(2)
    expect(s.y).toBeCloseTo(0.5)
  })

  it('applies rotation in radians', () => {
    const g = buildPart({ op: 'part', id: 'r', kind: 'box', size: [1, 1, 1], pos: [0, 0, 0], rot: [0, 1.5, 0] }, theme)
    expect(g.rotation.y).toBeCloseTo(1.5)
  })

  it.each<PartKind>(['box', 'cylinder', 'sphere', 'cone', 'torus', 'capsule', 'rounded', 'wedge', 'hemisphere', 'tube', 'wheel', 'plate', 'screw', 'knob', 'dial', 'gear', 'spring', 'ruler', 'grille', 'button', 'screen', 'handle', 'fan'])('builds a %s with an ink outline', (kind) => {
    const g = buildPart({ op: 'part', id: 'p', kind, size: [1, 1, 1], pos: [0, 0, 0] }, theme)
    expect(g.children.some((c) => (c as THREE.Mesh).isMesh)).toBe(true)
    // Crease lines, or for smooth tubes (a spring) the silhouette alone: a second mesh pushed out behind the first.
    const creases = g.children.some((c) => (c as THREE.LineSegments).isLineSegments)
    expect(creases || g.children.filter((c) => (c as THREE.Mesh).isMesh).length >= 2).toBe(true)
  })

  it('never produces NaN geometry for zero or negative sizes', () => {
    const g = buildPart({ op: 'part', id: 'z', kind: 'torus', size: [0, -1, 0], pos: [0, 0, 0] }, theme)
    const s = size(g)
    expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true)
  })

  it('extrudes a profile outline along z, centered on its position', () => {
    const g = buildPart({ op: 'part', id: 'body', kind: 'profile', size: [1, 1, 2], pos: [0, 0, 0], points: [[-2, 0], [2, 0], [2, 1], [-1, 1.6]] }, theme)
    const s = size(g)
    expect(s.x).toBeGreaterThan(3.9)
    expect(s.y).toBeGreaterThan(1.5)
    expect(s.z).toBeCloseTo(2, 1)
    const mesh = g.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh
    const bb = mesh.geometry.boundingBox!
    expect(bb.min.z + bb.max.z).toBeCloseTo(0, 3)
  })

  it('spins a lathe outline around the vertical axis', () => {
    const s = size(buildPart({ op: 'part', id: 'vase', kind: 'lathe', size: [1, 1, 1], pos: [0, 0, 0], points: [[0.5, 0], [1, 1], [0.4, 2]] }, theme))
    expect(s.x).toBeCloseTo(2, 1)
    expect(s.y).toBeCloseTo(2, 1)
  })

  it('builds a wheel facing the viewer (axle along z) with a rim inside the tire', () => {
    const g = buildPart({ op: 'part', id: 'w', kind: 'wheel', size: [2, 0.6, 0], pos: [0, 0, 0] }, theme)
    const s = size(g)
    expect(s.x).toBeCloseTo(2, 1)
    expect(s.y).toBeCloseTo(2, 1)
    expect(s.z).toBeCloseTo(0.6, 1)
    expect(g.children.filter((c) => (c as THREE.Mesh).isMesh).length).toBeGreaterThan(2)
  })

  it('makes glass see-through', () => {
    const g = buildPart({ op: 'part', id: 'win', kind: 'box', size: [1, 1, 1], pos: [0, 0, 0], mat: 'glass' }, theme)
    const mesh = g.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh
    expect((mesh.material as THREE.Material).transparent).toBe(true)
  })

  it('builds a pipe through its points with a collar at each end', () => {
    const g = buildPart({ op: 'part', id: 'hose', kind: 'pipe', size: [0.2, 0.2, 0.2], pos: [0, 0, 0], path: [[0, 0, 0], [0, 1, 0], [2, 1, 0]] }, theme)
    const box = ownBox(g)
    expect(box.max.x).toBeGreaterThan(1.9)
    expect(box.max.y).toBeGreaterThan(1)
  })

  it('gives a dial a needle that acts can swing', () => {
    const g = buildPart({ op: 'part', id: 'gauge', kind: 'dial', size: [1, 0.2, 1], pos: [0, 0, 0] }, theme)
    expect(g.userData.needle).toBeInstanceOf(THREE.Group)
  })

  it('measures a part without the parts attached to it', () => {
    const base = buildPart({ op: 'part', id: 'base', kind: 'box', size: [2, 1, 2], pos: [0, 0, 0] }, theme)
    base.add(buildPart({ op: 'part', id: 'tower', kind: 'box', size: [1, 5, 1], pos: [0, 3, 0] }, theme))
    expect(ownBox(base).max.y).toBeCloseTo(0.5)
  })

  it('takes its tones from the theme paper and ink, and the accent it is given', () => {
    const light = figureTones(THEMES.sketchbook, '#3d5f8f')
    expect(light.dark).toBe(false)
    expect(light.accent[2]).toBeGreaterThan(light.accent[0])
    expect(figureTones(THEMES.blueprint).dark).toBe(true)
    // With no app accent the theme's own is used.
    expect(figureTones(THEMES.glass).accent[2]).toBeGreaterThan(0.9)
  })
})
