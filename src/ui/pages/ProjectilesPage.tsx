import * as projectileswap from '../../core/build/projectileswap'
import { NO_SHOTS, PROJECTILE_BASES, PROJECTILE_FROM, PROJECTILE_POSITION, type ProjectileFrom, projectileDefault } from '../../core/package/imperfect'
import { BoneSelect, PositionTable } from '../components/bones'
import { ColorButton, Note, ToggleCard } from '../components/common'
import { store, useStore } from '../store'
import { clubTip, giveProjectile } from '../projectiles'
import { GrenadeCard } from './AddedProjectiles'
import { PlacementView } from './MovesPage'

const FROM_TEXTS: Record<ProjectileFrom, string> = {
  own: "Where the base's own shots leave from",
  bone: 'A chosen spot on the body',
}
const GIVEN_OWN = 'From the hands, where the launch moves send it'

export function ProjectilesPage() {
  useStore()
  const s = store
  const c = s.character
  const p = c.projectile
  const base = s.base()
  const edited = () => s.touch('character')
  const none = NO_SHOTS.includes(c.base)
  const moves = s.moveCatalog()
  const cat = none ? moves : null
  const reading = none && Boolean(s.game) && !cat
  const name = base?.label ?? 'This base'
  const bytes = projectileswap.bytes(p)
  const lead = projectileswap.lead(p)
  const models = projectileswap.MODELED.includes(p.base)
  const setAxis = (k: number, v: number) => {
    p.position = p.position.map((x, i) => (i === k ? Math.round(v * 1000) / 1000 : x)) as typeof p.position
    edited()
  }
  const place = (at: [number, number, number]) => {
    p.position = at.map((v) => Math.round(v * 1000) / 1000) as typeof p.position
    edited()
  }
  return (
    <div className="page">
      <h3>Projectiles</h3>
      <Note>
        Make changes to a character's projectiles. The moves keep their animations and sound, unless changed elsewhere.
      </Note>
      <ToggleCard title={none ? 'Give a projectile' : 'Replace every projectile'} checked={p.on} disabled={reading && !p.on} onChange={(on) => { giveProjectile(cat, on); edited() }}
        note={none
          ? <>
            {reading && <>Reading every character's moves...<br /></>}
            {name} has no projectile of its own, so the chosen one becomes its projectile. It hits as hard as it does for its own character, explosion included.<br />
            {c.base === 'daredevil' ? clubTip('Daredevil-specific moves on the Moves page') : `${name}'s moves don't launch one, so ticking this also gives it a super ranged attack and super moves that shoot, taken from a character with the same build. Change them under Projectile moves on the Moves page.`}
          </>
          : "Every move that launches a shot launches the chosen projectile instead. It hits as hard as it does for its own character, explosion included."}>
        <div className="form">
          <label>Projectile</label>
          <select value={p.base} onChange={(ev) => { p.base = ev.target.value; edited() }}>
            {PROJECTILE_BASES.map((k) => <option key={k} value={k}>{projectileswap.DONORS[k].label}</option>)}
          </select>
          <label>Costume 1 color</label>
          <ColorButton color={p.color} alpha onChange={(v) => { p.color = v; edited() }} />
          <label>Costume 2 color</label>
          <ColorButton color={p.alt_color} alpha onChange={(v) => { p.alt_color = v; edited() }} />
        </div>
        <Note>
          The color sets the shot's hue and keeps its brightness, as the aura tint does. A fully transparent color (0%) hides the shot but it still hits.
          {models ? ' The thrown model keeps its own colors, and is hidden with the shot.' : ''}
        </Note>
        <h4>Launched From</h4>
        {PROJECTILE_FROM.map((from) => (
          <label key={from} className="check block">
            <input type="radio" name="projectile-from" checked={p.from === from} onChange={() => { p.from = from; edited() }} /> {none && from === 'own' ? GIVEN_OWN : FROM_TEXTS[from]}
          </label>
        ))}
        {p.from === 'bone' && (
          <>
            <div className="form">
              <label>Bone</label>
              <BoneSelect value={p.bone} onChange={(bone) => { p.bone = bone; p.position = projectileDefault(bone, p.base); edited() }} />
            </div>
            <Note>
              Where the shots leave from, in meters from the bone. The dot in the view is the exact launch point. During a move, it will turn with the bone.<br />
              {projectileswap.DONORS[p.base].right ? " From a right-side bone the bolt's beam is drawn to the right hand, from any other to the left." : ''}
              {lead ? ` The shot draws a tail about ${lead} m long behind its first frame, so from the head keep the point about that far ahead of the face, or the tail shows behind it.` : ''}
            </Note>
            <div className="row">
              <div>
                <PositionTable value={p.position} range={PROJECTILE_POSITION} onChange={setAxis} />
                <div className="row">
                  <button onClick={() => place(projectileDefault(p.bone, p.base))}>Reset</button>
                  {c.eyes.on && p.bone === 'head' && <button onClick={() => place([0, c.eyes.position[1] + lead, c.eyes.position[2]])}>Between the glowing eyes</button>}
                </div>
              </div>
              {/* remounted per bone, so the view frames the new spot */}
              <PlacementView key={p.bone} first="front" method="projectilePreview" what="the launch point" />
            </div>
          </>
        )}
        <Note>The projectile adds {bytes} bytes to the game's effect memory.</Note>
      </ToggleCard>
      <ToggleCard title="Remove every projectile" checked={p.remove} disabled={none && !p.remove} onChange={(on) => { p.remove = on; if (on) p.on = false; edited() }}
        note={none
          ? `${name} has no moves that launch a projectile, so there is nothing to remove.`
          : 'Moves that launch a shot play without it. Carried objects are still thrown, and the finisher keeps its shots.'}>
        <label className="check block">
          <input type="checkbox" checked={p.melee} onChange={(e) => { p.melee = e.target.checked; edited() }} /> Play "Attack far" in place of ground moves that shot
        </label>
        <Note>
          Super attacks, the super stomp, rise and low attacks, ranged attacks and the dodge exit super attack play the "Attack far" lunge instead, and hit with its damage.<br />
          Super moves still cost their energy. Air and wall moves keep their animation without the shot, and so does any move changed on the Moves page.
          The shot's charge-up effects and sounds stay.
        </Note>
      </ToggleCard>
      <h4 className="noted">Added projectiles</h4>
      <Note>Thrown only by the moves you pick, alongside any shots the character's other moves launch.</Note>
      {!s.game ? <Note>Choose your game disc first: the throwing moves are read from it.</Note>
        : !moves ? <p className="muted">Reading every character's moves...</p>
        : !moves[c.base] ? <p className="muted">{name}'s moves could not be read from this disc.</p>
        : <GrenadeCard cat={moves} />}
    </div>
  )
}