import { describe, expect, test } from 'vitest'
import type { CharactersResponse } from './api/types'
import { createCommands } from './commands'
import { runRemoteCommand, waitForDrawn } from './session'
import { createStore, initialState } from './store'

const characters: CharactersResponse = {
  build: 'b1',
  races: [{ race: 2, name: 'Orc', classes: [], sexes: [{ sex: 0, hd: true, sd: true }] }, { race: 5, name: 'Undead', classes: [], sexes: [{ sex: 1, hd: true, sd: true }] }],
}

function setup() {
  const store = createStore(initialState())
  store.set({
    characters,
    itemInfo: { 19019: { name: 'Thunderfury' } },
    options: [{ optionId: 20, name: 'Face', defaultChoiceId: 384, choices: [{ choiceId: 384, name: 'Scarred' }, { choiceId: 390, name: '' }] }],
    defaults: { 20: 384 },
  })
  const cmd = createCommands({ store, searchItems: async () => [], appUrl: () => 'http://app.test/' })
  return { store, run: (command: string, args: Record<string, unknown> = {}) => runRemoteCommand(cmd, store, command, args) }
}

describe('runRemoteCommand', () => {
  test('a look change returns the described look', async () => {
    const { run } = setup()
    const r = await run('equip_item', { slot: 'mainhand', itemId: 19019 })
    expect(r.ok).toBe(true)
    expect(r.result).toMatchObject({ character: 'Orc male HD', items: { mainhand: { itemId: 19019, name: 'Thunderfury' } } })
    expect((r.result as { customization: object[] }).customization).toEqual([{ optionId: 20, name: 'Face', current: { choiceId: 384, name: 'Scarred' } }])
  })

  test('get_look lists customization options with the current choice', async () => {
    const { run } = setup()
    await run('set_customization', { optionId: 20, choiceId: 390 })
    const r = await run('get_look')
    expect(r.result).toMatchObject({
      customization: [{ optionId: 20, name: 'Face', current: { choiceId: 390, name: '#2' }, choices: [{ choiceId: 384, name: 'Scarred' }, { choiceId: 390, name: '#2' }] }],
    })
  })

  test('compare and set_character take their arguments by name', async () => {
    const { run, store } = setup()
    expect((await run('compare', { characters: [{ race: 5, sex: 1, models: 'sd' }] })).ok).toBe(true)
    expect(store.get().look.compare).toEqual([{ race: 5, sex: 1, models: 'sd' }])
    expect((await run('set_character', { race: 5, sex: 1, models: null })).ok).toBe(true)
    expect(store.get().look.race).toBe(5)
  })

  test('equip_items takes a list of slots and item IDs', async () => {
    const { run, store } = setup()
    expect((await run('equip_items', { items: [{ slot: 'chest', itemId: 1 }, { slot: 'mainhand', itemId: 19019 }] })).ok).toBe(true)
    expect(store.get().look.items).toEqual({ chest: 1, mainhand: 19019 })
    // The server's equip_set sends the slots of the set it replaces.
    expect((await run('equip_items', { items: [{ slot: 'head', itemId: 5 }], clear: ['chest'] })).ok).toBe(true)
    expect(store.get().look.items).toEqual({ mainhand: 19019, head: 5 })
  })

  test('errors and unknown commands come back as errors', async () => {
    const { run } = setup()
    expect(await run('set_view', { view: 'top' })).toEqual({ ok: false, error: 'unknown view "top"' })
    expect(await run('delete_everything')).toEqual({ ok: false, error: 'unknown command "delete_everything"' })
    // Names every object inherits are not commands either.
    for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty'])
      expect(await run(name)).toEqual({ ok: false, error: `unknown command "${name}"` })
  })

  test('get_look describes each side-by-side character and its own outfit', async () => {
    const { run } = setup()
    await run('compare', { characters: [{ race: 5, sex: 1, label: 'Level 30', items: { mainhand: 19019 } }, { race: 2, sex: 0 }] })
    const r = await run('get_look')
    expect((r.result as { compare: unknown[] }).compare).toEqual([
      { character: 'Undead female HD', label: 'Level 30', items: { mainhand: { itemId: 19019, name: 'Thunderfury' } } },
      { character: 'Orc male HD', wears: 'main outfit' },
    ])
  })

  test('with a settle function, answers only after the tab has drawn the change', async () => {
    const { store } = setup()
    const cmd = createCommands({ store, searchItems: async () => [], appUrl: () => 'http://app.test/' })
    store.set({ notices: { 'cell:main': ['item 7418 section 1: no texture'] } })
    // The drawing clears the old notice; the answer must come after it.
    const settle = async () => { store.set({ notices: { 'cell:main': [] } }) }
    const r = await runRemoteCommand(cmd, store, 'unequip', { slot: 'chest' }, settle)
    expect((r.result as { notices: string[] }).notices).toEqual([])
  })

  test('list_animations and set_animation', async () => {
    const { run, store } = setup()
    store.set({ animations: [{ id: 0, name: 'Stand' }, { id: 5, name: 'Run' }] })
    expect((await run('list_animations')).result).toEqual({ animations: ['Stand', 'Run'] })
    expect((await run('set_animation', { name: 'Run' })).ok).toBe(true)
    expect((await run('get_look')).result).toMatchObject({ animation: 'Run' })
  })

  test('list_mounts and set_mount; get_look names each character\'s mount', async () => {
    const { run, store } = setup()
    store.set({ mounts: [{ mountId: 6, name: 'Brown Horse', modelFileDataId: 1, textures: [], scale: 1 }, { mountId: 71, name: 'Gray Kodo', modelFileDataId: 2, textures: [], scale: 1 }] })
    expect((await run('list_mounts')).result).toEqual({ mounts: [{ mountId: 6, name: 'Brown Horse' }, { mountId: 71, name: 'Gray Kodo' }] })
    expect((await run('set_mount', { mount: 'horse' })).result).toMatchObject({ mount: { mountId: 6, name: 'Brown Horse' } })
    await run('compare', { characters: [{ race: 5, sex: 1 }] })
    expect((await run('set_mount', { mount: 71, character: 1 })).ok).toBe(true)
    expect(((await run('get_look')).result as { compare: unknown[] }).compare).toEqual([{ character: 'Undead female HD', wears: 'main outfit', mount: { mountId: 71, name: 'Gray Kodo' } }])
    expect(await run('set_mount', { mount: 'dragon' })).toMatchObject({ ok: false, error: expect.stringMatching(/no mount matches "dragon"/) })
    const off = await run('set_mount', { mount: null })
    expect('mount' in (off.result as object)).toBe(false)
  })

  test('get_look says who the character is, title and class in words; describe_look gives the text', async () => {
    const store = createStore(initialState())
    store.set({ characters: { build: 'b1', races: [{ race: 2, name: 'Orc', faction: 'horde', classes: [{ classId: 1, name: 'Warrior' }], sexes: [] }] } })
    store.set({ look: { ...store.get().look, identity: { firstName: 'Asher', titleId: 3, level: 60, classId: 1, pvp: true } } })
    const cmd = createCommands({ store, searchItems: async () => [], appUrl: () => 'http://app.test/', titles: async () => [{ titleId: 3, male: 'Lord %s', female: 'Lady %s' }] })
    const look = await runRemoteCommand(cmd, store, 'get_look')
    expect((look.result as { identity: object }).identity).toEqual({ firstName: 'Asher', titleId: 3, title: 'Lord Asher', level: 60, classId: 1, class: 'Warrior', pvp: true })
    const r = await runRemoteCommand(cmd, store, 'describe_look')
    expect(r).toEqual({ ok: true, result: { text: `Lord Asher\nLevel 60 Orc Warrior (male, Horde, PvP)\n${cmd.share_link()}` } })
  })

  test('get_look leaves identity out when the look has none', async () => {
    const { run } = setup()
    expect((await run('get_look')).result).not.toHaveProperty('identity')
  })

  test('set_spell casts a spell by ID, and null stops', async () => {
    const { run } = setup()
    expect((await run('set_spell', { spellId: 133 })).ok).toBe(true)
    expect((await run('get_look')).result).toMatchObject({ spell: 133 })
    expect((await run('set_spell', { spellId: null })).ok).toBe(true)
    expect((await run('get_look')).result).not.toHaveProperty('spell')
  })

  test('set_spell takes the form the spell is cast in', async () => {
    const { run } = setup()
    expect((await run('set_spell', { spellIds: [5176], form: 'moonkin' })).ok).toBe(true)
    expect((await run('get_look')).result).toMatchObject({ spell: 5176, spellForm: 'moonkin' })
  })

  test('set_spell casts a chain in order from spellIds (Step 2)', async () => {
    const { run } = setup()
    expect((await run('set_spell', { spellIds: [116, 133, 122] })).ok).toBe(true)
    expect((await run('get_look')).result).toMatchObject({ spell: [116, 133, 122] })
    expect((await run('set_spell', { spellIds: [] })).ok).toBe(true)
    expect((await run('get_look')).result).not.toHaveProperty('spell')
  })

  test('share_link returns a link', async () => {
    const { run } = setup()
    const r = await run('share_link')
    expect((r.result as { link: string }).link).toMatch(/^http:\/\/app\.test\/#look=/)
  })
})

describe('waitForDrawn', () => {
  test("doesn't stall where animation frames never come, as in a background tab", async () => {
    // Browsers pause requestAnimationFrame in background tabs, and a command's next step waited on it
    // until its ticket expired (2026-10-21).
    const g = globalThis as Record<string, unknown>
    const saved = { raf: g.requestAnimationFrame, doc: g.document }
    g.requestAnimationFrame = () => 0
    g.document = { querySelectorAll: () => [{ dataset: { state: 'ready' } }] }
    try {
      const t0 = Date.now()
      expect(await waitForDrawn(1_000)).toBe(true)
      expect(Date.now() - t0).toBeLessThan(1_000)
    } finally {
      g.requestAnimationFrame = saved.raf
      g.document = saved.doc
    }
  })
})
