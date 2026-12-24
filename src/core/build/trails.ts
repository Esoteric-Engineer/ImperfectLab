// Motion trails: ribbons swept between joints, as the game's blade trails (ddBatonSTrl), named in EFFECT2 with the flames.
import { LabError } from '../errors'
import * as nfxtool from '../mnroi/nfxtool'
import type * as ngmtool from '../mnroi/ngmtool'
import type { Tri } from '../model/fit'
import type { Skeleton } from '../model/skeleton'
import type { Blood, Cloth, Eyes, Flames, Trails } from '../package/imperfect'
import * as cloth from './cloth'
import { Effects, hexAlpha, hexRgb, hidden, num } from './effects'
import * as eyes from './eyes'
import * as flames from './flames'

export const TRAIL_KIND = 68 // unused by any shipped model or effect

const JOINTS: { bone?: string; part?: string }[] = [
  { bone: 'R.upper_arm' }, { bone: 'R.forearm' }, { part: 'r_hand' },
  { bone: 'L.upper_arm' }, { bone: 'L.forearm' }, { part: 'l_hand' },
  { bone: 'R.thigh' }, { bone: 'R.calf' }, { bone: 'R.foot' },
  { bone: 'L.thigh' }, { bone: 'L.calf' }, { bone: 'L.foot' },
  { bone: 'pelvis' }, { bone: 'neck' }, { part: 'head' },
]

export const SEGMENTS: Record<string, [number, number][]> = {
  arms: [[0, 1], [1, 2], [3, 4], [4, 5]],
  legs: [[6, 7], [7, 8], [9, 10], [10, 11]],
  body: [[12, 13]],
  head: [[13, 14]],
}

const TRAIL = nfxtool.TYPES.indexOf('trail'), CONTROLLER = nfxtool.TYPES.indexOf('controller')

export const hasAny = (t: Trails) => t.parts.length > 0 && hidden(t.color, t.alt_color).includes(false)

export function markers(render: ngmtool.Model, sk: Skeleton, tris: Map<number, Tri[]>, parts: string[]): string[] {
  const empty: string[] = []
  const joints = new Set(parts.flatMap((p) => SEGMENTS[p].flat()))
  for (const j of [...joints].sort((a, b) => a - b)) {
    const { bone, part } = JOINTS[j]
    if (part) {
      const [anchor, off] = flames.partMiddle(sk, tris, part, `${part} motion trail`)
      if (!off) empty.push(part)
      render.attachments.push(flames.attachment(anchor, TRAIL_KIND, j, off ?? [0, 0, 0]))
      continue
    }
    const node = sk.node(bone!)
    if (node === undefined) throw new LabError(`the base has no ${bone} bone for its motion trails`)
    render.attachments.push(flames.attachment(node, TRAIL_KIND, j, [0, 0, 0]))
  }
  return empty
}

function ribbon(color: string, length: number): string[] {
  const [r, g, b] = hexRgb(color)
  return [
    `startcol (${hexAlpha(color)},${r},${g},${b})`,
    `endcol (0,${r},${g},${b})`,
    `sampledelay ${num(Math.max(0.005, length / 50))}`,
    'max_particles 50',
    `part_life ${num(length)}`,
    `markertype ${TRAIL_KIND}`,
    `endmarker ${TRAIL_KIND}`,
    'type_flags 0x1',
    'flags 0x20100000',
  ]
}

const GROUPS = [['arms'], ['legs'], ['body', 'head']]

export function effectNames(fx: Effects, t: Trails, internal: string): [string | null, string | null] | null {
  if (!hasAny(t)) return null
  const prefix = `${fx.prefix(internal)}tr`
  const hide = hidden(t.color, t.alt_color)
  const costume = (color: string, i: number): string | null => {
    if (hide[i]) return null
    const trail = flames.add(fx, TRAIL, ribbon(color, t.length), prefix)
    const groups = GROUPS.map((g) => g.filter((p) => t.parts.includes(p))).filter((g) => g.length).map((g) =>
      flames.add(fx, CONTROLLER, g.flatMap((p) => SEGMENTS[p].flatMap(([a, b]) => [`effectname ${trail}`, `marker_index ${a}`, `endmarker_id ${b}`])), prefix))
    return groups.length === 1 ? groups[0] : flames.add(fx, CONTROLLER, groups.map((n) => `effectname ${n}`), prefix)
  }
  return [costume(t.color, 0), costume(t.alt_color, 1)]
}

// The flames, trails, eyes and cloth per costume, under one controller when a costume has more than one.
export function alwaysOn(fx: Effects, f: Flames, t: Trails, internal: string, e: Eyes | null = null, cl: Cloth | null = null): [string | null, string | null] | null {
  const all = [flames.effectNames(fx, f, internal), effectNames(fx, t, internal), e ? eyes.effectNames(fx, e, internal) : null, cl ? cloth.effectNames(fx, cl, internal) : null]
    .filter((x): x is [string | null, string | null] => x !== null)
  if (!all.length) return null
  const prefix = `${fx.prefix(internal)}tr`
  const costume = (i: number): string | null => {
    const names = all.map((x) => x[i]).filter((n): n is string => n !== null)
    return names.length > 1 ? flames.add(fx, CONTROLLER, names.map((n) => `effectname ${n}`), prefix) : names[0] ?? null
  }
  return [costume(0), costume(1)]
}

export function label(f: Flames, t: Trails, e: Eyes | null = null, cl: Cloth | null = null, blood: Blood | null = null): string {
  const on = [flames.hasAny(f) ? 'flames' : '', hasAny(t) ? 'motion trails' : '', e && eyes.hasAny(e) ? 'glowing eyes' : '', cloth.hasAny(cl) ? 'cloth' : '', blood ? 'blood color' : ''].filter(Boolean)
  return on.length > 2 ? `${on.slice(0, -1).join(', ')} and ${on[on.length - 1]}` : on.join(' and ')
}

export function cost(f: Flames, t: Trails, e: Eyes | null = null, cl: Cloth | null = null): number {
  if (!flames.hasAny(f) && !hasAny(t) && !(e && eyes.hasAny(e)) && !cloth.hasAny(cl)) return 0
  const fx = new Effects(new Uint8Array())
  fx.append([new nfxtool.Block(nfxtool.TYPES.indexOf('partsys'), flames.BODY, [`partsys ${flames.BODY}`, 'material x', 'end'], true)])
  const before = fx.used()
  alwaysOn(fx, f, t, 'xx', e, cl)
  return fx.used() - before
}