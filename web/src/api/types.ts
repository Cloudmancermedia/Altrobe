// Types for the local server's API (/api/v1) and its converted assets (/assets/{build}/...).
//
// Base looks and resolved items keep the shape of the tools/looks and tools/resolve output.

export type ModelSet = 'hd' | 'sd'
export type Sex = 0 | 1

export interface ApiErrorBody {
  error: { code: string; message: string }
}

// GET /api/v1/status
export interface InstallProduct {
  product: string
  build: string
  buildName?: string
  /** The server's guess, from the build name, that this product is Forever. */
  isForever?: boolean
}
export interface Install {
  path: string
  products: InstallProduct[]
}
export interface Status {
  version: string
  installs: Install[]
  /** null until an install is selected; data endpoints answer 409 "no_install" until then. */
  active: {
    path: string
    product: string
    build: string
    /** Converter version; asset URLs carry it as ?v= (see client.ts). */
    assetVersion?: number
  } | null
  cacheFolder: string
}

// POST /api/v1/install
export interface InstallRequest {
  path?: string
  product: string
}

// GET /api/v1/characters
export interface CharacterClass {
  classId: number
  name: string
}
export interface CharacterSex {
  sex: Sex
  hd: boolean
  sd: boolean
}
export interface CharacterRace {
  race: number
  name: string
  classes: CharacterClass[]
  sexes: CharacterSex[]
  /** From ChrRaces.Alliance. */
  faction?: 'alliance' | 'horde' | 'neutral'
}
export interface CharactersResponse {
  build: string
  races: CharacterRace[]
}

// GET /api/v1/characters/{race}/{sex}?models=hd|sd
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export interface Section extends Rect {
  sectionType: number
}
export interface TextureLayer {
  textureType: number
  layer: number
  blendMode: number
  target?: number
  section: Section
  fileDataId: number
  choiceId?: number
  optionId?: number
  materialResourcesId?: number
  /** On a choice's layers in `options`: the layer applies only while this other choice is active. */
  relatedChoiceId?: number
  // Set on item layers added by dress().
  itemId?: number
  slot?: number
}
export interface SectionLayer {
  sectionType: number
  textureType: number
  blendMode: number
  fromLayer?: number
}
export interface LookTexture {
  textureType: number
  width: number
  height: number
}
/** The default choice for one customization option. */
export interface LookChoice {
  optionId: number
  option: string
  optionFlags?: number
  choiceId: number | null
  choice: string
  orderIndex?: number
  eligibleChoices?: number
  totalChoices?: number
}
export interface AnimationInfo {
  id: number
  name: string
}
export interface CustomizationChoice {
  choiceId: number
  name: string
  swatch?: string
  /** Geosets this choice shows, after the option's own geosets are turned off. */
  geosets?: number[]
  /** Texture layers this choice paints. */
  layers?: TextureLayer[]
}
/** Every choice a fresh character can pick for one option. */
export interface CustomizationOption {
  optionId: number
  name: string
  /** ChrCustomizationOption.Flags. */
  flags?: number
  defaultChoiceId: number | null
  /** Every geoset any choice of this option names. */
  geosets?: number[]
  choices: CustomizationChoice[]
}
// GET /api/v1/forms, and forms.json in a bundle: druid forms per race. Textures fill the form model's
// creature skin slots (M2 texture types 11 to 13) in order; 0 leaves a slot empty.
export interface FormChoice {
  choiceId: number
  name: string
  modelFileDataId: number
  textures: number[]
  /** The original model, offered beside the newer one under a color name it also uses. */
  classic: boolean
}
export interface FormLook {
  form: string
  race: number
  defaultChoiceId: number
  choices: FormChoice[]
}
export interface FormsResponse {
  build: string
  forms: FormLook[]
  /** Each form model's animations, by model FileDataID. */
  animations: Record<string, AnimationInfo[]>
}

// GET /api/v1/mounts, and mounts.json in a bundle: every mount, which any character can ride. Textures
// fill the mount model's creature skin slots (M2 texture types 11 to 13) in order; 0 leaves a slot empty.
export interface MountChoice {
  /** The game's Mount ID, which a look stores. */
  mountId: number
  name: string
  modelFileDataId: number
  textures: number[]
  /** The size the game draws the mount at (the creature display's scale times its model's). */
  scale: number
  /** Which of its rider's BaseLook.mountScaleOther values scales it. Absent in older bundles: 0. */
  mountScaleOtherIndex?: number
  /** Classic Era doesn't have the spell it comes from. Absent when false. */
  newInForever?: boolean
  /** Its model can't be read from this build: unreleased models ship encrypted. Absent when false. */
  locked?: boolean
}
export interface MountsResponse {
  build: string
  mounts: MountChoice[]
  /** Each mount model's animations, by model FileDataID. */
  animations: Record<string, AnimationInfo[]>
}

export interface BaseLook {
  name?: string
  /** Set for a druid form (formCharacter), which has no body, layout or gear. */
  form?: string
  /** Set for a mount (mountCharacter), which, like a form, has no body, layout or gear. */
  mountId?: number
  character?: string
  build: string
  models: ModelSet
  race: number
  sex: number
  classId?: number
  chrModelId: number
  modelFileDataId: number
  textureLayoutId: number
  /** How much this body scales a mount it rides, picked by MountChoice.mountScaleOtherIndex. Absent in older bundles. */
  mountScaleOther?: number[]
  layout?: { ID: number; Width: number; Height: number }
  choices: LookChoice[]
  geosets: number[]
  /** Every geoset in the body mesh. */
  meshGeosets?: number[]
  /** Animations the body model has, by animation ID. */
  animations?: AnimationInfo[]
  geosetsFromChoices?: { optionId: number; choiceId: number; geosets: number[] }[]
  textures: LookTexture[]
  layers: TextureLayer[]
  sections: Section[]
  sectionLayers: SectionLayer[]
  notes?: string[]
  options?: CustomizationOption[]
}

// GET /api/v1/items/search
export interface ItemSearchResult {
  itemId: number
  name: string
  /** Look slot name (look.ts SLOT_NAMES), from the item's inventory type. */
  slot: string
  /** ItemSparse.InventoryType (13 one-hand, 14 shield, 17 two-hand, ...). */
  inventoryType?: number
  /** ItemSparse.OverallQualityID: 0 poor ... 5 legendary, 6 artifact, 7 heirloom. */
  quality: number
  iconFileDataId: number
  /** A developer or NPC item, going by its name. Listed after the others. */
  internal?: boolean
  /** The build has a model but no name, quality or level for it; `name` is made up from its set and slot. */
  unnamed?: boolean
  /** Added by Forever: an ID above Classic Era's highest, named, not a dev item or a cosmetic copy (ItemCatalog). */
  newInForever?: boolean
}
export interface SetPiece {
  slot: string
  itemId: number
  name: string
  quality: number
  iconFileDataId: number
  unnamed?: boolean
}
/** One heading of notable sets (/sets/notable): "PvP (rare)", "PvP (epic)", "Tier 0" ... "Tier 3", "New in Forever". */
export interface SetGroup { group: string; sets: ItemSetResult[] }
/** One heading of the Weapons tab (/weapons/popular): "Popular" with no class, else "Two-hand", "One-hand", "Off hand", "Ranged", "New in Forever". */
export interface WeaponGroup { group: string; items: ItemSearchResult[] }

export type ClassSource = 'name' | 'curated' | 'armor'

export interface ItemSetResult {
  setId: number
  name: string
  internal: boolean
  /** Every piece is unnamed in this build (see ItemSearchResult.unnamed). */
  unnamed?: boolean
  /** Best piece quality, or the tier's for an unnamed tier set; null when unknown. */
  quality?: number | null
  /** Added by Forever: on Forever's set list, or every piece unnamed with mostly new looks (SetCatalog). */
  newInForever?: boolean
  /** A new-in-Forever set's armor type: cloth, leather, mail or plate; null without an armor piece. */
  armor?: string | null
  /** Where a new-in-Forever set's class came from: its name, the curated list, or its armor type. */
  classSource?: ClassSource | null
  /** Pieces that can be shown, each with the look slot it goes in. */
  pieces: SetPiece[]
  /** Pieces left out: not worn, no visual, or their slot is taken. */
  skipped: { itemId: number; reason: string }[]
}
export interface ItemSearchQuery {
  q?: string
  slot?: string
  quality?: number
  limit?: number
  offset?: number
  /** 1 also lists items with no name; without it an exact ID still finds them. */
  unnamed?: 1
  /** 1 keeps only items Forever added. */
  newInForever?: 1
}

// GET /api/v1/items/{itemId}/resolved
export interface ItemFile {
  fileDataId: number
  match?: string
  /** Shoulders: 0 left, 1 right. -1 or absent otherwise. */
  position?: number
}
export interface ItemModelSlot {
  slot: number
  modelResourcesId?: number
  models: ItemFile[]
  textures: ItemFile[]
}
export interface ItemBodyTexture {
  section: number
  textures: ItemFile[]
}
export interface ResolvedItem {
  itemId: number
  name: string
  inventoryType: number
  itemAppearanceId?: number
  itemDisplayInfoId?: number
  geosetGroup: number[]
  attachmentGeosetGroup?: number[]
  helmHideGeosetGroups: number[]
  /** The same groups, each with the option flags that keep it (HelmHide in ItemResolver). */
  helmHides?: { group: number; keepWithOptionFlags: number }[]
  models: ItemModelSlot[]
  bodyTextures: ItemBodyTexture[]
  /** Effect models (weapon glows) for the item's own model, at its attachment points 0-4 (ItemVisuals). */
  effects?: ItemEffect[]
  /** Item.SheatheType: where the weapon goes when sheathed (dress.ts SHEATH). */
  sheatheType?: number
  /** Item.SubclassID: bow, gun, ... */
  itemSubclass?: number
  error?: string
}
export interface ItemEffect {
  attachmentId: number
  modelFileDataId: number
}

// GET /assets/{build}/models/{fdid}.json  (converter metadata next to the .glb)
export interface ModelTextureRef {
  textureIndex: number
  type: number
  fileDataId: number | null
}
export interface ModelTextureUnit {
  blendMode?: number
  materialFlags?: number
  textures: ModelTextureRef[]
  /** Into colorTracks.colors; -1 is none. Converter version 5 and later. */
  colorIndex?: number
  /** Into colorTracks.textureWeightCombos. Converter version 5 and later. */
  textureWeightComboIndex?: number
}
export interface ModelGeoset {
  submeshIndex: number
  geosetId: number
  textureUnits?: ModelTextureUnit[]
}
export interface ModelAnimation {
  name?: string
  id?: number
  variation?: number
  globalSequence?: number
  durationMs: number
}
export interface ModelBone {
  index: number
  /** glTF node name, bone_<index>. */
  node: string
  parent: number
  /** M2 bone flags (https://wowdev.wiki/M2#Bones). */
  flags: number
}
export interface ModelMeta {
  fileDataId: number
  textures: { index: number; type: number; flags: number; fileDataId: number | null }[]
  geosets: ModelGeoset[]
  animations?: ModelAnimation[]
  bones?: ModelBone[]
  /** Converter version 2 and later. */
  particles?: ParticleEmitterMeta[]
  ribbons?: RibbonEmitterMeta[]
  /** Converter version 5 and later: tracks that tint and fade texture units. */
  colorTracks?: ColorTracks
}

/** M2 colours (rgb 0 to 1, alpha 0 to 1) and texture weights (0 to 1); a texture unit's opacity is its colour's alpha times its weight. */
export interface ColorTracks {
  colors?: { rgb: ParticleTrack | null; alpha: ParticleTrack | null }[]
  textureWeights?: (ParticleTrack | null)[]
  textureWeightCombos?: number[]
}

/** An M2Track sampled for Stand or a global sequence: keys are [timeMs, ...value]. */
export interface ParticleTrack { durationMs: number; interpolation: number; globalSequence?: number | null; keys: number[][] }
/** A value over a particle's life: times are fractions of the life (0 to 1). */
export interface ParticleCurve { times: number[]; values: (number | number[])[] }

/** One M2 particle emitter, in glTF axes except the generator angles (see viewer/particles.ts). */
export interface ParticleEmitterMeta {
  index: number
  flags: number
  bone: number
  boneNode: string | null
  offsetGltf: number[]
  textureIndex: number
  textureFileDataId: number | null
  blendMode: number
  emitterType: number
  rows: number
  columns: number
  tracks: Partial<Record<'emissionSpeed' | 'speedVariation' | 'verticalRange' | 'horizontalRange' | 'gravity' | 'lifespan'
    | 'emissionRate' | 'areaX' | 'areaY' | 'zSource', ParticleTrack>>
  lifespanVariation: number
  emissionRateVariation: number
  color?: ParticleCurve | null
  alpha?: ParticleCurve | null
  scale?: ParticleCurve | null
  scaleVariation: number[]
  headCell?: ParticleCurve | null
  tailCell?: ParticleCurve | null
  /** Seconds of travel a tail spans. */
  tailLength?: number
  /** Twinkle: steps a second, share of the time shown (0-1), and size multiplier bounds. */
  twinkleSpeed?: number
  twinklePercent?: number
  twinkleScale?: number[]
  drag: number
  /** Radians, and radians a second. */
  baseSpin?: number
  baseSpinVariation?: number
  spin?: number
  spinVariation?: number
  /** Flag 0x10000000: three textures, the second and third scaled and scrolling (M2Particles.cs). */
  multiTexture?: ParticleMultiTexture | null
  /** The model's EXP2 record for this emitter, when it has one. */
  exp2?: ParticleExp2 | null
}

export interface ParticleMultiTexture {
  textureFileDataIds: (number | null)[]
  /** UV scale of the second and third textures. */
  scale: number[]
  /** Scroll speed in UV units a second, per texture: mid plus up to range either way. */
  scrollMid: number[][]
  scrollRange: number[][]
}

export interface ParticleExp2 {
  /** Replaces the zSource track. */
  zSource: number
  colorMult: number
  alphaMult: number
  /** Over the particle's life: fragments less opaque than this are not drawn. */
  alphaCutoff?: ParticleCurve | null
}

/** An M2 ribbon emitter: a trail laid behind a bone (M2Ribbons.cs). Tracks are keyed in milliseconds. */
export interface RibbonEmitterMeta {
  index: number
  bone: number
  boneNode: string | null
  offsetGltf: number[]
  textureIndex: number | null
  textureFileDataId: number | null
  blendMode: number
  materialFlags: number
  edgesPerSecond: number
  /** Seconds an edge lasts, which sets the trail's length. */
  edgeLifetime: number
  /** Moves old edges along the world's up axis; positive rises. */
  gravity: number
  rows: number
  columns: number
  tracks: Partial<Record<'color' | 'alpha' | 'heightAbove' | 'heightBelow' | 'texSlot' | 'visibility', ParticleTrack>>
}

// Prompt box (/api/v1/assistant). The key itself never comes back, only a masked form.
export type AssistantProvider = 'anthropic' | 'openai-compatible' | 'claude-code'
export interface AssistantSettingsView {
  provider: AssistantProvider | null
  baseUrl: string | null
  model: string | null
  hasKey: boolean
  maskedKey: string | null
  keyFromEnvironment: boolean
}
export interface AssistantSettingsInput { provider: AssistantProvider; baseUrl?: string; model: string; apiKey?: string }
export interface AssistantTestResult { ok: boolean; model: string | null; reply?: string; message?: string }
export interface AssistantTurn { role: 'user' | 'assistant'; text: string }
export type AssistantEvent =
  | { type: 'step'; tool: string; arguments: Record<string, unknown> | null }
  | { type: 'reply'; text: string }
  /** plan: the tokens count against the player's Claude plan, not a key. */
  | { type: 'usage'; inputTokens: number; outputTokens: number; plan?: boolean }
  | { type: 'done' }
  | { type: 'error'; message: string }

// GET /titles: CharTitles, "%s" where the name goes; female is the female wording (often the same).
export interface TitleInfo {
  titleId: number
  male: string
  female: string
  /** The faction that can hold it (PvP ranks); absent when either can. */
  faction?: 'alliance' | 'horde' | null
}
// GET /names: NameGen per race ID, the game's random-name lists. Last names are shared by both sexes.
export interface RaceNames {
  male: string[]
  female: string[]
  last: string[]
}

/** A model a spell's kit hangs on a body attachment (-1: the character's feet), scaled, offset and turned. */
export interface SpellModel { fileDataId: number; attachment: number; scale: number; offset: number[]; rotation: number[] }
/** One visual event: from event `start` to `end` on `target` (1 caster, 2 target), an animation and models. */
export interface SpellKit { kit: number; start: number; end: number; target: number; anim: number | null; models: SpellModel[] }
export interface SpellMissile { fileDataId: number; from: number; to: number; speed: number; launchDelay: number; minDuration: number; motionId: number; decayMs: number }
/** The spell a channel fires every `periodMs` (Arcane Missiles' Arcane Missile), with its own kits and missile. */
export interface SpellTrigger { spellId: number; periodMs: number; kits: SpellKit[]; missile: SpellMissile | null }
/**
 * A class ability from /spells or spells.json (SpellCatalog): all ranks share its visual. `tree` is its
 * skill line (Fire, Feral Combat). `ranged` shots fire the worn bow or gun. `forms` are the druid forms it
 * is cast in, `needsForm` when it can't be cast without one, `shiftsTo` the form a shapeshift turns into.
 * `triggered`: for a channel, the spell it fires each tick; absent from bundles baked before it. `onSelf`: it
 * lands on the caster (no effect reaches an enemy); absent from bundles baked before it.
 */
export interface SpellInfo {
  spellId: number; name: string; classId: number; tree: string; ranks: number[]; castMs: number; durationMs: number
  ranged: boolean; forms: string[]; needsForm: boolean; shiftsTo: string | null
  kits: SpellKit[]; missile: SpellMissile | null; triggered?: SpellTrigger | null; onSelf?: boolean
}
