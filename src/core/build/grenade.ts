// Grenades (manifest `grenade`): a mesh on a prop bone, thrown as a bouncing projectile that explodes on contact or when its fuse runs out (game/grenade.s).
import { latin1 } from '../bytes'
import { LabError } from '../errors'
import { GRENADE_FIELD, GRENADE_PICK_VALUE, type GrenadeCharacter } from '../game/dol'
import * as R from '../game/roster'
import type { GameSource } from '../game/source'
import * as nfxtool from '../mnroi/nfxtool'
import type * as ngbtool from '../mnroi/ngbtool'
import type * as ngmtool from '../mnroi/ngmtool'
import * as nottool from '../mnroi/nottool'
import type { Vec3 } from '../model/glb'
import { MIRROR_EVENT, RETURN_EVENT } from './basemoves'
import type { Effects } from './effects'
import { FIRE, PICK, SPAWN, SPAWN_KIND } from './projectiles'
import * as shaders from './shaders'
import * as templates from './templates'

export const FIELD = GRENADE_FIELD
export const PICK_VALUE = GRENADE_PICK_VALUE
export const MARKER = 6 // 4 is the bone shots' and the shield's, 5 kept for a second gun
export const FUSE: [number, number] = [500, 10000]
export const DEFAULT_FUSE = 3000
export const DAMAGE: [number, number] = [1, 1000]
export const DEFAULT_DAMAGE = 10
export const DEFAULT_MOVES = ['SuperAttackFar', 'SuperJumpAttack']
const BACKSTOP = 2000 // game's own timer, a backstop well past the fuse
const LAUNCH_PICK = 0x50 // event 0x50: the launch effect is field 94 + this - 1
const LAUNCH_FIELD = 94
const QUIET_FIELDS = [95, 96, 97]

export interface Explosion {
  label: string
  template: string | null // null: the built-in frag grenade
  owner: string | null // the base whose bundle lends its textures first
}

export const EXPLOSIONS: Record<string, Explosion> = {
  grenade: { label: 'Frag grenade (fire, smoke and debris; burns)', template: null, owner: null },
  ironman: { label: "Iron Man's missile", template: 'exp_IronManMissile', owner: 'ironman' },
  humantorch: { label: "Human Torch's big fireball", template: 'exp_htFireballBig', owner: 'humantorch' },
  megalith: { label: "Megalith's missile", template: 'exp_megMissile', owner: 'megalith' },
  defcon: { label: "DefCon's mine", template: 'exp_dc1CrystalMine', owner: 'defcon' },
  magneto: { label: "Magneto's blast", template: 'exp_magProj', owner: 'magneto' },
  biohazard: { label: "Biohazard's slime splat", template: 'exp_bioHazProjExp', owner: 'biohazard' },
}
export const DEFAULT_EXPLOSION = 'grenade'

export const templateName = (internal: string, alt: boolean) => `proj_${internal}${alt ? 'Alt' : ''}Grenade`
export const explosionName = (internal: string) => `exp_${internal}Grenade`
export const modelName = (internal: string, alt: boolean) => `${internal}${alt ? 'Alt' : ''}Grenade.nod`
export const materialName = (internal: string, alt: boolean, suffix: string) => `${internal}${alt ? '_altgr' : '_gr'}${suffix}`

const P = { TIMER: 0x04, TYPE: 0x05, MOVETYPE: 0x06, COLLIDETYPE: 0x07, RADIUS: 0x08, MODEL: 0x0a, SOUNDTYPE: 0x12, EXPLOSION: 0x23, EFFECT1: 0x28,
  SOUND: 0x70, FLAGS: 0x4a, DAMAGE: 0x4b, DAMAGETYPE: 0x4c, DAMAGEFLAGS: 0x4d, PHYSICS: 0x5a, VELOCITY: 0x5c, ROTVEL: 0x5d, FRICTION: 0x5e, MASS: 0x61,
  ELASTICITY: 0x62 }
// 1 explode when the timer runs out, 2 on a fighter, 0x10000 as DefCon's mines
const FLAGS = 0x10003
const RADIUS = 0.12
const VELOCITY: Vec3 = [0, 16, 6] // just an arc
const EXPLOSION_DAMAGE = 30

function vVec([x, y, z]: Vec3): Uint8Array {
  const v = new Uint8Array(0x20)
  const dv = new DataView(v.buffer)
  dv.setFloat32(0, x, true)
  dv.setFloat32(4, y, true)
  dv.setFloat32(8, z, true)
  return v
}

export function template(internal: string, alt: boolean, damage: number, fuse: number, size: number): nottool.Template {
  const t = new nottool.Template(nottool.name32(templateName(internal, alt)), [], new Uint8Array([0]))
  t.set(0x00, nottool.vStr('_projectile'))
  t.set(P.TYPE, nottool.vInt(4))
  t.set(P.TIMER, nottool.vInt(fuse + BACKSTOP))
  t.set(P.COLLIDETYPE, nottool.vInt(1))
  t.set(P.RADIUS, nottool.vFloat(RADIUS * size))
  t.set(P.MOVETYPE, nottool.vInt(3))
  t.set(P.MODEL, nottool.vStr(modelName(internal, alt)))
  t.set(P.SOUNDTYPE, nottool.vInt(5))
  t.set(P.EXPLOSION, nottool.vStr(explosionName(internal)))
  t.set(P.FLAGS, nottool.vInt(FLAGS))
  t.set(P.DAMAGE, nottool.vInt(Math.round(damage)))
  t.set(P.DAMAGETYPE, nottool.vInt(0))
  t.set(P.DAMAGEFLAGS, nottool.vInt(0x210))
  t.set(P.PHYSICS, nottool.vInt(5))
  t.set(P.VELOCITY, vVec(VELOCITY))
  t.set(P.ROTVEL, vVec([6, 0, 0]))
  t.set(P.FRICTION, nottool.vFloat(4))
  t.set(P.MASS, nottool.vFloat(50))
  t.set(P.ELASTICITY, nottool.vFloat(0.35))
  return t
}

const CONTROLLER = nfxtool.TYPES.indexOf('controller'), PARTSYS = nfxtool.TYPES.indexOf('partsys'), DAMAGE_BLOCK = nfxtool.TYPES.indexOf('damage')
const HURT = ['radius0 7.5', 'decalscale 7.5', 'damagemin 30', 'force 600', 'decal 0', 'type 2', 'effect0 victimBurnStd', 'type_flags 0x81']
const FIREBALL = ['part_size1 9', 'part_size0 4.5', 'material ge_vol_explosion01', 'type_flags 0x1008083', 'endcol (255,255,255,255)', 'partfadeout 0.1',
  'zoffset 4.5', 'type_flags2 0x8000', 'area (3,3,1.5)', 'rotate_speed 22', 'coltype 2', 'spawn_delay 0.0', 'duration 0.4', 'max_particles 15', 'gravity -2']
const DEBRIS = ['material GE_debris_02', 'endcol (255,0,0,0)', 'max_particles 30', 'spawn_delay 0', 'part_life 2', 'partfadeout 0.7', 'velocity (0,0,43.3013)',
  'maxspread 0.4', 'rotate_speed 33', 'mass 22', 'type_flags 0x80491', 'flags 0x400000', 'priority 3', 'coltype 1']
const SMOKE = ['startcol (255,0,0,0)', 'material GE_PAR_smokeSprite', 'type_flags 0x1008041', 'rotate_speed 66', 'area (3,3,6)', 'area_type 10', 'duration 0.3',
  'part_size0 9', 'part_size1 9', 'modsize (1,1,5)', 'modflags 0x40000', 'type_flags2 0x1000', 'part_life 2.2']
const GLARE = ['startcol (255,255,160,66)', 'material GE_PAR_lensFlare_01_BW', 'type_flags 0x1008081', 'rotate_speed 33', 'area (3,3,6)', 'area_type 10',
  'duration 0.3', 'modsize (1,1,5)', 'modflags 0x40000', 'type_flags2 0x1000', 'part_life 1.5', 'endcol (0,255,255,47)', 'partfadeout 0.6', 'coltype 3']

function add(fx: Effects, type: number, body: string[], prefix: string): string {
  const same = fx.same(type, body)
  if (same) return same
  const [name] = fx.fresh(prefix)
  fx.append([new nfxtool.Block(type, name, [`${nfxtool.TYPES[type]} ${name}`, ...body, 'end'], true)])
  return name
}

// Frag grenade blast: burn damage over 7.5 m, a fireball, debris, smoke and a flash.
export function fragEffect(fx: Effects, internal: string): string {
  const prefix = `${fx.prefix(internal)}gr`
  const hurt = add(fx, DAMAGE_BLOCK, HURT, prefix)
  const smoke = add(fx, PARTSYS, SMOKE, prefix)
  const glare = add(fx, PARTSYS, GLARE, prefix)
  const cloud = add(fx, CONTROLLER, [`effectname ${smoke}`, `effectname ${glare}`], prefix)
  const fire = add(fx, PARTSYS, FIREBALL, prefix)
  const debris = add(fx, PARTSYS, DEBRIS, prefix)
  return add(fx, CONTROLLER, [`effectname ${hurt}`, `effectname ${cloud}`, `effectname ${fire}`, `effectname ${debris}`, 'priority 2', 'renderradius 20'], prefix)
}

export function explosionTemplate(T: R.Templates, fx: Effects, internal: string, key: string): [nottool.Template, string] {
  const e = EXPLOSIONS[key]
  if (!e) throw new LabError(`there is no grenade explosion ${key}`)
  if (!e.template) {
    const effect = fragEffect(fx, internal)
    const t = new nottool.Template(nottool.name32(explosionName(internal)), [], new Uint8Array([0]))
    t.set(0x00, nottool.vStr('_explosion'))
    t.set(P.EFFECT1, nottool.vStr(effect))
    t.set(P.SOUND, nottool.vInt(0))
    t.set(P.DAMAGE, nottool.vInt(EXPLOSION_DAMAGE))
    return [t, effect]
  }
  if (!T.has(e.template)) throw new LabError(`Global.not has no ${e.template} for the grenade's explosion`)
  const t = templates.clone(T.get(e.template), explosionName(internal))
  return [t, R.text(t.get(P.EFFECT1)) ?? '']
}

// The effect cache the explosion adds: only the frag grenade is new text, a game explosion is already in game.nfx.
export function bytes(fresh: () => Effects, key: string): number {
  if (EXPLOSIONS[key]?.template !== null) return 0
  const fx = fresh()
  const before = fx.used()
  fragEffect(fx, 'xx')
  return fx.used() - before
}

const textureNames = (src: GameSource, bundle: string) =>
  new Set(latin1(src.entry(`Bundles/${bundle}.ngt`)).split(/\s+/).filter(Boolean).map((n) => n.toLowerCase()))

// The textures the effect draws that neither every match nor the character's bundles load, each with a bundle to borrow it from.
export function borrowed(src: GameSource, base: R.BaseCharacter, fx: Effects, effect: string, owner: string | null): [string, string][] {
  const defs = shaders.blocks(src.entry('Materials/Shaders/definitions.nsa'))
  const drawn = fx.tree([effect]).flatMap((b) => b.lines.slice(1).map(nfxtool.tokens).filter((t) => t.length >= 2 && t[0].toLowerCase() === 'material')
    .map((t) => shaders.firstWord(defs.get(t[1].toLowerCase())?.get('texture')) || t[1]))
  const read = new Map<string, Set<string>>()
  const names = (b: string) => read.get(b) ?? read.set(b, textureNames(src, b)).get(b)!
  const have = new Set([...names('global'), ...names(base.bundle), ...names(base.altBundle)])
  const needed = [...new Map(drawn.map((t) => [t.toLowerCase(), t])).values()].filter((t) => !have.has(t.toLowerCase()))
  if (!needed.length) return []
  const order = [...new Set([owner, 'ironman', ...R.keys()].filter((k): k is string => Boolean(k)))]
  const bundles = order.flatMap((k) => {
    const b = new R.BaseCharacter(src, k, base.t)
    return [b.bundle, b.altBundle]
  })
  return needed.map((t) => {
    const from = bundles.find((b) => names(b).has(t.toLowerCase()))
    if (!from) throw new LabError(`the grenade's explosion draws ${t}, which no bundle has`)
    return [from, t]
  })
}

// Costume 1's template in each tuning slot, costume 2's in the last
export const fieldValues = (internal: string, slots: number): string[] =>
  Array.from({ length: slots }, (_, s) => templateName(internal, s === slots - 1))

// The first launch-effect field the base leaves empty and nothing else takes, for a throw with no flash.
export function quietIndex(filled: (fid: number) => boolean, taken: Iterable<number>): number | null {
  const skip = new Set(taken)
  const fid = QUIET_FIELDS.find((f) => !skip.has(f) && !filled(f))
  return fid === undefined ? null : fid - LAUNCH_FIELD
}

// The frame the grenade leaves the hand: the clip's shot time, else the move's own launch, else its first hit.
export function launchFrame(rec: ngbtool.Record, shot: number | null, hits: number[]): number {
  if (shot !== null) return Math.min(Math.max(shot, 0), rec.length)
  const fire = rec.events.find(([, t]) => t === FIRE)
  if (fire) return fire[0]
  const hit = rec.events.find(([, t]) => hits.includes(t))
  return hit ? hit[0] : Math.floor(rec.length / 2)
}

// Launches the grenade (field FIELD from the MARKER on its bone) at frame, in place of the move's own shots.
export function throwRecord(rec: ngbtool.Record, frame: number, quiet: number | null): ngbtool.Record {
  // a hit on an object skips to RETURN_EVENT, past the throw (fn_800E7A4C)
  const dropped = [FIRE, PICK, SPAWN, LAUNCH_PICK, RETURN_EVENT, MIRROR_EVENT]
  const kept = rec.events.filter(([, t]) => !dropped.includes(t))
  const events: ngbtool.Event[] = [...kept, [0, PICK, PICK_VALUE, 0], [0, SPAWN, MARKER, 0], ...(quiet !== null ? [[0, LAUNCH_PICK, quiet + 1, 0] as ngbtool.Event] : []),
    [frame, FIRE, 0, 0]]
  return { ...rec, events: events.sort((a, b) => a[0] - b[0]) }
}

export const throwsGrenade = (rec: ngbtool.Record): boolean => rec.events.some(([, t, v]) => t === PICK && v === PICK_VALUE)

export function marker(render: ngmtool.Model, bone: number, center: Vec3, bind: Vec3) {
  const [x, y, z] = [0, 1, 2].map((k) => center[k] - bind[k])
  render.attachments = [...render.attachments.filter(([, kind, index]) => !(kind === SPAWN_KIND && index === MARKER)),
    [bone, SPAWN_KIND, MARKER, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]]]
}

export function entry(internal: string, bone: number, fuse: number, throws: GrenadeCharacter['throws']): GrenadeCharacter {
  return { internal, explosion: explosionName(internal), bone, nodes: bone + 1, fuse, throws }
}