import { describe, expect, test } from 'vitest'
import type { AnimationInfo, SpellInfo, SpellKit } from '../api/types'
import { castForm, segmentAt, spellTimeline, timelineClips, type TimelineOptions } from './spells'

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
})

describe('spellTimeline, effects on the caster', () => {
  test('an ability with nothing but an effect landing on the caster shows it standing (Shield Wall, the druid\'s forms)', () => {
    const shieldWall = spell([kit(6, 1, null, model(5, 0)), kit(6, 2, null, model(6, 0))])
    const t = spellTimeline(shieldWall, opts())
    expect(shape(t)).toEqual([['cast', 0, 1200, 0, true], ['rest', 1200, 2700, 0, true]])
    expect(t.segments[0].models.map((m) => m.fileDataId)).toEqual([5])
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

describe('segmentAt', () => {
  const t = spellTimeline(fireball, opts({ clipMs: (id) => (id === 53 ? 800 : 1000) }))
  test('finds the segment and the time into it, round and round the cycle', () => {
    expect(segmentAt(t, 1000)).toEqual({ index: 0, localMs: 1000 })
    expect(segmentAt(t, 1800)).toEqual({ index: 1, localMs: 300 })
    expect(segmentAt(t, 3000)).toEqual({ index: 2, localMs: 700 })
    expect(segmentAt(t, 3800 + 1800)).toEqual({ index: 1, localMs: 300 })
  })
})
