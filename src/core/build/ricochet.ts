// Daredevil's baton ricochet (`base_moves.ricochet`): the shield throw's projectile, flown from bounce to bounce by game/shield.s
import type { Ricochet as Entry, ShieldCharacter } from '../game/dol'
import * as ngbtool from '../mnroi/ngbtool'
import type * as nottool from '../mnroi/nottool'
import type { Vec3 } from '../model/glb'
import type { Ricochet } from '../package/imperfect'
import { CLEAR_AIM_EVENT, THROW_MOVES } from './basemoves'
import { firstShot } from './projectiles'
import * as shield from './shield'

export const STATES = THROW_MOVES.map((s) => s.toLowerCase())
const SPEED = 53
const BOUNCE_SPEED = 40
const SPIN = 25
const PICK_UP = 1.5
// twice this is more than it flies in a frame at 30 fps
const MIN_CATCH = 1
const MIN_LEG = 15
const FLIGHT_MS = 20000
const MASS = 100

export const ALLOW_CANCEL = 0x12
const SOUND = 0x17, STEP = 0x01
const CATCH_SOUND = [0x76, 20]
const ARM_EVENTS = [0x39, 0x3a]
// frames from the release until other moves can start, and until the base's own clip ends
export const FREE = 2
export const FOLLOW = 10

const dropMs = (r: Ricochet) => Math.round(r.return_time * 1000)

export function templatesFor(internal: string, r: Ricochet, damage: number, trails: shield.Trails): nottool.Template[] {
  return shield.templatesFor(internal, 'physics', trails, { life: FLIGHT_MS + dropMs(r) + 10000, damage, speed: SPEED, mass: MASS, knockback: r.knockback })
}

function trim(rec: ngbtool.Record, end: number): ngbtool.Record {
  const tracks = rec.tracks.map(([bone, ch, keys]): ngbtool.Track => {
    const kept = keys.filter(([f]) => f <= end)
    if (kept.length === keys.length) return [bone, ch, keys]
    const v = ch === 0
      ? ngbtool.encodeRotation(ngbtool.quat(ngbtool.sample(keys, end)))
      : ngbtool.encodeTranslation(ngbtool.sample(keys.map(([f, k]): [number, Vec3] => [f, ngbtool.translation(k)]), end))
    return [bone, ch, [...kept.filter(([f]) => f < end), [end, v]]]
  })
  const events = rec.events.filter(([f, t]) => f <= end || (t !== SOUND && t !== STEP)).map(([f, t, p, v]): ngbtool.Event => [Math.min(f, end), t, p, v])
  return { ...rec, tracks, events, length: end }
}

// `cut` ends the clip soon after the release instead of waiting for the catch.
export function throwRecord(rec: ngbtool.Record, cut: boolean): ngbtool.Record {
  const thrown = shield.throwRecord(rec), fire = firstShot(thrown)!
  const out = cut ? trim(thrown, Math.min(fire + FOLLOW, rec.length)) : thrown
  const events = out.events
    .filter(([, t, p, v]) => !ARM_EVENTS.includes(t) && t !== ALLOW_CANCEL && !(t === SOUND && p === CATCH_SOUND[0] && v === CATCH_SOUND[1]))
    .map(([f, t, p, v]): ngbtool.Event => [t === CLEAR_AIM_EVENT ? Math.min(f, fire + 1) : f, t, p, v])
  events.push([Math.min(fire + FREE, out.length), ALLOW_CANCEL, 0, 0])
  return { ...out, events: events.sort((a, b) => a[0] - b[0]) }
}

// reach and airReach in meters, airReach 0 without the air throw
export function character(internal: string, r: Ricochet, reach: number, airReach: number, sparkle: string, bone: number, bind: Vec3, size: number): ShieldCharacter {
  const ricochet: Entry = { min: r.min_bounces, max: r.max_bounces, reach, airReach, leg: Math.max(reach, airReach, MIN_LEG), spin: SPIN, pick: PICK_UP * size, dropMs: dropMs(r), once: !r.repeat_hits, debris: r.debris }
  const thrown = shield.character(internal, 'physics', sparkle, bone, bind, size)
  return { ...thrown, radius: Math.max(thrown.radius, MIN_CATCH), speed: BOUNCE_SPEED, throwSpeed: SPEED, lifeMs: FLIGHT_MS + dropMs(r), blocking: 1, hit: 1, ricochet }
}