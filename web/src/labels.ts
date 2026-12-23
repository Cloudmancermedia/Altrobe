import type { CharacterRace, CharactersResponse, FormChoice, FormLook, ModelSet, MountChoice, SpellInfo } from './api/types'
import { FORMS, SPELL_FORMS, type Form, type SpellForm } from './look/look'
import { canCastIn, hasTwoHand } from './spells/spells'
import type { SlotName } from './viewer/dress'

export const SLOT_LABELS: Record<SlotName, string> = {
  head: 'Head', neck: 'Neck', shoulder: 'Shoulders', shirt: 'Shirt', chest: 'Chest', waist: 'Waist', legs: 'Legs',
  feet: 'Feet', wrist: 'Wrists', hands: 'Hands', back: 'Back', mainhand: 'Main hand', offhand: 'Off hand', ranged: 'Ranged', tabard: 'Tabard',
}

export const QUALITY_NAMES = ['Poor', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Artifact', 'Heirloom']

export const sexLabel = (sex: number) => (sex === 0 ? 'male' : 'female')

export function characterLabel(characters: CharactersResponse | null, race: number, sex: number, models: string, form?: Form) {
  const name = characters?.races.find((r) => r.race === race)?.name ?? `Race ${race}`
  return form ? `${name} ${FORM_LABELS[form]} Form` : `${name} ${sexLabel(sex)} ${models.toUpperCase()}`
}

export const FORM_LABELS: Record<Form, string> = { cat: 'Cat', bear: 'Bear', travel: 'Travel', moonkin: 'Moonkin' }

/** The race picker's druid form groups, after the factions: the races with each form, in the race list's order. */
export function formGroups(races: CharacterRace[], forms: FormLook[]): { form: Form; label: string; races: CharacterRace[] }[] {
  return FORMS
    .map((form) => ({ form, label: `Druid ${FORM_LABELS[form]}`, races: races.filter((r) => forms.some((f) => f.form === form && f.race === r.race)) }))
    .filter((g) => g.races.length > 0)
}

/**
 * A mount's name in the picker. The game has mounts that share a name (two Green Mechanostriders),
 * so those add their mount ID; a locked one (its model unreleased and unreadable) says so.
 */
export function mountLabel(mount: MountChoice, all: MountChoice[] = []): string {
  const shared = all.some((m) => m.mountId !== mount.mountId && m.name === mount.name)
  const name = shared ? `${mount.name} (mount ${mount.mountId})` : mount.name
  return mount.locked ? `${name} (not viewable yet)` : name
}

/** The mount picker's groups: the mounts new in Forever first, to show them off, then the classic ones. */
export function mountGroups(mounts: MountChoice[]): { label: string; mounts: MountChoice[] }[] {
  return [
    { label: 'New in Forever', mounts: mounts.filter((m) => m.newInForever) },
    { label: 'Classic', mounts: mounts.filter((m) => !m.newInForever) },
  ].filter((g) => g.mounts.length > 0)
}

export function formChoiceLabel(choice: FormChoice, defaultChoiceId: number) {
  const notes = [...(choice.classic ? ['Classic'] : []), ...(choice.choiceId === defaultChoiceId ? ['default'] : [])]
  return notes.length ? `${choice.name} (${notes.join(', ')})` : choice.name
}

/** Picks the nearest available sex and model set when the race changes. */
export function pickCharacter(race: CharacterRace, sex: number, models: ModelSet): { sex: 0 | 1; models: ModelSet } | null {
  const usable = race.sexes.filter((s) => s.hd || s.sd)
  const s = usable.find((x) => x.sex === sex) ?? usable[0]
  if (!s) return null
  return { sex: s.sex, models: s[models] ? models : s.hd ? 'hd' : 'sd' }
}

export type Faction = NonNullable<CharacterRace['faction']>

/** Races grouped Alliance, then Horde, then anything else, each in the server's order. */
export function racesByFaction(races: CharacterRace[]): { faction: Faction; races: CharacterRace[] }[] {
  const order: Faction[] = ['alliance', 'horde', 'neutral']
  return order
    .map((faction) => ({ faction, races: races.filter((r) => (r.faction ?? 'neutral') === faction) }))
    .filter((g) => g.races.length > 0)
}

// Plain words for the game's animation names, by group, in the order the Animation list shows them. The
// look keeps the game's name (share links, the AI tools); only the list shows these.
const ANIMATIONS: [group: string, labels: Record<string, string>][] = [
  ['Movement', {
    Stand: 'Stand', Walk: 'Walk', Run: 'Run', Walkbackwards: 'Walk backwards', ShuffleLeft: 'Strafe left', ShuffleRight: 'Strafe right',
    Sprint: 'Sprint', JumpStart: 'Jump (take off)', Jump: 'Jump (in the air)', JumpEnd: 'Jump (land)', JumpLandRun: 'Jump (land into a run)',
  }],
  ['Casting', {
    ReadySpellDirected: 'Ready to cast (aimed)', ReadySpellOmni: 'Ready to cast (around)', SpellCastDirected: 'Cast (aimed)',
    SpellCastOmni: 'Cast (around)', ChannelCastDirected: 'Channel (aimed)', ChannelCastOmni: 'Channel (around)', Spell: 'Cast (quick)',
    SpellPrecast: 'Cast (wind-up)', SpellCast: 'Cast', SpellCastArea: 'Cast (area)',
  }],
  ['Melee', {
    Attack1H: 'Attack (one-hand)', Attack2H: 'Attack (two-hand)', Attack2HL: 'Attack (polearm or staff)', AttackOff: 'Attack (off hand)',
    Attack1HPierce: 'Stab (one-hand)', Attack2HLoosePierce: 'Thrust (polearm)', AttackUnarmed: 'Attack (unarmed)',
    AttackUnarmedOff: 'Attack (unarmed, off hand)', Special1H: 'Special attack (one-hand)', Special2H: 'Special attack (two-hand)',
    SpecialUnarmed: 'Special attack (unarmed)', ShieldBash: 'Shield bash', Kick: 'Kick', Whirlwind: 'Whirlwind', BattleRoar: 'Battle roar',
    Ready1H: 'Ready (one-hand)', Ready2H: 'Ready (two-hand)', Ready2HL: 'Ready (polearm or staff)', ReadyUnarmed: 'Ready (unarmed)',
    Parry1H: 'Parry (one-hand)', Parry2H: 'Parry (two-hand)', Parry2HL: 'Parry (polearm or staff)', ParryUnarmed: 'Parry (unarmed)',
    ShieldBlock: 'Block (shield)', Dodge: 'Dodge',
  }],
  ['Ranged', {
    ReadyBow: 'Ready (bow)', AttackBow: 'Shoot (bow)', ReadyRifle: 'Ready (gun or crossbow)', AttackRifle: 'Shoot (gun or crossbow)',
    ReadyThrown: 'Ready (thrown)', AttackThrown: 'Throw or shoot a wand',
  }],
  ['Druid forms', {
    DruidCatClaw: 'Claw', DruidCatRake: 'Rake', DruidCatRip: 'Rip', DruidCatPounce: 'Pounce', DruidCatRavage: 'Ravage',
    DruidBearMaul: 'Maul', DruidBearSwipe: 'Swipe', DruidBearBite: 'Bite', DruidBearBash: 'Bash',
  }],
  ['Stealth', { StealthStand: 'Stealth', StealthWalk: 'Stealth (walk)' }],
  ['Mounted and emotes', {
    Mount: 'Mounted', MountSpecial: 'Mounted (special)', EmoteWave: 'Wave', EmoteCheer: 'Cheer', EmoteDance: 'Dance', EmoteLaugh: 'Laugh', EmoteRoar: 'Roar',
  }],
]

/** The Animation list's groups, in order. Animations with no group of their own go under "Other". */
export const ANIMATION_GROUPS = [...ANIMATIONS.map(([g]) => g), 'Other']

// On a mount, Jump plays the whole running jump (rideAnimations) and MountSpecial is the mount's own move.
const RIDING_LABELS: Record<string, string> = { Jump: 'Jump', MountSpecial: 'Special' }

/**
 * Plain words for an animation: "SpellCastDirected" reads "Cast (aimed)"; a name with no label is split
 * into words. `riding`: as the mount plays it.
 */
export function animationLabel(name: string, riding = false): string {
  if (riding && RIDING_LABELS[name]) return RIDING_LABELS[name]
  for (const [, labels] of ANIMATIONS) if (labels[name]) return labels[name]
  return name.replace(/([a-z])([A-Z0-9])/g, '$1 $2')
}

/** The group an animation is listed under. */
export function animationGroup(name: string): string {
  return ANIMATIONS.find(([, labels]) => name in labels)?.[0] ?? 'Other'
}

/** The order within a group: the order the labels are written in, then by label. */
export function animationOrder(name: string): number {
  for (const [, labels] of ANIMATIONS) { const i = Object.keys(labels).indexOf(name); if (i >= 0) return i }
  return Number.MAX_SAFE_INTEGER
}

const DRUID = 11

export interface SpellOption {
  /** The select's value: the spell ID, and for a druid spell the form it is cast in ("5176:moonkin"). */
  value: string
  spell: SpellInfo
  form?: SpellForm
  /** One of an ability's two versions (hasTwoHand): false the one-hand, true the two-hand. */
  twoHand?: boolean
}

/** An option's text: the spell's name, and which hand for an ability with a two-hand version. */
export function spellLabel(o: SpellOption): string {
  return o.twoHand === undefined ? o.spell.name : `${o.spell.name} (${o.twoHand ? 'two-hand' : 'one-hand'})`
}

/**
 * The Spell list's groups, in the list's class order, each sorted by name. A druid's spells are grouped by
 * the form that casts them, a spell under each form that can, since the form decides what it looks like;
 * other classes' are one list per class. `className` names each group's class, when no class is picked.
 * `castIn` keeps only what that form can cast, for the next spell in a chain.
 */
export function spellGroups(spells: SpellInfo[], { className, castIn }: { className?: (classId: number) => string; castIn?: SpellForm | Form } = {}): { label: string; options: SpellOption[] }[] {
  const prefix = (classId: number) => (className ? `${className(classId)} · ` : '')
  const groups = new Map<string, SpellOption[]>()
  const druid = new Map<SpellForm, SpellOption[]>()
  const cast = (s: SpellInfo, f: SpellForm | Form) => canCastIn(s, f === 'caster' ? undefined : f)
  for (const s of spells) {
    if (s.classId === DRUID) {
      // The form groups go where the first druid spell is.
      if (!groups.has('druid')) groups.set('druid', [])
      for (const f of SPELL_FORMS) {
        if (cast(s, f) && (!castIn || castIn === f)) druid.set(f, [...(druid.get(f) ?? []), { value: `${s.spellId}:${f}`, spell: s, form: f }])
      }
    } else if (!castIn || cast(s, castIn)) {
      const label = className ? className(s.classId) : 'Abilities'
      const options = hasTwoHand(s)
        ? [{ value: `${s.spellId}`, spell: s, twoHand: false }, { value: `${s.spellId}:2h`, spell: s, twoHand: true }]
        : [{ value: `${s.spellId}`, spell: s }]
      groups.set(label, [...(groups.get(label) ?? []), ...options])
    }
  }
  const out: { label: string; options: SpellOption[] }[] = []
  const byName = (a: SpellOption, b: SpellOption) => a.spell.name.localeCompare(b.spell.name)
  for (const [label, unsorted] of groups) {
    const options = unsorted.sort(byName)
    if (label !== 'druid') { out.push({ label, options }); continue }
    for (const f of SPELL_FORMS) {
      const options = druid.get(f)?.sort(byName)
      if (options) out.push({ label: `${prefix(DRUID)}${f === 'caster' ? 'Caster' : FORM_LABELS[f]} form`, options })
    }
  }
  return out
}
