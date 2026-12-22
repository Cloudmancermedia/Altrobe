// ride() over stand-in characters: plain three.js nodes, no models.
import * as THREE from 'three'
import { describe, expect, test, vi } from 'vitest'
import type { Character } from './character'
import { jumpHeight, ride } from './ride'

// A character whose root holds the named attachment nodes at the given local positions. `update`
// moves attachment 0 up by dt, standing in for an animation moving the seat.
function fake(points: Record<string, [number, number, number]>, extra: Partial<Character> = {}): Character {
  const root = new THREE.Group()
  const bone = new THREE.Group()
  root.add(bone)
  for (const [name, at] of Object.entries(points)) {
    const node = new THREE.Group()
    node.name = name
    node.position.set(...at)
    bone.add(node)
  }
  const seat = root.getObjectByName('attachment_0')
  return {
    root, box: new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1)),
    attached: [], drawn: { geosets: [], layerFiles: [] }, notices: [], mixer: null, itemMixers: [],
    form: false, race: 1, sex: 0,
    update: vi.fn((dt: number) => { if (seat) seat.position.y += dt }),
    setTime: vi.fn(), faceCamera: vi.fn(), skull: () => null, dispose: vi.fn(),
    ...extra,
  }
}

const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())
const worldScale = (o: THREE.Object3D) => o.getWorldScale(new THREE.Vector3())

describe('ride', () => {
  test('the rider sits on the mount\'s seat at its own size while the mount takes its display scale', () => {
    const rider = fake({ attachment_11: [0, 2, 0] }, { race: 6, sex: 1 })
    const mount = fake({ attachment_0: [0.5, 3, 0] })
    const c = ride(rider, mount, 0.6)
    c.root.updateMatrixWorld(true)
    expect(world(rider.root).toArray().map((v) => +v.toFixed(5))).toEqual([0.3, 1.8, 0])
    expect(worldScale(rider.root).toArray().map((v) => +v.toFixed(5))).toEqual([1, 1, 1])
    expect(worldScale(mount.root).x).toBeCloseTo(0.6)
    expect(c).toMatchObject({ race: 6, sex: 1, form: true })
  })

  test('the helm point found from the root is the rider\'s, not the mount\'s', () => {
    const rider = fake({ attachment_11: [0, 2, 0] })
    const mount = fake({ attachment_0: [0, 3, 0], attachment_11: [9, 9, 9] })
    const c = ride(rider, mount, 1)
    expect(c.root.getObjectByName('attachment_11')!.parent!.parent).toBe(rider.root)
  })

  test('the rider rises and falls with the seat but does not drift with it', () => {
    const rider = fake({})
    const mount = fake({ attachment_0: [0, 3, 0] })
    const seat = mount.root.getObjectByName('attachment_0')!
    mount.update = vi.fn((dt: number) => { seat.position.x += dt; seat.position.y += dt; seat.position.z -= dt })
    const c = ride(rider, mount, 1)
    c.update(0.5)
    c.root.updateMatrixWorld(true)
    expect(world(rider.root).toArray().map((v) => +v.toFixed(5) + 0)).toEqual([0, 3.5, 0])
    expect(rider.update).toHaveBeenCalledWith(0.5)
  })

  test('the rider sits over where the seat is on average across the mount\'s animation', () => {
    const mount = fake({ attachment_0: [0, 3, 0] })
    const seat = mount.root.getObjectByName('attachment_0')!
    mount.setTime = vi.fn((t: number) => { seat.position.x = t })
    mount.turn = () => ({ index: 0, time: 0, duration: 1 })
    const rider = fake({})
    const c = ride(rider, mount, 1)
    c.root.updateMatrixWorld(true)
    expect(world(rider.root).x).toBeCloseTo(7 / 16)
    expect(world(rider.root).y).toBeCloseTo(3)
  })

  test('the airborne clip lifts mount and rider together along the jump\'s arc, then sets them down', () => {
    const mount = fake({ attachment_0: [0, 3, 0] })
    let now = { index: 0, time: 0, duration: 1 }
    mount.turn = () => now
    const rider = fake({})
    const c = ride(rider, mount, 1, 2)
    const heights = () => { c.update(0); c.root.updateMatrixWorld(true); return [world(mount.root).y, world(rider.root).y - 3] }
    expect(heights()).toEqual([0, 0].map(() => expect.closeTo(0)))
    now = { index: 2, time: 0.5, duration: 1 }
    expect(heights().map((v) => +v.toFixed(3))).toEqual([2.411, 2.411])
    now = { index: 2, time: 0.25, duration: 1 }
    expect(heights()[0]).toBeCloseTo(jumpHeight(1) * 0.75)
    now = { index: 3, time: 0.1, duration: 1 }
    expect(heights()[0]).toBeCloseTo(0)
  })

  test('the rider stays upright as the seat tilts, and turns only with its facing', () => {
    const rider = fake({ attachment_11: [0, 2, 0] })
    const mount = fake({ attachment_0: [0, 3, 0] })
    const seat = mount.root.getObjectByName('attachment_0')!
    seat.rotation.set(0.3, Math.PI / 2, 0.2, 'YXZ')
    const c = ride(rider, mount, 1)
    c.root.updateMatrixWorld(true)
    const up = new THREE.Vector3(0, 1, 0).transformDirection(rider.root.matrixWorld)
    expect(up.y).toBeCloseTo(1)
    const forward = new THREE.Vector3(1, 0, 0).transformDirection(rider.root.matrixWorld)
    expect([forward.x, forward.z].map((v) => +v.toFixed(5) + 0)).toEqual([0, -1])
    expect(world(rider.root).y).toBeCloseTo(3)
  })

  test('the box covers both, notices come from both, and disposing frees both', () => {
    const rider = fake({}, { notices: ['rider note'] })
    const mount = fake({ attachment_0: [0, 3, 0] }, { notices: ['mount note'] })
    const c = ride(rider, mount, 1)
    expect(c.box.max.y).toBeGreaterThanOrEqual(3)
    expect(c.notices).toEqual(['rider note', 'mount note'])
    c.dispose()
    expect(rider.dispose).toHaveBeenCalled()
    expect(mount.dispose).toHaveBeenCalled()
  })

  test('a mount without a seat leaves the rider on the ground, with a notice', () => {
    const c = ride(fake({}), fake({}), 1)
    expect(c.notices).toContain('the mount model has no seat (attachment 0); the rider stands beside it')
  })
})
