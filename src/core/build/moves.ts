// Moves taken from other bases (manifest `moves`), or from a glTF clip (manifest `move_anims`).
// The character's own copies of the base's motion set and bundles take the other base's lines and records, into the same bundles.
// The thrower's records are remapped onto the base's skeleton by bone name; the victim's are already on the opponent's. The game keeps the first of two records with one name (fn_8019E7D4), so a changed record gets a new one.
import { sha256 } from '@noble/hashes/sha2.js'
import { toHex } from '../bytes'
import { formatG } from '../format'
import { LabError } from '../errors'
import { GUN_MOTIONS, GUN_RELOAD } from '../game/dol'
import * as R from '../game/roster'
import type { GameSource } from '../game/source'
import * as ngbtool from '../mnroi/ngbtool'
import * as ngmtool from '../mnroi/ngmtool'
import * as nmstool from '../mnroi/nmstool'
import { scaleModel } from '../model/bundle'
import { loadTable, Skeleton } from '../model/skeleton'
import type { MoveEffect, MoveLines, MoveReach } from '../package/imperfect'
import * as basemoves from './basemoves'
import * as damage from './damage'
import * as energy from './energy'
import * as gun from './gun'
import * as grenademod from './grenade'
import * as holster from './holster'
import { Retarget, type MoveAnims } from './moveanim'
import { powerArms, type Retimed } from './strikes'
import type { Effects } from './effects'
import { EFFECT_FIELDS, effectNames, OWN_EFFECTS, Slots } from './effectslots'
import * as projectiles from './projectiles'
import * as ricochetmod from './ricochet'
import * as shieldmod from './shield'
import * as shotmod from './shot'
import * as reach from './reach'
import { scaleMotionSet, scaleRecord, strides } from './size'
import * as tuning from './tuning'

export const SLOTS = ['', '-t0', '-t1', '-t2']
const VICTIM = /victim/i
const placedAt = (opts: string[], d: number): string[] => {
  const i = opts.findIndex((o) => o.toLowerCase() === 'dist')
  return i >= 0 && Number(opts[i + 1]) < 0 ? opts.map((o, j) => (j === i + 1 ? d.toFixed(2) : o)) : opts
}
// the opponent class each throw bundle's victim records play on
const VICTIM_BODIES: Record<string, string> = { '-t0': 'male', '-t1': 'female', '-t2': 'brute' }

// Every state the 18 characters' motion sets and their base sets use; FinishingMove is left out (it is a cutscene).
const STATES = (
  'Fall Flail FlailLand RunLand Turn180 StrafeLeft StrafeRight StrafeBack ProneIdle StandToRun StandToRunLeft StandToRunRight StandToRunBack ' +
  'BlockHardRedirect BlockSoftRedirect BlockBreakZero BlockBreakLight BlockBreakMedium BlockBreakLarge AttackHardRedirect AttackSoftRedirect ' +
  'HitReactStab HitReactGroin HitReactShock HitReactLight HitReactLightLeft HitReactLightRight HitReactMedium HitReactMediumLeft HitReactMediumRight ' +
  'HitReactLarge HitReactLargeLeft HitReactLargeRight HitReactUp LowReactMedium LowReactLarge BlockreactZero BlockreactLight BlockreactMedium ' +
  'BlockReactLarge AirReactMedium AirReactLarge ProneReactMedium ProneReactLarge HugeReact HugeReactLoop HugeReactLoopDesc HugeReactFloor ' +
  'HugeReactWall HugeReact2 HugeReactLoop2 HugeReactFloor2 HugeReactWall2 HugeReact3 HugeReactLoop3 HugeReactLoop3Desc HugeReactFloor3 ' +
  'HugeReactWall3 HugeReact4 HugeReactLoop4 HugeReactLoop4Desc HugeReactFloor4 HugeReactWall4 HugeReact5 HugeReactLoop5 HugeReactLoop5Desc ' +
  'HugeReactFloor5 HugeReactWall5 HugeReactUp HugeReactUpLoop HugeReactUpFloor HugeReactUpWall ThrowMiss CarryLiftSmall CarryIdleSmall ' +
  'CarryWalkSmall CarryRunSmall CarryTossSmall CarryFallSmall CarryLandSmall CarryLiftLarge CarryIdleLarge CarryWalkLarge CarryTossLarge ' +
  'CarryFallLarge CarryLandLarge SwatObject WieldPickupWall WieldPickupFloor WieldStand WieldSwing WieldSwing2 WieldThrow WieldJump ' +
  'WieldJumpAttack WieldStomp WieldWalk WieldRun WieldLand PullUp ConstraintPose CatchObjectLarge CatchObject CarryLiftMiss CarryTossSmash ' +
  'ProneGetup HugeReactAir HugeReactAirLoop HugeReactAirLoopDesc HugeReactAirWall HugeReactAirFloor CarryJumpLarge CarryJumpSmall ' +
  'CarryRunJumpLarge CarryRunJumpSmall CarryRunJumpLandSmall CarryRunJumpLandLarge HitReactFire WieldLiftMiss CarryRunLarge WieldFall ' +
  'WieldTakeOff WieldTakeOffLarge WieldFly WieldFlyLarge Walk Run Stand Jump RunJump Land WalkLand Attack1 Attack2 AttackFar AttackStomp ' +
  'JumpAttackPeak WallAttackStart WallAttackEnd Block BlockStart BlockEnd HugeReactFloorRecover2 HugeReactWallRecover2 HugeReactUpFloorRecover ' +
  'HugeReactUpWallRecover SuperJump SuperLand JumpAttackDesc JumpAttackDescLand WieldFlySwing SuperRun SuperRunJump PowerOn PowerOff ' +
  'PowerStand LowAttack RiseAttack SuperAttack1 SuperAttack2 SuperAttackFar SuperAttackStomp SuperLowAttack SuperRiseAttack JumpAttackPeak2 ' +
  'SuperJumpAttack SuperJumpAttackDesc SuperJumpAttackDescLand SuperBlock DodgeForward DodgeLeft DodgeRight DodgeBack DodgeExitAttack ' +
  'DodgeExitSuperAttack HugeReactFloorRecover HugeReactWallRecover Throw ThrowFemale ThrowBrute SuperThrow SuperThrowFemale SuperThrowBrute ' +
  'ThrowVictim ThrowVictimFemale ThrowVictimBrute SuperThrowVictim SuperThrowVictimFemale SuperThrowVictimBrute AirThrow AirThrowFemale ' +
  'AirThrowBrute AirThrowVictim AirThrowVictimFemale AirThrowVictimBrute SuperAirThrow SuperAirThrowFemale SuperAirThrowBrute ' +
  'SuperAirThrowVictim SuperAirThrowVictimFemale SuperAirThrowVictimBrute LedgeGrab LedgeHang AirThrowVictimFlyer SuperAirThrowVictimFlyer ' +
  'Attack3 SuperAttack3 SuperWallAttackStart SuperWallAttackEnd WallRunLeft WallRunRight WallRunUp WallJumpOff WallJumpToWall WallRunJumpOff ' +
  'WallClimbDown WallClimbUp WallClimbLeft WallClimbRight WallClimbStand IKClaws HugeReactAirFloorRecover HugeReactAirWallRecover ' +
  'HugeReactFloorRecover3 HugeReactFloorRecover4 HugeReactFloorRecover5 HugeReactWallRecover3 HugeReactWallRecover4 HugeReactWallRecover5 ' +
  'WireExtend WireSwing WireSwingJump WireAttack SuperWireAttack SuperSwingAttack SwingAttack Special1 Attack4 SuperAttack4 SuperWallAttackLoop ' +
  'DodgeForwardLoop DodgeBackLoop SuperRangedAttack FlyUp FlyDown FlyTakeoff AirAttack AirAttackFar RangedAttack SuperAirRangedAttack ' +
  'HugeReactAirRecover HugeReactUpAirRecover FlyCarryTossSmall FlyCarrySmall FlyCarryTakeoffSmall FlyCarryTossLarge FlyCarryLarge ' +
  'FlyCarryTakeoffLarge IKFlyLeft IKFlyRight FlyIdle SuperRunLand WirePull WallClimbRangedAttack IKAimUp IKAimDown WallAttackLoop ' +
  'HugeReactAirRecover2 LowEnergyStun WieldThrowLarge WirePullFly CatchObjectFly'
).split(' ')

const throwing = (s: string) => [s, s + 'Female', s + 'Brute', s + 'Victim', s + 'VictimFemale', s + 'VictimBrute']
// Every throw state, thrower's and victim's.
export const throwStates = (): string[] => [...['Throw', 'SuperThrow', 'AirThrow', 'SuperAirThrow'].flatMap(throwing), 'AirThrowVictimFlyer', 'SuperAirThrowVictimFlyer']
// States that play one after another, or are one throw against each body class, change together.
const GROUPS: [string, string[]][] = [
  ['Throw', throwing('Throw')],
  ['SuperThrow', throwing('SuperThrow')],
  ['AirThrow', [...throwing('AirThrow'), 'AirThrowVictimFlyer']],
  ['SuperAirThrow', [...throwing('SuperAirThrow'), 'SuperAirThrowVictimFlyer']],
  ['JumpAttackDesc', ['JumpAttackDesc', 'JumpAttackDescLand']],
  ['SuperJumpAttackDesc', ['SuperJumpAttackDesc', 'SuperJumpAttackDescLand']],
  ['WallAttackStart', ['WallAttackStart', 'WallAttackLoop', 'WallAttackEnd']],
  ['SuperWallAttackStart', ['SuperWallAttackStart', 'SuperWallAttackLoop', 'SuperWallAttackEnd']],
  ['Block', ['BlockStart', 'Block', 'BlockEnd']],
  ['DodgeForward', ['DodgeForward', 'DodgeForwardLoop']],
  ['DodgeBack', ['DodgeBack', 'DodgeBackLoop']],
]
// Follow-up states the game can do without.
export const OPTIONAL = new Set(['DodgeForwardLoop', 'DodgeBackLoop', 'WallAttackLoop', 'SuperWallAttackLoop', 'SuperJumpAttackDescLand'])
const LABELS: Record<string, string> = {
  Throw: 'Throw', SuperThrow: 'Super throw (R + grab)', AirThrow: 'Air throw', SuperAirThrow: 'Super air throw',
  SuperAttackFar: 'Super attack far (R + attack at range)', JumpAttackDesc: 'Jump attack descending', SuperJumpAttackDesc: 'Super jump attack descending',
  WallAttackStart: 'Wall attack', SuperWallAttackStart: 'Super wall attack', Block: 'Block', DodgeForward: 'Dodge forward', DodgeBack: 'Dodge back',
}

export const CATEGORIES = ['Attacks', 'Super attacks', 'Air and wall attacks', 'Ranged attacks', 'Throws', 'Defense', 'Reactions', 'Carrying and weapons', 'Movement and other']

function category(id: string): string {
  if (/Ranged/.test(id)) return 'Ranged attacks'
  if (/Wield|Carry|Swat|Catch/.test(id)) return 'Carrying and weapons'
  if (/Throw/.test(id)) return 'Throws'
  if (/Redirect|Block|Dodge(?!Exit)/.test(id)) return 'Defense'
  if (/JumpAttack|WallAttack|AirAttack|SwingAttack|WireAttack/.test(id)) return 'Air and wall attacks'
  if (/^Super.*Attack|SuperAttack/.test(id)) return 'Super attacks'
  if (/Attack/.test(id)) return 'Attacks'
  if (/React|Flail|Stun|Getup/.test(id)) return 'Reactions'
  return 'Movement and other'
}

function words(id: string): string {
  const w = id.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').split(' ')
  return w.map((x, i) => (i === 0 || /^[A-Z]{2,}$/.test(x) ? x : x.toLowerCase())).join(' ')
}

export interface Move {
  id: string
  label: string
  category: string
  states: string[]
}

export const MOVES: Move[] = (() => {
  const grouped = new Map<string, [string, string[]]>()
  for (const g of GROUPS) for (const s of g[1]) grouped.set(s, g)
  const out: Move[] = [], done = new Set<string>()
  for (const s of STATES) {
    const [id, states] = grouped.get(s) ?? [s, [s]]
    if (done.has(id)) continue
    done.add(id)
    out.push({ id, label: LABELS[id] ?? words(id), category: category(id), states })
  }
  return out
})()
export const MOVE_IDS = new Map(MOVES.map((m) => [m.id, m]))
const MOVE_OF = new Map(MOVES.flatMap((m) => m.states.map((s): [string, string] => [s.toLowerCase(), m.id])))

// Whether a state's launch (0x04) is a shot rather than a carried object or a throw.
export function shoots(state: string): boolean {
  const category = MOVE_IDS.get(MOVE_OF.get(state.toLowerCase()) ?? '')?.category
  return Boolean(category) && category !== 'Carrying and weapons' && category !== 'Throws'
}

export function motionSetName(internal: string): string {
  return `${internal}.nms`
}

export function motionSetOf(base: R.BaseCharacter): string {
  const set = R.text(base.t.prop(base.act, R.P_MOTIONSET))
  if (!set) throw new LabError(`${base.label} has no motion set`)
  return set
}

export const stemOf = (set: string) => set.replace(/\.nms$/i, '').toLowerCase()

// The motions the game ends up with: the base set's, then the set's own, dropping any whose animation no bundle has.
export function resolved(src: GameSource, own: nmstool.MotionSet, has: (anim: string) => boolean): Map<string, nmstool.Motion> {
  const out = new Map<string, nmstool.Motion>()
  const based = own.basedon && src.has(`Motions/${own.basedon}.nms`) ? nmstool.parse(src.entry(`Motions/${own.basedon}.nms`)).motions() : new Map<string, nmstool.Motion>()
  for (const list of [based, own.motions()]) for (const [k, m] of list) if (has(m.anim)) out.set(k, m)
  return out
}

// Each base's animations by lowercased state, its super throw range, its damage values, and what each animation can stretch and which damage values it hits with (by lowercased name), for the Moves page.
export interface BaseMotions {
  body: string
  motions: Record<string, string>
  range: number
  damage: number[]
  reach?: Record<string, reach.Summary>
  strikes?: Record<string, number[]>
  sounds?: Record<string, string[]>
  shots?: Record<string, number>
}
export type Catalog = Record<string, BaseMotions>

// The lines effect k draws for a performer whose tuning is tun.
export const linesOf = (fx: Effects, tun: tuning.Tuning, given: Map<number, string[]> = new Map()) => (k: number): reach.Line[] => {
  if (k < 1 || k > EFFECT_FIELDS.length) return []
  return fx.lines((given.get(EFFECT_FIELDS[k - 1]) ?? effectNames(tun, k))[0])
}

export function catalog(src: GameSource, fx: Effects): Catalog {
  const t = new R.Templates(src.entry('Misc/Global.not'))
  const out: Catalog = {}
  for (const key of R.keys()) {
    try {
      const base = new R.BaseCharacter(src, key, t)
      const set = motionSetOf(base), stem = stemOf(set)
      const tun = new tuning.Tuning(src, base)
      const lines = linesOf(fx, tun)
      const names = new Set<string>()
      const plans: Record<string, reach.Summary> = {}
      const strikes: Record<string, number[]> = {}
      const sounds: Record<string, string[]> = {}
      const shots: Record<string, number> = {}
      for (const slot of SLOTS) {
        if (!src.has(`Bundles/${stem}${slot}.ngb`)) continue
        for (const [n, length, events] of ngbtool.events(src.entry(`Bundles/${stem}${slot}.ngb`))) {
          const k = n.toLowerCase()
          if (names.has(k)) continue
          names.add(k)
          const p = reach.plan(events, length, lines)
          if (p) plans[k] = reach.summary(p)
          const hits = damage.strikes(events)
          if (hits.length) strikes[k] = hits
          const fire = events.find(([, t]) => t === projectiles.FIRE)
          if (fire) shots[k] = length > 0 ? fire[0] / length : 0
          for (const ref of new Set(events.filter(([, t]) => t === gun.SOUND).map(([, , p, v]) => `${p}:${v}`))) (sounds[ref] ??= []).push(k)
        }
      }
      const m = resolved(src, nmstool.parse(src.entry(`Motions/${set}`)), (a) => names.has(a.toLowerCase()))
      const range = tun.num(tuning.FIELDS.super_throw_range)
      const values = damage.KEYS.map((k) => tun.num(tuning.FIELDS[k]))
      out[key] = { body: base.body, motions: Object.fromEntries([...m].map(([k, v]) => [k, v.anim])), range, damage: values, reach: plans, strikes, sounds, shots }
    } catch (e) {
      if (!(e instanceof LabError)) throw e
    }
  }
  return out
}

export function soundChoices(cat: Catalog, base: string): [number, number, string[]][] {
  const own = cat[base]
  if (!own?.sounds) return []
  const byAnim = new Map<string, string[]>()
  for (const move of MOVES) {
    for (const state of move.states) {
      const a = own.motions[state.toLowerCase()]?.toLowerCase()
      if (a && !byAnim.get(a)?.includes(move.label)) byAnim.set(a, [...(byAnim.get(a) ?? []), move.label])
    }
  }
  return Object.entries(own.sounds).map(([ref, anims]): [number, number, string[]] => {
    const [event, variant] = ref.split(':').map(Number)
    return [event, variant, [...new Set(anims.flatMap((a) => byAnim.get(a) ?? []))]]
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

export function animations(cat: Catalog, base: string, move: Move): (string | null)[] | null {
  const own = cat[base]
  if (!own) return null
  const out = move.states.map((s) => own.motions[s.toLowerCase()] ?? null)
  return out.some((a) => a !== null) ? out : null
}

// The moves that hit with each damage value, by the animations the character ends up with (picked: move id -> base), then the baton throw's when it has its own.
export function damageMoves(cat: Catalog, base: string, picked: Record<string, string>, ownThrow = false, airThrow = false): Move[][] {
  const out: Move[][] = [...damage.KEYS, damage.THROW_KEY].map(() => [])
  for (const move of MOVES) {
    const from = picked[move.id] ?? base
    const anims = airThrow && from === base && move.id === basemoves.AIR_STATE ? move.states.map(() => basemoves.THROW) : animations(cat, from, move)
    if (!anims) continue
    const hits = (a: string) => (ownThrow && from === base && a === basemoves.THROW ? [damage.THROW_PARAM] : cat[from].strikes?.[a])
    const ts = new Set(move.states.flatMap((s, i) => (anims[i] ? damage.tiers(s, hits(anims[i]!.toLowerCase())) : [])))
    for (const t of ts) out[t].push(move)
  }
  return out
}

// The moves each energy cost applies to that the character has, by the animations it ends up with (picked: move id -> base).
export function energyMoves(cat: Catalog, base: string, picked: Record<string, string>): Record<string, Move[]> {
  return Object.fromEntries(energy.COSTS.map((e) => [e.key, e.moves.flatMap((id) => {
    const move = MOVE_IDS.get(id)
    return move && animations(cat, picked[id] ?? base, move) ? [move] : []
  })]))
}

export interface MoveOption {
  // the bases that have these animations; the first is the one stored
  from: string[]
  body: string
  anims: (string | null)[]
}

function grouped(cat: Catalog, base: string, move: Move, mine: (string | null)[]): MoveOption[] {
  const out = new Map<string, MoveOption>()
  for (const key of R.keys()) {
    const theirs = key === base ? null : animations(cat, key, move)
    if (!theirs || mine.some((a, i) => a !== null && theirs[i] === null && !OPTIONAL.has(move.states[i]))) continue
    const k = theirs.map((a) => (a ?? '').toLowerCase())
    if (k.every((a, i) => a === (mine[i] ?? '').toLowerCase())) continue
    const id = `${cat[key].body}|${k.join('|')}`
    if (out.has(id)) out.get(id)!.from.push(key)
    else out.set(id, { from: [key], body: cat[key].body, anims: theirs })
  }
  return [...out.values()]
}

export function options(cat: Catalog, base: string, move: Move): MoveOption[] {
  const mine = animations(cat, base, move)
  return mine ? grouped(cat, base, move, mine) : []
}

// Wall climbing and running for a base without them (manifest `stats.gameplay`): these states are added, not swapped. The jumps off a wall work with both.
export const WALL_CLIMB = ['WallClimbUp', 'WallClimbDown', 'WallClimbLeft', 'WallClimbRight', 'WallClimbStand']
export const WALL_RUN = ['WallRunUp', 'WallRunLeft', 'WallRunRight']
export const WALL_JUMPS = ['WallJumpOff', 'WallJumpToWall', 'WallRunJumpOff']
export const WALL_STATES = [...WALL_CLIMB, ...WALL_RUN, ...WALL_JUMPS]
// Played whenever the motion set has them (fn_800EE970).
export const RECOVER = ['HugeReactFloorRecover', 'HugeReactWallRecover']
// Missing from main.dol's state table (fn_8008A8A4), so never played.
export const UNPLAYED = new Set(('HugeReactFloor2 HugeReactWall2 HugeReactUpFloor HugeReactUpWall HugeReactAirWall HugeReactAirFloor HugeReactFloorRecover2 ' +
  'HugeReactWallRecover2 HugeReactUpFloorRecover HugeReactUpWallRecover HugeReactAirFloorRecover HugeReactAirWallRecover HugeReactFloorRecover3 ' +
  'HugeReactFloorRecover4 HugeReactFloorRecover5 HugeReactWallRecover3 HugeReactWallRecover4 HugeReactWallRecover5 HugeReactUpAirRecover HugeReactAirRecover2').split(' '))
// FlyUp plays for a frame as a glide starts (fn_800D2DA8)
export const GLIDE = ['FlyDown', 'FlyUp', 'FlyIdle', 'AirAttack', 'AirAttackFar', 'SuperAirRangedAttack', 'IKFlyLeft', 'IKFlyRight', 'HugeReactAirRecover']
export const RANGE_GRAB = ['WirePull']
export const RANGE_GRAB_FLY = ['WirePullFly'] // plays over WirePull in flight (fn_800D5FEC)
export const LOW_ENERGY_STUN = ['LowEnergyStun']

// e.g. 'hits from the clip: left arm at 4-8 (was right arm at 6-13)'
export function hitsText(t: Retimed): string {
  const span = (f: number, g: number) => `${formatG(Math.round(f * 10) / 10)}-${formatG(Math.round(g * 10) / 10)}`
  const each = t.moved.map((m) => `${reach.LIMB_LABELS[m.limb]} at ${span(m.from, m.to)}${m.limb !== m.was.limb ? ` (was the ${reach.LIMB_LABELS[m.was.limb]})` : ''}` +
    (m.struck ? ` (struck by the ${reach.LIMB_LABELS[m.struck]}, which has no volume in power mode)` : ''))
  const missed = t.moved.length - t.matched
  return `hits from the clip: ${each.join(', ')}${missed ? `; ${missed} of ${t.moved.length} found no strike and keep the stretched timing` : ''}`
}

// moves whose base version travels (Root moving across the ground)
export function traveling(src: GameSource, base: R.BaseCharacter): string[] {
  const set = motionSetOf(base), stem = stemOf(set)
  const bundles = loadBundles(src, stem)
  const mine = resolved(src, nmstool.parse(src.entry(`Motions/${set}`)), holds(bundles))
  const recs = new Map([...bundles.values()].flat().map((r) => [r.name.toLowerCase(), r]))
  const moves = (rec: ngbtool.Record | undefined) => (rec?.tracks.find(([b, ch]) => b === 0 && ch === 1)?.[2] ?? []).some(([, v]) => Math.hypot(...ngbtool.translation(v).slice(0, 2)) > 0.01)
  return MOVES.filter((m) => m.states.some((st) => moves(recs.get(mine.get(st.toLowerCase())?.anim.toLowerCase() ?? '')))).map((m) => m.id)
}

// whether the base's version of a move has hit windows (hit volumes on)
export function hasHits(cat: Catalog, base: string, move: Move): boolean {
  const plans = cat[base]?.reach ?? {}
  return (animations(cat, base, move) ?? []).some((a) => a !== null && plans[a.toLowerCase()]?.kind === 'hit')
}

// The base's first launch in the move, as a fraction of its length; null when it shoots none.
export function shotAt(cat: Catalog, base: string, move: Move): number | null {
  for (const s of move.states) {
    const at = shoots(s) ? cat[base]?.shots?.[cat[base].motions[s.toLowerCase()]?.toLowerCase() ?? ''] : undefined
    if (at !== undefined) return at
  }
  return null
}

// Whether a move can take an imported clip: one that plays only on the character, since a clip has no victim half.
export const animatable = (move: Move) => !move.states.some((s) => VICTIM.test(s))

export function addOptions(cat: Catalog, base: string, move: Move): MoveOption[] {
  return grouped(cat, base, move, move.states.map(() => null))
}

const boneKey = (name: string) => name.replace(/\s*\([LRC]\)$/, '').toLowerCase().replace(/hand marker$/, 'palm')

// Bone numbers from one body class to another, matched by name; within a class they stay the same.
export function boneMap(from: string, to: string, nodes: number): Map<number, number> {
  const out = new Map<number, number>()
  if (from === to) {
    for (let i = 0; i < nodes; i++) out.set(i, i)
    return out
  }
  const target = new Map<string, number>()
  for (const [i, n] of Object.entries(loadTable(to).nodes)) {
    if (n.name && Number(i) < nodes && !target.has(boneKey(n.name))) target.set(boneKey(n.name), Number(i))
  }
  for (const [i, n] of Object.entries(loadTable(from).nodes)) {
    const j = n.name ? target.get(boneKey(n.name)) : undefined
    if (j !== undefined) out.set(Number(i), j)
  }
  return out
}

// A track's bone word is the node in its low 16 bits and flags above, which stay.
export function remapBone(word: number, map: Map<number, number>): number | undefined {
  const to = map.get(word & 0xffff)
  return to === undefined ? undefined : ((word & 0xffff0000) | to) >>> 0
}

export function remapRecord(rec: ngbtool.Record, map: Map<number, number>): ngbtool.Record {
  const keep = rec.tracks.flatMap((t, i): [ngbtool.Track, number][] => (map.has(t[0] & 0xffff) ? [[t, rec.pointers[i] ?? 0]] : []))
  return { ...rec, tracks: keep.map(([[bone, ch, keys]]): ngbtool.Track => [remapBone(bone, map)!, ch, keys]), pointers: keep.map(([, p]) => p) }
}

// The original name cut to fit plus a hash of the motion, at most 31 characters.
export function ownName(rec: ngbtool.Record): string {
  const hash = toHex(sha256(ngbtool.writeRecord({ ...rec, name: '' }))).slice(0, 6)
  return `${rec.name.replace(/\.nad$/i, '').slice(0, 20)}_${hash}.nad`
}

const isRoot = (bone: number) => (bone & 0xffff) === 0
export const loops = (opts: string[]) => !opts.some((o) => o.toLowerCase() === 'noloop')
const RATES = ['fps', 'move']
// A loop playing the idle keeps the idle's own rate: the move's stride would play it at the pace of the feet.
export function idleOpts(opts: string[], stand: string[]): string[] {
  const kept = opts.filter((o, i) => !RATES.includes(o.toLowerCase()) && !RATES.includes(opts[i - 1]?.toLowerCase()))
  const at = stand.findIndex((o) => o.toLowerCase() === 'fps')
  return at >= 0 ? [...kept, ...stand.slice(at, at + 2)] : kept
}

// A track over the move's time: looped every period from its first frame and cut at length.
export function fitTrack([bone, ch, keys]: ngbtool.Track, period: number, length: number): ngbtool.Track {
  if (keys.length < 2 || period <= 0) return [bone, ch, keys]
  const out: ngbtool.Key[] = []
  for (let start = 0; start < length; start += period) {
    for (const [f, v] of keys) {
      const t = start + f
      if (t >= length) break
      if (!out.length || t > out[out.length - 1][0]) out.push([t, v])
    }
  }
  const k = Math.floor(length / period)
  const at = length - k * period || period
  const end: ngbtool.Packed = ch === 1
    ? ngbtool.encodeTranslation(ngbtool.sample(keys.map(([f, v]): [number, ngbtool.Vec3] => [f, ngbtool.translation(v)]), at))
    : ngbtool.sample(keys, at).map(Math.round) as ngbtool.Packed
  out.push([length, end])
  return [bone, ch, out]
}

// The idle's pose over a move: the move's length, events and root (its travel and turning), and the idle's other bones looped to fit.
export function idleRecord(rec: ngbtool.Record, idle: ngbtool.Record): ngbtool.Record {
  const root = rec.tracks.flatMap((t, i): [ngbtool.Track, number][] => (isRoot(t[0]) ? [[t, rec.pointers[i] ?? 0]] : []))
  const body = idle.tracks.flatMap((t, i): [ngbtool.Track, number][] => (isRoot(t[0]) ? [] : [[fitTrack(t, idle.length, rec.length), idle.pointers[i] ?? 0]]))
  const all = [...root, ...body]
  return { ...rec, tracks: all.map(([t]) => t), pointers: all.map(([, p]) => p) }
}

export function loadBundles(src: GameSource, stem: string): Map<string, ngbtool.Record[]> {
  const out = new Map<string, ngbtool.Record[]>()
  for (const slot of SLOTS) if (src.has(`Bundles/${stem}${slot}.ngb`)) out.set(slot, ngbtool.parse(src.entry(`Bundles/${stem}${slot}.ngb`)))
  return out
}

export const holds = (bundles: Map<string, ngbtool.Record[]>) => {
  const names = new Set([...bundles.values()].flatMap((rs) => rs.map((r) => r.name.toLowerCase())))
  return (anim: string) => names.has(anim.toLowerCase())
}

interface Source {
  other: R.BaseCharacter
  bundles: Map<string, ngbtool.Record[]>
  motions: Map<string, nmstool.Motion>
}

function source(src: GameSource, base: R.BaseCharacter, from: string): Source {
  const other = new R.BaseCharacter(src, from, base.t)
  const set = motionSetOf(other)
  const bundles = loadBundles(src, stemOf(set))
  return { other, bundles, motions: resolved(src, nmstool.parse(src.entry(`Motions/${set}`)), holds(bundles)) }
}

const effectKs = (recs: ngbtool.Record[]) => recs.flatMap((r) => r.events.filter(([, t]) => OWN_EFFECTS.has(t)).map(([, , k]) => k))
const pickedFields = (r: ngbtool.Record) => r.events.filter(([, t]) => t === gun.FLASH_PICK).map(([, , v]) => gun.LAUNCH_FIELD + Math.min(Math.max(v - 1, 0), 3))

interface Donor {
  other: R.BaseCharacter
  motions: Map<string, nmstool.Motion>
  records: [string, number[], number[]][]
}

// Cached per disc and donor; callers must not edit it.
const donors = new WeakMap<GameSource, Map<string, Donor>>()

function donor(src: GameSource, base: R.BaseCharacter, from: string): Donor {
  let byKey = donors.get(src)
  if (!byKey) donors.set(src, (byKey = new Map()))
  let d = byKey.get(from)
  if (!d) {
    const s = source(src, base, from)
    d = { other: s.other, motions: s.motions, records: [...s.bundles.values()].flat().map((r) => [r.name.toLowerCase(), effectKs([r]), pickedFields(r)]) }
    byKey.set(from, d)
  }
  return d
}

// Every k the base's own animations fire.
export function baseEffects(src: GameSource, base: R.BaseCharacter): number[] {
  return donor(src, base, base.key).records.flatMap(([, ks]) => ks)
}

// Labels of the base moves that start each effect field.
export function effectMoves(src: GameSource, base: R.BaseCharacter): Map<number, string[]> {
  const d = donor(src, base, base.key)
  const out = new Map<number, string[]>()
  for (const move of MOVES) {
    const anims = new Set(move.states.flatMap((st) => d.motions.get(st.toLowerCase())?.anim.toLowerCase() ?? []))
    for (const k of new Set(d.records.flatMap(([name, ks]) => (anims.has(name) ? ks : [])))) {
      const fid = EFFECT_FIELDS[k - 1]
      if (fid !== undefined) out.set(fid, [...new Set([...(out.get(fid) ?? []), move.label])])
    }
  }
  return out
}

// Launch-effect fields (94-97) picked by the base's and swapped moves' animations (event 0x50).
export function launchPicks(src: GameSource, base: R.BaseCharacter, moves: Record<string, string>): number[] {
  const out = new Set(donor(src, base, base.key).records.flatMap(([, , fids]) => fids))
  for (const [id, from] of Object.entries(moves)) {
    const move = MOVE_IDS.get(id)
    if (!move) continue
    const d = donor(src, base, from)
    const anims = new Set(move.states.filter((st) => !VICTIM.test(st)).flatMap((st) => d.motions.get(st.toLowerCase())?.anim.toLowerCase() ?? []))
    for (const [name, , fids] of d.records) if (anims.has(name)) fids.forEach((f) => out.add(f))
  }
  return [...out].sort((a, b) => a - b)
}

export interface Moved {
  from: R.BaseCharacter
  ks: number[]
}

export interface MovedEffects {
  own: number[]
  moves: Map<string, Moved>
}

// The k the base's animations fire, and each swapped move's on the thrower's side; the victim's side plays on the opponent.
export function movedEffects(src: GameSource, base: R.BaseCharacter, moves: Record<string, string>): MovedEffects {
  const out: MovedEffects = { own: baseEffects(src, base), moves: new Map() }
  for (const [id, from] of Object.entries(moves)) {
    const move = MOVE_IDS.get(id)
    if (!move) continue
    const d = donor(src, base, from)
    const anims = new Set(move.states.filter((st) => !VICTIM.test(st)).flatMap((st) => d.motions.get(st.toLowerCase())?.anim.toLowerCase() ?? []))
    out.moves.set(id, { from: d.other, ks: [...new Set(d.records.flatMap(([name, ks]) => (anims.has(name) ? ks : [])))] })
  }
  return out
}

export interface MoveFit {
  fit: number
  total: number
  line: boolean
}

export interface EffectPlan {
  slots: Slots
  retargets: Map<string, Map<number, number>>
  fits: Map<string, MoveFit>
}

function painted(fx: Effects, names: string[], lines: MoveLines, prefixes: [string, string]): string[] {
  const alt = tuning.SLOTS - 1
  return names.map((n, s) => {
    const color = s === alt ? lines.alt_color : lines.color
    return n && color && fx.isLine(n) ? fx.painted(n, color, prefixes[s === alt ? 1 : 0]) : n
  })
}

// Gives the 'theirs' moves' effects free slots before anything else; used holds the k the character's cutscenes fire.
// A line in a color of lines is copied in that color into fx, prefixes naming the copies per costume.
export function planEffects(src: GameSource, base: R.BaseCharacter, choice: Record<string, MoveEffect>, fx: Effects, lines: MoveLines,
  prefixes: [string, string], used: Iterable<number>, moved: MovedEffects, silent: number[] = []): EffectPlan {
  const slots = new Slots(new tuning.Tuning(src, base), [...moved.own, ...[...moved.moves.values()].flatMap((m) => m.ks), ...used], silent)
  const out: EffectPlan = { slots, retargets: new Map(), fits: new Map() }
  const rename = (names: string[]) => painted(fx, names, lines, prefixes)
  for (const [id, m] of moved.moves) {
    const from = new tuning.Tuning(src, m.from)
    const line = m.ks.some((k) => effectNames(from, k).some((n) => n && fx.isLine(n)))
    if (choice[id] !== 'theirs') {
      out.fits.set(id, { fit: 0, total: 0, line })
      continue
    }
    const [map, missed] = slots.assign(from, m.ks, rename)
    out.retargets.set(id, map)
    out.fits.set(id, { fit: map.size, total: map.size + missed, line })
  }
  return out
}

export interface MoveEffectFit extends MoveFit {
  chosen: boolean
}

// For each swapped move whose animations fire effects: how many of them get a slot, chosen or as if chosen.
export function effectFit(src: GameSource, base: R.BaseCharacter, choice: Record<string, MoveEffect>, lines: MoveLines, used: number[],
  fresh: () => Effects, moved: MovedEffects, silent: number[] = []): Record<string, MoveEffectFit> {
  const prefixes: [string, string] = ['xxf', 'xxa']
  const plan = planEffects(src, base, choice, fresh(), lines, prefixes, used, moved, silent)
  const out: Record<string, MoveEffectFit> = {}
  for (const [id, f] of plan.fits) {
    if (!moved.moves.get(id)!.ks.length) continue
    const chosen = choice[id] === 'theirs'
    const fit = chosen ? f : planEffects(src, base, { ...choice, [id]: 'theirs' }, fresh(), lines, prefixes, used, moved, silent).fits.get(id)!
    if (fit.total || fit.line) out[id] = { ...fit, chosen }
  }
  return out
}

// The base's own effect fields that name the lines of stretched moves.
export function reachLineFields(src: GameSource, base: R.BaseCharacter, stretches: Record<string, MoveReach>, moves: Record<string, string>,
  choice: Record<string, MoveEffect>, fx: Effects): number[] {
  const tun = new tuning.Tuning(src, base)
  const sources = new Map<string, Source>()
  const out = new Set<number>()
  for (const id of Object.keys(stretches)) {
    const move = MOVE_IDS.get(id)
    if (!move) continue
    const from = moves[id] ?? base.key
    if (!sources.has(from)) sources.set(from, source(src, base, from))
    const s = sources.get(from)!
    const anims = new Set(move.states.filter((st) => !VICTIM.test(st)).flatMap((st) => s.motions.get(st.toLowerCase())?.anim.toLowerCase() ?? []))
    for (const rec of [...s.bundles.values()].flat().filter((r) => anims.has(r.name.toLowerCase()))) {
      if (rec.events.some(([, t]) => t === reach.WIRE_ON)) out.add(reach.WIRE_FIELD)
      if (choice[id]) continue
      for (const [, t, k] of rec.events) if (t === reach.EFFECT_ON && k >= 1 && k <= EFFECT_FIELDS.length && fx.isLine(effectNames(tun, k)[0])) out.add(EFFECT_FIELDS[k - 1])
    }
  }
  return [...out].sort((a, b) => a - b)
}

// Each field's lines painted in the colors of lines, from the names the tuning gives them now (current) or the base's.
export function paintLines(fx: Effects, tun: tuning.Tuning, fids: number[], lines: MoveLines, prefixes: [string, string],
  current: Map<number, string[]> = new Map()): Map<number, string[]> {
  const out = new Map<number, string[]>()
  for (const fid of fids) {
    const names = current.get(fid) ?? Array.from({ length: tuning.SLOTS }, (_, s) => tun.value(fid, s) as string)
    const next = painted(fx, names, lines, prefixes)
    if (next.some((n, s) => n !== names[s])) out.set(fid, next)
  }
  return out
}

export function pullArm(src: GameSource, base: R.BaseCharacter, stretches: Record<string, MoveReach>, moves: Record<string, string>): { limb: reach.Limb; ids: string[] } | null {
  const ids = reach.PULLS.filter((id) => stretches[id])
  let limb: reach.Limb | null = null
  for (const id of ids) {
    const move = MOVE_IDS.get(id)!, rec = moveRecord(source(src, base, moves[id] ?? base.key), id)
    if (!rec) throw new LabError(`${base.label} has no ${move.label.toLowerCase()} to stretch`)
    const p = reach.plan(rec.events, rec.length)
    if (p?.kind !== 'wire') throw new LabError(`${move.label} (${rec.name}) shoots no wire to stretch a limb with`)
    limb ??= reachFor(move, reach.forMove(id, p), stretches[id], null).limbs[0]
  }
  return limb && { limb, ids }
}

function moveRecord(s: Source, id: string): ngbtool.Record | undefined {
  const anim = MOVE_IDS.get(id)!.states.map((st) => s.motions.get(st.toLowerCase())?.anim.toLowerCase()).find(Boolean)
  return [...s.bundles.values()].flat().find((r) => r.name.toLowerCase() === anim)
}

// The arm that carries the long hit volume: the first stretched super attack far's or super rise attack's.
export function farLimb(src: GameSource, base: R.BaseCharacter, stretches: Record<string, MoveReach>, moves: Record<string, string>): reach.Limb | null {
  for (const id of reach.RETURNS) {
    const want = stretches[id]
    if (!want) continue
    const rec = moveRecord(source(src, base, moves[id] ?? base.key), id)
    const p = rec ? reach.plan(rec.events, rec.length) : null
    const arm = p?.kind === 'hit' ? (want.limbs ?? reach.limbsOf(p)).find((l) => l.endsWith('_arm') && p.windows.some((w) => w.limb === l)) : undefined
    if (arm) return arm
  }
  return null
}

function reachFor(move: Move, p: reach.Plan, want: MoveReach, far: reach.Limb | null): reach.Reach {
  const limbs = want.limbs ?? reach.limbsOf(p)
  const unused = limbs.filter((l) => !p.windows.some((w) => w.limb === l))
  if (unused.length) throw new LabError(`${move.label} doesn't use the ${unused.map((l) => reach.LIMB_LABELS[l]).join(' or ')}, so it can't stretch`)
  const own = p.kind === 'wire' ? "the wire's end" : p.kind === 'pull' ? 'the object' : null
  if (own && want.distance !== undefined) throw new LabError(`${move.label} stretches out to ${own}, so it takes no distance`)
  if (!own && want.distance === undefined) throw new LabError(`${move.label} needs a distance to stretch`)
  if (want.hold !== undefined && p.kind !== 'jump') throw new LabError(`${move.label} can't hold its stretch: only a jump can`)
  const returns = p.kind === 'hit' && reach.RETURNS.includes(move.id)
  return { distance: want.distance ?? 0, limbs, returns, far: returns ? far : null, hold: want.hold }
}

// The gun's shots, under motion ids no base uses (game/gun.s plays them in place of the attacks while Z holds the gun).
function gunMoves(src: GameSource, base: R.BaseCharacter, own: nmstool.MotionSet, bundles: Map<string, ngbtool.Record[]>, model: ngmtool.Model,
  shooter: gun.Plan, size: number, plain: ngmtool.Model = model): string[] {
  const prop = shooter.holster.prop!, g = gun.sized(shooter.geometry, size)
  const arm = holster.armOf(new Skeleton(model, base.body), prop.side)
  const donor = source(src, base, gun.DONOR)
  const map = boneMap(donor.other.body, base.body, model.nodes.length)
  const taken = (state: string): [ngbtool.Record, string[], string[]] => {
    const m = donor.motions.get(state)
    const slots = SLOTS.filter((slot) => donor.bundles.get(slot)?.some((r) => r.name.toLowerCase() === m?.anim.toLowerCase()))
    if (!m || !slots.length) throw new LabError(`${donor.other.label} has no ${state} to take the gun's shots from`)
    const rec = donor.bundles.get(slots[0])!.find((r) => r.name.toLowerCase() === m.anim.toLowerCase())!
    const moved = remapRecord(rec, map)
    return [size !== 1 ? scaleRecord(moved, size) : moved, slots, m.opts]
  }
  const stand = resolved(src, own, holds(bundles)).get('stand')
  const standRec = stand && bundles.get('')?.find((r) => r.name.toLowerCase() === stand.anim.toLowerCase())
  if (!standRec) throw new LabError(`${base.label} has no stand to aim the gun from`)
  const loop = (state: string) => {
    const m = resolved(src, own, holds(bundles)).get(state)
    const rec = m && [...bundles.values()].flat().find((r) => r.name.toLowerCase() === m.anim.toLowerCase())
    if (!rec) throw new LabError(`${base.label} has no ${state} to aim the gun from`)
    return rec
  }
  const [ground, groundSlots, groundOpts] = taken(gun.DONOR_GROUND)
  const [air, airSlots, airOpts] = taken(gun.DONOR_AIR)
  const [groundEvents, length] = gun.shotEvents(ground.events, shooter.sound, shooter.bullets, ground.length, true, shooter.automatic, shooter.flash)
  const shot = gun.armOnly(gun.aim({ ...ground, name: 'Gun_Shot.nad', length, tracks: standRec.tracks.map((t) => fitTrack(t, standRec.length, length)),
    pointers: standRec.pointers, events: groundEvents }, model, prop, g, arm, shooter.automatic), arm)
  const moving = (state: string, name: string) =>
    gun.armOnly(gun.aim({ ...ground, name, length, ...gun.meanPose(loop(state), length), events: groundEvents }, model, prop, g, arm, shooter.automatic), arm)
  const airShot = gun.aim({ ...air, name: 'Gun_AirShot.nad', events: gun.shotEvents(air.events, shooter.sound, shooter.bullets, air.length, false, false, shooter.flash)[0] }, model, prop, g, arm)
  const put = (rec: ngbtool.Record, slots: string[]) => {
    const named = ownName(rec)
    for (const slot of slots) {
      if (!bundles.has(slot)) bundles.set(slot, [])
      const into = bundles.get(slot)!
      if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...rec, name: named })
    }
    return named
  }
  own.set({ state: GUN_MOTIONS.ground, anim: put(shot, groundSlots), opts: [...groundOpts, ...gun.MIXED] })
  own.set({ state: GUN_MOTIONS.run, anim: put(moving('run', 'Gun_RunShot.nad'), groundSlots), opts: [...groundOpts, ...gun.MIXED] })
  own.set({ state: GUN_MOTIONS.walk, anim: put(moving('walk', 'Gun_WalkShot.nad'), groundSlots), opts: [...groundOpts, ...gun.MIXED] })
  own.set({ state: GUN_MOTIONS.air, anim: put(airShot, airSlots), opts: airOpts })
  const n = shooter.bullets, sound = shooter.sound
  const heard = sound ? `with sound event ${sound.join(':')}${shooter.flash ? ' and a muzzle flash' : ''}` : `silently${shooter.flash ? ', with a muzzle flash' : ''}`
  const b = shooter.burst
  let burst = ''
  const extra: string[] = []
  if (b) {
    burst = `; each bullet fires ${b.pellets} pellets in a fan ${formatG(b.spread)}° either side, straight out (no auto-aim)${b.cooldown > 0 ? `, then the gun cools down ${formatG(b.cooldown)} s` : ''}`
    if (b.reload) {
      const sk = new Skeleton(plain, base.body), spine = sk.node('spine')
      if (spine === undefined) throw new LabError(`${base.label} has no spine for the gun's reload to play from`)
      const rt = new Retarget(b.reload.rig, sk, b.reload.file, b.reload.turn)
      for (const n of rt.notes) extra.push(`gun: reload ${b.reload.clip}: ${n}`)
      const template = size !== 1 ? scaleRecord(standRec, 1 / size) : standRec
      const made = rt.record({ ...template, name: 'Gun_Reload.nad', events: [] }, b.reload.clip, plain.nodes, motionFps(groundOpts))
      const rec = gun.upperBody(size !== 1 ? scaleRecord(made, size) : made, plain, spine)
      own.set({ state: GUN_RELOAD, anim: put(rec, groundSlots), opts: [...groundOpts, ...gun.MIXED] })
      burst += `, and plays ${b.reload.clip} over the upper body to reload (${formatG(Math.round(b.reload.seconds * 100) / 100)} s, the gun held)`
    }
  }
  return [`gun: with Z held, an attack fires ${n === 1 ? 'a bullet' : `a burst of ${n} bullets`} from the ${prop.side === 'R' ? 'right' : 'left'} hand instead, ${heard} (the arm aimed over ${base.label}'s stand, walk or run on the ground, Elektra's super jump attack in the air)${burst}`, ...extra]
}

export interface MotionFiles {
  motionSet: string
  files: Map<string, Uint8Array>
  notes: string[]
  model: ngmtool.Model
}

export interface AirThrow {
  reach?: number
}

// A record that throws the baton: its source (whose baton path it flies), the source's release and catch, and frame maps both ways.
interface Flying {
  rec: ngbtool.Record
  release: number
  caught: number
  toOut: (f: number) => number
  toSrc: (t: number) => number
}

// baton offsets from the forearm past this (× size) are a throw; the cable swings reach 1.2 m, the throws 8 m and more
const FLYING = 2

function inverse(fn: (f: number) => number, hi: number): (t: number) => number {
  return (t) => {
    let lo = 0, up = hi
    for (let i = 0; i < 40; i++) {
      const mid = (lo + up) / 2
      if (fn(mid) < t) lo = mid
      else up = mid
    }
    return (lo + up) / 2
  }
}

// A throw found in the record itself (one no other pass named): from where the baton leaves the hand to where it's back.
function selfFlight(rec: ngbtool.Record, model: Pick<ngmtool.Model, 'nodes'>, size: number): Flying | null {
  const keys = rec.tracks.find(([b, ch]) => (b & 0xffff) === basemoves.BATON && ch === 1)?.[2]
  if (!keys?.length || basemoves.BATON >= model.nodes.length) return null
  const lin = keys.map(([f, v]): [number, ngbtool.Vec3] => [f, ngbtool.translation(v)])
  const d = holster.frameList(0, rec.length).map((t): [number, number] => [t, Math.hypot(...ngbtool.sample(lin, t))])
  const out = d.map(([, x]) => x > FLYING * size)
  const first = out.indexOf(true), last = out.lastIndexOf(true)
  if (first < 0) return null
  let a = first, b = last
  while (a > 0 && d[a - 1][1] < d[a][1]) a--
  while (b < d.length - 1 && d[b + 1][1] < d[b][1]) b++
  return { rec, release: d[a][0], caught: d[b][0], toOut: (f) => f, toSrc: (t) => t }
}

export interface NoShots {
  melee: boolean
  keep: string[]
}

// Ground moves that may play Attack far once their shot is gone.
export const MELEE_SWAP = ['SuperAttack1', 'SuperAttack2', 'SuperAttack3', 'SuperAttack4', 'SuperAttackFar', 'SuperAttackStomp', 'SuperLowAttack',
  'SuperRiseAttack', 'RangedAttack', 'SuperRangedAttack', 'DodgeExitSuperAttack']
export const RANGED = ['SuperRangedAttack']
// States some shooter launches a shot from.
export const SHOT_STATES = [...MELEE_SWAP, 'SuperJumpAttack', 'SuperJumpAttackDesc', 'SuperJumpAttackDescLand', 'SuperSwingAttack', 'SuperWireAttack',
  'SuperAirRangedAttack', 'WallClimbRangedAttack', 'SuperWallAttackStart', 'SuperWallAttackEnd']

export function motionFiles(src: GameSource, base: R.BaseCharacter, internal: string, moves: Record<string, string>, throwReach?: number,
  choice: Record<string, MoveEffect> = {}, plan: EffectPlan | null = null, stretches: Record<string, MoveReach> = {}, fx: Effects | null = null,
  size = 1, idle: string[] = [], onBack: holster.Plan | null = null, throwDamage = false, shooter: gun.Plan | null = null,
  spawn: number | null = null, anims: MoveAnims | null = null, noShots: NoShots | null = null, noThrow: NoShots | null = null, airThrow: AirThrow | null = null,
  grip: holster.Prop | null = null, shield = false, fxEvents: ((state: string, rec: ngbtool.Record, borrowed: boolean) => ngbtool.Record) | null = null,
  reworked: Set<string> | null = null, given = false, grenade: GrenadeMoves | null = null, shot: ShotMoves | null = null, ricochet = false): MotionFiles {
  const set = motionSetOf(base), stem = stemOf(set), name = internal.toLowerCase()
  const own = nmstool.parse(src.entry(`Motions/${set}`))
  const bundles = loadBundles(src, stem)
  const before = [...bundles.values()].reduce((n, rs) => n + rs.reduce((k, r) => k + ngbtool.writeRecord(r).length, 0), 0)
  const [, models] = ngmtool.read(base.bundleFiles()[0])
  if (shooter) models[0] = gun.rig(models[0], base.body, shooter.holster.prop!.side, shooter.swap !== null)
  // the base's skeleton and records before any resize, for the imported clips (resized like the copied moves)
  const plainModel = models[0], plainBundles = new Map([...bundles].map(([slot, recs]) => [slot, [...recs]]))
  const mine = resolved(src, own, holds(bundles))
  const notes: string[] = []
  const sized = new Set<string>()
  const sizedRec = (rec: ngbtool.Record) => (size !== 1 ? scaleRecord(rec, size) : rec)
  if (size !== 1) {
    models[0] = scaleModel(models[0], size)
    const victims = new Set([...mine].filter(([k]) => VICTIM.test(k)).map(([, m]) => m.anim.toLowerCase()))
    for (const [slot, recs] of bundles) {
      bundles.set(slot, recs.map((r) => {
        if (victims.has(r.name.toLowerCase())) return r
        sized.add(r.name.toLowerCase())
        return sizedRec(r)
      }))
    }
  }
  const displaced = new Set<string>()
  const arm = onBack ? holster.armOf(new Skeleton(models[0], base.body)) : null
  const keepBaton = noThrow !== null && !noThrow.melee
  if (noThrow && throwReach !== undefined) throw new LabError('the baton throw reach does nothing once the throw is off')
  let thrown = basemoves.THROW
  if (airThrow && noThrow) throw new LabError('the air throw throws the baton, but the baton throw is off')
  const flights = new Map<string, Flying>()
  let longPick: { anim: string; reach: number } | null = null
  if (throwReach !== undefined || throwDamage || arm || keepBaton || airThrow || grip || ricochet) {
    const main = bundles.get('') ?? []
    const at = main.findIndex((r) => r.name.toLowerCase() === basemoves.THROW)
    if (at < 0) throw new LabError(`${base.label}'s animations have no ${basemoves.THROW}`)
    let rec = main[at]
    if (keepBaton || (ricochet && !grip)) rec = holster.inHand(rec, models[0], holster.armOf(new Skeleton(models[0], base.body)).hand)
    if (arm && !grip) {
      const anim = own.motions().get('powerstand')?.anim.toLowerCase()
      const stand = main.find((r) => r.name.toLowerCase() === anim)
      if (!stand) throw new LabError(`${base.label}'s animations have no power-stand to take the baton's grip from`)
      rec = holster.regrip(rec, models[0], stand, arm.hand)
    }
    const gripped = rec
    const reachOf = (r: ngbtool.Record, reach: number | undefined) => {
      const out = reach !== undefined ? basemoves.longThrow(r, models[0], reach) : r
      return throwDamage ? damage.throwRecord(out) : out
    }
    rec = reachOf(gripped, throwReach)
    const plain = main[at]
    if (rec !== plain) {
      rec.name = ownName(rec)
      own.rename(plain.name, rec.name)
      main[at] = rec
      // plain copy for clips on the throw moves to be fitted over
      const short = reachOf(gripped, undefined)
      plainBundles.get('')?.push({ ...(short === plain ? plainBundles.get('')![at] : size !== 1 ? scaleRecord(short, 1 / size) : short), name: rec.name })
      if (throwReach !== undefined) longPick = { anim: rec.name.toLowerCase(), reach: throwReach }
    }
    thrown = rec.name.toLowerCase()
    if (grip && !keepBaton) flights.set(thrown, { rec, release: basemoves.RELEASE, caught: basemoves.CATCH + rec.length - plain.length, toOut: (f) => f, toSrc: (t) => t })
    if (airThrow) {
      const recOf = (state: string) => {
        const anim = mine.get(state.toLowerCase())?.anim.toLowerCase()
        const r = main.find((r) => r.name.toLowerCase() === anim)
        if (!r) throw new LabError(`${base.label}'s animations have no ${state} for the air throw`)
        return r
      }
      const sk = new Skeleton(models[0], base.body)
      const thighs = ['L.thigh', 'R.thigh'].map((r) => sk.node(r))
      if (thighs.some((n) => n === undefined)) throw new LabError(`${base.label}'s skeleton has no thighs to hold the legs of the air throw by`)
      const legs = new Set<number>(thighs as number[])
      models[0].nodes.forEach(([, , parent], i) => {
        if (legs.has(parent)) legs.add(i)
      })
      const state = mine.get(basemoves.AIR_STATE.toLowerCase())
      if (!state) throw new LabError(`${base.label} has no super jump attack to throw from`)
      const reach = airThrow.reach ?? throwReach
      const flown = reach === throwReach ? rec : reachOf(gripped, reach)
      const air = basemoves.airThrow(flown, basemoves.CATCH + flown.length - plain.length, recOf('SuperJump'), [...legs], recOf(basemoves.AIR_STATE), size)
      air.name = ownName(air)
      main.push(air)
      if (grip) flights.set(air.name.toLowerCase(), { rec: air, release: basemoves.RELEASE, caught: basemoves.CATCH + flown.length - plain.length, toOut: (f) => f, toSrc: (t) => t })
      displaced.add(state.anim.toLowerCase())
      own.set({ ...state, anim: air.name })
      notes.push(`air throw: the super jump attack throws the baton${reach !== undefined ? ` ${formatG(reach)} m` : ''}, at the nearest opponent`)
    }
  }
  const shots = given ? projectiles.FIELDS.map(() => true) : Object.keys(moves).length ? projectiles.filled(new tuning.Tuning(src, base)) : []
  for (const [id, from] of Object.entries(moves)) {
    const move = MOVE_IDS.get(id)
    if (!move) throw new LabError(`there is no move ${id}`)
    const { other, bundles: theirBundles, motions: theirs } = source(src, base, from)
    const map = boneMap(other.body, base.body, models[0].nodes.length)
    const how = choice[id], to = plan?.retargets.get(id)
    const effects = (rec: ngbtool.Record): ngbtool.Record => {
      if (how === 'none') return { ...rec, events: rec.events.filter(([, t]) => !OWN_EFFECTS.has(t)) }
      if (!to?.size) return rec
      return { ...rec, events: rec.events.map(([f, t, k, v]): ngbtool.Event => [f, t, OWN_EFFECTS.has(t) ? (to.get(k) ?? k) : k, v]) }
    }
    let copied = 0, shot = '', blank = false
    const dropped: string[] = []
    for (const state of move.states) {
      const m = theirs.get(state.toLowerCase()), old = mine.get(state.toLowerCase())
      if (!m) {
        if (!old) continue
        if (!OPTIONAL.has(state) || !move.states.some((s) => theirs.has(s.toLowerCase()))) throw new LabError(`${other.label} has no ${state} to take the place of ${base.label}'s`)
        displaced.add(old.anim.toLowerCase())
        own.remove(state)
        dropped.push(state)
        continue
      }
      if (old) displaced.add(old.anim.toLowerCase())
      const ownRec = old && [...bundles.values()].flat().find((r) => r.name.toLowerCase() === old.anim.toLowerCase())
      const aimed = (rec: ngbtool.Record): ngbtool.Record => {
        const to = projectiles.target(rec, ownRec, shots)
        if (to === null) {
          blank ||= rec.events.some(([, t]) => t === projectiles.PICK)
          return rec
        }
        const out = projectiles.repick(rec, to)
        if (given) shot = '; launches the projectile'
        else if (out !== rec) shot = `; launches ${base.label}'s projectile`
        return out
      }
      const found = SLOTS.flatMap((slot): [string, ngbtool.Record, ngbtool.Record][] => {
        const rec = theirBundles.get(slot)?.find((r) => r.name.toLowerCase() === m.anim.toLowerCase())
        return rec ? [[slot, rec, VICTIM.test(state) ? rec : aimed(effects(sizedRec(remapRecord(rec, map))))]] : []
      })
      // One name in every slot: the set names one animation, and the game loads the slot for the opponent's body class, whose record can differ.
      const changed = found.find(([, rec, moved]) => !ngbtool.sameMotion(moved, rec))
      const anim = changed ? ownName(changed[2]) : (found[0]?.[1].name ?? m.anim)
      for (const [slot, , moved] of found) {
        const copy = { ...moved, name: anim }
        if (!bundles.has(slot)) bundles.set(slot, [])
        const into = bundles.get(slot)!
        if (!into.some((r) => r.name.toLowerCase() === copy.name.toLowerCase())) {
          into.push(copy)
          copied++
        }
        // an added state's imported clip is fitted over the donor's record
        if (!old && anims?.picks[id]) {
          if (!plainBundles.has(slot)) plainBundles.set(slot, [])
          plainBundles.get(slot)!.push({ ...(size !== 1 ? scaleRecord(moved, 1 / size) : moved), name: anim })
        }
      }
      own.set({ state: m.state, anim, opts: m.opts })
    }
    const cross = other.body !== base.body ? `; ${other.body} animations on a ${base.body} skeleton, so approximate` : ''
    const fit = plan?.fits.get(id)
    let fx = ''
    if (how === 'none') fx = '; no effects'
    else if (how === 'theirs' && fit?.total) fx = `; ${fit.fit} of ${other.label}'s effects${fit.total > fit.fit ? `, ${fit.total - fit.fit} more left as ${base.label}'s (no free effect slot)` : ''}`
    if (blank) shot = `; ${other.label}'s projectile has nothing to launch on ${base.label}`
    if (anims?.picks[id]) notes.push(`moves: ${move.label} from ${other.label}, played with an imported clip (${other.label}'s events and timing${fx})`)
    else notes.push(`moves: ${move.label} from ${other.label} (${copied} animation${copied === 1 ? '' : 's'} copied${cross}${fx}${shot}${dropped.length ? `; no ${dropped.join(' or ')}, as on ${other.label}` : ''})`)
  }
  const picks = Object.entries(anims?.picks ?? {})
  if (picks.length) {
    const sk = new Skeleton(plainModel, base.body)
    const now = resolved(src, own, holds(bundles))
    const armed = powerArms(plainModel.attachments)
    const usable = (state: string) => (holster.role(state) === 'drawn' ? (l: reach.Limb) => !l.endsWith('_arm') || armed.has(l) : undefined)
    const targets = new Map<string, Retarget>()
    for (const [id, pick] of picks) {
      const move = MOVE_IDS.get(id)
      if (!move) throw new LabError(`there is no move ${id}`)
      if (moves[id] && move.states.some((s) => mine.has(s.toLowerCase()))) throw new LabError(`${move.label} takes both ${moves[id]}'s animation and an imported one`)
      if (!animatable(move)) throw new LabError(`${move.label} plays on the opponent too, so it can't take an imported animation`)
      const file = anims!.files.get(pick.file)
      if (!file) throw new LabError(`${move.label}: the project has no animation file ${pick.file}`)
      let rt = targets.get(pick.file)
      if (!rt) {
        rt = new Retarget(anims!.rig, sk, file, anims!.turns[pick.file] ?? 0)
        targets.set(pick.file, rt)
        for (const n of rt.notes) notes.push(`moves: ${pick.file}: ${n}`)
      }
      let length = 0, stretch = 1, held = ''
      let timed: Retimed | null | undefined
      let traveled: Retarget['traveled'] | undefined
      let shotWas: number | null = null, added = false
      for (const state of move.states) {
        const m = now.get(state.toLowerCase())
        if (!m) continue
        const found = SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
          const rec = plainBundles.get(slot)?.find((r) => r.name.toLowerCase() === m.anim.toLowerCase())
          return rec ? [[slot, rec]] : []
        })
        if (!found.length) throw new LabError(`${base.label}'s ${state} has no animation to replace`)
        const long = longPick?.anim === m.anim.toLowerCase() ? longPick.reach : undefined
        let flight = null as [number, number] | null, fitted = 0
        const out = found.map(([slot, rec]): [string, ngbtool.Record] => {
          const fps = motionFps(m.opts)
          let made = sizedRec(rt.record(rec, pick.states?.[state] ?? pick.clip, plainModel.nodes, fps, pick.timing ?? null, pick.travel ?? null, usable(state)))
          const fired = pick.shot !== undefined ? projectiles.firstShot(made) : null
          if (fired !== null) {
            shotWas ??= fired / fps
            made = projectiles.retime(made, pick.shot! * fps)
          } else if (given && pick.shot !== undefined && shoots(state)) {
            made = projectiles.addShot(made, pick.shot * fps, spawn ?? projectiles.HAND_INDEX)
            added = true
          }
          if (timed === undefined) timed = rt.timed
          if (traveled === undefined) traveled = rt.traveled
          fitted ||= made.length
          if (long === undefined) return [slot, made]
          const a = Math.round(rt.warp(basemoves.RELEASE))
          flight = [a, Math.max(a + 1, Math.round(rt.warp(basemoves.CATCH)))]
          return [slot, basemoves.longThrow(made, models[0], long, flight)]
        })
        stretch = found[0][1].length > 0 ? fitted / found[0][1].length : 1
        const hold = flight && basemoves.throwHold(long!, flight)
        if (hold) {
          held = ` and held ${hold.shift} frames while the baton flies ${formatG(long!)} m`
          if (timed) timed = { ...timed, moved: timed.moved.map((w) => ({ ...w, from: hold.remap(w.from), to: hold.remap(w.to) })) }
        }
        length = out[0][1].length
        const anim = ownName(out[0][1])
        for (const [slot, rec] of out) {
          const into = bundles.get(slot)!
          if (!into.some((r) => r.name.toLowerCase() === anim.toLowerCase())) into.push({ ...rec, name: anim })
        }
        const flying = grip && !hold && (flights.get(found[0][1].name.toLowerCase()) ?? selfFlight(sizedRec(found[0][1]), models[0], size))
        if (grip && hold) flights.set(anim.toLowerCase(), { rec: out[0][1], release: flight![0], caught: flight![0] + 2 * hold.n, toOut: (f) => f, toSrc: (t) => t })
        else if (flying) {
          const toOut = rt.warp
          flights.set(anim.toLowerCase(), { ...flying, toOut, toSrc: inverse(toOut, found[0][1].length) })
        }
        displaced.add(m.anim.toLowerCase())
        own.set({ state: m.state, anim, opts: m.opts })
      }
      if (!length) throw new LabError(`${base.label} has no ${move.label.toLowerCase()} to replace`)
      const cues = `${base.label}'s timing cues ${stretch === 1 ? 'kept' : `stretched ×${formatG(Math.round(stretch * 100) / 100)}`}`
      const travel = traveled ? `; travels ${formatG(Math.round(traveled.distance * 100) / 100)} m as ${base.label}'s does${traveled.shortened ? ', shortened to keep pace with the shorter clip' : ''}` : ''
      const clips = [...new Set(move.states.filter((s) => now.has(s.toLowerCase())).map((s) => pick.states?.[s] ?? pick.clip))].join(' / ')
      const shot = pick.shot === undefined ? '' : added ? `; shot at ${formatG(pick.shot)} s (added)` : shotWas === null ? '; launches nothing, so its shot time is unused'
        : `; shot at ${formatG(pick.shot)} s (was ${formatG(Math.round(shotWas * 100) / 100)} s)`
      notes.push(`moves: ${move.label} plays ${clips} (${length} frames; ${pick.timing !== 'clip' ? cues : timed ? hitsText(timed) : `no hits to time from the clip, so ${cues}`}${held}${travel}${shot})`)
    }
  }
  if (idle.length) {
    const now = resolved(src, own, holds(bundles))
    const stand = now.get('stand')
    const standRec = stand && [...bundles.values()].flat().find((r) => r.name.toLowerCase() === stand.anim.toLowerCase())
    if (!stand || !standRec) throw new LabError(`${base.label} has no idle animation`)
    for (const id of idle) {
      const move = MOVE_IDS.get(id)
      if (!move) throw new LabError(`there is no move ${id}`)
      for (const state of move.states) {
        const m = now.get(state.toLowerCase())
        if (!m || VICTIM.test(state) || m.anim.toLowerCase() === stand.anim.toLowerCase()) continue
        displaced.add(m.anim.toLowerCase())
        // A loop plays the idle itself, so it doesn't restart every cycle.
        if (loops(m.opts)) {
          own.set({ state: m.state, anim: stand.anim, opts: idleOpts(m.opts, stand.opts) })
          continue
        }
        const found = SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
          const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === m.anim.toLowerCase())
          return rec ? [[slot, idleRecord(rec, standRec)]] : []
        })
        const named = ownName(found[0][1])
        for (const [slot, rec] of found) {
          const into = bundles.get(slot)!
          if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...rec, name: named })
        }
        own.set({ state: m.state, anim: named, opts: m.opts })
      }
      notes.push(`moves: ${move.label} plays the idle animation`)
    }
  }
  const baked = Object.entries(stretches).filter(([id]) => !reach.PULLS.includes(id))
  if (baked.length) {
    const bones = reach.bonesOf(new Skeleton(models[0], base.body))
    const far = farLimb(src, base, stretches, moves)
    const tun = new tuning.Tuning(src, base)
    const lines = fx ? linesOf(fx, tun, plan?.slots.fields()) : () => []
    const now = resolved(src, own, holds(bundles))
    const standIns = new Map<string, reach.Victim['model'] | null>()
    const standIn = (body: string) => {
      if (!standIns.has(body)) {
        const t = new R.Templates(src.entry('Misc/Global.not'))
        const key = R.keys().find((k) => {
          try {
            return new R.BaseCharacter(src, k, t).body === body
          } catch (e) {
            if (!(e instanceof LabError)) throw e
            return false
          }
        })
        standIns.set(body, key ? ngmtool.read(new R.BaseCharacter(src, key, t).bundleFiles()[0])[1][0] : null)
      }
      return standIns.get(body)!
    }
    for (const [id, want] of baked) {
      const move = MOVE_IDS.get(id)
      if (!move) throw new LabError(`there is no move ${id}`)
      const states = move.states.filter((st) => !VICTIM.test(st))
      const anims = new Set(states.flatMap((st) => now.get(st.toLowerCase())?.anim.toLowerCase() ?? []))
      if (!anims.size) throw new LabError(`${base.label} has no ${move.label.toLowerCase()} to stretch`)
      const victimAnims = new Set(move.states.filter((st) => VICTIM.test(st)).flatMap((st) => now.get(st.toLowerCase())?.anim.toLowerCase() ?? []))
      const victimOf = (slot: string): reach.Victim | null => {
        const rec = victimAnims.size && VICTIM_BODIES[slot] ? bundles.get(slot)?.find((r) => victimAnims.has(r.name.toLowerCase())) : undefined
        const model = rec ? standIn(VICTIM_BODIES[slot]) : null
        return rec && model ? { rec, model } : null
      }
      let used: [reach.Plan, reach.Reach] | null = null
      for (const anim of anims) {
        const found = SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
          const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === anim)
          return rec ? [[slot, rec]] : []
        })
        const out = found.map(([slot, rec]) => {
          const found = reach.JUMPS.includes(id) ? reach.jumpPlan(rec.length) : reach.plan(rec.events, rec.length, lines)
          if (!found) throw new LabError(`${move.label} (${rec.name}) switches on no hit, wire or line to stretch a limb with`)
          const r = reachFor(move, found, want, far)
          used ??= [found, r]
          return reach.stretch(rec, models[0], bones, found, r, found.kind === 'line' ? victimOf(slot) : null)
        })
        const named = ownName(out[0])
        found.forEach(([slot], i) => {
          const into = bundles.get(slot)!
          if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...out[i], name: named })
        })
        for (const st of states) {
          const m = now.get(st.toLowerCase())
          if (m && m.anim.toLowerCase() === anim) own.set({ state: m.state, anim: named, opts: used![0].kind === 'line' ? placedAt(m.opts, used![1].distance) : m.opts })
        }
        displaced.add(anim)
      }
      const [p, r] = used!
      const how = p.kind === 'wire' ? "out to the wire's end" : p.kind === 'jump' ? `${formatG(r.distance)} m longer` : `${formatG(r.distance)} m ${p.kind === 'line' ? 'out to the opponent' : 'ahead'}`
      notes.push(`reach: ${move.label} stretches the ${r.limbs.map((l) => reach.LIMB_LABELS[l]).join(' and ')} ${how}${r.returns ? ', coming back from where it hits' : ''}${r.hold ? ', held while airborne' : ''}`)
    }
  }
  // Points the states of ids (unless kept) whose animation plays(anim) to attack far's.
  const toAttackFar = (ids: string[], keep: string[], plays: (anim: string) => boolean, what: string) => {
    const now = resolved(src, own, holds(bundles))
    const far = now.get('attackfar')
    if (!far) throw new LabError(`${base.label} has no attack far to play in place of ${what}`)
    const swapped: string[] = []
    for (const id of ids.filter((id) => !keep.includes(id))) {
      const m = now.get(id.toLowerCase())
      if (!m || !plays(m.anim)) continue
      own.set({ state: m.state, anim: far.anim, opts: far.opts })
      displaced.add(m.anim.toLowerCase())
      swapped.push(MOVE_IDS.get(id)!.label)
    }
    return swapped.length ? `${swapped.join(', ')} play${swapped.length === 1 ? 's' : ''} attack far instead` : null
  }
  if (noThrow) {
    const swapped = noThrow.melee ? toAttackFar(basemoves.THROW_MOVES, noThrow.keep, (anim) => anim.toLowerCase() === thrown, 'the baton throw') : null
    notes.push(`baton throw: ${noThrow.melee ? swapped ?? 'every move that threw is changed on the Moves page' : 'the baton stays in the hand, and hits up close'}`)
  }
  if (noShots) {
    const recOf = (anim: string) => [...bundles.values()].flat().find((r) => r.name.toLowerCase() === anim.toLowerCase())
    const fires = (anim: string) => recOf(anim)?.events.some(([, t]) => t === projectiles.FIRE) ?? false
    if (noShots.melee) {
      const swapped = toAttackFar(MELEE_SWAP, noShots.keep, fires, 'its shots')
      if (swapped) notes.push(`projectile: ${swapped}`)
    }
    // carried objects are thrown with 0x04 too; FinishingMove isn't in MOVE_OF
    const byAnim = new Map<string, nmstool.Motion[]>()
    for (const m of resolved(src, own, holds(bundles)).values()) {
      const category = MOVE_IDS.get(MOVE_OF.get(m.state.toLowerCase()) ?? '')?.category
      if (!category || category === 'Carrying and weapons' || category === 'Throws' || !fires(m.anim)) continue
      byAnim.set(m.anim.toLowerCase(), [...(byAnim.get(m.anim.toLowerCase()) ?? []), m])
    }
    for (const [anim, states] of byAnim) {
      const found = SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
        const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === anim)
        return rec ? [[slot, projectiles.strip(rec)]] : []
      })
      const named = ownName(found[0][1])
      for (const [slot, rec] of found) {
        const into = bundles.get(slot)!
        if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...rec, name: named })
      }
      for (const m of states) own.set({ ...m, anim: named })
      displaced.add(anim)
    }
    notes.push(`projectile: removed from ${byAnim.size} animation${byAnim.size === 1 ? '' : 's'}`)
  }
  // Every shot launches from marker spawn; the gun's own shots, added below, keep the muzzle.
  if (spawn !== null) {
    const byAnim = new Map<string, nmstool.Motion[]>()
    for (const m of resolved(src, own, holds(bundles)).values()) {
      const category = MOVE_IDS.get(MOVE_OF.get(m.state.toLowerCase()) ?? '')?.category
      if (category === 'Carrying and weapons' || category === 'Throws') continue
      byAnim.set(m.anim.toLowerCase(), [...(byAnim.get(m.anim.toLowerCase()) ?? []), m])
    }
    let moved = 0
    for (const [anim, states] of byAnim) {
      const found = SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
        const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === anim)
        return rec ? [[slot, rec]] : []
      })
      const out = found.map(([, rec]) => projectiles.respawn(rec, spawn))
      if (!out.some((r, i) => r !== found[i][1])) continue
      const named = ownName(out[0])
      found.forEach(([slot], i) => {
        const into = bundles.get(slot)!
        if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...out[i], name: named })
      })
      for (const m of states) own.set({ ...m, anim: named })
      displaced.add(anim)
      moved++
    }
    notes.push(`projectile: ${moved} animation${moved === 1 ? '' : 's'} launch from the new point`)
  }
  if (shield) notes.push(shieldMoves(src, own, bundles, displaced))
  const launched = ricochet ? ricochetMoves(src, own, bundles, displaced, airThrow !== null, (id) => anims?.picks[id] !== undefined) : null
  if (launched) notes.push(launched.note)
  if (shooter) notes.push(...gunMoves(src, base, own, bundles, models[0], shooter, size, plainModel))
  // Reworks every played record whose role isn't null, one copy per role and record.
  const rework = (roleOf: (m: nmstool.Motion) => holster.Role | null, make: (role: holster.Role, anim: string, rec: ngbtool.Record) => ngbtool.Record): number => {
    const groups = new Map<string, [holster.Role, string, nmstool.Motion[]]>()
    for (const m of resolved(src, own, holds(bundles)).values()) {
      if (reworked && !reworked.has(m.state.toLowerCase())) continue
      const role = roleOf(m)
      if (role === null) continue
      const key = `${role} ${m.anim.toLowerCase()}`
      if (!groups.has(key)) groups.set(key, [role, m.anim.toLowerCase(), []])
      groups.get(key)![2].push(m)
    }
    let held = 0
    for (const [role, anim, states] of groups.values()) {
      const found = SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
        const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === anim)
        return rec ? [[slot, rec]] : []
      })
      if (!found.length) continue
      const out = found.map(([, rec]) => make(role, anim, rec))
      const named = ownName(out[0])
      found.forEach(([slot], i) => {
        const into = bundles.get(slot)!
        if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...out[i], name: named })
      })
      for (const m of states) own.set({ ...m, anim: named })
      displaced.add(anim)
      if (launched?.anims.has(anim)) launched.anims.add(named.toLowerCase())
      held++
    }
    return held
  }
  const sizedGrip = grip && holster.sizedProp(grip, size)
  let thrownHeld = 0
  const gripped = (prop: holster.Prop, anim: string, rec: ngbtool.Record): ngbtool.Record => {
    // the shield throw launches the prop instead of flying it
    const flying = shield || launched?.anims.has(anim) ? null : (flights.get(anim) ?? selfFlight(rec, models[0], size))
    if (!flying) return holster.holdProp(rec, models[0], prop)
    thrownHeld++
    return holster.throwHeld(rec, models[0], prop, holster.flightOf(models[0], flying.rec, flying.release, flying.caught, flying.toSrc, flying.toOut))
  }
  const handName = (prop: holster.Prop) => (prop.side === 'L' ? 'left' : 'right')
  // a baton held fixed is left alone by the IK poses played over the moves
  const gripRole = (state: string, own: holster.Role | null): holster.Role | null => {
    const s = state.toLowerCase()
    return grip && !s.includes('victim') && s.startsWith('ik') ? 'free' : own
  }
  const twinned = (prop: holster.Prop | undefined, role: holster.Role, rec: ngbtool.Record) =>
    prop?.twin === undefined ? rec : role === 'free' ? holster.free(rec, prop.twin) : holster.withTwin(rec, models[0], prop)
  const carried = onBack ?? shooter?.holster ?? null
  if (carried) {
    const plan = holster.sized(carried, size)
    const pinned = plan.prop?.hand != null
    const holdArm = holster.armOf(new Skeleton(models[0], base.body), plan.prop?.side)
    const held = rework((m) => {
      const own = gripRole(m.state, holster.role(m.state))
      const picked = carried.drawn?.[MOVE_OF.get(m.state.toLowerCase()) ?? '']
      const role = shooter ? (own === null || own === 'free' ? own : 'stowed') : (own === 'stowed' || own === 'drawn') && picked !== undefined ? (picked ? 'drawn' : 'stowed') : own
      return role === null || (role === 'drawn' && !pinned) ? null : role
    }, (role, anim, rec) => {
      const out = role === 'stowed' ? holster.stow(rec, models[0], plan)
        : role === 'drawn' ? (grip && !shooter ? gripped(plan.prop!, anim, rec) : holster.hold(rec, models[0], plan))
          : role === 'free' ? holster.free(rec, plan.prop?.bone)
            : holster.draw(rec, models[0], plan, holdArm, role)
      return twinned(plan.prop, role, out)
    })
    notes.push(shooter
      ? `gun: holstered ${gun.PLACE_TEXT[shooter.place]} (${held} animations), and drawn while Z is held${shooter.swap ? `, when what the ${shooter.holster.prop!.side === 'R' ? 'right' : 'left'} hand holds (game bone ${shooter.swap.bone}) goes into the holster in its place` : ''}`
      : grip
        ? `holster: ${base.label}'s baton rides on the back outside power mode (${held} animations); power-on draws it with the ${handName(grip)} hand and power-off puts it back`
        : `holster: ${base.label}'s baton rides on the back outside power mode (${held} animations); power-on draws it and power-off puts it back; the baton throw's catch ends in the power-stand grip`)
  }
  if (sizedGrip && (!onBack || shooter)) {
    const held = rework((m) => {
      const r = gripRole(m.state, holster.role(m.state))
      return r === null || r === 'free' ? r : 'drawn'
    }, (role, anim, rec) => twinned(sizedGrip, role, role === 'free' ? holster.free(rec, sizedGrip.bone) : gripped(sizedGrip, anim, rec)))
    notes.push(`grip: ${base.label}'s baton stays where it is modeled in the ${handName(grip!)} hand (${held} animations)`)
  }
  if (grip && thrownHeld) notes.push(`grip: ${thrownHeld} throw animation${thrownHeld === 1 ? '' : 's'} throw the baton from the ${handName(grip)} hand and catch it there`)
  if (fxEvents) {
    const borrowed = new Set(Object.keys(moves).flatMap((id) => MOVE_IDS.get(id)?.states.map((st) => st.toLowerCase()) ?? []))
    let changed = 0
    for (const m of resolved(src, own, holds(bundles)).values()) {
      if (VICTIM.test(m.state)) continue
      const found = SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
        const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === m.anim.toLowerCase())
        return rec ? [[slot, rec]] : []
      })
      const out = found.map(([, rec]) => fxEvents(m.state, rec, borrowed.has(m.state.toLowerCase())))
      if (!out.some((r, i) => r !== found[i][1])) continue
      const named = ownName(out[0])
      found.forEach(([slot], i) => {
        const into = bundles.get(slot)!
        if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...out[i], name: named })
      })
      own.set({ ...m, anim: named })
      displaced.add(m.anim.toLowerCase())
      changed++
    }
    notes.push(`aura: the effect set's events in ${changed} moves`)
  }
  // after the effect set's pass, which would rewrite their picks and markers
  if (grenade) notes.push(...grenadeMoves(src, own, bundles, displaced, grenade))
  if (shot) notes.push(...shotMoves(src, own, bundles, displaced, shot))
  // the base's records the moves replaced, unless another state still plays them
  const used = new Set([...resolved(src, own, () => true).values()].map((m) => m.anim.toLowerCase()))
  for (const l of own.lines) if (l.motion) used.add(l.motion.anim.toLowerCase())
  for (const [slot, recs] of bundles) bundles.set(slot, recs.filter((r) => !displaced.has(r.name.toLowerCase()) || used.has(r.name.toLowerCase())))
  if (size !== 1) {
    // the base's records keep their names until here, and get their own now so a match against the base keeps both
    const names = new Map<string, string>()
    for (const recs of bundles.values()) for (const r of recs) if (sized.has(r.name.toLowerCase()) && !names.has(r.name.toLowerCase())) names.set(r.name.toLowerCase(), ownName(r))
    for (const [slot, recs] of bundles) bundles.set(slot, recs.map((r) => ({ ...r, name: names.get(r.name.toLowerCase()) ?? r.name })))
    const listed = own.motions()
    const inherited = [...resolved(src, own, () => true)].filter(([k]) => !listed.has(k)).map(([, m]) => m)
    for (const [old, next] of names) own.rename(old, next)
    scaleMotionSet(own, size)
    for (const m of inherited) {
      const next = names.get(m.anim.toLowerCase())
      if (next) own.set({ state: m.state, anim: next, opts: strides(m.opts, size) })
    }
  }
  const files = new Map<string, Uint8Array>([[`Motions/${motionSetName(internal)}`, own.build()]])
  let after = 0
  for (const [slot, recs] of bundles) {
    const data = ngbtool.build(recs)
    after += data.length
    files.set(`Bundles/${name}${slot}.ngb`, data)
  }
  if (Object.keys(moves).length || picks.length || idle.length || size !== 1 || carried) notes.push(`${size !== 1 ? 'size' : 'moves'}: animations ${Math.round(after / 1024)} KB (${base.label}'s ${Math.round(before / 1024)} KB)`)
  return { motionSet: motionSetName(internal), files, notes, model: models[0] }
}

export interface GrenadeMoves {
  moves: string[]
  shots: Record<string, number> // seconds
  quiet: number | null // a launch-effect index that draws nothing
}

function grenadeMoves(src: GameSource, own: nmstool.MotionSet, bundles: Map<string, ngbtool.Record[]>, displaced: Set<string>, g: GrenadeMoves): string[] {
  const notes: string[] = []
  for (const id of g.moves) {
    const move = MOVE_IDS.get(id)
    if (!move) throw new LabError(`there is no move ${id}`)
    const now = resolved(src, own, holds(bundles))
    const states = move.states.filter((st) => holster.role(st) !== null).flatMap((st) => {
      const m = now.get(st.toLowerCase())
      return m ? [m] : []
    })
    const recsOf = (anim: string) => SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
      const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === anim.toLowerCase())
      return rec ? [[slot, rec]] : []
    })
    const firing = states.filter((m) => recsOf(m.anim)[0]?.[1].events.some(([, t]) => t === projectiles.FIRE))
    const throwing = firing.length ? firing : states.slice(0, 1)
    if (!throwing.length) throw new LabError(`${move.label} has no animation of the character's own to throw the grenade from`)
    const done = new Map<string, string>()
    const at: string[] = []
    for (const m of throwing) {
      const anim = m.anim.toLowerCase()
      if (!done.has(anim)) {
        const found = recsOf(anim)
        if (!found.length) throw new LabError(`${move.label} (${m.anim}) has no animation to throw the grenade from`)
        const fps = motionFps(m.opts), shot = g.shots[id]
        const frame = grenademod.launchFrame(found[0][1], shot === undefined ? null : shot * fps, reach.HIT_ON)
        const out = found.map(([, rec]) => grenademod.throwRecord(rec, Math.min(frame, rec.length), g.quiet))
        const named = ownName(out[0])
        found.forEach(([slot], i) => {
          const into = bundles.get(slot)!
          if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...out[i], name: named })
        })
        done.set(anim, named)
        displaced.add(anim)
        at.push(`${formatG(Math.round((frame / fps) * 100) / 100)} s`)
      }
      own.set({ ...m, anim: done.get(anim)! })
    }
    notes.push(`grenade: ${move.label} throws it at ${at.join(' and ')}`)
  }
  return notes
}

export interface ShotMoves {
  moves: Record<string, number | null> // seconds, or null for shotmod.shotFrame's default
  launch: number | null // launch-effect index the shot plays, or null for the move's own
}

// The move's own launching states, else the move's own state and its body-class twins.
function shotMoves(src: GameSource, own: nmstool.MotionSet, bundles: Map<string, ngbtool.Record[]>, displaced: Set<string>, g: ShotMoves): string[] {
  const notes: string[] = []
  for (const [id, seconds] of Object.entries(g.moves)) {
    const move = MOVE_IDS.get(id)
    if (!move) throw new LabError(`there is no move ${id}`)
    const now = resolved(src, own, holds(bundles))
    const states = move.states.filter((st) => holster.role(st) !== null).flatMap((st) => {
      const m = now.get(st.toLowerCase())
      return m ? [m] : []
    })
    const recsOf = (anim: string) => SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
      const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === anim.toLowerCase())
      return rec ? [[slot, rec]] : []
    })
    const firing = states.filter((m) => recsOf(m.anim)[0]?.[1].events.some(([, t]) => t === projectiles.FIRE))
    const twins = [id, `${id}Female`, `${id}Brute`].map((s) => s.toLowerCase())
    const shooting = firing.length ? firing : states.filter((m) => twins.includes(m.state.toLowerCase()))
    if (!shooting.length) throw new LabError(`${move.label} has no animation of the character's own to fire the shot from`)
    const done = new Map<string, string>()
    const at: string[] = []
    for (const m of shooting) {
      const anim = m.anim.toLowerCase()
      if (!done.has(anim)) {
        const found = recsOf(anim)
        if (!found.length) throw new LabError(`${move.label} (${m.anim}) has no animation to fire the shot from`)
        const fps = motionFps(m.opts)
        const frame = shotmod.shotFrame(found[0][1], seconds === null ? null : seconds * fps, fps)
        const out = found.map(([, rec]) => shotmod.shotRecord(rec, frame, g.launch))
        const named = ownName(out[0])
        found.forEach(([slot], i) => {
          const into = bundles.get(slot)!
          if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...out[i], name: named })
        })
        done.set(anim, named)
        displaced.add(anim)
        at.push(`${formatG(Math.round((frame / fps) * 100) / 100)} s`)
      }
      own.set({ ...m, anim: done.get(anim)! })
    }
    notes.push(`shot: ${move.label} fires it at ${[...new Set(at)].join(' and ')}`)
  }
  return notes
}

// Attacks that `launches` returns null for no longer launch anything.
function launchMoves(src: GameSource, own: nmstool.MotionSet, bundles: Map<string, ngbtool.Record[]>, displaced: Set<string>,
  launches: (state: string) => string | null, toThrow: (rec: ngbtool.Record, how: string) => ngbtool.Record, endPause = true): { launched: nmstool.Motion[]; stopped: number } {
  const groups = new Map<string, [string | null, string, nmstool.Motion[]]>()
  for (const m of resolved(src, own, holds(bundles)).values()) {
    const category = MOVE_IDS.get(MOVE_OF.get(m.state.toLowerCase()) ?? '')?.category
    if (!category || category === 'Carrying and weapons') continue
    const how = launches(m.state.toLowerCase())
    const key = `${how} ${m.anim.toLowerCase()}`
    if (!groups.has(key)) groups.set(key, [how, m.anim.toLowerCase(), []])
    groups.get(key)![2].push(m)
  }
  let stopped = 0
  const launched: nmstool.Motion[] = []
  for (const [how, anim, states] of groups.values()) {
    const found = SLOTS.flatMap((slot): [string, ngbtool.Record][] => {
      const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === anim)
      return rec ? [[slot, rec]] : []
    })
    if (!found.length) continue
    if (how !== null && !found[0][1].events.some(([, t]) => t === projectiles.FIRE)) continue
    const out = found.map(([, rec]) => (how !== null ? toThrow(rec, how) : shieldmod.noLaunch(rec)))
    if (!out.some((r, i) => r !== found[i][1])) continue
    const named = ownName(out[0])
    found.forEach(([slot], i) => {
      const into = bundles.get(slot)!
      if (!into.some((r) => r.name.toLowerCase() === named.toLowerCase())) into.push({ ...out[i], name: named })
    })
    for (const m of states) own.set({ ...m, anim: named, ...(how !== null && !endPause && { opts: m.opts.filter((o) => o.toLowerCase() !== 'endpause') }) })
    displaced.add(anim)
    if (how !== null) launched.push({ ...states[0], anim: named })
    else stopped++
  }
  return { launched, stopped }
}

// Imported clips play to the end, and the base's are cut short after the release.
function ricochetMoves(src: GameSource, own: nmstool.MotionSet, bundles: Map<string, ngbtool.Record[]>, displaced: Set<string>, air: boolean,
  imported: (id: string) => boolean): { anims: Set<string>; note: string } {
  const throws = new Map([...basemoves.THROW_MOVES, ...(air ? [basemoves.AIR_STATE] : [])].map((id) => [id.toLowerCase(), imported(id) ? 'whole' : 'cut']))
  const { launched, stopped } = launchMoves(src, own, bundles, displaced, (state) => throws.get(state) ?? null, (rec, how) => ricochetmod.throwRecord(rec, how === 'cut'), false)
  if (!launched.length) throw new LabError('the baton ricochet needs a baton throw that launches (event 0x04), and none of them does')
  return {
    anims: new Set(launched.map((m) => m.anim.toLowerCase())),
    note: `baton ricochet: ${launched.length} throw animation${launched.length === 1 ? '' : 's'} launch the baton, and other moves can start ${ricochetmod.FREE} frames after the release${stopped ? `; ${stopped} other animation${stopped === 1 ? '' : 's'} no longer launch anything` : ''}`,
  }
}

// Ranged attack records launch the shield and other attacks don't.
function shieldMoves(src: GameSource, own: nmstool.MotionSet, bundles: Map<string, ngbtool.Record[]>, displaced: Set<string>): string {
  const { launched: throwers, stopped } = launchMoves(src, own, bundles, displaced, (state) => (shieldmod.STATES.includes(state) ? 'throw' : null), (rec) => shieldmod.throwRecord(rec))
  const launched = throwers.length, thrower = throwers[0]
  if (!thrower) throw new LabError('the shield throw needs a ranged attack that launches (event 0x04), and this one does not')
  const added = !resolved(src, own, holds(bundles)).has(shieldmod.ADDED.toLowerCase())
  // The ranged state never stops its clip, so a held last frame would block the energy recharge
  if (added) own.set({ state: shieldmod.ADDED, anim: thrower.anim, opts: thrower.opts.filter((o) => o.toLowerCase() !== 'endpause') })
  const far = resolved(src, own, holds(bundles)).get(shieldmod.FAR)
  if (far && far.anim.toLowerCase() !== thrower.anim.toLowerCase()) {
    displaced.add(far.anim.toLowerCase())
    own.set({ ...far, anim: thrower.anim })
  }
  return `shield throw: Super + Attack at range (super attack far) and the super ranged attack throw the shield with the ranged attack's animation (${launched} animation${launched === 1 ? '' : 's'}${added ? '; the super ranged attack added' : ''})${stopped ? `; ${stopped} other animation${stopped === 1 ? '' : 's'} no longer launch it` : ''}`
}

export interface Played {
  state: string
  slot: string
  opts: string[]
  rec: ngbtool.Record
}

// Victim states are left out: they play on the opponent's skeleton.
export function played(src: GameSource, mf: MotionFiles, internal: string, move: Move): Played[] {
  const bundles = new Map<string, ngbtool.Record[]>()
  for (const slot of SLOTS) {
    const data = mf.files.get(`Bundles/${internal.toLowerCase()}${slot}.ngb`)
    if (data) bundles.set(slot, ngbtool.parse(data))
  }
  const now = resolved(src, nmstool.parse(mf.files.get(`Motions/${mf.motionSet}`)!), holds(bundles))
  return move.states.filter((s) => !VICTIM.test(s)).flatMap((state) => {
    const m = now.get(state.toLowerCase())
    if (!m) return []
    const out: Played[] = []
    for (const slot of SLOTS) {
      const rec = bundles.get(slot)?.find((r) => r.name.toLowerCase() === m.anim.toLowerCase())
      if (rec && !out.some((p) => ngbtool.sameMotion(p.rec, rec))) out.push({ state: m.state, slot, opts: m.opts, rec })
    }
    return out
  })
}

export function motionFps(opts: string[]): number {
  const i = opts.findIndex((o) => o.toLowerCase() === 'fps')
  const v = i >= 0 ? Number(opts[i + 1]) : NaN
  return v > 0 ? v : 30
}