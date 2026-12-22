// A character on a mount, drawn as one Character. The rider sits on the mount's attachment 0, the
// seat: on the horse it is 0.12 above the display's MountHeight, on the Riding Kodo it matches it.
import * as THREE from 'three'
import type { Character } from './character'

const unit = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0)

// The game's gravity in yards per second squared (TrinityCore, Movement/Spline/MovementUtil.cpp).
const GRAVITY = 19.29110527

/** How high a jump goes that stays in the air `seconds` under the game's gravity. */
export const jumpHeight = (seconds: number) => GRAVITY * seconds * seconds / 8

// Seat samples over the mount's animation, for where the rider sits.
const SAMPLES = 8

/**
 * Seats `rider` on `mount`. The mount takes its display scale; the rider keeps its own size.
 * @param scale     the mount's display scale (MountChoice.scale)
 * @param airborne  the place in the mount's animation list (rideAnimations) of the jump's in-air part:
 *                  while it plays, mount and rider rise and fall as a body under the game's gravity would
 */
export function ride(rider: Character, mount: Character, scale: number, airborne?: number): Character {
  const root = new THREE.Group()
  // The rider comes first so lookups by name from the root (the helm point that aims the head view)
  // find the rider's nodes before the mount's.
  root.add(rider.root, mount.root)
  mount.root.scale.setScalar(scale)
  const notices = [...rider.notices, ...mount.notices]
  const seat = mount.root.getObjectByName('attachment_0')
  if (!seat) notices.push('the mount model has no seat (attachment 0); the rider stands beside it')

  // As in the game, the rider bobs with the seat's height but never tilts or drifts with it: they sit over
  // where the seat is on average across the mount's first clip, facing its average heading. No scale, so
  // the mount's display scale and any bone scale don't resize the rider. Set rather than parented so the
  // rider stays first.
  rider.root.matrixAutoUpdate = false
  const rest = new THREE.Vector3(), turn = new THREE.Quaternion()
  if (seat) {
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), size = new THREE.Vector3(), angles = new THREE.Euler()
    const first = mount.turn?.()
    const times = first && first.duration > 0 ? Array.from({ length: SAMPLES }, (_, i) => i / SAMPLES * first.duration) : [null]
    let sin = 0, cos = 0
    for (const t of times) {
      if (t !== null) mount.setTime(t)
      root.updateMatrixWorld(true)
      m.copy(root.matrixWorld).invert().multiply(seat.matrixWorld).decompose(at, q, size)
      rest.addScaledVector(at, 1 / times.length)
      const yaw = angles.setFromQuaternion(q, 'YXZ').y
      sin += Math.sin(yaw); cos += Math.cos(yaw)
    }
    if (times[0] !== null) mount.setTime(0)
    turn.setFromAxisAngle(up, Math.atan2(sin, cos))
  }
  const lift = () => {
    const now = airborne === undefined ? null : mount.turn?.()
    if (!now || now.index !== airborne || now.duration <= 0) return 0
    const u = Math.min(Math.max(now.time / now.duration, 0), 1)
    return 4 * jumpHeight(now.duration) * u * (1 - u)
  }
  const at = new THREE.Vector3(), toRoot = new THREE.Matrix4()
  const place = () => {
    mount.root.position.y = lift()
    root.updateMatrixWorld(true)
    const height = seat ? at.setFromMatrixPosition(toRoot.copy(root.matrixWorld).invert().multiply(seat.matrixWorld)).y : rest.y
    rider.root.matrix.compose(at.copy(rest).setY(height), turn, unit)
    root.updateMatrixWorld(true)
  }
  place()

  // Framing box: the mount's (its first pose, as a form's) and the rider's, where each now stands.
  const box = new THREE.Box3(), inverse = new THREE.Matrix4()
  for (const c of [mount, rider]) {
    if (!c.box.isEmpty()) box.union(c.box.clone().applyMatrix4(inverse.copy(root.matrixWorld).invert().multiply(c.root.matrixWorld)))
  }

  return {
    root, box, notices,
    attached: rider.attached, drawn: rider.drawn, mixer: rider.mixer,
    itemMixers: [...rider.itemMixers, ...mount.itemMixers],
    // Framed from the side like a form: a mount is longer than it is tall.
    form: true, race: rider.race, sex: rider.sex,
    update(dt) {
      mount.update(dt)
      place()
      rider.update(dt)
    },
    setTime(t) {
      mount.setTime(t)
      place()
      rider.setTime(t)
      root.updateMatrixWorld(true)
    },
    faceCamera(camera) {
      mount.faceCamera(camera)
      rider.faceCamera(camera)
    },
    skull: () => rider.skull(),
    dispose() {
      rider.dispose()
      mount.dispose()
    },
  }
}
