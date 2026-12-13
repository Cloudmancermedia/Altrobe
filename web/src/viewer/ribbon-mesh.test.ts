import * as THREE from 'three'
import { describe, expect, test } from 'vitest'
import type { RibbonEmitterMeta } from '../api/types'
import { createRibbonMesh } from './ribbon-mesh'

const constant = (...v: number[]) => ({ durationMs: 1000, interpolation: 1, keys: [[0, ...v]] })
const ribbon: RibbonEmitterMeta = {
  index: 2, bone: 1, boneNode: 'bone_1', offsetGltf: [0, 0, 0], textureIndex: 0, textureFileDataId: null,
  blendMode: 4, materialFlags: 0x4, edgesPerSecond: 30, edgeLifetime: 0.5, gravity: 0, rows: 1, columns: 1,
  tracks: { heightAbove: constant(0.1), heightBelow: constant(0.1) },
}

describe('ribbon mesh', () => {
  test('a bone flying along +x leaves its trail behind in the world', () => {
    const holder = new THREE.Group()
    const m = createRibbonMesh(ribbon, null)
    holder.add(m.object)
    m.setTime(0)
    for (let i = 1; i <= 15; i++) { holder.position.x = i * 0.1; m.update(1 / 30) }
    const pos = m.object.geometry.getAttribute('position')
    const count = m.object.geometry.drawRange.count
    expect(count).toBeGreaterThan(6)
    // Drawn in the bone's space: the head at the bone, the tail behind it along -x.
    expect(pos.getX(0)).toBeCloseTo(0)
    expect(pos.getX(pos.count > 2 ? 2 * 14 : 0)).toBeLessThan(-1)
    expect(m.object.name).toBe('ribbon_2')
    expect(m.object.material.side).toBe(THREE.DoubleSide)
    m.dispose()
  })

  test('the WoW Y axis (glTF -z) of the bone sets which way the edge stands', () => {
    const holder = new THREE.Group()
    const m = createRibbonMesh(ribbon, null)
    holder.add(m.object)
    m.update(1 / 30)
    const pos = m.object.geometry.getAttribute('position')
    // Head edge: below then above, 0.1 either side along glTF -z.
    expect(pos.getZ(0)).toBeCloseTo(0.1)
    expect(pos.getZ(1)).toBeCloseTo(-0.1)
    m.dispose()
  })

  test('setTime starts the trail over', () => {
    const holder = new THREE.Group()
    const m = createRibbonMesh(ribbon, null)
    holder.add(m.object)
    for (let i = 1; i <= 10; i++) { holder.position.x = i * 0.1; m.update(1 / 30) }
    m.setTime(0)
    expect(m.object.geometry.drawRange.count).toBe(0)
    m.dispose()
  })
})
