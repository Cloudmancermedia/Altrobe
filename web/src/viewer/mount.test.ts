// mountCharacter() over hand-written mounts (made-up IDs, not game data).
import { describe, expect, test } from 'vitest'
import type { MountsResponse } from '../api/types'
import { mountCharacter, mountNotice, rideAnimations } from './mount'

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
    expect(rideAnimations('Run', rider, horse)).toEqual({ rider: 91, mount: 5, notices: [] })
  })

  test('nothing chosen: the mount stands and the rider sits', () => {
    expect(rideAnimations(undefined, rider, horse)).toEqual({ rider: 91, mount: undefined, notices: [] })
  })

  test('MountSpecial plays on both', () => {
    expect(rideAnimations('mountspecial', rider, horse)).toEqual({ rider: 94, mount: 94, notices: [] })
  })

  test('an animation the mount lacks leaves it standing, with a notice', () => {
    expect(rideAnimations('EmoteWave', rider, horse)).toEqual({ rider: 91, mount: undefined, notices: ['the mount has no EmoteWave animation; it stands'] })
  })

  test('a rider without the Mount pose stands on the mount, with a notice', () => {
    expect(rideAnimations('Run', [{ id: 0, name: 'Stand' }], horse)).toEqual({ rider: undefined, mount: 5, notices: ['the rider has no Mount animation; it stands'] })
  })
})
