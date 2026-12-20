import * as THREE from 'three'
import { describe, expect, test } from 'vitest'
import type { Timeline } from '../spells/spells'
import { createSpellPlayer } from './spell-player'

const clip = (name: string, seconds: number) =>
  new THREE.AnimationClip(name, seconds, [new THREE.VectorKeyframeTrack('.position', [0, seconds], [0, 0, 0, 1, 0, 0])])

// Fireball's shape: precast 51 loops for 1.5 s, cast 53 plays once (0.8 s), then Stand for 1.5 s.
const timeline: Timeline = {
  cycleMs: 3800, missing: [], flights: [], hits: [], selfHits: [],
  segments: [
    { phase: 'precast', from: 0, to: 1500, animId: 51, loop: true, models: [] },
    { phase: 'cast', from: 1500, to: 2300, animId: 53, loop: false, models: [] },
    { phase: 'rest', from: 2300, to: 3800, animId: 0, loop: true, models: [] },
  ],
}

function setup(t: Timeline = timeline) {
  const mixer = new THREE.AnimationMixer(new THREE.Object3D())
  const clips = new Map([[0, clip('stand', 2)], [51, clip('precast', 0.6)], [53, clip('cast', 0.8)]])
  const models = [[new THREE.Object3D()], [new THREE.Object3D(), new THREE.Object3D()], []]
  const restarted: number[] = []
  const player = createSpellPlayer({ mixer, timeline: t, clips, models, onEnter: (i) => restarted.push(i) })
  const playing = () => [...clips].filter(([, c]) => {
    const a = mixer.existingAction(c)
    return a?.isRunning() && a.getEffectiveWeight() > 0.5
  }).map(([id]) => id)
  const shown = () => models.map((list) => list.map((o) => o.visible))
  return { mixer, clips, models, player, playing, shown, restarted }
}

describe('createSpellPlayer', () => {
  test('setTime poses the segment at that time, with only its models shown', () => {
    const { player, playing, shown, mixer, clips } = setup()
    player.setTime(1.0)
    expect(playing()).toEqual([51])
    expect(shown()).toEqual([[true], [false, false], []])
    // A looping clip wraps: 1.0 s into a 0.6 s precast is 0.4 s.
    expect(mixer.existingAction(clips.get(51)!)!.time).toBeCloseTo(0.4)
    player.setTime(1.8)
    expect(playing()).toEqual([53])
    expect(shown()).toEqual([[false], [true, true], []])
    expect(mixer.existingAction(clips.get(53)!)!.time).toBeCloseTo(0.3)
    player.setTime(3.0)
    expect(playing()).toEqual([0])
    expect(shown()).toEqual([[false], [false, false], []])
  })

  test('update moves through the phases, crossfading, and round to the precast again', () => {
    const { player, playing, shown, restarted } = setup()
    player.update(0)
    expect(playing()).toEqual([51])
    player.update(1.6) // 1.6 s: into the cast, past the 150 ms fade
    player.update(0.1)
    expect(playing()).toEqual([53])
    expect(shown()[1]).toEqual([true, true])
    player.update(0.8) // 2.5 s: standing
    player.update(0.2)
    expect(playing()).toEqual([0])
    player.update(1.2) // 3.9 s: the next cast's precast
    player.update(0.2)
    expect(playing()).toEqual([51])
    expect(restarted).toEqual([0, 1, 2, 0])
  })

  test('the cast clip plays once and holds its last pose rather than starting over', () => {
    const long = { ...timeline, cycleMs: 4000, segments: timeline.segments.map((s) => (s.phase === 'cast' ? { ...s, to: 2500 } : s)) }
    const { player, mixer, clips } = setup(long)
    player.setTime(2.45) // 0.95 s into a 0.8 s clip
    expect(mixer.existingAction(clips.get(53)!)!.time).toBeCloseTo(0.8)
  })

  test('a window (the missile, the hit) shows only between its times, says how far along it is, and restarts on entry', () => {
    const mixer = new THREE.AnimationMixer(new THREE.Object3D())
    const missile = new THREE.Object3D()
    const progress: number[] = []
    let entered = 0
    const player = createSpellPlayer({
      mixer, timeline, clips: new Map([[0, clip('stand', 2)]]), models: [[], [], []],
      windows: [{ from: 1700, to: 2100, objects: [missile], onEnter: () => entered++, onProgress: (p) => progress.push(p) }],
    })
    player.setTime(1.0)
    expect(missile.visible).toBe(false)
    player.setTime(1.8)
    expect(missile.visible).toBe(true)
    expect(progress.at(-1)).toBeCloseTo(0.25)
    expect(entered).toBe(1)
    player.update(0.2)
    expect(progress.at(-1)).toBeCloseTo(0.75)
    expect(entered).toBe(1)
    player.update(0.2)
    expect(missile.visible).toBe(false)
    // Round the cycle and back in: it starts over.
    player.update(3.6)
    expect(missile.visible).toBe(true)
    expect(entered).toBe(2)
  })
})
