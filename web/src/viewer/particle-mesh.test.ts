import * as THREE from 'three'
import { describe, expect, test } from 'vitest'
import type { ParticleEmitterMeta } from '../api/types'
import { createParticleMesh } from './particle-mesh'
import { simulateTo } from './particles'

const constant = (...v: number[]) => ({ durationMs: 1000, interpolation: 1, keys: [[0, ...v]] })
const emitter = (blendMode = 4): ParticleEmitterMeta => ({
  index: 0, flags: 0, bone: 1, boneNode: 'bone_1', offsetGltf: [0, 0.1, 0], textureIndex: 1, textureFileDataId: null,
  blendMode, emitterType: 1, rows: 2, columns: 2,
  tracks: { emissionSpeed: constant(0.2), lifespan: constant(1.25), emissionRate: constant(8), areaX: constant(0.1), areaY: constant(0.1) },
  lifespanVariation: 0, emissionRateVariation: 0, scaleVariation: [0, 0], drag: 0,
  alpha: { times: [0, 1], values: [1, 0] },
})

describe('particle mesh', () => {
  test('draws the simulated particles at their positions, from the emitter offset', () => {
    const m = createParticleMesh(emitter(), null, 7)
    m.setTime(2)
    const want = simulateTo(emitter(), 7, 2).particles
    const geo = m.object.geometry
    expect(geo.instanceCount).toBe(want.length)
    expect(Array.from(geo.getAttribute('iCenter').array.slice(0, 3))).toEqual(want[0].pos.map(Math.fround))
    expect(m.object.position.toArray()).toEqual([0, 0.1, 0])
    m.dispose()
  })

  test('a world-space emitter (flag 0x10) leaves its particles where they were born as it moves on; a local one carries them', () => {
    const x = (m: ReturnType<typeof createParticleMesh>) => m.object.geometry.getAttribute('iCenter').getX(0)
    const run = (flags: number) => {
      const holder = new THREE.Group()
      const m = createParticleMesh({ ...emitter(), flags }, null, 7)
      holder.add(m.object)
      holder.updateMatrixWorld(true)
      m.update(0.5)
      const before = x(m)
      holder.position.x = 5
      holder.updateMatrixWorld(true)
      m.update(0)
      return x(m) - before
    }
    expect(run(0x10)).toBeCloseTo(-5)
    expect(run(0)).toBeCloseTo(0)
  })

  test('advances on update and keeps drawing', () => {
    const m = createParticleMesh(emitter(), null, 7)
    m.update(0.5)
    expect(m.object.geometry.instanceCount).toBe(4)
    m.dispose()
  })

  test('a twinkling particle out of its share of the time is not drawn', () => {
    const m = createParticleMesh({ ...emitter(), twinklePercent: 0, twinkleScale: [1, 1], twinkleSpeed: 1 }, null, 7)
    m.setTime(2)
    expect(m.object.geometry.instanceCount).toBe(0)
    m.dispose()
  })

  test('a head and tail emitter draws two quads per particle: the head, then its tail back along the velocity', () => {
    const m = createParticleMesh({ ...emitter(), flags: 0x60000, tailLength: 0.5 }, null, 7)
    m.setTime(2)
    const want = simulateTo(emitter(), 7, 2).particles
    const geo = m.object.geometry
    expect(geo.instanceCount).toBe(want.length * 2)
    const kind = geo.getAttribute('iKind')
    expect([kind.getX(0), kind.getX(1)]).toEqual([0, 1])
    const tail = geo.getAttribute('iTail')
    expect(tail.getY(1)).toBeCloseTo(-want[0].vel[1] * 0.5, 5)
    m.dispose()
  })

  test('additive emitters add their colour without writing depth', () => {
    const add = createParticleMesh(emitter(4), null, 1).object.material as THREE.ShaderMaterial
    expect(add.blending).toBe(THREE.CustomBlending)
    expect(add.blendDst).toBe(THREE.OneFactor)
    expect(add.depthWrite).toBe(false)
    const alpha = createParticleMesh(emitter(2), null, 1).object.material as THREE.ShaderMaterial
    expect(alpha.blendDst).toBe(THREE.OneMinusSrcAlphaFactor)
  })
})

describe('multi-texture particle mesh', () => {
  const multi = (flags: number): ParticleEmitterMeta => ({
    ...emitter(), flags,
    multiTexture: { textureFileDataIds: [1, 2, 3], scale: [1, 2], scrollMid: [[0.5, 0], [0, 0]], scrollRange: [[0, 0], [0, 0]] },
    exp2: { zSource: 0, colorMult: 1.5, alphaMult: 0.8 },
  })

  test('picks the game\'s combiner: 2 colour and 3 alpha textures, or 3 colour textures with flag 0x40000000', () => {
    const shader = (m: ReturnType<typeof createParticleMesh>) => m.object.material.uniforms.uCombiner.value
    const t = [new THREE.Texture(), new THREE.Texture()]
    expect(shader(createParticleMesh(emitter(), null, 1))).toBe(0)
    expect(shader(createParticleMesh(multi(0x10000000), null, 1, t))).toBe(1)
    expect(shader(createParticleMesh(multi(0x50000000), null, 1, t))).toBe(2)
  })

  test('takes the EXP2 colour and alpha multipliers, and 1 without EXP2', () => {
    const u = createParticleMesh(multi(0x10000000), null, 1).object.material.uniforms
    expect([u.uColorMult.value, u.uAlphaMult.value]).toEqual([1.5, 0.8])
    const plain = createParticleMesh(emitter(), null, 1).object.material.uniforms
    expect([plain.uColorMult.value, plain.uAlphaMult.value]).toEqual([1, 1])
  })

  test('writes each particle\'s texture offsets and alpha cutoff', () => {
    const m = createParticleMesh(multi(0x10000000), null, 7)
    m.setTime(2)
    const p = simulateTo(multi(0x10000000), 7, 2).particles[0]
    const geo = m.object.geometry
    expect(Array.from(geo.getAttribute('iTex').array.slice(0, 4))).toEqual([p.tex![0][0], p.tex![0][1], p.tex![1][0], p.tex![1][1]].map(Math.fround))
    expect(geo.getAttribute('iCutoff').getX(0)).toBe(0)
  })
})
