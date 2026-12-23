import { CATEGORIES, type Catalog, MOVE_IDS, MOVES } from '../../core/build/moves'
import * as budget from '../../core/build/budget'
import * as projectileswap from '../../core/build/projectileswap'
import { holdable, NO_MOTION, propBones } from '../../core/build/props'
import { formatG } from '../../core/format'
import { label } from '../../core/game/roster'
import { defaultGrenade, defaultPropShot, type Grenade, GRENADE_DAMAGE, GRENADE_EXPLOSIONS, GRENADE_FUSE, GRENADE_THROWS, grenadeTakenBones, PROJECTILE_BASES,
  type PropShot, SHOT_DAMAGE, SHOT_MOVES_MAX } from '../../core/package/imperfect'
import { ColorButton, Note, NumberInput, OptionCard, ToggleCard } from '../components/common'
import { grenadeThrowable } from '../projectiles'
import { store, useStore } from '../store'

function setGrenade(next: Grenade | null) {
  store.character.grenade = next
  store.touch('character')
}

export function GrenadeCard({ cat }: { cat: Catalog }) {
  const s = useStore()
  const c = store.character
  const sk = store.skeleton()
  const free = sk ? propBones(sk) : []
  const taken = grenadeTakenBones(c)
  const unused = free.filter((b) => !taken.has(b))
  const g = c.grenade
  const bytes = g ? budget.fromFigures(s.baseDetails()?.effects).grenade(g.explosion) : 0
  const boneName = (b: number) => sk?.nodes[b]?.name ?? `bone ${b}`
  const set = (more: Partial<Grenade>) => setGrenade({ ...g!, ...more })
  const offered = MOVES.filter((m) => holdable(m.id) && !NO_MOTION.has(m.id) && !g?.moves.includes(m.id) && grenadeThrowable(cat, m))
  const withMoves = (d: Grenade) => ({ ...d, moves: d.moves.filter((id) => grenadeThrowable(cat, MOVE_IDS.get(id)!)) })
  const missing = (id: string) => { const m = MOVE_IDS.get(id); return m !== undefined && !grenadeThrowable(cat, m) }
  if (!free.length) return <OptionCard plain head="Grenade" note={`${label(c.base)}'s skeleton has no prop bones to hold a grenade on.`} />
  return (
    <ToggleCard title="Grenade" checked={g !== null} disabled={!g && !unused.length} onChange={(on) => setGrenade(on ? withMoves(defaultGrenade(unused[0])) : null)}
      note={!g && !unused.length ? 'Every prop bone is taken.' : undefined}>
      {g && <>
        <Note>
          Throws the part of the model fixed to a prop bone as a grenade.
          Fix the grenade's part of the model to the bone on the Materials page. Each move throws it at its shot time, or at an imported clip's shot time, set on the Moves page.
        </Note>
        <div className="row">
          <label>Game bone</label>
          <select value={g.bone} onChange={(e) => set({ bone: Number(e.target.value) })}>
            {free.map((b) => <option key={b} value={b} disabled={b !== g.bone && taken.has(b)}>{b} {boneName(b)}{taken.has(b) ? ` (${taken.get(b)})` : ''}</option>)}
          </select>
          <label>Explosion</label>
          <select value={g.explosion} onChange={(e) => set({ explosion: e.target.value })}>
            {Object.entries(GRENADE_EXPLOSIONS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}
          </select>
        </div>
        <div className="row">
          <label>Fuse</label>
          <input type="range" min={GRENADE_FUSE[0]} max={GRENADE_FUSE[1]} step={100} value={g.fuse} onChange={(e) => set({ fuse: Number(e.target.value) })} />
          <span>{formatG(g.fuse / 1000)} s</span>
          <label>Hit damage</label>
          <NumberInput min={GRENADE_DAMAGE[0]} max={GRENADE_DAMAGE[1]} step={1} value={g.damage} onChange={(v) => set({ damage: Math.round(v) })} />
          {bytes > 0 && <span className="muted">explosion effect: {formatG(Math.round(bytes / 102.4) / 10)} KB of the effect budget</span>}
        </div>
        <h4>Thrown by</h4>
        {g.moves.length > 0 && (
          <table className="gameplay grid">
            <tbody>{g.moves.map((id) => (
              <tr key={id}>
                <td>{MOVE_IDS.get(id)?.label ?? id}</td>
                <td><button className="small" onClick={() => set({ moves: g.moves.filter((m) => m !== id) })}>Remove</button>{missing(id) && <span className="muted"> no animation on {label(c.base)}</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {g.moves.length < GRENADE_THROWS && (
          <div className="row">
            <select value="" onChange={(e) => e.target.value && set({ moves: [...g.moves, e.target.value] })}>
              <option value="">Add a move...</option>
              {CATEGORIES.map((cat) => {
                const list = offered.filter((m) => m.category === cat)
                return list.length ? <optgroup key={cat} label={cat}>{list.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup> : null
              })}
            </select>
          </div>
        )}
      </>}
    </ToggleCard>
  )
}

interface Donor {
  base: string
  color: string
  alt_color: string
}

// The projectile picker, shared by the swap and the shot.
export function DonorPicker({ p, onChange }: { p: Donor; onChange: (next: Partial<Donor>) => void }) {
  const models = projectileswap.MODELED.includes(p.base)
  return <>
    <div className="form">
      <label>Projectile</label>
      <select value={p.base} onChange={(ev) => onChange({ base: ev.target.value })}>
        {PROJECTILE_BASES.map((k) => <option key={k} value={k}>{projectileswap.DONORS[k].label}</option>)}
      </select>
      <label>Costume 1 color</label>
      <ColorButton color={p.color} alpha onChange={(v) => onChange({ color: v })} />
      <label>Costume 2 color</label>
      <ColorButton color={p.alt_color} alpha onChange={(v) => onChange({ alt_color: v })} />
    </div>
    <Note>
      The color sets the shot's hue and keeps its brightness, as the aura tint does. A fully transparent color (0%) hides the shot but it still hits.
      {models ? ' The thrown model keeps its own colors, and is hidden with the shot.' : ''}
    </Note>
  </>
}

function setShot(next: PropShot | null) {
  store.character.shot = next
  store.touch('character')
}

export function ShotCard({ cat }: { cat: Catalog }) {
  useStore()
  const c = store.character
  const g = c.shot
  const set = (more: Partial<PropShot>) => setShot({ ...g!, ...more })
  const ids = g ? Object.keys(g.moves) : []
  const offered = MOVES.filter((m) => holdable(m.id) && !NO_MOTION.has(m.id) && !ids.includes(m.id) && grenadeThrowable(cat, m))
  const withMoves = (d: PropShot) => ({ ...d, moves: Object.fromEntries(Object.entries(d.moves).filter(([id]) => grenadeThrowable(cat, MOVE_IDS.get(id)!))) })
  const missing = (id: string) => { const m = MOVE_IDS.get(id); return m !== undefined && !grenadeThrowable(cat, m) }
  const timeOf = (id: string, t: number | null) => set({ moves: { ...g!.moves, [id]: t } })
  if (!c.props.length) return <OptionCard plain head="Shot from a prop" note="Add a held prop on the Moves page first: the shot leaves from its muzzle." />
  const bytes = g ? projectileswap.copyBytes({ base: g.projectile, color: g.color, alt_color: g.alt_color }) : 0
  return (
    <ToggleCard title="Shot from a prop" checked={g !== null} onChange={(on) => setShot(on ? withMoves(defaultPropShot(c.props[0].bone)) : null)}>
      {g && <>
        <Note>
          Fires a projectile from the end of a prop, away from the hand that holds it, aimed at the opponent. A swapped moves' own shots still launch their own projectile.
        </Note>
        <div className="row">
          <label>Prop</label>
          <select value={g.prop} onChange={(e) => set({ prop: Number(e.target.value) })}>
            {!c.props.some((p) => p.bone === g.prop) && <option value={g.prop}>game bone {g.prop} (no prop)</option>}
            {c.props.map((p, i) => <option key={p.bone} value={p.bone}>Prop {i + 1}: game bone {p.bone}, {p.hand} hand</option>)}
          </select>
          <label>Hit damage</label>
          <NumberInput min={SHOT_DAMAGE[0]} max={SHOT_DAMAGE[1]} step={1} value={g.damage} onChange={(v) => set({ damage: Math.round(v) })} />
        </div>
        <DonorPicker p={{ base: g.projectile, color: g.color, alt_color: g.alt_color }}
          onChange={(d) => set({ ...(d.base !== undefined ? { projectile: d.base } : {}), ...(d.color !== undefined ? { color: d.color } : {}), ...(d.alt_color !== undefined ? { alt_color: d.alt_color } : {}) })} />
        <label className="check block">
          <input type="checkbox" checked={g.pierce} onChange={(e) => set({ pierce: e.target.checked })} /> Pierce: its hits take health and go past the shield
        </label>
        <Note>The shot adds {bytes} bytes to the game's effect memory.</Note>
        <h4>Fired by</h4>
        <Note>
          Untick the time to fire at an imported clip's shot time (set on the Moves page), else at the move's own launch, else 0.3 s after a throw lets go, else halfway through.
        </Note>
        {ids.length > 0 && (
          <table className="gameplay grid">
            <tbody>{ids.map((id) => (
              <tr key={id}>
                <td>{MOVE_IDS.get(id)?.label ?? id}</td>
                <td>
                  <label className="check"><input type="checkbox" checked={g.moves[id] !== null} onChange={(e) => timeOf(id, e.target.checked ? 1 : null)} /> at</label>{' '}
                  <NumberInput className="narrow" min={0} max={60} step={0.05} value={g.moves[id]} disabled={g.moves[id] === null} onChange={(v) => timeOf(id, Math.round(v * 100) / 100)} /> s
                </td>
                <td>
                  <button className="small" onClick={() => set({ moves: Object.fromEntries(Object.entries(g.moves).filter(([m]) => m !== id)) })}>Remove</button>
                  {missing(id) && <span className="muted"> no animation on {label(c.base)}</span>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {ids.length < SHOT_MOVES_MAX && (
          <div className="row">
            <select value="" onChange={(e) => e.target.value && set({ moves: { ...g.moves, [e.target.value]: null } })}>
              <option value="">Add a move...</option>
              {CATEGORIES.map((cat) => {
                const list = offered.filter((m) => m.category === cat)
                return list.length ? <optgroup key={cat} label={cat}>{list.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup> : null
              })}
            </select>
          </div>
        )}
      </>}
    </ToggleCard>
  )
}