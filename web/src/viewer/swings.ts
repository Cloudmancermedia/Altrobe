import * as THREE from 'three'

/** Which clip of a playInTurn list plays, and how far into it (seconds). */
export type Turn = () => { index: number; time: number; duration: number }

/**
 * Plays an animation's clips in turn: each once, then the next, round and round. An auto-attack's file
 * holds every swing the model has (two or three), and the game alternates them; any other file has one
 * clip, which simply loops.
 */
export function playInTurn(mixer: THREE.AnimationMixer, clips: THREE.AnimationClip[]): Turn {
  const actions = clips.map((c) => mixer.clipAction(c))
  actions[0]?.play()
  let at = 0
  const turn: Turn = () => ({ index: at, time: actions[at]?.time ?? 0, duration: clips[at]?.duration ?? 0 })
  if (actions.length < 2) return turn
  mixer.addEventListener('loop', (e) => {
    if (e.action !== actions[at]) return
    actions[at].stop()
    at = (at + 1) % actions.length
    actions[at].reset().play()
  })
  return turn
}
