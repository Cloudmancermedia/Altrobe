// A character on a mount, drawn as one Character. The rider sits on the mount's attachment 0, the
// seat: on the horse it is 0.12 above the display's MountHeight, on the Riding Kodo it matches it.
import * as THREE from 'three'
import type { Character } from './character'

const unit = new THREE.Vector3(1, 1, 1)

/**
 * Seats `rider` on `mount`. The mount takes its display scale; the rider keeps its own size.
 * @param scale  the mount's display scale (MountChoice.scale)
 */
export function ride(rider: Character, mount: Character, scale: number): Character {
  const root = new THREE.Group()
  // The rider comes first so lookups by name from the root (the helm point that aims the head view)
  // find the rider's nodes before the mount's.
  root.add(rider.root, mount.root)
  mount.root.scale.setScalar(scale)
  const notices = [...rider.notices, ...mount.notices]
  const seat = mount.root.getObjectByName('attachment_0')
  if (!seat) notices.push('the mount model has no seat (attachment 0); the rider stands beside it')

  // The rider's transform is the seat's each frame, without its scale, so the mount's display scale and
  // any bone scale don't resize the rider. It is set rather than parented so the rider stays first.
  rider.root.matrixAutoUpdate = false
  const inverse = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3()
  const place = () => {
    root.updateMatrixWorld(true)
    if (seat) {
      inverse.copy(root.matrixWorld).invert().multiply(seat.matrixWorld).decompose(at, turn, size)
      rider.root.matrix.compose(at, turn, unit)
    } else rider.root.matrix.identity()
    root.updateMatrixWorld(true)
  }
  place()

  // Framing box: the mount's (its first pose, as a form's) and the rider's, where each now stands.
  const box = new THREE.Box3()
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
