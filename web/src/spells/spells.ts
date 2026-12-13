import type { AnimationInfo, SpellInfo, SpellKit, SpellModel } from '../api/types'

// Visual events (SpellVisualEvent.StartEvent): 1 precast, 3 cast, 11 channel (Phase 3 — Spell Casts Spec).
const PRECAST = 1, CAST = 3, IMPACT = 6, AURA = 7, CHANNEL = 11
const CASTER = 1
const STAND = 0

// When a body lacks a clip, AnimationData's fallback: the spec's chains for the cast clips.
const FALLBACK: Record<number, number[]> = { 51: [52, 31], 52: [31], 53: [54, 33, 32], 54: [33, 32] }

/** Stand between one cast and the next, so the cast reads as one action. */
export const REST_MS = 1500
/** The crossfade between one phase's clip and the next (Step 2). */
export const FADE_MS = 150
/** How long an ability whose only effect lands on the caster (Shield Wall, a shapeshift) shows it. */
export const SELF_MS = 1200

export interface TimelineOptions {
  /** The body's animations, by AnimationData ID. */
  animations: AnimationInfo[]
  /** How long a clip plays once, in ms; before the clips load, any guess. */
  clipMs: (animId: number) => number
  /** The ranged weapon worn, for a hunter shot: a bow, or a gun or crossbow (both use the rifle clips). */
  ranged?: 'bow' | 'rifle'
}

export interface Segment {
  phase: 'precast' | 'cast' | 'channel' | 'rest'
  /** From and to, in ms from the start of the cycle. */
  from: number
  to: number
  /** The body clip, by AnimationData ID; 0 stands. */
  animId: number
  /** Loop the clip for the whole segment, or play it once. */
  loop: boolean
  /** Effect models on the caster for this segment only. */
  models: SpellModel[]
}

export interface Timeline {
  segments: Segment[]
  /** One cast and the rest after it; playback goes round and round. */
  cycleMs: number
  /** Clips the visual asks for that the body has no fallback for. */
  missing: number[]
}

/**
 * One cast of `spell`, in phases (Step 2): the precast clip loops while the cast bar fills (`castMs`;
 * an instant skips it even when its visual has one, as Frost Nova's does), then a channel holds its clip
 * for the spell's duration, or the cast clip plays once, then the caster stands. Each phase shows its
 * own kit's models. A ranged shot plays the ranged attack for the weapon, after the ready pose when it
 * has a cast time (Aimed Shot). An ability with no cast kit whose effect lands on the caster (Shield
 * Wall, a druid's shapeshift) shows that effect while the caster stands.
 */
export function spellTimeline(spell: SpellInfo, { animations, clipMs, ranged = 'bow' }: TimelineOptions): Timeline {
  const has = new Set(animations.map((a) => a.id))
  const missing: number[] = []
  const resolve = (id: number | null): number => {
    if (id === null || id === STAND) return STAND
    const found = [id, ...(FALLBACK[id] ?? [])].find((x) => has.has(x))
    if (found === undefined) missing.push(id)
    return found ?? STAND
  }
  const byName = (name: string) => animations.find((a) => a.name === name)?.id ?? STAND
  const shows = (k: SpellKit) => k.anim !== null || k.models.length > 0
  const kitAt = (start: number, target?: number) => spell.kits.find((k) => k.start === start && (target === undefined || k.target === target) && shows(k))

  const precast = kitAt(PRECAST, CASTER)
  const cast = kitAt(CAST, CASTER)
  // Channel kits put the caster's hand glows on TargetType 2 (spec, "Not verified"), so any target counts.
  const channel = kitAt(CHANNEL)
  const shot = spell.ranged && !channel
  const self = !precast && !cast && !channel && !shot
    ? spell.kits.find((k) => (k.start === IMPACT || k.start === AURA) && k.target === CASTER && k.models.length > 0)
    : undefined

  const segments: Segment[] = []
  let at = 0
  const add = (phase: Segment['phase'], ms: number, animId: number, loop: boolean, models: SpellModel[]) => {
    segments.push({ phase, from: at, to: at + ms, animId, loop, models })
    at += ms
  }

  if (spell.castMs > 0) {
    if (precast) add('precast', spell.castMs, resolve(precast.anim), true, precast.models)
    else if (shot) add('precast', spell.castMs, byName(ranged === 'bow' ? 'ReadyBow' : 'ReadyRifle'), true, [])
  }
  if (channel) {
    add('channel', Math.max(spell.durationMs, 1000), resolve(channel.anim ?? cast?.anim ?? null), true, [...channel.models, ...(cast?.models ?? [])])
  } else if (shot) {
    const animId = byName(ranged === 'bow' ? 'AttackBow' : 'AttackRifle')
    add('cast', clipMs(animId), animId, false, [])
  } else if (cast) {
    const animId = resolve(cast.anim)
    add('cast', clipMs(animId), animId, false, cast.models)
  } else if (self) {
    add('cast', SELF_MS, resolve(self.anim), true, self.models)
  }
  add('rest', REST_MS, STAND, true, [])
  return { segments, cycleMs: at, missing }
}

/** The clips a timeline plays, Stand left out since it comes with the body. */
export function timelineClips(spell: SpellInfo, options: Omit<TimelineOptions, 'clipMs'>): number[] {
  const ids = spellTimeline(spell, { ...options, clipMs: () => 1000 }).segments.map((s) => s.animId)
  return [...new Set(ids)].filter((id) => id !== STAND)
}

/** The segment playing at `ms` (round and round the cycle) and how far into it. */
export function segmentAt(timeline: Timeline, ms: number): { index: number; localMs: number } {
  const t = ((ms % timeline.cycleMs) + timeline.cycleMs) % timeline.cycleMs
  const index = Math.max(0, timeline.segments.findIndex((s) => t >= s.from && t < s.to))
  return { index, localMs: t - timeline.segments[index].from }
}

/**
 * The druid form a character shows while casting `spell`, given the form chosen in the look: a shapeshift
 * shows the form it turns into, an ability that needs a form shows one (the chosen one when it can), and
 * one the chosen form can't cast shows the caster form (undefined). With no spell the chosen form stays.
 */
export function castForm<F extends string>(spell: SpellInfo | undefined, form: F | undefined): F | undefined {
  if (!spell) return form
  if (spell.shiftsTo) return spell.shiftsTo as F
  if (form !== undefined && spell.forms.includes(form)) return form
  return spell.needsForm ? (spell.forms[0] as F) : undefined
}
