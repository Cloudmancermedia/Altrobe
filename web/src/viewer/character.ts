// Builds one dressed character as a three.js object: body model, composited skin, attached items,
// and their animation mixers.
//
// Portions ported from wow.export (https://github.com/Kruithne/wow.export), MIT License,
// Copyright (c) Kruithne and Marlamin. Ported logic: item models placed at bone * T(attachment
// position) (src/js/3D/renderers/M2RendererGL.js getAttachmentTransform).

import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { BaseLook, ModelMeta, SpellInfo } from '../api/types'
import { chainTimelines, effectPlacement, spellTimeline, TARGET_YARDS, timelineClips, type Timeline } from '../spells/spells'
import { compositeLook } from './compositor'
import { faceCamera, SPHERICAL_BILLBOARD } from './billboard'
import type { Attachment, Dressed } from './dress'
import { m2Material } from './m2-material'
import { measureSkull, skullGeoset, type Skull } from './nameplate'
import { createParticleMesh, type EffectMesh } from './particle-mesh'
import { createColorTint, hasColorTracks } from './unit-color'
import { createRibbonMesh } from './ribbon-mesh'
import { ITEM_NAME_SEPARATOR, itemRootName, prefixItemNames } from './prefix'
import { createSpellPlayer, type SpellPlayer, type SpellWindow } from './spell-player'
import { playInTurn, type Turn } from './swings'
import { clipSeconds } from './timing'

export interface AssetUrls {
  model: (fileDataId: number, ext: 'glb' | 'json') => string
  texture: (fileDataId: number) => string
  /** One animation for a body model's bones (converted by the server on first request). */
  anim: (modelFileDataId: number, animId: number) => string
}

export interface CharacterInput {
  baseLook: BaseLook
  dressed: Dressed
  assets: AssetUrls
  /**
   * Item animation speed. Our timing matches the file and wow.export's playback, but Thunderfury
   * looked 3-4x faster than in game; 0.5 was the closest match by eye. This is
   * a stand-in, not a verified cause.
   */
  itemSpeed?: number
  /** Animation ID to play instead of Stand (0); a list plays each in turn, round and round. */
  animId?: number | number[]
  /** Spells to cast in order, round and round, in place of `animId` (spells.ts spellTimeline,
   * chainTimelines), and the ranged weapon worn, for a hunter shot. */
  spell?: { infos: SpellInfo[]; ranged?: 'bow' | 'rifle'; twoHand?: boolean }
}

export interface AttachedItem extends Attachment {
  rootName: string
  submeshes: number
}

export interface Character {
  root: THREE.Object3D
  /** Bind-pose box of the shown geosets (a form's first pose), for framing. */
  box: THREE.Box3
  attached: AttachedItem[]
  /** What was drawn: the geosets shown and the texture files composited, in layer order. */
  drawn: { geosets: number[]; layerFiles: number[] }
  notices: string[]
  mixer: THREE.AnimationMixer | null
  /** The body clips a spell's timeline plays, by AnimationData ID, in segment order; empty without a spell. */
  spellAnims?: number[]
  itemMixers: THREE.AnimationMixer[]
  update(dt: number): void
  /** Which clip of the chosen animation plays (a list plays in turn) and how far into it; null when none does. */
  turn?(): ReturnType<Turn> | null
  /** Poses the body and every item at time t (seconds), for reproducible checks. */
  setTime(t: number): void
  /** Turns the items' billboard bones to `camera`. Call once per frame, after update and camera moves. */
  faceCamera(camera: THREE.Camera): void
  /** A druid form, framed from the side facing the camera (frameDistance). */
  form: boolean
  /** The race and sex it was built as, for the nameplate's clearance. */
  race: number
  sex: number
  /** The skull in the current pose, from the skin and face meshes' head vertices; null without a head bone. */
  skull(): Skull | null
  dispose(): void
}

// Geometry and materials are per character; downloads and plain PNG textures are shared, because
// every character renders through the one WebGLRenderer.
const bufferCache = new Map<string, Promise<ArrayBuffer>>()
const jsonCache = new Map<string, Promise<unknown>>()
const pngCache = new Map<string, Promise<THREE.Texture | null>>()
const loader = new GLTFLoader()

function fetchOnce<T>(cache: Map<string, Promise<T>>, url: string, read: (r: Response) => Promise<T>): Promise<T> {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
      return read(r)
    }).catch((e) => { cache.delete(url); throw e }))
  }
  return cache.get(url)!
}

async function loadModel(assets: AssetUrls, fdid: number) {
  const [meta, buffer] = await Promise.all([
    fetchOnce(jsonCache, assets.model(fdid, 'json'), (r) => r.json()) as Promise<ModelMeta>,
    fetchOnce(bufferCache, assets.model(fdid, 'glb'), (r) => r.arrayBuffer()),
  ])
  const gltf = await loader.parseAsync(buffer, '')
  return { meta, gltf }
}

function pngTexture(assets: AssetUrls, fileDataId: number, m2TextureFlags = 0): Promise<THREE.Texture | null> {
  const url = assets.texture(fileDataId)
  const key = `${url}:${m2TextureFlags & 3}`
  if (!pngCache.has(key)) {
    pngCache.set(key, new THREE.TextureLoader().loadAsync(url).then((tex) => {
      tex.flipY = false // glTF/WoW UV origin is top-left
      tex.colorSpace = THREE.SRGBColorSpace
      // M2 texture flags: 0x1 wrap U, 0x2 wrap V (https://wowdev.wiki/M2#Textures).
      tex.wrapS = m2TextureFlags & 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
      tex.wrapT = m2TextureFlags & 2 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
      return tex
    }, () => null))
  }
  return pngCache.get(key)!
}

// The head's key bone ID, which the converter puts in each bone's extras (ModelConverter.cs).
const HEAD_KEY_BONE = 6

const grey = new THREE.MeshStandardMaterial({ color: 0x8a9a6a, roughness: 0.8 })

const meshesOf = (root: THREE.Object3D) => {
  const list: THREE.Mesh[] = []
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh) })
  return list
}
const userData = (o: THREE.Object3D) => ({ ...o.parent?.userData, ...o.userData }) as { geosetId?: number; submeshIndex?: number }

export async function buildCharacter({ baseLook, dressed, assets, itemSpeed = 0.5, animId = 0, spell }: CharacterInput): Promise<Character> {
  const notices: string[] = []
  const look = { ...baseLook, layers: [...baseLook.layers, ...dressed.layers], geosets: dressed.geosets }
  const show = new Set(look.geosets)
  // A druid form or a mount: one creature model, shown whole, with nothing customized or dressed.
  const creature = !!(baseLook.form || baseLook.mountId)

  // Composite every character texture type (1 skin, 6 hair, 19 eyes) in the browser, item layers included.
  const [{ textures }, body] = await Promise.all([
    compositeLook(look, assets.texture),
    loadModel(assets, baseLook.modelFileDataId),
  ])
  const composited = new Map<number, THREE.DataTexture>()
  for (const [type, t] of textures) {
    const tex = new THREE.DataTexture(t.pixels, t.width, t.height, THREE.RGBAFormat)
    tex.flipY = false
    tex.colorSpace = THREE.SRGBColorSpace
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.needsUpdate = true
    composited.set(type, tex)
  }

  // Material for one submesh: its first texture unit's first texture, drawn with the unit's M2
  // material. Texture type 0 loads its hardcoded FileDataID, `replaceable` maps other types to a
  // FileDataID (the cape, item skins), and the rest use the composited character textures.
  const materials = new Map<string, THREE.Material>()
  async function submeshMaterial(meta: ModelMeta, submeshIndex: number | undefined, replaceable: Record<number, number>) {
    const unit = meta.geosets.find((g) => g.submeshIndex === submeshIndex)?.textureUnits?.[0]
    const first = unit?.textures?.[0]
    if (!unit || !first) return { material: grey }
    const flags = meta.textures[first.textureIndex]?.flags ?? 0
    let tex: THREE.Texture | null = null
    let key: string
    if (first.type === 0 && first.fileDataId) { tex = await pngTexture(assets, first.fileDataId, flags); key = `png${first.fileDataId}` }
    else if (replaceable[first.type]) { tex = await pngTexture(assets, replaceable[first.type], flags); key = `png${replaceable[first.type]}` }
    else { tex = composited.get(first.type) ?? null; key = `chr${first.type}` }
    if (!tex) return { material: grey, missingType: first.type }
    key += `:${unit.blendMode}:${unit.materialFlags}:${flags & 3}`
    if (!materials.has(key)) materials.set(key, m2Material(tex, unit.blendMode ?? 0, unit.materialFlags ?? 0))
    return { material: materials.get(key)!, blendMode: unit.blendMode }
  }

  const root = body.gltf.scene
  const box = new THREE.Box3()
  const skullMeshes: THREE.SkinnedMesh[] = []
  for (const o of meshesOf(root)) {
    const data = userData(o)
    o.material = (await submeshMaterial(body.meta, data.submeshIndex, dressed.replaceableTextures)).material
    o.visible = data.geosetId !== undefined && (creature || show.has(data.geosetId))
    if (o.visible && skullGeoset(data.geosetId!) && (o as THREE.SkinnedMesh).isSkinnedMesh) skullMeshes.push(o as THREE.SkinnedMesh)
    // Every primitive shares one vertex buffer, so this is the bind-pose box of the whole model; it
    // avoids Box3.expandByObject, which skins every vertex on the CPU.
    if (o.visible) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
      box.union(o.geometry.boundingBox!)
    }
  }

  // Item models ride on the body's attachment nodes (children of the animated bones), so they follow
  // the Stand animation. Each attachment node's transform is bone * T(attachment position).
  const attached: AttachedItem[] = []
  const itemMixers: THREE.AnimationMixer[] = []
  const itemRoots: THREE.Object3D[] = []
  // Spherical billboard bones on items (M2 bone flag 0x8). `rest` is the glTF pose, restored before
  // each mixer step since a bone without tracks keeps whatever rotation faceCamera last gave it;
  // `local` is the bone's animated rotation after that step.
  const billboards: { bone: THREE.Object3D; rest: THREE.Quaternion; local: THREE.Quaternion }[] = []
  // Particle and ribbon emitters (glows on shoulders and weapons, spell trails) run on real time: their rates and lifespans are
  // in seconds, unlike the item animation speed fudge above.
  const emitters: EffectMesh[] = []
  // Sets up one item or effect model under `rootName`: materials, billboard bones, its own animation
  // clock and particle emitters. Returns its meshes.
  // `own`, when given, also collects the model's clocks and emitters, so a spell can restart them.
  const mount = async (item: Awaited<ReturnType<typeof loadModel>>, rootName: string, replaceableTextures: Record<number, number>, seed: number,
    own?: { mixers: THREE.AnimationMixer[]; emitters: EffectMesh[] }) => {
    const list = meshesOf(item.gltf.scene)
    for (const o of list) {
      const submeshIndex = userData(o).submeshIndex
      o.material = (await submeshMaterial(item.meta, submeshIndex, replaceableTextures)).material
      o.frustumCulled = false // bounds are in the item's bind pose, not where the bone carries it
      const unit = item.meta.geosets.find((g) => g.submeshIndex === submeshIndex)?.textureUnits?.[0]
      if (unit?.textures?.[0] && hasColorTracks(item.meta, unit)) {
        const tint = createColorTint(item.meta, unit, o, itemSpeed)
        emitters.push(tint)
        own?.emitters.push(tint)
      }
    }
    prefixItemNames(item.gltf.scene, item.gltf.animations, rootName)
    for (const b of item.meta.bones ?? []) {
      if (!(b.flags & SPHERICAL_BILLBOARD)) continue
      const bone = item.gltf.scene.getObjectByName(rootName + ITEM_NAME_SEPARATOR + b.node)
      if (bone) billboards.push({ bone, rest: bone.quaternion.clone(), local: bone.quaternion.clone() })
    }
    // Items animate on their own clock. Weapons like Thunderfury drive their glow planes with global
    // sequences only, so play Stand (if it has channels) plus every global-sequence clip.
    const itemClips = (item.meta.animations ?? [])
      .filter((m) => m.name && (m.globalSequence !== undefined || (m.id === 0 && m.variation === 0)))
      .map((m) => ({ m, c: item.gltf.animations.find((c) => c.name === m.name) }))
      .filter((x): x is { m: typeof x.m; c: THREE.AnimationClip } => !!x.c)
    if (itemClips.length) {
      const itemMixer = new THREE.AnimationMixer(item.gltf.scene)
      itemMixer.timeScale = itemSpeed
      for (const { m, c } of itemClips) {
        c.duration = clipSeconds(m.durationMs)
        itemMixer.clipAction(c).play()
      }
      itemMixers.push(itemMixer)
      own?.mixers.push(itemMixer)
    }
    for (const e of item.meta.particles ?? []) {
      const bone = e.boneNode ? item.gltf.scene.getObjectByName(rootName + ITEM_NAME_SEPARATOR + e.boneNode) : item.gltf.scene
      if (!bone) continue
      const map = e.textureFileDataId ? await pngTexture(assets, e.textureFileDataId, item.meta.textures[e.textureIndex]?.flags) : null
      // The second and third textures scroll past their edges, so they always repeat (flags 0x1 | 0x2).
      const layers = await Promise.all((e.multiTexture?.textureFileDataIds.slice(1) ?? []).map((id) => (id ? pngTexture(assets, id, 3) : null)))
      const pm = createParticleMesh(e, map, seed + e.index, layers)
      pm.object.name = rootName + ITEM_NAME_SEPARATOR + pm.object.name
      bone.add(pm.object)
      emitters.push(pm)
      own?.emitters.push(pm)
    }
    for (const r of item.meta.ribbons ?? []) {
      const bone = r.boneNode ? item.gltf.scene.getObjectByName(rootName + ITEM_NAME_SEPARATOR + r.boneNode) : item.gltf.scene
      if (!bone) continue
      const map = r.textureFileDataId ? await pngTexture(assets, r.textureFileDataId, r.textureIndex === null ? undefined : item.meta.textures[r.textureIndex]?.flags) : null
      const rm = createRibbonMesh(r, map)
      rm.object.name = rootName + ITEM_NAME_SEPARATOR + rm.object.name
      bone.add(rm.object)
      emitters.push(rm)
      own?.emitters.push(rm)
    }
    return list
  }

  await Promise.all(dressed.attachments.map(async (a) => {
    const node = root.getObjectByName(`attachment_${a.attachmentId}`)
    if (!node) { notices.push(`no attachment ${a.attachmentId} on the body model for item ${a.itemId}`); return }
    let item
    try { item = await loadModel(assets, a.modelFileDataId) } catch { notices.push(`item ${a.itemId}: model ${a.modelFileDataId} is missing`); return }
    const rootName = itemRootName(a.itemId, a.modelFileDataId)
    const list = await mount(item, rootName, a.replaceableTextures, a.itemId * 31 + a.attachmentId * 7)
    // Weapon glows that aren't part of the weapon's own model (ItemVisuals) hang on its attachment points.
    await Promise.all((a.effects ?? []).map(async (fx) => {
      const point = item.gltf.scene.getObjectByName(rootName + ITEM_NAME_SEPARATOR + `attachment_${fx.attachmentId}`)
      // Weapons usually have all five points but not always (The Unstoppable Force has 2-4); a column
      // without its point has nowhere to go, so it is skipped quietly.
      if (!point) return
      let effect
      try { effect = await loadModel(assets, fx.modelFileDataId) } catch { notices.push(`item ${a.itemId}: effect model ${fx.modelFileDataId} is missing`); return }
      await mount(effect, `${rootName}_fx${fx.attachmentId}`, {}, a.itemId * 31 + 1000 + fx.attachmentId * 7)
      point.add(effect.gltf.scene)
    }))
    node.add(item.gltf.scene)
    itemRoots.push(item.gltf.scene)
    attached.push({ ...a, rootName, submeshes: list.length })
  }))

  // The chosen animation on loop: Stand (ID 0, first variation) comes with the model; any other is its
  // own file of the same bones, whose tracks bind to the body's bone nodes by name. An auto-attack's file
  // holds every swing, played in turn (playInTurn). The converter records each sequence's real duration;
  // glTF clips otherwise end at their last keyframe.
  let mixer: THREE.AnimationMixer | null = null
  const standClip = () => {
    const standMeta = body.meta.animations?.find((a) => a.id === 0 && a.variation === 0 && a.name)
    const stand = standMeta ? body.gltf.animations.find((c) => c.name === standMeta.name) : undefined
    if (standMeta && stand) stand.duration = clipSeconds(standMeta.durationMs)
    return stand ? [stand] : []
  }
  const loadAnim = async (id: number): Promise<THREE.AnimationClip[]> => {
    if (id === 0) return standClip()
    try {
      const gltf = await loader.parseAsync(await fetchOnce(bufferCache, assets.anim(baseLook.modelFileDataId, id), (r) => r.arrayBuffer()), '')
      gltf.animations.forEach((clip, i) => {
        const ms = (gltf.parser.json.animations?.[i]?.extras as { durationMs?: number } | undefined)?.durationMs
        if (ms !== undefined) clip.duration = clipSeconds(ms)
      })
      return gltf.animations
    } catch (e) {
      notices.push(`animation ${id} could not load (${(e as Error).message}); ${Array.isArray(animId) ? 'skipping it' : 'standing'}`)
      return []
    }
  }

  // A spell's timeline (Step 2): the clips it plays and, per segment, its effect models on the body's
  // attachment points (-1: at the feet), offset, turned and scaled as its kit says (effectPlacement).
  const animations = baseLook.animations ?? []
  const spellClips = new Map<number, THREE.AnimationClip>()
  const segmentModels: THREE.Object3D[][] = []
  const segmentClocks: { mixers: THREE.AnimationMixer[]; emitters: EffectMesh[] }[] = []
  let timeline: Timeline | null = null
  const windows: SpellWindow[] = []
  if (spell?.infos.length) {
    const opts = { animations, ranged: spell.ranged, twoHand: spell.twoHand }
    const ids = new Set(spell.infos.flatMap((info) => timelineClips(info, opts)))
    await Promise.all([...ids].map(async (id) => {
      const clips = await loadAnim(id)
      if (clips[0]) spellClips.set(id, clips[0])
    }))
    const casts = spell.infos.map((info) => spellTimeline(info, { ...opts, clipMs: (id) => (spellClips.get(id)?.duration ?? 1) * 1000 }))
    casts.forEach((t, i) => { for (const id of t.missing) notices.push(`no animation ${id} for ${spell.infos[i].name}; it stands for that part`) })
    timeline = chainTimelines(casts)
    await Promise.all(timeline.segments.map(async (seg, si) => {
      segmentModels[si] = []
      segmentClocks[si] = { mixers: [], emitters: [] }
      await Promise.all(seg.models.map(async (m, i) => {
        const node = m.attachment < 0 ? root : root.getObjectByName(`attachment_${m.attachment}`)
        if (!node) { notices.push(`no attachment ${m.attachment} on the body model for spell model ${m.fileDataId}`); return }
        let effect
        try { effect = await loadModel(assets, m.fileDataId) } catch { notices.push(`spell model ${m.fileDataId} is missing`); return }
        await mount(effect, `spell${si}_${i}_${m.fileDataId}`, {}, 5000 + si * 101 + i * 7, segmentClocks[si])
        const scene = effect.gltf.scene
        const place = effectPlacement(m)
        scene.scale.setScalar(m.scale || 1)
        scene.position.set(...place.position)
        scene.rotation.set(...place.euler)
        scene.visible = false
        node.add(scene)
        itemRoots.push(scene)
        segmentModels[si].push(scene)
      }))
    }))
    // What lands on the caster (a spell with onSelf), on the same attachment points, each landing its own copy.
    await Promise.all(timeline.selfHits.map(async (hit, k) => {
      const clocks = { mixers: [] as THREE.AnimationMixer[], emitters: [] as EffectMesh[] }
      const objects: THREE.Object3D[] = []
      await Promise.all(hit.models.map(async (m, i) => {
        const node = m.attachment < 0 ? root : root.getObjectByName(`attachment_${m.attachment}`)
        if (!node) { notices.push(`no attachment ${m.attachment} on the body model for spell model ${m.fileDataId}`); return }
        let effect
        try { effect = await loadModel(assets, m.fileDataId) } catch { notices.push(`spell model ${m.fileDataId} is missing`); return }
        await mount(effect, `spell_self_${k}_${i}_${m.fileDataId}`, {}, 9500 + k * 53 + i * 7, clocks)
        const scene = effect.gltf.scene
        const place = effectPlacement(m)
        scene.scale.setScalar(m.scale || 1)
        scene.position.set(...place.position)
        scene.rotation.set(...place.euler)
        scene.visible = false
        node.add(scene)
        itemRoots.push(scene)
        objects.push(scene)
      }))
      windows.push({
        from: hit.from, to: hit.to, objects,
        onEnter: () => {
          for (const m of clocks.mixers) m.setTime(0)
          for (const e of clocks.emitters) e.setTime(0)
        },
      })
    }))
  }

  // Step 3: the enemy stands TARGET_YARDS straight ahead (+X), off the default view, facing the caster.
  // The missile flies from the caster's attachment to the enemy's chest, at the caster's own chest
  // height; what lands on the enemy hangs where the caster's same attachments are, turned to face back.
  // They join the body after a form's framing box is measured, which would otherwise reach the enemy.
  const away = new THREE.Group()
  away.name = 'spell_away'
  if (timeline && (timeline.flights.length || timeline.hits.length)) {
    root.updateMatrixWorld(true)
    // An attachment the body lacks falls back to the chest (34), then the feet.
    const pointOf = (attachment: number) => {
      const node = attachment < 0 ? null : root.getObjectByName(`attachment_${attachment}`) ?? root.getObjectByName('attachment_34')
      return node ? root.worldToLocal(node.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3()
    }
    const enemy = new THREE.Group()
    enemy.name = 'spell_enemy'
    enemy.position.set(TARGET_YARDS, 0, 0)
    enemy.rotation.y = Math.PI
    away.add(enemy)
    // One notice per missing model, however many ticks use it.
    const note = (text: string) => { if (!notices.includes(text)) notices.push(text) }
    // Each missile and each hit is its own model, since a channel's ticks overlap: the next missile flies
    // while the last hit still shows.
    await Promise.all(timeline.flights.map(async (flight, k) => {
      let model
      try { model = await loadModel(assets, flight.missile.fileDataId) } catch { note(`spell missile ${flight.missile.fileDataId} is missing`); return }
      const clocks = { mixers: [] as THREE.AnimationMixer[], emitters: [] as EffectMesh[] }
      await mount(model, `spell_missile_${k}_${flight.missile.fileDataId}`, {}, 9001 + k * 13, clocks)
      const scene = model.gltf.scene
      scene.visible = false
      away.add(scene)
      itemRoots.push(scene)
      const from = new THREE.Vector3()
      const to = new THREE.Vector3()
      windows.push({
        from: flight.from, to: flight.to, objects: [scene],
        onEnter: () => {
          // From the hand where it is at release; to the enemy's chest, mirrored from the caster's. A
          // missile from the world position (-1: Arcane Missile) leaves from the chest; the data doesn't say where.
          root.updateMatrixWorld(true)
          from.copy(pointOf(flight.missile.from < 0 ? 34 : flight.missile.from))
          to.set(TARGET_YARDS, pointOf(flight.missile.to).y, 0)
          for (const m of clocks.mixers) m.setTime(0)
          for (const e of clocks.emitters) e.setTime(0)
        },
        onProgress: (p) => scene.position.lerpVectors(from, to, p),
      })
    }))
    await Promise.all(timeline.hits.map(async (hit, k) => {
      const clocks = { mixers: [] as THREE.AnimationMixer[], emitters: [] as EffectMesh[] }
      const objects: THREE.Object3D[] = []
      await Promise.all(hit.models.map(async (m, i) => {
        let effect
        try { effect = await loadModel(assets, m.fileDataId) } catch { note(`spell model ${m.fileDataId} is missing`); return }
        await mount(effect, `spell_hit_${k}_${i}_${m.fileDataId}`, {}, 9100 + k * 53 + i * 7, clocks)
        const scene = effect.gltf.scene
        const place = effectPlacement(m)
        scene.scale.setScalar(m.scale || 1)
        scene.position.copy(pointOf(m.attachment)).add(new THREE.Vector3(...place.position))
        scene.rotation.set(...place.euler)
        scene.visible = false
        enemy.add(scene)
        itemRoots.push(scene)
        objects.push(scene)
      }))
      windows.push({
        from: hit.from, to: hit.to, objects,
        onEnter: () => {
          for (const m of clocks.mixers) m.setTime(0)
          for (const e of clocks.emitters) e.setTime(0)
        },
      })
    }))
  }

  // Without a spell, the chosen animation: a list plays the first clip of each in turn; one animation
  // plays every clip its file holds.
  let main: THREE.AnimationClip[] = []
  if (!timeline) {
    main = Array.isArray(animId)
      ? (await Promise.all(animId.map(loadAnim))).flatMap((clips) => clips.slice(0, 1))
      : await loadAnim(animId)
    if (main.length === 0) main = standClip()
  }
  let turn: Turn | null = null
  let player: SpellPlayer | null = null
  if (timeline) {
    mixer = new THREE.AnimationMixer(root)
    const [stand] = standClip()
    if (stand) spellClips.set(0, stand)
    player = createSpellPlayer({
      mixer, timeline, clips: spellClips, models: segmentModels, windows,
      // Each segment's effects start over as it starts, so one-shot ones (Thunder Clap's shockwave) play once.
      onEnter: (i) => {
        for (const m of segmentClocks[i]?.mixers ?? []) m.setTime(0)
        for (const e of segmentClocks[i]?.emitters ?? []) e.setTime(0)
      },
    })
  } else if (main.length > 0) {
    mixer = new THREE.AnimationMixer(root)
    turn = playInTurn(mixer, main)
  }
  // Global sequences run on their own loop whatever else plays. Character models use them for fixed
  // per-race tweaks, e.g. the scale of the shoulder attachment bones (1.7 on the Orc male, 0.65 on the
  // Undead female), so without them shoulder items come out the same size on every race.
  for (const a of body.meta.animations ?? []) {
    const c = a.globalSequence !== undefined && a.name ? body.gltf.animations.find((x) => x.name === a.name) : undefined
    if (!c) continue
    c.duration = clipSeconds(a.durationMs)
    mixer ??= new THREE.AnimationMixer(root)
    mixer.clipAction(c).play()
  }
  if (player) player.update(0)
  else mixer?.update(0)
  root.updateMatrixWorld(true)
  // Creature bind poses can be far from how they stand (the Skyborne travel form is five times as tall),
  // so a creature frames on its first pose. It is one small mesh, so skinning it on the CPU is cheap.
  if (creature) box.setFromObject(root, true)
  root.add(away)
  let headBone: THREE.Object3D | undefined
  root.traverse((o) => { if (o.userData.keyBoneId === HEAD_KEY_BONE) headBone ??= o })

  return {
    root, box, attached, notices, mixer, itemMixers, spellAnims: timeline?.segments.map((g) => g.animId) ?? [], race: baseLook.race, sex: baseLook.sex, form: !!baseLook.form,
    drawn: { geosets: look.geosets, layerFiles: look.layers.map((l) => l.fileDataId) },
    turn: () => turn?.() ?? null,
    update(dt) {
      for (const b of billboards) b.bone.quaternion.copy(b.rest)
      if (player) player.update(dt)
      else mixer?.update(dt)
      for (const m of itemMixers) m.update(dt)
      for (const b of billboards) b.local.copy(b.bone.quaternion)
      for (const e of emitters) e.update(dt)
    },
    setTime(t) {
      for (const b of billboards) b.bone.quaternion.copy(b.rest)
      mixer?.setTime(t)
      player?.setTime(t)
      for (const m of itemMixers) m.setTime(t)
      for (const b of billboards) b.local.copy(b.bone.quaternion)
      for (const e of emitters) e.setTime(t)
      root.updateMatrixWorld(true)
    },
    faceCamera(camera) {
      for (const b of billboards) faceCamera(b.bone, b.local, camera)
    },
    skull() {
      return headBone ? measureSkull(skullMeshes, headBone) : null
    },
    dispose() {
      mixer?.stopAllAction()
      for (const m of itemMixers) m.stopAllAction()
      for (const e of emitters) e.dispose()
      for (const r of [root, ...itemRoots]) for (const o of meshesOf(r)) {
        o.geometry.dispose()
        ;(o as THREE.SkinnedMesh).skeleton?.dispose()
      }
      for (const m of materials.values()) m.dispose()
      for (const t of composited.values()) t.dispose()
    },
  }
}
