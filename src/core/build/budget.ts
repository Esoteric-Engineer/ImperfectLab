// Effect cache a character takes beside its aura, for the tint budget.
import { type Blood, type Character, type GunFlash, gunOf, type Laser, launchesBaton, type RicochetTrail } from '../package/imperfect'
import * as blood from './blood'
import * as cloth from './cloth'
import type { Effects } from './effects'
import * as flash from './flash'
import * as grenade from './grenade'
import * as gun from './gun'
import * as laser from './laser'
import * as projectileswap from './projectileswap'
import * as shield from './shield'
import * as trails from './trails'
import { SLOTS } from './tuning'

// The laser, tracer and flash share textures with the game's effects, so they're measured on them.
export interface Measure {
  laser(l: Laser): number
  gun(f: GunFlash | undefined): number
  grenade(explosion: string): number
  blood(b: Blood): number
  baton(t: RicochetTrail | undefined): number
}

export function measure(fresh: () => Effects): Measure {
  return {
    laser: (l) => laser.bytes(fresh, l),
    gun: (f) => {
      const fx = fresh()
      const before = fx.used()
      gun.tracer(fx, 'xx')
      return fx.used() - before + (f ? flash.bytes(fresh, f, SLOTS) : 0)
    },
    grenade: (key) => grenade.bytes(fresh, key),
    blood: (b) => blood.bytes(fresh, b),
    baton: (t) => shield.bytes(fresh, t),
  }
}

export interface Figures {
  laser: [number, number] // [one copy, two]
  gun: [number, number, number] // [no flash, one copy, two]
  grenade: number
  blood: Record<ReturnType<typeof blood.costKey>, number>
  baton: Record<ReturnType<typeof shield.costKey>, number>
}

export function figures(m: Measure, plain: Laser): Figures {
  const other = same(plain.color, '#00FF00') ? '#0000FF' : '#00FF00'
  return {
    laser: [m.laser({ ...plain, alt_color: plain.color }), m.laser({ ...plain, alt_color: other })],
    gun: [m.gun(undefined), m.gun(true), m.gun({ color: '#FF0000', alt_color: '#00FF00' })],
    grenade: m.grenade(grenade.DEFAULT_EXPLOSION),
    blood: {
      one: m.blood({ color: '#00FF00', alt_color: '#00FF00' }), two: m.blood({ color: '#00FF00', alt_color: '#0000FF' }),
      hidden: m.blood({ color: '#00FF0000', alt_color: '#00FF0000' }), half: m.blood({ color: '#00FF00', alt_color: '#00FF0000' }),
    },
    baton: {
      plain: m.baton(undefined), one: m.baton({ color: '#00FF00', alt_color: '#00FF00' }),
      two: m.baton({ color: '#00FF00', alt_color: '#0000FF' }), hidden: m.baton({ color: '#00FF0000', alt_color: '#00FF0000' }),
    },
  }
}

const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase()

// For the pages, from figures measured once per disc; 0 before it's read.
export function fromFigures(f: Figures | undefined): Measure {
  return {
    laser: (l) => f?.laser[same(l.color, l.alt_color) ? 0 : 1] ?? 0,
    gun: (g) => f?.gun[!g ? 0 : g === true || same(g.color, g.alt_color) ? 1 : 2] ?? 0,
    grenade: (key) => (grenade.EXPLOSIONS[key]?.template === null ? (f?.grenade ?? 0) : 0),
    blood: (b) => f?.blood[blood.costKey(b)] ?? 0,
    baton: (t) => f?.baton[shield.costKey(t)] ?? 0,
  }
}

export function sharedBytes(c: Character, m: Measure): number {
  const g = gunOf(c), beam = c.zButton?.laser
  return trails.cost(c.flames, c.trails, c.eyes, cloth.sized(c)) + projectileswap.bytes(c.projectile) + (beam ? m.laser(beam) : 0) + (g ? m.gun(g.flash) : 0) + (c.grenade ? m.grenade(c.grenade.explosion) : 0) + (c.blood ? m.blood(c.blood) : 0) + (launchesBaton(c) ? m.baton(c.baseMoves.ricochet?.trail) : 0) +
    (c.shot ? projectileswap.copyBytes({ base: c.shot.projectile, color: c.shot.color, alt_color: c.shot.alt_color }) : 0)
}