// Fetches what one character needs and works out how to dress it. No three.js here.
import { getBaseLook, getForms, getMounts, getResolvedItem } from '../api/client'
import type { BaseLook, ModelSet, ResolvedItem } from '../api/types'
import { checkAgainstData, choicesFrom, defaultsFrom, dressStateFor, type Form, type Look } from '../look/look'
import { customize } from './customize'
import { dress, type Dressed } from './dress'
import { formCharacter } from './form'
import { mountCharacter, mountNotice } from './mount'

export interface CharacterSpec {
  race: number
  sex: 0 | 1
  models: ModelSet
  /** A druid form (cat, bear, travel, moonkin) in place of the race's body, and its color's choice ID. */
  form?: Form
  formChoice?: number
  /** The Mount ID the character rides. A druid form doesn't ride. */
  mount?: number
}

export interface Prepared {
  /** The base look with the look's customizations applied to its geosets and layers. */
  baseLook: BaseLook
  dressed: Dressed
  resolved: ResolvedItem[]
  notices: string[]
  /** The mount it rides, drawn as its own model and scaled to its display (ride.ts). */
  mount?: { baseLook: BaseLook; dressed: Dressed; scale: number }
}

/**
 * @param look  the outfit and customizations this character wears
 * @param main  true for the main character, whose build is checked against the data
 */
export async function prepareCharacter(spec: CharacterSpec, look: Look, main: boolean): Promise<Prepared> {
  const formNotices: string[] = []
  if (spec.form) {
    const form = formCharacter(await getForms(), spec)
    if (form) return { ...form, resolved: [], notices: [] }
    formNotices.push(`race ${spec.race} has no ${spec.form} form; showing its body`)
  }
  const [baseLook, mount] = await Promise.all([getBaseLook(spec.race, spec.sex, spec.models), spec.mount ? getMounts() : null])
  const mounted = mount && spec.mount ? mountCharacter(mount, spec.mount, spec, baseLook.mountScaleOther) : null
  if (mount && spec.mount && !mounted) formNotices.push(mountNotice(mount, spec.mount))
  const ids = [...new Set(Object.values(look.items))] as number[]
  const resolvedList = await Promise.all(ids.map(async (id) => [id, await getResolvedItem(id, spec.race, spec.sex, spec.models)] as const))
  const resolvedById = new Map(resolvedList)
  const checked = checkAgainstData(
    { ...look, ...spec },
    { build: main ? baseLook.build : undefined, defaults: defaultsFrom(baseLook), choices: choicesFrom(baseLook), resolvedById },
  )
  const custom = customize(baseLook, checked.look.custom)
  const customized = { ...baseLook, geosets: custom.geosets, layers: custom.layers }
  const dressed = dress(customized, dressStateFor(checked.look), resolvedById as Map<number, ResolvedItem>)
  return {
    baseLook: customized,
    dressed,
    resolved: resolvedList.map(([, r]) => r).filter((r): r is ResolvedItem => !!r && !r.error),
    notices: [...formNotices, ...checked.notices, ...custom.notes, ...dressed.notes],
    ...(mounted ? { mount: mounted } : {}),
  }
}
