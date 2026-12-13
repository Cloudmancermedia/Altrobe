import { describe, expect, test } from 'vitest'
import type { RibbonEmitterMeta } from '../api/types'
import { advanceRibbon, createRibbonState, ribbonLife, stripVertices, type RibbonHead } from './ribbons'

const constant = (...v: number[]) => ({ durationMs: 1000, interpolation: 1, keys: [[0, ...v]] })
const ribbon = (over: Partial<RibbonEmitterMeta> = {}): RibbonEmitterMeta => ({
  index: 0, bone: 1, boneNode: 'bone_1', offsetGltf: [0, 0, 0], textureIndex: 0, textureFileDataId: null,
  blendMode: 4, materialFlags: 0, edgesPerSecond: 50, edgeLifetime: 0.5, gravity: 0, rows: 1, columns: 1,
  tracks: { heightAbove: constant(0.3), heightBelow: constant(0.2), color: constant(1, 0.5, 0), alpha: constant(0.8) },
  ...over,
})
// A head moving along +x at `speed`, its vertical straight up.
const at = (x: number): RibbonHead => ({ pos: [x, 0, 0], vertical: [0, 1, 0] })
const run = (r: RibbonEmitterMeta, seconds: number, speed = 2, dt = 1 / 60) => {
  const s = createRibbonState(r)
  let t = 0
  for (; t < seconds - 1e-9; t += dt) advanceRibbon(s, dt, at((t + dt) * speed))
  return s
}

describe('ribbon trail', () => {
  test('lays edgesPerSecond edges a second behind a moving head', () => {
    const s = run(ribbon({ edgeLifetime: 2 }), 0.4)
    expect(s.edges.length).toBe(20)
  })

  test('drops edges older than their lifetime, so the trail keeps a fixed length', () => {
    const s = run(ribbon(), 2)
    expect(Math.max(...s.edges.map((e) => e.age))).toBeLessThan(0.5)
    expect(s.edges.length).toBeGreaterThanOrEqual(24)
    expect(s.edges.length).toBeLessThanOrEqual(26)
    // The oldest edge sits about lifetime * speed behind the head.
    const oldest = s.edges[s.edges.length - 1]
    expect(4 - oldest.above[0]).toBeCloseTo(1, 1)
  })

  test('an edge spans heightAbove up and heightBelow down along the vertical', () => {
    const s = run(ribbon(), 0.1)
    const e = s.edges[0]
    expect(e.above[1]).toBeCloseTo(0.3)
    expect(e.below[1]).toBeCloseTo(-0.2)
  })

  test('keeps a live edge at the head, so the trail starts at the bone', () => {
    const s = run(ribbon(), 0.25)
    expect(s.head?.above[0]).toBeCloseTo(0.5)
  })

  test('the lifetime is at least a quarter second, as in the game', () => {
    expect(ribbonLife(ribbon({ edgeLifetime: 0.1 }))).toBe(0.25)
  })

  test('gravity moves old edges up (positive) along the world up axis', () => {
    const s = run(ribbon({ gravity: 1 }), 0.4, 0)
    const oldest = s.edges[s.edges.length - 1]
    expect(oldest.above[1]).toBeGreaterThan(0.3 + 0.1)
  })

  test('lays nothing while the visibility track is off', () => {
    const r = ribbon({ tracks: { ...ribbon().tracks, visibility: { durationMs: 1000, interpolation: 0, keys: [[0, 0]] } } })
    const s = run(r, 0.4)
    expect(s.edges.length).toBe(0)
    expect(s.head).toBeNull()
  })

  test('strip vertices run head first; U goes 0 to 1 by age and V is below 0, above 1', () => {
    const s = run(ribbon(), 2)
    const v = stripVertices(s)
    expect(v.count).toBe((s.edges.length + 1) * 2)
    // Pairs of (below, above): the head first.
    expect([v.uv[0], v.uv[1], v.uv[2], v.uv[3]]).toEqual([0, 0, 0, 1])
    const last = (v.count - 1) * 2
    expect(v.uv[last]).toBeGreaterThan(0.9)
    expect(v.uv[last]).toBeLessThanOrEqual(1)
    // Each edge keeps the colour and alpha of the moment it was laid.
    expect(Array.from(v.color.slice(4, 8))).toEqual([1, 0.5, 0, 0.8].map(Math.fround))
  })

  test('the texSlot track picks an atlas cell for the whole strip', () => {
    const r = ribbon({ rows: 2, columns: 2, tracks: { ...ribbon().tracks, texSlot: { durationMs: 1000, interpolation: 0, keys: [[0, 3]] } } })
    const v = stripVertices(run(r, 1))
    // Cell 3 is column 1, row 1: u from 0.5, v from 0.5 to 1.
    expect([v.uv[0], v.uv[1], v.uv[3]]).toEqual([0.5, 0.5, 1])
  })
})
