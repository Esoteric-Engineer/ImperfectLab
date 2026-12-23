// Held props (manifest `props`), posed by props.s.
import { LabError } from '../errors'
import type { PropsCharacter } from '../game/dol'
import * as ngbtool from '../mnroi/ngbtool'
import type * as ngmtool from '../mnroi/ngmtool'
import type { Skeleton } from '../model/skeleton'
import * as holster from './holster'
import { MOVE_IDS, UNPLAYED } from './moves'

type Vec3 = ngbtool.Vec3

export const MAX = 4
export const STATES_MAX = 32
export const GRIPS_MAX = 8
export const HAND_REACH = 0.5 // a prop further than this from its hand at bind likely wasn't modeled in the hand.

export interface Place {
  position: Vec3
  rotation: Vec3
}

export interface Grip extends Place {
  hand?: number
}

export interface Plan {
  bone: number
  hand: number
  anchor: number
  holster: Place
  center: Vec3
  moves: Record<string, Grip | null>
}

// A move's own states, not the opponent's.
export const heldStates = (id: string): string[] => MOVE_IDS.get(id)?.states.filter((s) => holster.role(s) !== null) ?? []
// Moves whose states main.dol never numbers.
export const NO_MOTION: ReadonlySet<string> = new Set([...UNPLAYED, 'Special1'])
export const holdable = (id: string) => heldStates(id).length > 0 && !NO_MOTION.has(id)

export const isPropBone = (sk: Skeleton, bone: number) => / prop( base)?$/.test(sk.nodes[bone]?.name ?? '')
export const propBones = (sk: Skeleton): number[] => sk.nodes.filter((n) => isPropBone(sk, n.index)).map((n) => n.index)

export function sized(p: Plan, size: number): Plan {
  if (size === 1) return p
  const k = (v: Vec3) => v.map((x) => x * size) as Vec3
  const place = <T extends Place>(q: T): T => ({ ...q, position: k(q.position) })
  return { ...p, holster: place(p.holster), center: k(p.center), moves: Object.fromEntries(Object.entries(p.moves).map(([id, g]) => [id, g && place(g)])) }
}

// p -> R (p - center) + center + position, before the hand's skin matrix.
export function gripK(g: Place, center: Vec3): number[] {
  const R = holster.turn(g.rotation)
  return holster.kOf(R, holster.add(holster.sub(center, holster.apply(R, center)), g.position))
}

// A grip in another hand starts from the prop moved by the hands' offset at bind.
export const otherHand = <T extends Place>(g: T, from: Vec3, to: Vec3): T => ({ ...g, position: holster.add(g.position, holster.sub(to, from)) })

// model: as the game draws it (with any gun bones, at the character's size); states: main.dol's motion ids by state name.
export function entry(internal: string, model: Pick<ngmtool.Model, 'nodes'>, plans: Plan[], states: Map<string, number>): PropsCharacter {
  const bind = ngbtool.pose(model, null, 0)
  const out: PropsCharacter = { internal, nodes: 0, props: [], lines: [], grips: [] }
  plans.forEach((p, i) => {
    for (const b of [p.bone, p.hand, p.anchor]) if (b >= model.nodes.length) throw new LabError(`the skeleton has no game bone ${b} for a prop`)
    if (p.bone === p.hand || p.bone === p.anchor) throw new LabError(`a prop on game bone ${p.bone} can't be held or holstered by itself`)
    out.nodes = Math.max(out.nodes, p.bone + 1, p.hand + 1, p.anchor + 1)
    out.props.push({ bone: p.bone, hand: p.hand, anchor: p.anchor, bind: bind[p.bone][1], k: holster.holsterK(bind, p.anchor, { ...p.holster, center: p.center }) })
    for (const [id, g] of Object.entries(p.moves)) {
      const held = heldStates(id)
      if (!held.length) throw new LabError(`${MOVE_IDS.get(id)?.label ?? id} has no state of the character's own to hold a prop in`)
      const hand = g?.hand !== undefined && g.hand !== p.hand ? g.hand : undefined
      if (hand !== undefined) {
        if (hand >= model.nodes.length) throw new LabError(`the skeleton has no game bone ${hand} to hold a prop`)
        out.nodes = Math.max(out.nodes, hand + 1)
      }
      const grip = g ? out.grips.push(gripK(hand === undefined ? g : otherHand(g, bind[p.hand][1], bind[hand][1]), p.center)) - 1 : null
      for (const s of held) {
        const motion = states.get(s)
        if (motion === undefined) throw new LabError(`main.dol has no motion ${s}`)
        out.lines.push({ prop: i, motion, grip, ...(hand === undefined ? {} : { hand }) })
      }
    }
  })
  return out
}