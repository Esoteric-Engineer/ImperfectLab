import { useEffect, useRef, useState } from 'react'
import { animChoice, clipList, parseChoice, stateClips, type Timing, type Travel, TURNS } from '../../core/build/moveanim'
import type { Changes } from '../../core/build/moveexport'
import { addOptions, animatable, animations, CATEGORIES, GLIDE, hasHits, shotAt, type Catalog, LOW_ENERGY_STUN, type Move, MOVE_IDS, MOVES, options, RANGE_GRAB, RANGE_GRAB_FLY, RECOVER, UNPLAYED, WALL_JUMPS } from '../../core/build/moves'
import * as basemoves from '../../core/build/basemoves'
import * as damage from '../../core/build/damage'
import * as projectileswap from '../../core/build/projectileswap'
import { holdable, propBones } from '../../core/build/props'
import { batonTip, giveProjectile, launchable, launchMoves, rangedAdded, shooters, takeShots } from '../projectiles'
import * as holster from '../../core/build/holster'
import * as reach from '../../core/build/reach'
import { formatG, megabytes } from '../../core/format'
import { keys, label } from '../../core/game/roster'
import { airThrowClashes, airThrows, defaultRicochet, RICOCHET_BOUNCES, RICOCHET_DAMAGE, RICOCHET_RETURN, RICOCHET_TRAIL, type Ricochet, type RicochetTrail, ricochets, throwReturns, animFiles, BASE_MOVES, CHAINED_DODGE_BASES, copyCharacter, defaultGrip, defaultHeldProp, type HeldProp, PROJECTILE_BONES, PROPS_MAX, projectSize, propTakenBones, removeUnusedAnimations, defaultHolster, fliesOrGlides, FLYERS, GAMEPLAY, givesShot, GLIDE_SINK, GLIDE_SINK_DEFAULT, GLIDE_SPEED, type GripHand, type Holster as HolsterPlan, HOLSTER_POSITION, HOLSTER_ROTATION, longHitStretch, longThrows, MAX_TOTAL, type MoveEffect, NO_SHOTS, type NoThrow, onWalls, PICKUP_BASES, shieldThrows, type ShieldReturn, SIZE_WARNING, STUN_BASES, THROW_REACH, throwReachName, unusedAnimations, type Wall, WALL, type WallKey } from '../../core/package/imperfect'
import type { BoneLine, MeshData } from '../../core/preview'
import { ColorButton, Note, NumberInput, OptionCard, ToggleCard, Warning } from '../components/common'
import { MovePreviewDialog } from '../components/MovePreviewDialog'
import { Viewport } from '../components/viewport'
import { engine, errorText } from '../engine'
import { sentence } from '../format'
import { download, pickFile } from '../../io/files'
import type { ImportedAnimations } from '../../worker/protocol'
import { store, useStore } from '../store'

// Categories shown open; the rest start folded.
const OPEN = new Set(['Attacks'])

const stem = (anim: string | null) => (anim ?? '').replace(/\.nad$/i, '')
const RANGE = GAMEPLAY.super_throw_range
const effectCount = (n: number) => `${n} effect${n === 1 ? '' : 's'}`
const IDLE = '@idle'

// Picking a super throw brings its range along, unless the range was set by hand.
function pickSuperThrow(cat: Catalog, from: string | undefined) {
  const c = store.character, gp = c.gameplay
  const was = cat[c.moves.SuperThrow ?? c.base]?.range
  if (gp.super_throw_range !== undefined && gp.super_throw_range !== was) return
  const next = cat[from ?? c.base]?.range
  if (from === undefined || next === undefined || next === cat[c.base]?.range) delete gp.super_throw_range
  else gp.super_throw_range = next
}

export function MovesPage() {
  useStore()
  const c = store.character
  const cat = store.moveCatalog()
  const edited = () => store.touch('character')

  if (!store.game) {
    return (
      <div className="page">
        <h3>Moves</h3>
        <Note>Choose your game disc first: every character's moves are read from it.</Note>
      </div>
    )
  }
  const mine = cat?.[c.base]
  const cross = mine ? Object.entries(c.moves).filter(([, from]) => cat![from] && cat![from].body !== mine.body).map(([id]) => id) : []
  const added = new Set(cat && mine ? [...wallRows(cat).map((r) => r.id), ...(c.baseMoves.range_grab ? [...RANGE_GRAB, ...RANGE_GRAB_FLY] : []), ...(c.gameplay.low_energy_stun ? LOW_ENERGY_STUN : []), ...recoverAdded(cat), ...(c.gameplay.glide ? glideAdded(cat) : []), ...(givesShot(c) ? rangedAdded(cat).map((m) => m.id) : [])] : [])
  const swapped = Object.keys(c.moves).filter((id) => !added.has(id)).length + c.moveIdle.length + Object.keys(c.moveAnims).filter((id) => !added.has(id)).length
  const held = c.baseMoves.holster !== undefined
  const ownMoves = (BASE_MOVES[c.base] ?? []).length > 0

  return (
    <div className="page">
      <h3>Moves</h3>
      <Note>
        Swap any of your character's moves for another character's version of the move, or for an imported clip.<br />
        The animations are copied into this character, along with the victim's side of a throw. Every swapped move uses a little more of the match memory.<br />
        What the move does stays the base character's ({label(c.base)}'s), including its cost and reach, its sounds, and whether the AI uses it. Its damage is one of the character's damage values (Stats page), though the swapped animation may pick a different one, and its effects play from {label(c.base)}'s own unless you pick the other character's under Effects.
      </Note>
      {cross.length > 0 && (
        <Warning title="Moves from another body class are approximate">
          <p>
            {cross.length === 1 ? 'One move comes' : `${cross.length} moves come`} from a character with a different skeleton
            ({mine!.body} here). The animations are moved over bone by bone, but limb lengths differ: a brute's grab on a male character reaches at arm's length, for example.
          </p>
        </Warning>
      )}
      {swapped > 0 && <div className="row"><span>{swapped} move{swapped === 1 ? '' : 's'} swapped</span><button onClick={() => {
        for (const id of Object.keys(c.moves)) if (!added.has(id)) delete c.moves[id]
        c.moveIdle = []
        for (const id of Object.keys(c.moveAnims)) if (!added.has(id)) delete c.moveAnims[id]
        edited()
      }}>Set all back to {label(c.base)}'s</button></div>}
      <AnimationFiles />
      {!cat ? <p className="muted">Reading every character's moves...</p> : !mine ? <p className="muted">{label(c.base)}'s moves could not be read from this disc.</p> : (
        CATEGORIES.map((category) => {
          const isChanged = (m: Move) => Boolean(c.moves[m.id] || c.moveIdle.includes(m.id) || c.moveAnims[m.id])
          const rows = MOVES.filter((m) => m.category === category && animations(cat, c.base, m) && (!UNPLAYED.has(m.id) || isChanged(m)))
          if (!rows.length) return null
          const changed = rows.filter(isChanged).length
          return (
            <details key={category} open={OPEN.has(category) || changed > 0}>
              <summary><b>{category}</b> <span className="muted">({rows.length}{changed ? `, ${changed} swapped` : ''})</span></summary>
              <table className="gameplay grid fixed">
                <thead><tr><th className="c-move">Move</th><th className="c-anim">{label(c.base)}'s animation</th><th>Taken from</th><th className="c-fx">Effects</th>{held && <th className="c-held" title="Where the holster's prop is during the move">Prop in hand?</th>}</tr></thead>
                <tbody>{rows.map((m) => <MoveRow key={m.id} cat={cat} move={m} />)}</tbody>
              </table>
            </details>
          )
        })
      )}
      {(mine || ownMoves) && <h4>More move options</h4>}
      {mine && WALL.some((w) => !w.bases.includes(c.base)) && <WallMoves cat={cat!} />}
      {mine && WALL.some((w) => onWalls(c, w.key)) && <WallRules />}
      {mine && CHAINED_DODGE_BASES.includes(c.base) && <ChainedDodge />}
      {mine && recoverAdded(cat!).length > 0 && <KnockdownRecovery cat={cat!} />}
      {mine && <Gliding cat={cat!} />}
      {mine && NO_SHOTS.includes(c.base) && <ProjectileMoves cat={cat!} />}
      {mine && <GrabRange cat={cat!} />}
      {mine && <LowEnergyStun cat={cat!} />}
      {mine && <RangeGrab cat={cat!} />}
      {ownMoves && <BaseMoves />}
      {mine && <Props cat={cat!} />}
      {mine && <Stretching cat={cat!} />}
      <LineColors cat={cat} />
    </div>
  )
}

function MoveRow({ cat, move, shotCell }: { cat: Catalog; move: Move; shotCell?: boolean }) {
  const c = store.character
  const own = animations(cat, c.base, move)!
  const opts = options(cat, c.base, move)
  const picked = c.moves[move.id]
  const clip = c.moveAnims[move.id]
  const files = animatable(move) ? animFiles(c) : []
  const at = picked ? opts.findIndex((o) => o.from.includes(picked)) : -1
  const air = move.id === basemoves.AIR_STATE && airThrows(c)
  const locked = (move.id === 'SuperAttackFar' && c.baseMoves.throw_reach !== undefined) || air
  const idle = c.moveIdle.includes(move.id), offer = move.id !== 'Stand'
  const first = own.find((a) => a !== null) ?? null
  const more = own.filter((a) => a !== null).length - 1
  const hits = hasHits(cat, c.base, move)
  const travels = store.moveTravels()?.has(move.id) ?? false
  const baseShot = shotAt(cat, c.base, move)
  const given = baseShot === null && givesShot(c) && launchable(cat, move)
  const thrown = Boolean(c.grenade?.moves.includes(move.id)) || (c.shot !== null && move.id in c.shot.moves)
  const shotFrom = baseShot ?? (given || thrown ? 0.5 : null)
  const seconds = clip && files.find(([m]) => m === clip.file)?.[2].find((x) => x.name === clip.clip)?.seconds
  // imported clips are listed only while the list is in use: every row listing them all is slow to draw
  const [listed, setListed] = useState(false)
  const shownFiles = listed ? files : files.flatMap(([m, name, clips]): typeof files => {
    const now = clips.filter((x) => clip?.file === m && x.name === clip.clip)
    return now.length ? [[m, name, now]] : []
  })
  // timing, travel: undefined keeps the move's choice, null resets it
  const choose = (v: string, timing?: Timing | null, travel?: Travel | null) => {
    const anim = parseChoice(v)
    if (move.id === 'SuperThrow') pickSuperThrow(cat, v && v !== IDLE && !anim ? v : undefined)
    c.moveIdle = c.moveIdle.filter((id) => id !== move.id)
    const was = c.moveAnims[move.id]
    delete c.moveAnims[move.id]
    if (anim) {
      delete c.moves[move.id]
      delete c.moveEffects[move.id]
      const t = timing === undefined ? was?.timing : timing
      // so chained attacks close in on the opponent; a set's clip already carries the base's travel
      const fromSet = move.states.some((s) => s.toLowerCase() === anim.clip.toLowerCase())
      const g = travel === undefined ? (was ? was.travel : travels && !fromSet ? 'base' : undefined) : travel
      const data = store.character.files.get(anim.file)
      const states = stateClips(move.states, anim.clip, data ? clipList(data).map((x) => x.name) : [])
      // a shot time only fits the clip it was set on
      const shot = was && was.file === anim.file && was.clip === anim.clip ? was.shot : undefined
      c.moveAnims[move.id] = { ...anim, ...(states && { states }), ...(t && { timing: t }), ...(g && { travel: g }), ...(shot !== undefined && { shot }) }
    } else if (v && v !== IDLE) c.moves[move.id] = v
    else {
      delete c.moves[move.id]
      delete c.moveEffects[move.id]
    }
    if (v === IDLE) {
      delete c.moveReach[move.id]
      c.moveIdle = [...c.moveIdle, move.id]
    }
    store.touch('character')
  }
  return (
    <tr>
      <td title={move.states.join(', ')}>{move.label}</td>
      <td className="anim">{air ? 'Air baton throw' : <>{stem(first)}{more > 0 ? ` (+${more})` : ''}</>}</td>
      <td>
        <div className="move-pick">
          <select value={clip ? animChoice(clip) : idle ? IDLE : at >= 0 ? opts[at].from[0] : (picked ?? '')} disabled={locked || (!opts.length && !offer && !picked && !files.length)}
            title={air ? 'The air throw plays here: untick it below to swap the move' : locked ? 'The baton throw reach changes this move: untick it below to swap the move' : undefined}
            onChange={(e) => choose(e.target.value)} onMouseDown={() => setListed(true)} onFocus={() => setListed(true)} onBlur={() => setListed(false)}>
            <option value="">{label(c.base)} (base)</option>
            {offer && <option value={IDLE}>Idle: {stem(cat[c.moves.Stand ?? c.base]?.motions.stand ?? null)}</option>}
            {opts.map((o) => (
              <option key={o.from[0]} value={o.from[0]}>
                {o.from.map(label).join(', ')}: {stem(o.anims.find((a) => a !== null) ?? null)}{o.body !== cat[c.base].body ? ` (${o.body}, approximate)` : ''}
              </option>
            ))}
            {picked && at < 0 && <option value={picked}>{label(picked)} (not available for {label(c.base)})</option>}
            {shownFiles.map(([member, name, clips]) => (
              <optgroup key={member} label={`Imported: ${name}`}>
                {clips.map((x) => <option key={x.name} value={animChoice({ file: member, clip: x.name })}>{x.name} ({formatG(Math.round(x.seconds * 100) / 100)} s)</option>)}
              </optgroup>
            ))}
            {clip && !files.some(([m, , clips]) => m === clip.file && clips.some((x) => x.name === clip.clip)) && <option value={animChoice(clip)}>{clip.clip} (missing)</option>}
          </select>
          <PreviewButton move={move} onSave={locked ? undefined : (from, timing, travel) => choose(from === c.base ? '' : from, timing, travel)} />
        </div>
        {!opts.length && !offer && !picked && !files.length && <span className="muted"> no other version</span>}
        {clip?.states && <div className="muted" title="Each state of the move plays its own clip">plays {move.states.map((s) => clip.states![s] ?? clip.clip).join(' / ')}</div>}
      </td>
      <td className="fx">
        {picked && <MoveEffects id={move.id} from={picked} />}
        {clip && hits && (
          <select value={clip.timing ?? ''} title="When the move's hits are live, and on which limb"
            onChange={(e) => {
              if (e.target.value === 'clip') clip.timing = 'clip'
              else delete clip.timing
              store.touch('character')
            }}>
            <option value="">Hits: {label(c.base)}'s timing</option>
            <option value="clip">Hits: from the clip</option>
          </select>
        )}
        {clip && travels && (
          <select value={clip.travel ?? ''} title={`Whether the move carries the character forward as ${label(c.base)}'s does (so chained attacks keep up with the opponent), or stays where the clip puts it`}
            onChange={(e) => {
              if (e.target.value === 'base') clip.travel = 'base'
              else delete clip.travel
              store.touch('character')
            }}>
            <option value="base">Travel: {label(c.base)}'s</option>
            <option value="">Travel: the clip's</option>
          </select>
        )}
        {clip && shotFrom !== null && seconds !== undefined && (
          <div className="shot-at">
            <select value={clip.shot === undefined ? '' : 'at'} title="When the move's shot launches, in seconds from the clip's start"
              onChange={(e) => {
                if (e.target.value === 'at') clip.shot = Math.round(shotFrom * seconds * 100) / 100
                else delete clip.shot
                store.touch('character')
              }}>
              <option value="">{baseShot !== null ? `Shot: ${label(c.base)}'s timing (about ${formatG(Math.round(baseShot * seconds * 100) / 100)} s)` : 'Shot: none'}</option>
              <option value="at">Shot at a set time</option>
            </select>
            {clip.shot !== undefined && (
              <> <NumberInput step={0.01} min={0} max={Math.floor(seconds * 100) / 100} value={clip.shot} onChange={(v) => { clip.shot = v; store.touch('character') }} /> s</>
            )}
          </div>
        )}
      </td>
      {c.baseMoves.holster && <td><InHand move={move} /></td>}
      {shotCell && <td>{(clip ? clip.shot !== undefined : shotAt(cat, picked ?? c.base, move) !== null) ? 'Yes' : 'No'}</td>}
    </tr>
  )
}

// A file name as an animations/ member, kept apart from the ones already in the project.
function animMember(fileName: string, taken: (m: string) => boolean): string {
  const stemName = fileName.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40) || 'animations'
  let member = `animations/${stemName}.glb`
  for (let k = 2; taken(member); k++) member = `animations/${stemName}_${k}.glb`
  return member
}

const TURN_LABELS: Record<number, string> = { 0: 'as in the file', [-90]: 'turned 90° right', 90: 'turned 90° left', 180: 'turned around' }
// which way the clips faced, for a turn that brings them to the front
const TURN_TEXT: Record<number, string> = { [-90]: '90° to the left', 90: '90° to the right', 180: 'the back' }

function AnimationFiles() {
  const c = store.character
  const files = animFiles(c)
  const users = (member: string) => [...Object.entries(c.moveAnims).filter(([, p]) => p.file === member).map(([id]) => MOVE_IDS.get(id)?.label ?? id),
    ...(c.zButton?.gun?.burst?.reload?.file === member ? ["the gun's reload"] : [])]

  const importGlb = async () => {
    const file = await pickFile('.glb')
    if (!file) return
    await store.edit(async () => {
      let imported: ImportedAnimations
      try {
        imported = await engine.call<ImportedAnimations>('importAnimations', [new Uint8Array(await file.arrayBuffer()), c.base, c.mapping])
      } catch (e) {
        store.fail(`The animations could not be imported:\n${errorText(e)}`)
        return
      }
      const member = animMember(file.name, (m) => c.files.has(m))
      c.files.set(member, imported.slim)
      if (imported.turn) c.moveAnimFiles[member] = { turn: imported.turn }
      else delete c.moveAnimFiles[member]
      const name = member.slice('animations/'.length, -'.glb'.length)
      if (!c.credits.assets.some((a) => a.what === 'animations' && a.url === (imported.credit.url || name))) {
        c.credits.assets.push({ what: 'animations', by: imported.credit.by, license: imported.credit.license, url: imported.credit.url || name })
      }
      const facing = imported.turn ? `; its clips face ${TURN_TEXT[imported.turn] ?? `${imported.turn}°`} of the model's front, so they are turned to face it (Facing, below)` : ''
      store.message(`Imported ${imported.clips.length} animation${imported.clips.length === 1 ? '' : 's'} from ${file.name} (${Math.round(imported.slim.length / 1024)} KB kept)${facing}: pick them for a move below`)
      store.touch('character')
    })
  }

  const exportSet = async () => {
    try {
      download(await engine.call<Uint8Array>('moveAnimations', [c.base]), `${label(c.base)} - animations.glb`, 'model/gltf-binary')
    } catch (e) {
      store.fail(`The animations could not be exported:\n${errorText(e)}`)
    }
  }

  // Every move with a clip that differs from the base's own plays it (each state its own clip).
  const assignChanged = async (member: string, clips: string[]) => {
    await store.edit(async () => {
      let got: Changes
      try {
        got = await engine.call<Changes>('changedClips', [copyCharacter({ ...c, glb: null }), member])
      } catch (e) {
        store.fail(`The clips could not be compared:\n${errorText(e)}`)
        return
      }
      const first = new Map<string, string>()
      for (const x of got.changed) if (!first.has(x.move)) first.set(x.move, x.clip)
      const replaced: string[] = []
      for (const [id, clip] of first) {
        const move = MOVE_IDS.get(id)!
        if (c.moves[id]) replaced.push(`${move.label} (from ${label(c.moves[id])})`)
        else if (c.moveIdle.includes(id)) replaced.push(`${move.label} (idle)`)
        else if (c.moveAnims[id] && c.moveAnims[id].file !== member) replaced.push(`${move.label} (${c.moveAnims[id].clip})`)
        delete c.moves[id]
        delete c.moveEffects[id]
        c.moveIdle = c.moveIdle.filter((m) => m !== id)
        const was = c.moveAnims[id]
        const states = stateClips(move.states, clip, clips)
        const shot = was && was.file === member && was.clip === clip ? was.shot : undefined
        c.moveAnims[id] = { file: member, clip, ...(states && { states }), ...(was?.timing && { timing: was.timing }), ...(shot !== undefined && { shot }) }
      }
      const names = [...first.keys()].map((id) => MOVE_IDS.get(id)!.label)
      store.message(first.size
        ? `${names.length} move${names.length === 1 ? '' : 's'} now play${names.length === 1 ? 's' : ''} the changed clip${names.length === 1 ? '' : 's'}: ${names.join(', ')}; ${got.same} clip${got.same === 1 ? '' : 's'} unchanged${replaced.length ? `. Replaced: ${replaced.join(', ')}` : ''}`
        : `None of the ${got.same} clips differ from ${label(c.base)}'s own animations`, 12000)
      store.touch('character')
    })
  }

  const remove = (member: string) => {
    c.files.delete(member)
    delete c.moveAnimFiles[member]
    store.touch('character')
  }
  const unused = unusedAnimations(c), size = projectSize(c)
  const removeUnused = () => {
    try {
      const { files: gone, clips } = removeUnusedAnimations(c)
      const what = [gone.length ? `${gone.length} file${gone.length === 1 ? '' : 's'}` : '', clips ? `${clips} unused clip${clips === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')
      const now = projectSize(c)
      store.message(`Removed ${what} (${megabytes(size - now)}): the project is now ${megabytes(now)}`)
      store.touch('character')
    } catch (e) {
      store.fail(`The unused animations could not be removed:\n${errorText(e)}`)
    }
  }
  const turn = (member: string, deg: number) => {
    if (deg) c.moveAnimFiles[member] = { turn: deg }
    else delete c.moveAnimFiles[member]
    store.touch('character')
  }

  return (
    <OptionCard plain head="Imported animations" note={<>
      Play a clip from a glTF file (.glb) as a move: import the file, then pick its clip in the move's list, under Imported.
      Moves with a victim (throws) can't take a clip.
    </>}>
      <div className="row">
        <button onClick={importGlb}>Import animations (.glb)...</button>
        <button onClick={exportSet} title={`Every move ${label(c.base)} plays, as clips on its skeleton, to edit in Blender and import back`}>Download {label(c.base)}'s animations (.glb)</button>
        {files.length > 0 && <button onClick={removeUnused} disabled={!unused.files.length && !unused.clips} title="Removes the files and clips no move plays, to make the project smaller. To use one later, import its file again.">Remove unused animations</button>}
      </div>
      {size >= SIZE_WARNING && (
        <Warning title={size > MAX_TOTAL ? 'The project is too large to save' : 'The project is getting large'}>
          <p>It is {megabytes(size)}, and a .imperfect file holds at most {megabytes(MAX_TOTAL)}.{(unused.files.length > 0 || unused.clips > 0) && ' Removing the unused animations makes it smaller.'}</p>
        </Warning>
      )}
      {files.length > 0 && (
        <table className="gameplay grid">
          <thead><tr><th>File</th><th>Clips</th><th title="Which way the clips play: some rigs face one way at rest and another in their clips">Facing</th><th>Played by</th><th></th><th></th></tr></thead>
          <tbody>
            {files.map(([member, name, clips]) => {
              const by = users(member)
              return (
                <tr key={member}>
                  <td>{name}</td>
                  <td>{clips.length}</td>
                  <td>
                    <select value={c.moveAnimFiles[member]?.turn ?? 0} onChange={(e) => turn(member, Number(e.target.value))}>
                      {[...new Set([...TURNS, c.moveAnimFiles[member]?.turn ?? 0])].map((t) => <option key={t} value={t}>{TURN_LABELS[t] ?? `turned ${t}°`}</option>)}
                    </select>
                  </td>
                  <td>{by.length ? by.join(', ') : <span className="muted">no move</span>}</td>
                  <td><button className="small" title={`Play every clip that differs from ${label(c.base)}'s own animation on its move`} onClick={() => assignChanged(member, clips.map((x) => x.name))}>Assign changed clips</button></td>
                  <td><button className="small" disabled={by.length > 0} title={by.length ? 'Set the moves that play it to something else first' : undefined} onClick={() => remove(member)}>Remove</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <details>
        <summary><b>How imported clips are fitted</b></summary>
        <Note>
          The clips have to be on your model's rig (the joint names the Model page maps), or on the game's own skeleton (a base's animations, downloaded above and edited). Some rigs face one way at rest and another in their clips: Facing turns the clips (guessed on import from which way the attacks reach). They are fitted onto {label(c.base)}'s skeleton the way the model is, and keep {label(c.base)}'s timing cues (hits, effects, sounds), stretched to the clip's length.
        </Note>
      </details>
      <details>
        <summary><b>Editing {label(c.base)}'s animations in Blender</b></summary>
        <ol>
          <li>Download {label(c.base)}'s animations with the button above. Each state of a move is a clip named after it (<code>Attack1</code>, <code>BlockStart</code>, <code>Block</code>, <code>BlockEnd</code> ...).</li>
          <li>Open Blender and set the scene to <b>30 fps</b> via Output Properties &gt; Frame Rate.</li>
          <li>Go to File &gt; Import &gt; glTF 2.0, and import the downloaded file. Each clip is an action on the armature.</li>
          <li>Edit the actions you want to change.</li>
          <li>
            Export via File &gt; Export &gt; glTF 2.0 (.glb):
            <ul>
              <li>Ensure <b>Format</b> is set to <code>glTF Binary (.glb)</code>.</li>
              <li>Under <b>Animation</b>, ensure <b>Sampling Animations</b> is unchecked, and that every action is exported.</li>
            </ul>
          </li>
          <li>Import the exported <code>.glb</code> with <b>Import animations</b>, then <b>Assign changed clips</b> to play every clip you changed (or pick clips one move at a time).</li>
        </ol>
        <div className="note">
          Good to Know:
          <ul>
            <li>Don't rename any bones or actions. The bone names put the clips on the game's skeleton, and the action names say which state each clip is.</li>
            <li>The clips play on {label(c.base)}'s skeleton bone for bone, so they work with or without a custom model. Clips from another base of the same body class are fitted to this one.</li>
            <li>Root carries the move's travel. Its turn, and the markers and props (hand markers, palms, Root marker), stay as {label(c.base)}'s.</li>
            <li>The hits, effects and sounds stay where {label(c.base)}'s are, stretched if a clip gets longer or shorter (or follow the clip's strikes with <b>Hits: from the clip</b>).</li>
            <li>Don't ask me for help with animating. <a href="https://youtu.be/gFAuKtT_o-0" target='_blank'>You can almost certainly do it better than I can.</a></li>
          </ul>
        </div>
      </details>
    </OptionCard>
  )
}

function PreviewButton({ move, disabled = false, onSave }: { move: Move; disabled?: boolean; onSave?: (from: string, timing?: Timing | null, travel?: Travel | null) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="small" disabled={disabled} title="Preview the move's animation" aria-label={`Preview ${move.label}`} onClick={() => setOpen(true)}>▶</button>
      {open && <MovePreviewDialog move={move} onSave={onSave} onClose={() => setOpen(false)} />}
    </>
  )
}

const HOLSTER_SAYS: Record<string, string> = { PowerOn: 'draws', PowerOff: 'puts back' }

function setDrawn(id: string, inHand: boolean | undefined) {
  const h = store.character.baseMoves.holster!
  const drawn = { ...h.drawn }
  if (inHand === undefined) delete drawn[id]
  else drawn[id] = inHand
  store.character.baseMoves.holster = { position: h.position, rotation: h.rotation, ...(Object.keys(drawn).length ? { drawn } : {}) }
  store.touch('character')
}

function InHand({ move }: { move: Move }) {
  const h = store.character.baseMoves.holster!
  const def = holster.defaultDrawn(move.states)
  if (def === null) return <span className="muted">{HOLSTER_SAYS[move.id] ?? '-'}</span>
  const now = h.drawn?.[move.id] ?? def
  const locked = (holster.BATON_MOVES.includes(move.id) || (move.id === basemoves.AIR_STATE && airThrows(store.character))) && now
  const title = locked ? 'This move throws or hits with the prop, so it stays in hand' : `${def ? 'In hand' : 'On the back'} by default`
  return (
    <label className="check" title={title}>
      <input type="checkbox" checked={now} disabled={locked} onChange={(e) => setDrawn(move.id, e.target.checked === def ? undefined : e.target.checked)} />
      {now !== def && <span className="muted">changed</span>}
    </label>
  )
}

function MoveEffects({ id, from }: { id: string; from: string }) {
  const c = store.character
  const fits = store.moveEffectFit()
  if (!fits) return <span className="muted">...</span>
  const fit = fits[id]
  if (!fit) return <span className="muted">{store.moveEffectFitLoading(id) ? '...' : '-'}</span>
  const how = c.moveEffects[id] ?? ''
  const missing = how === 'theirs' && fit.fit < fit.total
  return (
    <span>
      <select value={how} onChange={(e) => {
        if (e.target.value) c.moveEffects[id] = e.target.value as MoveEffect
        else delete c.moveEffects[id]
        store.touch('character')
      }}>
        <option value="">{label(c.base)}'s</option>
        <option value="theirs">{label(from)}'s{fit.line ? ' (with its line)' : ''}</option>
        <option value="none">None</option>
      </select>
      {how !== 'theirs' && fit.fit < fit.total && <span className="muted"> {label(from)}'s: only {fit.fit} of {effectCount(fit.total)} would fit</span>}
      {missing && <span className="muted"> only {fit.fit} of {effectCount(fit.total)} fit: the rest play as {label(c.base)}'s</span>}
    </span>
  )
}

const WALL_FROM: Record<WallKey, Record<string, string>> = {
  wall_climb: { male: 'spiderman', female: 'elektra', brute: 'venom' },
  wall_run: { male: 'wolverine', female: 'elektra', brute: 'wolverine' },
}

// The states added to the base: those of each ability it is given, and the jumps off a wall it has none of.
function wallRows(cat: Catalog): { id: string; required: boolean }[] {
  const c = store.character
  const given = WALL.filter((w) => c.gameplay[w.key] && !w.bases.includes(c.base))
  const jumps = given.length ? WALL_JUMPS.filter((id) => !animations(cat, c.base, MOVE_IDS.get(id)!)) : []
  return [...given.flatMap((w) => w.states.map((id) => ({ id, required: true }))), ...jumps.map((id) => ({ id, required: false }))]
}

function takeAll(cat: Catalog, from: string, ids: string[]) {
  const c = store.character
  for (const id of ids) {
    if (animations(cat, from, MOVE_IDS.get(id)!)) c.moves[id] = from
    else if (!c.moveAnims[id]) {
      delete c.moves[id]
      delete c.moveEffects[id]
    }
  }
}

function setWall(cat: Catalog, w: Wall, on: boolean) {
  const c = store.character
  const before = new Set(wallRows(cat).map((r) => r.id))
  if (on) c.gameplay[w.key] = true
  else delete c.gameplay[w.key]
  if (!onWalls(c, 'wall_run')) delete c.gameplay.wall_run_up
  if (!WALL.some((x) => onWalls(c, x.key))) delete c.gameplay.wall_dive_range
  const after = wallRows(cat).map((r) => r.id)
  for (const id of before) {
    if (after.includes(id)) continue
    delete c.moves[id]
    delete c.moveEffects[id]
    delete c.moveAnims[id]
  }
  if (!on) return
  const pick = WALL_FROM[w.key][cat[c.base].body]
  const from = cat[pick] ? pick : w.bases.find((k) => cat[k])
  if (from) takeAll(cat, from, after.filter((id) => !before.has(id)))
}

// Shown for a base missing wall climbing or running.
function WallMoves({ cat }: { cat: Catalog }) {
  const c = store.character
  const edited = () => store.touch('character')
  const offered = WALL.filter((w) => !w.bases.includes(c.base))
  const rows = wallRows(cat)
  const required = rows.filter((r) => r.required).map((r) => r.id)
  const froms = keys().filter((k) => k !== c.base && cat[k] && required.every((id) => animations(cat, k, MOVE_IDS.get(id)!)))
  const picked = new Set(rows.flatMap((r) => c.moves[r.id] ?? []))
  return (
    <OptionCard on={offered.some((w) => c.gameplay[w.key])} head={offered.map((w) => (
      <label key={w.key} className="check"><input type="checkbox" checked={Boolean(c.gameplay[w.key])} onChange={(e) => {
        setWall(cat, w, e.target.checked)
        edited()
      }} /> {w.label[0].toUpperCase() + w.label.slice(1)}</label>
    ))} note={<>Lets {label(c.base)} {offered.map((w) => (w.key === 'wall_climb' ? 'climb walls like Spider-Man' : 'run along walls like Wolverine')).join(' or ')}.</>}>
      {rows.length > 0 && (
        <>
          <Note>Each action plays the animation picked here, copied into this character. The jumps off the wall are optional: Venom has animations for only one of them.</Note>
          <div className="row">
            <label>Take all from</label>
            <select value={picked.size === 1 ? [...picked][0] : ''} onChange={(e) => {
              if (!e.target.value) return
              takeAll(cat, e.target.value, rows.map((r) => r.id))
              edited()
            }}>
              {picked.size !== 1 && <option value="">(mixed)</option>}
              {froms.map((k) => <option key={k} value={k}>{label(k)}{cat[k].body !== cat[c.base].body ? ` (${cat[k].body}, approximate)` : ''}</option>)}
            </select>
          </div>
          <table className="gameplay grid fixed">
            <thead><tr><th className="c-move">Action</th><th>Taken from</th><th className="c-fx">Effects</th></tr></thead>
            <tbody>{rows.map((r) => <AddedRow key={r.id} cat={cat} move={MOVE_IDS.get(r.id)!} required={r.required} />)}</tbody>
          </table>
        </>
      )}
    </OptionCard>
  )
}

function ChainedDodge() {
  const c = store.character
  return (
    <ToggleCard title="No chained dodge" checked={c.gameplay.chained_dodge === false} onChange={(on) => {
      if (on) c.gameplay.chained_dodge = false
      else delete c.gameplay.chained_dodge
      store.touch('character')
    }} note={`${label(c.base)} chains dodges while the stick is held forward or back. With this on, chaining is disabled and each dodge plays once.`} />
  )
}

const DIVE = GAMEPLAY.wall_dive_range
const DIVE_DEFAULT = 4.6

function WallRules() {
  const c = store.character
  const gp = c.gameplay
  const edited = () => store.touch('character')
  const runs = onWalls(c, 'wall_run')
  const dive = gp.wall_dive_range !== undefined
  return (
    <OptionCard on={(runs && gp.wall_run_up === false) || dive} head={<>
      {runs && <label className="check"><input type="checkbox" checked={gp.wall_run_up === false} onChange={(e) => {
        if (e.target.checked) gp.wall_run_up = false
        else delete gp.wall_run_up
        edited()
      }} /> No running up walls</label>}
      <label className="check"><input type="checkbox" checked={dive} onChange={(e) => {
        if (e.target.checked) gp.wall_dive_range = DIVE_DEFAULT
        else delete gp.wall_dive_range
        edited()
      }} /> Super wall attack range</label>
    </>} note={<>
      {runs && <>No running up walls: still runs along walls, but not straight up them.<br /></>}
      Super wall attack range: targets an opponent only within this distance. The normal wall attack is unchanged.
    </>}>
      {dive && (
        <div className="row">
          <label>Range</label>
          <span><NumberInput min={DIVE[0]} max={DIVE[1]} step={0.1} value={gp.wall_dive_range!} onChange={(v) => {
            gp.wall_dive_range = Math.round(v * 10) / 10
            edited()
          }} /> m across</span>
        </div>
      )}
    </OptionCard>
  )
}

function AddedRow({ cat, move, required }: { cat: Catalog; move: Move; required: boolean }) {
  const c = store.character
  const opts = addOptions(cat, c.base, move)
  const picked = c.moves[move.id]
  const clip = c.moveAnims[move.id]
  const files = animatable(move) ? animFiles(c) : []
  const at = picked ? opts.findIndex((o) => o.from.includes(picked)) : -1
  // imported clips are listed only while the list is in use, as in MoveRow
  const [listed, setListed] = useState(false)
  const shownFiles = listed && opts.length ? files : files.flatMap(([m, name, clips]): typeof files => {
    const now = clips.filter((x) => clip?.file === m && x.name === clip.clip)
    return now.length ? [[m, name, now]] : []
  })
  const choose = (v: string) => {
    const anim = parseChoice(v)
    if (anim) {
      if (!c.moves[move.id] && opts.length) c.moves[move.id] = opts[0].from[0]
      const data = c.files.get(anim.file)
      const states = stateClips(move.states, anim.clip, data ? clipList(data).map((x) => x.name) : [])
      c.moveAnims[move.id] = { ...anim, ...(states && { states }) }
    } else {
      delete c.moveAnims[move.id]
      if (v) c.moves[move.id] = v
      else {
        delete c.moves[move.id]
        delete c.moveEffects[move.id]
        delete c.moveReach[move.id]
      }
    }
    if (!picked && c.moves[move.id] && RANGE_GRAB_FLY.includes(move.id)) c.moveEffects[move.id] ??= 'none'
    store.touch('character')
  }
  const option = (o: (typeof opts)[number]) => (
    <option key={o.from[0]} value={o.from[0]}>
      {o.from.map(label).join(', ')}: {stem(o.anims.find((a) => a !== null) ?? null)}{o.body !== cat[c.base].body ? ` (${o.body}, approximate)` : ''}
    </option>
  )
  return (
    <tr>
      <td>{move.label}</td>
      <td>
        <div className="move-pick">
          <select value={clip ? animChoice(clip) : at >= 0 ? opts[at].from[0] : (picked ?? '')} onChange={(e) => choose(e.target.value)}
            onMouseDown={() => setListed(true)} onFocus={() => setListed(true)} onBlur={() => setListed(false)}>
            {(!required || !picked) && <option value="">{required ? '(pick one)' : 'None'}</option>}
            {opts.map(option)}
            {picked && at < 0 && !clip && <option value={picked}>{label(picked)} (has no {move.label.toLowerCase()})</option>}
            {shownFiles.map(([member, name, clips]) => (
              <optgroup key={member} label={`Imported: ${name}`}>
                {clips.map((x) => <option key={x.name} value={animChoice({ file: member, clip: x.name })}>{x.name} ({formatG(Math.round(x.seconds * 100) / 100)} s)</option>)}
              </optgroup>
            ))}
            {clip && !files.some(([m, , clips]) => m === clip.file && clips.some((x) => x.name === clip.clip)) && <option value={animChoice(clip)}>{clip.clip} (missing)</option>}
          </select>
          <PreviewButton move={move} disabled={!picked} onSave={choose} />
        </div>
        {clip && (
          <div className="muted" title="The imported clip replaces this move's animation; the move keeps its sounds, effects and timing">
            over <select value={at >= 0 ? opts[at].from[0] : (picked ?? '')} onChange={(e) => {
              c.moves[move.id] = e.target.value
              store.touch('character')
            }}>
              {!picked && <option value="">(pick one)</option>}
              {opts.map(option)}
              {picked && at < 0 && <option value={picked}>{label(picked)} (has no {move.label.toLowerCase()})</option>}
            </select>
            {clip.states && <> plays {move.states.map((st) => clip.states![st] ?? clip.clip).join(' / ')}</>}
          </div>
        )}
      </td>
      <td className="fx">
        {picked && <MoveEffects id={move.id} from={picked} />}
        {clip && picked && hasHits(cat, picked, move) && (
          <select value={clip.timing ?? ''} title="When the move's hits are live, and on which limb"
            onChange={(e) => {
              if (e.target.value === 'clip') clip.timing = 'clip'
              else delete clip.timing
              store.touch('character')
            }}>
            <option value="">Hits: {label(picked)}'s timing</option>
            <option value="clip">Hits: from the clip</option>
          </select>
        )}
      </td>
    </tr>
  )
}

function GrabRange({ cat }: { cat: Catalog }) {
  const c = store.character
  const gp = c.gameplay
  const have = gp.super_throw_range !== undefined
  const from = c.moves.SuperThrow
  const base = cat[c.base]?.range
  if (base === undefined || !animations(cat, c.base, MOVE_IDS.get('SuperThrow')!)) return null
  const edited = () => store.touch('character')
  const theirs = from && cat[from] && cat[from].range !== base ? `, and ${label(from)}'s is ${formatG(cat[from].range)} m` : ''
  return (
    <ToggleCard title="Super throw range" checked={have} onChange={(on) => {
      if (on) gp.super_throw_range = from ? cat[from]?.range ?? base : base
      else delete gp.super_throw_range
      edited()
    }} note={`How far away the opponent can be for the super throw (R + grab) to start. ${label(c.base)}'s is ${formatG(base)} m${theirs}.`}>
      <div className="row">
        <label>Range</label>
        <span><NumberInput min={RANGE[0]} max={RANGE[1]} step={0.5} value={gp.super_throw_range ?? base} onChange={(v) => {
          gp.super_throw_range = Math.round(v * 10) / 10
          edited()
        }} /> m</span>
      </div>
      <Note>
        A long-range grab (Daredevil's cable, Spider-Man's web) starts where the character stands. A close-range grab first moves the character to the opponent.<br />
        Replacing a long-range grab with a close-range grab makes the character slide over, unless adjusted here.
      </Note>
    </ToggleCard>
  )
}

const HIDDEN = '#00000000'

function LineColor({ color, onChange }: { color: string | null; onChange: (c: string | null) => void }) {
  const how = color === null ? 'theirs' : color.length === 9 && color.endsWith('00') ? 'hidden' : 'color'
  return (
    <span className="check">
      <select value={how} onChange={(e) => onChange(e.target.value === 'theirs' ? null : e.target.value === 'hidden' ? HIDDEN : '#C0C0C0')}>
        <option value="theirs">As they are</option>
        <option value="color">Recolored</option>
        <option value="hidden">Hidden</option>
      </select>
      {how === 'color' && <ColorButton color={color!} alpha onChange={onChange} />}
    </span>
  )
}

// Shown once a swapped move plays another character's line (cable, web), or a stretched move draws one.
function LineColors({ cat }: { cat: Catalog | null }) {
  const c = store.character
  const fits = store.moveEffectFit()
  const lined = Object.entries(c.moveEffects).some(([id, how]) => how === 'theirs' && fits?.[id]?.line)
  const stretched = cat !== null && Object.keys(c.moveReach).some((id) => {
    const kind = MOVE_IDS.has(id) ? stretchOf(cat, MOVE_IDS.get(id)!)?.kind : undefined
    return kind === 'line' || kind === 'wire' || kind === 'pull'
  })
  if (!lined && !stretched && c.moveLines.color === null && c.moveLines.alt_color === null) return null
  const edited = () => store.touch('character')
  return (
    <OptionCard plain head="Line color" note={<>
      The line a taken or stretched move draws from the hand, such as Daredevil's cable or Spider-Man's web. A recolored or hidden line adds a small copy of it to the game's effects for each costume.<br />
      A stretched move's line is changed in every move that draws it.
    </>}>
      <div className="row">
        <label>Costume 1</label>
        <LineColor color={c.moveLines.color} onChange={(v) => { c.moveLines.color = v; edited() }} />
        <label>Costume 2</label>
        <LineColor color={c.moveLines.alt_color} onChange={(v) => { c.moveLines.alt_color = v; edited() }} />
      </div>
    </OptionCard>
  )
}

const VICTIM = /victim/i

// What the move's animation, the base's or the one taken, can stretch.
function stretchOf(cat: Catalog, move: Move): reach.Summary | null {
  const c = store.character
  if (c.moveIdle.includes(move.id)) return null
  const owner = c.moves[move.id] ?? c.base
  const anims = animations(cat, owner, move)
  if (reach.JUMPS.includes(move.id)) return anims?.some(Boolean) ? reach.jumpSummary : null
  const at = move.states.findIndex((s, i) => !VICTIM.test(s) && anims?.[i])
  const found = at < 0 ? null : cat[owner]?.reach?.[anims![at]!.toLowerCase()]
  return found ? reach.forMove(move.id, found) : null
}

const defaultDistance = (move: Move, kind: reach.Kind) => (kind === 'jump' ? 0.75 : kind === 'line' ? 5 : move.id === 'SuperAttackFar' ? 12 : 1.5)
const limbNames = (limbs: reach.Limb[]) => limbs.map((l) => reach.LIMB_LABELS[l]).join(' and ')

const fixedEnd = (kind: reach.Kind) => kind === 'wire' || kind === 'pull'

function freshReach(move: Move, plan: reach.Summary) {
  return fixedEnd(plan.kind) ? {} : { distance: defaultDistance(move, plan.kind) }
}

// A stretch set for another animation than the move has now.
function stale(plan: reach.Summary, want: { distance?: number; limbs?: reach.Limb[]; hold?: boolean }) {
  return fixedEnd(plan.kind) !== (want.distance === undefined) || (want.limbs ?? []).some((l) => !plan.limbs.includes(l))
}

function Stretching({ cat }: { cat: Catalog }) {
  const c = store.character
  const rows = MOVES.map((m): [Move, reach.Summary | null] => [m, stretchOf(cat, m)]).filter(([m, p]) => p || c.moveReach[m.id])
  if (!rows.length) return null
  return (
    <OptionCard plain head="Stretching Limbs" note="A stretched move sends a limb out and brings it back within the move.">
      <details>
        <summary><b>How each kind of move stretches</b></summary>
        <ul className="note">
          <li>A hit reaches further ahead than the move does, at about a meter a frame so it can't pass through the opponent</li>
          <li>A wire move goes out to where the wire would reach</li>
          <li>A grab steps the character to its distance from the opponent</li>
          <li>A jump lengthens the legs along the shin without changing how high or far it goes</li>
        </ul>
      </details>
      {CATEGORIES.map((category) => {
        const mine = rows.filter(([m]) => m.category === category)
        if (!mine.length) return null
        const on = mine.filter(([m]) => c.moveReach[m.id]).length
        return (
          <details key={category} open={on > 0}>
            <summary><b>{category}</b> <span className="muted">({mine.length}{on ? `, ${on} stretched` : ''})</span></summary>
            <table className="gameplay grid fixed">
              <thead><tr><th className="c-move">Move</th><th className="c-limb">Limb</th><th>How far</th></tr></thead>
              <tbody>{mine.map(([m, p]) => <StretchRow key={m.id} move={m} plan={p} />)}</tbody>
            </table>
          </details>
        )
      })}
    </OptionCard>
  )
}

function StretchRow({ move, plan }: { move: Move; plan: reach.Summary | null }) {
  const c = store.character
  const want = c.moveReach[move.id]
  const edited = () => store.touch('character')
  const far = (kind: reach.Kind) => (kind === 'line' ? 'out to the opponent' : kind === 'jump' ? 'longer' : 'further')
  const range = plan?.kind === 'jump' ? reach.JUMP_DISTANCE : reach.DISTANCE
  const lock = move.id === 'SuperAttackFar' && c.baseMoves.throw_reach !== undefined ? 'The baton throw reach changes this move: untick it above to stretch the move'
    : ricochets(c) && basemoves.THROW_MOVES.includes(move.id) ? 'The baton ricochet throws with this move: untick it above to stretch the move'
    : reach.RETURNS.includes(move.id) && longThrows(c) ? `${sentence(throwReachName(c))} needs the baton's long hit segment: untick it above to stretch the move`
      : move.id === basemoves.AIR_STATE && airThrows(c) ? 'The air throw plays here: untick it above to stretch the move' : undefined
  return (
    <tr>
      <td><label className="check" title={want ? undefined : lock}><input type="checkbox" checked={Boolean(want)} disabled={(!plan || lock !== undefined) && !want} onChange={(e) => {
        if (e.target.checked && plan) c.moveReach[move.id] = freshReach(move, plan)
        else delete c.moveReach[move.id]
        edited()
      }} /> {move.label}</label></td>
      <td>
        {!plan ? <span className="muted">-</span> : plan.limbs.length < 2 ? limbNames(plan.limbs) : (
          <select disabled={!want} value={want?.limbs?.length === 1 ? want.limbs[0] : ''} onChange={(e) => {
            if (e.target.value) want.limbs = [e.target.value as reach.Limb]
            else delete want.limbs
            edited()
          }}>
            <option value="">{limbNames(plan.limbs)}</option>
            {plan.limbs.map((l) => <option key={l} value={l}>{reach.LIMB_LABELS[l]}</option>)}
          </select>
        )}
      </td>
      <td>
        {!plan ? <span className="muted">The move's animation can't stretch now: untick it.</span>
          : want && stale(plan, want) ? <span className="muted">Set for the move's other animation. <button onClick={() => { c.moveReach[move.id] = freshReach(move, plan); edited() }}>Reset</button></span>
          : plan.kind === 'wire' ? "Out to the wire's end"
          : plan.kind === 'pull' ? 'Out to the object and back with it'
          : <span><NumberInput disabled={!want} min={range[0]} max={range[1]} step={plan.kind === 'jump' ? 0.05 : 0.5} value={want?.distance ?? defaultDistance(move, plan.kind)} onChange={(v) => {
            want.distance = Math.round(v * 100) / 100
            edited()
          }} /> m {far(plan.kind)}{plan.kind === 'hit' && reach.RETURNS.includes(move.id) ? ', back from a hit' : ''}
            {plan.kind === 'jump' && <> <label className="check"><input type="checkbox" disabled={!want} checked={Boolean(want?.hold)} onChange={(e) => {
              if (e.target.checked) want.hold = true
              else delete want.hold
              edited()
            }} /> Hold while airborne</label></>}</span>}
      </td>
    </tr>
  )
}

function RicochetHit({ rico, normal, onChange }: { rico: Ricochet | undefined; normal: number | undefined; onChange: (r: Ricochet) => void }) {
  const trail = rico?.trail
  const paint = (next: Partial<RicochetTrail>) => onChange({ ...rico!, trail: { ...trail!, ...next } })
  return (
    <>
      <tr>
        <td><label className="check" title={rico ? undefined : 'Tick the baton ricochet above to set its damage'}><input type="checkbox" checked={rico?.damage !== undefined} disabled={!rico || normal === undefined}
          onChange={(e) => onChange({ ...rico!, damage: e.target.checked ? normal : undefined })} /> Ricochet damage</label></td>
        <td className="num">{normal ?? '-'}</td>
        <td><NumberInput disabled={rico?.damage === undefined} min={RICOCHET_DAMAGE[0]} max={RICOCHET_DAMAGE[1]} step={1} value={rico?.damage ?? null} onChange={(v) => onChange({ ...rico!, damage: Math.round(v) })} /></td>
      </tr>
      <tr>
        <td><label className="check" title={rico ? undefined : 'Tick the baton ricochet above to color its trail'}><input type="checkbox" checked={trail !== undefined} disabled={!rico}
          onChange={(e) => onChange({ ...rico!, trail: e.target.checked ? { color: RICOCHET_TRAIL, alt_color: RICOCHET_TRAIL } : undefined })} /> Ricochet trail color</label></td>
        <td className="num">white, blue glow</td>
        <td>{trail ? <>
          <span className="check">Costume 1 <ColorButton color={trail.color} alpha onChange={(color) => paint({ color })} /></span><br />
          <span className="check">Costume 2 <ColorButton color={trail.alt_color} alpha onChange={(alt_color) => paint({ alt_color })} /></span>
        </> : '-'}</td>
      </tr>
    </>
  )
}

// Options for one base's own moves; only Daredevil's so far.
function BaseMoves() {
  const c = store.character
  const bv = store.baseDetails()
  const mv = c.baseMoves
  const edited = () => store.touch('character')
  const reach = mv.throw_reach !== undefined
  const cable = mv.throw_cable !== undefined
  const farSwapped = Boolean(c.moves.SuperAttackFar), longHit = longHitStretch(c)
  const held = mv.holster !== undefined
  const gripped = mv.grip !== undefined
  const off = mv.no_throw !== undefined
  const air = airThrows(c)
  const airReach = mv.air_throw_reach !== undefined
  const shield = shieldThrows(c)
  const back = throwReturns(c)
  const rico = mv.ricochet
  const throwChanged = basemoves.THROW_MOVES.find((id) => c.moves[id] || c.moveReach[id] || c.moveIdle.includes(id))
  const ricoClash = off ? 'The baton throw is off: tick it back on to ricochet the baton' : shield ? 'The shield throw is on: untick it to ricochet the baton' : c.projectile.on || c.projectile.remove ? 'The Projectiles page replaces or removes projectiles: untick that to ricochet the baton' : throwChanged ? `${MOVE_IDS.get(throwChanged)!.label} is changed on this page: set it back to ricochet the baton` : undefined
  const backClash = off ? 'The baton throw is off: tick it back on to bounce the baton back off an enemy' : shield ? 'The shield throw is on: it has its own return' : undefined
  const clash = airThrowClashes(c)[0]
  const shieldClash = reach ? 'The baton throw reach is set: untick it to throw the shield' : off ? 'The baton throw is off: tick it back on to throw the shield' : air ? 'The air throw throws the baton: untick it to throw the shield' : back ? 'The baton bounces back off an enemy: untick that to throw the shield' : rico ? 'The baton ricochet is on: untick it to throw the shield' : undefined
  const stretchedTitle = longHit ? `${sentence(longHit)} is stretched below and takes the baton's long hit segment: untick it to set the reach` : undefined
  return (
    <>
      <OptionCard plain head={`${label(c.base)}-specific moves`} note={<>
        Whatever is fixed to game bone 39, the baton, is what flies. On the Materials page, fix a prop to that bone.<br />
        The cable is drawn from the forearm to the baton all the time. Setting a custom holster location requires the baton cable to be off.
        {gripped && <><br />The baton is held where it is modeled in the {mv.grip!.hand} hand (moved by the grip below) instead of in {label(c.base)}'s animated grip, and throws leave from that hand and come back to it.{mv.grip!.hand === 'left' && ' The cable runs from the right forearm, so it has to be off.'}</>}
        {farSwapped && <><br />Super attack far is swapped above, so the reach can't be changed.</>}
        {longHit && <><br />{sentence(longHit)} is stretched below, so the throw reaches can't be changed.</>}
        {mv.no_throw === 'in_hand' && <><br />With the throw off, super attack far, ranged attack and dodge exit super attack keep their animation, but the baton stays in the hand and hits up close.</>}
        {mv.no_throw === 'attack_far' && <><br />With the throw off, super attack far, ranged attack and dodge exit super attack play the "Attack far" lunge instead and hit with its damage. Super moves still cost their energy, and any of them changed above keeps its animation.</>}
        {back && !rico && <><br />When the thrown baton hits an enemy it bounces back at once, as it does off a prop, instead of flying on to its full reach. The air throw still flies its full reach.</>}
        {back && rico && <><br />With the baton ricochet on, only the super rise attack's baton still uses "On enemy hit".</>}
        {rico && <><br />Baton ricochet: {label(c.base)} can move, jump and attack as soon as the baton leaves the hand. It bounces off opponents, objects, walls and the ground. Up to the minimum it always looks for another bounce; from there to the maximum it only takes one that's near the way back. Its hits knock opponents back, as the baton's do, or only make them stumble with that unticked. A throw can come back to the same opponent or object after another bounce; with that unticked it hits each of them once, and only walls and the ground again. The leftover pieces of broken barrels, crates and scenery can be walked through but still count as something to bounce off; with that unticked the baton ignores them. If something blocks it after its last bounce it drops: walk over it to pick it up, or it returns by itself after the time set. 0 brings it back right away.<br />It hits fighters and objects for the baton throw's damage on the Stats page unless its own is set. The trail color tints the streak and glow behind it: dark colors are faint, and a fully transparent color (0%) hides them.</>}
        {air && <><br />The air throw makes the super jump attack throw the baton from the air, aimed at the opponent's height (up to 45° down), instead of diving at them. {rico ? 'It ricochets like the other throws.' : "It hits with the baton throw's damage."} Its reach is the baton throw's unless the air throw reach is set{rico ? '.' : ': the shorter the reach, the sooner the baton comes back and the shorter the hover.'}</>}
        {airReach && !reach && !rico && <><br />The air throw reach also makes the baton's hit {formatG(basemoves.HIT_REACH)} m longer at each end, so the baton's ground moves hit a little further too.</>}
        {shield && <><br />PSP Captain America Shield Throw: Super attack far and ranged attacks throw the prop, with the ranged attack's animation, as a projectile that survives what it hits (21 damage). {mv.shield_throw!.return === 'physics' ? 'It bounces off enemies and walls, and comes back only if a bounce brings it within reach, otherwise reappearing on the arm after 2 seconds.' : 'After a hit, a bounce, or 20 m of flight, it flies back without dealing damage. One that can\'t get back reappears on the arm after 4 seconds.'} While it's away it can't be thrown again, and while it's on the arm the character takes 10% less damage (20% while blocking).</>}
      </>}>
        <table className="gameplay grid">
        <thead><tr><th>Value</th><th className="num">Base</th><th>New</th></tr></thead>
        <tbody>
          <tr>
            <td><label className="check" title={reach ? undefined : off ? 'The baton throw is off: tick it back on to set its reach' : shield ? 'The shield throw is on: the shield flies until it hits something' : stretchedTitle}><input type="checkbox" checked={reach} disabled={(farSwapped || (longHit !== null && !rico) || off || shield) && !reach} onChange={(e) => {
              if (e.target.checked) mv.throw_reach = 35
              else delete mv.throw_reach
              edited()
            }} /> Baton throw reach</label></td>
            <td className="num">{bv ? `${formatG(bv.gameplay.throw_reach)} m` : '-'}</td>
            <td><span><NumberInput disabled={!reach} min={THROW_REACH[0]} max={THROW_REACH[1]} step={1} value={mv.throw_reach ?? null} onChange={(v) => {
              mv.throw_reach = Math.round(v * 10) / 10
              edited()
            }} /> m</span></td>
          </tr>
          <tr>
            <td><label className="check" title={off ? undefined : reach ? 'The baton throw reach is set: untick it to turn the throw off' : air ? 'The air throw throws the baton: untick it to turn the throw off' : shield ? 'The shield throw is on: untick it to turn the throw off' : back ? 'The baton bounces back off an enemy: untick that to turn the throw off' : rico ? 'The baton ricochet is on: untick it to turn the throw off' : undefined}><input type="checkbox" checked={off} disabled={(reach || air || shield || back || rico !== undefined) && !off} onChange={(e) => {
              if (e.target.checked) mv.no_throw = 'in_hand'
              else delete mv.no_throw
              edited()
            }} /> Baton throw</label></td>
            <td className="num">thrown</td>
            <td><select disabled={!off} value={mv.no_throw ?? 'in_hand'} onChange={(e) => { mv.no_throw = e.target.value as NoThrow; edited() }}>
              <option value="in_hand">off, baton in hand</option><option value="attack_far">off, Attack far</option></select></td>
          </tr>
          <tr>
            <td><label className="check" title={back ? undefined : backClash}><input type="checkbox" checked={back} disabled={!back && backClash !== undefined} onChange={(e) => {
              if (e.target.checked) mv.throw_return = true
              else delete mv.throw_return
              edited()
            }} /> On enemy hit</label></td>
            <td className="num">passes through</td>
            <td>{back ? 'bounces back' : '-'}</td>
          </tr>
          <tr>
            <td><label className="check" title={rico ? undefined : ricoClash}><input type="checkbox" checked={rico !== undefined} disabled={!rico && ricoClash !== undefined} onChange={(e) => {
              if (e.target.checked) {
                mv.ricochet = defaultRicochet()
                mv.throw_cable = false
              } else delete mv.ricochet
              edited()
            }} /> Baton ricochet</label></td>
            <td className="num">off</td>
            <td><span>Min <NumberInput disabled={!rico} min={RICOCHET_BOUNCES[0]} max={RICOCHET_BOUNCES[1]} step={1} value={rico?.min_bounces ?? null} onChange={(v) => {
              const min = Math.round(v)
              mv.ricochet = { ...rico!, min_bounces: min, max_bounces: Math.max(min, rico!.max_bounces) }
              edited()
            }} /> Max <NumberInput disabled={!rico} min={rico?.min_bounces} max={RICOCHET_BOUNCES[1]} step={1} value={rico?.max_bounces ?? null} onChange={(v) => {
              mv.ricochet = { ...rico!, max_bounces: Math.round(v) }
              edited()
            }} /> bounces</span><br />
            <span>Returns <NumberInput disabled={!rico} min={RICOCHET_RETURN[0]} max={RICOCHET_RETURN[1]} step={0.5} value={rico?.return_time ?? null} onChange={(v) => {
              mv.ricochet = { ...rico!, return_time: Math.round(v * 10) / 10 }
              edited()
            }} /> s after it drops or is lost</span><br />
            <label className="check"><input type="checkbox" checked={rico?.knockback ?? false} disabled={!rico} onChange={(e) => {
              mv.ricochet = { ...rico!, knockback: e.target.checked }
              edited()
            }} /> Hits knock opponents back</label><br />
            <label className="check"><input type="checkbox" checked={rico?.repeat_hits ?? false} disabled={!rico} onChange={(e) => {
              mv.ricochet = { ...rico!, repeat_hits: e.target.checked }
              edited()
            }} /> Can hit the same opponent or object again</label><br />
            <label className="check"><input type="checkbox" checked={rico?.debris ?? false} disabled={!rico} onChange={(e) => {
              mv.ricochet = { ...rico!, debris: e.target.checked }
              edited()
            }} /> Can bounce off leftover pieces of broken objects</label></td>
          </tr>
          <RicochetHit rico={rico} normal={bv ? damage.throwDamage(c.gameplay, bv.gameplay[damage.KEYS[damage.THROW_TIER]]) : undefined} onChange={(r) => { mv.ricochet = r; edited() }} />
          <tr>
            <td><label className="check" title={!air && clash ? sentence(clash) : !air && shield ? 'The shield throw is on: untick it to throw the baton from the air' : undefined}><input type="checkbox" checked={air} disabled={!air && (clash !== undefined || shield)} onChange={(e) => {
              if (e.target.checked) mv.air_throw = true
              else {
                delete mv.air_throw
                delete mv.air_throw_reach
              }
              edited()
            }} /> Super jump attack</label></td>
            <td className="num">dive</td>
            <td>{air ? 'air baton throw' : '-'}</td>
          </tr>
          <tr>
            <td><label className="check" title={airReach ? undefined : !air ? 'Tick the super jump attack above to set how far it throws' : stretchedTitle}><input type="checkbox" checked={airReach} disabled={(!air || longHit !== null) && !airReach} onChange={(e) => {
              if (e.target.checked) mv.air_throw_reach = 15
              else delete mv.air_throw_reach
              edited()
            }} /> Air throw reach</label></td>
            <td className="num">{reach ? `${formatG(mv.throw_reach!)} m` : bv ? `${formatG(bv.gameplay.throw_reach)} m` : '-'}</td>
            <td><span><NumberInput disabled={!airReach} min={THROW_REACH[0]} max={THROW_REACH[1]} step={1} value={mv.air_throw_reach ?? null} onChange={(v) => {
              mv.air_throw_reach = Math.round(v * 10) / 10
              edited()
            }} /> m</span></td>
          </tr>
          <tr>
            <td><label className="check" title={shield ? undefined : shieldClash}><input type="checkbox" checked={shield} disabled={!shield && shieldClash !== undefined} onChange={(e) => {
              if (e.target.checked) {
                mv.shield_throw = { return: 'physics' }
                mv.throw_cable = false
                mv.grip ??= defaultGrip('right')
              } else delete mv.shield_throw
              edited()
            }} /> Shield throw (PSP Captain America)</label></td>
            <td className="num">baton</td>
            <td><select disabled={!shield} value={mv.shield_throw?.return ?? 'physics'} onChange={(e) => { mv.shield_throw = { return: e.target.value as ShieldReturn }; edited() }}>
              <option value="physics">bounces, as on the PSP</option><option value="fly_back">flies back to the hand</option></select></td>
          </tr>
          <tr>
            <td><label className="check"><input type="checkbox" checked={cable} onChange={(e) => {
              if (e.target.checked) mv.throw_cable = false
              else delete mv.throw_cable
              edited()
            }} /> Baton cable</label></td>
            <td className="num">on</td>
            <td><select disabled={!cable} value={mv.throw_cable === false ? 'off' : 'on'} onChange={(e) => { mv.throw_cable = e.target.value === 'on'; edited() }}>
              <option>off</option><option>on</option></select></td>
          </tr>
          <tr>
            <td><label className="check"><input type="checkbox" checked={held} onChange={(e) => {
              if (e.target.checked) {
                mv.holster = defaultHolster()
                mv.throw_cable = false
              } else delete mv.holster
              edited()
            }} />Baton holster location</label></td>
            <td className="num">forearm</td>
            <td>{held ? 'custom' : '-'}</td>
          </tr>
          <tr>
            <td><label className="check"><input type="checkbox" checked={gripped} onChange={(e) => {
              if (e.target.checked) mv.grip = defaultGrip('right')
              else delete mv.grip
              edited()
            }} /> Baton held in</label></td>
            <td className="num">right hand</td>
            <td><select disabled={!gripped} value={mv.grip?.hand ?? 'right'} onChange={(e) => {
              const hand = e.target.value as GripHand
              mv.grip = { ...mv.grip!, hand }
              if (hand === 'left') mv.throw_cable = false
              edited()
            }}><option value="right">right hand, as modeled</option><option value="left">left hand, as modeled</option></select></td>
          </tr>
        </tbody>
      </table>
      {gripped && mv.grip!.hand === 'left' && !off && !shield && !rico && <Warning title="Left-hand throws can't aim up or down">
        The game aims the far super attack{air ? ' and the air throw' : ''} by bending {label(c.base)}'s right arm, so a baton thrown from the left hand doesn't have much success with hitting opponents above or below Daredevil. Using the right hand is recommended.
      </Warning>}
      {held && <Holster />}
      {gripped && <GripPlace />}
      </OptionCard>
    </>
  )
}

const AXES = ["X (character's right)", 'Y (forward)', 'Z (up)']

function Holster() {
  const c = store.character
  return <HolsterPlace h={c.baseMoves.holster!} from="the chest" view="back" onChange={(next) => {
    c.baseMoves.holster = next
    store.touch('character')
  }} />
}

function GripPlace() {
  const c = store.character
  const g = c.baseMoves.grip!
  return <HolsterPlace h={{ position: g.position, rotation: g.rotation }} from="where it is modeled, turning about its middle" view="front" kind="grip" title="Grip" what="the baton" onChange={(next) => {
    c.baseMoves.grip = { hand: g.hand, position: next.position, rotation: next.rotation }
    store.touch('character')
  }} />
}

// Where a holster sits from its bone (from), as numbers and in 3D.
export function HolsterPlace({ h, from, view, kind = 'baton', title = 'Holster Location', what = "the prop's middle", previewArgs, onChange }: {
  h: HolsterPlan; from: string; view: 'back' | 'right' | 'front'; kind?: HolsterKind; title?: string; what?: string; previewArgs?: unknown[]; onChange: (h: HolsterPlan) => void
}) {
  const changed = Object.keys(h.drawn ?? {}).length
  const set = (what: 'position' | 'rotation', k: number, v: number) => {
    const next = [...h[what]] as [number, number, number]
    next[k] = what === 'position' ? Math.round(v * 1000) / 1000 : Math.round(v * 10) / 10
    onChange({ ...h, [what]: next })
  }
  return (
    <>
      <h4>{title}</h4>
      <Note>
        Where {what} sits from {from}.
        {kind === 'baton' && <><br />The "Prop in Hand" column of the Moves tables above picks where it is during each move.</>}
      </Note>
      {changed > 0 && <div className="row"><span>{changed} move{changed === 1 ? '' : 's'} changed from the default</span><button onClick={() => onChange({ position: h.position, rotation: h.rotation })}>Set all back</button></div>}
      <div className="row">
        <table className="gameplay grid">
          <thead><tr><th>Axis</th><th>Position</th><th>Rotation</th></tr></thead>
          <tbody>
            {AXES.map((axis, k) => (
              <tr key={axis}>
                <td>{axis}</td>
                <td><span><NumberInput min={HOLSTER_POSITION[0]} max={HOLSTER_POSITION[1]} step={0.01} value={h.position[k]} onChange={(v) => set('position', k, v)} /> m</span></td>
                <td><span><NumberInput min={HOLSTER_ROTATION[0]} max={HOLSTER_ROTATION[1]} step={5} value={h.rotation[k]} onChange={(v) => set('rotation', k, v)} /> °</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <PlacementView first={view} method="holsterPreview" args={previewArgs ?? [kind]} what={kind === 'grip' || kind === 'propgrip' ? 'the grip' : 'the holster'} />
      </div>
    </>
  )
}

export type HolsterKind = 'baton' | 'gun' | 'swap' | 'grip' | 'prop' | 'propgrip'

// The fitted model from a worker preview (holsterPreview, eyesPreview), turnable to three views.
export function PlacementView({ first, method, args = [], what }: { first: 'back' | 'right' | 'front'; method: string; args?: unknown[]; what: string }) {
  const s = useStore()
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef<Viewport | null>(null)
  const framed = useRef(false)
  const [report, setReport] = useState('')
  const argKey = JSON.stringify(args)
  useEffect(() => {
    view.current = new Viewport(canvas.current!)
    view.current.showBones = false
    return () => view.current?.dispose()
  }, [])
  useEffect(() => {
    if (!s.model) return
    let live = true
    const timer = window.setTimeout(() => {
      engine.call<{ meshes: MeshData[]; bones: BoneLine[]; focus?: [[number, number, number], number] } | string>(method, [copyCharacter({ ...store.character, glb: null }), ...(JSON.parse(argKey) as unknown[])]).then((r) => {
        if (!live || !view.current) return
        if (typeof r === 'string') {
          setReport('✖ ' + r)
          view.current.setScene([], [])
          return
        }
        setReport('')
        view.current.setScene(r.meshes, r.bones, !framed.current)
        if (!framed.current) {
          if (r.focus) view.current.focus(...r.focus)
          view.current.view(first)
        }
        framed.current = true
      }, (e) => live && setReport('✖ ' + errorText(e)))
    }, 200)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [s.versions.character, s.versions.model, s.versions.mapping, s.model, first, method, argKey])
  return (
    <div className="holster-view">
      <canvas ref={canvas} className="viewport" />
      {!s.model ? <Note>Import a model on the Model page to see {what}.</Note> : report && <Note>{report}</Note>}
      <div className="row">
        {(['back', 'right', 'front'] as const).map((n) => (
          <button key={n} className="small" onClick={() => view.current?.view(n)}>{n[0].toUpperCase() + n.slice(1)}</button>
        ))}
      </div>
    </div>
  )
}

const PROP_PLACE = { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] }

// The shot follows its prop; a grip in the prop's own hand loses its hand.
function setProp(i: number, next: HeldProp | null) {
  const c = store.character, was = c.props[i]
  const own = next && { ...next, moves: next.hand === was.hand ? next.moves : sameHand(next) }
  c.props = own ? c.props.map((p, j) => (j === i ? own : p)) : c.props.filter((_, j) => j !== i)
  if (c.shot?.prop === was.bone && (!own || own.bone !== was.bone)) c.shot = own ? { ...c.shot, prop: own.bone } : c.props.length ? { ...c.shot, prop: c.props[0].bone } : null
  store.touch('character')
}

const sameHand = (p: HeldProp): HeldProp['moves'] =>
  Object.fromEntries(Object.entries(p.moves).map(([id, g]) => [id, g && g.hand === p.hand ? { position: g.position, rotation: g.rotation } : g]))

function addProp(bone: number) {
  const c = store.character
  c.props = [...c.props, defaultHeldProp(bone)]
  store.touch('character')
}

function Props({ cat }: { cat: Catalog }) {
  const c = store.character
  const sk = store.skeleton()
  const free = sk ? propBones(sk) : []
  const taken = propTakenBones(c)
  const unused = free.filter((b) => !taken.has(b) && !c.props.some((p) => p.bone === b))
  return (
    <OptionCard plain head="Held Props" note="Assign props for certain moves and holster them the rest of the time. Props move between the two states immediately (no animation).">
      {!free.length ? <Note>{label(c.base)}'s skeleton has no prop bones to hold props on.</Note> : <>
        {c.props.map((p, i) => <PropCard key={i} cat={cat} index={i} prop={p} free={free} taken={taken} />)}
        {c.props.length < PROPS_MAX && <div className="row"><button disabled={!unused.length} onClick={() => addProp(unused[0])}>Add a prop</button>{!unused.length && <span className="muted">every prop bone is taken</span>}</div>}
      </>}
    </OptionCard>
  )
}

function PropCard({ cat, index, prop, free, taken }: { cat: Catalog; index: number; prop: HeldProp; free: number[]; taken: Map<number, string> }) {
  const c = store.character
  const sk = store.skeleton()!
  const [gripOf, setGripOf] = useState<string | null>(null)
  const boneName = (b: number) => sk.nodes[b]?.name ?? `bone ${b}`
  const roleName = (r: string) => (sk.node(r) === undefined ? r : boneName(sk.node(r)!))
  const set = (more: Partial<HeldProp>) => setProp(index, { ...prop, ...more })
  const offered = MOVES.filter((m) => holdable(m.id) && !prop.moves[m.id] && prop.moves[m.id] !== null && (animations(cat, c.base, m) || c.moves[m.id]))
  const picked = Object.keys(prop.moves)
  const grip = gripOf && prop.moves[gripOf]
  return (
    <div className="card">
      <div className="row">
        <label>Prop {index + 1}: game bone</label>
        <select value={prop.bone} onChange={(e) => set({ bone: Number(e.target.value) })}>
          {free.map((b) => <option key={b} value={b} disabled={b !== prop.bone && (taken.has(b) || c.props.some((q) => q.bone === b))}>{b} {boneName(b)}{taken.has(b) ? ` (${taken.get(b)})` : ''}</option>)}
        </select>
        <label>held in the</label>
        <select value={prop.hand} onChange={(e) => set({ hand: e.target.value as HeldProp['hand'] })}>
          <option value="right">right hand</option><option value="left">left hand</option>
        </select>
        <label>holstered on</label>
        <select value={prop.anchor} onChange={(e) => set({ anchor: e.target.value })}>
          {PROJECTILE_BONES.filter((r) => sk.node(r) !== undefined).map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
        </select>
        <span className="spacer" />
        <button onClick={() => setProp(index, null)}>Remove</button>
      </div>
      <HolsterPlace h={prop.holster} from={`the ${roleName(prop.anchor).toLowerCase()}`} view="back" kind="prop" previewArgs={['prop', index]} onChange={(next) => set({ holster: { position: next.position, rotation: next.rotation } })} />
      <h4>Held in the hand for</h4>
      {picked.length > 0 && (
        <table className="gameplay grid">
          <thead><tr><th>Move</th><th>Hand</th><th>Grip</th><th /></tr></thead>
          <tbody>{picked.map((id) => (
            <tr key={id}>
              <td>{MOVE_IDS.get(id)?.label ?? id}</td>
              <td><select value={prop.moves[id]?.hand ?? prop.hand} title="Another hand needs a grip of its own" onChange={(e) => {
                const hand = e.target.value as HeldProp['hand'], g = prop.moves[id] ?? { ...PROP_PLACE }
                set({ moves: { ...prop.moves, [id]: { position: g.position, rotation: g.rotation, ...(hand === prop.hand ? {} : { hand }) } } })
                if (hand !== prop.hand) setGripOf(id)
              }}><option value="right">right</option><option value="left">left</option></select></td>
              <td><label className="check"><input type="checkbox" checked={prop.moves[id] !== null} disabled={Boolean(prop.moves[id]?.hand && prop.moves[id]!.hand !== prop.hand)} onChange={(e) => {
                set({ moves: { ...prop.moves, [id]: e.target.checked ? { ...PROP_PLACE } : null } })
                setGripOf(e.target.checked ? id : null)
              }} /> its own</label>{prop.moves[id] && <button className="small" onClick={() => setGripOf(gripOf === id ? null : id)}>{gripOf === id ? 'Hide' : 'Edit'}</button>}</td>
              <td><button className="small" onClick={() => {
                set({ moves: Object.fromEntries(Object.entries(prop.moves).filter(([k]) => k !== id)) })
                if (gripOf === id) setGripOf(null)
              }}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <div className="row">
        <select value="" onChange={(e) => e.target.value && set({ moves: { ...prop.moves, [e.target.value]: null } })}>
          <option value="">Add a move...</option>
          {CATEGORIES.map((cat) => {
            const list = offered.filter((m) => m.category === cat)
            return list.length ? <optgroup key={cat} label={cat}>{list.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup> : null
          })}
        </select>
      </div>
      {gripOf && grip && <HolsterPlace h={grip} from="where it is modeled in the hand, turning about its middle" view="front" kind="propgrip" title={`Grip for ${MOVE_IDS.get(gripOf)?.label.toLowerCase() ?? gripOf}`} what="the prop"
        previewArgs={['propgrip', index, gripOf]} onChange={(next) => set({ moves: { ...prop.moves, [gripOf]: { ...prop.moves[gripOf], position: next.position, rotation: next.rotation } } })} />}
    </div>
  )
}

const RANGE_GRAB_FROM: Record<string, string> = { male: 'spiderman', female: 'spiderman', brute: 'venom' }

// Magneto's effect slot 3 is a beam or blood on other bases.
function takeRangeGrabFly(cat: Catalog) {
  const c = store.character
  takeAll(cat, 'magneto', RANGE_GRAB_FLY)
  for (const id of RANGE_GRAB_FLY) if (c.moves[id]) c.moveEffects[id] ??= 'none'
}

function setRangeGrab(cat: Catalog, on: boolean) {
  const c = store.character
  if (on) {
    c.baseMoves.range_grab = true
    const pick = RANGE_GRAB_FROM[cat[c.base].body]
    const from = cat[pick] ? pick : keys().find((k) => k !== c.base && animations(cat, k, MOVE_IDS.get('WirePull')!))
    if (from) takeAll(cat, from, RANGE_GRAB)
    if (fliesOrGlides(c)) takeRangeGrabFly(cat)
    return
  }
  delete c.baseMoves.range_grab
  delete c.gameplay.pickup_range
  for (const id of [...RANGE_GRAB, ...RANGE_GRAB_FLY]) {
    delete c.moves[id]
    delete c.moveEffects[id]
    delete c.moveReach[id]
    delete c.moveAnims[id]
  }
}

const PICKUP = GAMEPLAY.pickup_range

function PickupRange() {
  const c = store.character
  const gp = c.gameplay
  const own = gp.pickup_range !== undefined
  const base = Number(store.baseDetails()?.gameplay.pickup_range ?? 10)
  const edited = () => store.touch('character')
  return (
    <div className="row">
      <label className="check"><input type="checkbox" checked={own} onChange={(e) => {
        if (e.target.checked) gp.pickup_range = base
        else delete gp.pickup_range
        edited()
      }} /> Range (uses own if not set)</label>
      <span><NumberInput disabled={!own} min={PICKUP[0]} max={PICKUP[1]} step={0.5} value={gp.pickup_range ?? base} onChange={(v) => {
        gp.pickup_range = Math.round(v * 10) / 10
        edited()
      }} /> m</span>
    </div>
  )
}

// Given to a base, or turned off on one that has it.
function RangeGrab({ cat }: { cat: Catalog }) {
  const c = store.character
  if (PICKUP_BASES.includes(c.base)) {
    return (
      <ToggleCard title="Range grab" checked={c.gameplay.range_grab !== false} onChange={(v) => {
        if (v) delete c.gameplay.range_grab
        else c.gameplay.range_grab = false
        store.touch('character')
      }} note={`${label(c.base)} pulls props in from a distance. Turned off, ${label(c.base)} picks props up only up close, as other characters do, on the ground and in flight. The CPU playing the character loses it too.`}>
        <PickupRange />
      </ToggleCard>
    )
  }
  const on = Boolean(c.baseMoves.range_grab)
  const rows = [...RANGE_GRAB, ...RANGE_GRAB_FLY.filter((id) => c.moves[id] || fliesOrGlides(c))]
  return (
    <ToggleCard title="Range grab" checked={on} onChange={(v) => {
      setRangeGrab(cat, v)
      store.touch('character')
    }} note={<>
      Lets {label(c.base)} pick up props from a distance (limited by lift strength). {c.base !== 'daredevil' && <>No line is drawn to the object.</>}
    </>}>
      <PickupRange />
      <table className="gameplay grid fixed">
        <thead><tr><th className="c-move">Action</th><th>Taken from</th><th className="c-fx">Effects</th></tr></thead>
        <tbody>{rows.map((id) => <AddedRow key={id} cat={cat} move={MOVE_IDS.get(id)!} required={RANGE_GRAB.includes(id)} />)}</tbody>
      </table>
    </ToggleCard>
  )
}

const RECOVER_FROM: Record<string, string> = { male: 'wolverine', female: 'elektra', brute: 'thing' }

const recoverAdded = (cat: Catalog) => RECOVER.filter((id) => !animations(cat, store.character.base, MOVE_IDS.get(id)!))

function setRecover(cat: Catalog, on: boolean) {
  const c = store.character
  const ids = recoverAdded(cat)
  if (!on) {
    for (const id of ids) {
      delete c.moves[id]
      delete c.moveEffects[id]
      delete c.moveAnims[id]
    }
    return
  }
  const has = (k: string) => Boolean(cat[k] && animations(cat, k, MOVE_IDS.get(RECOVER[0])!))
  const pick = RECOVER_FROM[cat[c.base].body]
  const from = has(pick) ? pick : keys().find((k) => k !== c.base && has(k))
  if (from) takeAll(cat, from, ids)
}

function KnockdownRecovery({ cat }: { cat: Catalog }) {
  const c = store.character
  const ids = recoverAdded(cat)
  return (
    <ToggleCard title="Knockdown recovery" checked={ids.some((id) => c.moves[id])} onChange={(v) => {
      setRecover(cat, v)
      store.touch('character')
    }} note={<>Lets {label(c.base)} recover smoothly when knocked into the air, instead of hitting the ground/wall. Costs the super jump's energy.</>}>
      {ids.some((id) => c.moves[id]) && (
        <table className="gameplay grid fixed">
          <thead><tr><th className="c-move">Action</th><th>Taken from</th><th className="c-fx">Effects</th></tr></thead>
          <tbody>{ids.map((id) => <AddedRow key={id} cat={cat} move={MOVE_IDS.get(id)!} required={id === RECOVER[0]} />)}</tbody>
        </table>
      )}
    </ToggleCard>
  )
}

const GLIDE_FROM: Record<string, string> = { male: 'magneto', female: 'storm', brute: 'roekel' }

const glideAdded = (cat: Catalog) => (FLYERS.includes(store.character.base) ? [] : GLIDE.filter((id) => !animations(cat, store.character.base, MOVE_IDS.get(id)!)))
const glideFroms = (cat: Catalog) => FLYERS.filter((k) => cat[k] && animations(cat, k, MOVE_IDS.get(GLIDE[0])!))

function setGlide(cat: Catalog, on: boolean) {
  const c = store.character, gp = c.gameplay
  const ids = glideAdded(cat)
  if (!on) {
    delete gp.glide
    delete gp.glide_sink
    delete gp.glide_speed
    for (const id of [...ids, ...(c.baseMoves.range_grab && !fliesOrGlides(c) ? RANGE_GRAB_FLY : [])]) {
      delete c.moves[id]
      delete c.moveEffects[id]
      delete c.moveReach[id]
      delete c.moveAnims[id]
    }
    return
  }
  gp.glide = true
  if (c.baseMoves.range_grab && !c.moves[RANGE_GRAB_FLY[0]]) takeRangeGrabFly(cat)
  if (gp.flight === false) delete gp.flight
  if (gp.glide_sink === undefined && store.baseDetails()?.gameplay.glide_sink !== GLIDE_SINK_DEFAULT) gp.glide_sink = GLIDE_SINK_DEFAULT
  const froms = glideFroms(cat)
  const pick = GLIDE_FROM[cat[c.base].body]
  const from = froms.includes(pick) ? pick : froms[0]
  if (ids.length && from) takeAll(cat, from, ids)
}

function Gliding({ cat }: { cat: Catalog }) {
  const c = store.character, gp = c.gameplay
  const edited = () => store.touch('character')
  const base = store.baseDetails()?.gameplay
  const flyer = FLYERS.includes(c.base)
  const ids = glideAdded(cat)
  const froms = glideFroms(cat)
  const picked = new Set(ids.flatMap((id) => c.moves[id] ?? []))
  const speed = (key: 'glide_sink' | 'glide_speed', name: string, [lo, hi]: [number, number]) => (
    <div className="row">
      <label>{name}</label>
      <span><NumberInput min={lo} max={hi} step={0.5} value={gp[key] ?? base?.[key] ?? null} onChange={(v) => {
        gp[key] = Math.round(v * 10) / 10
        edited()
      }} /> m/s{base?.[key] !== undefined && <span className="muted"> ({label(c.base)}'s flight: {formatG(base[key])})</span>}</span>
    </div>
  )
  return (
    <ToggleCard title="Gliding" checked={Boolean(gp.glide)} onChange={(v) => {
      setGlide(cat, v)
      edited()
    }} note={<>
      {flyer ? `Turns ${label(c.base)}'s flight into a glide` : `Lets ${label(c.base)} glide`}: hold L in the air to glide down at a steady speed, at the same energy cost as flight.
      Disables ground takeoff and flying up.
    </>}>
      {gp.glide && (
        <>
          {speed('glide_sink', 'Sink speed', GLIDE_SINK)}
          {speed('glide_speed', 'Forward speed', GLIDE_SPEED)}
          {ids.length > 0 && (
            <>
              <Note>{label(c.base)} has no flight moves, so each one is copied in from a flyer.</Note>
              <div className="row">
                <label>Take all from</label>
                <select value={picked.size === 1 ? [...picked][0] : ''} onChange={(e) => {
                  if (!e.target.value) return
                  takeAll(cat, e.target.value, ids)
                  edited()
                }}>
                  {picked.size !== 1 && <option value="">(mixed)</option>}
                  {froms.map((k) => <option key={k} value={k}>{label(k)}{cat[k].body !== cat[c.base].body ? ` (${cat[k].body}, approximate)` : ''}</option>)}
                </select>
              </div>
              <table className="gameplay grid fixed">
                <thead><tr><th className="c-move">Action</th><th>Taken from</th><th className="c-fx">Effects</th></tr></thead>
                <tbody>{ids.map((id) => <AddedRow key={id} cat={cat} move={MOVE_IDS.get(id)!} required={id === GLIDE[0]} />)}</tbody>
              </table>
            </>
          )}
        </>
      )}
    </ToggleCard>
  )
}

function ProjectileMoves({ cat }: { cat: Catalog }) {
  const c = store.character, p = c.projectile
  const ids = launchMoves(cat), added = rangedAdded(cat)
  const froms = shooters(cat)
  const picked = new Set([...ids, ...added].flatMap((m) => c.moves[m.id] ?? []))
  const fires = ids.filter((m) => (c.moveAnims[m.id] ? c.moveAnims[m.id].shot !== undefined : shotAt(cat, c.moves[m.id] ?? c.base, m) !== null)).length
    + added.filter((m) => c.moves[m.id]).length
  return (
    <ToggleCard title="Projectile moves" checked={p.on} onChange={(v) => {
      giveProjectile(cat, v)
      store.touch('character')
    }} note={<>
      {label(c.base)} has no projectile of its own. Ticked, it launches {projectileswap.labelOf(p)} from the moves below. Customize the projectile on the Projectiles page.
      {c.base === 'daredevil' && <><br />{batonTip(`${label(c.base)}-specific moves below`)}</>}
    </>}>
      {p.on && (
        <>
          <Note>
            Each move launches the projectile when it's taken from a character whose version shoots, or plays an imported clip with a shot time. {fires} of {ids.length + added.length} do.
          </Note>
          <div className="row">
            <label>Take all from</label>
            <select value={picked.size === 1 ? [...picked][0] : ''} onChange={(e) => {
              if (!e.target.value) return
              takeShots(cat, e.target.value, false)
              store.touch('character')
            }}>
              {picked.size !== 1 && <option value="">{picked.size ? '(mixed)' : '(choose)'}</option>}
              {froms.map((k) => <option key={k} value={k}>{label(k)}{cat[k].body !== cat[c.base].body ? ` (${cat[k].body}, approximate)` : ''}</option>)}
            </select>
          </div>
          {added.length > 0 && (
            <>
              <table className="gameplay grid fixed">
                <thead><tr><th className="c-move">Action</th><th>Taken from</th><th className="c-fx">Effects</th></tr></thead>
                <tbody>{added.map((m) => <AddedRow key={m.id} cat={cat} move={m} required={false} />)}</tbody>
              </table>
            </>
          )}
          <table className="gameplay grid fixed">
            <thead><tr><th className="c-move">Move</th><th className="c-anim">{label(c.base)}'s animation</th><th>Taken from</th><th className="c-fx">Effects</th>{c.baseMoves.holster && <th className="c-held">Prop in hand?</th>}<th className="c-held">Shoots?</th></tr></thead>
            <tbody>{ids.map((m) => <MoveRow key={m.id} cat={cat} move={m} shotCell />)}</tbody>
          </table>
        </>
      )}
    </ToggleCard>
  )
}

function setStun(cat: Catalog, on: boolean) {
  const c = store.character
  const own = STUN_BASES.includes(c.base)
  if (on === own) delete c.gameplay.low_energy_stun
  else c.gameplay.low_energy_stun = on
  if (own) return
  const from = STUN_BASES.find((k) => cat[k])
  if (on && from) takeAll(cat, from, LOW_ENERGY_STUN)
  else if (!on) {
    for (const id of LOW_ENERGY_STUN) {
      delete c.moves[id]
      delete c.moveEffects[id]
      delete c.moveAnims[id]
    }
  }
}

function LowEnergyStun({ cat }: { cat: Catalog }) {
  const c = store.character
  const own = STUN_BASES.includes(c.base)
  const on = c.gameplay.low_energy_stun ?? own
  return (
    <ToggleCard title="Low-energy stun" checked={on} onChange={(v) => {
      setStun(cat, v)
      store.touch('character')
    }} note={own ? "When Megalith's energy is low, he's stunned in place for a moment." : "Megalith's low-energy stun effect. The stun animation is copied into this character like a swapped move."}>
      {!own && (
        <table className="gameplay grid fixed">
          <thead><tr><th className="c-move">Action</th><th>Taken from</th><th className="c-fx">Effects</th></tr></thead>
          <tbody>{LOW_ENERGY_STUN.map((id) => <AddedRow key={id} cat={cat} move={MOVE_IDS.get(id)!} required />)}</tbody>
        </table>
      )}
    </ToggleCard>
  )
}