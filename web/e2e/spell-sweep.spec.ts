import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { call, expect, openApp, settled, test } from './fixtures'

// Casts every ability in the bundle's spells.json, in each druid form that can cast it, and records what
// each mounts and any notice. Opt-in (ALTROBE_SPELL_SWEEP=1): it takes several minutes. Writes
// report.json and one screenshot per cast, at the moment the most effect models show, to
// ALTROBE_SPELL_SWEEP_OUT (default test-results/spell-sweep).
test.skip(process.env.ALTROBE_STATIC_BUNDLE !== '1', 'no baked bundle: run `bake` or set ALTROBE_BUNDLE_DIR')
test.skip(process.env.ALTROBE_SPELL_SWEEP !== '1', 'set ALTROBE_SPELL_SWEEP=1 to cast every ability')

interface Spell { spellId: number; name: string; classId: number; tree: string; forms: string[]; needsForm: boolean; shiftsTo: string | null }
interface Cast { spellId: number; name: string; classId: number; tree: string; form: string; models: number; peakShown: number; peakAt: number; notices: string[]; problems: string[]; shot: string }

const DRUID = 11
// Druid abilities need a race that can be a druid; every other class casts on the same Orc.
const TAUREN = [6, 0] as const
const ORC = [2, 0] as const

test('every ability casts without a notice, a failed request or a console error', async ({ page, problems }) => {
  test.setTimeout(60 * 60 * 1000)
  const out = process.env.ALTROBE_SPELL_SWEEP_OUT ?? 'test-results/spell-sweep'
  mkdirSync(join(out, 'shots'), { recursive: true })
  await openApp(page)
  // The app's own client, so the list is the one the Spell picker shows.
  const list = await page.evaluate('import("/src/api/client.ts").then((m) => m.getSpells())') as Spell[]
  expect(list.length).toBeGreaterThan(100)

  const casts: Cast[] = []
  let body: readonly [number, number] | null = null
  for (const s of list) {
    const forms = s.classId !== DRUID ? ['caster'] : s.shiftsTo ? ['caster'] : [...(s.needsForm ? [] : ['caster']), ...s.forms]
    const want = s.classId === DRUID ? TAUREN : ORC
    if (body !== want) {
      await call(page, (h, [race, sex]: readonly [number, number]) => h.commands.set_character(race, sex), want)
      body = want
    }
    for (const form of forms) {
      const before = problems.length
      const r = await call(page, (h, a: { id: number; form: string }) => h.commands.set_spell([a.id], a.form), { id: s.spellId, form })
      expect(r.error, `${s.name}: set_spell`).toBeUndefined()
      await page.waitForTimeout(50)
      await settled(page, 1)
      // Step through one cycle (at most 20 s) for the span where the most effect models draw, and shoot its
      // middle: an effect often fades in from nothing as it starts.
      const scan = await call(page, (h) => {
        let peak = 0, at = 0, until = 0, models = 0
        for (let t = 0; t < 20; t += 0.1) {
          h.setTime(t)
          const nodes = h.spellNodes(0)
          models = nodes.length
          const n = nodes.filter((x) => x.shown).length
          if (n > peak) { peak = n; at = until = t } else if (n === peak && until >= t - 0.11) until = t
        }
        at = (at + until) / 2
        h.setTime(at)
        return { peak, at, models }
      })
      const notices = await call(page, (h) => h.store.get().notices.main ?? [])
      const shot = `shots/${s.classId}-${s.spellId}-${form}.png`
      await page.locator('[data-cell="main"]').screenshot({ path: join(out, shot) })
      casts.push({ spellId: s.spellId, name: s.name, classId: s.classId, tree: s.tree, form, models: scan.models, peakShown: scan.peak, peakAt: Math.round(scan.at * 10) / 10, notices, problems: problems.slice(before), shot })
    }
  }
  await call(page, (h) => h.commands.set_spell(null))
  writeFileSync(join(out, 'report.json'), JSON.stringify(casts, null, 2))
  const bad = casts.filter((c) => c.notices.length || c.problems.length)
  expect(bad.map((c) => `${c.name} (${c.spellId}, ${c.form}): ${[...c.notices, ...c.problems].join('; ')}`)).toEqual([])
})
