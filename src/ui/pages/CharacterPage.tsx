import { dropAnimations, dropUnfitAudio } from '../../core/build/cutscenes'
import * as effectsets from '../../core/build/effectsets'
import { GLIDE, RANGE_GRAB, RANGE_GRAB_FLY, WALL_JUMPS } from '../../core/build/moves'
import * as R from '../../core/game/roster'
import * as mapping from '../../core/model/mapping'
import { addedState, auraOff, CHAINED_DODGE_BASES, type Credit, type BaseMoves, baseMovesOf, CUTSCENE_KINDS, defaultStats, fliesOrGlides, FLYERS, PICKUP_BASES, rangeGrabs, STUN_BASES, WALL } from '../../core/package/imperfect'
import type { AutoMap } from '../../core/model/mapping'
import { ColorButton, ImageView, Note } from '../components/common'
import { engine } from '../engine'
import { store, useStore } from '../store'

const ASSET_KEYS: (keyof Credit)[] = ['what', 'by', 'license', 'url']

const bodyLabel = (body: string) => body.charAt(0).toUpperCase() + body.slice(1).toLowerCase()

export function CharacterPage() {
  useStore()
  const s = store
  const c = s.character
  const edited = () => s.touch('character')

  const changeBase = async (key: string) => {
    if (key === c.base) return
    await store.edit(async () => {
      const old = s.game ? s.skeleton(c.base) : null
      const shown = Object.fromEntries(CUTSCENE_KINDS.map((k) => [k, c.cutscenes[k] ?? c.base]))
      const was = c.base
      c.base = key
      const off = effectsets.kept(auraOff(c))
      if (off.length) c.aura.off = off
      else delete c.aura.off
      const grabbed = c.baseMoves.range_grab
      for (const k of Object.keys(c.baseMoves) as (keyof BaseMoves)[]) if (!baseMovesOf(key).includes(k)) delete c.baseMoves[k]
      if (grabbed) {
        for (const id of [...(c.baseMoves.range_grab ? [] : RANGE_GRAB), ...(c.baseMoves.range_grab && fliesOrGlides(c) ? [] : RANGE_GRAB_FLY)]) {
          delete c.moves[id]
          delete c.moveEffects[id]
          delete c.moveReach[id]
          delete c.moveAnims[id]
        }
      }
      for (const [id, from] of Object.entries(c.moves)) if (from === key) delete c.moves[id]
      for (const id of RANGE_GRAB_FLY) if (addedState(c, id) && !c.moves[id]) delete c.moveReach[id]
      if (!FLYERS.includes(key)) delete c.gameplay.flight
      if (!PICKUP_BASES.includes(key)) delete c.gameplay.range_grab
      if (!rangeGrabs(c)) delete c.gameplay.pickup_range
      if (!CHAINED_DODGE_BASES.includes(key)) delete c.gameplay.chained_dodge
      if (c.gameplay.low_energy_stun === STUN_BASES.includes(key)) delete c.gameplay.low_energy_stun
      const dropped = WALL.filter((w) => c.gameplay[w.key] && w.bases.includes(key))
      for (const w of dropped) delete c.gameplay[w.key]
      const on = (w: (typeof WALL)[number]) => Boolean(c.gameplay[w.key]) || w.bases.includes(key)
      if (!on(WALL.find((w) => w.key === 'wall_run')!)) delete c.gameplay.wall_run_up
      if (!WALL.some(on)) delete c.gameplay.wall_dive_range
      const ids = dropped.flatMap((w) => w.states).concat(dropped.length && !WALL.some((w) => c.gameplay[w.key]) ? WALL_JUMPS : [])
      for (const id of ids) {
        delete c.moves[id]
        delete c.moveEffects[id]
      }
      if (c.gameplay.glide && FLYERS.includes(key) && !FLYERS.includes(was)) {
        for (const id of GLIDE) {
          delete c.moves[id]
          delete c.moveEffects[id]
        }
      }
      for (const kind of CUTSCENE_KINDS) if (c.cutscenes[kind] === key) delete c.cutscenes[kind]
      for (const kind of CUTSCENE_KINDS) if (c.cutscenes[kind] === undefined) delete c.cutscenes.effects[kind]
      const reanimated = CUTSCENE_KINDS.filter((k) => (c.cutscenes[k] ?? key) !== shown[k]).flatMap((k) => dropAnimations(c, k))
      if (reanimated.length) store.message(`${reanimated.length} new cutscene animation${reanimated.length === 1 ? '' : 's'} removed: ${reanimated.length === 1 ? 'it was' : 'they were'} made for other cutscenes than ${R.label(key)}'s`)
      if (s.game && Object.keys(c.cutscenes.audio).length) {
        const cat = await s.readCutscenes().catch(() => null)
        const dropped = cat ? CUTSCENE_KINDS.flatMap((kind) => dropUnfitAudio(c, cat, kind)) : []
        if (dropped.length) store.message(`${dropped.length} new cutscene audio track${dropped.length === 1 ? '' : 's'} removed: ${dropped.length === 1 ? 'it does' : 'they do'} not fit ${R.label(key)}'s cutscenes`)
      }
      const next = s.skeleton()
      if (next && old) {
        ;[c.mapping, c.overrides] = mapping.translate(c.mapping, c.overrides, old, next)
        for (const m of c.materials) {
          if (m.bind !== null) {
            const [moved] = mapping.translate(new Map([[m.bind, '']]), new Map(), old, next)
            m.bind = moved.keys().next().value ?? null
          }
        }
      }
      if (s.model && next && next.requiredRoles().some((r) => !c.mapping.has(next.node(r)!))) {
        const auto = await engine.call<AutoMap | null>('autoMap', [key]).catch(() => null)
        if (auto) {
          c.mapping = auto.mapping
          c.overrides = auto.overrides
        }
      }
      const b = s.base()
      if (b && b.stats.length && JSON.stringify(c.stats) === JSON.stringify(defaultStats())) c.stats = { normal: [...b.stats], alt: [...b.altStats] }
      store.touch('mapping')
    })
  }

  const assets = c.credits.assets
  return (
    <div className="page">
      <h3>Names</h3>
      <div className="form">
        <label>Internal name</label>
        <div>
          <input value={c.internalName} maxLength={10} onChange={(e) => {
            const v = e.target.value
            if (/^([A-Za-z][A-Za-z0-9]{0,9})?$/.test(v)) {
              c.internalName = v
              edited()
            }
          }} />
          <Note>1-10 characters. Shorter names use less memory. Must not be one of the game's own characters.</Note>
        </div>
        <label>Display name</label>
        <div>
          <input value={c.displayName} maxLength={16} onChange={(e) => {
            const v = e.target.value.toUpperCase()
            if (/^[A-Z0-9 .'&!-]{0,16}$/.test(v)) {
              c.displayName = v
              edited()
            }
          }} />
          <Note>Up to 16 characters, shown on the select and loading screens.</Note>
        </div>
        <label>Name color</label>
        <div><ColorButton color={c.nameColor} onChange={(v) => { c.nameColor = v; edited() }} /></div>
      </div>

      <h3>Base character</h3>
      <Note>The new character copies the base's moves, animations, sounds, AI and effects. Its model is fitted onto the base's skeleton.</Note>
      <div className="bases">
        {R.keys().map((key) => {
          const b = s.base(key)
          const supported = !s.game || (b?.skeleton ?? null) !== null
          return (
            <button key={key} className={`base ${key === c.base ? 'selected' : ''}`} onClick={() => changeBase(key)}
              title={supported ? '' : `${b?.body ?? ''}: not supported yet`}>
              {b?.icon ? <ImageView image={b.icon} side={40} checker={false} fill /> : <span className="icon-placeholder" />}
              <span className="base-text">
                <span>{R.label(key)}</span>
                {b && <small>{bodyLabel(b.body)} · {b.skeleton ? `${b.skeleton.nodes.length} bones` : 'not supported yet'}</small>}
              </span>
            </button>
          )
        })}
      </div>
      {!s.game && <Note>Choose your game disc to see the base characters' details.</Note>}

      <h3>Credits</h3>
      <Note>Add credits for assets used. Shown to everyone who opens or patches the file.</Note>
      <div className="form">
        <label>Author</label>
        <input value={c.credits.author} onChange={(e) => { c.credits.author = e.target.value; edited() }} />
        <label>Description</label>
        <textarea rows={4} value={c.credits.description} onChange={(e) => { c.credits.description = e.target.value; edited() }} />
      </div>
      <table className="credits">
        <thead><tr><th>What</th><th>By</th><th>License</th><th>Link</th><th /></tr></thead>
        <tbody>
          {assets.map((a, r) => (
            <tr key={r}>
              {ASSET_KEYS.map((k) => (
                <td key={k}><input value={a[k]} onChange={(e) => { a[k] = e.target.value; edited() }} /></td>
              ))}
              <td><button className="small" onClick={() => { assets.splice(r, 1); edited() }}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row"><button onClick={() => { assets.push({ what: '', by: '', license: '', url: '' }); edited() }}>Add credit</button></div>
    </div>
  )
}