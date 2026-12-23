// Saved looks and share links. Pure; runs in the browser and in Node.
//
// A look is a small JSON object that names a character and what it wears by game IDs only:
//   { v: 1, game: "forever", build: "1.60.1.70009", models: "hd" | "sd", race: 2, sex: 0,
//     custom: { "<optionId>": choiceId },   only choices that differ from the data-driven defaults
//     items: { "<slot>": itemId },          slot names from dress.ts SLOT_NAMES
//     hide: ["head", "back"],               optional hidden slots
//     cam: { view: "front" | "side" | "back" | "head" },
//     compare: [{ race, sex, models,        optional, up to 5 more characters shown side by side
//                 items?, hide?, custom?,   an own outfit; without "items" the entry wears the main one
//                 label?, identity?,        identity: its own name, title and guild, as the main one's
//                 anim?,                    its own animation ("Stand" too); without, it plays the main one
//                 sheathe?,                 with its own outfit or animation, weapons away: "hip" or "back"
//                 form?, formChoice? }],    a druid form, as on the main character
//     form: "cat" | "bear" | "travel" | "moonkin",   optional: the race's druid form instead of its body
//     formChoice: choiceId,                 optional: the form's color; without, the default color
//     mount: mountId }                      optional: the Mount ID ridden (never with a form)
// A share link carries it in the URL fragment, which browsers never send to a server:
//   /#look=2.<base64url(card JSON)>.<base64url(deflate-raw(JSON of the rest))>
// The card is what the link preview shows (race, sex, form, identity), left uncompressed because the preview
// function (infra/functions/look-preview.js) cannot inflate. Links from before compression are
// base64url(canonical JSON), which always starts "ey", and still open.
// docs/look-format.md describes the format, including the "compare" addition.
//
// Loading is forgiving: unknown fields are ignored, bad entries are dropped, and every change is
// reported as a notice. Only a look it cannot render at all (no race, sex or game) fails.

import { deflateSync, inflateSync } from 'fflate'
import type { ModelSet, ResolvedItem } from '../api/types'
import { SLOT_NAMES, SHOULDER_SLOT_L, SHOULDER_SLOT_R, isSlotName, slotsForInventoryType, type DressState, type SlotName } from '../viewer/dress'

export const LOOK_VERSION = 1
export const GAME = 'forever'
export const VIEWS = ['front', 'side', 'back', 'head'] as const
export type View = (typeof VIEWS)[number]
export const MODEL_SETS: readonly ModelSet[] = ['hd', 'sd']
/** Side by side shows the main character plus up to this many more. */
export const MAX_COMPARE = 5
export const MAX_LABEL = 40
/** Longest first or last name kept. The game's own last names reach 13 letters ("Autumnstrider"). */
export const MAX_NAME = 24
/** Longest guild name kept; the game's limit is 24. */
export const MAX_GUILD = 24
export const MAX_LEVEL = 60
export const FORMS = ['cat', 'bear', 'travel', 'moonkin'] as const
export type Form = (typeof FORMS)[number]
/** The forms a druid casts spells in: caster, or a form that has abilities (travel has none). */
export const SPELL_FORMS = ['caster', 'cat', 'bear', 'moonkin'] as const
export type SpellForm = (typeof SPELL_FORMS)[number]

/** Who the character is: shown over its head and in its tooltip. Every field is optional. */
export interface Identity {
  firstName?: string
  lastName?: string
  /** A CharTitles ID; the title's male or female wording follows the character's sex. */
  titleId?: number
  guild?: string
  level?: number
  classId?: number
  /** Flagged for PvP. Faction is not stored: it follows from the race. */
  pvp?: boolean
}

export interface CompareCharacter {
  race: number
  sex: 0 | 1
  models: ModelSet
  /** Shown above the character, such as "Level 30". */
  label?: string
  /** The character's own outfit. Without it, the character wears the main outfit (and its hidden slots). */
  items?: Partial<Record<SlotName, number>>
  hide?: SlotName[]
  /** Customization choices for this character's own body model. */
  custom?: Record<string, number>
  /** Who this character is, over its head and in its tooltip, as the main character's identity. */
  identity?: Identity
  /** Its own animation, "Stand" included. Without it, the character plays the look's animation. */
  anim?: string
  /** With its own outfit or animation, its own sheathing; otherwise it sheathes as the main character does. */
  sheathed?: boolean
  sheatheOnBack?: boolean
  /** Turning slowly, on screen only: never in a share link or saved look, so those open facing front. */
  autoRotate?: boolean
  /** A druid form in place of the body, and its color (a form choice ID); it shows no outfit or customizations. */
  form?: Form
  formChoice?: number
  /** The mount it rides, by Mount ID; without it, the character stands on the ground. Never with a form. */
  mount?: number
}

export interface Look {
  v: number
  game: string
  build: string
  models: ModelSet
  race: number
  sex: 0 | 1
  custom: Record<string, number>
  items: Partial<Record<SlotName, number>>
  hide: SlotName[]
  cam: { view: View }
  compare: CompareCharacter[]
  /** Animation name every character plays (from the base look's list); absent means Stand. */
  anim?: string
  /**
   * Spells (SpellName IDs, any rank) every character casts in order, round and round, in place of `anim`
   * (Phase 3 — Spell Casts Spec). In JSON one spell is a plain ID and a chain is a list.
   */
  spell?: number[]
  /** The druid form the spells are cast in, as picked from the Spell list's form groups; absent, the form follows `form`. */
  spellForm?: SpellForm
  /** The spells' one-hand attacks play their two-hand clips, as picked from the Spell list. */
  spellTwoHand?: boolean
  identity?: Identity
  /** Weapons put away. */
  sheathed?: boolean
  /** Hip weapons go on the back when sheathed, as Forever's option allows; absent means the hip. */
  sheatheOnBack?: boolean
  /** Turning slowly, on screen only: never in a share link or saved look, so those open facing front. */
  autoRotate?: boolean
  /** A druid form in place of the body, and its color. The outfit stays for side-by-side characters wearing it. */
  form?: Form
  formChoice?: number
  /** The mount the main character rides, by Mount ID. Side-by-side characters have their own. Never with a form. */
  mount?: number
}

export interface LookResult {
  look: Look | null
  notices: string[]
}

/** Race and sex pairs the server has data for, to flag looks for characters it cannot show. */
export type KnownCharacters = { race: number; sex: number }[]

const isId = (x: unknown): x is number => Number.isInteger(x) && (x as number) > 0
const isIdKey = (k: string) => /^[1-9]\d*$/.test(k)
const isSex = (x: unknown): x is 0 | 1 => x === 0 || x === 1

/** The most spells a chain casts (Step 2). */
export const MAX_SPELLS = 5

/** A spell ID, or a list of them cast in order; anything else is dropped with a notice. */
function readSpells(input: unknown, notices: string[]): number[] {
  if (input === undefined) return []
  const list = Array.isArray(input) ? input : [input]
  const ids: number[] = []
  for (const x of list) {
    if (isId(x)) ids.push(x)
    else notices.push(`dropped spell ${JSON.stringify(x)}: not a spell ID`)
  }
  if (ids.length > MAX_SPELLS) notices.push(`a chain casts at most ${MAX_SPELLS} spells; dropped the rest`)
  return ids.slice(0, MAX_SPELLS)
}

/** A bare look for a character: no items, no customizations. */
export function emptyLook(race: number, sex: 0 | 1, models: ModelSet = 'hd', build = ''): Look {
  return { v: LOOK_VERSION, game: GAME, build, models, race, sex, custom: {}, items: {}, hide: [], cam: { view: 'front' }, compare: [] }
}

/**
 * Reads any parsed JSON value as a v1 look. Unknown fields are dropped; malformed entries are dropped
 * with a notice. Returns { look: null } only when the look cannot be rendered at all.
 */
export function normalizeLook(input: unknown, { characters }: { characters?: KnownCharacters } = {}): LookResult {
  const notices: string[] = []
  if (!isPlainObject(input)) return { look: null, notices: ['not a look: expected a JSON object'] }

  // Version. There is no older format, so a missing "v" is read as v1 and said so; a newer one is read
  // as v1 too (its extra fields are ignored), which is the forward-compatibility promise.
  const v = input.v
  if (v === undefined) notices.push(`look has no schema version; read as v${LOOK_VERSION}`)
  else if (!Number.isInteger(v) || (v as number) < 1) return { look: null, notices: [`unsupported look version ${JSON.stringify(v)}`] }
  else if ((v as number) > LOOK_VERSION) notices.push(`look is v${v}, this viewer reads v${LOOK_VERSION}; fields it does not know were ignored`)

  const game = input.game ?? GAME
  if (game !== GAME) return { look: null, notices: [`look is for game "${String(game)}", this viewer shows "${GAME}"`] }
  if (!Number.isInteger(input.race) || !isSex(input.sex)) return { look: null, notices: ['look needs an integer race and a sex of 0 or 1'] }

  const look = emptyLook(input.race as number, input.sex, 'hd', typeof input.build === 'string' ? input.build : '')
  if (typeof input.build !== 'string') notices.push('look has no game build')

  if (MODEL_SETS.includes(input.models as ModelSet)) look.models = input.models as ModelSet
  else if (input.models !== undefined) notices.push(`unknown models "${String(input.models)}"; using hd`)

  if (typeof input.anim === 'string') {
    const anim = input.anim.trim().slice(0, 40)
    if (anim && anim !== 'Stand') look.anim = anim
  } else if (input.anim !== undefined) notices.push(`dropped animation ${JSON.stringify(input.anim)}: not a name`)
  const spells = readSpells(input.spell, notices)
  if (spells.length) look.spell = spells
  if (SPELL_FORMS.includes(input.spellForm as SpellForm)) { if (spells.length) look.spellForm = input.spellForm as SpellForm }
  else if (input.spellForm !== undefined) notices.push(`dropped spellForm ${JSON.stringify(input.spellForm)}: not caster, cat, bear or moonkin`)
  if (input.spellTwoHand === true) { if (spells.length) look.spellTwoHand = true }
  else if (input.spellTwoHand !== undefined && input.spellTwoHand !== false) notices.push(`dropped spellTwoHand ${JSON.stringify(input.spellTwoHand)}: not true or false`)
  if (input.sheathed === true) look.sheathed = true
  else if (input.sheathed !== undefined && input.sheathed !== false) notices.push(`dropped sheathed ${JSON.stringify(input.sheathed)}: not true or false`)
  if (input.sheatheOnBack === true) look.sheatheOnBack = true
  else if (input.sheatheOnBack !== undefined && input.sheatheOnBack !== false) notices.push(`dropped sheatheOnBack ${JSON.stringify(input.sheatheOnBack)}: not true or false`)
  const identity = readIdentity(input.identity, notices)
  if (identity) look.identity = identity
  Object.assign(look, readForm(input, notices, ''))
  Object.assign(look, readMount(input, look.form, notices, ''))
  look.custom = readCustom(input.custom, notices)
  look.items = readItems(input.items, notices)
  look.hide = readHide(input.hide, notices)
  const view = isPlainObject(input.cam) ? input.cam.view : undefined
  if (VIEWS.includes(view as View)) look.cam.view = view as View
  else if (view !== undefined) notices.push(`unknown camera view "${String(view)}"; using front`)

  if (input.compare !== undefined) {
    const list = Array.isArray(input.compare) ? input.compare : []
    if (!Array.isArray(input.compare)) notices.push('dropped "compare": not a list')
    for (const c of list) {
      if (!isPlainObject(c) || !Number.isInteger(c.race) || !isSex(c.sex)) { notices.push(`dropped compare entry ${JSON.stringify(c)}`); continue }
      if (look.compare.length >= MAX_COMPARE) { notices.push(`dropped compare entries past ${MAX_COMPARE}`); break }
      const models = MODEL_SETS.includes(c.models as ModelSet) ? c.models as ModelSet : 'hd'
      if (c.models !== undefined && models !== c.models) notices.push(`unknown models "${String(c.models)}" in compare; using hd`)
      const entry: CompareCharacter = { race: c.race as number, sex: c.sex, models }
      const label = typeof c.label === 'string' ? c.label.trim().slice(0, MAX_LABEL) : ''
      if (label) entry.label = label
      if (c.items !== undefined) entry.items = readItems(c.items, notices)
      if (c.hide !== undefined) entry.hide = readHide(c.hide, notices)
      if (c.custom !== undefined) entry.custom = readCustom(c.custom, notices)
      const identity = readIdentity(c.identity, notices)
      if (identity) entry.identity = identity
      if (typeof c.anim === 'string' && c.anim.trim()) entry.anim = c.anim.trim().slice(0, 40)
      else if (c.anim !== undefined) notices.push(`dropped animation ${JSON.stringify(c.anim)} in compare: not a name`)
      Object.assign(entry, readForm(c, notices, ' in compare'))
      Object.assign(entry, readMount(c, entry.form, notices, ' in compare'))
      const own = !!(entry.items || entry.anim)
      if (own && (c.sheathe === 'hip' || c.sheathe === 'back')) {
        entry.sheathed = true
        if (c.sheathe === 'back') entry.sheatheOnBack = true
      } else if (c.sheathe !== undefined && own) notices.push(`dropped sheathe ${JSON.stringify(c.sheathe)} in compare: not hip or back`)
      look.compare.push(entry)
    }
  }

  if (characters) {
    for (const c of [look, ...look.compare]) {
      if (!characters.some((k) => k.race === c.race && k.sex === c.sex)) notices.push(`no character data for race ${c.race} sex ${c.sex}`)
    }
  }
  return { look, notices }
}

/** Checks an identity as a share link is read: the clean identity (undefined when empty) and a notice per dropped field. */
export function readIdentity(input: unknown, notices: string[]): Identity | undefined {
  if (input === undefined) return undefined
  if (!isPlainObject(input)) { notices.push('dropped "identity": not an object'); return undefined }
  const out: Identity = {}
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const firstName = text(input.firstName, MAX_NAME), lastName = text(input.lastName, MAX_NAME), guild = text(input.guild, MAX_GUILD)
  if (firstName) out.firstName = firstName
  if (lastName) out.lastName = lastName
  if (input.titleId !== undefined) {
    if (isId(input.titleId)) out.titleId = input.titleId
    else notices.push(`dropped title ${JSON.stringify(input.titleId)}: not a title ID`)
  }
  if (guild) out.guild = guild
  if (input.level !== undefined) {
    if (Number.isInteger(input.level) && (input.level as number) >= 1 && (input.level as number) <= MAX_LEVEL) out.level = input.level as number
    else notices.push(`dropped level ${JSON.stringify(input.level)}: not 1 to ${MAX_LEVEL}`)
  }
  if (input.classId !== undefined) {
    if (isId(input.classId)) out.classId = input.classId
    else notices.push(`dropped class ${JSON.stringify(input.classId)}: not a class ID`)
  }
  if (input.pvp !== undefined) {
    if (typeof input.pvp === 'boolean') { if (input.pvp) out.pvp = true }
    else notices.push(`dropped pvp ${JSON.stringify(input.pvp)}: not true or false`)
  }
  return Object.keys(out).length ? out : undefined
}

function readForm(input: Record<string, unknown>, notices: string[], where: string): Pick<Look, 'form' | 'formChoice'> {
  const out: Pick<Look, 'form' | 'formChoice'> = {}
  if (FORMS.includes(input.form as Form)) out.form = input.form as Form
  else if (input.form !== undefined) notices.push(`dropped form ${JSON.stringify(input.form)}${where}: not ${FORMS.slice(0, -1).join(', ')} or ${FORMS.at(-1)}`)
  if (out.form && input.formChoice !== undefined) {
    if (isId(input.formChoice)) out.formChoice = input.formChoice
    else notices.push(`dropped form color ${JSON.stringify(input.formChoice)}${where}: not a choice ID`)
  }
  return out
}

function readMount(input: Record<string, unknown>, form: Form | undefined, notices: string[], where: string): Pick<Look, 'mount'> {
  if (input.mount === undefined) return {}
  if (!isId(input.mount)) { notices.push(`dropped mount ${JSON.stringify(input.mount)}${where}: not a Mount ID`); return {} }
  // In game, shapeshifting dismounts.
  if (form) { notices.push(`dropped mount ${input.mount}${where}: a druid form cannot ride`); return {} }
  return { mount: input.mount }
}

function readCustom(input: unknown, notices: string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, val] of Object.entries(isPlainObject(input) ? input : {})) {
    if (isIdKey(k) && isId(val)) out[k] = val
    else notices.push(`dropped customization ${k}: ${JSON.stringify(val)} (not an option ID and choice ID)`)
  }
  return out
}

function readItems(input: unknown, notices: string[]): Partial<Record<SlotName, number>> {
  const out: Partial<Record<SlotName, number>> = {}
  for (const [slot, id] of Object.entries(isPlainObject(input) ? input : {})) {
    if (!isSlotName(slot)) notices.push(`dropped item in unknown slot "${slot}"`)
    else if (!isId(id)) notices.push(`dropped ${slot}: ${JSON.stringify(id)} is not an item ID`)
    else out[slot] = id
  }
  return out
}

function readHide(input: unknown, notices: string[]): SlotName[] {
  const out: SlotName[] = []
  for (const slot of Array.isArray(input) ? input : []) {
    if (typeof slot !== 'string' || !isSlotName(slot)) notices.push(`dropped hidden slot "${String(slot)}"`)
    else if (!out.includes(slot)) out.push(slot)
  }
  return out
}

type Json = Record<string, unknown>

/**
 * Canonical form: sorted keys at every level, empty or default optional fields left out, and
 * customizations equal to the defaults left out. The same look always gives the same JSON.
 * @param defaults  default choice per option ID, from defaultsFrom(baseLook)
 */
export function canonicalLook(look: Look, { defaults = {} }: { defaults?: Record<string, number> } = {}): Json {
  const out: Json = { build: look.build, game: look.game, models: look.models, race: look.race, sex: look.sex, v: look.v }
  const custom = sortKeys(Object.fromEntries(Object.entries(look.custom ?? {}).filter(([k, v]) => defaults[k] !== v)))
  const items = sortKeys(look.items ?? {})
  const hide = [...new Set(look.hide ?? [])].sort()
  if (look.cam?.view && look.cam.view !== 'front') out.cam = { view: look.cam.view }
  if (look.anim && look.anim !== 'Stand') out.anim = look.anim
  if (look.spell?.length) out.spell = look.spell.length === 1 ? look.spell[0] : [...look.spell]
  if (look.spell?.length && look.spellForm) out.spellForm = look.spellForm
  if (look.spell?.length && look.spellTwoHand) out.spellTwoHand = true
  // A form has no customizations; its outfit stays, since side-by-side characters may wear it.
  if (Object.keys(custom).length && !look.form) out.custom = custom
  if (look.form) out.form = look.form
  if (look.form && look.formChoice) out.formChoice = look.formChoice
  if (look.mount && !look.form) out.mount = look.mount
  if (hide.length) out.hide = hide
  if (Object.keys(items).length) out.items = items
  if (look.identity && Object.keys(look.identity).length) out.identity = sortKeys({ ...look.identity })
  if (look.sheathed) out.sheathed = true
  if (look.sheatheOnBack) out.sheatheOnBack = true
  // Order matters here (it is the order on screen), so the list is not sorted.
  if (look.compare?.length) out.compare = look.compare.map((c) => {
    // HD is what a reader assumes, so it is left out: links stay short with six characters (look.test.ts).
    const e: Json = { race: c.race, sex: c.sex }
    if (c.models !== 'hd') e.models = c.models
    if (c.label) e.label = c.label
    if (c.form) {
      // A form wears nothing and has no customizations or weapons to sheathe.
      e.form = c.form
      if (c.formChoice) e.formChoice = c.formChoice
    } else {
      // An own outfit is kept even when empty: it means "wears nothing", not "wears the main outfit".
      if (c.items) e.items = sortKeys(c.items)
      if (c.hide?.length) e.hide = [...new Set(c.hide)].sort()
      if (c.custom && Object.keys(c.custom).length) e.custom = sortKeys(c.custom)
    }
    if (c.mount && !c.form) e.mount = c.mount
    if (c.identity && Object.keys(c.identity).length) e.identity = sortKeys({ ...c.identity })
    if (c.anim) e.anim = c.anim
    // One field, not the main look's two flags: six characters' worth keeps links short (look.test.ts).
    if (!c.form && (c.items || c.anim) && c.sheathed) e.sheathe = c.sheatheOnBack ? 'back' : 'hip'
    return sortKeys(e)
  })
  return sortKeys(out)
}

export function canonicalJSON(look: Look, opts?: { defaults?: Record<string, number> }): string {
  return JSON.stringify(canonicalLook(look, opts))
}

const CARD = ['race', 'sex', 'form', 'identity'] as const

function base64url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0))
}

/** The #look= value: "2.", the card, then the rest of the canonical look compressed. */
export function encodeLook(look: Look, opts?: { defaults?: Record<string, number> }): string {
  const rest = canonicalLook(look, opts)
  const card: Json = {}
  for (const key of CARD) if (key in rest) { card[key] = rest[key]; delete rest[key] }
  const utf8 = (j: Json) => new TextEncoder().encode(JSON.stringify(j))
  return `2.${base64url(utf8(card))}.${base64url(deflateSync(utf8(rest), { level: 9 }))}`
}

/** Inverse of encodeLook, then normalizeLook; also reads links from before compression. Never throws. Accepts a percent-encoded value. */
export function decodeLook(text: string, opts?: { characters?: KnownCharacters }): LookResult {
  let parsed: unknown
  try {
    const value = decodeURIComponent(text)
    const parse = (bytes: Uint8Array) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (value.startsWith('2.')) {
      const [, card, rest, extra] = value.split('.')
      if (!card || !rest || extra !== undefined) throw new Error('a compressed look has a card and a body')
      parsed = { ...parse(inflateSync(fromBase64url(rest))), ...parse(fromBase64url(card)) }
    } else {
      parsed = parse(fromBase64url(value))
    }
  } catch (e) {
    return { look: null, notices: [`could not read the look link: ${(e as Error).message}`] }
  }
  return normalizeLook(parsed, opts)
}

/** The look in a URL fragment ("#look=..."), or null when there is none. */
export function lookFromFragment(hash: string | null | undefined, opts?: { characters?: KnownCharacters }): LookResult | null {
  const m = /(?:^#|&)look=([^&]*)/.exec(hash ?? '')
  return m ? decodeLook(m[1], opts) : null
}

/**
 * A share link whose preview shows the look: the site's origin + /l/<look>. Chat apps never see a fragment,
 * so the look goes in the path, where the CDN's preview function reads it (infra/functions/look-preview.js).
 */
export function previewUrl(appUrl: string, look: Look, opts?: { defaults?: Record<string, number> }): string {
  return `${new URL(appUrl).origin}/l/${encodeLook(look, opts)}`
}

/** The look in the page's address: the #look= fragment, else a /l/<look> path; null with neither. */
export function lookFromLocation(loc: { hash: string; pathname: string }, opts?: { characters?: KnownCharacters }): LookResult | null {
  const fromHash = lookFromFragment(loc.hash, opts)
  if (fromHash) return fromHash
  const m = /^\/l\/([A-Za-z0-9_.-]+)\/?$/.exec(loc.pathname)
  return m ? decodeLook(m[1], opts) : null
}

/** App URL (no query, no fragment) + #look=... */
export function shareUrl(appUrl: string, look: Look, opts?: { defaults?: Record<string, number> }): string {
  return `${appUrl.split(/[?#]/)[0]}#look=${encodeLook(look, opts)}`
}

/** Default choice per option ID from a base look. */
export function defaultsFrom(baseLook: { choices?: { optionId: number; choiceId: number | null }[] } | null | undefined): Record<string, number> {
  return Object.fromEntries((baseLook?.choices ?? []).filter((c) => isId(c.choiceId)).map((c) => [String(c.optionId), c.choiceId as number]))
}

/** Selectable choice IDs per option ID from a base look. */
export function choicesFrom(baseLook: { options?: { optionId: number; choices: { choiceId: number }[] }[] } | null | undefined): Record<string, number[]> {
  return Object.fromEntries((baseLook?.options ?? []).map((o) => [String(o.optionId), o.choices.map((c) => c.choiceId)]))
}

/**
 * Checks a normalized look against the loaded game data and drops what cannot be shown.
 * @param data.build  the build of the loaded data
 * @param data.defaults  from defaultsFrom()
 * @param data.choices  from choicesFrom(); when given, a choice not listed for its option is dropped
 * @param data.resolvedById  resolved item data; a missing entry means the item has no data for this character
 * @returns a new look plus notices
 */
export function checkAgainstData(look: Look, { build, defaults, choices, resolvedById }: {
  build?: string; defaults?: Record<string, number>; choices?: Record<string, number[]>; resolvedById?: Map<number, ResolvedItem | null>
} = {}): { look: Look; notices: string[] } {
  const notices: string[] = []
  const out: Look = { ...look, custom: { ...look.custom }, items: { ...look.items }, hide: [...look.hide], cam: { ...look.cam }, compare: look.compare.map((c) => ({ ...c })) }
  if (build && look.build !== build) notices.push(`look was made on build ${look.build || '(unknown)'}; showing it with data from build ${build}`)
  if (defaults) for (const [opt, choice] of Object.entries(out.custom)) {
    if (!(opt in defaults)) { notices.push(`dropped customization option ${opt}: not an option for this character (${look.models})`); delete out.custom[opt] }
    else if (defaults[opt] === choice) delete out.custom[opt]
    else if (choices?.[opt] && !choices[opt].includes(choice)) {
      notices.push(`dropped customization ${opt}=${choice}: not a choice for this character (${look.models})`)
      delete out.custom[opt]
    }
  }
  if (resolvedById) for (const [slot, id] of Object.entries(out.items) as [SlotName, number][]) {
    const r = resolvedById.get(id)
    if (!r || r.error) { notices.push(`dropped ${slot} item ${id}: no item data${r?.error ? ` (${r.error})` : ''}`); delete out.items[slot] }
    else if (!slotsForInventoryType(r.inventoryType).includes(slot)) {
      notices.push(`dropped ${slot} item ${id}: inventory type ${r.inventoryType} does not go in that slot`)
      delete out.items[slot]
    }
  }
  // As in the game, the off hand stays empty while the main hand holds a two-hander (inventory type 17).
  const main = out.items.mainhand !== undefined ? resolvedById?.get(out.items.mainhand) : undefined
  if (main?.inventoryType === 17 && out.items.offhand !== undefined) {
    notices.push(`off hand item ${out.items.offhand} not shown: the main hand holds a two-handed weapon`)
    delete out.items.offhand
  }
  return { look: out, notices }
}

/** The dress.ts state for a look: { character, items: { slotId: itemId } }, hidden slots left out. */
export function dressStateFor(look: Pick<Look, 'race' | 'sex' | 'models' | 'items' | 'hide' | 'sheathed' | 'sheatheOnBack'>): DressState {
  const items: Record<number, number> = {}
  for (const [slot, id] of Object.entries(look.items) as [SlotName, number][]) {
    if (look.hide.includes(slot)) continue
    items[SLOT_NAMES[slot]] = id
    if (SLOT_NAMES[slot] === SHOULDER_SLOT_L) items[SHOULDER_SLOT_R] = id
  }
  return { character: `${look.race}-${look.sex}-${look.models}`, items, ...(look.sheathed ? { sheathed: true } : {}), ...(look.sheatheOnBack ? { sheatheOnBack: true } : {}) }
}

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x)
}
function sortKeys<T extends object>(o: T): T {
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, (o as Record<string, unknown>)[k]])) as T
}
