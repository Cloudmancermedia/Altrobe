// M2 ribbon trails, as plain math over the ribbon metadata the converter writes. The three.js side is
// ribbon-mesh.ts.
//
// Semantics from CRibbonEmitter in WebWowViewerCpp (https://github.com/Deamon87/WebWowViewerCpp,
// wowViewerLib/src/engine/managers/CRibbonEmitter.cpp): edges are laid at edgesPerSecond as the head
// moves, each a cross-section from heightBelow under the head to heightAbove over it along the bone's
// Y axis, coloured as the colour and alpha tracks were at that moment. An edge lasts edgeLifetime
// (at least 0.25 s); gravity moves it along the world's up axis by 2·g·age·dt + g·dt² a step. A live
// edge always sits at the head. U runs along the trail by age over lifetime, V across it, inside the
// atlas cell the texSlot track picks.
//
// Everything here is in world space: a trail only shows when the bone moves through the world.

import type { RibbonEmitterMeta } from '../api/types'
import { sampleTrack } from './particles'

export interface RibbonEdge { below: number[]; above: number[]; age: number; color: number[]; alpha: number }
/** Where the head is and which way its edge stands (the bone's Y axis, scaled with the bone). */
export interface RibbonHead { pos: number[]; vertical: number[] }

export interface RibbonState {
  ribbon: RibbonEmitterMeta
  /** Laid edges, newest first. */
  edges: RibbonEdge[]
  /** The live edge at the head, or null while hidden. */
  head: RibbonEdge | null
  prev: RibbonHead | null
  /** Fractional edges owed by edgesPerSecond. */
  owed: number
  timeMs: number
}

export const ribbonLife = (r: RibbonEmitterMeta) => Math.max(0.25, r.edgeLifetime)
const capacity = (r: RibbonEmitterMeta) => Math.ceil(r.edgesPerSecond * ribbonLife(r)) + 2

export function createRibbonState(ribbon: RibbonEmitterMeta, timeMs = 0): RibbonState {
  return { ribbon, edges: [], head: null, prev: null, owed: 0, timeMs }
}

const lerp = (a: number[], b: number[], f: number) => a.map((x, i) => x + (b[i] - x) * f)

function edgeAt(r: RibbonEmitterMeta, tMs: number, h: RibbonHead, age: number): RibbonEdge {
  const above = sampleTrack(r.tracks.heightAbove, tMs, [0])[0]
  const below = sampleTrack(r.tracks.heightBelow, tMs, [0])[0]
  return {
    below: h.pos.map((x, i) => x - h.vertical[i] * below),
    above: h.pos.map((x, i) => x + h.vertical[i] * above),
    age,
    color: sampleTrack(r.tracks.color, tMs, [1, 1, 1]),
    alpha: sampleTrack(r.tracks.alpha, tMs, [1])[0],
  }
}

/** Ages the edges by `dt` seconds, drops the old ones, then lays new ones between the last head and `head`. */
export function advanceRibbon(s: RibbonState, dt: number, head: RibbonHead | null) {
  const r = s.ribbon
  const life = ribbonLife(r)
  const rise = r.gravity
  for (const e of s.edges) {
    if (rise) {
      const dy = rise * (2 * e.age * dt + dt * dt)
      e.below[1] += dy
      e.above[1] += dy
    }
    e.age += dt
  }
  s.edges = s.edges.filter((e) => e.age < life)
  s.timeMs += dt * 1000
  const visible = sampleTrack(r.tracks.visibility, s.timeMs, [1])[0] > 0
  if (!head || !visible) {
    s.head = null
    s.prev = null
    s.owed = 0
    return
  }
  const prev = s.prev ?? head
  const owedBefore = s.owed
  const due = r.edgesPerSecond * dt
  s.owed += due
  // The epsilon keeps sums such as 30 * (1 / 30) from coming out one short.
  for (let n = 1; owedBefore + due >= n - 1e-9; n++) {
    // The point in this step where the n-th edge falls due, from 0 (the last head) to 1 (now).
    const f = due > 0 ? Math.min(Math.max((n - owedBefore) / due, 0), 1) : 1
    const at = { pos: lerp(prev.pos, head.pos, f), vertical: lerp(prev.vertical, head.vertical, f) }
    s.edges.unshift(edgeAt(r, s.timeMs - (1 - f) * dt * 1000, at, (1 - f) * dt))
    s.owed -= 1
  }
  if (s.edges.length > capacity(r)) s.edges.length = capacity(r)
  s.head = edgeAt(r, s.timeMs, head, 0)
  s.prev = head
}

/** The strip as (below, above) vertex pairs, head first: positions, UVs and RGBA colours. */
export function stripVertices(s: RibbonState) {
  const r = s.ribbon
  const edges = s.head ? [s.head, ...s.edges] : []
  const count = edges.length * 2
  const position = new Float32Array(count * 3)
  const uv = new Float32Array(count * 2)
  const color = new Float32Array(count * 4)
  const cell = Math.round(sampleTrack(r.tracks.texSlot, s.timeMs, [0])[0])
  const [cw, ch] = [1 / r.columns, 1 / r.rows]
  const [u0, v0] = [(cell % r.columns) * cw, Math.floor(cell / r.columns) % r.rows * ch]
  const life = ribbonLife(r)
  edges.forEach((e, i) => {
    const u = u0 + Math.min(e.age / life, 1) * cw
    for (const [k, p, v] of [[2 * i, e.below, v0], [2 * i + 1, e.above, v0 + ch]] as const) {
      position.set(p, k * 3)
      uv.set([u, v], k * 2)
      color.set([...e.color, e.alpha], k * 4)
    }
  })
  return { count, position, uv, color }
}
