// Rounded cylinders on the bones that enhanced cloth stays out of (game/clothbody.s).
import type * as ngmtool from '../mnroi/ngmtool'
import type { Tri } from '../model/fit'
import { SIDES, type Skeleton } from '../model/skeleton'

export const SHAPE_KIND = 77 // past cloth's 76

type Vec3 = [number, number, number]

export interface Shape {
  node: number
  middle: Vec3 // from the bone
  half: Vec3 // half the cylinder's axis
  radius: number
  torso: boolean
}

export const MARGIN = 0.025
const LIMBS: [string, string | null, string, number][] = [
  ['upper_arm', 'upper_twist', 'forearm', 1], ['thigh', null, 'calf', 1], ['calf', null, 'foot', 1.15], // a calf's covers the heel
]
const FEWEST = 8

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const scaled = (a: number[], s: number) => a.map((v) => v * s) as Vec3
const plus = (a: number[], b: number[]) => a.map((v, i) => v + b[i]) as Vec3
const minus = (a: number[], b: number[]) => a.map((v, i) => v - b[i]) as Vec3

function percentile(values: number[], p: number): number {
  const v = [...values].sort((a, b) => a - b), at = ((v.length - 1) * p) / 100, k = Math.floor(at)
  return v[k] + (v[Math.min(k + 1, v.length - 1)] - v[k]) * (at - k)
}

const middleOf = (values: number[]) => (percentile(values, 10) + percentile(values, 90)) / 2

function byBone(tris: Map<number, Tri[]>): Map<number, Vec3[]> {
  const out = new Map<number, Map<string, Vec3>>()
  for (const list of tris.values()) {
    for (const tri of list) {
      for (const [pos, , , weights] of tri) {
        if (!weights.length) continue
        const [bone] = weights.reduce((a, b) => (b[1] > a[1] ? b : a))
        if (!out.has(bone)) out.set(bone, new Map())
        out.get(bone)!.set(pos.join(), [pos[0], pos[1], pos[2]])
      }
    }
  }
  return new Map([...out].map(([bone, points]) => [bone, [...points.values()]]))
}

// The chest goes first: a piece stays on the side of it that its points are on.
export function shapes(sk: Skeleton, tris: Map<number, Tri[]>): Shape[] {
  const points = byBone(tris), out: Shape[] = []
  const of = (nodes: (number | undefined)[]) => nodes.flatMap((n) => (n === undefined ? [] : points.get(n) ?? []))
  const at = (role: string) => sk.nodes[sk.node(role)!].pos
  const torso = of(sk.nodes.filter((n) => n.group === 'torso' && n.index && n.role !== 'neck' && n.role !== 'head').map((n) => n.index))
  const low = at('L.thigh')[2] - 0.05, high = at('R.upper_arm')[2] + 0.02
  ;['chest', 'spine', 'pelvis'].forEach((role, k) => {
    const top = high - ((high - low) * k) / 3, bottom = high - ((high - low) * (k + 1)) / 3
    const band = torso.filter((p) => p[2] >= bottom && p[2] <= top)
    if (band.length < FEWEST) return
    const depths = band.map((p) => p[1])
    const radius = (percentile(depths, 90) - percentile(depths, 10)) / 2 + MARGIN
    const wide = percentile(band.map((p) => Math.abs(p[0])), 90) + MARGIN
    out.push({ node: sk.node(role)!, middle: minus([0, middleOf(depths), (top + bottom) / 2], at(role)), half: [Math.max(0, wide - 0.6 * radius), 0, 0], radius, torso: true })
  })
  if (!out.length) return out
  for (const side of SIDES) {
    for (const [from, twist, to, reach] of LIMBS) {
      const start = at(`${side}.${from}`), axis = minus(at(`${side}.${to}`), start), square = dot(axis, axis)
      const off = of([sk.node(`${side}.${from}`), twist ? sk.node(`${side}.${twist}`) : undefined]).flatMap((p) => {
        const d = minus(p, start), along = dot(d, axis) / square
        return along > 0.1 && along < 0.9 ? [minus(d, scaled(axis, along))] : []
      })
      if (off.length < FEWEST) continue
      const raw = [0, 1, 2].map((i) => middleOf(off.map((p) => p[i]))), middle = minus(raw, scaled(axis, dot(raw, axis) / square))
      const half = scaled(axis, reach / 2)
      out.push({ node: sk.node(`${side}.${from}`)!, middle: plus(middle, half), half, radius: percentile(off.map((p) => Math.hypot(...minus(p, middle))), 80) + MARGIN, torso: false })
    }
  }
  return out
}

// model.size scales a marker's place but not its axes.
export function markers(render: ngmtool.Model, list: Shape[], size: number) {
  list.forEach(({ node, middle, half, radius, torso }, i) => {
    render.attachments.push([node, SHAPE_KIND, i, [...scaled(half, size), 0, 0, radius * size, 0, 0, 0, 0, torso ? 1 : 0, 0, ...middle, 1]])
  })
}