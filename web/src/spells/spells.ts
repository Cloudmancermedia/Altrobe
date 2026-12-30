import type { AnimationInfo, SpellInfo, SpellKit, SpellMissile, SpellModel } from '../api/types'

// Visual events (SpellVisualEvent.StartEvent): 1 precast, 3 cast, 11 channel (Phase 3 — Spell Casts Spec).
const PRECAST = 1, CAST = 3, IMPACT = 6, AURA = 7, CHANNEL = 11
const CASTER = 1, TARGET = 2
// TargetType 4 is undocumented. In the Forever data it repeats the caster kit on every spell that lands on
// the caster, and holds the only hit effect of the 22 spells aimed at an enemy (Rend, Immolate), so it is
// read as the unit the spell hits.
const HIT = 4
const STAND = 0

// When a body lacks a clip, AnimationData's fallback: the spec's chains for the cast clips.
const FALLBACK: Record<number, number[]> = { 51: [52, 31], 52: [31], 53: [54, 33, 32], 54: [33, 32] }
// A one-hand attack's two-hand clip, by AnimationData ID: Attack1H 17 → Attack2H 18, Ready1H 26 → Ready2H 27,
// Special1H 57 → Special2H 58. The kits name only the one-hand clip; the game swaps by the weapon held.
const TWO_HAND: Record<number, number> = { 17: 18, 26: 27, 57: 58 }
// Classes that can wield a two-handed weapon: warrior, paladin, hunter, shaman, druid.
const TWO_HAND_CLASSES = new Set([1, 2, 3, 7, 11])

/** Whether `spell` has a two-hand version: it plays a one-hand attack and its class can wield two-handers. */
export function hasTwoHand(spell: SpellInfo): boolean {
  return TWO_HAND_CLASSES.has(spell.classId) && spell.kits.some((k) => k.anim !== null && k.anim in TWO_HAND)
}

/** Stand between one cast and the next, so the cast reads as one action. */
export const REST_MS = 1500
/** The crossfade between one phase's clip and the next (Step 2). */
export const FADE_MS = 150
/** How long an ability whose only effect lands on the caster (Shield Wall, a shapeshift) shows it. */
export const SELF_MS = 1200
/** How far off the enemy stands, in yards (model units): straight ahead, out of the default view (Step 3). */
export const TARGET_YARDS = 10
/**
 * When the missile leaves, after the cast clip starts. The game releases it on the clip's cast event,
 * measured at 200 ms on the human male (spec, Timing); the converter doesn't read those events yet.
 */
export const RELEASE_MS = 200
/** How long a hit on the enemy shows, unless a channel holds it. */
export const HIT_MS = 1500

export interface TimelineOptions {
  /** The body's animations, by AnimationData ID. */
  animations: AnimationInfo[]
  /** How long a clip plays once, in ms; before the clips load, any guess. */
  clipMs: (animId: number) => number
  /** The ranged weapon worn, for a hunter shot: a bow, or a gun or crossbow (both use the rifle clips). */
  ranged?: 'bow' | 'rifle'
  /** Play a one-hand attack's two-hand clip (hasTwoHand). */
  twoHand?: boolean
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

/** The missile in flight, from release to landing, in ms from the start of the cycle. */
export interface Flight { from: number; to: number; missile: SpellMissile }
/** The effect models landing on the enemy, while they show. */
export interface Hit { from: number; to: number; models: SpellModel[] }

export interface Timeline {
  segments: Segment[]
  /** Missiles in flight, in the order they leave: one, or one per tick of a channel's triggered spell. */
  flights: Flight[]
  hits: Hit[]
  /** Impact and aura effects on the caster, for a spell that lands on the caster. */
  selfHits: Hit[]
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
export function spellTimeline(spell: SpellInfo, { animations, clipMs, ranged = 'bow', twoHand = false }: TimelineOptions): Timeline {
  const has = new Set(animations.map((a) => a.id))
  const missing: number[] = []
  const resolve = (id: number | null): number => {
    if (id === null || id === STAND) return STAND
    const two = twoHand ? TWO_HAND[id] : undefined
    const found = [...(two === undefined ? [] : [two]), id, ...(FALLBACK[id] ?? [])].find((x) => has.has(x))
    if (found === undefined) missing.push(id)
    return found ?? STAND
  }
  const byName = (name: string) => animations.find((a) => a.name === name)?.id ?? STAND
  const shows = (k: SpellKit) => k.anim !== null || k.models.length > 0
  const kitAt = (start: number, target?: number) => spell.kits.find((k) => k.start === start && (target === undefined || k.target === target) && shows(k))

  // An instant skips its precast (a shapeshift's hand glow), so it doesn't count as a cast here.
  const precast = spell.castMs > 0 ? kitAt(PRECAST, CASTER) : undefined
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

  // Step 3: the missile leaves early in the cast and flies to the enemy, and what lands on the enemy
  // shows there; a channel's lasts the channel. A channel with a triggered spell fires it every period,
  // the first a period in (Arcane Missiles' aura doesn't tick on apply). A slow missile stretches the
  // stand at the end.
  // A spell that lands on the caster (onSelf) shows its caster-side impact and aura kits there, and nothing
  // on the enemy; one that reaches an enemy shows its target-side ones on the enemy.
  const landing = (kits: SpellKit[]) => kits.filter((k) => (k.start === IMPACT || k.start === AURA) && (k.target === TARGET || k.target === HIT)).flatMap((k) => k.models)
  const onCaster = spell.onSelf && !self
    ? spell.kits.filter((k) => (k.start === IMPACT || k.start === AURA) && k.target === CASTER).flatMap((k) => k.models)
    : []
  const hitModels = spell.onSelf ? [] : landing(spell.kits)
  const channelled = segments.find((s) => s.phase === 'channel')
  const thrown = segments.find((s) => s.phase === 'cast' && (cast || shot))
  const flights: Flight[] = []
  const hits: Hit[] = []
  const selfHits: Hit[] = []
  const fire = (release: number, m: SpellMissile | null, models: SpellModel[]) => {
    let land = release
    if (m) {
      const from = release + Math.round(m.launchDelay * 1000)
      const travel = m.speed > 0 ? (TARGET_YARDS / m.speed) * 1000 : 0
      land = from + Math.round(Math.max(travel, m.minDuration * 1000))
      flights.push({ from, to: land, missile: m })
    }
    if (models.length) hits.push({ from: land, to: land + HIT_MS, models })
  }
  if (channelled) {
    if (hitModels.length) hits.push({ from: channelled.from, to: channelled.to, models: hitModels })
    const t = spell.triggered
    if (t && t.periodMs > 0) {
      for (let tick = channelled.from + t.periodMs; tick <= channelled.to; tick += t.periodMs) fire(tick, t.missile, landing(t.kits))
    }
  } else if (thrown) {
    fire(thrown.from + Math.min(RELEASE_MS, thrown.to - thrown.from), spell.missile, hitModels)
  }
  if (onCaster.length) {
    // As the cast clip releases, as a channel starts, or as the cast bar fills.
    const lands = thrown ? thrown.from + Math.min(RELEASE_MS, thrown.to - thrown.from) : channelled ? channelled.from : at - REST_MS
    selfHits.push({ from: lands, to: lands + HIT_MS, models: onCaster })
  }
  const end = Math.max(at, ...flights.map((f) => f.to), ...hits.map((h) => h.to), ...selfHits.map((h) => h.to))
  segments[segments.length - 1].to = end
  return { segments, flights, hits, selfHits, cycleMs: end, missing }
}

/**
 * A chain of casts as one timeline (Step 2): each spell's cast and rest after the last, then round again.
 */
export function chainTimelines(timelines: Timeline[]): Timeline {
  if (timelines.length === 1) return timelines[0]
  const out: Timeline = { segments: [], flights: [], hits: [], selfHits: [], cycleMs: 0, missing: [] }
  for (const t of timelines) {
    const at = out.cycleMs
    out.segments.push(...t.segments.map((s) => ({ ...s, from: s.from + at, to: s.to + at })))
    out.flights.push(...t.flights.map((f) => ({ ...f, from: f.from + at, to: f.to + at })))
    out.hits.push(...t.hits.map((h) => ({ ...h, from: h.from + at, to: h.to + at })))
    out.selfHits.push(...t.selfHits.map((h) => ({ ...h, from: h.from + at, to: h.to + at })))
    out.cycleMs += t.cycleMs
    for (const id of t.missing) if (!out.missing.includes(id)) out.missing.push(id)
  }
  return out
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

/** Whether `spell` can be cast in `form` (undefined: caster form). */
export function canCastIn(spell: SpellInfo, form: string | undefined): boolean {
  return form === undefined ? !spell.needsForm : spell.forms.includes(form)
}

/**
 * The druid form a chain is cast in: a shapeshift first shows its form; else the form picked with the
 * spell ('caster' or a form) when the first spell can be cast in it; else castForm's rule for the
 * character's chosen form. One body shows the whole chain.
 */
export function chainForm<F extends string>(spells: SpellInfo[], form: F | undefined, spellForm: F | 'caster' | undefined): F | undefined {
  if (!spells.length) return form
  if (spells[0].shiftsTo) return spells[0].shiftsTo as F
  const picked = spellForm === 'caster' ? undefined : spellForm
  if (spellForm !== undefined && canCastIn(spells[0], picked)) return picked
  return castForm(spells[0], form)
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

/**
 * Where a kit's model sits on its attachment, in the body's glTF axes: WoW's (x, y, z) offset becomes
 * (x, z, -y). Yaw, pitch and roll (radians) turn about WoW's Z, Y and X, applied in that order; the
 * order is assumed, and only Shank's model turns about two axes.
 */
export function effectPlacement(m: SpellModel): { position: [number, number, number]; euler: [number, number, number, 'YZX'] } {
  const [x = 0, y = 0, z = 0] = m.offset
  const [yaw = 0, pitch = 0, roll = 0] = m.rotation
  return { position: [x, z, -y], euler: [roll, yaw, -pitch, 'YZX'] }
}
