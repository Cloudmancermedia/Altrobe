import * as THREE from 'three'
import { FADE_MS, segmentAt, type Timeline } from '../spells/spells'

export interface SpellPlayerInput {
  /** The body's mixer; global sequences on it keep running. */
  mixer: THREE.AnimationMixer
  timeline: Timeline
  /** Each segment's clip by AnimationData ID, Stand (0) included. */
  clips: Map<number, THREE.AnimationClip>
  /** Each segment's effect models, shown only while it plays. */
  models: THREE.Object3D[][]
  /** Called as a segment starts, to start its effects from the beginning. */
  onEnter?: (index: number) => void
  /** Effects on their own times in the cycle (the missile, the hit): shown only between them. */
  windows?: SpellWindow[]
}

export interface SpellWindow {
  /** In ms from the start of the cycle. */
  from: number
  to: number
  objects: THREE.Object3D[]
  /** Called on the way in, to start its effects from the beginning. */
  onEnter?: () => void
  /** How far through the window it is, 0 to 1, each frame it shows. */
  onProgress?: (p: number) => void
}

export interface SpellPlayer {
  update(dt: number): void
  /** Poses the cast at t seconds into playback, for reproducible checks. */
  setTime(t: number): void
}

/**
 * Plays a spell's timeline round and round on the body (Phase 3 — Spell Casts Spec, Step 2): each
 * segment's clip, looped or played once and held, crossfading into the next, with only that segment's
 * effect models shown. Windows (Step 3) show between their own times.
 */
export function createSpellPlayer({ mixer, timeline, clips, models, onEnter, windows = [] }: SpellPlayerInput): SpellPlayer {
  const actions = timeline.segments.map((s) => {
    const clip = clips.get(s.animId) ?? clips.get(0)
    if (!clip) return null
    const a = mixer.clipAction(clip)
    a.clampWhenFinished = true
    return a
  })
  let ms = 0
  let current = -1
  const inside = windows.map(() => false)

  function updateWindows(fresh: boolean) {
    const t = ((ms % timeline.cycleMs) + timeline.cycleMs) % timeline.cycleMs
    windows.forEach((w, i) => {
      const now = t >= w.from && t < w.to
      if (now && (fresh || !inside[i])) w.onEnter?.()
      inside[i] = now
      for (const o of w.objects) o.visible = now
      if (now) w.onProgress?.((t - w.from) / (w.to - w.from))
    })
  }

  function show(index: number) {
    models.forEach((list, i) => { for (const o of list) o.visible = i === index })
  }

  function start(index: number, localMs: number, fade: boolean) {
    const seg = timeline.segments[index]
    const prev = current >= 0 ? actions[current] : null
    const next = actions[index]
    current = index
    show(index)
    onEnter?.(index)
    if (!next) { prev?.fadeOut(FADE_MS / 1000); return }
    if (prev !== next) next.reset()
    next.setLoop(seg.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity)
    const d = next.getClip().duration
    next.time = seg.loop ? (localMs / 1000) % d : Math.min(localMs / 1000, d)
    next.play()
    if (prev && prev !== next) {
      if (fade) prev.crossFadeTo(next, FADE_MS / 1000, false)
      else prev.stop()
    }
  }

  return {
    update(dt) {
      ms += dt * 1000
      mixer.update(dt)
      // Switch after the step, at the time already spent in the new segment, so a long frame can't run
      // a play-once clip past its end.
      updateWindows(false)
      const { index, localMs } = segmentAt(timeline, ms)
      if (index === current) return
      start(index, localMs, current >= 0)
      mixer.update(0)
    },
    setTime(t) {
      ms = t * 1000
      for (const a of actions) a?.stop()
      current = -1
      const { index, localMs } = segmentAt(timeline, ms)
      start(index, localMs, false)
      mixer.update(0)
      updateWindows(true)
    },
  }
}
