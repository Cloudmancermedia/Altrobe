import { describe, expect, test } from 'vitest'
import type { ParticleEmitterMeta } from '../api/types'
import { MAX_PARTICLES, advance, appearance, createState, quadKinds, rng, scrollTextures, twinkle, sampleCurve, sampleTrack, simulateTo, spawn, spinAngle, tailVector, type Particle } from './particles'

const constant = (...v: number[]) => ({ durationMs: 1000, interpolation: 1, keys: [[0, ...v]] })

// A plane emitter like the Warlord's shoulder glow (model 143212): 8 particles a second that drift
// straight up and live 1.25 s.
const glow = (over: Partial<ParticleEmitterMeta> = {}): ParticleEmitterMeta => ({
  index: 0, flags: 0, bone: 1, boneNode: 'bone_1', offsetGltf: [0, 0, 0], textureIndex: 1, textureFileDataId: 203839,
  blendMode: 4, emitterType: 1, rows: 1, columns: 1,
  tracks: {
    emissionSpeed: constant(0.2), speedVariation: constant(0), verticalRange: constant(0), horizontalRange: constant(Math.PI * 2),
    lifespan: constant(1.25), emissionRate: constant(8), areaX: constant(0.2), areaY: constant(0.1),
  },
  lifespanVariation: 0, emissionRateVariation: 0,
  color: { times: [0, 0.5, 1], values: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] },
  alpha: { times: [0, 0.5, 1], values: [0, 1, 0] },
  scale: { times: [0, 1], values: [[0.1, 0.1], [0.3, 0.3]] },
  scaleVariation: [0, 0], drag: 0,
  ...over,
})

describe('tracks and curves', () => {
  test('a track interpolates between keys and loops over its duration', () => {
    const t = { durationMs: 1000, interpolation: 1, keys: [[0, 10], [500, 20]] }
    expect(sampleTrack(t, 250, [0])).toEqual([15])
    expect(sampleTrack(t, 1250, [0])).toEqual([15])
    expect(sampleTrack(t, 750, [0])).toEqual([20]) // holds the last key to the end of the loop
  })

  test('a step track holds each key, and a missing track gives the fallback', () => {
    expect(sampleTrack({ durationMs: 1000, interpolation: 0, keys: [[0, 10], [500, 20]] }, 400, [0])).toEqual([10])
    expect(sampleTrack(undefined, 400, [7])).toEqual([7])
  })

  test('a lifetime curve interpolates by the fraction of life', () => {
    expect(sampleCurve(glow().color, 0.25, [1, 1, 1])).toEqual([0.5, 0.5, 0])
    expect(sampleCurve(glow().alpha, 0.75, [1])).toEqual([0.5])
    expect(sampleCurve(null, 0.5, [1])).toEqual([1])
  })
})

describe('spawning', () => {
  test('a plane emitter with no vertical range shoots straight up (glTF +Y) from inside its area', () => {
    const random = rng(1)
    for (let i = 0; i < 50; i++) {
      const p = spawn(glow(), 0, random)
      expect(p.vel[0]).toBeCloseTo(0, 6)
      expect(p.vel[1]).toBeCloseTo(0.2, 6)
      expect(p.vel[2]).toBeCloseTo(0, 6)
      expect(Math.abs(p.pos[0])).toBeLessThanOrEqual(0.1)   // WoW x, half of areaX
      expect(p.pos[1]).toBe(0)                              // the plane is WoW z = 0
      expect(Math.abs(p.pos[2])).toBeLessThanOrEqual(0.05)  // WoW y -> glTF -z, half of areaY
      expect(p.life).toBe(1.25)
    }
  })

  test('a sphere emitter starts particles between its radius bounds', () => {
    const e = glow({ emitterType: 2, tracks: { ...glow().tracks, verticalRange: constant(Math.PI / 2), areaX: constant(0.5), areaY: constant(1) } })
    const random = rng(2)
    for (let i = 0; i < 50; i++) {
      const r = Math.hypot(...spawn(e, 0, random).pos)
      expect(r).toBeGreaterThanOrEqual(0.5 - 1e-9)
      expect(r).toBeLessThanOrEqual(1 + 1e-9)
    }
  })
})

describe('simulation', () => {
  test('emits at the track rate and drops particles at the end of their life', () => {
    const s = createState(glow(), 3)
    for (let i = 0; i < 30; i++) advance(s, 1 / 30)
    expect(s.particles.length).toBe(8)
    for (let i = 0; i < 60; i++) advance(s, 1 / 30) // 3 s in: only about the last 1.25 s (10) live
    expect(s.particles.length).toBeGreaterThanOrEqual(9)
    expect(s.particles.length).toBeLessThanOrEqual(11)
    expect(s.particles.every((p) => p.age < p.life)).toBe(true)
  })

  test('particles move with their velocity and fall with gravity', () => {
    const s = createState(glow({ tracks: { ...glow().tracks, gravity: constant(0, -1, 0) } }), 4)
    advance(s, 0.2)
    const [p] = s.particles
    const before = [...p.pos]
    advance(s, 0.1)
    expect(p.pos[1]).toBeLessThan(before[1] + 0.2 * 0.1) // gravity slowed its rise
  })

  test('caps the particles of one emitter', () => {
    const s = createState(glow({ tracks: { ...glow().tracks, emissionRate: constant(10000), lifespan: constant(10) } }), 5)
    advance(s, 1)
    expect(s.particles.length).toBe(MAX_PARTICLES)
  })

  test('the cap leaves room for a dense spell effect (the Frostbolt hit peaks near 150 on one emitter)', () => {
    expect(MAX_PARTICLES).toBeGreaterThanOrEqual(150)
  })

  test('simulating to a time is repeatable', () => {
    const a = simulateTo(glow(), 9, 2.5).particles.map((p) => p.pos)
    const b = simulateTo(glow(), 9, 2.5).particles.map((p) => p.pos)
    expect(a.length).toBeGreaterThan(0)
    expect(a).toEqual(b)
  })

  test('a far-off time replays only the last few seconds', () => {
    const late = simulateTo(glow(), 9, 600)
    expect(late.timeMs).toBeCloseTo(600_000, 3)
    expect(late.particles.length).toBeGreaterThan(0)
  })

  test('appearance follows the life curves', () => {
    const a = appearance(glow(), particle({ age: 0.625 }))
    expect(a.color).toEqual([0, 1, 0])
    expect(a.alpha).toBe(1)
    expect(a.size[0]).toBeCloseTo(0.2, 6)
    expect(a.size[1]).toBeCloseTo(0.2, 6)
    expect(a.cell).toBe(0)
  })

  test('the tail cell follows its own curve', () => {
    const a = appearance(glow({ rows: 2, columns: 2, tailCell: { times: [0, 1], values: [1, 3] } }), particle({ age: 1.25 }))
    expect(a.tailCell).toBe(3)
  })
})

const particle = (over: Partial<Particle> = {}): Particle =>
  ({ pos: [0, 0, 0], vel: [0, 2, 0], age: 0.5, life: 1.25, size: [1, 1], seed: 0, spin0: 0, spin: 0, ...over })

describe('quads (spell casts spec, Step 4)', () => {
  test('flag 0x20000 draws a head, 0x40000 a tail, both draws both; neither draws a head', () => {
    expect(quadKinds(glow({ flags: 0x20000 }))).toEqual(['head'])
    expect(quadKinds(glow({ flags: 0x40000 }))).toEqual(['tail'])
    expect(quadKinds(glow({ flags: 0x60000 }))).toEqual(['head', 'tail'])
    expect(quadKinds(glow({ flags: 0 }))).toEqual(['head'])
  })

  test('a tail runs back from the particle along its velocity for tailLength seconds', () => {
    expect(tailVector(glow({ tailLength: 0.25 }), particle())).toEqual([-0, -0.5, -0])
  })

  test('with ClampTail (0x400) a young particle has a tail no longer than its age', () => {
    expect(tailVector(glow({ flags: 0x400, tailLength: 1 }), particle({ age: 0.1 }))[1]).toBeCloseTo(-0.2)
    expect(tailVector(glow({ flags: 0x400, tailLength: 0.05 }), particle({ age: 0.1 }))[1]).toBeCloseTo(-0.1)
  })

  test('spin turns the head by its base angle plus spin times age', () => {
    expect(spinAngle(glow(), particle({ spin0: 0.5, spin: 2, age: 0.25 }))).toBeCloseTo(1)
  })

  test('with flag 0x200 particles with an odd seed spin the other way', () => {
    const e = glow({ flags: 0x200 })
    expect(spinAngle(e, particle({ spin0: 0.5, spin: 2, age: 0.25, seed: 3 }))).toBeCloseTo(-1)
    expect(spinAngle(e, particle({ spin0: 0.5, spin: 2, age: 0.25, seed: 4 }))).toBeCloseTo(1)
  })

  test('spawn draws the spin from its base and variation', () => {
    const p = spawn(glow({ baseSpin: 1, baseSpinVariation: 0, spin: 3, spinVariation: 0 }), 0, rng(1))
    expect([p.spin0, p.spin]).toEqual([1, 3])
    const varied = spawn(glow({ baseSpin: 1, baseSpinVariation: 0.5, spin: 0, spinVariation: 0 }), 0, rng(1)).spin0
    expect(Math.abs(varied - 1)).toBeLessThanOrEqual(0.5)
  })

  test('without twinkle every particle shows at full size', () => {
    expect(twinkle(glow(), particle())).toBe(1)
    expect(twinkle(glow({ twinklePercent: 1, twinkleScale: [1, 1], twinkleSpeed: 0 }), particle())).toBe(1)
  })

  test('twinkle shows a particle about twinklePercent of the time, at a size between the twinkle scale bounds', () => {
    const e = glow({ twinklePercent: 0.4, twinkleScale: [0.5, 2], twinkleSpeed: 10 })
    const weights = Array.from({ length: 400 }, (_, i) => twinkle(e, particle({ age: i / 40, seed: i * 7 })))
    const shown = weights.filter((w) => w > 0)
    expect(shown.length / weights.length).toBeGreaterThan(0.25)
    expect(shown.length / weights.length).toBeLessThan(0.55)
    for (const w of shown) { expect(w).toBeGreaterThanOrEqual(0.5); expect(w).toBeLessThanOrEqual(2) }
  })

  test('a twinkling particle holds its state for 1 / twinkleSpeed seconds', () => {
    const e = glow({ twinklePercent: 0.5, twinkleScale: [0.5, 2], twinkleSpeed: 4 })
    expect(twinkle(e, particle({ age: 0.26, seed: 5 }))).toBe(twinkle(e, particle({ age: 0.49, seed: 5 })))
  })

  test('one size factor scales both axes; with 0x80000 each axis has its own', () => {
    const one = spawn(glow({ scaleVariation: [0.5, 0.5] }), 0, rng(3)).size
    expect(one[0]).toBe(one[1])
    const two = spawn(glow({ flags: 0x80000, scaleVariation: [0.5, 0.5] }), 0, rng(3)).size
    expect(two[0]).not.toBe(two[1])
  })
})

describe('multi-texture and EXP2', () => {
  const multi = (over: Partial<ParticleEmitterMeta> = {}) => glow({
    flags: 0x10000000,
    multiTexture: { textureFileDataIds: [1, 2, 3], scale: [1, 2], scrollMid: [[0.5, 0], [0, -0.25]], scrollRange: [[0.1, 0], [0, 0]] },
    ...over,
  })

  test('a multi-texture particle starts its two scrolling textures at random offsets, moving at mid plus up to range', () => {
    const random = rng(3)
    for (let i = 0; i < 50; i++) {
      const p = spawn(multi(), 0, random)
      for (const t of p.tex!) for (const x of t.slice(0, 2)) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1) }
      expect(p.tex![0][2]).toBeGreaterThanOrEqual(0.4); expect(p.tex![0][2]).toBeLessThanOrEqual(0.6)
      expect(p.tex![1].slice(2)).toEqual([0, -0.25])
    }
    expect(spawn(glow(), 0, rng(3)).tex).toBeUndefined()
  })

  test('scrolling wraps each offset into 0 to 1', () => {
    const p = particle({ tex: [[0.9, 0.5, 0.5, 0], [0.1, 0.1, 0, -0.25]] })
    scrollTextures(p, 1)
    expect(p.tex![0][0]).toBeCloseTo(0.4); expect(p.tex![0][1]).toBeCloseTo(0.5)
    expect(p.tex![1][1]).toBeCloseTo(0.85)
  })

  test('advance scrolls the textures of live particles', () => {
    const s = createState(multi(), 1)
    advance(s, 0.5)
    const p = s.particles[0]
    const before = p.tex![0][0]
    advance(s, 0.1)
    expect(p.tex![0][0]).toBeCloseTo((before + p.tex![0][2] * 0.1) % 1)
  })

  test('the EXP2 alpha cutoff follows its curve over the particle\'s life, and is 0 without EXP2', () => {
    const e = glow({ exp2: { zSource: 0, colorMult: 1, alphaMult: 1, alphaCutoff: { times: [0, 1], values: [0, 0.5] } } })
    expect(appearance(e, particle({ age: 0.625 })).alphaCutoff).toBeCloseTo(0.25)
    expect(appearance(glow(), particle({ age: 0.625 })).alphaCutoff).toBe(0)
  })

  test('the EXP2 zSource replaces the track: particles leave away from (0, 0, zSource)', () => {
    const still = { areaX: constant(0), areaY: constant(0) }
    const exp2 = (zSource: number) => ({ zSource, colorMult: 1, alphaMult: 1 })
    // The track alone would send them down; EXP2's 0 overrides it.
    const up = spawn(glow({ tracks: { ...glow().tracks, ...still, zSource: constant(1) }, exp2: exp2(0) }), 0, rng(1))
    const down = spawn(glow({ tracks: { ...glow().tracks, ...still }, exp2: exp2(1) }), 0, rng(1))
    expect(up.vel[1]).toBeGreaterThan(0)
    expect(down.vel[1]).toBeLessThan(0)
  })
})
