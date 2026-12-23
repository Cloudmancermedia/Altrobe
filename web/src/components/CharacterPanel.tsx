import { useEffect, useState } from 'react'
import { getSpells } from '../api/client'
import type { AnimationInfo, CharactersResponse, ModelSet, SpellInfo } from '../api/types'
import { commands, useEditing } from '../app-state'
import { useAnimations, useBaseLook, useForms, useItemSubclass, useMounts } from '../hooks'
import { animationPresets } from '../presets'
import { ANIMATION_GROUPS, animationGroup, animationLabel, animationOrder, FORM_LABELS, formChoiceLabel, formGroups, mountGroups, mountLabel, pickCharacter, racesByFaction, sexLabel, spellGroups, spellLabel, type Faction } from '../labels'
import { MAX_SPELLS, VIEWS, type Form, type Look, type SpellForm } from '../look/look'
import { canCastIn, chainForm, hasTwoHand } from '../spells/spells'
import { formChoiceFor } from '../viewer/form'
import { companionChoices, panelOptions } from '../viewer/customize'
import { EditingNote } from './Items'

const FACTION_LABELS: Record<Faction, string> = { alliance: 'Alliance', horde: 'Horde', neutral: 'Other' }

export function CharacterPicker({ characters, race, sex, models, form, onChange, idPrefix }: {
  characters: CharactersResponse; race: number; sex: number; models: ModelSet; form?: Form
  onChange: (race: number, sex: 0 | 1, models: ModelSet, form?: Form) => void; idPrefix: string
}) {
  const r = characters.races.find((x) => x.race === race)
  const s = r?.sexes.find((x) => x.sex === sex)
  const forms = useForms()
  return (
    <div className="picker">
      <label htmlFor={`${idPrefix}-race`}>Race</label>
      <select
        id={`${idPrefix}-race`}
        // A form's option is "cat:4"; a race's body is its ID.
        value={form ? `${form}:${race}` : race}
        onChange={(e) => {
          const [f, id] = e.target.value.includes(':') ? e.target.value.split(':') : [undefined, e.target.value]
          const next = characters.races.find((x) => x.race === Number(id))!
          const p = pickCharacter(next, sex, models)
          if (p) onChange(next.race, p.sex, p.models, f as Form | undefined)
        }}
      >
        {racesByFaction(characters.races).map((g) => (
          <optgroup key={g.faction} label={FACTION_LABELS[g.faction]}>
            {g.races.map((x) => {
              const any = x.sexes.some((s) => s.hd || s.sd)
              return <option key={x.race} value={x.race} disabled={!any}>{x.name}{any ? '' : ' (no data)'}</option>
            })}
          </optgroup>
        ))}
        {forms && formGroups(characters.races, forms.forms).map((g) => (
          <optgroup key={g.form} label={g.label}>
            {g.races.map((x) => <option key={x.race} value={`${g.form}:${x.race}`}>{x.name} {FORM_LABELS[g.form]}</option>)}
          </optgroup>
        ))}
      </select>

      {/* A form has no sex or model set to pick. */}
      {!form && <>
      <span className="label">Sex</span>
      <div className="segmented" role="radiogroup" aria-label="Sex">
        {([0, 1] as const).map((v) => {
          const entry = r?.sexes.find((x) => x.sex === v)
          const ok = !!entry && (entry.hd || entry.sd)
          return (
            <button key={v} type="button" role="radio" aria-checked={sex === v} disabled={!ok}
              onClick={() => entry && onChange(race, v, entry[models] ? models : entry.hd ? 'hd' : 'sd')}>
              {sexLabel(v)}
            </button>
          )
        })}
      </div>

      <span className="label">Models</span>
      <div className="segmented" role="radiogroup" aria-label="Models">
        {(['hd', 'sd'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={models === m} disabled={!s?.[m]}
            title={s?.[m] ? undefined : `No ${m.toUpperCase()} model for this character`}
            onClick={() => onChange(race, sex as 0 | 1, m)}>
            {m.toUpperCase()}
          </button>
        ))}
      </div>
      </>}
    </div>
  )
}

export function CharacterPanel({ characters, look }: { characters: CharactersResponse; look: Look }) {
  const editing = useEditing().look
  const race = characters.races.find((r) => r.race === editing.race)
  const animations = useAnimations(editing) ?? []
  const riding = !editing.form && editing.mount !== undefined
  return (
    <section className="panel" aria-labelledby="character-heading">
      <h2 id="character-heading">Character</h2>
      <EditingNote verb="Editing" />
      <CharacterPicker characters={characters} race={editing.race} sex={editing.sex} models={editing.models} form={editing.form} idPrefix="main"
        onChange={(r, s, m, f) => commands.edit.set_character(r, s, m, f)} />
      {race && race.classes.length > 0 && !editing.form && (
        <p className="muted small">Classes: {race.classes.map((c) => c.name).join(', ')}</p>
      )}
      <div className="picker">
        <label htmlFor="cam-view">View</label>
        <select id="cam-view" value={look.cam.view} onChange={(e) => commands.set_view(e.target.value)}>
          {VIEWS.map((v) => <option key={v} value={v}>{v[0].toUpperCase() + v.slice(1)}</option>)}
        </select>
      </div>
      <div className="actions">
        <button type="button" className="auto-rotate" aria-pressed={!!editing.autoRotate} onClick={() => commands.edit.set_auto_rotate(!editing.autoRotate)}
          title="Turn slowly, a full turn every 30 seconds; off, back to the front. Dragging still turns the view.">Auto-rotate</button>
      </div>
      {animations.length > 0 && (
        <div className="picker">
          <label htmlFor="anim">Animation</label>
          <select id="anim" value={editing.anim ?? 'Stand'} onChange={(e) => commands.edit.set_animation(e.target.value, animations)}>
            {ANIMATION_GROUPS.map((group) => {
              const inGroup = animations.filter((a) => animationGroup(a.name) === group)
                .sort((x, y) => animationOrder(x.name) - animationOrder(y.name) || animationLabel(x.name).localeCompare(animationLabel(y.name)))
              return inGroup.length > 0 && (
                <optgroup key={group} label={group}>
                  {inGroup.map((a) => <option key={a.id} value={a.name}>{animationLabel(a.name, riding)}</option>)}
                </optgroup>
              )
            })}
          </select>
        </div>
      )}
      <AnimationPresets look={editing} animations={animations} />
      <SpellPicker characters={characters} look={look} />
    </section>
  )
}

/**
 * The edited character's mount: any race rides any mount. Hidden when the build has none; in a druid
 * form it says why there is no picker. Dismount shows while mounted: On foot is easy to miss at the top
 * of a long list.
 */
export function MountPanel() {
  const editing = useEditing().look
  const mounts = useMounts()
  if (!mounts?.mounts.length) return null
  return (
    <section className="panel" aria-labelledby="mount-heading">
      <h2 id="mount-heading">Mount</h2>
      <EditingNote verb="Mounting" />
      {editing.form ? <p className="muted small">Druid forms can't ride. Pick a race instead of a form under Character to choose a mount.</p> : (
        <div className="picker">
          <label htmlFor="mount">Ride</label>
          <select id="mount" value={editing.mount ?? ''} onChange={(e) => commands.edit.set_mount(e.target.value ? Number(e.target.value) : null)}>
            <option value="">On foot</option>
            {mountGroups(mounts.mounts).map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.mounts.map((m) => <option key={m.mountId} value={m.mountId} disabled={m.locked}>{mountLabel(m, mounts.mounts)}</option>)}
              </optgroup>
            ))}
          </select>
          {editing.mount != null && <button type="button" className="dismount" onClick={() => commands.edit.set_mount(null)}>Dismount</button>}
        </div>
      )}
    </section>
  )
}

/** One-click animations for the edited character. The playing one shows pressed; pressing it again stands. */
function AnimationPresets({ look, animations }: { look: Look; animations: AnimationInfo[] }) {
  const subclass = useItemSubclass(look.items.mainhand, look.race, look.sex, look.models)
  const rangedSubclass = useItemSubclass(look.items.ranged, look.race, look.sex, look.models)
  const presets = animationPresets(animations, subclass, rangedSubclass, look.form, !look.form && look.mount !== undefined)
  if (!presets.length) return null
  return (
    <div className="actions presets" role="group" aria-label="Quick animations">
      {presets.map((p) => {
        // Stand is on when nothing else plays; pressing any pressed button stands.
        const on = p.animation === 'Stand' ? !look.anim || look.anim === 'Stand' : look.anim === p.animation
        return (
          <button key={p.animation} type="button" aria-pressed={on} onClick={() => commands.edit.set_animation(on ? 'Stand' : p.animation, animations)}>
            {p.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Cast a spell: the abilities of the character's class (Identity panel), or every class's, grouped by
 * class, when no class is picked, each sorted by name. A druid's are grouped by the form that casts them,
 * and picking one casts it in that form. A chain adds a picker per spell, the later ones
 * listing only what the chain's form can cast. Casting replaces the animation (Phase 3 — Spell Casts Spec).
 */
function SpellPicker({ characters, look }: { characters: CharactersResponse; look: Look }) {
  const [spells, setSpells] = useState<SpellInfo[]>([])
  useEffect(() => { getSpells().then(setSpells, () => setSpells([])) }, [])
  if (spells.length === 0) return null
  const classId = look.identity?.classId
  const classNames = new Map(characters.races.flatMap((r) => r.classes).map((c) => [c.classId, c.name]))
  // The list comes ordered by class; spellGroups sorts each group by name.
  const list = spells.filter((s) => !classId || s.classId === classId)
  const className = classId ? undefined : (id: number) => classNames.get(id) ?? `Class ${id}`
  const find = (id: number) => spells.find((s) => s.spellId === id || s.ranks.includes(id))
  const chain = look.spell ?? []
  const infos = chain.map(find).filter((s): s is SpellInfo => !!s)
  // The form the chain shows; travel casts nothing, so its later pickers list nothing.
  const castIn: Form | 'caster' = chainForm(infos, look.form, look.spellForm) ?? 'caster'
  // A druid spell's option names its form group: the first spell's is the one it was picked from (a
  // shapeshift is cast from caster form), the later ones' the chain's form.
  const value = (id: number, first: boolean) => {
    const s = find(id)
    if (!s) return '0'
    if (s.classId !== 11) return `${s.spellId}${look.spellTwoHand && hasTwoHand(s) ? ':2h' : ''}`
    const picked = look.spellForm && canCastIn(s, look.spellForm === 'caster' ? undefined : look.spellForm) ? look.spellForm : undefined
    return `${s.spellId}:${first ? picked ?? (s.shiftsTo ? 'caster' : castIn) : castIn}`
  }
  const parse = (v: string) => {
    const [id, tail] = v.split(':')
    const twoHand = tail === '2h'
    return { id: Number(id) || 0, form: twoHand ? undefined : tail as SpellForm | undefined, twoHand }
  }
  // Picking either version of an ability with one sets the chain's hand; other picks keep it.
  const handFor = (id: number, twoHand: boolean) => {
    const s = find(id)
    return s && hasTwoHand(s) ? twoHand : look.spellTwoHand
  }
  // The first spell sets the chain's form; later spells that form can't cast drop out.
  const pickFirst = (v: string) => {
    const { id, form, twoHand } = parse(v)
    if (!id) return commands.set_spell(chain.slice(1), look.spellForm, look.spellTwoHand)
    const first = find(id)!
    const f = chainForm([first], look.form, form)
    commands.set_spell([id, ...chain.slice(1).filter((x) => { const s = find(x); return !s || canCastIn(s, f) })], form, handFor(id, twoHand))
  }
  const pickNext = (i: number, v: string) => {
    const { id, twoHand } = parse(v)
    const next = [...chain]
    if (id) next[i] = id
    else next.splice(i, 1)
    commands.set_spell(next, look.spellForm, id ? handFor(id, twoHand) : look.spellTwoHand)
  }
  const options = (castIn?: Form | 'caster') => spellGroups(list, { className, castIn }).map((g) => (
    <optgroup key={g.label} label={g.label}>
      {g.options.map((o) => <option key={o.value} value={o.value}>{spellLabel(o)}</option>)}
    </optgroup>
  ))
  return (
    <>
      {(chain.length < MAX_SPELLS ? [...chain, 0] : chain).map((id, i) => (
        <div className="picker" key={i}>
          <label htmlFor={i ? `spell${i}` : 'spell'}>{i ? 'Then' : 'Spell'}</label>
          <select id={i ? `spell${i}` : 'spell'} value={id ? value(id, i === 0) : '0'} onChange={(e) => (i ? pickNext(i, e.target.value) : pickFirst(e.target.value))}>
            <option value="0">{i && i === chain.length ? 'Nothing after' : 'No spell'}</option>
            {options(i ? castIn : undefined)}
          </select>
        </div>
      ))}
    </>
  )
}

export function CustomizationPanel() {
  const look = useEditing().look
  const changed = Object.keys(look.custom).length > 0
  const baseLook = useBaseLook(look.race, look.sex, look.models, !look.form)
  if (look.form) return <FormColorPanel look={look} />
  if (!baseLook) return null
  // Checked against the edited character's own options, which differ by race and sex.
  const choices = baseLook.options ?? null
  const options = panelOptions(baseLook)

  return (
    <section className="panel" aria-labelledby="custom-heading">
      <h2 id="custom-heading">Customization</h2>
      <div className="actions">
        <button type="button" onClick={() => commands.edit.randomize_customization(choices)} title="Pick a random choice for every option">
          <span aria-hidden="true">🎲</span> Randomize
        </button>
        <button type="button" onClick={() => commands.edit.reset_customization()} disabled={!changed}>Reset to defaults</button>
      </div>
      {options.map((o) => {
        const value = look.custom[String(o.optionId)] ?? o.defaultChoiceId ?? o.choices[0].choiceId
        const current = o.choices.find((c) => c.choiceId === value)
        const id = `opt-${o.optionId}`
        return (
          <div className="picker" key={o.optionId}>
            <label htmlFor={id}>{o.name}</label>
            <div className="choice">
              {current?.swatch && <span className="swatch" style={{ background: current.swatch }} aria-hidden="true" />}
              <select id={id} value={value} onChange={(e) => {
                const choiceId = Number(e.target.value)
                commands.edit.set_customization(o.optionId, choiceId, choices)
                // A tattoo or face paint pattern shows only in a color; one in no color gets the first.
                for (const [opt, pick] of Object.entries(companionChoices(choices ?? [], look.custom, o.optionId, choiceId))) commands.edit.set_customization(Number(opt), pick, choices)
              }}>
                {o.choices.map((c, i) => (
                  <option key={c.choiceId} value={c.choiceId}>
                    {c.name || `#${i + 1}`}{c.choiceId === o.defaultChoiceId ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )
      })}
    </section>
  )
}

/** A druid form's one customization: its color, which can be the Classic model. */
function FormColorPanel({ look }: { look: Look }) {
  const forms = useForms()
  const found = forms && formChoiceFor(forms, look)
  if (!found) return null
  return (
    <section className="panel" aria-labelledby="custom-heading">
      <h2 id="custom-heading">Customization</h2>
      <div className="picker">
        <label htmlFor="form-color">Color</label>
        <select id="form-color" value={found.choice.choiceId} onChange={(e) => commands.edit.set_form_color(Number(e.target.value))}>
          {found.look.choices.map((c) => <option key={c.choiceId} value={c.choiceId}>{formChoiceLabel(c, found.look.defaultChoiceId)}</option>)}
        </select>
      </div>
    </section>
  )
}
