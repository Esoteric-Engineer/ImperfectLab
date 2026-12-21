// Gun muzzle flash: each launch starts field 94 + its launch-effect index (fn_800F0C70).
import * as nfxtool from '../mnroi/nfxtool'
import { SLOTS } from '../mnroi/nvbtool'
import type { GunFlash } from '../package/imperfect'
import { Effects, recolor } from './effects'
import { add } from './flames'
import { LAUNCH_FIELD } from './gun'
import type * as tuning from './tuning'

export const FIELDS = [95, 96, 97]

const PARTSYS = nfxtool.TYPES.indexOf('partsys'), CONTROLLER = nfxtool.TYPES.indexOf('controller')
const GLOW = ['max_particles 1', 'part_size0 0.9', 'part_size1 0.35', 'type_flags2 0x80001', 'material GE_PAR_lensFlare_01_BW',
  'startcol (255,255,225,150)', 'endcol (0,255,150,40)', 'turbulence 0.0', 'gravity 0.0', 'partfadein 0.0', 'spawn_delay 0.0', 'duration 0.0', 'part_life 0.08']
const BURST = ['max_particles 1', 'part_size0 0.6', 'part_size1 0.9', 'type_flags2 0x80001', 'material GE_PAR_starburst_01_BW',
  'startcol (220,255,200,90)', 'endcol (0,255,120,20)', 'turbulence 0.0', 'gravity 0.0', 'partfadein 0.0', 'spawn_delay 0.0', 'duration 0.0', 'part_life 0.06']

// First field the base leaves empty and no animation picks.
export function field(tun: Pick<tuning.Tuning, 'value'>, slots: number, picked: Iterable<number>): number | null {
  const skip = new Set(picked)
  return FIELDS.find((fid) => !skip.has(fid) && Array.from({ length: slots }, (_, s) => tun.value(fid, s)).every((v) => !v)) ?? null
}

export const index = (fid: number) => fid - LAUNCH_FIELD

// Only textures every match loads.
export function effect(fx: Effects, internal: string, color: string | null): string {
  const prefix = `${fx.prefix(internal)}mf`
  const body = (lines: string[]) => (color ? recolor(PARTSYS, lines, color) : lines)
  const glow = add(fx, PARTSYS, body(GLOW), prefix)
  const burst = add(fx, PARTSYS, body(BURST), prefix)
  return add(fx, CONTROLLER, [`effectname ${glow}`, `effectname ${burst}`, 'renderradius -1', 'flags 0x400'], prefix)
}

// One effect name per tuning slot, the last the alternate costume's.
export function values(fx: Effects, internal: string, f: GunFlash, slots: number): string[] {
  const [normal, alt] = f === true ? [null, null] : [f.color, f.alt_color]
  const own = effect(fx, internal, normal)
  const other = alt?.toUpperCase() === normal?.toUpperCase() ? own : effect(fx, internal, alt)
  return Array.from({ length: slots }, (_, s) => (s === slots - 1 ? other : own))
}

export function bytes(fresh: () => Effects, f: GunFlash, slots: number): number {
  const fx = fresh()
  const before = fx.used()
  values(fx, 'xx', f, slots)
  return fx.used() - before
}

let copy: number | null = null
// Extra bytes for a differently tinted costume 2 copy.
export function copyBytes(): number {
  const fresh = () => new Effects(new Uint8Array())
  copy ??= bytes(fresh, { color: '#FF0000', alt_color: '#00FF00' }, SLOTS) - bytes(fresh, { color: '#FF0000', alt_color: '#FF0000' }, SLOTS)
  return copy
}