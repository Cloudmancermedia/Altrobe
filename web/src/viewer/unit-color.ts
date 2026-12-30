import * as THREE from 'three'
import type { ModelMeta, ModelTextureUnit, ParticleTrack } from '../api/types'
import type { EffectMesh } from './particle-mesh'
import { sampleTrack } from './particles'

function tracks(meta: ModelMeta, unit: ModelTextureUnit) {
  const t = meta.colorTracks
  const color = unit.colorIndex !== undefined && unit.colorIndex >= 0 ? t?.colors?.[unit.colorIndex] : undefined
  const weightIndex = unit.textureWeightComboIndex === undefined ? undefined : t?.textureWeightCombos?.[unit.textureWeightComboIndex]
  const weight: ParticleTrack | null | undefined = weightIndex === undefined ? undefined : t?.textureWeights?.[weightIndex]
  return { color, weight }
}

/** Whether a texture unit is tinted or faded over time, and so needs its own material. */
export function hasColorTracks(meta: ModelMeta, unit: ModelTextureUnit): boolean {
  const { color, weight } = tracks(meta, unit)
  return !!(color || weight)
}

/** A texture unit's tint and opacity at `tMs` on the model's clock. */
export function unitColor(meta: ModelMeta, unit: ModelTextureUnit, tMs: number): { rgb: number[]; opacity: number } {
  const { color, weight } = tracks(meta, unit)
  const rgb = sampleTrack(color?.rgb ?? undefined, tMs, [1, 1, 1])
  const alpha = sampleTrack(color?.alpha ?? undefined, tMs, [1])[0]
  const w = sampleTrack(weight ?? undefined, tMs, [1])[0]
  return { rgb, opacity: alpha * w }
}

/** Tints and fades `mesh`'s own material on the model's clock: real time times `speed`, as its mixer runs. */
export function createColorTint(meta: ModelMeta, unit: ModelTextureUnit, mesh: THREE.Mesh, speed: number): EffectMesh {
  const material = (mesh.material as THREE.MeshBasicMaterial).clone()
  mesh.material = material
  let t = 0
  const apply = () => {
    const { rgb, opacity } = unitColor(meta, unit, t * 1000)
    material.color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace)
    material.opacity = opacity
  }
  apply()
  return {
    object: mesh,
    update(dt) { t += dt * speed; apply() },
    setTime(time) { t = time * speed; apply() },
    dispose() { material.dispose() },
  }
}
