// A mount as the viewer draws it: its creature model and skins, with no body layout or gear. The
// rider sits on the mount's attachment 0 (ride.ts).
import type { AnimationInfo, BaseLook, MountChoice, MountsResponse } from '../api/types'
import { mountLabel } from '../labels'
import type { Dressed } from './dress'
import type { CharacterSpec } from './prepare'

// The creature skin slots a mount's textures fill, in order (M2 texture types 11 to 13).
const SKIN_SLOTS = [11, 12, 13]

/** The mount's base look, dressing and display scale, or null when the build has no such mount. */
/** @param riderScales  the rider body's BaseLook.mountScaleOther: how much it scales a mount under it (Tauren are bigger) */
export function mountCharacter(
  mounts: MountsResponse, mountId: number, spec: Pick<CharacterSpec, 'race' | 'sex' | 'models'>, riderScales: number[] = [],
): { baseLook: BaseLook; dressed: Dressed; scale: number } | null {
  const mount = mounts.mounts.find((m) => m.mountId === mountId)
  if (!mount || mount.locked) return null
  const replaceableTextures: Record<number, number> = {}
  mount.textures.forEach((t, i) => { if (t > 0 && SKIN_SLOTS[i]) replaceableTextures[SKIN_SLOTS[i]] = t })
  return {
    baseLook: {
      mountId, build: mounts.build, models: spec.models, race: spec.race, sex: spec.sex,
      chrModelId: 0, modelFileDataId: mount.modelFileDataId, textureLayoutId: 0,
      choices: [], geosets: [], textures: [], layers: [], sections: [], sectionLayers: [],
      animations: mounts.animations[mount.modelFileDataId] ?? [],
    },
    dressed: { layers: [], geosets: [], geosetChanges: [], replaceableTextures, attachments: [], notes: [] },
    scale: mount.scale * (riderScales[mount.mountScaleOtherIndex ?? 0] ?? 1),
  }
}

/** Why mountCharacter() gave nothing for `mountId`: a mount the build doesn't have, or a locked model. */
export function mountNotice(mounts: MountsResponse, mountId: number): string {
  const mount = mounts.mounts.find((m) => m.mountId === mountId)
  return mount?.locked
    ? `the ${mount.name} model is locked in this build (unreleased); showing the character on foot`
    : `mount ${mountId} is not in this build; showing the character on foot`
}

/**
 * The mount the AI names, by Mount ID or by name: an exact name in any case, else the one name holding
 * every word. Otherwise an error the model can act on: the matches to choose from, or every mount.
 */
export function findMount(mounts: MountChoice[], query: string | number): { mount: MountChoice } | { error: string } {
  const text = String(query).trim()
  const found = (mount: MountChoice) => mount.locked
    ? { error: `the ${mount.name} model is locked in this build (unreleased), so it cannot be shown yet` }
    : { mount }
  if (/^\d+$/.test(text)) {
    const mount = mounts.find((m) => m.mountId === Number(text))
    return mount ? found(mount) : { error: `no mount ${text} in this build` }
  }
  const lower = text.toLowerCase()
  const words = lower.split(/\s+/).filter(Boolean)
  const exact = mounts.filter((m) => m.name.toLowerCase() === lower)
  const matches = exact.length ? exact : mounts.filter((m) => words.length && words.every((w) => m.name.toLowerCase().includes(w)))
  if (matches.length === 1) return found(matches[0])
  const names = (list: MountChoice[]) => list.map((m) => mountLabel(m, mounts)).join(', ')
  if (matches.length > 1) {
    const ids = new Set(matches.map((m) => m.name)).size < matches.length
    return { error: `more than one mount matches "${text}": ${names(matches)}. Pass the full name${ids ? ' or the Mount ID' : ''}.` }
  }
  return { error: `no mount matches "${text}". Mounts: ${names(mounts.filter((m) => !m.locked))}.` }
}

const named = (list: AnimationInfo[], name: string) => list.find((a) => a.name.toLowerCase() === name.toLowerCase())

// The jump's parts, which the Animation list leaves out: Jump plays them all (rideAnimations).
const JUMP_PARTS = new Set(['jumpstart', 'jumpend', 'jumplandrun'])

/** A mount's animations as the Animation list offers them. */
export function ridingChoices(list: AnimationInfo[]): AnimationInfo[] {
  return list.filter((a) => !JUMP_PARTS.has(a.name.toLowerCase()))
}

/** Movements a character plays on foot and on a mount alike, so getting on or off keeps them. */
export const SHARED_MOVES = new Set(['Stand', 'Walk', 'Run', 'Walkbackwards', 'ShuffleLeft', 'ShuffleRight', 'Sprint', 'Jump'])

/**
 * The animation IDs a mounted character plays: the rider holds the Mount pose while the mount plays the
 * chosen animation (it stands when none is chosen), except MountSpecial, the rear-up, which both play.
 * Jump is a running jump, its parts in turn: run, take off, in the air, land into the run (or land);
 * `airborne` is the in-air part's place in that list, for ride() to lift.
 * An empty mount list means Stand.
 */
export function rideAnimations(anim: string | undefined, rider: AnimationInfo[], mount: AnimationInfo[]): { rider?: number; mount: number[]; airborne?: number; notices: string[] } {
  const notices: string[] = []
  const special = anim?.toLowerCase() === 'mountspecial'
  const pose = (special && named(rider, 'MountSpecial')) || named(rider, 'Mount')
  if (!pose) notices.push('the rider has no Mount animation; it stands')
  const played = anim ? named(mount, anim) : undefined
  if (anim && !played) notices.push(`the mount has no ${anim} animation; it stands`)
  const ids = !played ? []
    : played.name.toLowerCase() === 'jump'
      ? [named(mount, 'Run'), named(mount, 'JumpStart'), played, named(mount, 'JumpLandRun') ?? named(mount, 'JumpEnd')].filter((a) => !!a).map((a) => a.id)
      : [played.id]
  const airborne = played && played.name.toLowerCase() === 'jump' ? ids.indexOf(played.id) : -1
  return { rider: pose?.id, mount: ids, ...(airborne >= 0 ? { airborne } : {}), notices }
}
