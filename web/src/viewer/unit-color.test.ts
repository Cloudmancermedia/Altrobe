import { describe, expect, it } from 'vitest'
import type { ModelMeta, ModelTextureUnit, ParticleTrack } from '../api/types'
import { hasColorTracks, unitColor } from './unit-color'

const held = (...value: number[]): ParticleTrack => ({ durationMs: 2500, interpolation: 0, keys: [[0, ...value]] })

// Holy Light's glow plane (model 166349): tinted gold, and its texture weight fades it out.
const meta = {
  colorTracks: {
    colors: [{ rgb: held(1, 0.9, 0.3), alpha: held(1) }],
    textureWeights: [{ durationMs: 2500, interpolation: 1, keys: [[0, 0], [300, 1], [500, 0.12], [2500, 0]] }],
    textureWeightCombos: [0],
  },
} as Pick<ModelMeta, 'colorTracks'> as ModelMeta

const unit = (colorIndex: number, textureWeightComboIndex: number): ModelTextureUnit => ({ textures: [], colorIndex, textureWeightComboIndex })

describe('unitColor', () => {
  it('tints by the colour track and fades by its alpha times the texture weight', () => {
    expect(unitColor(meta, unit(0, 0), 300)).toEqual({ rgb: [1, 0.9, 0.3], opacity: 1 })
    expect(unitColor(meta, unit(0, 0), 150).opacity).toBeCloseTo(0.5)
    expect(unitColor(meta, unit(0, 0), 1500).opacity).toBeCloseTo(0.06)
  })

  it('leaves a unit without a colour untinted', () => {
    expect(unitColor(meta, unit(-1, 0), 300)).toEqual({ rgb: [1, 1, 1], opacity: 1 })
  })
})

describe('hasColorTracks', () => {
  it('is true when the unit has a colour or a texture weight', () => {
    expect(hasColorTracks(meta, unit(0, 0))).toBe(true)
    expect(hasColorTracks(meta, unit(-1, 0))).toBe(true)
  })

  it('is false for older metadata and units that point at nothing', () => {
    expect(hasColorTracks({} as ModelMeta, unit(0, 0))).toBe(false)
    expect(hasColorTracks(meta, { textures: [] })).toBe(false)
    expect(hasColorTracks(meta, unit(-1, 5))).toBe(false)
  })
})
