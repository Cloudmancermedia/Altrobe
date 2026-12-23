import { describe, expect, test } from 'vitest'
import type { CharacterRace, FormLook, MountChoice, SpellInfo } from './api/types'
import { animationGroup, animationLabel, characterLabel, formChoiceLabel, formGroups, mountGroups, mountLabel, racesByFaction, spellGroups, spellLabel } from './labels'

const race = (id: number, name: string, faction?: CharacterRace['faction']): CharacterRace =>
  ({ race: id, name, classes: [], sexes: [], faction })

describe('druid forms', () => {
  const races = [race(4, 'Night Elf', 'alliance'), race(6, 'Tauren', 'horde'), race(8, 'Troll', 'horde'), race(95, 'High Order Skyborne', 'alliance')]
  const form = (f: string, r: number): FormLook => ({ form: f, race: r, defaultChoiceId: 1, choices: [] })

  test('each form is a group of the races that have it, in the race list\'s order', () => {
    const groups = formGroups(races, [form('cat', 95), form('cat', 4), form('bear', 6), form('moonkin', 4)])
    expect(groups.map((g) => [g.form, g.label, g.races.map((r) => r.name)])).toEqual([
      ['cat', 'Druid Cat', ['Night Elf', 'High Order Skyborne']], ['bear', 'Druid Bear', ['Tauren']], ['moonkin', 'Druid Moonkin', ['Night Elf']],
    ])
  })

  test('a form is named by race and form, with no sex or model set', () => {
    const characters = { build: 'b', races }
    expect(characterLabel(characters, 4, 0, 'hd', 'cat')).toBe('Night Elf Cat Form')
    expect(characterLabel(characters, 4, 0, 'hd')).toBe('Night Elf male HD')
  })

  test('a color names the Classic model and the default', () => {
    expect(formChoiceLabel({ choiceId: 3, name: 'Purple', modelFileDataId: 1, textures: [], classic: true }, 3)).toBe('Purple (Classic, default)')
    expect(formChoiceLabel({ choiceId: 1, name: 'Black', modelFileDataId: 1, textures: [], classic: false }, 3)).toBe('Black')
  })
})

describe('racesByFaction', () => {
  test('puts the Alliance first, then the Horde, keeping each side in order', () => {
    const groups = racesByFaction([race(1, 'Human', 'alliance'), race(2, 'Orc', 'horde'), race(3, 'Dwarf', 'alliance'), race(95, 'High Order Skyborne', 'alliance'), race(96, 'Windshaper Skyborne', 'horde')])
    expect(groups.map((g) => [g.faction, g.races.map((r) => r.name)])).toEqual([
      ['alliance', ['Human', 'Dwarf', 'High Order Skyborne']],
      ['horde', ['Orc', 'Windshaper Skyborne']],
    ])
  })

  test('races without a faction (an older server) come last in one group', () => {
    expect(racesByFaction([race(1, 'Human'), race(2, 'Orc', 'horde')]).map((g) => g.faction)).toEqual(['horde', 'neutral'])
  })
})

describe('animation labels', () => {
  test('casting poses read in plain words', () => {
    expect(animationLabel('SpellCastDirected')).toBe('Cast (aimed)')
    expect(animationLabel('ReadySpellOmni')).toBe('Ready to cast (around)')
    expect(animationLabel('ChannelCastDirected')).toBe('Channel (aimed)')
    expect(animationGroup('SpellCastOmni')).toBe('Casting')
  })

  test('the throw names the wand shot too', () => {
    // A wand shot plays AttackThrown in game (Forever beta recordings, 2026-10-17); no animation is the wand's own.
    expect(animationLabel('AttackThrown')).toBe('Throw or shoot a wand')
  })

  test('every baked animation has a label and a group', () => {
    // A plain name such as "Stand" keeps its name as the label; being in a group shows it has one.
    for (const name of BAKED) expect(animationGroup(name), name).not.toBe('Other')
  })

  test('an animation without a label is split into words and grouped as Other', () => {
    expect(animationLabel('EmoteSalute')).toBe('Emote Salute')
    expect(animationGroup('EmoteSalute')).toBe('Other')
  })
})

// BundleBaker.FormAnimations on 2026-10-25: every one has a label and a group.
const BAKED_FORMS = ['Stand', 'Walk', 'Run', 'Walkbackwards', 'ShuffleLeft', 'ShuffleRight', 'Sprint', 'JumpStart', 'Jump', 'JumpEnd', 'JumpLandRun',
  'StealthStand', 'StealthWalk', 'ReadyUnarmed', 'AttackUnarmed', 'DruidCatClaw', 'DruidCatRake', 'DruidCatRip', 'DruidCatPounce', 'DruidCatRavage',
  'DruidBearMaul', 'DruidBearSwipe', 'DruidBearBite', 'DruidBearBash', 'BattleRoar', 'SpellCastDirected', 'SpellCastOmni', 'EmoteRoar', 'EmoteDance']

test('every animation baked for druid forms has plain words and a group', () => {
  for (const name of BAKED_FORMS) expect(animationGroup(name), name).not.toBe('Other')
  expect([animationLabel('DruidCatRake'), animationLabel('DruidBearMaul'), animationLabel('EmoteRoar')]).toEqual(['Rake', 'Maul', 'Roar'])
  expect(animationGroup('DruidCatRake')).toBe('Druid forms')
})

// BundleBaker.AnimationList on 2026-10-15.
const BAKED = ['Stand', 'Walk', 'Run', 'Walkbackwards', 'ShuffleLeft', 'ShuffleRight', 'Sprint', 'JumpStart', 'Jump', 'JumpEnd', 'JumpLandRun',
  'StealthStand', 'StealthWalk', 'Spell', 'SpellPrecast', 'SpellCast', 'SpellCastArea', 'ReadySpellDirected', 'ReadySpellOmni', 'SpellCastDirected',
  'SpellCastOmni', 'ChannelCastDirected', 'ChannelCastOmni', 'AttackUnarmed', 'Attack1H', 'Attack2H', 'Attack2HL', 'AttackOff', 'Attack1HPierce',
  'Attack2HLoosePierce', 'AttackUnarmedOff', 'ReadyUnarmed', 'Ready1H', 'Ready2H', 'Ready2HL', 'ParryUnarmed', 'Parry1H', 'Parry2H', 'Parry2HL',
  'ShieldBlock', 'Dodge', 'Special1H', 'Special2H', 'SpecialUnarmed', 'ShieldBash', 'Kick', 'Whirlwind', 'BattleRoar', 'ReadyBow', 'AttackBow',
  'ReadyRifle', 'AttackRifle', 'ReadyThrown', 'AttackThrown', 'Mount', 'MountSpecial', 'EmoteWave', 'EmoteCheer', 'EmoteDance', 'EmoteLaugh']

describe('spellGroups', () => {
  const sp = (spellId: number, name: string, classId: number, tree: string, over: Partial<SpellInfo> = {}): SpellInfo =>
    ({ spellId, name, classId, tree, ranks: [spellId], castMs: 0, durationMs: 0, ranged: false, forms: [], needsForm: false, shiftsTo: null, kits: [], missile: null, ...over })
  const spells = [
    sp(686, 'Shadow Bolt', 9, 'Destruction'),
    sp(172, 'Corruption', 9, 'Affliction'),
    sp(5176, 'Wrath', 11, 'Balance', { forms: ['moonkin'] }),
    sp(5221, 'Shred', 11, 'Feral Combat', { forms: ['cat'], needsForm: true }),
    sp(770, 'Faerie Fire', 11, 'Balance', { forms: ['cat', 'bear', 'moonkin'] }),
    sp(768, 'Cat Form', 11, 'Feral Combat', { shiftsTo: 'cat' }),
  ]
  const shape = (gs: ReturnType<typeof spellGroups>) => gs.map((g) => [g.label, g.options.map((o) => o.value)])

  test('a druid\'s spells are grouped by the form that casts them, listed under each; others in one list per class, by name', () => {
    expect(shape(spellGroups(spells.filter((s) => s.classId === 11), {}))).toEqual([
      ['Caster form', ['768:caster', '770:caster', '5176:caster']],
      ['Cat form', ['770:cat', '5221:cat']],
      ['Bear form', ['770:bear']],
      ['Moonkin form', ['770:moonkin', '5176:moonkin']],
    ])
    expect(shape(spellGroups(spells.filter((s) => s.classId === 9)))).toEqual([['Abilities', ['172', '686']]])
    expect(shape(spellGroups(spells, { className: (id) => (id === 9 ? 'Warlock' : 'Druid') }))[0]).toEqual(['Warlock', ['172', '686']])
    expect(shape(spellGroups(spells, { className: () => 'Druid' }))[2]).toEqual(['Druid · Cat form', ['770:cat', '5221:cat']])
  })

  test('an ability with a two-hand version is listed twice, one-hand then two-hand', () => {
    const kits = [{ kit: 1, start: 3, end: 13, target: 1, anim: 57, models: [] }]
    const warrior = [sp(5308, 'Execute', 1, 'Fury', { kits }), sp(6673, 'Battle Shout', 1, 'Fury')]
    expect(spellGroups(warrior).flatMap((g) => g.options.map((o) => [o.value, spellLabel(o)]))).toEqual([
      ['6673', 'Battle Shout'], ['5308', 'Execute (one-hand)'], ['5308:2h', 'Execute (two-hand)'],
    ])
  })

  test('the next spell in a chain lists only what its form can cast', () => {
    expect(shape(spellGroups(spells, { castIn: 'cat' }))).toEqual([['Cat form', ['770:cat', '5221:cat']]])
    expect(shape(spellGroups(spells, { castIn: 'caster' }))).toEqual([['Abilities', ['172', '686']], ['Caster form', ['768:caster', '770:caster', '5176:caster']]])
  })
})
describe('mount groups', () => {
  const mount = (mountId: number, name: string, newInForever?: boolean): MountChoice =>
    ({ mountId, name, modelFileDataId: 1, textures: [], scale: 1, ...(newInForever ? { newInForever } : {}) })

  test('mounts new in Forever come first, then the classic ones, each in the order given', () => {
    const groups = mountGroups([mount(6, 'Brown Horse'), mount(3120, 'Black Devilsaur Mount', true), mount(14, 'Gray Wolf'), mount(2952, 'Swift Empyrean Galestrider', true)])
    expect(groups.map((g) => [g.label, g.mounts.map((m) => m.mountId)])).toEqual([['New in Forever', [3120, 2952]], ['Classic', [6, 14]]])
  })

  test('a group with no mounts is left out', () => {
    expect(mountGroups([mount(6, 'Brown Horse')]).map((g) => g.label)).toEqual(['Classic'])
  })
})

test('a locked mount says it cannot be shown yet', () => {
  const m = { mountId: 3120, name: 'Black Devilsaur Mount', modelFileDataId: 1, textures: [], scale: 1 }
  expect(mountLabel(m)).toBe('Black Devilsaur Mount')
  expect(mountLabel({ ...m, locked: true })).toBe('Black Devilsaur Mount (not viewable yet)')
})

test('mounts that share a name are told apart by their mount ID', () => {
  const m = (mountId: number, name: string) => ({ mountId, name, modelFileDataId: 1, textures: [], scale: 1 })
  const all = [m(43, 'Green Mechanostrider'), m(57, 'Green Mechanostrider'), m(6, 'Brown Horse')]
  expect(all.map((x) => mountLabel(x, all))).toEqual(['Green Mechanostrider (mount 43)', 'Green Mechanostrider (mount 57)', 'Brown Horse'])
})
