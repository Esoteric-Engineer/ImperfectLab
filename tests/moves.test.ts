import { describe, expect, it } from 'vitest'
import * as moves from '../src/core/build/moves'
import { encodeLatin1, latin1 } from '../src/core/bytes'
import type * as ngbtool from '../src/core/mnroi/ngbtool'
import * as nmstool from '../src/core/mnroi/nmstool'

// Table for the Thing's super throw on Daredevil's skeleton.
const THING_TO_DD = new Map<number, number>([
  ...Array.from({ length: 36 }, (_, i): [number, number] => [i, i]),
  [37, 37],
  ...Array.from({ length: 14 }, (_, i): [number, number] => [38 + i, 42 + i]),
  [53, 57],
  ...Array.from({ length: 12 }, (_, i): [number, number] => [54 + i, 60 + i]),
])

const SET = '; a set\r\nbasedon male\r\nStand          A_Stand.nad   lowpriority\r\nSuperThrow     A_Grab.nad    dist -1.00 noloop ; pulls\r\n' +
  'SuperThrow     A_Grab.nad    noloop\r\noverlay wield\r\nStand          A_WieldStand.nad\r\nTail           never_read.nad'

describe('bone remapping', () => {
  it('maps a bone word\'s node and keeps its flags', () => {
    const map = new Map([[0, 3], [5, 9]])
    expect(moves.remapBone(5, map)).toBe(9)
    expect(moves.remapBone(0x20000, map)).toBe(0x20003)
    expect(moves.remapBone(0x20001, map)).toBeUndefined()
  })
})

describe('motion sets', () => {
  it('reads lines as the game does', () => {
    const s = nmstool.parse(encodeLatin1(SET))
    expect(s.basedon).toBe('male')
    const m = s.motions()
    expect([...m.keys()]).toEqual(['stand', 'superthrow'])
    expect(m.get('superthrow')).toEqual({ state: 'SuperThrow', anim: 'A_Grab.nad', opts: ['dist', '-1.00', 'noloop'] })
    expect(latin1(s.build())).toBe(SET)
  })

  it('replaces a state, adds one in the first overlay and renames animations', () => {
    const s = nmstool.parse(encodeLatin1(SET))
    s.set({ state: 'SuperThrow', anim: 'B_Grab.nad', opts: ['noloop', 'endpause'] })
    s.set({ state: 'Throw', anim: 'B_Throw.nad', opts: [] })
    s.rename('a_stand.nad', 'A_Stand_123456.nad')
    const again = nmstool.parse(s.build())
    const m = again.motions()
    expect([...m.keys()]).toEqual(['stand', 'superthrow', 'throw'])
    expect(m.get('superthrow')!.anim).toBe('B_Grab.nad')
    expect(m.get('stand')!.anim).toBe('A_Stand_123456.nad')
    const text = latin1(again.build())
    expect(text.match(/SuperThrow/g)!.length).toBe(1)
    expect(text.indexOf('B_Throw.nad')).toBeLessThan(text.indexOf('overlay wield'))
    expect(text.endsWith('Tail           never_read.nad')).toBe(true)
  })

  it('removes a state from the first overlay only', () => {
    const s = nmstool.parse(encodeLatin1(SET))
    s.remove('superthrow')
    s.remove('Stand')
    expect([...s.motions().keys()]).toEqual([])
    const text = latin1(s.build())
    expect(text).not.toContain('SuperThrow')
    expect(text).not.toContain('A_Stand.nad')
    expect(text).toContain('A_WieldStand.nad')
    expect(text.startsWith('; a set\r\nbasedon male\r\n')).toBe(true)
  })
})

describe('moves', () => {
  it('lists every state once', () => {
    const states = moves.MOVES.flatMap((m) => m.states.map((s) => s.toLowerCase()))
    expect(new Set(states).size).toBe(states.length)
    expect(moves.MOVE_IDS.get('SuperThrow')!.states).toEqual(['SuperThrow', 'SuperThrowFemale', 'SuperThrowBrute', 'SuperThrowVictim', 'SuperThrowVictimFemale', 'SuperThrowVictimBrute'])
    expect(moves.MOVE_IDS.has('FinishingMove')).toBe(false)
    for (const m of moves.MOVES) expect(moves.CATEGORIES).toContain(m.category)
  })

  it('matches bones across body classes by name', () => {
    expect(moves.boneMap('brute', 'male', 88)).toEqual(THING_TO_DD)
    expect([...moves.boneMap('male', 'male', 72).keys()]).toEqual(Array.from({ length: 72 }, (_, i) => i))
    const toFemale = moves.boneMap('male', 'female', 81)
    expect([...toFemale.values()].every((j) => j < 81)).toBe(true)
    expect(toFemale.get(1)).toBe(1)
  })

  it('moves tracks with their bones and drops the rest', () => {
    const key: ngbtool.Key = [0, [16384, 0, 0, 0]]
    const rec: ngbtool.Record = { name: 'X.nad', length: 10, head: new Uint8Array(0x30), pointers: [1, 2, 3], tracks: [[1, 0, [key]], [36, 0, [key]], [54, 1, [key]]], events: [], extra: [] }
    const out = moves.remapRecord(rec, THING_TO_DD)
    expect(out.tracks.map(([b, ch]) => [b, ch])).toEqual([[1, 0], [60, 1]])
    expect(out.pointers).toEqual([1, 3])
    const name = moves.ownName({ ...out, name: 'A_Very_Long_Animation_Name.nad' })
    expect(name).toMatch(/^A_Very_Long_Animatio_[0-9a-f]{6}\.nad$/)
    expect(name.length).toBeLessThanOrEqual(31)
  })

  it('poses a move as the idle, keeping its root, events and length', () => {
    const q = (a: number): ngbtool.Packed => [16384, a, 0, 0]
    const idle: ngbtool.Record = { name: 'Stand.nad', length: 10, head: new Uint8Array(0x30), pointers: [7, 8], extra: [],
      tracks: [[0, 1, [[0, [1, 0, 0, -32768]], [10, [1, 0, 0, -32768]]]], [5, 0, [[0, q(0)], [5, q(100)], [10, q(0)]]]], events: [[1, 2, 3, 4]] }
    const rec: ngbtool.Record = { name: 'Run.nad', length: 25, head: new Uint8Array(0x30), pointers: [1, 2], extra: [new Uint8Array(0x50)],
      tracks: [[0, 1, [[0, [0, 0, 0, -32768]], [25, [0, 9000, 0, -32768]]]], [5, 0, [[0, q(500)]]]], events: [[3, 0x48, 1, 0]] }
    const out = moves.idleRecord(rec, idle)
    expect(out.length).toBe(25)
    expect(out.events).toEqual(rec.events)
    expect(out.extra).toBe(rec.extra)
    expect(out.tracks[0]).toEqual(rec.tracks[0])
    expect(out.pointers).toEqual([1, 8])
    expect(out.tracks[1][2]).toEqual([[0, q(0)], [5, q(100)], [10, q(0)], [15, q(100)], [20, q(0)], [25, q(100)]])
    expect(moves.idleRecord({ ...rec, length: 7 }, idle).tracks[1][2]).toEqual([[0, q(0)], [5, q(100)], [7, q(60)]])
    expect(moves.idleOpts(['noframereset', 'move', '5.00'], ['lowpriority', 'fps', '25.50'])).toEqual(['noframereset', 'fps', '25.50'])
    expect(moves.idleOpts(['fps', '12.21', 'move', '1.80'], [])).toEqual([])
  })

  it('offers the other bases\' versions that cover the base\'s states', () => {
    const grab = moves.MOVE_IDS.get('SuperThrow')!
    const all = (prefix: string) => Object.fromEntries(grab.states.map((s) => [s.toLowerCase(), `${prefix}_${s}.nad`]))
    const cat: moves.Catalog = {
      daredevil: { body: 'male', motions: all('dd'), range: 3, damage: [] },
      thing: { body: 'brute', motions: all('thing'), range: 3, damage: [] },
      venom: { body: 'brute', motions: all('thing'), range: 3, damage: [] },
      wolverine: { body: 'male', motions: all('dd'), range: 3, damage: [] },
      storm: { body: 'female', motions: { superthrow: 'storm.nad' }, range: 3, damage: [] },
    }
    const opts = moves.options(cat, 'daredevil', grab)
    expect(opts.map((o) => o.from)).toEqual([['thing', 'venom']])
    expect(opts[0].body).toBe('brute')
    expect(moves.options(cat, 'storm', grab).map((o) => o.from)).toEqual([['thing', 'venom'], ['wolverine', 'daredevil']])
    expect(moves.options(cat, 'magneto', grab)).toEqual([])
  })

  it('offers versions without the follow-up states the game can do without', () => {
    const dodge = moves.MOVE_IDS.get('DodgeForward')!, land = moves.MOVE_IDS.get('JumpAttackDesc')!
    const entry = (motions: Record<string, string>) => ({ body: 'male', motions, range: 3, damage: [] })
    const cat: moves.Catalog = {
      daredevil: entry({ dodgeforward: 'dd.nad', dodgeforwardloop: 'dd_loop.nad', jumpattackdesc: 'dd_j.nad', jumpattackdescland: 'dd_l.nad' }),
      wolverine: entry({ dodgeforward: 'wv.nad', jumpattackdesc: 'wv_j.nad' }),
      venom: entry({ dodgeforwardloop: 'vn_loop.nad' }),
    }
    expect(moves.options(cat, 'daredevil', dodge).map((o) => [o.from, o.anims])).toEqual([[['wolverine'], ['wv.nad', null]]])
    expect(moves.options(cat, 'daredevil', land)).toEqual([])
    for (const s of moves.OPTIONAL) expect(moves.MOVES.some((m) => m.states.indexOf(s) > 0), s).toBe(true)
  })

  it('offers other bases\' states the base lacks for adding', () => {
    const up = moves.MOVE_IDS.get('WallClimbUp')!
    const cat: moves.Catalog = {
      thing: { body: 'brute', motions: {}, range: 3, damage: [] },
      spiderman: { body: 'male', motions: { wallclimbup: 'sp_up.nad' }, range: 3, damage: [] },
      venom: { body: 'brute', motions: { wallclimbup: 'vn_up.nad' }, range: 3, damage: [] },
      storm: { body: 'female', motions: {}, range: 3, damage: [] },
    }
    expect(moves.options(cat, 'thing', up)).toEqual([])
    expect(moves.addOptions(cat, 'thing', up).map((o) => [o.from, o.anims])).toEqual([[['spiderman'], ['sp_up.nad']], [['venom'], ['vn_up.nad']]])
    expect(moves.addOptions(cat, 'venom', up).map((o) => o.from)).toEqual([['spiderman']])
  })

  it('names a move for each state gliding adds', () => {
    for (const id of moves.GLIDE) expect(moves.MOVE_IDS.has(id), id).toBe(true)
  })
})