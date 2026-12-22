import { CATEGORIES, type Catalog, MOVE_IDS, MOVES } from '../../core/build/moves'
import * as budget from '../../core/build/budget'
import { holdable, NO_MOTION, propBones } from '../../core/build/props'
import { formatG } from '../../core/format'
import { label } from '../../core/game/roster'
import { defaultGrenade, type Grenade, GRENADE_DAMAGE, GRENADE_EXPLOSIONS, GRENADE_FUSE, GRENADE_THROWS, grenadeTakenBones } from '../../core/package/imperfect'
import { Note, NumberInput, OptionCard, ToggleCard } from '../components/common'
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