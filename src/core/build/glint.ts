// Blade sheen (aura.glint): fields 98/99 run it from blade marker 3 to 5, which also place the power-mode hits.
import { LabError } from '../errors'
import * as nfxtool from '../mnroi/nfxtool'
import type * as ngmtool from '../mnroi/ngmtool'
import * as nvbtool from '../mnroi/nvbtool'
import type { Skeleton } from '../model/skeleton'
import { GLINT_HANDS, GLINT_POSITION, type Glint, type GlintHand, type GlintSpot } from '../package/imperfect'
import type { Effects } from './effects'
import * as flames from './flames'
import { principal } from './gun'
import * as tuning from './tuning'

export const FIELDS = [98, 99]
export const FROM_KIND = 74, TO_KIND = 75 // past the last kind a shipped model uses (73)
export const INDEX: Record<GlintHand, number> = { left: 1, right: 2 }
const BLADE_FROM = 3, BLADE_TO = 5
const CONTROLLER = nfxtool.TYPES.indexOf('controller')
const MARKER_KEYS = ['marker_index', 'endmarker_id']

const slotsOf = (tun: tuning.Tuning, fid: number) => Array.from({ length: tuning.SLOTS }, (_, s) => tun.value(fid, s) as string)
const keyOf = (line: string) => nfxtool.tokens(line)[0]?.toLowerCase() ?? ''

export const isOff = (g: Glint) => GLINT_HANDS.every((h) => !g[h])

// 98, 99 and any field naming the same effects (Wolverine's 80).
export function fields(tun: tuning.Tuning): number[] {
  const roots = new Set(FIELDS.flatMap((fid) => slotsOf(tun, fid)).filter(Boolean).map((n) => n.toLowerCase()))
  return tun.fieldsOf(nvbtool.T_EFFECT).filter((fid) => FIELDS.includes(fid) || slotsOf(tun, fid).some((n) => roots.has(n.toLowerCase())))
}

function onBlade(fx: Effects, name: string): boolean {
  return fx.tree([name]).some((b) => b.lines.slice(1).map(nfxtool.tokens).some((t) => t.length >= 2 &&
    ((t[0].toLowerCase() === 'markertype' && Number(t[1]) === BLADE_FROM) || (t[0].toLowerCase() === 'endmarker' && Number(t[1]) === BLADE_TO))))
}

// A copy of name's effect tree that runs on the glint markers of hands.
function moved(fx: Effects, name: string, hands: number[], prefix: string, memo: Map<string, string>): string {
  const key = name.toLowerCase()
  if (memo.has(key)) return memo.get(key)!
  const b = fx.by.get(key)
  let out = name
  if (b && onBlade(fx, name)) {
    const line = (l: string, index: number | null = null): string => {
      const t = nfxtool.tokens(l)
      const k = t[0]?.toLowerCase() ?? ''
      if (t.length < 2) return l
      if (k === 'markertype' && Number(t[1]) === BLADE_FROM) return `${t[0]} ${FROM_KIND}`
      if (k === 'endmarker' && Number(t[1]) === BLADE_TO) return `${t[0]} ${TO_KIND}`
      if (index !== null && MARKER_KEYS.includes(k)) return `${t[0]} ${index}`
      if (k === 'effectname' && fx.has(t[1])) return `${t[0]} ${moved(fx, t[1], hands, prefix, memo)}`
      return l
    }
    const body = b.lines.slice(1, b.lines.length - (b.ended ? 1 : 0))
    let lines = body.map((l) => line(l))
    if (b.type === CONTROLLER) {
      const head: string[] = [], entries: string[][] = []
      for (const l of body) {
        if (keyOf(l) === 'effectname') entries.push([l])
        else (entries.length ? entries[entries.length - 1] : head).push(l)
      }
      const perMarker = (e: string[]) => e.some((l) => MARKER_KEYS.includes(keyOf(l)))
      const first = entries.find(perMarker)
      lines = [...head, ...entries.flatMap((e) => (!perMarker(e) ? e.map((l) => line(l)) : e === first ? hands.flatMap((i) => e.map((l) => line(l, i))) : []))]
    }
    out = flames.add(fx, b.type, lines, prefix)
  }
  memo.set(key, out)
  return out
}

// The sheen's field values, from the patch's (a tint's copies) or else the base's.
export function values(fx: Effects, tun: tuning.Tuning, g: Glint, internal: string, current: Map<number, string[]> = new Map()): Map<number, string[]> {
  const prefix = `${fx.prefix(internal)}gl`
  const hands = GLINT_HANDS.filter((h) => g[h]).map((h) => INDEX[h])
  const memo = new Map<string, string>()
  const out = new Map<number, string[]>()
  for (const fid of fields(tun)) {
    const now = current.get(fid) ?? slotsOf(tun, fid)
    // 98 and 99 are only read by code, which takes an empty name; an animation may fire the others
    if (!hands.length) out.set(fid, now.map(() => (FIELDS.includes(fid) ? '' : flames.add(fx, CONTROLLER, [], prefix))))
    else out.set(fid, now.map((n) => (n ? moved(fx, n, hands, prefix, memo) : n)))
  }
  return out
}

function boneOf(sk: Skeleton, spot: GlintSpot): number {
  const node = typeof spot.bone === 'number' ? (spot.bone < sk.nodes.length ? spot.bone : undefined) : sk.node(spot.bone)
  if (node === undefined) throw new LabError(`the model has no ${typeof spot.bone === 'number' ? `game bone ${spot.bone}` : `${spot.bone} bone`} for the blade sheen`)
  return node
}

export function markers(render: ngmtool.Model, sk: Skeleton, g: Glint) {
  render.attachments = render.attachments.filter(([, kind]) => kind !== FROM_KIND && kind !== TO_KIND)
  for (const hand of GLINT_HANDS) {
    const spot = g[hand]
    if (!spot) continue
    const node = boneOf(sk, spot)
    render.attachments.push(flames.attachment(node, FROM_KIND, INDEX[hand], spot.from), flames.attachment(node, TO_KIND, INDEX[hand], spot.to))
  }
}

export function line(sk: Skeleton, spot: GlintSpot): [[number, number, number], [number, number, number]] {
  const at = sk.nodes[boneOf(sk, spot)].pos
  const add = (off: number[]) => [0, 1, 2].map((i) => at[i] + off[i]) as [number, number, number]
  return [add(spot.from), add(spot.to)]
}

// A line down a prop's long axis, from the end nearer the bone, as offsets from it.
export function fit(points: [number, number, number][], bone: [number, number, number]): Pick<GlintSpot, 'from' | 'to'> {
  if (!points.length) throw new LabError('the prop has no vertices to fit the blade sheen to')
  const mean = [0, 1, 2].map((i) => points.reduce((s, p) => s + p[i], 0) / points.length) as [number, number, number]
  const axis = principal(points, mean)
  const along = points.map((p) => [0, 1, 2].reduce((s, i) => s + (p[i] - mean[i]) * axis[i], 0))
  const end = (t: number) => [0, 1, 2].map((i) => mean[i] + axis[i] * t)
  const [a, b] = [end(Math.min(...along)), end(Math.max(...along))]
  const far = (p: number[]) => Math.hypot(...[0, 1, 2].map((i) => p[i] - bone[i]))
  const [from, to] = far(a) <= far(b) ? [a, b] : [b, a]
  const offset = (p: number[]) => [0, 1, 2].map((i) => Math.min(GLINT_POSITION[1], Math.max(GLINT_POSITION[0], Math.round((p[i] - bone[i]) * 1000) / 1000))) as [number, number, number]
  return { from: offset(from), to: offset(to) }
}