// Draws one M2 particle emitter as camera-facing quads, one instance per head or tail, in one draw
// call with fixed-size buffers. The quads are built in view space as in WebWowViewerCpp's
// particleEmitter.cpp (buildVertex1, buildVertex2, BuildQuadT3): a head is scale.x by scale.y, turned
// by its spin; a tail runs from the particle to its tip, as wide as scale.x. Sizes are in model units,
// scaled by the bone's world scale like the game's InheritBoneScale.

import * as THREE from 'three'
import type { ParticleEmitterMeta } from '../api/types'
import { m2Blend } from './m2-material'
import { MAX_PARTICLES, WORLD_SPACE, advance, appearance, quadKinds, simulateTo, spinAngle, tailVector, twinkle, type EmitterState, type Place } from './particles'

const vertexShader = /* glsl */ `
attribute vec2 corner;
attribute vec2 cornerUv;
attribute vec3 iCenter;
attribute vec3 iTail;
attribute vec4 iColor;
attribute vec2 iSize;
attribute float iAngle;
attribute float iCell;
attribute float iKind;
uniform float uScale;
uniform float uRows;
uniform float uColumns;
varying vec4 vColor;
varying vec2 vUv;
void main() {
  vec3 center = (modelViewMatrix * vec4(iCenter, 1.0)).xyz;
  vec2 size = iSize * uScale;
  vec3 m0;
  vec3 m1;
  if (iKind < 0.5) {
    float c = cos(iAngle);
    float s = sin(iAngle);
    m0 = vec3(c * size.x, s * size.x, 0.0);
    m1 = vec3(-s * size.y, c * size.y, 0.0);
  } else {
    // Half the tail in view space; the quad's centre moves half-way back so it starts at the particle.
    vec3 tailHalf = (modelViewMatrix * vec4(iTail, 0.0)).xyz * 0.5;
    float onScreen = length(tailHalf.xy);
    if (onScreen > 1e-5) {
      vec2 d = tailHalf.xy / onScreen;
      m0 = tailHalf;
      m1 = vec3(-d.y, d.x, 0.0) * size.x;
      center += tailHalf;
    } else {
      m0 = vec3(size.x * 0.05, 0.0, 0.0);
      m1 = vec3(0.0, size.y * 0.05, 0.0);
    }
  }
  gl_Position = projectionMatrix * vec4(center + corner.x * m0 + corner.y * m1, 1.0);
  vec2 cell = vec2(mod(iCell, uColumns), floor(iCell / uColumns));
  vUv = (cell + cornerUv) / vec2(uColumns, uRows);
  vColor = iColor;
}`

const fragmentShader = /* glsl */ `
uniform sampler2D uMap;
uniform bool uHasMap;
varying vec4 vColor;
varying vec2 vUv;
void main() {
  vec4 c = (uHasMap ? texture2D(uMap, vUv) : vec4(1.0)) * vColor;
  if (c.a <= 0.0) discard;
  gl_FragColor = c;
  #include <colorspace_fragment>
}`

/** A particle or ribbon emitter hung on a bone: runs on real time, restarts with setTime. */
export interface EffectMesh {
  object: THREE.Object3D
  update(dt: number): void
  setTime(t: number): void
  dispose(): void
}

export interface ParticleMesh extends EffectMesh {
  object: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
}

export function createParticleMesh(emitter: ParticleEmitterMeta, texture: THREE.Texture | null, seed: number): ParticleMesh {
  const kinds = quadKinds(emitter)
  const most = MAX_PARTICLES * kinds.length
  const instanced = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage)
  const center = instanced(3)
  const tail = instanced(3)
  const color = instanced(4)
  const size = instanced(2)
  const angle = instanced(1)
  const cell = instanced(1)
  const kind = instanced(1)
  const geometry = new THREE.InstancedBufferGeometry()
  // BuildQuadT3's corners: (-1, 1) gets the cell's (0, 0), so a tail's u = 0 edge is at the particle.
  geometry.setAttribute('corner', new THREE.Float32BufferAttribute([-1, 1, -1, -1, 1, 1, 1, -1], 2))
  geometry.setAttribute('cornerUv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 1], 2))
  geometry.setIndex([0, 1, 2, 2, 1, 3])
  const attrs = { iCenter: center, iTail: tail, iColor: color, iSize: size, iAngle: angle, iCell: cell, iKind: kind }
  for (const [name, a] of Object.entries(attrs)) geometry.setAttribute(name, a)
  geometry.instanceCount = 0

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uMap: { value: texture },
      uHasMap: { value: texture !== null },
      uRows: { value: emitter.rows },
      uColumns: { value: emitter.columns },
      uScale: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...m2Blend(emitter.blendMode),
  })
  // Alpha-key and opaque emitters still blend their faded edges; only depth writes stay off.
  if (!material.transparent) material.transparent = true

  const object = new THREE.Mesh(geometry, material)
  object.name = `particles_${emitter.index}`
  object.position.fromArray(emitter.offsetGltf)
  object.frustumCulled = false
  object.onBeforeRender = () => {
    material.uniforms.uScale.value = object.matrixWorld.getMaxScaleOnAxis()
  }

  // A world-space emitter's particles are kept in world space from birth and drawn back in the
  // emitter's space as it is now (spec Step 4, item 3). simulateTo places a replayed past where the
  // emitter is now, which only differs while it moves.
  const v = new THREE.Vector3()
  const linearPart = new THREE.Matrix3()
  const toLocal = new THREE.Matrix4()
  const toLocalLinear = new THREE.Matrix3()
  const tv = new THREE.Vector3()
  const place: Place | undefined = emitter.flags & WORLD_SPACE
    ? (p) => {
        p.pos = v.fromArray(p.pos).applyMatrix4(object.matrixWorld).toArray()
        p.vel = v.fromArray(p.vel).applyMatrix3(linearPart.setFromMatrix4(object.matrixWorld)).toArray()
      }
    : undefined

  const linear = new THREE.Color()
  let state: EmitterState = simulateTo(emitter, seed, 0, place)
  const write = () => {
    if (place) {
      toLocal.copy(object.matrixWorld).invert()
      toLocalLinear.setFromMatrix4(toLocal)
    }
    let n = 0
    for (const p of state.particles) {
      const weight = twinkle(emitter, p)
      if (weight <= 0) continue
      const a = appearance(emitter, p)
      // Curve colours are sRGB like the game's; the shader works in linear space.
      linear.setRGB(a.color[0], a.color[1], a.color[2], THREE.SRGBColorSpace)
      if (place) v.fromArray(p.pos).applyMatrix4(toLocal)
      else v.fromArray(p.pos)
      tv.fromArray(tailVector(emitter, p))
      if (place) tv.applyMatrix3(toLocalLinear)
      for (const k of kinds) {
        center.setXYZ(n, v.x, v.y, v.z)
        tail.setXYZ(n, tv.x, tv.y, tv.z)
        color.setXYZW(n, linear.r, linear.g, linear.b, a.alpha)
        size.setXY(n, a.size[0] * weight, a.size[1] * weight)
        angle.setX(n, k === 'head' ? spinAngle(emitter, p) : 0)
        cell.setX(n, k === 'head' ? a.cell : a.tailCell)
        kind.setX(n, k === 'head' ? 0 : 1)
        n++
      }
    }
    geometry.instanceCount = n
    for (const a of Object.values(attrs)) a.needsUpdate = true
  }

  return {
    object,
    update(dt) { advance(state, dt, place); write() },
    setTime(t) { state = simulateTo(emitter, seed, t, place); write() },
    dispose() { geometry.dispose(); material.dispose() },
  }
}
