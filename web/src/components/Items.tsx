import { useEffect, useState } from 'react'
import { ApiError, getNotableSets, getPopularWeapons, getSetPieces, searchSets, textureUrl } from '../api/client'
import type { ItemSearchResult, ItemSetResult, SetGroup, WeaponGroup } from '../api/types'
import { commands, store, useEditing, useFindClass } from '../app-state'
import { characterLook, replacedSetSlots, setPieceSlots } from '../commands'
import { classChoices } from '../identity/identity'
import { characterLabel, QUALITY_NAMES, SLOT_LABELS } from '../labels'
import type { Look } from '../look/look'
import { rememberItems, setNotices, useStore } from '../store'
import { otherSlots, SLOT_ORDER, type SlotName } from '../viewer/dress'
import { SEARCH_HINT, searchText } from './search-query'
import { mergeWeaponGroups, readSetPrefs, setDetails, setQuality, type SetPrefs, weaponView, type WeaponView, withoutNotable, writeSetPrefs } from './sets'

const PAGE = 50

export function ItemIcon({ build, fileDataId, quality }: { build: string; fileDataId?: number; quality?: number }) {
  const [failed, setFailed] = useState(false)
  const cls = `icon q${quality ?? 1}`
  // Icons are ordinary converted textures; an install that has not converted one gets a blank tile.
  if (!fileDataId || failed) return <span className={`${cls} blank`} aria-hidden="true" />
  return <img className={cls} src={textureUrl(build, fileDataId)} alt="" width={32} height={32} loading="lazy" onError={() => setFailed(true)} />
}

/** The Find panel: whole sets (shown first: most visitors start from a set), popular weapons, or single items. */
export function ItemSearch({ build }: { build: string }) {
  const [mode, setMode] = useState<'sets' | 'weapons' | 'items'>('sets')
  // A slot clicked on the character screen switches to item search for that slot.
  const findSlot = useStore(store, (s) => s.findSlot)
  const [seenFind, setSeenFind] = useState(findSlot?.n)
  if (findSlot && findSlot.n !== seenFind) { setSeenFind(findSlot.n); setMode('items') }
  return (
    <section className="panel search" aria-label="Find">
      <h2>Find {mode}</h2>
      <EditingNote verb="Equipping on" />
      <div className="segmented find-mode" role="radiogroup" aria-label="Find">
        {(['sets', 'weapons', 'items'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}>{m}</button>
        ))}
      </div>
      {mode === 'items' ? <SingleItemSearch build={build} /> : mode === 'weapons' ? <PopularWeapons build={build} /> : <SetSearch build={build} />}
    </section>
  )
}

/** With several characters on screen, who the panel changes; clicking a character on screen picks another. */
export function EditingNote({ verb }: { verb: string }) {
  const { look: editing, index } = useEditing()
  const others = useStore(store, (s) => s.look.compare.length)
  const characters = useStore(store, (s) => s.characters)
  if (!others) return null
  return (
    <p className="small editing-note">
      {verb} <strong>{characterLabel(characters, editing.race, editing.sex, editing.models, editing.form)}</strong>{index === 0 ? ' (main)' : ''}.{' '}
      {index > 0 && <button type="button" className="link" onClick={() => commands.select(0)}>Edit the main character</button>}
    </p>
  )
}

function SetSearch({ build }: { build: string }) {
  const [q, setQ] = useState('')
  const [sets, setSets] = useState<ItemSetResult[]>([])
  const [groups, setGroups] = useState<SetGroup[]>([])
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [prefs, setPrefsState] = useState(() => readSetPrefs(storage()))
  const race = useEditing().look.race
  const characters = useStore(store, (s) => s.characters)
  const anyClass = useStore(store, (s) => s.anyClass)
  const classes = classChoices(characters, race, anyClass)
  const [classId, setClassId] = useFindClass()
  const browsing = q.trim() === '' && prefs.notableFirst
  const setPrefs = (next: SetPrefs) => { setPrefsState(next); writeSetPrefs(storage(), next) }

  useEffect(() => {
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      setState('loading')
      const notable = browsing ? getNotableSets(race, classId || undefined) : Promise.resolve([])
      Promise.all([searchSets({ q: q.trim(), limit: 30 }, ctrl.signal), notable]).then(([r, g]) => {
        if (ctrl.signal.aborted) return
        setSets(r)
        setGroups(g)
        setState('idle')
      }, (e) => {
        if (ctrl.signal.aborted) return
        setState('error')
        setNotices(store, 'search', [`set search failed: ${e instanceof ApiError ? e.message : String(e)}`])
      })
    }, 250)
    return () => { clearTimeout(t); ctrl.abort() }
  }, [q, browsing, race, classId])

  const equip = async (s: ItemSetResult) => {
    rememberItems(store, s.pieces.map((p) => ({ itemId: p.itemId, name: p.name, slot: p.slot, quality: p.quality, iconFileDataId: p.iconFileDataId })))
    const pieces = s.pieces.map((p) => ({ slot: p.slot, itemId: p.itemId }))
    let clear: string[] = []
    if (prefs.replace) {
      const { look, selected } = store.get()
      try { clear = replacedSetSlots(characterLook(look, selected).items, pieces, new Set(await getSetPieces())) } catch { /* equip without replacing */ }
    }
    commands.edit.equip_items(pieces, clear)
  }
  const others = browsing ? withoutNotable(sets, groups) : sets
  return (
    <>
      <div className="search-controls">
        <input type="search" placeholder="Set name, piece name or set ID" aria-label="Search sets" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Class" value={classId} onChange={(e) => setClassId(Number(e.target.value))} disabled={!browsing}>
          <option value={0}>All classes</option>
          {classes.map((c) => <option key={c.classId} value={c.classId}>{c.name}</option>)}
        </select>
      </div>
      <div className="set-options small">
        <label><input type="checkbox" checked={prefs.notableFirst} onChange={(e) => setPrefs({ ...prefs, notableFirst: e.target.checked })} /> Notable sets first</label>
        <label><input type="checkbox" checked={prefs.replace} onChange={(e) => setPrefs({ ...prefs, replace: e.target.checked })} /> Replace the previous set</label>
      </div>
      <div aria-live="polite" aria-busy={state === 'loading'}>
        {browsing && groups.map((g) => (
          <div key={g.group}>
            <h3 className="result-group">{g.group}</h3>
            <SetList build={build} sets={g.sets} onPick={equip} />
          </div>
        ))}
        {browsing && groups.length > 0 && others.length > 0 && <h3 className="result-group">All other sets</h3>}
        <SetList build={build} sets={others} onPick={equip} />
      </div>
      {state === 'idle' && sets.length === 0 && groups.length === 0 && <p className="muted small">No sets match.</p>}
      {state === 'loading' && <p className="muted small">Searching…</p>}
    </>
  )
}

function SetList({ build, sets, onPick }: { build: string; sets: ItemSetResult[]; onPick: (s: ItemSetResult) => void }) {
  const quality = setQuality
  return (
    <ul className="results">
      {sets.map((s) => (
        <li key={s.setId}>
          <button type="button" className="result" onClick={() => onPick(s)} title={s.pieces.map((p) => p.name).join('\n')}>
            <ItemIcon build={build} fileDataId={s.pieces[0]?.iconFileDataId} quality={quality(s)} />
            <span className="result-text">
              <span className={`qname q${quality(s)}`}>{s.name}</span>
              <span className="muted small">{setDetails(s)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

// localStorage, or null where the browser blocks it.
function storage(): Storage | null {
  try { return window.localStorage } catch { return null }
}

/** One item result: click to equip it in its slot, with a button for each other slot it fits (Off hand). */
function ItemRow({ build, r }: { build: string; r: ItemSearchResult }) {
  return (
    <li>
      <button type="button" className="result" onClick={() => commands.edit.equip_item(r.slot, r.itemId)}
        title={`Equip in ${SLOT_LABELS[r.slot as SlotName] ?? r.slot}`}>
        <ItemIcon build={build} fileDataId={r.iconFileDataId} quality={r.quality} />
        <span className="result-text">
          <span className={`qname q${r.quality}`}>{r.name}</span>
          <span className="muted small">
            {SLOT_LABELS[r.slot as SlotName] ?? r.slot} · {r.itemId}{r.unnamed ? ' · unnamed in this build' : ''}{r.internal ? ' · dev or NPC item' : ''}
            {r.newInForever && <span className="badge">New in Forever</span>}
          </span>
        </span>
      </button>
      {otherSlots(r).map((slot) => (
        <button key={slot} type="button" className="link small" onClick={() => commands.edit.equip_item(slot, r.itemId)}
          title={`Equip ${r.name} in ${SLOT_LABELS[slot]}`}>
          {SLOT_LABELS[slot]}
        </button>
      ))}
    </li>
  )
}

/** The Weapons tab: popular weapons for the character's class (Identity panel), or with no class, for every class its race can be. */
function PopularWeapons({ build }: { build: string }) {
  // The lists shown and what they are for; while that differs, the new lists are loading.
  const [shown, setShown] = useState<{ key: string; groups: WeaponGroup[] } | null>(null)
  const race = useEditing().look.race
  const characters = useStore(store, (s) => s.characters)
  const anyClass = useStore(store, (s) => s.anyClass)
  const classes = classChoices(characters, race, anyClass)
  const [classId, setClassId] = useFindClass()
  // All classes is every class this race can be, merged.
  const ids = classId ? [classId] : classes.map((c) => c.classId)
  const key = ids.join()

  useEffect(() => {
    let live = true
    Promise.all(key.split(',').filter(Boolean).map((id) => getPopularWeapons(Number(id)))).then((lists) => {
      if (!live) return
      const groups = mergeWeaponGroups(lists)
      rememberItems(store, groups.flatMap((g) => g.items))
      setShown({ key, groups })
    }, (e) => {
      if (live) setNotices(store, 'search', [`popular weapons failed: ${e instanceof ApiError ? e.message : String(e)}`])
    })
    return () => { live = false }
  }, [key])

  const busy = shown?.key !== key
  const [view, setView] = useState<WeaponView>('classic')
  const groups = weaponView(shown?.groups ?? [], view)
  return (
    <>
      <div className="segmented weapon-view" role="radiogroup" aria-label="Weapons from">
        {([['classic', 'Classic'], ['forever', 'New in Forever']] as const).map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)}>{label}</button>
        ))}
      </div>
      <div className="search-controls">
        <select aria-label="Class" value={classId} onChange={(e) => setClassId(Number(e.target.value))}>
          <option value={0}>All classes</option>
          {classes.map((c) => <option key={c.classId} value={c.classId}>{c.name}</option>)}
        </select>
      </div>
      <div aria-live="polite" aria-busy={busy}>
        {groups.map((g) => (
          <div key={g.group}>
            <h3 className="result-group">{g.group}</h3>
            <ul className="results">{g.items.map((r) => <ItemRow key={r.itemId} build={build} r={r} />)}</ul>
          </div>
        ))}
      </div>
      {!busy && groups.length === 0 && <p className="muted small">{view === 'forever' ? 'No weapons new in Forever for this class.' : 'No popular weapons for this class yet.'}</p>}
    </>
  )
}

function SingleItemSearch({ build }: { build: string }) {
  const [q, setQ] = useState('')
  const [slot, setSlot] = useState('')
  const [quality, setQuality] = useState('')
  // Items the game files and cmangos leave unnamed (Season of Discovery-era IDs) stay out unless asked for.
  const [unnamed, setUnnamed] = useState(false)
  // Only items Forever added (ItemCatalog's newInForever).
  const [onlyNew, setOnlyNew] = useState(false)
  const [results, setResults] = useState<ItemSearchResult[]>([])
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [more, setMore] = useState(false)
  const [offset, setOffset] = useState(0)
  // A slot clicked on the character screen becomes the slot filter.
  const findSlot = useStore(store, (s) => s.findSlot)
  const [seenFind, setSeenFind] = useState(findSlot?.n)
  if (findSlot && findSlot.n !== seenFind) { setSeenFind(findSlot.n); setOffset(0); setSlot(findSlot.slot) }

  const text = searchText(q, { slot, quality, newInForever: onlyNew })

  useEffect(() => {
    if (text === null) return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      setState('loading')
      commands.search_items({ q: text, slot, quality: quality === '' ? undefined : Number(quality), limit: PAGE + 1, offset,
        ...(unnamed ? { unnamed: 1 as const } : {}), ...(onlyNew ? { newInForever: 1 as const } : {}) })
        .then((r) => {
          if (ctrl.signal.aborted) return
          rememberItems(store, r)
          setMore(r.length > PAGE)
          setResults((prev) => (offset === 0 ? r.slice(0, PAGE) : [...prev, ...r.slice(0, PAGE)]))
          setState('idle')
        }, (e) => {
          if (ctrl.signal.aborted) return
          setState('error')
          setNotices(store, 'search', [`item search failed: ${e instanceof ApiError ? e.message : String(e)}`])
        })
    }, 250)
    return () => { clearTimeout(t); ctrl.abort() }
  }, [text, slot, quality, offset, unnamed, onlyNew])

  // Results from an earlier query stay in state; with no query nothing is shown.
  const shown = text === null ? [] : results
  const busy = text !== null && state === 'loading'
  const reset = <T,>(set: (v: T) => void) => (v: T) => { setOffset(0); set(v) }

  return (
    <>
      <div className="search-controls">
        <input type="search" placeholder="Search by name or ID" aria-label="Search items by name or ID" value={q} onChange={(e) => reset(setQ)(e.target.value)} />
        <select aria-label="Slot" value={slot} onChange={(e) => reset(setSlot)(e.target.value)}>
          <option value="">Any slot</option>
          {SLOT_ORDER.map((s) => <option key={s} value={s}>{SLOT_LABELS[s]}</option>)}
        </select>
        <select aria-label="Quality" value={quality} onChange={(e) => reset(setQuality)(e.target.value)}>
          <option value="">Any quality</option>
          {QUALITY_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
        </select>
      </div>
      <div className="set-options small">
        <label><input type="checkbox" checked={onlyNew} onChange={(e) => reset(setOnlyNew)(e.target.checked)} /> New in Forever</label>
        <label><input type="checkbox" checked={unnamed} onChange={(e) => reset(setUnnamed)(e.target.checked)} /> Show unnamed items</label>
      </div>
      <ul className="results" aria-live="polite" aria-busy={busy}>
        {shown.map((r) => <ItemRow key={r.itemId} build={build} r={r} />)}
      </ul>
      {text === null && <p className="muted small">{SEARCH_HINT}</p>}
      {text !== null && state === 'idle' && results.length === 0 && <p className="muted small">No items match.</p>}
      {busy && <p className="muted small">Searching…</p>}
      {text !== null && more && !busy && <button type="button" onClick={() => setOffset(offset + PAGE)}>Show more</button>}
    </>
  )
}

const WEAPON_SLOTS: SlotName[] = ['mainhand', 'offhand']

/** Quick ways back to bare characters, for everyone on screen: set pieces, weapons, the animation, or all of it. */
export function ClearButtons({ look }: { look: Look }) {
  const outfits = [look.items, ...look.compare.flatMap((c) => (c.items ? [c.items] : []))]
  const worn = outfits.some((items) => Object.keys(items).length > 0)
  const moving = !!look.anim || look.compare.some((c) => c.anim && c.anim !== 'Stand')
  const clearSetPieces = async () => {
    try {
      const pieces = new Set(await getSetPieces())
      commands.unequip_everyone((items) => setPieceSlots(items, pieces))
    } catch (e) {
      setNotices(store, 'search', [`couldn't load the set pieces: ${e instanceof ApiError ? e.message : String(e)}`])
    }
  }
  return (
    <div className="clear-buttons">
      <button type="button" disabled={!worn} onClick={clearSetPieces}>Clear set pieces</button>
      <button type="button" disabled={!outfits.some((items) => WEAPON_SLOTS.some((s) => items[s]))} onClick={() => commands.unequip_everyone(WEAPON_SLOTS)}>Clear weapons</button>
      <button type="button" disabled={!moving} onClick={() => commands.stand_everyone()}>Clear animation</button>
      <button type="button" disabled={!worn && !moving && !look.mount && !look.compare.length} onClick={() => commands.clear_all()}>Clear all</button>
    </div>
  )
}
