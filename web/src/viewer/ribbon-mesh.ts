// Draws one M2 ribbon emitter: a triangle strip rebuilt each frame from ribbons.ts. The trail is kept in
// world space and drawn back in the bone's space as it is now, so the mesh can hang on the bone like a
// particle emitter (and hide with it).

import * as THREE from 'three'
import type { RibbonEmitterMeta } from '../api/types'
import { m2Blend } from './m2-material'
import { advanceRibbon, createRibbonState, ribbonLife, stripVertices, type RibbonState } from './ribbons'
import type { EffectMesh } from './particle-mesh'

/** The bone's Y axis in WoW is glTF -z (WoW (x, y, z) is glTF (x, z, -y)). */
const WOW_Y = new THREE.Vector3(0, 0, -1)

export interface RibbonMesh extends EffectMesh {
  object: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
}

export function createRibbonMesh(ribbon: RibbonEmitterMeta, texture: THREE.Texture | null): RibbonMesh {
  const edges = Math.ceil(ribbon.edgesPerSecond * ribbonLife(ribbon)) + 3
  const position = new THREE.BufferAttribute(new Float32Array(edges * 2 * 3), 3)
  const uv = new THREE.BufferAttribute(new Float32Array(edges * 2 * 2), 2)
  const color = new THREE.BufferAttribute(new Float32Array(edges * 2 * 4), 4)
  for (const a of [position, uv, color]) a.setUsage(THREE.DynamicDrawUsage)
  // Quad i joins edge i (vertices 2i below, 2i + 1 above) to edge i + 1.
  const index: number[] = []
  for (let i = 0; i + 1 < edges; i++) {
    const [a, b, c, d] = [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 3]
    index.push(a, c, b, b, c, d)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', position)
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('color', color)
  geometry.setIndex(index)
  geometry.setDrawRange(0, 0)

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    vertexColors: true,
    side: ribbon.materialFlags & 0x4 ? THREE.DoubleSide : THREE.FrontSide,
    depthWrite: false,
    transparent: true,
    ...m2Blend(ribbon.blendMode),
  })
  if (!material.transparent) material.transparent = true

  const object = new THREE.Mesh(geometry, material)
  object.name = `ribbon_${ribbon.index}`
  object.position.fromArray(ribbon.offsetGltf)
  object.frustumCulled = false

  const v = new THREE.Vector3()
  const linearPart = new THREE.Matrix3()
  const toLocal = new THREE.Matrix4()
  const linear = new THREE.Color()
  let state: RibbonState = createRibbonState(ribbon)
  const write = () => {
    const strip = stripVertices(state)
    toLocal.copy(object.matrixWorld).invert()
    for (let i = 0; i < strip.count; i++) {
      v.fromArray(strip.position, i * 3).applyMatrix4(toLocal)
      position.setXYZ(i, v.x, v.y, v.z)
      uv.setXY(i, strip.uv[i * 2], strip.uv[i * 2 + 1])
      // Track colours are sRGB like the game's; three.js blends in linear space.
      linear.setRGB(strip.color[i * 4], strip.color[i * 4 + 1], strip.color[i * 4 + 2], THREE.SRGBColorSpace)
      color.setXYZW(i, linear.r, linear.g, linear.b, strip.color[i * 4 + 3])
    }
    geometry.setDrawRange(0, Math.max(strip.count / 2 - 1, 0) * 6)
    for (const a of [position, uv, color]) a.needsUpdate = true
  }

  return {
    object,
    update(dt) {
      object.updateWorldMatrix(true, false)
      const head = {
        pos: v.setFromMatrixPosition(object.matrixWorld).toArray(),
        vertical: v.copy(WOW_Y).applyMatrix3(linearPart.setFromMatrix4(object.matrixWorld)).toArray(),
      }
      advanceRibbon(state, dt, head)
      write()
    },
    // A trail is the path the bone took, which a jump in time doesn't replay: it starts over.
    setTime(t) { state = createRibbonState(ribbon, t * 1000); geometry.setDrawRange(0, 0) },
    dispose() { geometry.dispose(); material.dispose() },
  }
}
