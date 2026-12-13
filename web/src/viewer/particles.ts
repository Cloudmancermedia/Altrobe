// M2 particle simulation, as plain math over the emitter metadata the converter writes. The three.js
// side is particle-mesh.ts.
//
// Semantics from https://wowdev.wiki/M2 (Particle emitters) and the generators in WebWowViewerCpp
// (https://github.com/Deamon87/WebWowViewerCpp, CParticleGenerator): a plane generator (type 1)
// starts particles in an areaX by areaY rectangle on the emitter's z = 0 plane and sends them along a
// direction tipped from +z by up to verticalRange and turned by up to horizontalRange; a sphere
// generator (type 2) starts them between two radii, at up to verticalRange elevation, moving outward.
// With zSource > 0 the direction is away from (0, 0, zSource) instead. Spline and bone generators
// (3, 4) are not supported and start at the emitter, moving along +z.
//
// Particles live in the emitter's space (a child of its bone), so they follow the bone, except a
// world-space emitter's (flag 0x10): `place` moves each to world space at birth, so a flying missile
// leaves its trail behind (particle-mesh.ts).
//
// Each particle draws a head quad (flag 0x20000), a tail quad (0x40000) or both, as in
// WebWowViewerCpp's particleEmitter.cpp: the head turns by its spin, the tail runs back from the
// particle along its velocity for tailLength seconds (no longer than its age with flag 0x400). Not
// simulated: squirt bursts, wind, model particles, and the emitter-facing (0x1000) and
// velocity-facing (0x4) head orientations: every head faces the camera.
//
// Multi-texture emitters (flag 0x10000000) give each particle a random offset and scroll speed for
// their second and third textures, and EXP2 adds an alpha cutoff over the particle's life and
// replaces the zSource track (particleEmitter.cpp, animationManager.cpp).

import type { ParticleCurve, ParticleEmitterMeta, ParticleTrack } from '../api/types'

// Room for dense spell effects: the Frostbolt hit peaks near 150 on one emitter (spell casts spec, Step 4).
export const MAX_PARTICLES = 256
/** Fixed step for simulateTo, in seconds. */
const STEP = 1 / 30

export interface Particle {
  pos: number[]
  vel: number[]
  age: number
  life: number
  /** Size variation factors for the quad's x and y. */
  size: number[]
  /** A random integer; an odd one spins backwards under flag 0x200. */
  seed: number
  /** Spin angle at birth (radians) and spin speed (radians a second). */
  spin0: number
  spin: number
  /** Multi-texture emitters: for the second and third textures, UV offset (x, y) and scroll speed (x, y). */
  tex?: number[][]
}

export interface EmitterState {
  emitter: ParticleEmitterMeta
  particles: Particle[]
  /** Fractional particles owed by the emission rate. */
  owed: number
  timeMs: number
  random: () => number
}

/** mulberry32: small seeded generator, so a given time always looks the same. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const lerp = (a: number[], b: number[], f: number) => a.map((x, i) => x + (b[i] - x) * f)
const asArray = (v: number | number[]) => (typeof v === 'number' ? [v] : v)

/** A track's value at `tMs` on its loop: linear between keys (held for step tracks), the last key held to the end. */
export function sampleTrack(track: ParticleTrack | undefined, tMs: number, fallback: number[]): number[] {
  if (!track || track.keys.length === 0) return fallback
  const keys = track.keys
  const t = track.durationMs > 0 ? ((tMs % track.durationMs) + track.durationMs) % track.durationMs : tMs
  if (t <= keys[0][0]) return keys[0].slice(1)
  for (let i = 1; i < keys.length; i++) {
    if (t < keys[i][0]) {
      const [a, b] = [keys[i - 1], keys[i]]
      if (track.interpolation === 0) return a.slice(1)
      return lerp(a.slice(1), b.slice(1), (t - a[0]) / (b[0] - a[0]))
    }
  }
  return keys[keys.length - 1].slice(1)
}

/** A lifetime curve at fraction `f` of a particle's life. */
export function sampleCurve(curve: ParticleCurve | null | undefined, f: number, fallback: number[]): number[] {
  if (!curve || curve.times.length === 0) return fallback
  const { times, values } = curve
  if (f <= times[0]) return asArray(values[0])
  for (let i = 1; i < times.length; i++) {
    if (f <= times[i]) {
      const span = times[i] - times[i - 1]
      return span > 0 ? lerp(asArray(values[i - 1]), asArray(values[i]), (f - times[i - 1]) / span) : asArray(values[i])
    }
  }
  return asArray(values[values.length - 1])
}

const one = (e: ParticleEmitterMeta, name: keyof ParticleEmitterMeta['tracks'], tMs: number, fallback = 0) =>
  sampleTrack(e.tracks[name], tMs, [fallback])[0]
const signed = (random: () => number) => random() * 2 - 1
/** WoW (x, y, z) to glTF (x, z, -y), as the converter does. */
const toGltf = (v: number[]) => [v[0], v[2], -v[1]]

export function spawn(e: ParticleEmitterMeta, tMs: number, random: () => number): Particle {
  const [ax, ay] = [one(e, 'areaX', tMs), one(e, 'areaY', tMs)]
  const vertical = one(e, 'verticalRange', tMs)
  const horizontal = one(e, 'horizontalRange', tMs)
  // With EXP2 the game takes zSource from the EXP2 record, not the track.
  const zSource = e.exp2 ? e.exp2.zSource : one(e, 'zSource', tMs)
  let pos = [0, 0, 0]
  let dir = [0, 0, 1]
  if (e.emitterType === 1) {
    pos = [signed(random) * ax / 2, signed(random) * ay / 2, 0]
    const polar = signed(random) * vertical
    const azimuth = signed(random) * horizontal
    dir = [Math.sin(polar) * Math.cos(azimuth), Math.sin(polar) * Math.sin(azimuth), Math.cos(polar)]
  } else if (e.emitterType === 2) {
    const r = Math.min(ax, ay) + random() * Math.abs(ay - ax)
    const elevation = signed(random) * vertical
    const azimuth = signed(random) * horizontal
    pos = [r * Math.cos(elevation) * Math.cos(azimuth), r * Math.cos(elevation) * Math.sin(azimuth), r * Math.sin(elevation)]
    const len = Math.hypot(...pos)
    if (len > 0) dir = pos.map((x) => x / len)
  }
  if (zSource > 0) {
    const away = [pos[0], pos[1], pos[2] - zSource]
    const len = Math.hypot(...away)
    if (len > 0) dir = away.map((x) => x / len)
  }
  const speed = one(e, 'emissionSpeed', tMs) * (1 + one(e, 'speedVariation', tMs) * signed(random))
  const life = Math.max(one(e, 'lifespan', tMs, 1) + e.lifespanVariation * signed(random), 0.01)
  const sx = Math.max(1 + (e.scaleVariation[0] ?? 0) * signed(random), 0)
  // UnscaledSizeVariation (0x80000) varies y on its own; otherwise one factor scales both axes.
  const sy = e.flags & UNSCALED_SIZE_VARIATION ? Math.max(1 + (e.scaleVariation[1] ?? 0) * signed(random), 0) : sx
  const vary = (base = 0, variation = 0) => (variation ? base + signed(random) * variation : base)
  return {
    pos: toGltf(pos),
    vel: toGltf(dir.map((x) => x * speed)),
    age: 0,
    life,
    size: [sx, sy],
    seed: Math.floor(random() * 0x10000),
    spin0: vary(e.baseSpin, e.baseSpinVariation),
    spin: vary(e.spin, e.spinVariation),
    // particleEmitter.cpp: a random start in 0..1 and a speed of mid plus a random share of range.
    tex: e.multiTexture?.scrollMid.map((mid, i) => {
      const range = e.multiTexture!.scrollRange[i] ?? [0, 0]
      return [random(), random(), mid[0] + range[0] * signed(random), mid[1] + range[1] * signed(random)]
    }),
  }
}

/** Moves a multi-texture particle's texture offsets on by `dt` seconds, wrapped into 0..1. */
export function scrollTextures(p: Particle, dt: number) {
  for (const t of p.tex ?? []) {
    for (let i = 0; i < 2; i++) {
      const x = t[i] + t[i + 2] * dt
      t[i] = x - Math.floor(x)
    }
  }
}

const HEAD = 0x20000, TAIL = 0x40000, CLAMP_TAIL = 0x400, NEGATE_SPIN = 0x200, UNSCALED_SIZE_VARIATION = 0x80000

export type QuadKind = 'head' | 'tail'

/** The quads each particle draws. Every emitter in the game sets one flag or both. */
export function quadKinds(e: ParticleEmitterMeta): QuadKind[] {
  const kinds: QuadKind[] = []
  if (e.flags & HEAD || !(e.flags & TAIL)) kinds.push('head')
  if (e.flags & TAIL) kinds.push('tail')
  return kinds
}

/** From the particle back to its tail's tip: -velocity times tailLength (at most its age with ClampTail). */
export function tailVector(e: ParticleEmitterMeta, p: Particle): number[] {
  const seconds = e.flags & CLAMP_TAIL ? Math.min(p.age, e.tailLength ?? 0) : (e.tailLength ?? 0)
  return p.vel.map((v) => -v * seconds)
}

/** The head's angle in radians: its birth angle plus spin times age, backwards for odd seeds under 0x200. */
export function spinAngle(e: ParticleEmitterMeta, p: Particle): number {
  const theta = p.spin0 + p.spin * p.age
  return e.flags & NEGATE_SPIN && p.seed & 1 ? -theta : theta
}

export function createState(emitter: ParticleEmitterMeta, seed: number): EmitterState {
  return { emitter, particles: [], owed: 0, timeMs: 0, random: rng(seed) }
}

/** Particles move to world space at birth, and stay there as the emitter moves on. */
export const WORLD_SPACE = 0x10

/** Moves a newborn particle out of the emitter's space, for a world-space emitter. */
export type Place = (p: Particle) => void

/** Ages and moves the particles by `dt` seconds, drops the dead ones, then emits new ones. */
export function advance(s: EmitterState, dt: number, place?: Place) {
  const e = s.emitter
  const gravity = sampleTrack(e.tracks.gravity, s.timeMs, [0, 0, 0])
  const drag = e.drag > 0 ? Math.exp(-e.drag * dt) : 1
  for (const p of s.particles) {
    p.age += dt
    scrollTextures(p, dt)
    for (let i = 0; i < 3; i++) {
      p.vel[i] = (p.vel[i] + gravity[i] * dt) * drag
      p.pos[i] += p.vel[i] * dt
    }
  }
  s.particles = s.particles.filter((p) => p.age < p.life)
  s.timeMs += dt * 1000
  const rate = Math.max(one(e, 'emissionRate', s.timeMs) + e.emissionRateVariation * signed(s.random), 0)
  s.owed += rate * dt
  // The epsilon keeps floating-point sums such as 30 * (8 / 30) from coming out one short.
  while (s.owed >= 1 - 1e-9) {
    s.owed -= 1
    if (s.particles.length < MAX_PARTICLES) {
      const p = spawn(e, s.timeMs, s.random)
      place?.(p)
      s.particles.push(p)
    }
  }
}

/** How much of the past simulateTo replays: longer than any particle lives. */
const REPLAY = 10

/** The emitter as it looks `t` seconds in, always the same for the same seed and t. */
export function simulateTo(emitter: ParticleEmitterMeta, seed: number, t: number, place?: Place): EmitterState {
  const s = createState(emitter, seed)
  const start = Math.max(t - REPLAY, 0)
  s.timeMs = start * 1000
  for (let left = Math.max(t, 0) - start; left > 1e-9; left -= STEP) advance(s, Math.min(STEP, left), place)
  return s
}

/** 128 random numbers shared by every emitter, like the game's twinkle table. */
const TWINKLE = Array.from({ length: 128 }, rng(0x7f4a7c15))

/**
 * Twinkle, as CalculateParticlePreRenderData in WebWowViewerCpp's particleEmitter.cpp: each
 * 1 / twinkleSpeed seconds a particle draws a table entry from its seed and age. Above twinklePercent
 * it is hidden (0); otherwise its size is multiplied by min + (max - min) * entry.
 */
export function twinkle(e: ParticleEmitterMeta, p: Particle): number {
  const percent = e.twinklePercent ?? 1
  const [min, max] = e.twinkleScale ?? [1, 1]
  const vary = max - min
  const entry = TWINKLE[percent < 1 || vary !== 0 ? (Math.floor(p.age * (e.twinkleSpeed ?? 0)) + p.seed) & 0x7f : 0]
  if (percent < entry) return 0
  return vary * entry + min
}

/**
 * Colour (0-1), alpha, half-size (x, y) in model units, the head's and tail's atlas cells, and the
 * EXP2 alpha cutoff (0 without EXP2) for one particle.
 */
export function appearance(e: ParticleEmitterMeta, p: Particle) {
  const f = Math.min(p.age / p.life, 1)
  const scale = sampleCurve(e.scale, f, [1, 1])
  return {
    color: sampleCurve(e.color, f, [1, 1, 1]),
    alpha: sampleCurve(e.alpha, f, [1])[0],
    size: [scale[0] * p.size[0], (scale[1] ?? scale[0]) * p.size[1]],
    cell: Math.round(sampleCurve(e.headCell, f, [0])[0]),
    tailCell: Math.round(sampleCurve(e.tailCell, f, [0])[0]),
    alphaCutoff: e.exp2 ? sampleCurve(e.exp2.alphaCutoff, f, [0])[0] : 0,
  }
}
