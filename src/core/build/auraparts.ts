// Single effects of the base turned off (aura.off), on both costumes.
import type { BaseCharacter } from '../game/roster'
import * as nvbtool from '../mnroi/nvbtool'
import { GLINT_BASES, isOff, POWER_AURA } from '../package/imperfect'
import type { Effects } from './effects'
import * as glint from './glint'
import * as tuning from './tuning'

export const ROLES: Record<number, string> = { 98: 'Power mode', 99: 'Power-up', 101: 'Flight', 102: 'Take-off', 203: 'Super block', 205: 'Super block end', 221: 'Low power', 168: 'Wire or grab line' }
// Biohazard's aura is on the disc, but fn_8001C258 and fn_80023010 never start it.
const UNUSED_AURAS = ['biohazard']
export const NO_AURA: [string, string] = ['NOAURA', 'ALT_NOAURA']

const LABELS = 3

export interface Part {
  name: string
  alt: string
  fields: number[]
}

const slotsOf = (tun: tuning.Tuning, fid: number) => Array.from({ length: tuning.SLOTS }, (_, s) => tun.value(fid, s) as string)

export const hasPowerAura = (base: BaseCharacter) => base.auraIndex !== null && !UNUSED_AURAS.includes(base.key)

// What a tint copies, less what has its own switch; a set (replaced: its fields) voids the base's switches.
export function parts(fx: Effects, tun: tuning.Tuning, base: BaseCharacter, replaced?: Set<number>): Part[] {
  const own = [base.effect1, base.altEffect1].map((n) => n?.toLowerCase())
  const sheen = GLINT_BASES.includes(base.key) ? glint.fields(tun) : []
  const out = new Map<string, Part>()
  for (const fid of tun.fieldsOf(nvbtool.T_EFFECT)) {
    if (replaced?.has(fid)) continue
    const name = tun.value(fid) as string, alt = tun.value(fid, tuning.SLOTS - 1) as string
    const key = name.toLowerCase()
    const switched = sheen.includes(fid) || own.includes(key)
    if (switched ? !replaced : key === alt.toLowerCase() && !tuning.POWER_EFFECTS.includes(fid)) continue
    if (!fx.changed([name]).some((b) => b.name.toLowerCase() === key)) continue
    const part = out.get(key)
    if (part) part.fields.push(fid)
    else out.set(key, { name, alt, fields: [fid] })
  }
  const order = Object.keys(ROLES).map(Number)
  const rank = (p: Part) => Math.min(...p.fields.map((fid) => (order.includes(fid) ? order.indexOf(fid) : order.length)))
  return [...out.values()].sort((a, b) => rank(a) - rank(b))
}

export function label(p: Part, moves: Map<number, string[]>): string {
  const roles = p.fields.flatMap((fid) => ROLES[fid] ?? [])
  const all = [...new Set([...roles, ...p.fields.flatMap((fid) => moves.get(fid) ?? [])])]
  return all.length > LABELS + 1 ? `${all.slice(0, LABELS).join(', ')} and ${all.length - LABELS} more` : all.join(', ')
}

export function chosen(fx: Effects, tun: tuning.Tuning, base: BaseCharacter, off: string[], replaced?: Set<number>): Part[] {
  return off.length ? parts(fx, tun, base, replaced).filter((p) => isOff(off, p.name)) : []
}

export const anyOff = (off: string[], own: { name: string }[], powerAura: boolean): boolean => own.some((p) => isOff(off, p.name)) || (powerAura && isOff(off, POWER_AURA))

export const silent = (fx: Effects, tun: tuning.Tuning, base: BaseCharacter, off: string[], replaced?: Set<number>): number[] => chosen(fx, tun, base, off, replaced).flatMap((p) => p.fields)

// The silenced fields, renamed to copies that show nothing.
export function values(fx: Effects, tun: tuning.Tuning, base: BaseCharacter, off: string[], internal: string, replaced?: Set<number>): Map<number, string[]> {
  const slots = new Map(silent(fx, tun, base, off, replaced).map((fid) => [fid, slotsOf(tun, fid)]))
  if (!slots.size) return new Map()
  const copies = fx.silence([...new Set([...slots.values()].flat())], `${fx.prefix(internal)}of`)
  return new Map([...slots].map(([fid, names]) => [fid, names.map((n) => copies.get(n.toLowerCase()) ?? n)]))
}