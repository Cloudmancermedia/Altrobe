// mountCharacter() over hand-written mounts (made-up IDs, not game data).
import { describe, expect, test } from 'vitest'
import type { MountChoice, MountsResponse } from '../api/types'
import { findMount, mountCharacter, mountNotice, rideAnimations, ridingChoices } from './mount'

const mounts: MountsResponse = {
  build: '1.60.1.71139',
  mounts: [
    { mountId: 6, name: 'Brown Horse', modelFileDataId: 7800, textures: [9800, 0, 0], scale: 1 },
    { mountId: 71, name: 'Gray Kodo', modelFileDataId: 7900, textures: [9900, 9901, 0], scale: 0.6 },
    { mountId: 3120, name: 'Black Devilsaur Mount', modelFileDataId: 8000, textures: [0, 0, 0], scale: 1, newInForever: true, locked: true },
  ],
  animations: { 7800: [{ id: 0, name: 'Stand' }, { id: 5, name: 'Run' }] },
}

describe('mountCharacter', () => {
  test('the mount is its model with its textures in the creature skin slots, no gear, and its scale', () => {
    const m = mountCharacter(mounts, 6, { race: 2, sex: 0, models: 'hd' })!
    expect(m.baseLook).toMatchObject({ mountId: 6, race: 2, sex: 0, modelFileDataId: 7800, build: '1.60.1.71139', layers: [], textures: [] })
    expect(m.baseLook.animations).toEqual([{ id: 0, name: 'Stand' }, { id: 5, name: 'Run' }])
    expect(m.dressed).toMatchObject({ layers: [], attachments: [], replaceableTextures: { 11: 9800 } })
    expect(m.scale).toBe(1)
  })

  test('every texture the mount has fills its slot, and the display scale comes along', () => {
    const m = mountCharacter(mounts, 71, { race: 2, sex: 0, models: 'hd' })!
    expect(m.dressed.replaceableTextures).toEqual({ 11: 9900, 12: 9901 })
    expect(m.scale).toBe(0.6)
    expect(m.baseLook.animations).toEqual([])
  })

  test('a bigger rider scales the mount under it by the value its mount picks, and others leave it as is', () => {
    const tauren = [1.3, 1.35]
    expect(mountCharacter(mounts, 71, { race: 6, sex: 0, models: 'hd' }, tauren)!.scale).toBeCloseTo(0.6 * 1.3)
    const picksSecond = { ...mounts, mounts: [{ ...mounts.mounts[0], mountScaleOtherIndex: 1 }] }
    expect(mountCharacter(picksSecond, 6, { race: 6, sex: 0, models: 'hd' }, tauren)!.scale).toBeCloseTo(1.35)
    expect(mountCharacter(mounts, 71, { race: 6, sex: 0, models: 'hd' }, [])!.scale).toBe(0.6)
    expect(mountCharacter(mounts, 71, { race: 6, sex: 0, models: 'hd' })!.scale).toBe(0.6)
  })

  test('a mount the build does not have is none, and a locked one says why', () => {
    expect(mountCharacter(mounts, 999, { race: 2, sex: 0, models: 'hd' })).toBeNull()
    expect(mountNotice(mounts, 999)).toBe('mount 999 is not in this build; showing the character on foot')
    expect(mountCharacter(mounts, 3120, { race: 2, sex: 0, models: 'hd' })).toBeNull()
    expect(mountNotice(mounts, 3120)).toBe('the Black Devilsaur Mount model is locked in this build (unreleased); showing the character on foot')
  })
})

describe('rideAnimations', () => {
  const rider = [{ id: 0, name: 'Stand' }, { id: 91, name: 'Mount' }, { id: 94, name: 'MountSpecial' }, { id: 5, name: 'Run' }]
  const horse = [{ id: 0, name: 'Stand' }, { id: 5, name: 'Run' }, { id: 94, name: 'MountSpecial' }]

  test('the mount plays the chosen animation while the rider holds the Mount pose', () => {
    expect(rideAnimations('Run', rider, horse)).toEqual({ rider: 91, mount: [5], notices: [] })
  })

  test('nothing chosen: the mount stands and the rider sits', () => {
    expect(rideAnimations(undefined, rider, horse)).toEqual({ rider: 91, mount: [], notices: [] })
  })

  test('MountSpecial plays on both', () => {
    expect(rideAnimations('mountspecial', rider, horse)).toEqual({ rider: 94, mount: [94], notices: [] })
  })

  test('an animation the mount lacks leaves it standing, with a notice', () => {
    expect(rideAnimations('EmoteWave', rider, horse)).toEqual({ rider: 91, mount: [], notices: ['the mount has no EmoteWave animation; it stands'] })
  })

  test('Jump is one run, take-off, flight and landing into the run, in turn', () => {
    const jumper = [...horse, { id: 37, name: 'JumpStart' }, { id: 38, name: 'Jump' }, { id: 39, name: 'JumpEnd' }, { id: 187, name: 'JumpLandRun' }]
    expect(rideAnimations('Jump', rider, jumper)).toEqual({ rider: 91, mount: [5, 37, 38, 187], airborne: 2, notices: [] })
    const noLandRun = jumper.filter((a) => a.name !== 'JumpLandRun')
    expect(rideAnimations('Jump', rider, noLandRun).mount).toEqual([5, 37, 38, 39])
    expect(rideAnimations('Jump', rider, [...horse, { id: 38, name: 'Jump' }]).mount).toEqual([5, 38])
  })

  test('a rider without the Mount pose stands on the mount, with a notice', () => {
    expect(rideAnimations('Run', [{ id: 0, name: 'Stand' }], horse)).toEqual({ rider: undefined, mount: [5], notices: ['the rider has no Mount animation; it stands'] })
  })
})

describe('ridingChoices', () => {
  test('the jump\'s parts are left out of the list: Jump plays them all', () => {
    const list = ['Stand', 'Run', 'JumpStart', 'Jump', 'JumpEnd', 'JumpLandRun', 'MountSpecial'].map((name, id) => ({ id, name }))
    expect(ridingChoices(list).map((a) => a.name)).toEqual(['Stand', 'Run', 'Jump', 'MountSpecial'])
  })
})

describe('findMount, for the AI: a mount by name or Mount ID', () => {
  const m = (mountId: number, name: string, locked?: boolean): MountChoice => ({ mountId, name, modelFileDataId: mountId, textures: [], scale: 1, ...(locked ? { locked } : {}) })
  const all = [m(6, 'Brown Horse'), m(71, 'Gray Kodo'), m(101, 'Great White Kodo'), m(43, 'Green Mechanostrider'), m(57, 'Green Mechanostrider'), m(3120, 'Black Devilsaur Mount', true)]

  test('an ID, an exact name in any case, or the one name holding the words', () => {
    expect(findMount(all, 71)).toEqual({ mount: all[1] })
    expect(findMount(all, '71')).toEqual({ mount: all[1] })
    expect(findMount(all, 'gray kodo')).toEqual({ mount: all[1] })
    expect(findMount(all, 'white kodo')).toEqual({ mount: all[2] })
    expect(findMount(all, 'horse')).toEqual({ mount: all[0] })
  })

  test('several matches name them, with IDs where names repeat, for the model to pick one', () => {
    expect(findMount(all, 'kodo')).toEqual({ error: 'more than one mount matches "kodo": Gray Kodo, Great White Kodo. Pass the full name.' })
    expect(findMount(all, 'Green Mechanostrider')).toEqual({ error: 'more than one mount matches "Green Mechanostrider": Green Mechanostrider (mount 43), Green Mechanostrider (mount 57). Pass the full name or the Mount ID.' })
  })

  test('no match lists every mount; a locked one says it cannot be shown yet', () => {
    expect(findMount(all, 'dragon')).toEqual({ error: 'no mount matches "dragon". Mounts: Brown Horse, Gray Kodo, Great White Kodo, Green Mechanostrider (mount 43), Green Mechanostrider (mount 57).' })
    expect(findMount(all, 999)).toEqual({ error: 'no mount 999 in this build' })
    expect(findMount(all, 'devilsaur')).toEqual({ error: 'the Black Devilsaur Mount model is locked in this build (unreleased), so it cannot be shown yet' })
  })
})
