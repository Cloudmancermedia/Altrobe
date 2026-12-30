import { describe, expect, test } from 'vitest'
import * as THREE from 'three'
import type { AnimationInfo, SpellInfo, SpellKit, SpellMissile } from '../api/types'
import { canCastIn, castForm, hasTwoHand, chainForm, chainTimelines, effectPlacement, HIT_MS, RELEASE_MS, segmentAt, spellTimeline, TARGET_YARDS, timelineClips, type TimelineOptions } from './spells'

const model = (fileDataId: number, attachment: number) => ({ fileDataId, attachment, scale: 1, offset: [0, 0, 0], rotation: [0, 0, 0] })
const kit = (start: number, target: number, anim: number | null, ...models: ReturnType<typeof model>[]): SpellKit =>
  ({ kit: start * 100 + target, start, end: start === 3 || start === 6 ? 13 : start + 1, target, anim, models })
const spell = (kits: SpellKit[], castMs = 0, durationMs = 0, over: Partial<SpellInfo> = {}): SpellInfo =>
  ({ spellId: 1, name: 'x', classId: 8, tree: 'Fire', ranks: [1], castMs, durationMs, ranged: false, forms: [], needsForm: false, shiftsTo: null, kits, missile: null, ...over })

// Body animations by AnimationData ID: Stand, the spell casts and the ranged ones.
const ANIMS: AnimationInfo[] = [
  [0, 'Stand'], [31, 'SpellPrecast'], [32, 'SpellCast'], [33, 'SpellCastArea'], [51, 'ReadySpellDirected'], [52, 'ReadySpellOmni'],
  [53, 'SpellCastDirected'], [54, 'SpellCastOmni'], [55, 'BattleRoar'], [124, 'ChannelCastDirected'], [125, 'ChannelCastOmni'],
  [29, 'ReadyBow'], [46, 'AttackBow'], [48, 'ReadyRifle'], [49, 'AttackRifle'],
].map(([id, name]) => ({ id: id as number, name: name as string }))
const opts = (over: Partial<TimelineOptions> = {}): TimelineOptions => ({ animations: ANIMS, clipMs: () => 1000, ...over })
const shape = (t: ReturnType<typeof spellTimeline>) => t.segments.map((s) => [s.phase, s.from, s.to, s.animId, s.loop])

// Fireball on 1.60.1.71139: precast kit (51, hand flames) on 1-2, cast kit (53) on 3-13, impact on the target.
const fireball = spell([kit(1, 1, 51, model(166120, 21), model(166120, 22)), kit(3, 1, 53, model(166110, 21), model(166110, 22)), kit(6, 2, 9, model(166583, 34))], 1500)

describe('spellTimeline', () => {
  test('a cast-time spell loops its precast while the cast bar fills, plays the cast once, then stands', () => {
    const t = spellTimeline(fireball, opts({ clipMs: (id) => (id === 53 ? 800 : 1000) }))
    expect(shape(t)).toEqual([['precast', 0, 1500, 51, true], ['cast', 1500, 2300, 53, false], ['rest', 2300, 3800, 0, true]])
    expect(t.cycleMs).toBe(3800)
    expect(t.segments[0].models.map((m) => m.fileDataId)).toEqual([166120, 166120])
    expect(t.segments[1].models.map((m) => m.fileDataId)).toEqual([166110, 166110])
    expect(t.segments[2].models).toEqual([])
  })

  test('an instant spell skips the precast, even when its visual has one (Frost Nova)', () => {
    const battleShout = spell([kit(3, 1, 55, model(165658, 19))])
    expect(shape(spellTimeline(battleShout, opts()))).toEqual([['cast', 0, 1000, 55, false], ['rest', 1000, 2500, 0, true]])
    const frostNova = spell([kit(1, 1, 52, model(1, 21)), kit(3, 1, 54, model(2, 21))], 0, 8000)
    expect(shape(spellTimeline(frostNova, opts()))[0]).toEqual(['cast', 0, 1000, 54, false])
  })

  test('a channel holds its channel clip for the spell\'s duration with its glows and the cast kit\'s (Mind Flay)', () => {
    // Mind Flay: the cast kit and the channel kit both play 124; the channel kit's glows sit on TargetType 2.
    const mindFlay = spell([kit(3, 1, 124, model(10, 38)), kit(7, 1, null, model(11, 34)), kit(11, 2, 124, model(12, 21))], 0, 3000)
    const t = spellTimeline(mindFlay, opts())
    expect(shape(t)).toEqual([['channel', 0, 3000, 124, true], ['rest', 3000, 4500, 0, true]])
    expect(t.segments[0].models.map((m) => m.fileDataId)).toEqual([12, 10])
  })

  test('a channel with a cast time loops the precast first (Rain of Fire has none; a made-up one does)', () => {
    const t = spellTimeline(spell([kit(1, 1, 52), kit(11, 2, 125, model(12, 21))], 2000, 4000), opts())
    expect(shape(t)).toEqual([['precast', 0, 2000, 52, true], ['channel', 2000, 6000, 125, true], ['rest', 6000, 7500, 0, true]])
  })

  test('a ranged shot plays the ranged attack for the weapon, after a ready pose for an aimed shot', () => {
    const arcaneShot = spell([kit(6, 1, null, model(1, 34)), kit(6, 2, null, model(2, 34))], 0, 0, { ranged: true })
    expect(shape(spellTimeline(arcaneShot, opts()))).toEqual([['cast', 0, 1000, 46, false], ['rest', 1000, 2500, 0, true]])
    expect(spellTimeline(arcaneShot, opts({ ranged: 'rifle' })).segments[0].animId).toBe(49)
    const aimedShot = spell(arcaneShot.kits, 2000, 0, { ranged: true })
    expect(shape(spellTimeline(aimedShot, opts()))).toEqual([['precast', 0, 2000, 29, true], ['cast', 2000, 3000, 46, false], ['rest', 3000, 4500, 0, true]])
  })

  test('a clip the body lacks falls back as AnimationData says (51 → 52 → 31, 53 → 54 → 33 → 32), else stands', () => {
    const without = (...ids: number[]) => ANIMS.filter((a) => !ids.includes(a.id))
    const ids = (animations: AnimationInfo[]) => spellTimeline(fireball, opts({ animations })).segments.slice(0, 2).map((s) => s.animId)
    expect(ids(without(51))).toEqual([52, 53])
    expect(ids(without(51, 52, 53, 54))).toEqual([31, 33])
    expect(ids(without(51, 52, 31, 53, 54, 33))).toEqual([0, 32])
    const t = spellTimeline(fireball, opts({ animations: without(51, 52, 31) }))
    expect(t.missing).toEqual([51])
  })

  test('timelineClips lists the clips to load: every segment\'s animation but Stand', () => {
    expect(timelineClips(fireball, opts())).toEqual([51, 53])
  })

  test('two-handed, a one-hand attack plays its two-hand clip (57 → 58, 17 → 18), or the one-hand one if the body lacks it', () => {
    const melee = [...ANIMS, { id: 17, name: 'Attack1H' }, { id: 18, name: 'Attack2H' }, { id: 57, name: 'Special1H' }, { id: 58, name: 'Special2H' }]
    const execute = spell([kit(3, 1, 57), kit(6, 2, null, model(1, 34))], 0, 0, { classId: 1 })
    const sinister = spell([kit(3, 1, 17)], 0, 0, { classId: 1 })
    const castId = (s: SpellInfo, over: Partial<TimelineOptions>) => spellTimeline(s, opts({ animations: melee, ...over })).segments[0].animId
    expect([castId(execute, {}), castId(execute, { twoHand: true })]).toEqual([57, 58])
    expect(castId(sinister, { twoHand: true })).toBe(18)
    expect(castId(execute, { twoHand: true, animations: melee.filter((a) => a.id !== 58) })).toBe(57)
    expect(castId(fireball, { twoHand: true })).toBe(51)
  })

  test('an ability has a two-hand version when it plays a one-hand attack and its class can wield two-handers', () => {
    const execute = spell([kit(3, 1, 57)], 0, 0, { classId: 1 })
    expect(hasTwoHand(execute)).toBe(true)
    expect(hasTwoHand({ ...execute, classId: 3 })).toBe(true)
    expect(hasTwoHand({ ...execute, classId: 4 })).toBe(false)
    expect(hasTwoHand(fireball)).toBe(false)
  })
})

const missile = (speed: number, over: Partial<SpellMissile> = {}): SpellMissile =>
  ({ fileDataId: 166129, from: 1, to: 34, speed, launchDelay: 0, minDuration: 0, motionId: 0, decayMs: 5000, ...over })

describe('spellTimeline, missile and hit on the off-screen enemy (Step 3)', () => {
  const fireball24 = { ...fireball, missile: missile(24) }

  test('the missile leaves early in the cast, flies the distance at its speed, and the hit plays where it lands', () => {
    const t = spellTimeline(fireball24, opts())
    const release = 1500 + RELEASE_MS
    const land = release + Math.round((TARGET_YARDS / 24) * 1000)
    expect(t.flights).toEqual([{ from: release, to: land, missile: fireball24.missile }])
    expect(t.hits).toEqual([{ from: land, to: land + HIT_MS, models: [fireball.kits[2].models[0]] }])
    // Fireball at 10 yards lands 417 ms after release (spec, "Done when").
    expect(land - release).toBe(417)
  })

  test('a slow missile stretches the stand at the end, so the hit finishes before the next cast', () => {
    const t = spellTimeline({ ...fireball, missile: missile(2) }, opts())
    expect(t.hits[0].to).toBe(1700 + 5000 + HIT_MS)
    expect(t.cycleMs).toBe(t.hits[0].to)
    expect(t.segments.at(-1)).toMatchObject({ phase: 'rest', to: t.cycleMs })
  })

  test('the minimum duration and the launch delay hold a fast missile back', () => {
    const t = spellTimeline({ ...fireball, missile: missile(1000, { minDuration: 0.5, launchDelay: 0.1 }) }, opts())
    expect([t.flights[0].from, t.flights[0].to]).toEqual([1700 + 100, 1700 + 100 + 500])
  })

  test('with no missile, the hit lands at release; with no hit on the enemy, there is none', () => {
    const t = spellTimeline(fireball, opts())
    expect(t.flights).toEqual([])
    expect([t.hits[0].from, t.hits[0].to]).toEqual([1700, 1700 + HIT_MS])
    expect(spellTimeline(spell([kit(3, 1, 55, model(165658, 19))]), opts()).hits).toEqual([])
  })

  test('a kit on the unit the spell hits (TargetType 4) lands on the enemy (Rend\'s blood splash)', () => {
    const rend = spell([kit(3, 1, 57), kit(6, 4, null, model(165737, 34))], 0, 0, { classId: 1 })
    expect(spellTimeline(rend, opts()).hits.map((h) => h.models)).toEqual([[model(165737, 34)]])
  })

  test('on a spell that lands on the caster, a TargetType 4 kit repeats the caster kit and is not drawn twice (Lay on Hands)', () => {
    const layOnHands = spell([kit(3, 1, 54), kit(6, 1, null, model(166452, 34)), kit(6, 4, null, model(166452, 34))], 0, 0, { onSelf: true })
    const t = spellTimeline(layOnHands, opts())
    expect(t.selfHits.map((h) => h.models)).toEqual([[model(166452, 34)]])
    expect(t.hits).toEqual([])
  })

  test('a channel\'s hit on the enemy lasts the channel (Drain Life)', () => {
    const drainLife = spell([kit(11, 2, 124, model(12, 21)), kit(7, 2, null, model(13, 34))], 0, 5000)
    expect(spellTimeline(drainLife, opts()).hits).toEqual([{ from: 0, to: 5000, models: [model(13, 34)] }])
  })

  test('a ranged shot releases its arrow the same way', () => {
    const arcaneShot = spell([kit(6, 2, null, model(2, 34))], 0, 0, { ranged: true, missile: missile(40) })
    expect(spellTimeline(arcaneShot, opts()).flights).toMatchObject([{ from: RELEASE_MS, to: RELEASE_MS + 250 }])
  })

  test('a channel fires its triggered spell each period: Arcane Missiles sends a missile a second, each with its own hit', () => {
    // Rank 1 channels for 3 s and fires Arcane Missile (7268) every 1000 ms, the first one period in, since
    // the aura doesn't tick on apply. Each flies 10 yards at 20 yards a second and lands its hit.
    const hitModel = model(166530, 34)
    const bolt = missile(20, { fileDataId: 166531, from: -1 })
    const arcaneMissiles = spell([kit(11, 2, 124, model(166526, 21))], 0, 3000,
      { triggered: { spellId: 7268, periodMs: 1000, kits: [kit(3, 1, null), kit(6, 2, null, hitModel)], missile: bolt } })
    const t = spellTimeline(arcaneMissiles, opts())
    expect(t.flights).toEqual([1000, 2000, 3000].map((from) => ({ from, to: from + 500, missile: bolt })))
    expect(t.hits).toEqual([1500, 2500, 3500].map((from) => ({ from, to: from + HIT_MS, models: [hitModel] })))
    expect(t.cycleMs).toBe(3500 + HIT_MS)
  })
})

describe('chainTimelines (Step 2)', () => {
  test('a chain plays each spell\'s cast in order, each after the last one\'s rest, then round again', () => {
    const fb = { ...fireball, missile: missile(24) }
    const nova = spell([kit(3, 1, 54, model(166200, 34))])
    const a = spellTimeline(fb, opts()), b = spellTimeline(nova, opts())
    const t = chainTimelines([a, b, a])
    expect(t.cycleMs).toBe(a.cycleMs * 2 + b.cycleMs)
    expect(shape(t).map((s) => s[0])).toEqual(['precast', 'cast', 'rest', 'cast', 'rest', 'precast', 'cast', 'rest'])
    expect(t.segments[3].from).toBe(a.cycleMs)
    expect(t.segments[5].from).toBe(a.cycleMs + b.cycleMs)
    expect(t.segments[7].to).toBe(t.cycleMs)
    expect(t.flights.map((f) => f.from)).toEqual([a.flights[0].from, a.flights[0].from + a.cycleMs + b.cycleMs])
    expect(t.hits.map((h) => h.from)).toEqual([a.hits[0].from, a.hits[0].from + a.cycleMs + b.cycleMs])
  })

  test('the clips a chain lacks are each listed once; one timeline is itself', () => {
    const a = { ...spellTimeline(fireball, opts()), missing: [51] }
    expect(chainTimelines([a, a]).missing).toEqual([51])
    expect(chainTimelines([a])).toEqual(a)
  })
})

describe('spellTimeline, effects on the caster', () => {
  test('an ability with nothing but an effect landing on the caster shows it standing (Shield Wall, the druid\'s forms)', () => {
    const shieldWall = spell([kit(6, 1, null, model(5, 0)), kit(6, 2, null, model(6, 0))])
    const t = spellTimeline(shieldWall, opts())
    expect(shape(t)).toEqual([['cast', 0, 1200, 0, true], ['rest', 1200, 2700, 0, true]])
    expect(t.segments[0].models.map((m) => m.fileDataId)).toEqual([5])
  })

  test('an instant shapeshift skips its precast kit and shows its puff standing (Bear Form)', () => {
    const bearForm = spell([kit(1, 1, 52, model(166605, 21)), kit(6, 1, null, model(165970, 19)), kit(6, 2, null, model(165970, 19))], 0, 0, { onSelf: true, shiftsTo: 'bear' })
    const t = spellTimeline(bearForm, opts())
    expect(shape(t)).toEqual([['cast', 0, 1200, 0, true], ['rest', 1200, 2700, 0, true]])
    expect(t.segments[0].models.map((m) => m.fileDataId)).toEqual([165970])
    expect([t.selfHits, t.hits]).toEqual([[], []])
  })

  // Divine Shield: instant, the cast kit (54) on the hands, then the bubble's aura kit on the caster and,
  // with the same model, on the target.
  const divineShield = (onSelf: boolean) => spell([
    kit(1, 1, 52, model(166336, 21)), kit(3, 1, 54, model(166336, 21)), kit(7, 1, null, model(165961, 19)), kit(7, 2, null, model(165961, 19)),
  ], 0, 10000, { onSelf })

  test('a spell that lands on the caster shows its caster impact and aura kits there as the cast releases, and nothing on the enemy', () => {
    const t = spellTimeline(divineShield(true), opts())
    expect(shape(t)).toEqual([['cast', 0, 1000, 54, false], ['rest', 1000, 2500, 0, true]])
    expect(t.selfHits).toEqual([{ from: RELEASE_MS, to: RELEASE_MS + HIT_MS, models: [model(165961, 19)] }])
    expect(t.hits).toEqual([])
  })

  test('a spell that reaches an enemy keeps its landing kits off the caster', () => {
    const t = spellTimeline(divineShield(false), opts())
    expect(t.selfHits).toEqual([])
    expect(t.hits.map((h) => h.models.map((m) => m.fileDataId))).toEqual([[165961]])
  })

  test('a cast that lands on the caster shows it when the cast clip releases, after the precast (Holy Light)', () => {
    const holyLight = spell([kit(1, 1, 52, model(166336, 21)), kit(3, 1, 54, model(166336, 21)), kit(6, 1, null, model(166349, 20))], 2500, 0, { onSelf: true })
    expect(spellTimeline(holyLight, opts()).selfHits.map((h) => h.from)).toEqual([2500 + RELEASE_MS])
  })

  test('a chain moves each spell\'s caster effects with it', () => {
    const t = chainTimelines([spellTimeline(divineShield(true), opts()), spellTimeline(divineShield(true), opts())])
    expect(t.selfHits.map((h) => h.from)).toEqual([RELEASE_MS, t.cycleMs / 2 + RELEASE_MS])
  })
})

describe('castForm', () => {
  const claw = spell([], 0, 0, { forms: ['cat'], needsForm: true })
  const maul = spell([], 0, 0, { forms: ['bear'], needsForm: true })
  const wrath = spell([], 0, 0, { forms: ['moonkin'] })
  const faerieFire = spell([], 0, 0, { forms: ['cat', 'bear', 'moonkin'] })
  const catForm = spell([], 0, 0, { shiftsTo: 'cat' })

  test('an ability that needs a form shows it, and a shapeshift shows the form it turns into', () => {
    expect(castForm(claw, undefined)).toBe('cat')
    expect(castForm(claw, 'bear')).toBe('cat')
    expect(castForm(maul, 'moonkin')).toBe('bear')
    expect(castForm(catForm, undefined)).toBe('cat')
  })

  test('an ability the chosen form can cast keeps it; one it can\'t shows the caster form', () => {
    expect(castForm(wrath, 'moonkin')).toBe('moonkin')
    expect(castForm(wrath, undefined)).toBeUndefined()
    expect(castForm(wrath, 'cat')).toBeUndefined()
    expect(castForm(faerieFire, 'bear')).toBe('bear')
    expect(castForm(fireball, 'travel')).toBeUndefined()
  })

  test('without a spell the chosen form stays', () => {
    expect(castForm(undefined, 'travel')).toBe('travel')
  })
})

describe('canCastIn and chainForm: the form a druid spell is cast in', () => {
  const shred = spell([], 0, 0, { forms: ['cat'], needsForm: true })
  const wrath = spell([], 0, 0, { forms: ['moonkin'] })
  const healingTouch = spell([], 0, 0)
  const catForm = spell([], 0, 0, { shiftsTo: 'cat' })

  test('a spell is cast in caster form unless it needs one, and in each form it lists', () => {
    expect([undefined, 'cat', 'moonkin'].map((f) => canCastIn(wrath, f))).toEqual([true, false, true])
    expect([undefined, 'cat', 'moonkin'].map((f) => canCastIn(shred, f))).toEqual([false, true, false])
    expect([undefined, 'cat', 'moonkin'].map((f) => canCastIn(healingTouch, f))).toEqual([true, false, false])
  })

  test('the spell\'s own form wins when its first spell can be cast in it; else the chosen form\'s rule', () => {
    expect(chainForm([wrath], undefined, 'moonkin')).toBe('moonkin')
    expect(chainForm([wrath], 'moonkin', 'caster')).toBeUndefined()
    expect(chainForm([healingTouch], undefined, 'moonkin')).toBeUndefined()
    expect(chainForm([shred], undefined, undefined)).toBe('cat')
    expect(chainForm([wrath], 'moonkin', undefined)).toBe('moonkin')
    expect(chainForm([catForm, shred], undefined, 'caster')).toBe('cat')
    expect(chainForm([], 'bear', 'cat')).toBe('bear')
  })
})

describe('segmentAt', () => {
  const t = spellTimeline(fireball, opts({ clipMs: (id) => (id === 53 ? 800 : 1000) }))
  test('finds the segment and the time into it, round and round the cycle', () => {
    expect(segmentAt(t, 1000)).toEqual({ index: 0, localMs: 1000 })
    expect(segmentAt(t, 1800)).toEqual({ index: 1, localMs: 300 })
    expect(segmentAt(t, 3000)).toEqual({ index: 2, localMs: 700 })
    expect(segmentAt(t, 3800 + 1800)).toEqual({ index: 1, localMs: 300 })
  })
})

describe('effectPlacement', () => {
  const turn = (rotation: number[], v: [number, number, number]) => {
    const { euler } = effectPlacement({ fileDataId: 1, attachment: 34, scale: 1, offset: [0, 0, 0], rotation })
    return new THREE.Vector3(...v).applyEuler(new THREE.Euler(...euler)).toArray().map((x) => Math.round(x * 1000) / 1000 + 0)
  }
  test('moves WoW (x, y, z) offsets to the glTF (x, z, -y)', () => {
    expect(effectPlacement({ fileDataId: 1, attachment: 34, scale: 1, offset: [1, 2, 3], rotation: [0, 0, 0] }).position).toEqual([1, 3, -2])
  })
  // WoW is Z-up with +X forward and +Y left; the glTF puts WoW's +Y at -Z. Yaw turns about WoW's Z, pitch
  // about its Y, roll about its X.
  test('yaw a quarter turn faces WoW forward (+X) to WoW left (+Y), glTF -Z', () => {
    expect(turn([Math.PI / 2, 0, 0], [1, 0, 0])).toEqual([0, 0, -1])
  })
  test('pitch a quarter turn tips WoW forward (+X) down to WoW -Z, glTF -Y', () => {
    expect(turn([0, Math.PI / 2, 0], [1, 0, 0])).toEqual([0, -1, 0])
  })
  test('roll a quarter turn turns WoW left (+Y) to WoW up (+Z), glTF +Y', () => {
    expect(turn([0, 0, Math.PI / 2], [0, 0, -1])).toEqual([0, 1, 0])
  })
})
