import { describe, expect, it } from 'vitest'
import * as holster from '../src/core/build/holster'
import { MOVES } from '../src/core/build/moves'
import * as props from '../src/core/build/props'
import * as ngbtool from '../src/core/mnroi/ngbtool'
import type * as ngmtool from '../src/core/mnroi/ngmtool'

type V3 = [number, number, number]

// A spine, a right arm and a right thigh, with a chest prop bone (40).
const AT = new Map<number, [V3, number]>([
  [0, [[0, 0, 0], -1]], [1, [[0, 0, 1], 0]], [3, [[0, 0, 1.4], 1]], [27, [[0.75, 0, 1.55], 3]], [40, [[0.1, -0.1, 1.4], 3]], [65, [[0.1, 0, 0.95], 1]],
])
const MODEL: Pick<ngmtool.Model, 'nodes'> = {
  nodes: Array.from({ length: 66 }, (_, i): ngmtool.Node => {
    const [p, parent] = AT.get(i) ?? [[0, 0, 0] as V3, 0]
    const q = parent < 0 ? [0, 0, 0] : AT.get(parent)![0]
    return [[p[0] - q[0], p[1] - q[1], p[2] - q[2], 0], [-p[0], -p[1], -p[2], 0], parent, 0]
  }),
}
const STATES = new Map([['SuperAttack1', 47], ['SuperAirThrow', 179], ['SuperAirThrowFemale', 180], ['SuperAirThrowBrute', 181]])
const apply = (k: number[], p: V3): V3 => [0, 1, 2].map((c) => p[0] * k[c] + p[1] * k[3 + c] + p[2] * k[6 + c] + k[9 + c]) as V3
const PLAN: props.Plan = { bone: 40, hand: 27, anchor: 65, holster: { position: [0.1, 0, -0.1], rotation: [0, 90, 0] }, center: [0.8, 0, 1.5],
  moves: { SuperAttack1: null, SuperAirThrow: { position: [0, 0.02, 0], rotation: [0, 0, 90] } } }

describe('props', () => {
  it("holds a move's own states, not its victim's", () => {
    expect(props.heldStates('SuperAirThrow')).toEqual(['SuperAirThrow', 'SuperAirThrowFemale', 'SuperAirThrowBrute'])
    expect(props.heldStates('SuperWallAttackStart')).toEqual(['SuperWallAttackStart', 'SuperWallAttackLoop', 'SuperWallAttackEnd'])
    expect(props.heldStates('Nothing')).toEqual([])
  })

  it('puts the middle in the holster from the anchor, and turns a grip about the middle', () => {
    const e = props.entry('Synth', MODEL, [PLAN], STATES)
    expect(e.nodes).toBe(66)
    expect(e.props[0].bind).toEqual(ngbtool.pose(MODEL, null, 0)[40][1])
    expect(e.lines).toEqual([{ prop: 0, motion: 47, grip: null }, { prop: 0, motion: 179, grip: 0 }, { prop: 0, motion: 180, grip: 0 }, { prop: 0, motion: 181, grip: 0 }])
    apply(e.props[0].k, PLAN.center).forEach((x, i) => expect(x).toBeCloseTo([0.2, 0, 0.85][i], 6))
    const tip = holster.sub(apply(e.props[0].k, [0.9, 0, 1.5]), apply(e.props[0].k, PLAN.center))
    tip.forEach((x, i) => expect(x).toBeCloseTo([0, 0, -0.1][i], 6))
    const g = e.grips[0]
    apply(g, PLAN.center).forEach((x, i) => expect(x).toBeCloseTo([0.8, 0.02, 1.5][i], 6))
    holster.sub(apply(g, [0.9, 0, 1.5]), apply(g, PLAN.center)).forEach((x, i) => expect(x).toBeCloseTo([0, 0.1, 0][i], 6))
  })

  it('sizes the places with the character', () => {
    const s = props.sized(PLAN, 2)
    expect([s.center, s.holster.position, s.moves.SuperAirThrow!.position, s.holster.rotation]).toEqual([[1.6, 0, 3], [0.2, 0, -0.2], [0, 0.04, 0], [0, 90, 0]])
    expect(props.sized(PLAN, 1)).toBe(PLAN)
  })

  it('gives each state to one move only, so two moves of a prop never share a motion', () => {
    const states = MOVES.flatMap((m) => m.states)
    expect(new Set(states).size).toBe(states.length)
  })

  it('refuses a prop held by itself, a missing motion, and a move with no state of its own', () => {
    expect(() => props.entry('Synth', MODEL, [{ ...PLAN, hand: 40 }], STATES)).toThrow(/by itself/)
    expect(() => props.entry('Synth', MODEL, [{ ...PLAN, moves: { SuperAttack2: null } }], STATES)).toThrow(/no motion SuperAttack2/)
    expect(() => props.entry('Synth', MODEL, [{ ...PLAN, anchor: 70 }], STATES)).toThrow(/no game bone 70/)
  })
})