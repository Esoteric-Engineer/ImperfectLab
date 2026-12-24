// A gun (manifest `z_button.gun`): holstered at a hip or on the back, drawn while Z is held, when attacks shoot it instead (game/gun.s).
import { LabError } from '../errors'
import { GUN_DRAW, GUN_FIELD, GUN_PICK_VALUE, type GunCharacter } from '../game/dol'
import type * as R from '../game/roster'
import * as nfxtool from '../mnroi/nfxtool'
import * as ngbtool from '../mnroi/ngbtool'
import type * as ngmtool from '../mnroi/ngmtool'
import * as nottool from '../mnroi/nottool'
import type { Tri } from '../model/fit'
import { Skeleton } from '../model/skeleton'
import type { Effects } from './effects'
import { OWN_EFFECTS } from './effectslots'
import * as holster from './holster'
import type { AnimRig, ClipFile } from './moveanim'
import { PICK, FIRE, SPAWN, SPAWN_KIND } from './projectiles'
import { HIT_ON } from './reach'
import * as templates from './templates'

type Vec3 = ngbtool.Vec3
type Mat3 = ngbtool.Mat3

export const DONOR = 'elektra'
export const DONOR_GROUND = 'superrangedattack'
export const DONOR_AIR = 'superjumpattack'
export const TEMPLATE = 'proj_elektraThrowStar'
export const FIELD = GUN_FIELD
export const DAMAGE: [number, number] = [1, 1000]
export const DEFAULT_DAMAGE = 10
export const ENERGY: [number, number] = [0, 100]
export const DEFAULT_ENERGY = 5
export const BULLETS: [number, number] = [1, 10]
export const DEFAULT_BULLETS = 2
export const PELLETS: [number, number] = [2, 16]
export const SPREAD: [number, number] = [0, 45]
export const COOLDOWN: [number, number] = [0, 60]
export const RELOAD_MAX = 30
export const DEFAULT_BURST = { pellets: 7, spread: 10, cooldown: 5 }
export const THROW_SOUND = 21
export const SOUND = 0x17
export type Sound = [number, number]
export const MUZZLE_KIND = SPAWN_KIND
export const MUZZLE_INDEX = 3
export const FLASH_FULL = new Set(['megalith', 'roekel']) // fields 95-97 not available on these bases
export const FLASH_PICK = 0x50
export const LAUNCH_FIELD = 94
const P_MODEL = 0x0a, P_EFFECT1 = 0x28, P_OBJECT_SOUNDID = 0x70, P_DAMAGE = 0x4b
const RECOIL = 14
const AIM_OUT = 5
const SPACING = 3
const TAIL = 10
const HELD_FIRST = 2

export const MIXED = ['mix', 'nofadeout']

const sideName = (side: holster.Side) => (side === 'R' ? 'right' : 'left')

// A forearm prop bone that nothing is attached to, else a new bone on the hand, appended to the model.
export function bone(model: Pick<ngmtool.Model, 'nodes' | 'attachments'>, body: string, side: holster.Side): [number, boolean] {
  const sk = new Skeleton(model, body)
  const prop = sk.nodes.find((n) => n.name === `${side} Forearm prop`)
  if (prop && !model.attachments.some(([n]) => n === prop.index)) return [prop.index, false]
  if (sk.node(`${side}.hand`) === undefined) throw new LabError(`${body} bases have no ${sideName(side)} hand bone to hold a gun`)
  return [model.nodes.length, true]
}

// A new bone on the hand, after any bone() appends.
export function swapBone(model: Pick<ngmtool.Model, 'nodes' | 'attachments'>, body: string, side: holster.Side): number {
  return model.nodes.length + (bone(model, body, side)[1] ? 1 : 0)
}

// The nodes bone() and, with swap, swapBone() append, on the hand.
export function extraNode(model: Pick<ngmtool.Model, 'nodes' | 'attachments'>, body: string, side: holster.Side, swap = false): ngmtool.Node[] {
  const [, added] = bone(model, body, side)
  const hand = new Skeleton(model, body).node(`${side}.hand`)!
  const [, b, , x] = model.nodes[hand]
  const node = (): ngmtool.Node => [[0, 0, 0, 0], [...b] as ngmtool.Vec4, hand, x]
  return [...(added ? [node()] : []), ...(swap ? [node()] : [])]
}

export function rig<M extends ngmtool.Model>(model: M, body: string, side: holster.Side, swap = false): M {
  const extra = extraNode(model, body, side, swap)
  if (!extra.length) return model
  const m = model.clone() as M
  m.nodes = [...model.nodes, ...extra]
  return m
}

export const PLACES = ['hip_right', 'hip_left', 'back_left', 'back_right'] as const
export type Place = (typeof PLACES)[number]
export const hipOf = (side: holster.Side): Place => (side === 'R' ? 'hip_right' : 'hip_left')
export const PLACE_TEXT: Record<Place, string> = { hip_right: 'at the right hip', hip_left: 'at the left hip', back_left: 'on the back over the left shoulder', back_right: 'on the back over the right shoulder' }

export function anchorOf(sk: Skeleton, place: Place): number {
  const role = place.startsWith('back') ? 'chest' : `${place === 'hip_left' ? 'L' : 'R'}.thigh`
  const anchor = sk.node(role)
  if (anchor === undefined) throw new LabError(`the skeleton has no ${role === 'chest' ? 'chest' : role === 'L.thigh' ? 'left thigh' : 'right thigh'} for the gun's holster`)
  return anchor
}

// model: the base's, before rig().
export function prop(model: Pick<ngmtool.Model, 'nodes' | 'attachments'>, body: string, side: holster.Side, place: Place = hipOf(side)): holster.Prop {
  const sk = new Skeleton(model, body)
  const hand = sk.node(`${side}.hand`)
  if (hand === undefined) throw new LabError(`the skeleton has no ${sideName(side)} hand for the gun`)
  return { bone: bone(model, body, side)[0], anchor: anchorOf(sk, place), side, hand }
}

// The gun at bind: its muzzle, the barrel's direction out of it, and the gun's up.
export interface Geometry {
  muzzle: Vec3
  barrel: Vec3
  up: Vec3
}

export function sized(g: Geometry, size: number): Geometry {
  return { ...g, muzzle: holster.scale(g.muzzle, size) }
}

// The direction the points spread most along, ignoring any spread along not.
export function principal(points: Vec3[], mean: Vec3, not: Vec3 = [0, 0, 0]): Vec3 {
  const flat = points.map((p) => {
    const d = holster.sub(p, mean)
    return holster.sub(d, holster.scale(not, holster.dot(d, not)))
  })
  const c = [0, 1, 2].map((i) => [0, 1, 2].map((j) => flat.reduce((s, d) => s + d[i] * d[j], 0)))
  let v: Vec3 = holster.unit(holster.sub([1, 0.5, 0.25], holster.scale(not, holster.dot([1, 0.5, 0.25], not))))
  for (let k = 0; k < 64; k++) v = holster.unit([0, 1, 2].map((i) => c[i][0] * v[0] + c[i][1] * v[1] + c[i][2] * v[2]) as Vec3)
  return v
}

// The long side of the smallest rectangle around the points' outline in the plane of e1 and e2, as a direction.
function longSide(points: Vec3[], mean: Vec3, e1: Vec3, e2: Vec3): Vec3 {
  const flat = points.map((p): [number, number] => [holster.dot(holster.sub(p, mean), e1), holster.dot(holster.sub(p, mean), e2)])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: [number, number][]) => {
    const out: [number, number][] = []
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  const hull = [...half(flat), ...half([...flat].reverse())]
  let best: [number, number] = [1, 0], area = Infinity
  hull.forEach((p, i) => {
    const q = hull[(i + 1) % hull.length], n = Math.hypot(q[0] - p[0], q[1] - p[1])
    if (n < 1e-9) return
    const d: [number, number] = [(q[0] - p[0]) / n, (q[1] - p[1]) / n]
    const along = hull.map((h) => h[0] * d[0] + h[1] * d[1]), across = hull.map((h) => h[1] * d[0] - h[0] * d[1])
    const [w, h] = [Math.max(...along) - Math.min(...along), Math.max(...across) - Math.min(...across)]
    if (w * h < area) [best, area] = [w >= h ? d : [-d[1], d[0]], w * h]
  })
  return holster.unit(holster.add(holster.scale(e1, best[0]), holster.scale(e2, best[1])))
}

// The barrel runs along the long side of the gun's outline, out of the end farther from the hand; the grip hangs below it.
export function geometry(tris: Iterable<Tri[]>, gunBone: number, hand: Vec3): Geometry {
  const seen = new Set<string>(), points: Vec3[] = []
  for (const list of tris) {
    for (const tri of list) {
      for (const [p, , , w] of tri) {
        if (!w.some(([b, x]) => b === gunBone && x > 0)) continue
        const k = p.join(',')
        if (!seen.has(k)) {
          seen.add(k)
          points.push([p[0], p[1], p[2]])
        }
      }
    }
  }
  if (points.length < 3) throw new LabError(`nothing is fixed to game bone ${gunBone} to be the gun`)
  const mean = holster.scale(points.reduce((s, p) => holster.add(s, p), [0, 0, 0] as Vec3), 1 / points.length)
  const e1 = principal(points, mean), e2 = principal(points, mean, e1)
  let axis = longSide(points, mean, e1, e2)
  if (holster.dot(holster.sub(hand, mean), axis) > 0) axis = holster.scale(axis, -1)
  const along = (p: Vec3) => holster.dot(holster.sub(p, mean), axis)
  const tip = Math.max(...points.map(along))
  const end = points.filter((p) => along(p) > tip - 0.02)
  const muzzle = holster.scale(end.reduce((s, p) => holster.add(s, p), [0, 0, 0] as Vec3), 1 / end.length)
  const toMean = holster.sub(mean, muzzle)
  const down = holster.sub(toMean, holster.scale(axis, holster.dot(toMean, axis)))
  const up = holster.norm(down) > 1e-6 ? holster.unit(holster.scale(down, -1)) : holster.unit(holster.cross(holster.cross(axis, [0, 0, 1]), axis))
  return { muzzle, barrel: axis, up }
}

export function muzzleAttachment(gunBone: number, model: Pick<ngmtool.Model, 'nodes'>, g: Geometry, index = MUZZLE_INDEX): ngmtool.Attachment {
  const off = holster.sub(g.muzzle, ngbtool.pose(model, null, 0)[gunBone][1])
  return [gunBone, MUZZLE_KIND, index, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, off[0], off[1], off[2], 1]]
}

const basis = (a: Vec3, b: Vec3): Mat3 => {
  const c = holster.cross(a, b)
  return [[a[0], b[0], c[0]], [a[1], b[1], c[1]], [a[2], b[2], c[2]]]
}

const about = (axis: Vec3, deg: number): Mat3 => ngbtool.qmat([Math.cos((deg * Math.PI) / 360), ...holster.scale(holster.unit(axis), Math.sin((deg * Math.PI) / 360))])

export function shotsOf(rec: ngbtool.Record): number[] {
  return rec.events.filter(([, t]) => t === FIRE).map(([f]) => f)
}

// How far the muzzle kicks up after the shots, in degrees.
export function recoil(shots: number[], t: number): number {
  return shots.reduce((sum, s) => {
    const u = t - s
    if (u < 0) return sum
    return sum + RECOIL * (u < 1 ? u : Math.max(0, 1 - (u - 1) / 4))
  }, 0)
}

// The gun arm held out ahead at shoulder height, kicking up after each shot; steady keeps it aimed throughout, for a machine gun.
export function aim(rec: ngbtool.Record, model: Pick<ngmtool.Model, 'nodes'>, prop: holster.Prop, g: Geometry, arm: holster.Arm, steady = false): ngbtool.Record {
  const shots = shotsOf(rec)
  if (!shots.length) throw new LabError(`${rec.name} fires no shot to aim`)
  const L = rec.length, into = Math.max(1, Math.min(3, shots[0] - 1))
  const w = (t: number) => (steady ? 1 : Math.min(holster.smooth(t / into), holster.smooth((L - t) / AIM_OUT)))
  const bind = ngbtool.pose(model, null, 0)
  const reach = holster.norm(holster.sub(bind[arm.fore][1], bind[arm.upper][1])) + holster.norm(holster.sub(bind[arm.hand][1], bind[arm.fore][1]))
  const inward = prop.side === 'R' ? -1 : 1
  const times = holster.frameList(0, L)
  const bent = holster.bendArm(rec, model, arm, times, (posed) => holster.add(posed[arm.upper][1], [inward * 0.06, 0.92 * reach, -0.04]), w)
  const level = basis([0, 1, 0], [0, 0, 1])
  const held = holster.tr(basis(g.barrel, g.up))
  const parent = model.nodes[arm.hand][2]
  const keys: ngbtool.Key[] = []
  let prev: [number, number, number, number] | null = null
  for (const t of times) {
    const posed = ngbtool.pose(model, bent, t)
    const target = holster.mul(about([1, 0, 0], recoil(shots, t)), holster.mul(level, held))
    const ownQ = ngbtool.matQuat(posed[arm.hand][0])
    const world = ngbtool.qmat(holster.nlerp(ownQ, ngbtool.matQuat(target), w(t)))
    prev = holster.near(ngbtool.matQuat(holster.mul(holster.tr(posed[parent][0]), world)), prev)
    keys.push([t, ngbtool.encodeRotation(prev)])
  }
  return withRotation(bent, arm.hand, keys)
}

// Each track held at its average over the record, over length: the pose an arm aimed for a whole run cycle is aimed from.
export function meanPose(rec: ngbtool.Record, length: number): Pick<ngbtool.Record, 'tracks' | 'pointers'> {
  const times = holster.frameList(0, Math.max(1, rec.length)).slice(0, -1)
  const tracks = rec.tracks.map(([bone, ch, keys]): ngbtool.Track => {
    if (!keys.length) return [bone, ch, keys]
    let v: ngbtool.Packed
    if (ch === 0) {
      const qs = times.map((t) => ngbtool.quat(ngbtool.sample(keys, t)))
      const sum = qs.reduce((s, q) => s.map((x, i) => x + holster.near(q, qs[0])[i]) as [number, number, number, number], [0, 0, 0, 0] as [number, number, number, number])
      v = ngbtool.encodeRotation(sum.map((x) => x / (Math.hypot(...sum) || 1)))
    } else {
      const ts = times.map((t) => ngbtool.sample(keys.map(([f, k]): [number, Vec3] => [f, ngbtool.translation(k)]), t))
      v = ngbtool.encodeTranslation(ts.reduce((s, x) => holster.add(s, x), [0, 0, 0] as Vec3).map((x) => x / ts.length) as Vec3)
    }
    return [bone, ch, [[0, v], [length, v]]]
  })
  return { tracks, pointers: rec.pointers }
}

// Only the arm's tracks, for a shot the game mixes over the run or stand (`mix` in the motion set).
export function armOnly(rec: ngbtool.Record, arm: holster.Arm): ngbtool.Record {
  const keep = rec.tracks.map(([b]) => [arm.upper, arm.fore, arm.hand].includes(b & 0xffff))
  return { ...rec, tracks: rec.tracks.filter((_, i) => keep[i]), pointers: rec.pointers.filter((_, i) => keep[i]) }
}

function withRotation(rec: ngbtool.Record, bone: number, keys: ngbtool.Key[]): ngbtool.Record {
  const tracks = [...rec.tracks], pointers = [...rec.pointers]
  const at = tracks.findIndex(([b, c]) => (b & 0xffff) === bone && c === 0)
  if (at >= 0) tracks[at] = [tracks[at][0], 0, keys]
  else {
    let i = tracks.findIndex(([b, c]) => (b & 0xffff) > bone || ((b & 0xffff) === bone && c > 0))
    if (i < 0) i = tracks.length
    tracks.splice(i, 0, [bone, 0, keys])
    pointers.splice(i, 0, 0)
  }
  return { ...rec, tracks, pointers }
}

export function shotEvents(events: ngbtool.Event[], sound: Sound | null, bullets: number, length: number, grow = false, held = false, flash = 0): [ngbtool.Event[], number] {
  const fire = events.find(([, t]) => t === FIRE)
  if (!fire || fire[0] <= 1) throw new LabError("Elektra's throw has no shot to time the gun's from")
  const drop = new Set([...OWN_EFFECTS, ...HIT_ON, FIRE, SPAWN, PICK, ...(flash ? [FLASH_PICK] : [])])
  const kept = events.filter(([, t, p]) => !drop.has(t) && !(t === SOUND && p === THROW_SOUND))
  const spacing = grow || bullets < 2 ? SPACING : Math.max(1, Math.min(SPACING, Math.floor((length - TAIL - fire[0]) / (bullets - 1))))
  const first = held ? HELD_FIRST : fire[0]
  const frames = Array.from({ length: bullets }, (_, i) => first + i * spacing)
  const out: ngbtool.Event[] = [...kept, [1, PICK, GUN_PICK_VALUE, 0], [1, SPAWN, MUZZLE_INDEX, 0], ...(flash ? [[1, FLASH_PICK, flash + 1, 0] as ngbtool.Event] : []),
    ...frames.flatMap((f): ngbtool.Event[] => [...(sound ? [[f, SOUND, ...sound] as ngbtool.Event] : []), [f, FIRE, fire[2], fire[3]]])]
  const last = frames[frames.length - 1]
  return [out.sort((x, y) => x[0] - y[0]), grow && held ? last + SPACING : grow ? Math.max(length, last + TAIL) : length]
}

export function bullet(T: R.Templates, internal: string, damage: number, effect: string, name = bulletName(internal)): nottool.Template {
  if (!T.has(TEMPLATE)) throw new LabError(`Global.not has no ${TEMPLATE} to make the gun's bullet from`)
  const t = templates.clone(T.get(TEMPLATE), name)
  t.props = t.props.filter(([p]) => p !== P_MODEL && p !== P_OBJECT_SOUNDID)
  t.set(P_DAMAGE, nottool.vInt(Math.round(damage)))
  t.set(P_EFFECT1, nottool.vStr(effect))
  return t
}

export const bulletName = (internal: string) => `proj_${internal}Gun`

const TRAIL = nfxtool.TYPES.indexOf('trail'), PARTSYS = nfxtool.TYPES.indexOf('partsys'), CONTROLLER = nfxtool.TYPES.indexOf('controller')

function addBlock(fx: Effects, type: number, body: string[], prefix: string): string {
  const same = fx.same(type, body)
  if (same) return same
  const [name] = fx.fresh(prefix)
  fx.append([new nfxtool.Block(type, name, [`${nfxtool.TYPES[type]} ${name}`, ...body, 'end'], true)])
  return name
}

// A warm streak with a glowing head, on the textures every match loads (Bundles/global)
export function tracer(fx: Effects, internal: string, paint: (type: number, body: string[]) => string[] = (_t, b) => b): string {
  const prefix = `${fx.prefix(internal)}gn`
  const add = (type: number, body: string[], at: string) => addBlock(fx, type, paint(type, body), at)
  const streak = add(TRAIL, ['startcol (220,255,236,170)', 'endcol (0,255,190,90)', 'startsize 0.08', 'endsize 0', 'part_life 0.12',
    'sampledelay 0.01', 'renderradius 20', 'max_particles 14'], prefix)
  const glow = add(PARTSYS, ['max_particles 1', 'part_size0 0.45', 'part_size1 0.3', 'type_flags2 0x80001', 'material GE_PAR_lensFlare_01_BW',
    'startcol (230,255,230,160)', 'turbulence 0.0', 'gravity 0.0', 'partfadein 0.0', 'spawn_delay 0.0', 'duration 0.0', 'part_life 0.4'], prefix)
  return add(CONTROLLER, [`effectname ${streak}`, `effectname ${glow}`, 'renderradius -1', 'flags 0x400'], prefix)
}

// The prop swapped into the holster, placed like the gun.
export interface Swap {
  position: Vec3
  rotation: Vec3
  center: Vec3
  bone: number
}

export interface Reload {
  file: ClipFile
  clip: string
  turn: number
  rig: AnimRig
  seconds: number
}

export interface Burst {
  pellets: number
  spread: number
  cooldown: number
  reload: Reload | null
}

export interface Plan {
  place: Place
  holster: holster.Plan
  swap: Swap | null
  geometry: Geometry
  sound: Sound | null
  bullets: number
  automatic: boolean
  burst: Burst | null
  flash?: number
  cutscenes?: boolean
}

// Each pellet's [tan of its turn about the vertical, rise]. First is straight, then outwards alternating sides.
export function fan(pellets: number, spread: number): [number, number][] {
  const half = (pellets - 1) * 0.5, rad = spread * 0.0174533
  return Array.from({ length: pellets }, (_, i): [number, number] => {
    if (!i) return [0, 0]
    const k = half > 0 ? Math.floor((i + 1) / 2) / (half + 0.5) : 0
    const a = (i & 1 ? 1 : -1) * k * rad
    return [a + (a * a * a) / 3, ((i % 3) - 1) * 0.25 * rad]
  })
}

// Keeps the spine and what hangs from it, so the legs stay with the stand, walk or run.
export function upperBody(rec: ngbtool.Record, model: Pick<ngmtool.Model, 'nodes'>, spine: number): ngbtool.Record {
  const above = (b: number) => {
    for (let n = b, k = 0; n >= 0 && n < model.nodes.length && k < model.nodes.length; n = model.nodes[n][2], k++) if (n === spine) return true
    return false
  }
  const keep = rec.tracks.map(([b]) => above(b & 0xffff))
  return { ...rec, tracks: rec.tracks.filter((_, i) => keep[i]), pointers: rec.pointers.filter((_, i) => keep[i]) }
}

// The bones under each of the arm's, the gun's left out.
export function reachBones(model: Pick<ngmtool.Model, 'nodes'>, arm: holster.Arm, gunBone: number): number[][] {
  const under = (top: number) => model.nodes.flatMap((_, i) => {
    for (let n = i, k = 0; n >= 0 && n < model.nodes.length && k < model.nodes.length; n = model.nodes[n][2], k++) {
      if (n === top) return i === gunBone ? [] : [i]
    }
    return []
  })
  return [arm.upper, arm.fore, arm.hand].map(under)
}

// The gun's entry in gun.s's table.
export function entry(internal: string, model: Pick<ngmtool.Model, 'nodes'>, plan: holster.Plan, energy: number, automatic: boolean,
  arm: holster.Arm, swap: Swap | null = null, draw = GUN_DRAW, burst: Burst | null = null, flash = 0, cutscenes = false): GunCharacter {
  const p = plan.prop!
  const bind = ngbtool.pose(model, null, 0)
  const moves = reachBones(model, arm, p.bone)
  return {
    internal, bone: p.bone, hand: p.hand!, anchor: p.anchor, nodes: Math.max(p.bone, p.anchor, swap?.bone ?? 0, ...moves.flat()) + 1, automatic, energy,
    bind: bind[p.bone][1], k: holster.holsterK(bind, p.anchor, plan),
    swap: swap && { bone: swap.bone, bind: bind[swap.bone][1], k: holster.holsterK(bind, p.anchor, swap) },
    upper: arm.upper, fore: arm.fore, arm: [arm.upper, arm.fore, arm.hand].map((b) => bind[b][1]), draw, moves,
    burst: burst && { fan: fan(burst.pellets, burst.spread), cooldown: Math.round(burst.cooldown * 1000), reload: burst.reload ? Math.round(burst.reload.seconds * 1000) : 0 },
    ...(flash ? { flash } : {}),
    ...(cutscenes ? { cutscenes } : {}),
  }
}