// .imperfect files (docs/FORMAT.md): a character as a recipe plus the author's own assets.
import { sha256 } from '@noble/hashes/sha2.js'
import { readDsp } from '../audio/dspadpcm'
import { toHex, utf8 } from '../bytes'
import { LabError } from '../errors'
import { formatG } from '../format'
import { decodeImage } from '../image/decode'
import { encodePng, pngSize } from '../image/png'
import type { RgbaImage } from '../image/rgba'
import { BATON, LEFT_BATON, THROW_MOVES } from '../build/basemoves'
import { BATON_MOVES, defaultDrawn } from '../build/holster'
import { type DamageKey, KEYS as DAMAGE_KEYS } from '../build/damage'
import { COSTS, type EnergyKey, FALLBACK, RECHARGE, type RechargeKey } from '../build/energy'
import { BULLETS as GUN_BULLETS, COOLDOWN as GUN_COOLDOWN, DAMAGE as GUN_DAMAGE, PELLETS as GUN_PELLETS, RELOAD_MAX as GUN_RELOAD_MAX, SPREAD as GUN_SPREAD, DEFAULT_BULLETS, DEFAULT_DAMAGE, DEFAULT_ENERGY, ENERGY as GUN_ENERGY, FLASH_FULL as GUN_FLASH_FULL, PLACES as GUN_PLACES, type Place as GunPlace, type Sound as GunSound } from '../build/gun'
import { animatable, GLIDE, LOW_ENERGY_STUN, MOVE_IDS, RANGE_GRAB, RANGE_GRAB_FLY, RANGED, RECOVER, SHOT_STATES, UNPLAYED, WALL_CLIMB, WALL_JUMPS, WALL_RUN } from '../build/moves'
import { animGlb, type ClipInfo, clipList } from '../build/moveanim'
import { GRIPS_MAX as PROP_GRIPS_MAX, heldStates, MAX as PROPS_MAX, NO_MOTION, STATES_MAX as PROP_STATES_MAX } from '../build/props'
import { DAMAGE as SHOT_DAMAGE, DEFAULT_COLOR as DEFAULT_SHOT_COLOR, DEFAULT_DAMAGE as DEFAULT_SHOT_DAMAGE, DEFAULT_MOVES as DEFAULT_SHOT_MOVES, MOVES_MAX as SHOT_MOVES_MAX } from '../build/shot'
import { DAMAGE as GRENADE_DAMAGE, DEFAULT_DAMAGE as DEFAULT_GRENADE_DAMAGE, DEFAULT_EXPLOSION, DEFAULT_FUSE, DEFAULT_MOVES as DEFAULT_GRENADE_MOVES, EXPLOSIONS, FUSE as GRENADE_FUSE } from '../build/grenade'
import { DISTANCE, JUMP_DISTANCE, JUMPS, type Limb, LIMBS, PULLS } from '../build/reach'
import { envMap, type Finish, FINISH_STRENGTH } from '../build/shaders'
import { Z_SECONDS, Z_SIZE, Z_SLOW, Z_VISIBLE } from '../game/dol'
import { BASES } from '../game/roster'
import * as asftool from '../mnroi/asftool'
import { GLB, type Json } from '../mnroi/gltf'
import { megabytes } from '../format'
import { VERSION as APP_VERSION } from '../version'
import { listZip, readEntry, writeZip } from './zip'

const FORMAT = 'imperfect'
export const VERSION = 1
const GAME = 'GVLE69-0'
export const MAX_TOTAL = 128 << 20
export const SIZE_WARNING = 0.75 * MAX_TOTAL
const MAX_RATIO = 200
const MAX_MEMBERS = 256
export const MAX_IMAGE_SIDE = 4096
const STAT_RANGE = [1, 7]

export const UI_SLOTS = ['select_rest', 'select_ready', 'select_readyalt', 'load_wide', 'load_narrow', 'load_wide_alt',
  'load_narrow_alt', 'tile', 'tile_selected', 'hud', 'hud_rage', 'hud_alt', 'hud_alt_rage', 'banner']
export const MEMBER = new RegExp(`^(manifest\\.json|model/model\\.glb|textures/[A-Za-z0-9_-]{1,48}\\.png|ui/(${UI_SLOTS.join('|')})\\.png|cutscenes/[A-Za-z0-9_-]{1,48}\\.(asf|glb)|sounds/[A-Za-z0-9_-]{1,48}\\.dsp|animations/[A-Za-z0-9_-]{1,48}\\.glb)$`)
const SOUND_FILE = /^sounds\/[A-Za-z0-9_-]{1,48}\.dsp$/
const VOICE = /^(FE_SFX_[A-Z0-9_]{1,33}|sounds\/[A-Za-z0-9_-]{1,48}\.dsp)$/
const GAME_SOUND = /^[a-z]+:\d{1,3}$/
export const MAX_SOUND_SECONDS = 30
export const MAX_VOICE_SECONDS = 10
const INTERNAL = /^[A-Za-z][A-Za-z0-9]{0,9}$/
const DISPLAY = /^[A-Z0-9 .'&!-]{1,16}$/
const SUFFIX = /^(_[A-Za-z0-9]{1,7})?$/
const COLOR = /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/
export const AURA_MODES = ['base', 'swap', 'tint']
export const AURA_TINTS = ['all', 'power']
export const AURA_SETS = ['base', 'doom']
export const POWER_AURA = 'power_aura'
export const FLAME_PARTS = ['head', 'chest', 'r_hand', 'l_hand', 'r_foot', 'l_foot']
export const FLAME_SIZE: [number, number] = [0.5, 2.0]
export const TRAIL_PARTS = ['arms', 'legs', 'body', 'head']
export const TRAIL_LENGTH: [number, number] = [0.05, 0.5]
export const EYE_SIZE: [number, number] = [0.25, 3.0]
export const EYE_X: [number, number] = [0, 0.3]
export const EYE_YZ: [number, number] = [-0.3, 0.3]
export const SIZE: [number, number] = [0.1, 3.0]
export const LIFT = ['light', 'medium', 'heavy']
// m/s; a sink of 1 or less plays FlyIdle, not FlyDown (fn_800D3398)
export const GLIDE_SINK: [number, number] = [1.5, 10]
export const GLIDE_SPEED: [number, number] = [3, 25]
export const GLIDE_SINK_DEFAULT = 2
export const GAMEPLAY: Record<string, [number, number, boolean]> = {
  damage_taken: [0.1, 3.0, false], health: [10, 1000, true], health_regen: [0, 100, false], run_speed: [1.0, 30.0, false], glide_sink: [GLIDE_SINK[0], GLIDE_SINK[1], false],
  glide_speed: [GLIDE_SPEED[0], GLIDE_SPEED[1], false],
  sprint_speed: [1.0, 40.0, false], rage_per_super: [0.0, 100.0, false], rage_duration: [1000, 120000, true],
  super_throw_range: [1.0, 20.0, false], wall_dive_range: [1.0, 40.0, false], pickup_range: [1.0, 30.0, false],
  attack_damage_1: [1, 1000, false], attack_damage_2: [1, 1000, false], attack_damage_3: [1, 1000, false],
  attack_damage_4: [1, 1000, false], attack_damage_5: [1, 1000, false], attack_damage_throw: [1, 1000, false],
  ...Object.fromEntries(COSTS.map((c): [string, [number, number, boolean]] => [c.key, [FALLBACK.includes(c.key) ? 0.1 : 0, 100, false]])),
  ...Object.fromEntries(RECHARGE.map((r): [string, [number, number, boolean]] => [r.key, [0, 100, false]])),
}
export const BASE_MOVES: Record<string, (keyof BaseMoves)[]> = { daredevil: ['throw_reach', 'throw_cable', 'holster', 'no_throw', 'air_throw', 'air_throw_reach', 'grip', 'shield_throw', 'throw_return', 'ricochet'] }
export const NO_THROW = ['in_hand', 'attack_far'] as const
export type NoThrow = (typeof NO_THROW)[number]
export type WallKey = 'wall_climb' | 'wall_run'
export interface Wall {
  key: WallKey
  label: string
  does: string
  states: string[]
  bases: string[]
}
// bases: those with the ability's bit (patch.ts, WALL_BITS)
export const WALL: Wall[] = [
  { key: 'wall_climb', label: 'wall climbing', does: 'climbs walls', states: WALL_CLIMB, bases: ['spiderman', 'wolverine', 'elektra', 'aftershock', 'venom', 'defcon'] },
  { key: 'wall_run', label: 'wall running', does: 'runs on walls', states: WALL_RUN, bases: ['wolverine', 'elektra', 'aftershock', 'daredevil', 'biohazard'] },
]
export const FLYERS = ['johnnyohm', 'storm', 'heatwave', 'humantorch', 'ironman', 'magneto', 'roekel']
export const STUN_BASES = ['megalith']
// bases with the ranged pickup (ability 0x2000)
export const PICKUP_BASES = ['spiderman', 'venom', 'magneto', 'biohazard']
export const CHAINED_DODGE_BASES = ['elektra', 'spiderman', 'daredevil']
export const baseMovesOf = (base: string): (keyof BaseMoves)[] => [...(BASE_MOVES[base] ?? []), ...(PICKUP_BASES.includes(base) ? [] : ['range_grab' as const])]
export const rangeGrabs = (c: Character): boolean => Boolean(c.baseMoves.range_grab) || (PICKUP_BASES.includes(c.base) && c.gameplay.range_grab !== false)
export const THROW_REACH: [number, number] = [8, 35]
export const HOLSTER_POSITION: [number, number] = [-0.6, 0.6]
export const HOLSTER_ROTATION: [number, number] = [-180, 180]
export const defaultHolster = (): Holster => ({ position: [0, -0.17, 0.05], rotation: [90, 0, 0] })
export const GRIP_HANDS = ['right', 'left'] as const
export type GripHand = (typeof GRIP_HANDS)[number]
export const SHIELD_RETURNS = ['physics', 'fly_back'] as const
export type ShieldReturn = (typeof SHIELD_RETURNS)[number]
export interface ShieldThrow {
  return: ShieldReturn
}

export const RICOCHET_BOUNCES: [number, number] = [1, 10]
export const RICOCHET_DAMAGE: [number, number] = [1, 1000]
export const RICOCHET_RETURN: [number, number] = [0, 30]
export const RICOCHET_TRAIL = '#D7E1FF'
export interface RicochetTrail {
  color: string
  alt_color: string
}
export interface Ricochet {
  min_bounces: number
  max_bounces: number
  knockback: boolean
  repeat_hits: boolean
  debris: boolean // bounces off the loose pieces of broken objects
  return_time: number // seconds until a dropped or lost baton is back in the hand
  damage?: number // left out: the baton throw's
  trail?: RicochetTrail // left out: a white streak and a blue glow
}
export const defaultRicochet = (): Ricochet => ({ min_bounces: 1, max_bounces: 3, knockback: true, repeat_hits: true, debris: true, return_time: 5 })
export const defaultGrip = (hand: GripHand): Grip => ({ hand, position: [0, 0, 0], rotation: [0, 0, 0] })
export { GUN_BULLETS, GUN_DAMAGE, GUN_ENERGY, GUN_PLACES, type GunPlace }
export const GUN_SIDES = ['right', 'left'] as const
export type GunSide = (typeof GUN_SIDES)[number]
// The gun's game bone per base, right and left (gun.ts, bone).
const GUN_BONES: Record<string, [number, number]> = {
  daredevil: [88, 59], paradox: [81, 81], elektra: [81, 81], storm: [81, 81], aftershock: [89, 89], heatwave: [81, 81], defcon: [97, 97],
  thing: [66, 66], venom: [88, 88], megalith: [90, 90], roekel: [84, 84],
}
export interface HeldProp {
  bone: number
  hand: GunSide
  anchor: string // a PROJECTILE_BONES role
  holster: { position: [number, number, number]; rotation: [number, number, number] }
  moves: Record<string, PropGrip | null>
}
// A move's own hold on a prop; `hand` is left out when it is the prop's own
export interface PropGrip {
  position: [number, number, number]
  rotation: [number, number, number]
  hand?: GunSide
}
export { PROPS_MAX, PROP_STATES_MAX, PROP_GRIPS_MAX }
export interface Grenade {
  bone: number
  moves: string[]
  fuse: number // ms
  explosion: string // an EXPLOSIONS key
  damage: number
}
export { EXPLOSIONS as GRENADE_EXPLOSIONS, GRENADE_DAMAGE, GRENADE_FUSE }
export const defaultGrenade = (bone: number): Grenade => ({ bone, moves: [...DEFAULT_GRENADE_MOVES], fuse: DEFAULT_FUSE, explosion: DEFAULT_EXPLOSION, damage: DEFAULT_GRENADE_DAMAGE })
// As dol.ts GRENADE_THROWS
export const GRENADE_THROWS = 8
// A projectile fired from a prop's muzzle in the moves named, at seconds into each or null for the default time.
export interface PropShot {
  prop: number // a props entry's bone
  projectile: string // a PROJECTILE_BASES key
  color: string
  alt_color: string
  moves: Record<string, number | null>
  damage: number
  pierce: boolean // its hits take health, not the shield
}
export { SHOT_DAMAGE, SHOT_MOVES_MAX }
export const defaultPropShot = (prop: number): PropShot => ({ prop, projectile: 'gun', color: DEFAULT_SHOT_COLOR, alt_color: DEFAULT_SHOT_COLOR,
  moves: Object.fromEntries(DEFAULT_SHOT_MOVES.map((id) => [id, null])), damage: DEFAULT_SHOT_DAMAGE, pierce: false })
export const defaultHeldProp = (bone: number): HeldProp => ({ bone, hand: 'right', anchor: 'chest', holster: { position: [0, -0.2, 0.05], rotation: [0, 0, 0] }, moves: {} })
export const gunBone = (base: string, side: GunSide): number => (GUN_BONES[base] ?? [39, 59])[side === 'right' ? 0 : 1]
// The swap's game bone per base, right and left (gun.ts, swapBone).
const SWAP_BONES: Record<string, [number, number]> = {
  thing: [67, 67], paradox: [82, 82], elektra: [82, 82], daredevil: [89, 88], storm: [82, 82], aftershock: [90, 90], venom: [89, 89],
  heatwave: [82, 82], humantorch: [88, 88], megalith: [91, 91], magneto: [88, 88], biohazard: [88, 88], defcon: [98, 98], roekel: [85, 85],
}
export const swapBone = (base: string, side: GunSide): number => (SWAP_BONES[base] ?? [72, 72])[side === 'right' ? 0 : 1]
export const gunHip = (side: GunSide): GunPlace => (side === 'right' ? 'hip_right' : 'hip_left')
export const mirrorPlace = (place: GunPlace): GunPlace => ({ hip_right: 'hip_left', hip_left: 'hip_right', back_left: 'back_right', back_right: 'back_left' } as const)[place]
// Barrel down at a hip; flat across the back, grip over the named shoulder.
export function gunHolster(side: GunSide, place: GunPlace = gunHip(side)): Gun['holster'] {
  const s = side === 'right' ? 1 : -1
  if (place === 'hip_right' || place === 'hip_left') return { place, position: [place === 'hip_right' ? 0.1 : -0.1, 0, -0.18], rotation: [0, 90 * s, 0] }
  const flip = (place === 'back_left') === (side === 'left') ? 180 : 0
  return { place, position: [place === 'back_right' ? 0.05 : -0.05, -0.2, 0.05], rotation: [-90, 45 * s, flip] }
}
export const defaultGun = (side: GunSide = 'right'): Gun => ({ side, damage: DEFAULT_DAMAGE, energy: DEFAULT_ENERGY, bullets: DEFAULT_BULLETS, automatic: false, holster: gunHolster(side), flash: true })
export const gunOf = (c: Pick<Character, 'zButton'>): Gun | null => c.zButton?.gun ?? null
export const POSES = ['rest', 'ready', 'readyalt'] as const
export const CUTSCENE_KINDS = ['intro', 'victory', 'finisher'] as const
export type CutsceneKind = (typeof CUTSCENE_KINDS)[number]
const CUTSCENE_SLOT = /^(intro|victory|finisher)_[1-9]$/
const AUDIO_MEMBER = /^cutscenes\/[A-Za-z0-9_-]{1,48}\.asf$/
const ANIMATION_MEMBER = /^cutscenes\/[A-Za-z0-9_-]{1,48}\.glb$/
export const MAX_AUDIO_SECONDS = 60
export type Pose = (typeof POSES)[number]

export interface Material {
  gltfMaterial: number
  name: string
  include: boolean
  suffix: string
  size: [number, number]
  twoSided: boolean
  texture: string | null
  alt: string
  bind: number | null
  damage: Record<ZCostume, string[]>
  finish: Finish | null
  cel: boolean
}

// `amount` (0-1) is how much is in shadow.
export interface Cel {
  shadow: string
  alt_shadow: string
  rim: string
  alt_rim: string
  amount: number
}

// A material's damage entries are 'prev', 'hue:<degrees>' or a textures/ member.
export interface DamageStage {
  enabled: boolean
  health: number
}
export const DAMAGE_STAGES = 3
export const DAMAGE_HEALTH: [number, number] = [1, 99]
const STAGE_HEALTH = [75, 50, 25]
export const defaultDamageStages = (): DamageStage[] => STAGE_HEALTH.map((health) => ({ enabled: false, health }))
export const noDamage = (): Record<ZCostume, string[]> => ({ normal: ['prev', 'prev', 'prev'], alt: ['prev', 'prev', 'prev'] })
export const damages = (m: Material) => Z_COSTUMES.some((k) => m.damage[k].some((v) => v !== 'prev'))
export const damageMember = (v: string) => v !== 'prev' && !v.startsWith('hue:')
export const damageUpload = (gltfMaterial: number, stage: number, costume: ZCostume) => `textures/mat${gltfMaterial}_d${stage + 1}${costume === 'alt' ? '_alt' : ''}.png`
export function clothUpload(files: Map<string, Uint8Array>): string {
  for (let k = 1; ; k++) if (!files.has(`textures/cloth${k}.png`)) return `textures/cloth${k}.png`
}

export function damageStages(c: Pick<Character, 'damageStages' | 'materials'>): [number, number][] {
  return c.damageStages.flatMap((s, k): [number, number][] =>
    s.enabled && c.materials.some((m) => m.include && Z_COSTUMES.some((co) => m.damage[co][k] !== 'prev')) ? [[k, s.health / 100]] : [])
}

export interface Placement {
  scale: number
  anchor: [number, number]
  glow: string | null
}

export interface Credit {
  what: string
  by: string
  license: string
  url: string
}

export type Gameplay = Partial<Record<'damage_taken' | 'health' | 'health_regen' | 'run_speed' | 'sprint_speed' | 'rage_per_super' | 'rage_duration' | 'super_throw_range' | 'wall_dive_range' | 'pickup_range' | 'glide_sink' | 'glide_speed' | DamageKey | 'attack_damage_throw' | EnergyKey | RechargeKey, number>> & {
  lift?: string
  wire_swing?: boolean
  flight?: boolean
  low_energy_stun?: boolean
  range_grab?: boolean
  wall_climb?: boolean
  wall_run?: boolean
  wall_run_up?: boolean
  chained_dodge?: boolean
  glide?: boolean
}

export interface Holster {
  position: [number, number, number]
  rotation: [number, number, number]
  drawn?: Record<string, boolean>
}

export interface Grip {
  hand: GripHand
  position: [number, number, number]
  rotation: [number, number, number]
}

export interface Gun {
  side: GunSide
  damage: number
  energy: number
  bullets: number
  automatic: boolean
  holster: { place: GunPlace; position: [number, number, number]; rotation: [number, number, number] }
  swap?: { position: [number, number, number]; rotation: [number, number, number] }
  sound?: GunSound
  burst?: GunBurst
  flash?: GunFlash
  cutscenes?: true
}

export type GunFlash = true | { color: string; alt_color: string }

export interface GunBurst {
  pellets: number
  spread: number
  cooldown: number
  reload?: { file: string; clip: string }
}

export interface BaseMoves {
  throw_reach?: number
  throw_cable?: boolean
  range_grab?: boolean
  holster?: Holster
  no_throw?: NoThrow
  air_throw?: boolean
  air_throw_reach?: number
  grip?: Grip
  throw_return?: boolean
  shield_throw?: ShieldThrow
  ricochet?: Ricochet
}

export interface Flames {
  parts: string[]
  body: boolean
  color: string | null
  alt_color: string | null
  size: number
  base_effect: boolean
}

export interface Trails {
  parts: string[]
  color: string
  alt_color: string
  length: number
}

export interface Eyes {
  on: boolean
  color: string
  alt_color: string
  size: number
  position: [number, number, number]
}

// Another base's shot in place of every shot the character's moves launch (build/projectiles.ts).
export const PROJECTILE_BASES = ['thing', 'elektra', 'johnnyohm', 'spiderman', 'storm', 'venom', 'heatwave', 'humantorch', 'ironman', 'megalith', 'magneto', 'biohazard', 'defcon', 'roekel', 'gun'] as const
export const PROJECTILE_FROM = ['own', 'bone'] as const
export type ProjectileFrom = (typeof PROJECTILE_FROM)[number]
export const PROJECTILE_BONES = [
  'pelvis', 'spine', 'chest', 'neck', 'head',
  ...['R', 'L'].flatMap((side) => ['clavicle', 'upper_arm', 'upper_twist', 'forearm', 'forearm_twist', 'hand', 'thigh', 'calf', 'foot', 'toe'].map((b) => `${side}.${b}`)),
]
export const PROJECTILE_POSITION: [number, number] = [-1, 1]

// Cloth (build/cloth.ts): a panel hangs from each pair of neighboring points.
export const CLOTH_PRESETS = ['hair', 'tendrils', 'cape', 'tail'] as const
export type ClothPreset = (typeof CLOTH_PRESETS)[number]
export const CLOTH_MAX_PIECES = 6, CLOTH_MAX_POINTS = 12
export const CLOTH_POSITION: [number, number] = [-1, 1]
export const CLOTH_LENGTH: [number, number] = [0.05, 6]
export const CLOTH_WIDTH: [number, number] = [0, 2]
export const CLOTH_ROWS: [number, number] = [2, 12]
export const CLOTH_COLUMNS: [number, number] = [2, 8]
export const CLOTH_MASS: [number, number] = [0.001, 20]
export const CLOTH_DRAG: [number, number] = [0, 10]
export const CLOTH_GRAVITY: [number, number] = [-50, 50]
export const CLOTH_TURBULENCE: [number, number] = [0, 50]
export const CLOTH_RADIUS: [number, number] = [0, 2]
export interface ClothPoint {
  bone: string | number
  offset: [number, number, number]
}
export interface ClothPiece {
  preset: ClothPreset
  points: ClothPoint[]
  closed: boolean
  length: number
  width: number // the strip's width at the bottom
  rows: number
  columns: number
  mass: number
  drag: number
  gravity: number
  turbulence: number
  radius: number
  cutscenes: boolean // false = hidden during cutscenes
  enhanced: boolean // hangs evenly and shows from both sides
  texture: string | null // a textures/ member; null is the game's hair texture
  color: string
  alt_color: string
}
export interface Cloth {
  pieces: ClothPiece[]
}

const clothAt = (bone: string, x: number, y: number, z: number): ClothPoint => ({ bone, offset: [x, y, z] })
// Elektra's hair and Paradox's tendril points, from their models' markers 45 and 26.
const CLOTH_POINTS: Record<ClothPreset, [ClothPoint[], boolean]> = {
  hair: [[clothAt('head', -0.001, -0.065, 0.207), clothAt('head', -0.045, -0.086, 0.164), clothAt('head', 0.049, -0.087, 0.167), clothAt('head', 0, -0.11, 0.108),
    clothAt('head', -0.051, -0.099, 0.115), clothAt('head', 0.05, -0.099, 0.116), clothAt('head', -0.082, -0.075, 0.053), clothAt('head', 0, -0.112, 0.041),
    clothAt('head', 0.089, -0.067, 0.058)], false],
  tendrils: [[clothAt('L.clavicle', -0.032, -0.154, -0.018), clothAt('chest', 0, -0.105, 0.127), clothAt('R.clavicle', 0.032, -0.154, -0.013)], true],
  cape: [[clothAt('R.clavicle', 0.17, -0.15, -0.02), clothAt('L.clavicle', -0.17, -0.15, -0.02)], false],
  // a thin three-sided tube, so it shows from every side
  tail: [[clothAt('pelvis', 0.035, -0.13, -0.05), clothAt('pelvis', -0.035, -0.13, -0.05), clothAt('pelvis', 0, -0.19, -0.05)], true],
}
// cape and tail start from hair (elektraHair0) and tendrils (winkFireB)
const CLOTH_SETTINGS: Record<ClothPreset, Omit<ClothPiece, 'preset' | 'points' | 'closed' | 'texture' | 'color' | 'alt_color'>> = {
  hair: { length: 0.7, width: 0, rows: 6, columns: 2, mass: 5, drag: 0, gravity: 0, turbulence: 0, radius: 0.18, cutscenes: false, enhanced: false },
  tendrils: { length: 5, width: 0.01, rows: 6, columns: 2, mass: 0.01, drag: 1, gravity: 0, turbulence: 5, radius: 0, cutscenes: true, enhanced: false },
  cape: { length: 1.2, width: 0.5, rows: 8, columns: 5, mass: 5, drag: 0, gravity: 0, turbulence: 0, radius: 0.3, cutscenes: true, enhanced: true },
  tail: { length: 1, width: 0.07, rows: 8, columns: 2, mass: 0.05, drag: 1, gravity: 0, turbulence: 0, radius: 0, cutscenes: true, enhanced: false },
}
export const CLOTH_FLOATS: Record<ClothPreset, boolean> = { hair: false, tendrils: true, cape: false, tail: true }

export function clothPreset(preset: ClothPreset): ClothPiece {
  const [points, closed] = CLOTH_POINTS[preset]
  return { preset, points: structuredClone(points), closed, ...CLOTH_SETTINGS[preset], texture: null, color: '#000000', alt_color: '#000000' }
}

export function defaultCloth(): Cloth {
  return { pieces: [] }
}

export const clothLoops = (p: ClothPiece) => p.closed && p.points.length > 2

// Each panel's top edge, as point indexes.
export function clothPanels(p: ClothPiece): [number, number][] {
  const n = p.points.length
  const out: [number, number][] = []
  for (let i = 0; i + 1 < n; i++) out.push([i, i + 1])
  if (clothLoops(p)) out.push([n - 1, 0])
  return out
}
export const PROJECTILE_LEAD: Record<string, number> = { ironman: 0.5 }
export interface Projectile {
  on: boolean
  base: string
  color: string
  alt_color: string
  from: ProjectileFrom
  bone: string
  position: [number, number, number]
  remove: boolean
  melee: boolean
}

// Blade sheen (build/glint.ts): absent keeps the base's, a null hand has none.
export const GLINT_BASES = ['wolverine', 'elektra']
export const GLINT_HANDS = ['right', 'left'] as const
export type GlintHand = (typeof GLINT_HANDS)[number]
export const GLINT_POSITION: [number, number] = [-1, 1]
export interface GlintSpot {
  bone: string | number // a PROJECTILE_BONES role or a game node
  from: [number, number, number]
  to: [number, number, number]
}
export type Glint = Record<GlintHand, GlintSpot | null>
// Each base's own sheen from the right hand bone: its blade markers' mean, 3 to 5.
const GLINT_LINES: Record<string, [[number, number, number], [number, number, number]]> = {
  wolverine: [[0.02, 0.014, 0.006], [0.708, -0.005, -0.058]],
  elektra: [[0.115, -0.011, -0.375], [0.806, -0.088, -0.366]],
}
export function glintDefault(base: string, hand: GlintHand): GlintSpot {
  const [from, to] = GLINT_LINES[base] ?? GLINT_LINES.wolverine
  const side = (v: [number, number, number]): [number, number, number] => (hand === 'right' ? [...v] : [-v[0], v[1], v[2]])
  return { bone: hand === 'right' ? 'R.hand' : 'L.hand', from: side(from), to: side(to) }
}
export const glintOf = (c: Character): Glint | null => (GLINT_BASES.includes(c.base) && auraSet(c) === 'base' && c.aura.glint) || null

export const NO_SHOTS = ['wolverine', 'paradox', 'daredevil', 'aftershock']
export const givesShot = (c: Character): boolean => c.projectile.on && NO_SHOTS.includes(c.base)
const launches = (c: Character): boolean => {
  const fires = (id: string) => Boolean(MOVE_IDS.get(id)?.states.some((st) => SHOT_STATES.includes(st)))
  return Object.entries(c.moves).some(([id, from]) => !NO_SHOTS.includes(from) && fires(id)) || Object.entries(c.moveAnims).some(([id, a]) => a.shot !== undefined && fires(id))
}

export const MOVE_EFFECTS = ['theirs', 'none'] as const
export type MoveEffect = (typeof MOVE_EFFECTS)[number]
export interface MoveLines {
  color: string | null
  alt_color: string | null
}
// The color of the blood the character loses, per costume; 0% opacity is none.
export interface Blood {
  color: string
  alt_color: string
}
// A move played from a clip of an animation file in the project (manifest `move_anims`).
export interface MoveAnim {
  file: string
  clip: string
  states?: Record<string, string>
  timing?: 'clip'
  travel?: 'base'
  shot?: number
}
export const ANIM_FILE = /^animations\/[A-Za-z0-9_-]{1,48}\.glb$/
// How an animation file's clips are turned to face the model's front (manifest `move_anim_files`).
export interface MoveAnimFile {
  turn: number
}

// The project's animation files: member, name and clips.
export function animFiles(c: Pick<Character, 'files'>): [string, string, ClipInfo[]][] {
  return [...c.files].filter(([m]) => ANIM_FILE.test(m)).sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([m, data]) => [m, m.slice('animations/'.length, -'.glb'.length), clipList(data)])
}

export function usedClips(c: Pick<Character, 'moveAnims' | 'zButton'>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  const reload = gunOf(c)?.burst?.reload
  for (const p of [...Object.values(c.moveAnims), ...(reload ? [reload as MoveAnim] : [])]) {
    const clips = out.get(p.file) ?? new Set()
    for (const clip of [p.clip, ...Object.values(p.states ?? {})]) clips.add(clip)
    out.set(p.file, clips)
  }
  return out
}

export interface UnusedAnimations {
  files: string[]
  trim: Map<string, Set<string>>
  clips: number // in the files that stay
}

export function unusedAnimations(c: Pick<Character, 'files' | 'moveAnims' | 'zButton'>): UnusedAnimations {
  const used = usedClips(c)
  const out: UnusedAnimations = { files: [], trim: new Map(), clips: 0 }
  for (const [member, , clips] of animFiles(c)) {
    const keep = used.get(member)
    if (!keep) out.files.push(member)
    else if (clips.length > keep.size && [...keep].every((k) => clips.some((x) => x.name === k))) {
      out.trim.set(member, keep)
      out.clips += clips.length - keep.size
    }
  }
  return out
}

export function removeUnusedAnimations(c: Character): UnusedAnimations {
  const unused = unusedAnimations(c)
  const trimmed = [...unused.trim].map(([member, keep]): [string, Uint8Array] => [member, animGlb(c.files.get(member)!, keep)])
  for (const [member, data] of trimmed) c.files.set(member, data)
  for (const member of unused.files) {
    c.files.delete(member)
    delete c.moveAnimFiles[member]
  }
  return unused
}

// Unpacked, without the manifest.
export function projectSize(c: Pick<Character, 'files' | 'glb'>): number {
  let n = c.glb?.length ?? 0
  for (const data of c.files.values()) n += data.length
  return n
}

export interface MoveReach {
  distance?: number
  limbs?: Limb[]
  hold?: boolean
}

export const CUTSCENE_EFFECTS = ['theirs', 'none'] as const
export type CutsceneEffects = (typeof CUTSCENE_EFFECTS)[number]
export type Cutscenes = Partial<Record<CutsceneKind, string>> & { audio: Record<string, string | null>; effects: Partial<Record<CutsceneKind, CutsceneEffects>>; animation: Record<string, string> }

export type SoundSource = { game: string } | { file: string }

export const voiceFile = (c: { ui: Pick<Character['ui'], 'ready_voice'> }): string | null => (c.ui.ready_voice?.startsWith('sounds/') ? c.ui.ready_voice : null)

// A Z costume texture: 'normal' or 'alt' (that costume's), 'hue:<degrees>' (costume 1's, shifted) or a textures/ member.
export const Z_COSTUMES = ['normal', 'alt'] as const
export type ZCostume = (typeof Z_COSTUMES)[number]

export function textureNamed(c: Pick<Character, 'materials' | 'zButton' | 'cloth'>, member: string): boolean {
  return c.materials.some((m) => m.texture === member || m.alt === member || Z_COSTUMES.some((k) => m.damage[k].includes(member))) ||
    Z_COSTUMES.some((k) => Object.values(c.zButton?.costume?.[k] ?? {}).includes(member)) ||
    c.cloth.pieces.some((p) => p.texture === member)
}
export type ZStats = Partial<Record<DamageKey | 'damage_taken' | 'run_speed' | 'sprint_speed', number>> & { lift?: string }
export const Z_STATS: (DamageKey | 'damage_taken' | 'run_speed' | 'sprint_speed')[] = [...DAMAGE_KEYS, 'damage_taken', 'run_speed', 'sprint_speed']

export interface ZButton {
  stealth: { undetected: boolean; untouchable: boolean; visible: number | null } | null
  costume: Record<ZCostume, Record<number, string>> | null
  stats: ZStats | null
  size: number | null
  bullet: number | null
  gun: Gun | null
  laser: Laser | null
  impersonate: Impersonate | null
  requires: { energy?: { seconds: number; regen: boolean } }
}

export const IMPERSONATE_PARTS = ['moves', 'model', 'stats'] as const
export type Impersonate = Record<(typeof IMPERSONATE_PARTS)[number], boolean>

export const LASER_RANGE: [number, number] = [5, 60]
export const LASER_DAMAGE: [number, number] = [1, 200]
export const LASER_POSITION: [number, number] = [-1, 1]
const LASER_COLOR = /^#[0-9A-Fa-f]{6}$/
export interface Laser {
  color: string
  alt_color: string
  bone: string
  position: [number, number, number]
  damage: number // per second
  range: number // m
}

// Where Iron Man's own beam leaves from (his attachment 9/0).
export function laserDefault(bone: string): [number, number, number] {
  return bone === 'chest' ? [0, 0.123, 0.073] : [0, 0, 0]
}

export const defaultLaser = (): Laser => ({ color: '#FF2010', alt_color: '#FF2010', bone: 'chest', position: laserDefault('chest'), damage: 20, range: 30 })

export function zTexture(z: ZButton, costume: ZCostume, m: number): string {
  return z.costume?.[costume][m] ?? (costume === 'normal' ? 'alt' : 'normal')
}

const zMember = (v: string) => v !== 'normal' && v !== 'alt' && !v.startsWith('hue:')

export interface Character {
  internalName: string
  displayName: string
  nameColor: string
  base: string
  credits: { author: string; description: string; assets: Credit[] }
  glb: Uint8Array | null
  mapping: Map<number, string>
  overrides: Map<string, number>
  fit: { scale: number | null; torso_squash: boolean; flip: boolean | null; floor_from_mesh?: boolean }
  size: number
  materials: Material[]
  damageStages: DamageStage[]
  cel: Cel | null
  aura: { mode: string; tint: string; color: string; alt_color: string; set?: string; glint?: Glint; off?: string[] }
  flames: Flames
  trails: Trails
  eyes: Eyes
  cloth: Cloth
  projectile: Projectile
  stats: { normal: number[]; alt: number[] }
  gameplay: Gameplay
  baseMoves: BaseMoves
  moves: Record<string, string>
  moveEffects: Record<string, MoveEffect>
  moveLines: MoveLines
  moveReach: Record<string, MoveReach>
  moveIdle: string[]
  moveAnims: Record<string, MoveAnim>
  moveAnimFiles: Record<string, MoveAnimFile>
  cutscenes: Cutscenes
  sounds: Record<string, SoundSource>
  zButton: ZButton | null
  props: HeldProp[]
  grenade: Grenade | null
  shot: PropShot | null
  blood: Blood | null
  ui: { select: Partial<Record<Pose, Placement>>; fade: number; strip_scale: number | null; ready_voice: string | null; banner: boolean; background: string | null }
  files: Map<string, Uint8Array>
}

export function defaultStats() {
  return { normal: [4, 4, 4, 4, 4, 4], alt: [4, 4, 4, 4, 4, 4] }
}

export function defaultFlames(): Flames {
  return { parts: [], body: false, color: null, alt_color: null, size: 1, base_effect: true }
}

export function defaultTrails(): Trails {
  return { parts: [], color: '#FFFFFF60', alt_color: '#FFFFFF60', length: 0.2 }
}

// Metal bases (SOUNDTYPE 1), whose blade hits draw sparks
export const BLOODLESS = ['defcon', 'ironman', 'magneto', 'roekel']
export const defaultBlood = (): Blood => ({ color: '#30A010', alt_color: '#30A010' })

export const defaultCel = (): Cel => ({ shadow: '#202A70', alt_shadow: '#202A70', rim: '#BFE4FF', alt_rim: '#BFE4FF', amount: 0.5 })

// Iron Man's eye glow (irnManFX) and its markers' place
export const EYE_POSITION: [number, number, number] = [0.033, 0.129, 0.046]
export function defaultEyes(): Eyes {
  return { on: false, color: '#FFFFFF', alt_color: '#00FF00', size: 1, position: [...EYE_POSITION] }
}

// A bone's starting launch spot.
export function projectileDefault(bone: string, donor: string): [number, number, number] {
  return bone === 'head' ? [0, Math.round((EYE_POSITION[1] + (PROJECTILE_LEAD[donor] ?? 0)) * 1000) / 1000, EYE_POSITION[2]] : [0, 0, 0]
}

export function defaultProjectile(): Projectile {
  return { on: false, base: 'ironman', color: '#FF2000', alt_color: '#FF2000', from: 'bone', bone: 'head', position: projectileDefault('head', 'ironman'), remove: false, melee: false }
}

export function hasCutscenes(c: Cutscenes): boolean {
  return CUTSCENE_KINDS.some((k) => c[k] !== undefined) || Object.keys(c.audio).length > 0 || Object.keys(c.animation).length > 0
}

export function hasFlames(f: Flames): boolean {
  return f.parts.length > 0 || f.body || f.color !== null || f.alt_color !== null || f.size !== 1 || !f.base_effect
}

export function newMaterial(gltfMaterial: number, name: string, include = true, suffix = '', size: [number, number] = [256, 256]): Material {
  return { gltfMaterial, name, include, suffix, size, twoSided: false, texture: null, alt: 'same', bind: null, damage: noDamage(), finish: null, cel: true }
}

export function newCharacter(): Character {
  return {
    internalName: 'NewHero',
    displayName: 'NEW HERO',
    nameColor: '#FFFFFF',
    base: 'johnnyohm',
    credits: { author: '', description: '', assets: [] },
    glb: null,
    mapping: new Map(),
    overrides: new Map(),
    fit: { scale: null, torso_squash: true, flip: null },
    size: 1,
    materials: [],
    damageStages: defaultDamageStages(),
    cel: null,
    aura: { mode: 'base', tint: 'all', color: '#40A0FF', alt_color: '#50FF50' },
    flames: defaultFlames(),
    trails: defaultTrails(),
    eyes: defaultEyes(),
    cloth: defaultCloth(),
    projectile: defaultProjectile(),
    stats: defaultStats(),
    gameplay: {},
    baseMoves: {},
    moves: {},
    moveEffects: {},
    moveLines: { color: null, alt_color: null },
    moveReach: {},
    moveIdle: [],
    moveAnims: {},
    moveAnimFiles: {},
    cutscenes: { audio: {}, effects: {}, animation: {} },
    sounds: {},
    zButton: null,
    props: [],
    grenade: null,
    shot: null,
    blood: null,
    ui: { select: {}, fade: 36, strip_scale: null, ready_voice: null, banner: true, background: null },
    files: new Map(),
  }
}

export function copyCharacter(c: Character): Character {
  return structuredClone(c)
}

// For undo history. Arrays are only ever replaced, never edited in place.
export function snapshotCharacter(c: Character): Character {
  const copy: Character = structuredClone({ ...c, glb: null, files: new Map<string, Uint8Array>() })
  copy.glb = c.glb
  copy.files = new Map(c.files)
  return copy
}

export function textureMember(name: string): string {
  return `textures/${name}.png`
}

function materialJson(m: Material): Json {
  return { gltf_material: m.gltfMaterial, name: m.name, include: m.include, suffix: m.suffix, size: [...m.size],
    two_sided: m.twoSided, texture: m.texture, alt: m.alt, bind: m.bind, damage: damages(m) ? m.damage : undefined, finish: m.finish ?? undefined, cel: m.cel ? undefined : false }
}

function sha(body: Uint8Array): string {
  return toHex(sha256(body))
}

function fitJson(fit: Character['fit']): Json {
  const { floor_from_mesh: floor, ...rest } = fit
  return floor ? { ...rest, floor_from_mesh: true } : rest
}

export function manifest(c: Character): Json {
  const z = c.zButton, zStats = z?.stats && Object.keys(z.stats).length ? z.stats : undefined
  const zImpersonate = z?.impersonate && IMPERSONATE_PARTS.some((k) => z.impersonate![k]) ? Object.fromEntries(IMPERSONATE_PARTS.filter((k) => z.impersonate![k]).map((k) => [k, true])) : undefined
  const files = new Map(c.files)
  if (c.glb !== null) files.set('model/model.glb', c.glb)
  return {
    format: FORMAT, version: VERSION, game: GAME, generator: `ImperfectLab ${APP_VERSION}`,
    character: { internal_name: c.internalName, display_name: c.displayName, name_color: c.nameColor },
    base: c.base,
    credits: c.credits,
    model: {
      mapping: Object.fromEntries([...c.mapping].sort((a, b) => a[0] - b[0]).map(([k, v]) => [String(k), v])),
      overrides: Object.fromEntries([...c.overrides].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))),
      fit: fitJson(c.fit),
      size: c.size !== 1 ? c.size : undefined,
      materials: c.materials.map(materialJson),
      damage_stages: c.damageStages.some((st, k) => st.enabled || st.health !== STAGE_HEALTH[k]) ? c.damageStages : undefined,
      cel: c.cel ?? undefined,
    },
    aura: {
      mode: c.aura.mode, tint: c.aura.tint, color: c.aura.color, alt_color: c.aura.alt_color,
      ...(auraSet(c) !== 'base' ? { set: c.aura.set } : {}), ...(GLINT_BASES.includes(c.base) && c.aura.glint ? { glint: c.aura.glint } : {}),
      ...(c.aura.off?.length ? { off: c.aura.off } : {}),
    },
    flames: hasFlames(c.flames) ? c.flames : undefined,
    trails: c.trails.parts.length ? c.trails : undefined,
    eyes: c.eyes.on ? { color: c.eyes.color, alt_color: c.eyes.alt_color, size: c.eyes.size, position: c.eyes.position } : undefined,
    cloth: c.cloth.pieces.length ? c.cloth : undefined,
    projectile: c.projectile.on ? {
      base: c.projectile.base, color: c.projectile.color, alt_color: c.projectile.alt_color, from: c.projectile.from,
      ...(c.projectile.from === 'bone' ? { bone: c.projectile.bone, position: c.projectile.position } : {}),
    } : c.projectile.remove ? { remove: true, ...(c.projectile.melee ? { melee: true } : {}) } : undefined,
    stats: { display: c.stats, gameplay: c.gameplay },
    blood: c.blood ?? undefined,
    ui: { ...c.ui, background: c.ui.background ?? undefined },
    base_moves: c.baseMoves,
    moves: c.moves,
    move_effects: Object.keys(c.moveEffects).length ? c.moveEffects : undefined,
    move_lines: c.moveLines.color !== null || c.moveLines.alt_color !== null ? c.moveLines : undefined,
    move_reach: Object.keys(c.moveReach).length ? c.moveReach : undefined,
    move_idle: c.moveIdle.length ? c.moveIdle : undefined,
    move_anims: Object.keys(c.moveAnims).length ? c.moveAnims : undefined,
    move_anim_files: Object.keys(c.moveAnimFiles).length ? c.moveAnimFiles : undefined,
    cutscenes: hasCutscenes(c.cutscenes) ? { ...c.cutscenes, effects: Object.keys(c.cutscenes.effects).length ? c.cutscenes.effects : undefined, animation: Object.keys(c.cutscenes.animation).length ? c.cutscenes.animation : undefined } : undefined,
    sounds: Object.keys(c.sounds).length ? c.sounds : undefined,
    props: c.props.length ? c.props.map(ownHands) : undefined,
    added_projectiles: c.grenade || c.shot ? { grenade: c.grenade ?? undefined, shot: c.shot ?? undefined } : undefined,
    z_button: z && (z.stealth || z.costume || zStats || z.size !== null || z.bullet !== null || z.gun || z.laser || zImpersonate) ? {
      stealth: z.stealth ? { undetected: z.stealth.undetected || undefined, untouchable: z.stealth.untouchable || undefined, visible: z.stealth.visible ?? undefined } : undefined,
      costume: z.costume ?? undefined,
      stats: zStats,
      size: z.size ?? undefined,
      bullet: z.bullet ?? undefined,
      gun: z.gun ? { ...z.gun, sound: z.gun.sound === undefined ? undefined : soundRef(z.gun.sound) } : undefined,
      laser: z.laser ?? undefined,
      impersonate: zImpersonate,
      requires: Object.keys(z.requires).length ? z.requires : undefined,
    } : undefined,
    files: Object.fromEntries([...files].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, sha(v)])),
  }
}

const ownHands = (p: HeldProp): HeldProp => ({ ...p, moves: Object.fromEntries(Object.entries(p.moves).map(([id, g]) => [id, g && g.hand === p.hand ? { position: g.position, rotation: g.rotation } : g])) })

export type Problem = ['error' | 'warning' | 'note', string]

export const airThrows = (c: Character) => Boolean(c.baseMoves.air_throw)
export const shieldThrows = (c: Character) => Boolean(c.baseMoves.shield_throw)
export const ricochets = (c: Character) => Boolean(c.baseMoves.ricochet)
export const launchesBaton = (c: Character) => shieldThrows(c) || ricochets(c)
export const throwReturns = (c: Character) => Boolean(c.baseMoves.throw_return)
export const glides = (c: Character) => Boolean(c.gameplay.glide)
export const fliesOrGlides = (c: Character) => glides(c) || (FLYERS.includes(c.base) && c.gameplay.flight !== false)
export const onWalls = (c: Character, key: WallKey) => Boolean(c.gameplay[key]) || WALL.find((w) => w.key === key)!.bases.includes(c.base)
export const noWallRunUp = (c: Character) => c.gameplay.wall_run_up === false && onWalls(c, 'wall_run')
// null: the game's own homing
export const wallDiveRange = (c: Character): number | null =>
  c.gameplay.wall_dive_range !== undefined && WALL.some((w) => onWalls(c, w.key)) ? c.gameplay.wall_dive_range : null
export function addedState(c: Character, id: string): boolean {
  if (GLIDE.includes(id)) return glides(c) && !FLYERS.includes(c.base)
  if (RANGED.includes(id) && NO_SHOTS.includes(c.base)) return c.projectile.on
  const wall = WALL.find((w) => w.states.includes(id))
  if (wall) return !wall.bases.includes(c.base)
  if (LOW_ENERGY_STUN.includes(id)) return !STUN_BASES.includes(c.base)
  if (RANGE_GRAB.includes(id)) return !PICKUP_BASES.includes(c.base)
  if (RANGE_GRAB_FLY.includes(id)) return c.base !== 'magneto'
  return WALL_JUMPS.includes(id) || RECOVER.includes(id)
}
// the moves whose thrown baton the game brings back on a hit (motions 0x33 and 0x36)
export const RETURN_MOVES = ['SuperAttackFar', 'SuperRiseAttack']
// a throw flying further than the base's
export const longThrows = (c: Character) => !ricochets(c) && (c.baseMoves.throw_reach !== undefined || (airThrows(c) && c.baseMoves.air_throw_reach !== undefined))
export const throwReachName = (c: Character) => (c.baseMoves.throw_reach !== undefined ? 'the baton throw reach' : 'the air throw reach')
// a stretch that moves the baton's long hit segment to an arm
export const longHitStretch = (c: Character) => (c.moveReach.SuperAttackFar ? 'super attack far' : c.moveReach.SuperRiseAttack ? 'super rise attack' : null)

export function airThrowClashes(c: Character): string[] {
  const out: string[] = []
  if (c.baseMoves.no_throw) out.push('the air throw throws the baton, but the baton throw is off: untick one on the Moves page')
  if (c.moves.SuperJumpAttack || c.moveAnims.SuperJumpAttack || c.moveIdle.includes('SuperJumpAttack')) out.push('the air throw is the super jump attack, which is also changed on the Moves page: set it back to the base\'s, or untick the air throw')
  if (c.moveReach.SuperJumpAttack) out.push('the air throw and a stretch both change the super jump attack: untick one of them on the Moves page')
  if (c.baseMoves.holster?.drawn?.SuperJumpAttack === false) out.push("the air throw throws the baton, so the super jump attack can't hold it on the back: tick it on the Moves page")
  return out
}

export function shieldThrowClashes(c: Character): string[] {
  const out: string[] = []
  if (!c.mapping.has(BATON) && !c.materials.some((m) => m.include && m.bind === BATON)) out.push(`the shield throw throws what is fixed to game bone ${BATON}, and nothing is: fix a prop to it on the Materials page`)
  if (!c.baseMoves.grip) out.push('the shield throw keeps the shield fixed in the hand for every other move: tick "Baton held in" on the Moves page')
  if (c.baseMoves.no_throw) out.push('the shield throw replaces the baton throw, which is off: untick one on the Moves page')
  if (c.baseMoves.throw_reach !== undefined) out.push('the shield flies until it hits something, so the baton throw reach does nothing: untick one on the Moves page')
  if (c.baseMoves.air_throw) out.push('the air throw flies the baton, and the shield throw throws it as a projectile: untick one on the Moves page')
  if (c.baseMoves.throw_cable !== false) out.push('the cable runs to the baton, which the shield throw leaves in flight: set the baton cable to off on the Moves page')
  if (c.projectile.on) out.push("the shield is the character's projectile, so another can't be swapped in: untick the projectile swap")
  if (c.projectile.remove) out.push('the projectile removal takes out the launch the shield throw needs: untick one of them')
  return out
}

export function ricochetClashes(c: Character): string[] {
  const out: string[] = []
  if (!c.mapping.has(BATON) && !c.materials.some((m) => m.include && m.bind === BATON)) out.push(`the baton ricochet throws what is fixed to game bone ${BATON}, and nothing is: fix a prop to it on the Materials page`)
  if (c.baseMoves.no_throw) out.push('the baton ricochet needs the baton throw, which is off: untick one on the Moves page')
  if (c.baseMoves.shield_throw) out.push('the shield throw and the baton ricochet both launch what the hand holds: untick one on the Moves page')
  if (c.baseMoves.throw_cable !== false) out.push('the cable runs to the baton, which the ricochet leaves in flight: set the baton cable to off on the Moves page')
  if (c.projectile.on) out.push("the baton is the character's projectile, so another can't be swapped in: untick the projectile swap or the baton ricochet")
  if (c.projectile.remove) out.push('the projectile removal takes out the launch the baton ricochet needs: untick one of them')
  for (const id of THROW_MOVES) {
    const how = c.moves[id] ? 'is taken from another character' : c.moveReach[id] ? 'is stretched' : c.moveIdle.includes(id) ? 'plays the idle' : null
    if (how) out.push(`the baton ricochet throws with ${MOVE_IDS.get(id)!.label.toLowerCase()}, which ${how}: set it back on the Moves page, or untick the ricochet`)
  }
  return out
}

export const auraSet = (c: Character): string => c.aura.set ?? 'base'
export const auraOff = (c: Character): string[] => c.aura.off ?? []
// The game ignores case in effect names.
export const isOff = (off: string[], name: string): boolean => off.some((n) => n.toLowerCase() === name.toLowerCase())
export const switchOff = (off: string[], name: string, on: boolean): string[] => [...off.filter((n) => !isOff([n], name)), ...(on ? [] : [name])]

export function problems(c: Character): Problem[] {
  const out: Problem[] = []
  if (auraSet(c) !== 'base' && c.aura.mode === 'swap') out.push(['error', "the effect set has no costume 2 effects to swap in: pick Base or Tint on the Aura page"])
  if (auraSet(c) !== 'base' && GLINT_BASES.includes(c.base) && c.aura.glint) out.push(['note', "the effect set replaces the base's power-mode effects, so the blade sheen setting does nothing"])
  if (!INTERNAL.test(c.internalName || '')) out.push(['error', 'the internal name must be 1-10 letters and digits, starting with a letter'])
  if (!DISPLAY.test(c.displayName || '')) out.push(['error', 'the display name must be 1-16 characters: A-Z, 0-9, space and . \' & ! -'])
  if (!Object.hasOwn(BASES, c.base)) out.push(['error', 'pick a base character'])
  if (c.glb === null) out.push(['error', 'import a model (.glb)'])
  if (!c.materials.some((m) => m.include) && c.glb !== null) out.push(['error', 'every material is excluded: nothing would be drawn'])
  const suffixes = c.materials.filter((m) => m.include).map((m) => m.suffix)
  if (new Set(suffixes).size !== suffixes.length) out.push(['error', 'two materials have the same game name suffix'])
  for (const m of c.materials) if (m.texture && !c.files.has(m.texture)) out.push(['error', `the texture of ${m.name} is missing`])
  c.cloth.pieces.forEach((p, k) => {
    if (p.texture && !c.files.has(p.texture)) out.push(['error', `the texture of cloth piece ${k + 1} is missing`])
  })
  const enabled = c.damageStages.map((st, k): [DamageStage, number] => [st, k]).filter(([st]) => st.enabled)
  if (enabled.some(([st], i) => i && st.health >= enabled[i - 1][0].health)) out.push(['error', 'each damage stage must be at a lower health than the one before it: change the levels on the Materials page'])
  for (const m of c.materials) {
    if (!m.include) continue
    for (const [, k] of enabled) {
      for (const co of Z_COSTUMES) {
        const v = m.damage[co][k]
        if (damageMember(v) && !c.files.has(v)) out.push(['error', `the damage stage ${k + 1} texture of ${m.name} (costume ${co === 'alt' ? 2 : 1}) is missing`])
      }
    }
  }
  if (enabled.length && !damageStages(c).length) out.push(['warning', 'damage stages are ticked but no material changes texture at them: pick textures on the Materials page'])
  if (c.files.size + 2 > MAX_MEMBERS) out.push(['error', `a .imperfect file holds at most ${MAX_MEMBERS - 2} pictures, sounds and cutscenes: remove some`])
  const size = projectSize(c)
  if (size >= SIZE_WARNING) out.push(['warning', `the project is ${megabytes(size)}, and a .imperfect file holds at most ${megabytes(MAX_TOTAL)}: ${size > MAX_TOTAL ? "it can't be saved until it is smaller" : 'remove what it no longer uses'}`])
  const unsupported = Object.keys(c.baseMoves).filter((k) => !baseMovesOf(c.base).includes(k as keyof BaseMoves))
  if (unsupported.includes('range_grab')) out.push(['error', `${BASES[c.base]?.[0] ?? c.base} already has the range grab: set it back on the Moves page`])
  const others = unsupported.filter((k) => k !== 'range_grab')
  if (others.length) out.push(['error', `${others.join(', ')} only apply to a ${movesBases(others[0])} base: untick them on the Moves page`])
  if (c.gameplay.attack_damage_throw !== undefined && c.base !== 'daredevil') out.push(['error', 'the baton throw damage only applies to a Daredevil base: untick it on the Stats page'])
  for (const [id, from] of Object.entries(c.moves)) {
    const move = MOVE_IDS.get(id)
    if (!move) out.push(['error', `there is no move ${id}`])
    else if (!Object.hasOwn(BASES, from)) out.push(['error', `${move.label} is taken from an unknown character`])
    else if (from === c.base) out.push(['error', `${move.label} is taken from ${BASES[from][0]}, the base itself: set it back to the base's on the Moves page`])
  }
  for (const id of Object.keys(c.moveEffects)) if (!c.moves[id]) out.push(['error', `${MOVE_IDS.get(id)?.label ?? id} is the base's own, so its effects can't be changed`])
  for (const id of new Set([...Object.keys(c.moves), ...Object.keys(c.moveAnims), ...c.moveIdle])) {
    if (UNPLAYED.has(id)) out.push(['warning', `${MOVE_IDS.get(id)!.label} is never played by the game, so changing it only takes memory: set it back on the Moves page`])
  }
  if (Object.hasOwn(BASES, c.base)) {
    for (const w of WALL) {
      const has = w.bases.includes(c.base)
      if (c.gameplay[w.key] && has) out.push(['error', `${BASES[c.base][0]} already ${w.does}: untick ${w.label} on the Moves page`])
      else if (c.gameplay[w.key]) {
        for (const id of w.states) if (!c.moves[id]) out.push(['error', `${w.label} needs ${MOVE_IDS.get(id)!.label.toLowerCase()}: pick it on the Moves page`])
      } else if (!has && w.states.some((id) => c.moves[id])) out.push(['warning', `${w.label} animations are picked but ${w.label} is off, so they never play`])
    }
    if (c.gameplay.flight === false && !FLYERS.includes(c.base)) out.push(['error', `${BASES[c.base][0]} can't fly: untick flight on the Stats page`])
    const glide = glides(c), flyer = FLYERS.includes(c.base)
    if (COSTS.some((e) => e.flight && c.gameplay[e.key] !== undefined) && !glide && (c.gameplay.flight === false || !flyer)) {
      out.push(['warning', "flight energy costs are set but the character can't fly, so they do nothing"])
    }
    if (glide && c.gameplay.energy_flight !== undefined) out.push(['warning', "a glider can't fly up, so the flying up energy cost does nothing"])
    if (glide && c.gameplay.flight === false) out.push(['error', 'gliding needs flight: tick flight on the Stats page, or untick gliding on the Moves page'])
    if (glide && !flyer && !c.moves[GLIDE[0]]) out.push(['error', `gliding needs ${MOVE_IDS.get(GLIDE[0])!.label.toLowerCase()}: pick it on the Moves page`])
    if (glide && !flyer && !c.moves.AirAttack) out.push(['warning', 'gliding has no air attack picked: pick one on the Moves page'])
    if (!glide && !flyer && GLIDE.some((id) => c.moves[id])) out.push(['warning', 'gliding animations are picked but gliding is off, so they never play'])
    if (!glide && (c.gameplay.glide_sink !== undefined || c.gameplay.glide_speed !== undefined)) out.push(['warning', 'glide speeds are set but gliding is off, so they do nothing'])
    if (c.gameplay.range_grab === false) {
      if (!PICKUP_BASES.includes(c.base)) out.push(['error', `${BASES[c.base][0]} has no range grab to turn off: set it back on the Moves page`])
      else if (PULLS.some((id) => c.moves[id] || c.moveAnims[id] || c.moveReach[id])) out.push(['warning', 'ranged pickup animations are picked but the range grab is off, so they never play'])
    }
    if (c.gameplay.pickup_range !== undefined && !rangeGrabs(c)) out.push(['warning', "the grab range is set but the character has no range grab, so it does nothing"])
    const stuns = STUN_BASES.includes(c.base), stun = c.gameplay.low_energy_stun
    if (stun === stuns) out.push(['error', `${BASES[c.base][0]} ${stuns ? 'already has' : 'has no'} low-energy stun: set it back on the Moves page`])
    else if (stun) {
      for (const id of LOW_ENERGY_STUN) if (!c.moves[id]) out.push(['error', `the low-energy stun needs ${MOVE_IDS.get(id)!.label.toLowerCase()}: pick it on the Moves page`])
    } else if (LOW_ENERGY_STUN.some((id) => c.moves[id])) out.push(['warning', 'the low-energy stun animation is picked but the stun is off, so it never plays'])
    if (!WALL.some((w) => c.gameplay[w.key] || w.bases.includes(c.base)) && WALL_JUMPS.some((id) => c.moves[id])) {
      out.push(['warning', 'wall jump animations are picked but neither wall climbing nor wall running is on, so they never play'])
    }
    if (c.gameplay.chained_dodge === false && !CHAINED_DODGE_BASES.includes(c.base)) out.push(['warning', `chained dodges are off but ${BASES[c.base][0]} has none, so it does nothing`])
    if (c.gameplay.wall_run_up === false && !onWalls(c, 'wall_run')) out.push(['warning', "running up walls is off but the character doesn't run on walls, so it does nothing"])
    if (c.gameplay.wall_dive_range !== undefined && !WALL.some((w) => onWalls(c, w.key))) {
      out.push(['warning', "the wall dive range is set but the character neither climbs nor runs on walls, so it has no wall attack to limit"])
    }
  }
  if (givesShot(c) && c.base !== 'daredevil' && !launches(c)) out.push(['warning', 'the projectile has no move to launch it: pick some under Projectile moves on the Moves page'])
  if (NO_SHOTS.includes(c.base) && !c.projectile.on && RANGED.some((id) => c.moves[id])) out.push(['warning', 'a super ranged attack is picked but the character has no projectile, so it never plays'])
  if (c.projectile.remove && NO_SHOTS.includes(c.base)) out.push(['error', `${BASES[c.base][0]} launches no projectiles to remove: untick the removal on the Projectiles page`])
  if (c.projectile.on && c.projectile.remove) out.push(['error', 'projectiles are both replaced and removed: untick one on the Projectiles page'])
  if (c.baseMoves.range_grab) {
    if (!c.moves.WirePull) out.push(['error', 'the range grab needs the ranged pickup: pick it on the Moves page'])
    if (RANGE_GRAB_FLY.some((id) => c.moves[id]) && !fliesOrGlides(c)) out.push(['warning', "a ranged pickup in flight is picked but the character neither flies nor glides, so it never plays"])
  } else if (baseMovesOf(c.base).includes('range_grab') && [...RANGE_GRAB, ...RANGE_GRAB_FLY].some((id) => c.moves[id])) out.push(['warning', 'ranged pickup animations are picked but the range grab is off, so they never play'])
  if (c.baseMoves.holster) {
    if (c.baseMoves.throw_cable !== false) out.push(['error', 'the cable runs from the forearm to the baton, which the holster puts on the back: set the baton cable to off on the Moves page'])
    for (const [id, inHand] of Object.entries(c.baseMoves.holster.drawn ?? {})) {
      const move = MOVE_IDS.get(id)
      if (!move || defaultDrawn(move.states) === null) out.push(['error', `the holster decides where ${move?.label.toLowerCase() ?? id} holds the baton: set it back on the Moves page`])
      else if (!inHand && BATON_MOVES.includes(id)) out.push(['error', `${move.label} throws or hits with the baton, so it can't be on the back: tick it on the Moves page`])
    }
    if (!c.mapping.has(BATON) && !c.materials.some((m) => m.include && m.bind === BATON)) out.push(['error', `the holster carries what is fixed to game bone ${BATON}, and nothing is: fix a prop to it on the Materials page`])
  }
  if (c.baseMoves.grip) {
    if (c.baseMoves.grip.hand === 'left' && c.baseMoves.throw_cable !== false) out.push(['error', 'the cable runs from the right forearm, and the baton is held in the left hand: set the baton cable to off on the Moves page'])
    if (!c.mapping.has(BATON) && !c.materials.some((m) => m.include && m.bind === BATON)) out.push(['error', `the grip holds what is fixed to game bone ${BATON}, and nothing is: fix a prop to it on the Materials page`])
    if (c.baseMoves.grip.hand === 'left') {
      if (!c.baseMoves.no_throw && !launchesBaton(c)) out.push(['warning', 'a baton thrown from the left hand flies level and can\'t aim up or down: hold it in the right hand to aim'])
      if (gunOf(c) && gunBone(c.base, gunOf(c)!.side) === LEFT_BATON) out.push(['error', `a baton in the left hand and a gun in the left hand both need game bone ${LEFT_BATON}: hold one of them in the right hand`])
      if (c.mapping.has(LEFT_BATON) || c.materials.some((m) => m.include && m.bind === LEFT_BATON)) out.push(['error', `a baton in the left hand is drawn on game bone ${LEFT_BATON}, which something else is fixed to: fix it to another bone on the Materials page`])
    }
  }
  if (c.baseMoves.no_throw) {
    if (c.baseMoves.throw_reach !== undefined) out.push(['error', 'the baton throw is off, so its reach does nothing: untick one on the Moves page'])
    if (c.baseMoves.no_throw === 'attack_far' && c.gameplay.attack_damage_throw !== undefined && !THROW_MOVES.some((id) => c.moveReach[id])) {
      out.push(['warning', 'the baton throw damage is set but no move throws the baton, so it does nothing'])
    }
  }
  if (shieldThrows(c)) for (const m of shieldThrowClashes(c)) out.push(['error', m])
  if (ricochets(c)) for (const m of ricochetClashes(c)) out.push(['error', m])
  if (throwReturns(c)) {
    if (c.baseMoves.no_throw) out.push(['error', 'the baton is set to come back off a fighter, but the baton throw is off: untick one on the Moves page'])
    if (shieldThrows(c)) out.push(['error', 'the shield throw has its own return, so the baton coming back off a fighter does nothing: untick one on the Moves page'])
    if (RETURN_MOVES.every((id) => c.moves[id] || c.moveAnims[id] || c.moveIdle.includes(id) || (ricochets(c) && THROW_MOVES.includes(id)))) out.push(['warning', `super attack far ${ricochets(c) ? 'ricochets and super rise attack is' : 'and super rise attack are both'} changed on the Moves page, so no baton throw is left to come back off a fighter`])
  }
  if (c.baseMoves.air_throw_reach !== undefined && !c.baseMoves.air_throw) out.push(['error', 'the air throw reach is set but the air throw is off: tick it on the Moves page'])
  if (airThrows(c)) for (const m of airThrowClashes(c)) out.push(['error', m])
  if (c.moves.SuperAttackFar && c.baseMoves.throw_reach !== undefined) out.push(['error', 'the baton throw reach changes the base\'s own super attack far: set that move back to the base\'s, or untick the reach'])
  const longHit = longHitStretch(c)
  if (c.moveReach.SuperAttackFar && c.baseMoves.throw_reach !== undefined) out.push(['error', 'the baton throw reach and a stretch both change super attack far: untick one of them on the Moves page'])
  else if (longHit && longThrows(c)) out.push(['error', `${throwReachName(c)} and a stretched ${longHit} both need the baton's long hit segment: untick one of them on the Moves page`])
  for (const id of Object.keys(c.moveReach)) if (!MOVE_IDS.has(id)) out.push(['error', `there is no move ${id} to stretch`])
  for (const id of c.moveIdle) {
    const label = MOVE_IDS.get(id)?.label ?? id
    if (!MOVE_IDS.has(id) || id === 'Stand') out.push(['error', `there is no move ${id} to play the idle`])
    else if (c.moves[id]) out.push(['error', `${label} is both taken from another character and set to the idle: pick one on the Moves page`])
    else if (c.moveReach[id]) out.push(['error', `${label} plays the idle, so it can't stretch: untick it on the Moves page`])
    else if (id === 'SuperAttackFar' && c.baseMoves.throw_reach !== undefined) out.push(['error', 'the baton throw reach changes the base\'s own super attack far: set that move back to the base\'s, or untick the reach'])
  }
  if (c.flames.body && c.flames.parts.length) out.push(['error', 'flames are on the whole body or on chosen parts, not both: pick one on the Aura page'])
  for (const kind of CUTSCENE_KINDS) {
    const from = c.cutscenes[kind]
    if (from === undefined) continue
    if (!Object.hasOwn(BASES, from)) out.push(['error', `the ${kind} cutscenes are taken from an unknown character`])
    else if (from === c.base) out.push(['error', `the ${kind} cutscenes are taken from ${BASES[from][0]}, the base itself: set them back to the base's on the Cutscenes page`])
  }
  for (const kind of CUTSCENE_KINDS) if (c.cutscenes.effects[kind] && c.cutscenes[kind] === undefined) out.push(['error', `the ${kind} cutscenes are the base's own, so their effects can't be changed`])
  for (const [slot, member] of Object.entries(c.cutscenes.audio)) {
    if (!CUTSCENE_SLOT.test(slot)) out.push(['error', `there is no cutscene audio ${slot}`])
    else if (member !== null && !c.files.has(member)) out.push(['error', `the new cutscene audio for ${slot.replace('_', ' ')} is missing`])
  }
  for (const [slot, member] of Object.entries(c.cutscenes.animation)) {
    if (!CUTSCENE_SLOT.test(slot)) out.push(['error', `there is no cutscene ${slot}`])
    else if (!c.files.has(member)) out.push(['error', `the new animation for cutscene ${slot.replace('_', ' ')} is missing`])
  }
  for (const [id, pick] of Object.entries(c.moveAnims)) {
    const label = MOVE_IDS.get(id)?.label ?? id
    const data = c.files.get(pick.file)
    if (!data) out.push(['error', `the animation file of ${label} (${pick.file}) is missing`])
    else {
      const list = clipList(data), have = new Set(list.map((x) => x.name))
      for (const clip of new Set([pick.clip, ...Object.values(pick.states ?? {})])) if (!have.has(clip)) out.push(['error', `${label} plays ${clip}, which ${pick.file} doesn't have`])
      const seconds = list.find((x) => x.name === pick.clip)?.seconds
      if (pick.shot !== undefined && seconds !== undefined && pick.shot > seconds) out.push(['error', `${label} shoots at ${formatG(pick.shot)} s, after its clip ends (${formatG(Math.round(seconds * 100) / 100)} s): change Shot at on the Moves page`])
    }
    if ((c.moves[id] && !addedState(c, id)) || c.moveIdle.includes(id)) out.push(['error', `${label} plays an imported animation and another one: pick one on the Moves page`])
    else if (!c.moves[id] && addedState(c, id) && !WALL_JUMPS.includes(id) && !RECOVER.includes(id) && Object.hasOwn(BASES, c.base)) {
      out.push(['error', `${label} is added to ${BASES[c.base][0]}, so its imported animation needs a move to play over: pick who it's taken from on the Moves page`])
    }
  }
  for (const member of Object.keys(c.moveAnimFiles)) if (!c.files.has(member)) out.push(['error', `the animation file ${member} is missing`])
  const usedAnims = usedClips(c)
  for (const member of c.files.keys()) {
    if (ANIM_FILE.test(member) && !usedAnims.has(member)) out.push(['warning', `the animation file ${member.slice('animations/'.length)} is in the project, but no move plays it: remove it on the Moves page to keep the file small`])
  }
  for (const [slot, from] of Object.entries(c.sounds)) {
    if ('file' in from && !c.files.has(from.file)) out.push(['error', `the new sound for sound ${Number(slot) + 1} is missing`])
    if ('game' in from && !(GAME_SOUND.test(from.game) && Object.hasOwn(BASES, from.game.split(':')[0]))) out.push(['error', `sound ${Number(slot) + 1} is taken from an unknown character`])
  }
  const voice = voiceFile(c)
  const played = new Set([voice, ...Object.values(c.sounds).map((s) => ('file' in s ? s.file : null))])
  for (const member of c.files.keys()) {
    if (SOUND_FILE.test(member) && !played.has(member)) out.push(['warning', `the sound file ${member.slice('sounds/'.length)} is in the project, but nothing plays it: remove it on the Sounds page to keep the file small`])
  }
  if (voice) {
    const body = c.files.get(voice)
    if (!body) out.push(['error', 'the menu selection sound is missing'])
    else {
      const d = readDsp(body)
      if (d.samples / d.rate > MAX_VOICE_SECONDS) out.push(['error', `the menu selection sound is longer than ${MAX_VOICE_SECONDS} seconds: pick a shorter one on the Sounds page`])
    }
  }
  const g = gunOf(c)
  if (g) {
    const bone = gunBone(c.base, g.side)
    if (!c.mapping.has(bone) && !c.materials.some((m) => m.include && m.bind === bone)) out.push(['error', `nothing is fixed to game bone ${bone} to be the gun: pick the gun's material on the Z-Button Actions page`])
    const swap = swapBone(c.base, g.side)
    if (g.swap && !c.mapping.has(swap) && !c.materials.some((m) => m.include && m.bind === swap)) out.push(['error', `nothing is fixed to game bone ${swap} to swap into the gun's holster: pick its material on the Z-Button Actions page`])
    const r = g.burst?.reload
    if (r) {
      const data = c.files.get(r.file)
      const seconds = data && clipList(data).find((x) => x.name === r.clip)?.seconds
      if (!data) out.push(['error', `the gun's reload animation file (${r.file}) is missing`])
      else if (seconds === undefined) out.push(['error', `the gun's reload plays ${r.clip}, which ${r.file} doesn't have`])
      else if (seconds > GUN_RELOAD_MAX) out.push(['error', `the gun's reload clip lasts ${formatG(Math.round(seconds * 100) / 100)} s, longer than ${GUN_RELOAD_MAX} s: pick a shorter one on the Z-Button Actions page`])
    }
    if (g.flash && GUN_FLASH_FULL.has(c.base)) out.push(['error', `${BASES[c.base][0]} uses all four launch-effect slots for its own shots, so the gun can't have a muzzle flash: untick it on the Z-Button Actions page`])
    if (g.burst && g.burst.cooldown > 0 && g.bullets > 1) out.push(['warning', `the gun cools down after its first bullet, so only 1 of each shot's ${g.bullets} bullets fires: set Bullets to 1 or Cooldown to 0 on the Z-Button Actions page`])
  }
  if (c.zButton?.gun && c.zButton.laser) out.push(['error', 'the Gun and the Laser Beam both fire with Z: pick one on the Z-Button Actions page'])
  if (c.zButton?.laser && !c.zButton.requires.energy) out.push(['note', 'the laser beam never runs out: tick Drains Energy on the Z-Button Actions page to limit it'])
  if (c.zButton?.stats && !Object.keys(c.zButton.stats).length) out.push(['warning', 'Stat Change is ticked but changes nothing: tick a value on the Z-Button Actions page'])
  const imp = c.zButton?.impersonate
  if (imp && !IMPERSONATE_PARTS.some((k) => imp[k])) out.push(['warning', 'Impersonation is ticked but takes nothing: tick moves, model or stats on the Z-Button Actions page'])
  if (imp?.moves && c.zButton?.gun) out.push(['error', "the Gun's shots are moves of the character's own: Impersonation can't also take the opponent's moves"])
  if (imp?.model && c.zButton?.gun) out.push(['error', "the Gun is drawn on the character's own model: Impersonation can't also take the opponent's model"])
  if (imp?.stats && c.zButton?.stats) out.push(['error', 'Stat Change and Impersonation both set the stats Z changes: pick one on the Z-Button Actions page'])
  if (imp?.model && c.zButton?.costume) out.push(['error', "Costume Change doesn't show while Impersonation draws the opponent's model: pick one on the Z-Button Actions page"])
  if (c.zButton?.size === 1) out.push(['warning', 'Change Size is ticked but changes nothing: set a size other than 1 on the Z-Button Actions page'])
  if (c.zButton?.costume) {
    for (const costume of Z_COSTUMES) {
      for (const v of Object.values(c.zButton.costume[costume])) if (zMember(v) && !c.files.has(v)) out.push(['error', `a Z costume texture (${v}) is missing`])
    }
  }
  out.push(...propProblems(c))
  out.push(...grenadeProblems(c))
  out.push(...shotProblems(c))
  if (!c.files.get('ui/select_ready.png')) out.push(['warning', "no select-screen portrait: the base's portraits are used"])
  return out
}

function movesBases(key: string): string {
  return Object.keys(BASE_MOVES).filter((b) => BASE_MOVES[b].includes(key as keyof BaseMoves)).map((b) => BASES[b][0]).join(' or ')
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function typed<T>(v: unknown, kind: 'string' | 'object' | 'array' | 'boolean', what: string): T {
  const ok = kind === 'array' ? Array.isArray(v) : kind === 'object' ? isObj(v) : typeof v === kind
  if (!ok) throw new LabError(`manifest: ${what} has the wrong type`)
  return v as T
}

function str(v: unknown, what: string, limit = 200, pattern?: RegExp, optional = false): string | null {
  if ((v === null || v === undefined) && optional) return null
  const s = typed<string>(v, 'string', what)
  if ([...s].length > limit || (pattern && !pattern.test(s))) throw new LabError(`manifest: ${what} is not valid`)
  return s
}

function num(v: unknown, what: string, lo: number, hi: number, optional = true, integer = false): number | null {
  if ((v === null || v === undefined) && optional) return null
  if (typeof v !== 'number' || (integer && !Number.isInteger(v))) throw new LabError(`manifest: ${what} must be a number`)
  if (!(lo <= v && v <= hi)) throw new LabError(`manifest: ${what} must be from ${lo} to ${hi}`)
  return v
}

function readFinish(d: unknown): Finish | null {
  if (d === undefined || d === null) return null
  const f = keys(d, ['envmap', 'intensity'], 'a material finish')
  const env = envMap(str(f.envmap, 'finish envmap', 64)!)
  if (!env) throw new LabError(`manifest: unknown finish envmap ${String(f.envmap)}`)
  return { envmap: env.name, intensity: num(f.intensity, 'finish intensity', FINISH_STRENGTH[0], FINISH_STRENGTH[1], false)! }
}

function readCel(d: unknown): Cel | null {
  if (d === undefined || d === null) return null
  const e = keys(d, ['shadow', 'alt_shadow', 'rim', 'alt_rim', 'amount'], 'model.cel'), base = defaultCel()
  const shadow = color(e.shadow ?? base.shadow, 'cel.shadow'), rim = color(e.rim ?? base.rim, 'cel.rim')
  return {
    shadow, alt_shadow: color(e.alt_shadow ?? shadow, 'cel.alt_shadow'), rim, alt_rim: color(e.alt_rim ?? rim, 'cel.alt_rim'),
    amount: num(e.amount ?? base.amount, 'cel.amount', 0, 1, false)!,
  }
}

function keys(d: unknown, allowed: string[], what: string): Record<string, unknown> {
  const o = typed<Record<string, unknown>>(d, 'object', what)
  const extra = Object.keys(o).filter((k) => !allowed.includes(k)).sort()
  if (extra.length) throw new LabError(`manifest: unknown key(s) in ${what}: ${extra.join(', ')}`)
  return o
}

const color = (v: unknown, what: string) => str(v, what, 9, COLOR)!

function three(v: unknown, what: string, [lo, hi]: [number, number]): [number, number, number] {
  const a = typed<unknown[]>(v, 'array', what)
  if (a.length !== 3) throw new LabError(`manifest: ${what} is three numbers`)
  return a.map((x) => num(x, what, lo, hi, false)!) as [number, number, number]
}

function readGlint(v: unknown): Glint {
  const g = keys(v, [...GLINT_HANDS], 'aura.glint')
  const spot = (hand: GlintHand): GlintSpot | null => {
    if (g[hand] === null || g[hand] === undefined) return null
    const what = `aura.glint.${hand}`
    const h = keys(g[hand], ['bone', 'from', 'to'], what)
    const bone = typeof h.bone === 'number' ? num(h.bone, `${what}.bone`, 0, 255, false, true)! : typed<string>(h.bone, 'string', `${what}.bone`)
    if (typeof bone === 'string' && !PROJECTILE_BONES.includes(bone)) throw new LabError(`manifest: ${what}.bone is a game node or one of ${PROJECTILE_BONES.join(', ')}`)
    return { bone, from: three(h.from, `${what}.from`, GLINT_POSITION), to: three(h.to, `${what}.to`, GLINT_POSITION) }
  }
  return { right: spot('right'), left: spot('left') }
}

function readCloth(v: unknown, files: Map<string, Uint8Array>): Cloth {
  const cl = keys(v, ['pieces'], 'cloth')
  const pieces = typed<unknown[]>(cl.pieces ?? [], 'array', 'cloth.pieces')
  if (pieces.length > CLOTH_MAX_PIECES) throw new LabError(`manifest: cloth has at most ${CLOTH_MAX_PIECES} pieces`)
  return {
    pieces: pieces.map((p0, k) => {
      const what = `cloth.pieces[${k}]`
      const p = keys(p0, ['preset', 'points', 'closed', 'length', 'width', 'rows', 'columns', 'mass', 'drag', 'gravity', 'turbulence', 'radius', 'cutscenes', 'enhanced', 'texture', 'color', 'alt_color'], what)
      const preset = str(p.preset, `${what}.preset`, 10) as ClothPreset
      if (!CLOTH_PRESETS.includes(preset)) throw new LabError(`manifest: ${what}.preset is one of ${CLOTH_PRESETS.join(', ')}`)
      const d = clothPreset(preset)
      const points = typed<unknown[]>(p.points, 'array', `${what}.points`)
      if (points.length < 2 || points.length > CLOTH_MAX_POINTS) throw new LabError(`manifest: ${what}.points has 2 to ${CLOTH_MAX_POINTS} points`)
      const texture = p.texture === undefined || p.texture === null ? null : str(p.texture, `${what}.texture`, 80)!
      if (texture !== null && (!MEMBER.test(texture) || !texture.startsWith('textures/'))) throw new LabError(`manifest: ${what}.texture is not valid`)
      if (texture !== null && !files.has(texture)) throw new LabError(`manifest: ${what}.texture names ${texture}, which the file lacks`)
      const n = (key: 'length' | 'width' | 'rows' | 'columns' | 'mass' | 'drag' | 'gravity' | 'turbulence' | 'radius', range: [number, number], integer = false) =>
        num(p[key] ?? d[key], `${what}.${key}`, ...range, false, integer)!
      return {
        preset,
        points: points.map((q0, i) => {
          const at = `${what}.points[${i}]`
          const q = keys(q0, ['bone', 'offset'], at)
          const bone = typeof q.bone === 'number' ? num(q.bone, `${at}.bone`, 0, 255, false, true)! : typed<string>(q.bone, 'string', `${at}.bone`)
          if (typeof bone === 'string' && !PROJECTILE_BONES.includes(bone)) throw new LabError(`manifest: ${at}.bone is a game node or one of ${PROJECTILE_BONES.join(', ')}`)
          return { bone, offset: three(q.offset, `${at}.offset`, CLOTH_POSITION) }
        }),
        closed: typed<boolean>(p.closed ?? d.closed, 'boolean', `${what}.closed`),
        length: n('length', CLOTH_LENGTH),
        width: n('width', CLOTH_WIDTH),
        rows: n('rows', CLOTH_ROWS, true),
        columns: n('columns', CLOTH_COLUMNS, true),
        mass: n('mass', CLOTH_MASS),
        drag: n('drag', CLOTH_DRAG),
        gravity: n('gravity', CLOTH_GRAVITY),
        turbulence: n('turbulence', CLOTH_TURBULENCE),
        radius: n('radius', CLOTH_RADIUS),
        cutscenes: typed<boolean>(p.cutscenes ?? d.cutscenes, 'boolean', `${what}.cutscenes`),
        enhanced: typed<boolean>(p.enhanced ?? false, 'boolean', `${what}.enhanced`),
        texture,
        color: color(p.color ?? d.color, `${what}.color`),
        alt_color: color(p.alt_color ?? d.alt_color, `${what}.alt_color`),
      }
    }),
  }
}

function drawnMoves(v: unknown, what: string): Record<string, boolean> {
  const drawn: Record<string, boolean> = {}
  for (const [id, x] of Object.entries(typed<Record<string, unknown>>(v, 'object', what))) {
    if (!MOVE_IDS.has(id)) throw new LabError(`manifest: unknown move ${JSON.stringify(id.slice(0, 40))} in ${what}`)
    drawn[id] = typed<boolean>(x, 'boolean', `${what}.${id}`)
  }
  return drawn
}

export const soundRef = (s: GunSound) => s.join(':')

const GUN_SOUND = /^(\d{1,5}):(\d{1,10})$/

function readProps(v: unknown): HeldProp[] {
  const list = typed<unknown[]>(v, 'array', 'props')
  if (list.length > PROPS_MAX) throw new LabError(`manifest: props holds at most ${PROPS_MAX} props`)
  return list.map((v0, i) => {
    const what = `props[${i}]`
    const p = keys(v0, ['bone', 'hand', 'anchor', 'holster', 'moves'], what)
    const hand = str(p.hand ?? 'right', `${what}.hand`, 8)!
    if (!(GUN_SIDES as readonly string[]).includes(hand)) throw new LabError(`manifest: ${what}.hand is one of ${GUN_SIDES.join(', ')}`)
    const anchor = str(p.anchor, `${what}.anchor`, 20)!
    if (!PROJECTILE_BONES.includes(anchor)) throw new LabError(`manifest: ${what}.anchor is one of ${PROJECTILE_BONES.join(', ')}`)
    const place = (d: unknown, at: string) => {
      const q = keys(d ?? {}, ['position', 'rotation'], at)
      return { position: three(q.position ?? [0, 0, 0], `${at}.position`, HOLSTER_POSITION), rotation: three(q.rotation ?? [0, 0, 0], `${at}.rotation`, HOLSTER_ROTATION) }
    }
    const moves: HeldProp['moves'] = {}
    for (const [id, g] of Object.entries(typed<Record<string, unknown>>(p.moves ?? {}, 'object', `${what}.moves`))) {
      if (!MOVE_IDS.has(id)) throw new LabError(`manifest: unknown move ${JSON.stringify(id.slice(0, 40))} in ${what}.moves`)
      if (g === null) { moves[id] = null; continue }
      const q = keys(g, ['position', 'rotation', 'hand'], `${what}.moves.${id}`)
      const grip: PropGrip = place({ position: q.position, rotation: q.rotation }, `${what}.moves.${id}`)
      if (q.hand !== undefined && q.hand !== null) {
        const h = str(q.hand, `${what}.moves.${id}.hand`, 8)!
        if (!(GUN_SIDES as readonly string[]).includes(h)) throw new LabError(`manifest: ${what}.moves.${id}.hand is one of ${GUN_SIDES.join(', ')}`)
        if (h !== hand) grip.hand = h as GunSide
      }
      moves[id] = grip
    }
    return { bone: num(p.bone, `${what}.bone`, 0, 255, false, true)!, hand: hand as GunSide, anchor, holster: place(p.holster, `${what}.holster`), moves }
  })
}

function readGrenade(v: unknown): Grenade {
  const g = keys(v, ['bone', 'moves', 'fuse', 'explosion', 'damage'], 'added_projectiles.grenade')
  const moves = typed<unknown[]>(g.moves ?? DEFAULT_GRENADE_MOVES, 'array', 'added_projectiles.grenade.moves').map((id, i) => str(id, `added_projectiles.grenade.moves[${i}]`, 40)!)
  for (const id of moves) if (!MOVE_IDS.has(id)) throw new LabError(`manifest: unknown move ${JSON.stringify(id)} in added_projectiles.grenade.moves`)
  const explosion = str(g.explosion ?? DEFAULT_EXPLOSION, 'added_projectiles.grenade.explosion', 20)!
  if (!EXPLOSIONS[explosion]) throw new LabError(`manifest: added_projectiles.grenade.explosion is one of ${Object.keys(EXPLOSIONS).join(', ')}`)
  return {
    bone: num(g.bone, 'added_projectiles.grenade.bone', 0, 255, false, true)!,
    moves: [...new Set(moves)],
    fuse: num(g.fuse ?? DEFAULT_FUSE, 'added_projectiles.grenade.fuse', ...GRENADE_FUSE, false, true)!,
    explosion,
    damage: num(g.damage ?? DEFAULT_GRENADE_DAMAGE, 'added_projectiles.grenade.damage', ...GRENADE_DAMAGE, false, true)!,
  }
}

function readShot(v: unknown): PropShot {
  const what = 'added_projectiles.shot'
  const g = keys(v, ['prop', 'projectile', 'color', 'alt_color', 'moves', 'damage', 'pierce'], what)
  const projectile = str(g.projectile ?? 'gun', `${what}.projectile`, 20)!
  if (!(PROJECTILE_BASES as readonly string[]).includes(projectile)) throw new LabError(`manifest: ${what}.projectile is one of ${PROJECTILE_BASES.join(', ')}`)
  const moves: PropShot['moves'] = {}
  const given = g.moves === undefined ? Object.fromEntries(DEFAULT_SHOT_MOVES.map((id) => [id, null])) : typed<Record<string, unknown>>(g.moves, 'object', `${what}.moves`)
  for (const [id, t] of Object.entries(given)) {
    if (!MOVE_IDS.has(id)) throw new LabError(`manifest: unknown move ${JSON.stringify(id.slice(0, 40))} in ${what}.moves`)
    moves[id] = t === null ? null : num(t, `${what}.moves.${id}`, 0, 60, false)!
  }
  return {
    prop: num(g.prop, `${what}.prop`, 0, 255, false, true)!,
    projectile,
    color: color(g.color ?? DEFAULT_SHOT_COLOR, `${what}.color`),
    alt_color: color(g.alt_color ?? g.color ?? DEFAULT_SHOT_COLOR, `${what}.alt_color`),
    moves,
    damage: num(g.damage ?? DEFAULT_SHOT_DAMAGE, `${what}.damage`, ...SHOT_DAMAGE, false, true)!,
    pierce: typed<boolean>(g.pierce ?? false, 'boolean', `${what}.pierce`),
  }
}

// Checks that need no skeleton
export function shotProblems(c: Character): Problem[] {
  const g = c.shot
  if (!g) return []
  const out: Problem[] = []
  if (!c.props.some((p) => p.bone === g.prop)) out.push(['error', `the shot is fired from the prop on game bone ${g.prop}, and no prop is on that bone: pick one of the props on the Projectiles page`])
  const ids = Object.keys(g.moves)
  if (!ids.length) out.push(['warning', 'the shot from a prop is never fired: pick the moves that fire it on the Projectiles page'])
  for (const id of ids) {
    const label = MOVE_IDS.get(id)?.label ?? id
    if (!heldStates(id).length) out.push(['error', `${label} is the opponent's, so it can't fire the shot: untick it on the Projectiles page`])
    else if (NO_MOTION.has(id)) out.push(['error', `${label} is never played by the game, so it can't fire the shot: untick it on the Projectiles page`])
  }
  if (ids.length > SHOT_MOVES_MAX) out.push(['error', `the shot is fired by ${ids.length} moves, more than ${SHOT_MOVES_MAX}: untick some on the Projectiles page`])
  return out
}

export function grenadeTakenBones(c: Character): Map<number, string> {
  const taken = baseTakenBones(c)
  c.props.forEach((p, i) => taken.set(p.bone, `prop ${i + 1}`))
  return taken
}

// Checks that need no skeleton; patch.ts checks the bone is a prop bone.
export function grenadeProblems(c: Character): Problem[] {
  const g = c.grenade
  if (!g) return []
  const out: Problem[] = []
  const name = `the grenade on game bone ${g.bone}`
  const taken = grenadeTakenBones(c)
  if (taken.has(g.bone)) out.push(['error', `${name} is ${taken.get(g.bone)}'s bone too: pick another bone on the Projectiles page`])
  if (!c.mapping.has(g.bone) && !c.materials.some((m) => m.include && m.bind === g.bone)) out.push(['error', `nothing is fixed to game bone ${g.bone} to be the grenade: fix it to the bone on the Materials page`])
  if (!g.moves.length) out.push(['warning', `${name} is never thrown: pick the moves that throw it on the Projectiles page`])
  for (const id of g.moves) {
    const label = MOVE_IDS.get(id)?.label ?? id
    if (!heldStates(id).length) out.push(['error', `${label} is the opponent's, so it can't throw the grenade: untick it on the Projectiles page`])
    else if (NO_MOTION.has(id)) out.push(['error', `${label} is never played by the game, so it can't throw the grenade: untick it on the Projectiles page`])
  }
  if (g.moves.length > GRENADE_THROWS) out.push(['error', `the grenade is thrown by ${g.moves.length} moves, more than ${GRENADE_THROWS}: untick some on the Projectiles page`])
  return out
}

// Game bones the gun or the baton uses.
function baseTakenBones(c: Character): Map<number, string> {
  const g = gunOf(c), taken = new Map<number, string>()
  if (g) {
    taken.set(gunBone(c.base, g.side), 'the gun')
    if (g.swap) taken.set(swapBone(c.base, g.side), "what swaps into the gun's holster")
  }
  if (c.base === 'daredevil') taken.set(BATON, "Daredevil's baton")
  if (c.baseMoves.grip?.hand === 'left') taken.set(LEFT_BATON, 'the baton in the left hand')
  return taken
}

// Game bones that something other than a prop already uses, and what uses them.
export function propTakenBones(c: Character): Map<number, string> {
  const taken = baseTakenBones(c)
  if (c.grenade) taken.set(c.grenade.bone, 'the grenade')
  return taken
}

// Checks that need no skeleton; build/props.ts does the rest.
export function propProblems(c: Character): Problem[] {
  const out: Problem[] = []
  if (!c.props.length) return out
  if (c.props.length > PROPS_MAX) out.push(['error', `at most ${PROPS_MAX} props can be held: remove some on the Moves page`])
  const taken = propTakenBones(c)
  let states = 0, grips = 0
  c.props.forEach((p, i) => {
    const name = `the prop on game bone ${p.bone}`
    if (taken.has(p.bone)) out.push(['error', `${name} is ${taken.get(p.bone)}'s bone too: pick another bone on the Moves page`])
    taken.set(p.bone, `prop ${i + 1}`)
    if (!c.mapping.has(p.bone) && !c.materials.some((m) => m.include && m.bind === p.bone)) out.push(['error', `nothing is fixed to game bone ${p.bone} to be a prop: fix it to the bone on the Materials page`])
    const ids = Object.keys(p.moves)
    if (!ids.length) out.push(['warning', `${name} is never held: pick the moves that hold it on the Moves page`])
    for (const id of ids) {
      const held = heldStates(id).length
      if (!held) out.push(['error', `${MOVE_IDS.get(id)?.label ?? id} is the opponent's, so ${name} can't be held in it: untick it on the Moves page`])
      else if (NO_MOTION.has(id)) out.push(['error', `${MOVE_IDS.get(id)?.label ?? id} is never played by the game, so ${name} can't be held in it: remove it on the Moves page`])
      states += held
      if (p.moves[id]) grips++
    }
  })
  if (states > PROP_STATES_MAX) out.push(['error', `props are held in ${states} motions, more than ${PROP_STATES_MAX}: untick some moves on the Moves page`])
  if (grips > PROP_GRIPS_MAX) out.push(['error', `props have ${grips} grips of their own, more than ${PROP_GRIPS_MAX}: hold some as modeled on the Moves page`])
  return out
}

function readGunSound(v: unknown, what: string): GunSound {
  const ref = str(v, what, 20)!
  const m = GUN_SOUND.exec(ref)
  if (!m || Number(m[1]) > 0xffff || Number(m[2]) > 0xffffffff) throw new LabError(`manifest: ${what} is a sound event and its variant, like 116:3`)
  return [Number(m[1]), Number(m[2])]
}

function readLaser(v: unknown): Laser {
  const d = defaultLaser()
  const l = keys(v, ['color', 'alt_color', 'bone', 'position', 'damage', 'range'], 'z_button.laser')
  const bone = typed<string>(l.bone ?? d.bone, 'string', 'z_button.laser.bone')
  if (!PROJECTILE_BONES.includes(bone)) throw new LabError(`manifest: z_button.laser.bone is one of ${PROJECTILE_BONES.join(', ')}`)
  const at = typed<unknown[]>(l.position ?? laserDefault(bone), 'array', 'z_button.laser.position')
  if (at.length !== 3) throw new LabError('manifest: z_button.laser.position is three numbers')
  return {
    color: str(l.color ?? d.color, 'z_button.laser.color', 7, LASER_COLOR)!,
    alt_color: str(l.alt_color ?? d.alt_color, 'z_button.laser.alt_color', 7, LASER_COLOR)!,
    bone,
    position: at.map((x) => num(x, 'z_button.laser.position', ...LASER_POSITION, false)!) as [number, number, number],
    damage: num(l.damage ?? d.damage, 'z_button.laser.damage', ...LASER_DAMAGE, false, true)!,
    range: num(l.range ?? d.range, 'z_button.laser.range', ...LASER_RANGE, false, true)!,
  }
}

function readGun(v: unknown, what: string, files: Map<string, Uint8Array>, legacy = false): Gun {
  const g = keys(v, ['side', 'damage', 'energy', 'bullets', 'automatic', 'holster', 'swap', 'sound', 'burst', 'flash', 'cutscenes', ...(legacy ? ['drawn'] : [])], what)
  const side = str(g.side ?? 'right', `${what}.side`, 8)! as GunSide
  if (!GUN_SIDES.includes(side)) throw new LabError(`manifest: ${what}.side is right or left`)
  const h0 = keys(g.holster ?? {}, ['place', 'position', 'rotation'], `${what}.holster`)
  const place = str(h0.place ?? gunHip(side), `${what}.holster.place`, 16)! as GunPlace
  if (!GUN_PLACES.includes(place)) throw new LabError(`manifest: ${what}.holster.place is one of ${GUN_PLACES.join(', ')}`)
  const h = { ...gunHolster(side, place), ...Object.fromEntries(Object.entries(h0).filter(([, x]) => x !== undefined)) }
  const sw = g.swap !== undefined && g.swap !== null ? keys(g.swap, ['position', 'rotation'], `${what}.swap`) : null
  return {
    side,
    damage: num(g.damage ?? DEFAULT_DAMAGE, `${what}.damage`, GUN_DAMAGE[0], GUN_DAMAGE[1], false, true)!,
    energy: num(g.energy ?? DEFAULT_ENERGY, `${what}.energy`, GUN_ENERGY[0], GUN_ENERGY[1], false)!,
    bullets: num(g.bullets ?? DEFAULT_BULLETS, `${what}.bullets`, GUN_BULLETS[0], GUN_BULLETS[1], false, true)!,
    automatic: typed<boolean>(g.automatic ?? false, 'boolean', `${what}.automatic`),
    holster: { place, position: three(h.position, `${what}.holster.position`, HOLSTER_POSITION), rotation: three(h.rotation, `${what}.holster.rotation`, HOLSTER_ROTATION) },
    ...(sw ? { swap: { position: three(sw.position ?? h.position, `${what}.swap.position`, HOLSTER_POSITION), rotation: three(sw.rotation ?? h.rotation, `${what}.swap.rotation`, HOLSTER_ROTATION) } } : {}),
    ...(g.sound !== undefined && g.sound !== null ? { sound: readGunSound(g.sound, `${what}.sound`) } : {}),
    ...(g.burst !== undefined && g.burst !== null ? { burst: readGunBurst(g.burst, `${what}.burst`, files) } : {}),
    ...(g.flash !== undefined && g.flash !== null && g.flash !== false ? { flash: readGunFlash(g.flash, `${what}.flash`) } : {}),
    ...(typed<boolean>(g.cutscenes ?? false, 'boolean', `${what}.cutscenes`) ? { cutscenes: true as const } : {}),
  }
}

function readGunFlash(v: unknown, what: string): GunFlash {
  if (v === true) return true
  const f = keys(v, ['color', 'alt_color'], what)
  return { color: str(f.color, `${what}.color`, 7, LASER_COLOR)!, alt_color: str(f.alt_color ?? f.color, `${what}.alt_color`, 7, LASER_COLOR)! }
}

function readGunBurst(v: unknown, what: string, files: Map<string, Uint8Array>): GunBurst {
  const b = keys(v, ['pellets', 'spread', 'cooldown', 'reload'], what)
  const out: GunBurst = {
    pellets: num(b.pellets, `${what}.pellets`, GUN_PELLETS[0], GUN_PELLETS[1], false, true)!,
    spread: num(b.spread, `${what}.spread`, GUN_SPREAD[0], GUN_SPREAD[1], false)!,
    cooldown: num(b.cooldown, `${what}.cooldown`, GUN_COOLDOWN[0], GUN_COOLDOWN[1], false)!,
  }
  if (b.reload !== undefined && b.reload !== null) {
    const r = keys(b.reload, ['file', 'clip'], `${what}.reload`)
    const file = str(r.file, `${what}.reload.file`, 80, ANIM_FILE)!
    if (!files.has(file)) throw new LabError(`manifest: ${what}.reload names ${file}, which the file lacks`)
    out.reload = { file, clip: str(r.clip, `${what}.reload.clip`, 200)! }
  }
  return out
}

function readDamage(v: unknown, files: Map<string, Uint8Array>): Record<ZCostume, string[]> {
  const out = noDamage()
  if (v === undefined || v === null) return out
  const dm = keys(v, [...Z_COSTUMES], "a material's damage")
  for (const k of Z_COSTUMES) {
    if (dm[k] === undefined) continue
    const list = typed<unknown[]>(dm[k], 'array', `material damage.${k}`)
    if (list.length !== DAMAGE_STAGES) throw new LabError(`manifest: a material's damage.${k} has ${DAMAGE_STAGES} stages`)
    out[k] = list.map((v0) => {
      const s = str(v0, `material damage.${k}`, 80)!
      if (s.startsWith('hue:')) num(/^hue:-?\d{1,3}(\.\d+)?$/.test(s) ? parseFloat(s.slice(4)) : null, 'damage hue', -360, 360, false)
      else if (damageMember(s)) {
        if (!MEMBER.test(s) || !s.startsWith('textures/')) throw new LabError(`manifest: a material's damage.${k} texture is not valid`)
        if (!files.has(s)) throw new LabError(`manifest: a material's damage.${k} names ${s}, which the file lacks`)
      }
      return s
    })
  }
  return out
}

function upgrade(m: Record<string, unknown>): Record<string, unknown> {
  const v = m.version
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new LabError('not a valid .imperfect file (no version)')
  if (v > VERSION) throw new LabError(`this file needs a newer ImperfectLab (format version ${v}; this one reads ${VERSION})`)
  return m
}

export function fromManifest(m0: unknown, files: Map<string, Uint8Array>): Character {
  const m = keys(m0, ['format', 'version', 'game', 'generator', 'character', 'base', 'credits', 'model', 'aura', 'flames', 'trails', 'eyes', 'cloth', 'blood', 'projectile', 'stats', 'ui', 'base_moves', 'moves', 'move_effects', 'move_lines', 'move_reach', 'move_idle', 'move_anims', 'move_anim_files', 'cutscenes', 'sounds', 'z_button', 'props', 'added_projectiles', 'gun', 'files'], 'the manifest')
  if (m.format !== FORMAT) throw new LabError('not a .imperfect file')
  upgrade(m)
  if (m.game !== GAME) throw new LabError(`this file is for ${m.game}, not ${GAME}`)
  const c = newCharacter()
  const ch = keys(m.character, ['internal_name', 'display_name', 'name_color'], 'character')
  c.internalName = str(ch.internal_name, 'internal_name', 10, INTERNAL)!
  c.displayName = str(ch.display_name, 'display_name', 16, DISPLAY)!
  c.nameColor = color(ch.name_color ?? '#FFFFFF', 'name_color')
  c.base = str(m.base, 'base', 20)!
  if (!Object.hasOwn(BASES, c.base)) throw new LabError(`manifest: unknown base character ${JSON.stringify(c.base)}`)
  const cr = keys(m.credits ?? {}, ['author', 'description', 'assets'], 'credits')
  const assets = typed<unknown[]>(cr.assets ?? [], 'array', 'credits.assets').slice(0, 32)
  c.credits = {
    author: str(cr.author ?? '', 'credits.author', 200)!,
    description: str(cr.description ?? '', 'credits.description', 4000)!,
    assets: assets.map((a) => {
      const o = keys(a, ['what', 'by', 'license', 'url'], 'credits.assets')
      return { what: str(o.what ?? '', 'credits.assets', 500)!, by: str(o.by ?? '', 'credits.assets', 500)!,
        license: str(o.license ?? '', 'credits.assets', 500)!, url: str(o.url ?? '', 'credits.assets', 500)! }
    }),
  }
  const mo = keys(m.model ?? {}, ['mapping', 'overrides', 'fit', 'size', 'materials', 'damage_stages', 'cel'], 'model')
  const mapping = typed<Record<string, unknown>>(mo.mapping ?? {}, 'object', 'model.mapping')
  if (Object.keys(mapping).length > 256) throw new LabError('manifest: the mapping is too long')
  for (const [k, v] of Object.entries(mapping)) {
    if (!/^\d{1,3}$/.test(k)) throw new LabError('manifest: model.mapping keys are game bone numbers')
    c.mapping.set(parseInt(k, 10), str(v, 'model.mapping', 200)!)
  }
  const overrides = typed<Record<string, unknown>>(mo.overrides ?? {}, 'object', 'model.overrides')
  if (Object.keys(overrides).length > 512) throw new LabError('manifest: too many overrides')
  for (const [k, v] of Object.entries(overrides)) c.overrides.set(str(k, 'model.overrides', 200)!, num(v, 'model.overrides', 0, 255, true, true)!)
  const fit = keys(mo.fit ?? {}, ['scale', 'torso_squash', 'flip', 'floor_from_mesh'], 'model.fit')
  c.fit = {
    scale: num(fit.scale, 'fit.scale', 0.0001, 10000.0),
    torso_squash: typed<boolean>(fit.torso_squash ?? true, 'boolean', 'fit.torso_squash'),
    flip: typeof fit.flip === 'boolean' ? fit.flip : null,
    floor_from_mesh: typed<boolean>(fit.floor_from_mesh ?? false, 'boolean', 'fit.floor_from_mesh'),
  }
  c.size = num(mo.size, 'model.size', SIZE[0], SIZE[1]) ?? 1
  const mats = typed<unknown[]>(mo.materials ?? [], 'array', 'model.materials')
  if (mats.length > 16) throw new LabError('manifest: at most 16 materials')
  for (const d0 of mats) {
    const d = keys(d0, ['gltf_material', 'name', 'include', 'suffix', 'size', 'two_sided', 'texture', 'alt', 'bind', 'damage', 'finish', 'cel'], 'a material')
    const size = typed<unknown[]>(d.size ?? [256, 256], 'array', 'material size')
    if (size.length !== 2 || size.some((s) => num(s, 'material size', 8, 1024, false, true)! & ((s as number) - 1))) {
      throw new LabError('manifest: material sizes are powers of two from 8 to 1024')
    }
    const tex = str(d.texture, 'material texture', 80, MEMBER, true)
    const alt = str(d.alt ?? 'same', 'material alt', 80)!
    if (alt !== 'same' && !alt.startsWith('hue:') && !MEMBER.test(alt)) throw new LabError("manifest: a material's alt texture is not valid")
    if (alt.startsWith('hue:')) num(/^hue:-?\d{1,3}(\.\d+)?$/.test(alt) ? parseFloat(alt.slice(4)) : null, 'alt hue', -360, 360, false)
    c.materials.push({
      gltfMaterial: num(d.gltf_material, 'gltf_material', 0, 255, false, true)!,
      name: str(d.name ?? '', 'material name', 100)!,
      include: Boolean(d.include ?? true),
      suffix: str(d.suffix ?? '', 'material suffix', 8, SUFFIX)!,
      size: [size[0] as number, size[1] as number],
      twoSided: Boolean(d.two_sided ?? false),
      texture: tex,
      alt,
      bind: num(d.bind, 'material bind', 0, 255, true, true),
      damage: readDamage(d.damage, files),
      finish: readFinish(d.finish),
      cel: typed<boolean>(d.cel ?? true, 'boolean', 'material cel'),
    })
  }
  if (mo.damage_stages !== undefined) {
    const stages = typed<unknown[]>(mo.damage_stages, 'array', 'model.damage_stages')
    if (stages.length !== DAMAGE_STAGES) throw new LabError(`manifest: model.damage_stages has ${DAMAGE_STAGES} stages`)
    c.damageStages = stages.map((s0) => {
      const s = keys(s0, ['enabled', 'health'], 'a damage stage')
      return { enabled: typed<boolean>(s.enabled ?? false, 'boolean', 'damage stage enabled'), health: num(s.health, 'damage stage health', ...DAMAGE_HEALTH, false, true)! }
    })
  }
  c.cel = readCel(mo.cel)
  const au = keys(m.aura ?? {}, ['mode', 'tint', 'color', 'alt_color', 'set', 'glint', 'off'], 'aura')
  c.aura = { mode: str(au.mode ?? 'base', 'aura.mode', 8)!, tint: str(au.tint ?? 'all', 'aura.tint', 8)!, color: color(au.color ?? '#40A0FF', 'aura.color'), alt_color: color(au.alt_color ?? '#50FF50', 'aura.alt_color') }
  if (!AURA_MODES.includes(c.aura.mode)) throw new LabError('manifest: unknown aura mode')
  if (!AURA_TINTS.includes(c.aura.tint)) throw new LabError('manifest: unknown aura tint')
  if (au.set !== undefined) {
    c.aura.set = str(au.set, 'aura.set', 8)!
    if (!AURA_SETS.includes(c.aura.set)) throw new LabError('manifest: unknown aura set')
    if (c.aura.set !== 'base' && c.aura.mode === 'swap') throw new LabError("manifest: an aura set can't be swapped")
  }
  if (au.glint !== undefined) c.aura.glint = readGlint(au.glint)
  const off = [...new Set(typed<unknown[]>(au.off ?? [], 'array', 'aura.off').map((n) => str(n, 'aura.off', 31, /^\w+$/)!))]
  if (off.length) c.aura.off = off
  const fl = keys(m.flames ?? {}, ['parts', 'body', 'color', 'alt_color', 'size', 'base_effect'], 'flames')
  const parts = typed<unknown[]>(fl.parts ?? [], 'array', 'flames.parts').map((p) => str(p, 'flames.parts', 10)!)
  for (const p of parts) if (!FLAME_PARTS.includes(p)) throw new LabError(`manifest: unknown flame part ${JSON.stringify(p)}`)
  c.flames = {
    parts: FLAME_PARTS.filter((p) => parts.includes(p)),
    body: typed<boolean>(fl.body ?? false, 'boolean', 'flames.body'),
    color: fl.color === null || fl.color === undefined ? null : color(fl.color, 'flames.color'),
    alt_color: fl.alt_color === null || fl.alt_color === undefined ? null : color(fl.alt_color, 'flames.alt_color'),
    size: num(fl.size ?? 1, 'flames.size', FLAME_SIZE[0], FLAME_SIZE[1], false)!,
    base_effect: typed<boolean>(fl.base_effect ?? true, 'boolean', 'flames.base_effect'),
  }
  if (c.flames.body && c.flames.parts.length) throw new LabError('manifest: flames are on the whole body or on parts, not both')
  const tr = keys(m.trails ?? {}, ['parts', 'color', 'alt_color', 'length'], 'trails')
  const trailParts = typed<unknown[]>(tr.parts ?? [], 'array', 'trails.parts').map((p) => str(p, 'trails.parts', 10)!)
  for (const p of trailParts) if (!TRAIL_PARTS.includes(p)) throw new LabError(`manifest: unknown trail part ${JSON.stringify(p)}`)
  const dt = defaultTrails()
  c.trails = {
    parts: TRAIL_PARTS.filter((p) => trailParts.includes(p)),
    color: color(tr.color ?? dt.color, 'trails.color'),
    alt_color: color(tr.alt_color ?? dt.alt_color, 'trails.alt_color'),
    length: num(tr.length ?? dt.length, 'trails.length', ...TRAIL_LENGTH, false)!,
  }
  const de = defaultEyes()
  if (m.eyes === undefined) c.eyes = de
  else {
    const ey = keys(m.eyes, ['color', 'alt_color', 'size', 'position'], 'eyes')
    const at = typed<unknown[]>(ey.position ?? de.position, 'array', 'eyes.position')
    if (at.length !== 3) throw new LabError('manifest: eyes.position is three numbers')
    c.eyes = {
      on: true,
      color: color(ey.color ?? de.color, 'eyes.color'),
      alt_color: color(ey.alt_color ?? de.alt_color, 'eyes.alt_color'),
      size: num(ey.size ?? de.size, 'eyes.size', ...EYE_SIZE, false)!,
      position: at.map((v, i) => num(v, 'eyes.position', ...(i ? EYE_YZ : EYE_X), false)!) as [number, number, number],
    }
  }
  c.cloth = m.cloth === undefined ? defaultCloth() : readCloth(m.cloth, files)
  c.blood = null
  if (m.blood !== null && m.blood !== undefined) {
    const bl = keys(m.blood, ['color', 'alt_color'], 'blood')
    const one = color(bl.color, 'blood.color')
    c.blood = { color: one, alt_color: color(bl.alt_color ?? one, 'blood.alt_color') }
  }
  const dp = defaultProjectile()
  if (m.projectile === undefined) c.projectile = dp
  else if ((m.projectile as Record<string, unknown> | null)?.remove !== undefined) {
    const pr = keys(m.projectile, ['remove', 'melee'], 'projectile')
    if (typed<boolean>(pr.remove, 'boolean', 'projectile.remove') !== true) throw new LabError('manifest: projectile.remove is true or left out')
    c.projectile = { ...dp, remove: true, melee: typed<boolean>(pr.melee ?? false, 'boolean', 'projectile.melee') }
  } else {
    const pr = keys(m.projectile, ['base', 'color', 'alt_color', 'from', 'bone', 'position'], 'projectile')
    const donor = typed<string>(pr.base ?? dp.base, 'string', 'projectile.base')
    if (!(PROJECTILE_BASES as readonly string[]).includes(donor)) throw new LabError(`manifest: projectile.base is one of ${PROJECTILE_BASES.join(', ')}`)
    const from = typed<string>(pr.from ?? dp.from, 'string', 'projectile.from')
    if (!(PROJECTILE_FROM as readonly string[]).includes(from)) throw new LabError(`manifest: projectile.from is one of ${PROJECTILE_FROM.join(', ')}`)
    const bone = typed<string>(pr.bone ?? dp.bone, 'string', 'projectile.bone')
    if (!PROJECTILE_BONES.includes(bone)) throw new LabError(`manifest: projectile.bone is one of ${PROJECTILE_BONES.join(', ')}`)
    const at = typed<unknown[]>(pr.position ?? projectileDefault(bone, donor), 'array', 'projectile.position')
    if (at.length !== 3) throw new LabError('manifest: projectile.position is three numbers')
    c.projectile = {
      on: true,
      base: donor,
      color: color(pr.color ?? dp.color, 'projectile.color'),
      alt_color: color(pr.alt_color ?? dp.alt_color, 'projectile.alt_color'),
      from: from as ProjectileFrom,
      bone,
      position: at.map((v) => num(v, 'projectile.position', ...PROJECTILE_POSITION, false)!) as [number, number, number],
      remove: false,
      melee: false,
    }
  }
  const st = keys(m.stats ?? {}, ['display', 'gameplay'], 'stats')
  const disp = keys(st.display ?? defaultStats(), ['normal', 'alt'], 'stats.display')
  for (const k of ['normal', 'alt'] as const) {
    const v = typed<unknown[]>(disp[k], 'array', 'stats.display')
    if (v.length !== 6) throw new LabError('manifest: six display stats per costume')
    c.stats[k] = v.map((x) => num(x, 'a display stat', STAT_RANGE[0], STAT_RANGE[1], false, true)!)
  }
  const gp = keys(st.gameplay ?? {}, [...Object.keys(GAMEPLAY), 'lift', 'wire_swing', 'flight', 'low_energy_stun', 'range_grab', 'glide', 'wall_run_up', 'chained_dodge', ...WALL.map((w) => w.key)], 'stats.gameplay')
  c.gameplay = {}
  for (const [k, [lo, hi, integer]] of Object.entries(GAMEPLAY)) {
    if (gp[k] !== null && gp[k] !== undefined) (c.gameplay as Record<string, number>)[k] = num(gp[k], k, lo, hi, true, integer)!
  }
  if (gp.lift !== null && gp.lift !== undefined) {
    if (!LIFT.includes(gp.lift as string)) throw new LabError('manifest: lift is light, medium or heavy')
    c.gameplay.lift = gp.lift as string
  }
  if (gp.wire_swing !== null && gp.wire_swing !== undefined) c.gameplay.wire_swing = typed<boolean>(gp.wire_swing, 'boolean', 'wire_swing')
  if (gp.flight !== null && gp.flight !== undefined) {
    if (typed<boolean>(gp.flight, 'boolean', 'flight')) throw new LabError('manifest: flight can only be false, to turn off a base\'s flight')
    c.gameplay.flight = false
  }
  if (gp.range_grab !== null && gp.range_grab !== undefined) {
    if (typed<boolean>(gp.range_grab, 'boolean', 'range_grab')) throw new LabError('manifest: range_grab can only be false, to turn off a base\'s ranged pickup')
    c.gameplay.range_grab = false
  }
  if (gp.low_energy_stun !== null && gp.low_energy_stun !== undefined) c.gameplay.low_energy_stun = typed<boolean>(gp.low_energy_stun, 'boolean', 'low_energy_stun')
  for (const { key } of WALL) if (gp[key] !== null && gp[key] !== undefined && typed<boolean>(gp[key], 'boolean', key)) c.gameplay[key] = true
  if (gp.wall_run_up !== null && gp.wall_run_up !== undefined) {
    if (typed<boolean>(gp.wall_run_up, 'boolean', 'wall_run_up')) throw new LabError('manifest: wall_run_up can only be false, to keep a wall runner from running up walls')
    c.gameplay.wall_run_up = false
  }
  if (gp.chained_dodge !== null && gp.chained_dodge !== undefined) {
    if (typed<boolean>(gp.chained_dodge, 'boolean', 'chained_dodge')) throw new LabError('manifest: chained_dodge can only be false, to turn off a base\'s chained dodges')
    c.gameplay.chained_dodge = false
  }
  if (gp.glide !== null && gp.glide !== undefined && typed<boolean>(gp.glide, 'boolean', 'glide')) c.gameplay.glide = true
  const ui = keys(m.ui ?? {}, ['select', 'fade', 'strip_scale', 'ready_voice', 'banner', 'background'], 'ui')
  const sel = keys(ui.select ?? {}, [...POSES], 'ui.select')
  c.ui = {
    select: {},
    fade: num(ui.fade ?? 36, 'ui.fade', 0, 256, false, true)!,
    strip_scale: num(ui.strip_scale, 'ui.strip_scale', 0.01, 50.0),
    ready_voice: str(ui.ready_voice, 'ui.ready_voice', 80, VOICE, true),
    banner: Boolean(ui.banner ?? true),
    background: ui.background === null || ui.background === undefined ? null : color(ui.background, 'ui.background').slice(0, 7),
  }
  const voice = voiceFile(c)
  if (voice && !files.has(voice)) throw new LabError(`manifest: ui.ready_voice names ${voice}, which the file lacks`)
  for (const [pose, p0] of Object.entries(sel)) {
    const p = keys(p0, ['scale', 'anchor', 'glow'], 'ui.select.' + pose)
    const anchor = typed<unknown[]>(p.anchor, 'array', 'anchor')
    if (anchor.length !== 2) throw new LabError('manifest: an anchor is two numbers')
    c.ui.select[pose as Pose] = {
      scale: num(p.scale, 'scale', 0.001, 100.0, false)!,
      anchor: [num(anchor[0], 'anchor', -8192, 8192, false)!, num(anchor[1], 'anchor', -8192, 8192, false)!],
      glow: p.glow ? color(p.glow, 'glow') : null,
    }
  }
  const mv = keys(m.base_moves ?? {}, ['throw_reach', 'throw_cable', 'range_grab', 'holster', 'no_throw', 'air_throw', 'air_throw_reach', 'grip', 'shield_throw', 'throw_return', 'ricochet'], 'base_moves')
  c.baseMoves = {}
  const reach = num(mv.throw_reach, 'base_moves.throw_reach', THROW_REACH[0], THROW_REACH[1])
  if (reach !== null) c.baseMoves.throw_reach = reach
  if (mv.throw_cable !== null && mv.throw_cable !== undefined) c.baseMoves.throw_cable = typed<boolean>(mv.throw_cable, 'boolean', 'base_moves.throw_cable')
  if (mv.range_grab !== null && mv.range_grab !== undefined) c.baseMoves.range_grab = typed<boolean>(mv.range_grab, 'boolean', 'base_moves.range_grab')
  if (mv.air_throw !== null && mv.air_throw !== undefined && typed<boolean>(mv.air_throw, 'boolean', 'base_moves.air_throw')) c.baseMoves.air_throw = true
  const airReach = num(mv.air_throw_reach, 'base_moves.air_throw_reach', THROW_REACH[0], THROW_REACH[1])
  if (airReach !== null) c.baseMoves.air_throw_reach = airReach
  if (mv.throw_return !== null && mv.throw_return !== undefined && typed<boolean>(mv.throw_return, 'boolean', 'base_moves.throw_return')) c.baseMoves.throw_return = true
  if (mv.no_throw !== null && mv.no_throw !== undefined) {
    const v = str(mv.no_throw, 'base_moves.no_throw', 20)!
    if (!(NO_THROW as readonly string[]).includes(v)) throw new LabError(`manifest: base_moves.no_throw is one of ${NO_THROW.join(', ')}`)
    c.baseMoves.no_throw = v as NoThrow
  }
  if (mv.holster !== null && mv.holster !== undefined) {
    const h = keys(mv.holster, ['position', 'rotation', 'drawn'], 'base_moves.holster')
    c.baseMoves.holster = { position: three(h.position, 'base_moves.holster.position', HOLSTER_POSITION), rotation: three(h.rotation, 'base_moves.holster.rotation', HOLSTER_ROTATION) }
    if (h.drawn !== null && h.drawn !== undefined) {
      const drawn = drawnMoves(h.drawn, 'base_moves.holster.drawn')
      if (Object.keys(drawn).length) c.baseMoves.holster.drawn = drawn
    }
  }
  if (mv.grip !== null && mv.grip !== undefined) {
    const g = keys(mv.grip, ['hand', 'position', 'rotation'], 'base_moves.grip')
    const hand = str(g.hand ?? 'right', 'base_moves.grip.hand', 8)!
    if (!(GRIP_HANDS as readonly string[]).includes(hand)) throw new LabError(`manifest: base_moves.grip.hand is one of ${GRIP_HANDS.join(', ')}`)
    c.baseMoves.grip = { hand: hand as GripHand, position: three(g.position ?? [0, 0, 0], 'base_moves.grip.position', HOLSTER_POSITION), rotation: three(g.rotation ?? [0, 0, 0], 'base_moves.grip.rotation', HOLSTER_ROTATION) }
  }
  if (mv.shield_throw !== null && mv.shield_throw !== undefined) {
    const t = keys(mv.shield_throw, ['return'], 'base_moves.shield_throw')
    const how = str(t.return ?? 'physics', 'base_moves.shield_throw.return', 16)!
    if (!(SHIELD_RETURNS as readonly string[]).includes(how)) throw new LabError(`manifest: base_moves.shield_throw.return is one of ${SHIELD_RETURNS.join(', ')}`)
    c.baseMoves.shield_throw = { return: how as ShieldReturn }
  }
  if (mv.ricochet !== null && mv.ricochet !== undefined) {
    const t = keys(mv.ricochet, ['min_bounces', 'max_bounces', 'knockback', 'repeat_hits', 'debris', 'return_time', 'damage', 'trail'], 'base_moves.ricochet'), d = defaultRicochet()
    const min = num(t.min_bounces, 'base_moves.ricochet.min_bounces', RICOCHET_BOUNCES[0], RICOCHET_BOUNCES[1], true, true) ?? d.min_bounces
    const max = num(t.max_bounces, 'base_moves.ricochet.max_bounces', RICOCHET_BOUNCES[0], RICOCHET_BOUNCES[1], true, true) ?? Math.max(d.max_bounces, min)
    if (max < min) throw new LabError('manifest: base_moves.ricochet.max_bounces is at least min_bounces')
    const on = (k: 'knockback' | 'repeat_hits' | 'debris') => (t[k] === undefined || t[k] === null ? d[k] : typed<boolean>(t[k], 'boolean', `base_moves.ricochet.${k}`))
    c.baseMoves.ricochet = { min_bounces: min, max_bounces: max, knockback: on('knockback'), repeat_hits: on('repeat_hits'), debris: on('debris'), return_time: num(t.return_time, 'base_moves.ricochet.return_time', RICOCHET_RETURN[0], RICOCHET_RETURN[1]) ?? d.return_time }
    const hit = num(t.damage, 'base_moves.ricochet.damage', RICOCHET_DAMAGE[0], RICOCHET_DAMAGE[1], true, true)
    if (hit !== null) c.baseMoves.ricochet.damage = hit
    if (t.trail !== null && t.trail !== undefined) {
      const tr = keys(t.trail, ['color', 'alt_color'], 'base_moves.ricochet.trail'), one = color(tr.color ?? RICOCHET_TRAIL, 'base_moves.ricochet.trail.color')
      c.baseMoves.ricochet.trail = { color: one, alt_color: color(tr.alt_color ?? one, 'base_moves.ricochet.trail.alt_color') }
    }
  }
  for (const k of Object.keys(c.baseMoves)) {
    if (baseMovesOf(c.base).includes(k as keyof BaseMoves)) continue
    throw new LabError(k === 'range_grab' ? `manifest: base_moves.range_grab is for a base without the range grab, and ${BASES[c.base][0]} has it` : `manifest: base_moves.${k} only applies to a ${movesBases(k)} base`)
  }
  const moves = typed<Record<string, unknown>>(m.moves ?? {}, 'object', 'moves')
  c.moves = {}
  for (const [id, from] of Object.entries(moves)) {
    if (!MOVE_IDS.has(id)) throw new LabError(`manifest: unknown move ${JSON.stringify(id.slice(0, 40))}`)
    const key = str(from, `moves.${id}`, 20)!
    if (!Object.hasOwn(BASES, key)) throw new LabError(`manifest: moves.${id} names an unknown base character`)
    if (key === c.base) throw new LabError(`manifest: moves.${id} is taken from the base itself`)
    c.moves[id] = key
  }
  c.moveEffects = {}
  for (const [id, how] of Object.entries(typed<Record<string, unknown>>(m.move_effects ?? {}, 'object', 'move_effects'))) {
    if (!MOVE_EFFECTS.includes(how as MoveEffect)) throw new LabError(`manifest: move_effects.${id.slice(0, 40)} is theirs or none`)
    if (!c.moves[id]) throw new LabError(`manifest: move_effects names ${id.slice(0, 40)}, which is the base's own`)
    c.moveEffects[id] = how as MoveEffect
  }
  const ln = keys(m.move_lines ?? {}, ['color', 'alt_color'], 'move_lines')
  c.moveLines = {
    color: ln.color === null || ln.color === undefined ? null : color(ln.color, 'move_lines.color'),
    alt_color: ln.alt_color === null || ln.alt_color === undefined ? null : color(ln.alt_color, 'move_lines.alt_color'),
  }
  c.moveReach = {}
  for (const [id, v] of Object.entries(typed<Record<string, unknown>>(m.move_reach ?? {}, 'object', 'move_reach'))) {
    if (!MOVE_IDS.has(id)) throw new LabError(`manifest: unknown move ${JSON.stringify(id.slice(0, 40))}`)
    const r = keys(v, ['distance', 'limbs', 'hold'], `move_reach.${id}`)
    const out: MoveReach = {}
    const jump = JUMPS.includes(id)
    const [lo, hi] = jump ? JUMP_DISTANCE : DISTANCE
    // older files set how far a pickup's hand went
    const distance = PULLS.includes(id) ? null : num(r.distance, `move_reach.${id}.distance`, lo, hi)
    if (distance !== null) out.distance = distance
    if (r.hold !== null && r.hold !== undefined) {
      if (!jump) throw new LabError(`manifest: move_reach.${id}.hold is for the jumps only`)
      out.hold = typed<boolean>(r.hold, 'boolean', `move_reach.${id}.hold`)
    }
    if (r.limbs !== null && r.limbs !== undefined) {
      const limbs = typed<unknown[]>(r.limbs, 'array', `move_reach.${id}.limbs`)
      if (!limbs.length || limbs.some((l) => !LIMBS.includes(l as Limb)) || new Set(limbs).size !== limbs.length) {
        throw new LabError(`manifest: move_reach.${id}.limbs is a list of ${LIMBS.join(', ')}`)
      }
      out.limbs = limbs as Limb[]
    }
    c.moveReach[id] = out
  }
  c.moveIdle = []
  for (const id of typed<unknown[]>(m.move_idle ?? [], 'array', 'move_idle')) {
    if (typeof id !== 'string' || !MOVE_IDS.has(id) || id === 'Stand') throw new LabError(`manifest: unknown move ${JSON.stringify(String(id).slice(0, 40))} in move_idle`)
    if (c.moveIdle.includes(id)) throw new LabError(`manifest: move_idle names ${id} twice`)
    if (c.moves[id]) throw new LabError(`manifest: move_idle names ${id}, which is taken from another base`)
    c.moveIdle.push(id)
  }
  c.moveAnims = {}
  for (const [id, v] of Object.entries(typed<Record<string, unknown>>(m.move_anims ?? {}, 'object', 'move_anims'))) {
    const move = MOVE_IDS.get(id)
    if (!move) throw new LabError(`manifest: unknown move ${JSON.stringify(id.slice(0, 40))} in move_anims`)
    if (!animatable(move)) throw new LabError(`manifest: move_anims.${id} plays on the opponent too, so it can't take an imported animation`)
    if (c.moves[id] && !addedState(c, id)) throw new LabError(`manifest: move_anims names ${id}, which is taken from another base`)
    if (c.moveIdle.includes(id)) throw new LabError(`manifest: move_anims names ${id}, which plays the idle`)
    const a = keys(v, ['file', 'clip', 'states', 'timing', 'travel', 'shot'], `move_anims.${id}`)
    const file = str(a.file, `move_anims.${id}.file`, 80, ANIM_FILE)!
    if (!files.has(file)) throw new LabError(`manifest: move_anims.${id} names ${file}, which the file lacks`)
    c.moveAnims[id] = { file, clip: str(a.clip, `move_anims.${id}.clip`, 200)! }
    if (a.states !== undefined) {
      const states: Record<string, string> = {}
      for (const [state, clip] of Object.entries(typed<Record<string, unknown>>(a.states, 'object', `move_anims.${id}.states`))) {
        const own = move.states.find((s) => s === state)
        if (!own) throw new LabError(`manifest: move_anims.${id}.states names ${JSON.stringify(state.slice(0, 40))}, which isn't a state of ${id} (${move.states.join(', ')})`)
        states[own] = str(clip, `move_anims.${id}.states.${own}`, 200)!
      }
      if (Object.keys(states).length) c.moveAnims[id].states = states
    }
    if (a.timing !== undefined) {
      if (a.timing !== 'clip') throw new LabError(`manifest: move_anims.${id}.timing is 'clip' or left out`)
      c.moveAnims[id].timing = 'clip'
    }
    if (a.travel !== undefined) {
      if (a.travel !== 'base') throw new LabError(`manifest: move_anims.${id}.travel is 'base' or left out`)
      c.moveAnims[id].travel = 'base'
    }
    const shot = num(a.shot, `move_anims.${id}.shot`, 0, 10)
    if (shot !== null) c.moveAnims[id].shot = shot
  }
  c.moveAnimFiles = {}
  for (const [member, v] of Object.entries(typed<Record<string, unknown>>(m.move_anim_files ?? {}, 'object', 'move_anim_files'))) {
    if (!ANIM_FILE.test(member) || !files.has(member)) throw new LabError(`manifest: move_anim_files names ${JSON.stringify(member.slice(0, 80))}, which the file lacks`)
    const a = keys(v, ['turn'], `move_anim_files.${member}`)
    c.moveAnimFiles[member] = { turn: num(a.turn, `move_anim_files.${member}.turn`, -180, 180, false)! }
  }
  const cs = keys(m.cutscenes ?? {}, [...CUTSCENE_KINDS, 'audio', 'effects', 'animation'], 'cutscenes')
  c.cutscenes = { audio: {}, effects: {}, animation: {} }
  for (const kind of CUTSCENE_KINDS) {
    if (cs[kind] === undefined) continue
    const key = str(cs[kind], `cutscenes.${kind}`, 20)!
    if (!Object.hasOwn(BASES, key)) throw new LabError(`manifest: cutscenes.${kind} names an unknown base character`)
    if (key === c.base) throw new LabError(`manifest: cutscenes.${kind} is taken from the base itself`)
    c.cutscenes[kind] = key
  }
  for (const [slot, member] of Object.entries(typed<Record<string, unknown>>(cs.audio ?? {}, 'object', 'cutscenes.audio'))) {
    if (!CUTSCENE_SLOT.test(slot)) throw new LabError(`manifest: unknown cutscene audio ${JSON.stringify(slot.slice(0, 40))}`)
    if (member === null) {
      c.cutscenes.audio[slot] = null
      continue
    }
    const file = str(member, `cutscenes.audio.${slot}`, 80, AUDIO_MEMBER)!
    if (!files.has(file)) throw new LabError(`manifest: cutscenes.audio.${slot} names ${file}, which the file lacks`)
    c.cutscenes.audio[slot] = file
  }
  for (const [slot, member] of Object.entries(typed<Record<string, unknown>>(cs.animation ?? {}, 'object', 'cutscenes.animation'))) {
    if (!CUTSCENE_SLOT.test(slot)) throw new LabError(`manifest: unknown cutscene ${JSON.stringify(slot.slice(0, 40))} in cutscenes.animation`)
    const file = str(member, `cutscenes.animation.${slot}`, 80, ANIMATION_MEMBER)!
    if (!files.has(file)) throw new LabError(`manifest: cutscenes.animation.${slot} names ${file}, which the file lacks`)
    c.cutscenes.animation[slot] = file
  }
  // a list of kinds is the first form, all `theirs`
  const fx = Array.isArray(cs.effects) ? Object.fromEntries(cs.effects.map((k) => [k, 'theirs'])) : (cs.effects ?? {})
  if (Array.isArray(cs.effects) && Object.keys(fx).length !== cs.effects.length) throw new LabError('manifest: cutscenes.effects repeats a kind')
  for (const [kind, how] of Object.entries(keys(fx, [...CUTSCENE_KINDS], 'cutscenes.effects'))) {
    if (!CUTSCENE_EFFECTS.includes(how as CutsceneEffects)) throw new LabError(`manifest: cutscenes.effects.${kind} is theirs or none`)
    if (c.cutscenes[kind as CutsceneKind] === undefined) throw new LabError(`manifest: cutscenes.effects names ${kind}, which is the base's own`)
    c.cutscenes.effects[kind as CutsceneKind] = how as CutsceneEffects
  }
  const sounds = typed<Record<string, unknown>>(m.sounds ?? {}, 'object', 'sounds')
  c.sounds = {}
  for (const [slot, from] of Object.entries(sounds)) {
    if (!/^\d{1,3}$/.test(slot)) throw new LabError(`manifest: sounds has a bad sound index ${JSON.stringify(slot.slice(0, 10))}`)
    const d = keys(from, ['game', 'file'], `sounds.${slot}`)
    if ((d.game === undefined) === (d.file === undefined)) throw new LabError(`manifest: sounds.${slot} needs one of game and file`)
    if (d.game !== undefined) {
      const ref = str(d.game, `sounds.${slot}.game`, 20, GAME_SOUND)!
      if (!Object.hasOwn(BASES, ref.split(':')[0])) throw new LabError(`manifest: sounds.${slot} names an unknown base character`)
      c.sounds[slot] = { game: ref }
    } else {
      const file = str(d.file, `sounds.${slot}.file`, 80, SOUND_FILE)!
      if (!files.has(file)) throw new LabError(`manifest: sounds.${slot} names ${file}, which the file lacks`)
      c.sounds[slot] = { file }
    }
  }
  c.zButton = null
  if (m.z_button !== undefined && m.z_button !== null) {
    const z = keys(m.z_button, ['action', 'stealth', 'costume', 'stats', 'size', 'bullet', 'gun', 'laser', 'impersonate', 'requires'], 'z_button')
    if (z.action !== undefined && z.action !== 'stealth') throw new LabError('manifest: z_button.action can only be stealth, as older files have it')
    let stealth: ZButton['stealth'] = null
    if (z.stealth !== undefined || z.action === 'stealth') {
      const s = keys(z.stealth ?? {}, ['undetected', 'untouchable', 'visible'], 'z_button.stealth')
      stealth = {
        undetected: typed<boolean>(s.undetected ?? false, 'boolean', 'z_button.stealth.undetected'),
        untouchable: typed<boolean>(s.untouchable ?? false, 'boolean', 'z_button.stealth.untouchable'),
        visible: num(s.visible, 'z_button.stealth.visible', ...Z_VISIBLE),
      }
      if (!stealth.undetected && !stealth.untouchable && stealth.visible === null) throw new LabError('manifest: z_button.stealth needs at least one of undetected, untouchable and visible')
    }
    let costume: ZButton['costume'] = null
    if (z.costume !== undefined) {
      const co = keys(z.costume, [...Z_COSTUMES], 'z_button.costume')
      costume = { normal: {}, alt: {} }
      for (const k of Z_COSTUMES) {
        for (const [mat, v0] of Object.entries(typed<Record<string, unknown>>(co[k] ?? {}, 'object', `z_button.costume.${k}`))) {
          if (!/^\d{1,3}$/.test(mat) || Number(mat) > 255) throw new LabError(`manifest: z_button.costume.${k} has a bad material index`)
          const v = str(v0, `z_button.costume.${k}.${mat}`, 80)!
          if (v.startsWith('hue:')) num(/^hue:-?\d{1,3}(\.\d+)?$/.test(v) ? parseFloat(v.slice(4)) : null, 'z_button.costume hue', -360, 360, false)
          else if (zMember(v)) {
            if (!MEMBER.test(v) || !v.startsWith('textures/')) throw new LabError(`manifest: z_button.costume.${k}.${mat} is not valid`)
            if (!files.has(v)) throw new LabError(`manifest: z_button.costume.${k}.${mat} names ${v}, which the file lacks`)
          }
          costume[k][Number(mat)] = v
        }
      }
    }
    let stats: ZStats | null = null
    if (z.stats !== undefined) {
      const st = keys(z.stats, [...Z_STATS, 'lift'], 'z_button.stats')
      stats = {}
      for (const k of Z_STATS) {
        const [lo, hi, integer] = GAMEPLAY[k]
        const v = num(st[k], `z_button.stats.${k}`, lo, hi, true, integer)
        if (v !== null) stats[k] = v
      }
      if (st.lift !== undefined && st.lift !== null) {
        if (!LIFT.includes(st.lift as string)) throw new LabError('manifest: z_button.stats.lift is light, medium or heavy')
        stats.lift = st.lift as string
      }
      if (!Object.keys(stats).length) throw new LabError('manifest: z_button.stats needs at least one value')
    }
    const size = num(z.size, 'z_button.size', ...Z_SIZE)
    const bullet = num(z.bullet, 'z_button.bullet', ...Z_SLOW)
    const gun = z.gun !== undefined && z.gun !== null ? readGun(z.gun, 'z_button.gun', files) : null
    const laser = z.laser !== undefined && z.laser !== null ? readLaser(z.laser) : null
    let impersonate: Impersonate | null = null
    if (z.impersonate !== undefined && z.impersonate !== null) {
      const im = keys(z.impersonate, [...IMPERSONATE_PARTS], 'z_button.impersonate')
      impersonate = { moves: false, model: false, stats: false }
      for (const k of IMPERSONATE_PARTS) {
        if (im[k] !== undefined && im[k] !== true) throw new LabError(`manifest: z_button.impersonate.${k} is true or left out`)
        impersonate[k] = im[k] === true
      }
      if (!IMPERSONATE_PARTS.some((k) => impersonate![k])) throw new LabError('manifest: z_button.impersonate needs at least one of moves, model and stats')
    }
    if (!stealth && !costume && !stats && size === null && bullet === null && !gun && !laser && !impersonate) throw new LabError('manifest: z_button needs at least one of stealth, costume, stats, size, bullet, gun, laser and impersonate')
    const requires = keys(z.requires ?? {}, ['energy'], 'z_button.requires')
    c.zButton = { stealth, costume, stats, size, bullet, gun, laser, impersonate, requires: {} }
    if (requires.energy !== undefined) {
      const e = keys(requires.energy, ['seconds', 'regen'], 'z_button.requires.energy')
      c.zButton.requires.energy = { seconds: num(e.seconds, 'z_button.requires.energy.seconds', ...Z_SECONDS, false)!, regen: typed<boolean>(e.regen ?? false, 'boolean', 'z_button.requires.energy.regen') }
    }
  }
  // an earlier build's gun, drawn with R
  if (m.gun !== undefined && m.gun !== null) {
    if (c.zButton?.gun) throw new LabError('manifest: the gun is in z_button.gun, not also gun')
    const gun = readGun(m.gun, 'gun', files, true)
    c.zButton = c.zButton ? { ...c.zButton, gun } : { stealth: null, costume: null, stats: null, size: null, bullet: null, gun, laser: null, impersonate: null, requires: {} }
  }
  c.props = m.props === undefined || m.props === null ? [] : readProps(m.props)
  const added = m.added_projectiles === undefined || m.added_projectiles === null ? {} : keys(m.added_projectiles, ['grenade', 'shot'], 'added_projectiles')
  c.grenade = added.grenade === undefined || added.grenade === null ? null : readGrenade(added.grenade)
  c.shot = added.shot === undefined || added.shot === null ? null : readShot(added.shot)
  c.glb = files.get('model/model.glb') ?? null
  files.delete('model/model.glb')
  c.files = files
  return c
}

export function load(data: Uint8Array): Character {
  const infos = listZip(data)
  if (infos.length > MAX_MEMBERS) throw new LabError('the file has too many members')
  let total = 0
  for (const info of infos) {
    const name = info.name
    if (info.isDir || name.includes('\\') || name.startsWith('/') || name.split('/').includes('..') || !MEMBER.test(name)) {
      throw new LabError(`the file contains an unexpected member: ${JSON.stringify(name.slice(0, 80))}`)
    }
    total += info.size
    if (total > MAX_TOTAL) throw new LabError(`the file is too large once unpacked (more than ${megabytes(MAX_TOTAL)})`)
    if (info.size > 1 << 20 && info.size > MAX_RATIO * Math.max(info.compressedSize, 1)) throw new LabError(`a member compresses suspiciously well: ${name}`)
  }
  const names = infos.map((i) => i.name)
  if (new Set(names).size !== names.length) throw new LabError('the file has duplicate members')
  if (!names.includes('manifest.json')) throw new LabError('the file has no manifest.json')
  const raw = new Map<string, Uint8Array>()
  for (const info of infos) raw.set(info.name, readEntry(data, info))
  let m: unknown
  try {
    m = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw.get('manifest.json')!))
  } catch {
    throw new LabError('manifest.json is not valid JSON')
  }
  raw.delete('manifest.json')
  if (!isObj(m)) throw new LabError('manifest.json is not an object')
  const hashes = typed<Record<string, unknown>>(m.files ?? {}, 'object', 'files')
  const listed = Object.keys(hashes).sort(), present = [...raw.keys()].sort()
  if (listed.length !== present.length || listed.some((k, i) => k !== present[i])) throw new LabError("the manifest's file list does not match the archive")
  for (const [name, body] of raw) {
    if (sha(body) !== hashes[name]) throw new LabError(`${name} is damaged (its checksum does not match)`)
    checkMember(name, body)
  }
  return fromManifest(m, raw)
}

export function checkMember(name: string, body: Uint8Array) {
  if (name.endsWith('.png')) {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    if (body.length < 8 || sig.some((b, i) => body[i] !== b)) throw new LabError(`${name} is not a PNG image`)
    const [w, h] = pngSize(body)
    if (!(w > 0 && w <= MAX_IMAGE_SIDE && h > 0 && h <= MAX_IMAGE_SIDE)) throw new LabError(`${name} is larger than ${MAX_IMAGE_SIDE} pixels a side`)
  } else if (name.endsWith('.asf')) {
    try {
      asftool.check(body, MAX_AUDIO_SECONDS)
    } catch (e) {
      throw new LabError(`${name}: ${(e as Error).message}`)
    }
  } else if (name.endsWith('.dsp')) {
    try {
      readDsp(body, MAX_SOUND_SECONDS)
    } catch (e) {
      throw new LabError(`${name}: ${(e as Error).message}`)
    }
  } else if (name.endsWith('.glb')) {
    if (body.length < 20 || body[0] !== 0x67 || body[1] !== 0x6c || body[2] !== 0x54 || body[3] !== 0x46) throw new LabError(`${name} is not a GLB model`)
  }
}

export function image(body: Uint8Array): RgbaImage {
  return decodeImage(body)
}

export function png(im: RgbaImage): Uint8Array {
  return encodePng(im)
}

function stableJson(v: unknown, indent: number, depth = 0): string {
  const pad = (d: number) => '\n' + ' '.repeat(indent * d)
  if (v === null || v === undefined) return 'null'
  if (Array.isArray(v)) {
    if (!v.length) return '[]'
    return '[' + v.map((x) => pad(depth + 1) + stableJson(x, indent, depth + 1)).join(',') + pad(depth) + ']'
  }
  if (isObj(v)) {
    const ks = Object.keys(v).filter((k) => v[k] !== undefined).sort()
    if (!ks.length) return '{}'
    return '{' + ks.map((k) => pad(depth + 1) + JSON.stringify(k) + ': ' + stableJson(v[k], indent, depth + 1)).join(',') + pad(depth) + '}'
  }
  return JSON.stringify(v)
}

export function save(c: Character): Uint8Array {
  const m = manifest(c)
  const files = new Map(c.files)
  if (c.glb !== null) files.set('model/model.glb', c.glb)
  const members: [string, Uint8Array][] = [['manifest.json', utf8(stableJson(m, 1))]]
  for (const [name, body] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) members.push([name, body])
  for (const [name] of members) if (!MEMBER.test(name)) throw new LabError(`cannot store ${name} in a .imperfect file`)
  return writeZip(members)
}

export function slimGlb(data: Uint8Array, keepImages: Set<number>): Uint8Array {
  const g = new GLB(data)
  const j: Json = structuredClone(g.j)
  delete j.animations
  const baseTex = (mat: Json) => [mat.pbrMetallicRoughness?.baseColorTexture, mat.extensions?.KHR_materials_pbrSpecularGlossiness?.diffuseTexture]
  for (const mat of j.materials ?? []) {
    for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete mat[k]
    if (mat.pbrMetallicRoughness) delete mat.pbrMetallicRoughness.metallicRoughnessTexture
    const sg = mat.extensions?.KHR_materials_pbrSpecularGlossiness
    if (sg) delete sg.specularGlossinessTexture
  }
  const usedTex = new Set<number>()
  for (const mat of j.materials ?? []) {
    for (const t of baseTex(mat)) {
      if (t === undefined || t === null) continue
      if (keepImages.has(j.textures[t.index].source)) usedTex.add(t.index)
      else {
        if (mat.pbrMetallicRoughness) delete mat.pbrMetallicRoughness.baseColorTexture
        const sg = mat.extensions?.KHR_materials_pbrSpecularGlossiness
        if (sg) delete sg.diffuseTexture
      }
    }
  }
  const sortedTex = [...usedTex].sort((a, b) => a - b)
  const texMap = new Map(sortedTex.map((old, i) => [old, i]))
  const sources = [...new Set(sortedTex.map((t) => j.textures[t].source).filter((s: unknown) => s !== undefined && s !== null))].sort((a, b) => (a as number) - (b as number)) as number[]
  const imgMap = new Map(sources.map((old, i) => [old, i]))
  j.textures = sortedTex.map((t) => {
    const out = { ...j.textures[t] }
    const s = imgMap.get(j.textures[t].source)
    if (s === undefined) out.source = null
    else out.source = s
    return out
  })
  j.images = sources.map((i) => j.images[i])
  for (const mat of j.materials ?? []) for (const t of baseTex(mat)) if (t !== undefined && t !== null) t.index = texMap.get(t.index)
  for (const k of ['textures', 'images']) if (!j[k].length) delete j[k]
  const usedAcc = new Set<number>()
  for (const mesh of j.meshes ?? []) {
    for (const p of mesh.primitives) {
      for (const v of Object.values(p.attributes)) usedAcc.add(v as number)
      if (p.indices !== undefined) usedAcc.add(p.indices)
      delete p.targets
    }
  }
  for (const sk of j.skins ?? []) if (sk.inverseBindMatrices !== undefined) usedAcc.add(sk.inverseBindMatrices)
  const accOrder = [...usedAcc].sort((a, b) => a - b)
  const accMap = new Map(accOrder.map((old, i) => [old, i]))
  const accessors = accOrder.map((i) => ({ ...j.accessors[i] }))
  const views = [...new Set([...accessors.filter((a) => a.bufferView !== undefined).map((a) => a.bufferView),
    ...(j.images ?? []).filter((im: Json) => im.bufferView !== undefined).map((im: Json) => im.bufferView)])].sort((a, b) => a - b) as number[]
  const viewMap = new Map(views.map((old, i) => [old, i]))
  const parts: Uint8Array[] = []
  let blobLen = 0
  const newViews = views.map((v) => {
    const bv = { ...j.bufferViews[v] }
    const pad = (4 - (blobLen % 4)) % 4
    if (pad) {
      parts.push(new Uint8Array(pad))
      blobLen += pad
    }
    const off = bv.byteOffset ?? 0
    parts.push(g.bin.subarray(off, off + bv.byteLength))
    bv.byteOffset = blobLen
    bv.buffer = 0
    blobLen += bv.byteLength
    return bv
  })
  for (const a of accessors) if (a.bufferView !== undefined) a.bufferView = viewMap.get(a.bufferView)
  for (const im of j.images ?? []) if (im.bufferView !== undefined) im.bufferView = viewMap.get(im.bufferView)
  for (const mesh of j.meshes ?? []) {
    for (const p of mesh.primitives) {
      p.attributes = Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, accMap.get(v as number)]))
      if (p.indices !== undefined) p.indices = accMap.get(p.indices)
    }
  }
  for (const sk of j.skins ?? []) if (sk.inverseBindMatrices !== undefined) sk.inverseBindMatrices = accMap.get(sk.inverseBindMatrices)
  j.accessors = accessors
  j.bufferViews = newViews
  const tail = (4 - (blobLen % 4)) % 4
  if (tail) {
    parts.push(new Uint8Array(tail))
    blobLen += tail
  }
  j.buffers = [{ byteLength: blobLen }]
  let js = utf8(JSON.stringify(j))
  const jpad = (4 - (js.length % 4)) % 4
  if (jpad) {
    const padded = new Uint8Array(js.length + jpad).fill(0x20)
    padded.set(js)
    js = padded
  }
  const total = 12 + 8 + js.length + 8 + blobLen
  const out = new Uint8Array(total)
  const dv = new DataView(out.buffer)
  out.set([0x67, 0x6c, 0x54, 0x46])
  dv.setUint32(4, 2, true)
  dv.setUint32(8, total, true)
  dv.setUint32(12, js.length, true)
  dv.setUint32(16, 0x4e4f534a, true)
  out.set(js, 20)
  let o = 20 + js.length
  dv.setUint32(o, blobLen, true)
  dv.setUint32(o + 4, 0x004e4942, true)
  o += 8
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}