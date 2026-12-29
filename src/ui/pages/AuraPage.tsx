import { Fragment, useState } from 'react'
import * as budget from '../../core/build/budget'
import * as cloth from '../../core/build/cloth'
import * as effects from '../../core/build/effects'
import * as effectsets from '../../core/build/effectsets'
import * as trails from '../../core/build/trails'
import { auraSet, CLOTH_COLUMNS, CLOTH_DRAG, CLOTH_FLOATS, CLOTH_GRAVITY, CLOTH_LENGTH, CLOTH_MASS, CLOTH_MAX_PIECES, CLOTH_MAX_POINTS, CLOTH_POSITION, CLOTH_PRESETS, CLOTH_RADIUS, CLOTH_ROWS, CLOTH_TURBULENCE, CLOTH_WIDTH,
  BLOODLESS, defaultBlood, clothPanels, clothPreset, type ClothPiece, type ClothPoint, type ClothPreset, clothUpload, copyCharacter, EYE_POSITION, EYE_SIZE, EYE_X, EYE_YZ, FLAME_SIZE, GLINT_BASES, GLINT_HANDS, GLINT_POSITION, glintDefault, type GlintHand, type GlintSpot, gunBone, gunOf, isOff, POWER_AURA, swapBone, switchOff, textureNamed, TRAIL_LENGTH } from '../../core/package/imperfect'
import { BoneSelect, PositionTable } from '../components/bones'
import { ColorButton, Note, NumberInput, OptionCard, ToggleCard, Warning } from '../components/common'
import { engine, errorText } from '../engine'
import { decodePicture, pickFile } from '../../io/files'
import { encodePng } from '../../core/image/png'
import type { RgbaImage } from '../../core/image/rgba'
import { store, useStore } from '../store'
import { PICTURES } from './MaterialsPage'
import { PlacementView } from './MovesPage'

const TEXTS: [string, string][] = [
  ['base', "Base: The normal base character's"],
  ['swap', "Swapped: costume 1 gets the base's alternate aura and costume 2 the normal one"],
  ['tint', "Tinted: the base's aura and effects are recolored"],
]

const SET_TEXTS: [string, string][] = [
  ['base', 'Base: their own colors on both costumes'],
  ['swap', 'Swapped: not available, as the set has no costume 2 effects'],
  ['tint', 'Tinted: the effects are recolored'],
]

const LEVELS: [string, string][] = [
  ['all', 'Everything: idle, power-up and costume effects, and projectiles'],
  ['power', 'Idle and power-up effects only'],
]

const FLAME_MODES: [string, string][] = [
  ['parts', 'On chosen body parts'],
  ['body', 'Over the entire body'],
]

const PARTS: [string, string][] = [
  ['head', 'Head'], ['chest', 'Chest'], ['r_hand', 'Right hand'], ['l_hand', 'Left hand'], ['r_foot', 'Right foot'], ['l_foot', 'Left foot'],
]

const TRAIL_PARTS: [string, string][] = [['arms', 'Arms'], ['legs', 'Legs'], ['body', 'Body'], ['head', 'Head']]

const EYE_AXES: [string, [number, number]][] = [['X (apart)', EYE_X], ['Y (forward)', EYE_YZ], ['Z (up)', EYE_YZ]]

const kb = (n: number) => (n / 1024).toFixed(1)

const SHEEN_MODES: [string, string][] = [
  ['keep', "Keep: on the base's blades"],
  ['off', 'Off'],
  ['move', 'Moved: along a line on a bone you choose, per hand'],
]
const HAND_LABELS: Record<GlintHand, string> = { right: 'Right hand', left: 'Left hand' }

function FlameColor({ color, onChange }: { color: string | null; onChange: (c: string | null) => void }) {
  return (
    <span className="check">
      <select value={color === null ? 'fire' : 'color'} onChange={(e) => onChange(e.target.value === 'fire' ? null : '#FF6A00')}>
        <option value="fire">The game's fire</option>
        <option value="color">Recolored</option>
      </select>
      {color !== null && <ColorButton color={color} alpha onChange={onChange} />}
    </span>
  )
}

export function AuraPage() {
  useStore()
  const s = store
  const c = s.character
  const base = s.base()
  const details = s.baseDetails()
  const edited = () => s.touch('character')
  const tint = c.aura.mode === 'tint'
  const set = effectsets.SETS[auraSet(c)] ?? null
  const f = c.flames
  const flameMode = f.body ? 'body' : f.parts.length ? 'parts' : 'none'
  const t = c.trails
  const e = c.eyes
  const fireBytes = trails.cost(f, { ...t, parts: [] })
  const trailBytes = trails.cost(f, t) - fireBytes
  const eyeBytes = trails.cost(f, t, e) - fireBytes - trailBytes
  const extras = trails.label(f, t, e, c.cloth, c.blood)
  const shareBytes = budget.sharedBytes(c, budget.fromFigures(details?.effects))
  const bloodBytes = c.blood ? budget.fromFigures(details?.effects).blood(c.blood) : 0
  const plans = s.tintPlans() ?? {}
  const hide = effects.hidden(c.aura.color, c.aura.alt_color)
  const tooBig = (level: string) => effects.tintLevel(plans, level, shareBytes, hide) !== level
  const memory = (level: string) => {
    const p = plans[effects.planKey(level, hide)]
    if (!p) return ''
    const extra = effects.planExtra(p, shareBytes)
    if (tooBig(level)) return ` (needs ${kb(extra)} KB of game memory, more than a match can spare)`
    return extra ? ` (adds ${kb(extra)} KB of game memory)` : ' (fits the game\'s memory)'
  }
  let about = 'Choose your game disc to see what the base character\'s aura is.'
  let tintable = true
  let cost = ''
  const level = effects.tintLevel(plans, c.aura.tint, shareBytes, hide)
  const plan = plans[effects.planKey(level, hide)]
  const setCost = set && plans.none ? effects.planExtra(plans.none, shareBytes) : 0
  if (set) {
    about = `${set.label} effects: ${set.parts.join(', ')}.`
    if (plan && tint) {
      const extra = effects.planExtra(plan, shareBytes)
      cost = (level !== c.aura.tint ? `The full tint${extras ? ` with ${extras}` : ''} needs more memory than a match can spare, so ${effects.fallback(level, set, base?.label ?? 'the base')}. ` : '') +
        `The set and its tinted copies take ${plan.bytes} bytes of the game's effect memory${extra ? `; the patch adds ${extra} bytes to it for them${extras ? ` and the ${extras}` : ''}` : ', which fits'}.`
    }
  } else if (base && details && plans.all) {
    tintable = details.tint.all.roots.length > 0 || details.tint.all.alt.length > 0
    about = `${base.label}'s effects: ${details.tint.power.roots.join(', ') || 'none'}. ${tintable ? '' : 'There is nothing to tint; Base and Swap still apply.'}`
    if (tintable && plan) {
      const extra = effects.planExtra(plan, shareBytes)
      const copied = (hide[0] ? 0 : plan.roots.length) + (hide[1] ? 0 : plan.alt.length)
      const costumes = (on: (i: number) => unknown) => ['1', '2'].filter((_, i) => on(i)).join(' and ')
      const hiddenIn = costumes((i) => hide[i]), greyIn = costumes((i) => plan.grey[i])
      const what = [copied ? `copies ${copied} effects` : '', hiddenIn ? `hides costume ${hiddenIn}'s effects` : ''].filter(Boolean).join(' and ')
      cost = (level !== c.aura.tint ? `${base.label}'s full tint${extras ? ` with ${extras}` : ''} needs more memory than a match can spare, so only the idle and power-up effects are tinted. ` : '') +
        `This tint ${what} (${plan.bytes} bytes); ` +
        (extra ? `the patch adds ${extra} bytes to the game's effect memory for them${extras ? ` and the ${extras}` : ''}.` : 'they fit the game\'s effect memory.') +
        (greyIn ? ` Its fire is redrawn on the grey fire sprite, which costume ${greyIn}'s bundle doesn't have, so the sprite is added to it: ${kb(Math.max(...plan.grey))} KB more of the memory the character loads into${plan.grey[0] && plan.grey[1] ? ', for each costume' : ''}.` : '')
    }
  }
  const setFlameMode = (mode: string) => {
    f.body = mode === 'body'
    f.parts = mode === 'parts' ? ['head'] : []
    edited()
  }
  const togglePart = (part: string, on: boolean) => {
    f.parts = PARTS.map(([p]) => p).filter((p) => (p === part ? on : f.parts.includes(p)))
    edited()
  }
  const setEye = (k: number, v: number) => {
    e.position = e.position.map((p, i) => (i === k ? Math.round(v * 1000) / 1000 : p)) as typeof e.position
    edited()
  }
  const toggleTrail = (part: string, on: boolean) => {
    t.parts = TRAIL_PARTS.map(([p]) => p).filter((p) => (p === part ? on : t.parts.includes(p)))
    edited()
  }
  return (
    <div className="page">
      <h3>Aura and effects</h3>
      <Note>Recolor or swap the character's aura, and add various effects to the character.</Note>
      <h4>Base effects</h4>
      <OptionCard plain head="Effects" note="Whose effects the character has: the base character's, or a different character's.">
        <div className="form">
          <label>Effects</label>
          <select value={auraSet(c)} onChange={(e) => {
            const key = e.target.value
            if (key === 'base') delete c.aura.set
            else c.aura.set = key
            if (key !== 'base' && c.aura.mode === 'swap') c.aura.mode = 'base'
            edited()
          }}>
            <option value="base">The base character's{base ? ` (${base.label})` : ''}</option>
            {Object.values(effectsets.SETS).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </div>
        {set && (
          <>
            <Note>
              {set.label} effects replace {base ? `${base.label}'s` : "the base's"} power-mode, flight and super-block effects and the always-on effect,
              and {base ? `${base.label}'s` : "the base's"} own power aura is turned off. {set.moves} The base's own animation effects
              are silenced (moves borrowed on the Moves page keep their own choice). {base ? `${base.label}'s` : "The base's"} other effects, such as
              its shots, are recolored to the set's color ({set.color}), or with the tint when everything is tinted.
            </Note>
            <Note>{setCost ? `The set and the recolored copies add ${setCost} bytes to the game's effect memory.` : `The set and the recolored copies take ${plans.none?.bytes ?? 0} bytes of the game's effect memory, which fits.`} Its power-up sprite adds 2 KB to each costume's textures.</Note>
          </>
        )}
      </OptionCard>
      <OptionCard plain head="Aura" note={about}>
        {(set ? SET_TEXTS : TEXTS).map(([mode, text]) => (
          <label key={mode} className="check block">
            <input type="radio" name="aura" checked={c.aura.mode === mode} disabled={(mode === 'tint' && !tintable) || (mode === 'swap' && set !== null)}
              onChange={() => { c.aura.mode = mode; edited() }} /> {text}
          </label>
        ))}
        {tint && (
          <>
            <Warning title="Tinting the aura is memory-intensive">
              <p>
                A tint copies the base's effects into the game's effect memory.
                When the copies don't fit, the patch enlarges that memory, taking memory from what the characters are loaded into.
              </p>
              <p>
                A tint paired with a large custom model can easily run a match out of memory (in Dolphin, showing an error like "Invalid write to 0x0000000c"). If that happens, try switching to <b>Idle and power-up effects only</b>. Alternatively, just use the <b>Base</b> or <b>Swapped</b> options, as these don't take any additional memory.
              </p>
              <p>
                Note that tinted auras also require their own tuning files, and only a few of those fit when several characters are patched into a single ISO together.
              </p>
            </Warning>
            <div className="form">
              <label>Tinted effects</label>
              <select value={c.aura.tint} onChange={(e) => { c.aura.tint = e.target.value; edited() }}>
                {LEVELS.map(([l, text]) => <option key={l} value={l} disabled={tooBig(l)}>{text}{memory(l)}</option>)}
              </select>
              <label>Costume 1 color</label>
              <ColorButton color={c.aura.color} alpha onChange={(v) => { c.aura.color = v; edited() }} />
              <label>Costume 2 color</label>
              <ColorButton color={c.aura.alt_color} alpha onChange={(v) => { c.aura.alt_color = v; edited() }} />
            </div>
            <Note>
              A fully transparent color (0%) hides that costume's effects, which takes much less memory than a tint.
              Any other transparency still copies every effect.
            </Note>
            {cost && <p>{cost}</p>}
          </>
        )}
      </OptionCard>
      {set || details ? <EffectParts /> : <ToggleCard title="Keep the base's always-on effect" checked={f.base_effect} onChange={(on) => { f.base_effect = on; edited() }}
        note="If the base has one, such as Human Torch's body fire or Elektra's hair." />}
      {!set && GLINT_BASES.includes(c.base) && <BladeSheen />}

      <h4>Added effects</h4>
      <ToggleCard title="Flames" checked={flameMode !== 'none'} onChange={(on) => setFlameMode(on ? 'parts' : 'none')}
        note="Add flames to the character on chosen parts or the whole body.">
        {FLAME_MODES.map(([mode, text]) => (
          <label key={mode} className="check block">
            <input type="radio" name="flames" checked={flameMode === mode} onChange={() => setFlameMode(mode)} /> {text}
          </label>
        ))}
        {flameMode === 'parts' && (
          <div className="row tight toggle-indent">
            {PARTS.map(([part, text]) => {
              const on = f.parts.includes(part)
              return (
                <label key={part} className="check">
                  <input type="checkbox" checked={on} disabled={on && f.parts.length === 1} onChange={(e) => togglePart(part, e.target.checked)} /> {text}
                </label>
              )
            })}
          </div>
        )}
        <div className="form">
          <label>Costume 1 flames</label>
          <FlameColor color={f.color} onChange={(v) => { f.color = v; edited() }} />
          <label>Costume 2 flames</label>
          <FlameColor color={f.alt_color} onChange={(v) => { f.alt_color = v; edited() }} />
          <label>Flame size</label>
          <NumberInput value={f.size} min={FLAME_SIZE[0]} max={FLAME_SIZE[1]} step={0.1} onChange={(v) => { f.size = v; edited() }} />
        </div>
        <Note>{fireBytes ? `The flames add ${fireBytes} bytes to the game's effect memory.` : 'The flames use the game\'s own effect, which takes no more memory.'}</Note>
      </ToggleCard>
      <ToggleCard title="Motion Trails" checked={t.parts.length > 0} onChange={(on) => { t.parts = on ? [TRAIL_PARTS[0][0]] : []; edited() }}
        note="Colored trails that show while the character is moving.">
        <div className="row tight">
          {TRAIL_PARTS.map(([part, text]) => {
            const on = t.parts.includes(part)
            return (
              <label key={part} className="check">
                <input type="checkbox" checked={on} disabled={on && t.parts.length === 1} onChange={(e) => toggleTrail(part, e.target.checked)} /> {text}
              </label>
            )
          })}
        </div>
        <div className="form">
          <label>Costume 1 trails</label>
          <ColorButton color={t.color} alpha onChange={(v) => { t.color = v; edited() }} />
          <label>Costume 2 trails</label>
          <ColorButton color={t.alt_color} alpha onChange={(v) => { t.alt_color = v; edited() }} />
          <label>Trail length (seconds)</label>
          <NumberInput value={t.length} min={TRAIL_LENGTH[0]} max={TRAIL_LENGTH[1]} step={0.05} onChange={(v) => { t.length = v; edited() }} />
        </div>
        {trailBytes > 0 && <Note>The trails add {trailBytes} bytes to the game's effect memory.</Note>}
      </ToggleCard>
      <ToggleCard title="Glowing Eyes" checked={e.on} onChange={(on) => { e.on = on; edited() }}
        note="A glow at each eye, placed from the head bone.">
        {c.base === 'ironman' && <Note>These replace Iron Man's own eye glow.</Note>}
        <div className="form">
          <label>Costume 1 eyes</label>
          <ColorButton color={e.color} alpha onChange={(v) => { e.color = v; edited() }} />
          <label>Costume 2 eyes</label>
          <ColorButton color={e.alt_color} alpha onChange={(v) => { e.alt_color = v; edited() }} />
          <label>Glow size</label>
          <NumberInput value={e.size} min={EYE_SIZE[0]} max={EYE_SIZE[1]} step={0.05} onChange={(v) => { e.size = v; edited() }} />
        </div>
        <Note>A fully transparent color (0%) gives that costume no glowing eyes.</Note>
        <h4>Eye Location</h4>
        <Note>
          Where the eyes sit from the head bone. X moves both eyes away from the middle, one to each side.
        </Note>
        <div className="row">
          <div>
            <table className="gameplay grid">
              <thead><tr><th>Axis</th><th>Position</th></tr></thead>
              <tbody>
                {EYE_AXES.map(([axis, [lo, hi]], k) => (
                  <tr key={axis}>
                    <td>{axis}</td>
                    <td><span><NumberInput min={lo} max={hi} step={0.005} value={e.position[k]} onChange={(v) => setEye(k, v)} /> m</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button onClick={() => { e.position = [...EYE_POSITION]; edited() }}>Reset to Iron Man's</button>
          </div>
          <PlacementView first="front" method="eyesPreview" what="the eyes" />
        </div>
        {eyeBytes > 0 && <Note>The eyes add {eyeBytes} bytes to the game's effect memory.</Note>}
      </ToggleCard>
      <ToggleCard title="Blood Color" checked={c.blood !== null} onChange={(on) => { c.blood = on ? defaultBlood() : null; edited() }}
        note="The color that the character bleeds.">
        <div className="form">
          <label>Costume 1 blood</label>
          <ColorButton color={c.blood?.color ?? ''} alpha onChange={(v) => { c.blood!.color = v; edited() }} />
          <label>Costume 2 blood</label>
          <ColorButton color={c.blood?.alt_color ?? ''} alpha onChange={(v) => { c.blood!.alt_color = v; edited() }} />
        </div>
        <Note>
          A fully transparent color (0%) gives that costume no blood.
        </Note>
        {BLOODLESS.includes(c.base) && <Note>{base?.label ?? 'This base'} is a metal base, so attacks only draw sparks (no blood). Blood is only shown in finishers.</Note>}
        {bloodBytes > 0 && <Note>The blood adds {bloodBytes} bytes to the game's effect memory.</Note>}
      </ToggleCard>
      <ClothCard />
    </div>
  )
}

function EffectParts() {
  useStore()
  const c = store.character
  const details = store.baseDetails()
  const set = effectsets.SETS[auraSet(c)] ?? null
  const base = store.base()
  const off = c.aura.off ?? []
  const toggle = (name: string, on: boolean) => {
    const next = switchOff(off, name, on)
    if (next.length) c.aura.off = next
    else delete c.aura.off
    store.touch('character')
  }
  const alwaysOn = set ? set.effect1 : details?.alwaysOn
  const rows = set ? set.switches.map(([name, label]) => ({ name, label })) : [...(details?.auraParts ?? []), ...(details?.powerAura ? [{ name: POWER_AURA, label: 'Built-in power aura' }] : [])]
  const left = (set && details?.setParts[set.key]) || []
  if (!rows.length && !alwaysOn) return null
  const row = ({ name, label }: { name: string; label: string }) => (
    <label key={name} className="check block">
      <input type="checkbox" checked={!isOff(off, name)} onChange={(e) => toggle(name, e.target.checked)} /> {label || 'Other'} {name !== POWER_AURA && <span className="muted">{name}</span>}
    </label>
  )
  return (
    <OptionCard plain head="Effect parts" note="Untick an effect to turn it off on both costumes. The others keep their colors.">
      {left.length > 0 && <h5>{set!.label}</h5>}
      {alwaysOn && (
        <label className="check block">
          <input type="checkbox" checked={c.flames.base_effect} onChange={(e) => { c.flames.base_effect = e.target.checked; store.touch('character') }} /> Always on <span className="muted">{alwaysOn}</span>
        </label>
      )}
      {rows.map(row)}
      {left.length > 0 && (
        <>
          <h5>{base?.label}'s, left by the set</h5>
          <Note>Shots, cutscenes and borrowed moves can still start these. If one of {base?.label}'s effects shows where it shouldn't, untick it here.</Note>
          {left.map(row)}
        </>
      )}
    </OptionCard>
  )
}

function BladeSheen() {
  useStore()
  const c = store.character
  const edited = () => store.touch('character')
  const g = c.aura.glint
  const mode = !g ? 'keep' : GLINT_HANDS.every((h) => !g[h]) ? 'off' : 'move'
  const blades = c.base === 'wolverine' ? 'claws' : 'sai'
  const setMode = (m: string) => {
    if (m === 'keep') delete c.aura.glint
    else c.aura.glint = m === 'off' ? { right: null, left: null } : { right: glintDefault(c.base, 'right'), left: glintDefault(c.base, 'left') }
    edited()
  }
  const setHand = (hand: GlintHand, on: boolean) => {
    c.aura.glint![hand] = on ? glintDefault(c.base, hand) : null
    edited()
  }
  const [fitNote, setFitNote] = useState('')
  const sk = store.game ? store.skeleton() : null
  const gun = gunOf(c)
  const nodeName = (n: number) => (gun && n === swapBone(c.base, gun.side) && gun.swap ? 'Gun swap' : gun && n === gunBone(c.base, gun.side) ? 'Gun' : sk?.nodes[n]?.name ?? `Bone ${n}`)
  const props = new Map<number, string[]>()
  for (const m of c.materials) if (m.include && m.bind !== null) props.set(m.bind, [...(props.get(m.bind) ?? []), m.name])
  const propOptions: [string, string][] = [...props].sort((a, b) => a[0] - b[0]).map(([n, names]) => [String(n), `${nodeName(n)} (${names.join(', ')})`])
  const fit = (hand: GlintHand, node: number) => {
    setFitNote('')
    engine.call<Pick<GlintSpot, 'from' | 'to'> | string>('glintFit', [copyCharacter({ ...c, glb: null }), node]).then((r) => {
      if (typeof r === 'string') return setFitNote('✖ ' + r)
      const spot = c.aura.glint?.[hand]
      if (!spot || spot.bone !== node) return
      spot.from = r.from
      spot.to = r.to
      edited()
    }, (e) => setFitNote('✖ ' + errorText(e)))
  }
  const setBone = (hand: GlintHand, value: string) => {
    const node = /^\d+$/.test(value) ? Number(value) : null
    c.aura.glint![hand]!.bone = node ?? value
    edited()
    if (node !== null && props.has(node)) fit(hand, node)
  }
  const swapEnds = (hand: GlintHand) => {
    const spot = c.aura.glint![hand]!
    ;[spot.from, spot.to] = [spot.to, spot.from]
    edited()
  }
  const setAxis = (hand: GlintHand, end: 'from' | 'to', k: number, v: number) => {
    const spot = c.aura.glint![hand]!
    spot[end] = spot[end].map((p, i) => (i === k ? Math.round(v * 1000) / 1000 : p)) as typeof spot.from
    edited()
  }
  return (
    <OptionCard plain head="Blade sheen" note={`The glint that runs down the ${blades} when entering power mode. It isn't part of the aura, so a tint doesn't remove it.`}>
      {SHEEN_MODES.map(([m, text]) => (
        <label key={m} className="check block">
          <input type="radio" name="sheen" checked={mode === m} onChange={() => setMode(m)} /> {text}
        </label>
      ))}
      {g && mode === 'move' && (
        <>
          <Note>
            Each sheen runs from its start to its end, in meters from the bone.
            {c.base === 'wolverine' ? ' Each hand gets one sheen in place of one per claw.' : ''} The {blades}' power-mode hits stay where they were.
          </Note>
          {GLINT_HANDS.map((hand) => {
            const spot = g[hand]
            const other = g[hand === 'right' ? 'left' : 'right']
            return (
              <div key={hand}>
                <label className="check block">
                  <input type="checkbox" checked={spot !== null} disabled={spot !== null && other === null}
                    onChange={(ev) => setHand(hand, ev.target.checked)} /> {HAND_LABELS[hand]}
                </label>
                {spot && (
                  <div className="toggle-indent">
                    <div className="form">
                      <label>Bone</label>
                      <BoneSelect value={String(spot.bone)} onChange={(bone) => setBone(hand, bone)}
                        extra={['Props', [...propOptions, ...(typeof spot.bone === 'number' && !props.has(spot.bone) ? [[String(spot.bone), `${nodeName(spot.bone)} (nothing fixed to it)`] as [string, string]] : [])]]} />
                    </div>
                    <div className="row">
                      <div><Note>Start</Note><PositionTable value={spot.from} range={GLINT_POSITION} onChange={(k, v) => setAxis(hand, 'from', k, v)} /></div>
                      <div><Note>End</Note><PositionTable value={spot.to} range={GLINT_POSITION} onChange={(k, v) => setAxis(hand, 'to', k, v)} /></div>
                    </div>
                    <div className="row">
                      <button onClick={() => setHand(hand, true)}>Reset</button>
                      {typeof spot.bone === 'number' && props.has(spot.bone) && <button onClick={() => fit(hand, spot.bone as number)}>Fit to {props.get(spot.bone)!.join(', ')}</button>}
                      <button onClick={() => swapEnds(hand)}>Swap ends</button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {fitNote && <Note>{fitNote}</Note>}
          <PlacementView first="front" method="glintPreview" what="the sheen" />
        </>
      )}
      {mode !== 'keep' && <Note>This gives the character its own tuning file, as a tint does.</Note>}
    </OptionCard>
  )
}
const CLOTH_LABELS: Record<ClothPreset, [string, string]> = {
  hair: ['Hair', "Elektra's hair: heavy strips in layers down the back of the head."],
  tendrils: ['Tendrils', "Paradox's tendrils: light strips from the chest and shoulders that float behind."],
  cape: ['Cape', 'One wide strip across the back of the shoulders, as heavy as hair, flaring a little toward the bottom.'],
  tail: ['Tail', 'Three narrow strips in a thin tube from the back of the pelvis, so it shows from every side; it floats behind.'],
}
const PHYSICS: [keyof Pick<ClothPiece, 'mass' | 'drag' | 'gravity' | 'turbulence' | 'radius'>, string, [number, number], number][] = [
  ['mass', 'Weight', CLOTH_MASS, 0.01],
  ['drag', 'Drag', CLOTH_DRAG, 0.1],
  ['gravity', 'Gravity', CLOTH_GRAVITY, 0.5],
  ['turbulence', 'Turbulence', CLOTH_TURBULENCE, 0.5],
  ['radius', 'Collision radius (m)', CLOTH_RADIUS, 0.01],
]

function dropClothTexture(member: string | null) {
  const c = store.character
  if (member && !textureNamed(c, member)) c.files.delete(member)
}

function ClothCard() {
  useStore()
  const c = store.character
  const cl = c.cloth
  const edited = () => store.touch('character')
  const [adding, setAdding] = useState<ClothPreset>('hair')
  const bytes = trails.cost(c.flames, c.trails, c.eyes, cloth.sized(c)) - trails.cost(c.flames, c.trails, c.eyes)
  const setPieces = (pieces: ClothPiece[]) => {
    const before = cl.pieces.map((p) => p.texture)
    cl.pieces = pieces
    for (const t of before) dropClothTexture(t)
    edited()
  }
  const choose = async (p: ClothPiece) => {
    const file = await pickFile(PICTURES)
    if (!file) return false
    return store.edit(async () => {
      let im: RgbaImage
      try {
        im = await decodePicture(file)
      } catch (e) {
        store.fail(`The picture could not be read:\n${(e as Error).message}`)
        return false
      }
      const old = p.texture
      const member = clothUpload(c.files)
      c.files.set(member, encodePng(im))
      p.texture = member
      if (p.color === '#000000') p.color = '#FFFFFF'
      if (p.alt_color === '#000000') p.alt_color = '#FFFFFF'
      dropClothTexture(old)
      edited()
      return true
    })
  }
  return (
    <ToggleCard title="Cloth" checked={cl.pieces.length > 0} onChange={(on) => setPieces(on ? [clothPreset('hair')] : [])}
      note="Material strips that hang from the body and swing as it moves.">
      <Note>
        Each piece hangs a flat strip from every pair of neighboring points. Its picture is stretched from top to bottom and repeats on each segment across.
        A strip is as wide as the gap between its points only at the top, then narrows or widens to its width at the bottom: 0 tapers it to a point, as Elektra's hair does.
        Points sit on a bone, in meters from it: X to the character's right, Y forward, Z up.
      </Note>
      {cl.pieces.map((p, k) => (
        <ClothPieceCard key={k} index={k} onRemove={() => setPieces(cl.pieces.filter((_, i) => i !== k))}
          onChoose={() => void choose(p)} onStock={() => { const old = p.texture; p.texture = null; dropClothTexture(old); edited() }} />
      ))}
      <div className="row tight">
        <select value={adding} onChange={(ev) => setAdding(ev.target.value as ClothPreset)}>
          {CLOTH_PRESETS.map((k) => <option key={k} value={k}>{CLOTH_LABELS[k][0]}</option>)}
        </select>
        <button disabled={cl.pieces.length >= CLOTH_MAX_PIECES} onClick={() => setPieces([...cl.pieces, clothPreset(adding)])}>Add a piece</button>
      </div>
      <PlacementView first="back" method="clothPreview" what="the cloth" />
      <Note>
        The preview shows each strip at rest, laid out as the game does. In the game they swing, and pieces that are not enhanced show from one side only, so check them there.
        {bytes > 0 ? ` The cloth adds ${bytes} bytes to the game's effect memory.` : ''} Each picture is added to the textures of each costume that shows its piece, at most {cloth.TEXTURE_MAX} pixels a side.
      </Note>
    </ToggleCard>
  )
}

function ClothPieceCard({ index, onRemove, onChoose, onStock }: { index: number; onRemove: () => void; onChoose: () => void; onStock: () => void }) {
  useStore()
  const p = store.character.cloth.pieces[index]
  const edited = () => store.touch('character')
  const set = <K extends keyof ClothPiece>(key: K, v: ClothPiece[K]) => {
    p[key] = v
    edited()
  }
  const setPoint = (i: number, point: ClothPoint) => set('points', p.points.map((q, j) => (j === i ? point : q)))
  const setAxis = (i: number, k: number, v: number) => setPoint(i, { ...p.points[i], offset: p.points[i].offset.map((x, j) => (j === k ? Math.round(v * 1000) / 1000 : x)) as ClothPoint['offset'] })
  const reset = (preset: ClothPreset) => {
    const d = clothPreset(preset)
    Object.assign(p, { ...d, texture: p.texture, color: p.color, alt_color: p.alt_color })
    edited()
  }
  const panels = clothPanels(p).length, ball = !p.enhanced && !CLOTH_FLOATS[p.preset]
  return (
    <div className="card">
      <div className="row tight">
        <h4>Piece {index + 1}</h4>
        <select value={p.preset} onChange={(ev) => reset(ev.target.value as ClothPreset)}>
          {CLOTH_PRESETS.map((k) => <option key={k} value={k}>{CLOTH_LABELS[k][0]}</option>)}
        </select>
        <button className="small" onClick={() => reset(p.preset)}>Reset</button>
        <button className="small" onClick={onRemove}>Remove</button>
      </div>
      <Note>{CLOTH_LABELS[p.preset][1]} {panels} strip{panels === 1 ? '' : 's'}.</Note>
      <div className="form">
        <label>Picture</label>
        <span className="row tight">
          <select value={p.texture ? 'file' : 'stock'} onChange={(ev) => (ev.target.value === 'file' ? onChoose() : onStock())}>
            <option value="stock">Elektra's hair</option>
            <option value="file">{p.texture ? p.texture.slice('textures/'.length) : 'A picture...'}</option>
          </select>
          {p.texture && <button className="small" onClick={onChoose}>Choose...</button>}
        </span>
        <label>Costume 1 color</label>
        <ColorButton color={p.color} alpha onChange={(v) => set('color', v)} />
        <label>Costume 2 color</label>
        <ColorButton color={p.alt_color} alpha onChange={(v) => set('alt_color', v)} />
        <label>Length (m)</label>
        <NumberInput value={p.length} min={CLOTH_LENGTH[0]} max={CLOTH_LENGTH[1]} step={0.05} onChange={(v) => set('length', v)} />
        <label>Width at the bottom (m)</label>
        <NumberInput value={p.width} min={CLOTH_WIDTH[0]} max={CLOTH_WIDTH[1]} step={0.01} onChange={(v) => set('width', v)} />
        <label>Segments down</label>
        <NumberInput value={p.rows} min={CLOTH_ROWS[0]} max={CLOTH_ROWS[1]} step={1} onChange={(v) => set('rows', Math.round(v))} />
        <label>Segments across</label>
        <NumberInput value={p.columns} min={CLOTH_COLUMNS[0]} max={CLOTH_COLUMNS[1]} step={1} onChange={(v) => set('columns', Math.round(v))} />
      </div>
      <div className="row tight">
        <label className="check"><input type="checkbox" checked={p.cutscenes} onChange={(ev) => set('cutscenes', ev.target.checked)} /> Show in cutscenes</label>
        <label className="check"><input type="checkbox" checked={p.enhanced} onChange={(ev) => set('enhanced', ev.target.checked)} /> Enhanced</label>
      </div>
      <Note>Enhanced cloth hangs as one sheet that stays off the body, at its true color, and shows from every angle. Without it, the strips swing apart, and the game leans each strip toward its second point and draws only one side.</Note>
      <Note>A fully transparent color (0%) gives that costume none of this piece.</Note>
      <table className="gameplay grid">
        <thead><tr><th>Point</th><th>Bone</th><th>X</th><th>Y</th><th>Z</th><th /></tr></thead>
        <tbody>
          {p.points.map((q, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td><BoneSelect value={String(q.bone)} onChange={(bone) => setPoint(i, { ...q, bone: /^\d+$/.test(bone) ? Number(bone) : bone })} /></td>
              {[0, 1, 2].map((k) => (
                <td key={k}><NumberInput className="short" min={CLOTH_POSITION[0]} max={CLOTH_POSITION[1]} step={0.005} value={q.offset[k]} onChange={(v) => setAxis(i, k, v)} /></td>
              ))}
              <td><button className="small" disabled={p.points.length <= 2} onClick={() => set('points', p.points.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row tight">
        <button className="small" disabled={p.points.length >= CLOTH_MAX_POINTS} onClick={() => set('points', [...p.points, structuredClone(p.points[p.points.length - 1])])}>Add a point</button>
        <label className="check"><input type="checkbox" checked={p.closed} disabled={p.points.length < 3} onChange={(ev) => set('closed', ev.target.checked)} /> Also join the last point to the first</label>
      </div>
      <details>
        <summary>Physics</summary>
        <Note>{CLOTH_FLOATS[p.preset] ? "Floats as Paradox's tendrils do." : "Hangs as Elektra's hair does."}{ball ? " The collision radius keeps each strip's first edge out of a ball on the character; 0 turns it off." : ''}</Note>
        <div className="form">
          {PHYSICS.filter(([key]) => ball || key !== 'radius').map(([key, label, [lo, hi], step]) => (
            <Fragment key={key}>
              <label>{label}</label>
              <NumberInput value={p[key]} min={lo} max={hi} step={step} onChange={(v) => set(key, v)} />
            </Fragment>
          ))}
        </div>
      </details>
    </div>
  )
}