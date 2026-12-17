import { describe, expect, it } from 'vitest'
import { Effects } from '../src/core/build/effects'
import * as glint from '../src/core/build/glint'
import { checkBatch } from '../src/core/build/batch'
import { Builder } from '../src/core/build/patch'
import * as tuning from '../src/core/build/tuning'
import { latin1 } from '../src/core/bytes'
import * as R from '../src/core/game/roster'
import * as nfxtool from '../src/core/mnroi/nfxtool'
import * as ngmtool from '../src/core/mnroi/ngmtool'
import * as nvbtool from '../src/core/mnroi/nvbtool'
import { Skeleton } from '../src/core/model/skeleton'
import * as imperfect from '../src/core/package/imperfect'
import { character, gameSource, ISO, makeGlb, pngBytes } from './helpers'

const src = () => gameSource()
const both = (base: string): imperfect.Glint => ({ right: imperfect.glintDefault(base, 'right'), left: imperfect.glintDefault(base, 'left') })
const OFF: imperfect.Glint = { right: null, left: null }

function packaged(base: string): imperfect.Character {
  const c = imperfect.newCharacter()
  c.internalName = 'TestHero'
  c.displayName = 'TEST HERO'
  c.base = base
  c.glb = makeGlb()
  c.materials = [{ ...imperfect.newMaterial(0, 'skin', true, '', [64, 64]), texture: 'textures/skin.png' }]
  c.files = new Map([['textures/skin.png', pngBytes()]])
  return c
}

const tree = (fx: Effects, name: string) => fx.tree([name]).map((b) => b.lines.slice(1, -1).map(nfxtool.tokens))
const values = (fx: Effects, name: string, key: string) => tree(fx, name).flat().filter((t) => t[0]?.toLowerCase() === key).map((t) => Number(t[1]))

describe('blade sheen manifest', () => {
  it('writes aura.glint only on a sheen base, and reads it back', () => {
    const c = packaged('elektra')
    expect((imperfect.manifest(c).aura as Record<string, unknown>).glint).toBeUndefined()
    c.aura.glint = { right: { bone: 'R.forearm', from: [0, 0, 0], to: [0.5, 0, -0.1] }, left: null }
    expect((imperfect.manifest(c).aura as Record<string, unknown>).glint).toEqual(c.aura.glint)
    const d = imperfect.load(imperfect.save(c))
    expect(d.aura.glint).toEqual(c.aura.glint)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
    c.base = 'storm'
    expect((imperfect.manifest(c).aura as Record<string, unknown>).glint).toBeUndefined()
    expect(imperfect.glintOf(c)).toBeNull()
  })

  it('refuses a bone the game has no role for, and notes the setting does nothing with an effect set', () => {
    const c = packaged('wolverine')
    const m = imperfect.manifest(c)
    ;(m.aura as Record<string, unknown>).glint = { right: { bone: 'claw', from: [0, 0, 0], to: [0, 0, 0] }, left: null }
    expect(() => imperfect.fromManifest(m, new Map(c.files))).toThrow(/aura.glint.right.bone/)
    c.aura.glint = OFF
    c.aura.set = 'doom'
    expect(imperfect.glintOf(c)).toBeNull()
    expect(imperfect.problems(c).some(([level, text]) => level === 'note' && text.includes('blade sheen'))).toBe(true)
  })

  it('takes a game bone by number', () => {
    const c = packaged('wolverine')
    c.aura.glint = { right: { bone: 39, from: [0, 0, 0], to: [0.5, 0, 0] }, left: null }
    expect(imperfect.load(imperfect.save(c)).aura.glint).toEqual(c.aura.glint)
    const m = imperfect.manifest(c)
    ;(m.aura as Record<string, unknown>).glint = { right: { bone: 1.5, from: [0, 0, 0], to: [0, 0, 0] }, left: null }
    expect(() => imperfect.fromManifest(m, new Map(c.files))).toThrow(/aura.glint.right.bone/)
  })

  it("fits a line down a prop's long axis, from the end nearer the bone", () => {
    const blade = Array.from({ length: 21 }, (_, k): [number, number, number] => [1 + k * 0.04, (k % 2) * 0.01, 2])
    expect(glint.fit(blade, [1.1, 0, 2])).toEqual({ from: [-0.1, 0.005, 0], to: [0.7, 0.005, 0] })
    expect(glint.fit([...blade].reverse(), [1.9, 0, 2])).toEqual({ from: [-0.1, 0.005, 0], to: [-0.9, 0.005, 0] })
  })

  it('mirrors the default line to the left hand', () => {
    const r = imperfect.glintDefault('wolverine', 'right'), l = imperfect.glintDefault('wolverine', 'left')
    expect([r.bone, l.bone]).toEqual(['R.hand', 'L.hand'])
    expect(l.from).toEqual([-r.from[0], r.from[1], r.from[2]])
    expect(l.to).toEqual([-r.to[0], r.to[1], r.to[2]])
  })
})

describe.skipIf(!ISO)('blade sheen', () => {
  const tun = (base: string) => new tuning.Tuning(src(), new R.BaseCharacter(src(), base))
  const nfx = () => new Effects(src().entry('Misc/game.nfx'))

  it('finds the fields that name the sheen', () => {
    expect(glint.fields(tun('wolverine'))).toEqual([80, 98, 99])
    expect(glint.fields(tun('elektra'))).toEqual([98, 99])
  })

  it('starts the default line where the base model runs its own sheen', () => {
    for (const base of imperfect.GLINT_BASES) {
      const b = new R.BaseCharacter(src(), base)
      const sk = Skeleton.ofBase(b)
      const m = ngmtool.read(b.bundleFiles()[0])[1][0]
      for (const hand of imperfect.GLINT_HANDS) {
        const spot = imperfect.glintDefault(base, hand)
        const bone = sk.node(spot.bone as string)!
        const at = sk.nodes[bone].pos
        const under = (n: number) => { for (let k = n; k >= 0; k = sk.nodes[k].parent) if (k === bone) return true; return false }
        const mean = (kind: number) => {
          const ps = m.attachments.filter(([n, k]) => k === kind && under(n)).map(([n, , , mat]) => [0, 1, 2].map((i) => sk.nodes[n].pos[i] + mat[12 + i] - at[i]))
          return [0, 1, 2].map((i) => ps.reduce((s, p) => s + p[i], 0) / ps.length)
        }
        mean(3).forEach((v, i) => expect(v).toBeCloseTo(spot.from[i], 2))
        mean(5).forEach((v, i) => expect(v).toBeCloseTo(spot.to[i], 2))
      }
    }
  })

  it('uses marker kinds no shipped model or effect does', () => {
    const kinds = new Set<number>()
    for (const key of Object.keys(R.BASES)) {
      const b = new R.BaseCharacter(src(), key)
      for (const alt of [false, true]) for (const m of ngmtool.read(b.bundleFiles(alt)[0])[1]) for (const [, kind] of m.attachments) kinds.add(kind)
    }
    for (const b of nfxtool.blocks(nfx().items)) {
      for (const t of b.lines.map(nfxtool.tokens)) if (['markertype', 'endmarker'].includes(t[0]?.toLowerCase()) && t.length >= 2) kinds.add(Number(t[1]))
    }
    expect(kinds.has(3) && kinds.has(5)).toBe(true)
    expect(kinds.has(glint.FROM_KIND) || kinds.has(glint.TO_KIND)).toBe(false)
  })

  it('turns it off: 98 and 99 empty, any other field an empty effect', () => {
    const fx = nfx()
    const out = glint.values(fx, tun('wolverine'), OFF, 'Synth')
    expect(out.get(98)!.every((v) => v === '')).toBe(true)
    expect(out.get(99)!.every((v) => v === '')).toBe(true)
    const none = out.get(80)!
    expect(new Set(none).size).toBe(1)
    expect(fx.by.get(none[0].toLowerCase())!.lines).toEqual([`controller ${none[0]}`, 'end'])
  })

  it("moves Elektra's sheen onto its own markers, one per hand", () => {
    const fx = nfx()
    const out = glint.values(fx, tun('elektra'), both('elektra'), 'Synth')
    for (const fid of [98, 99]) {
      const [name] = out.get(fid)!
      expect(new Set(out.get(fid))).toEqual(new Set([name]))
      expect(values(fx, name, 'markertype')).toEqual([glint.FROM_KIND])
      expect(values(fx, name, 'endmarker')).toEqual([glint.TO_KIND])
      expect(values(fx, name, 'marker_index').sort()).toEqual([1, 2])
      expect(values(fx, name, 'endmarker_id').sort()).toEqual([1, 2])
    }
    const left = glint.values(fx, tun('elektra'), { right: null, left: imperfect.glintDefault('elektra', 'left') }, 'Synth')
    expect(values(fx, left.get(99)![0], 'marker_index')).toEqual([glint.INDEX.left])
    const [problems] = nfxtool.problems(fx.items, 0x50000)
    expect(problems).toEqual([])
  })

  it("gives Wolverine one sheen per hand in place of one per claw, keeping the first's delay", () => {
    const fx = nfx()
    const out = glint.values(fx, tun('wolverine'), both('wolverine'), 'Synth')
    const name = out.get(99)![0]
    expect(out.get(80)![0]).toBe(name)
    expect(out.get(98)![0]).toBe('wolvGlint')
    const lines = fx.by.get(name.toLowerCase())!.lines.map(nfxtool.tokens)
    expect(lines.filter((t) => t[0] === 'effectname').length).toBe(2)
    expect(lines.filter((t) => t[0] === 'spawn_delay').map((t) => t[1])).toEqual(['0.3', '0.3'])
    expect(values(fx, name, 'markertype')).toEqual([glint.FROM_KIND])
  })

  it("keeps a hidden costume's sheen hidden", () => {
    const fx = nfx()
    const t = tun('elektra')
    const roots = [98, 99].map((fid) => t.value(fid) as string)
    const hidden = fx.tinted(roots, '#80808000', fx.copyPrefix('Synth', false))
    const current = new Map([98, 99].map((fid): [number, string[]] => [fid, Array(tuning.SLOTS).fill(hidden.get((t.value(fid) as string).toLowerCase())!)]))
    const out = glint.values(fx, t, both('elektra'), 'Synth', current)
    for (const fid of [98, 99]) expect(out.get(fid)).toEqual(current.get(fid))
  })

  it('builds the markers and fields', () => {
    const c = character('elektra')
    c.aura.glint = { right: { bone: 'R.forearm', from: [0.1, 0, 0], to: [0.3, 0, 0] }, left: null }
    const r = new Builder(src(), c).build()
    const sk = Skeleton.ofBase(new R.BaseCharacter(src(), 'elektra'))
    for (const costume of ['', '_alt']) {
      const atts = ngmtool.read(r.adds.get(`Bundles/synth${costume}.ngm`)!)[1][0].attachments
      const marks = atts.filter(([, k]) => k === glint.FROM_KIND || k === glint.TO_KIND)
      expect(marks.map(([node, kind, index, m]) => [node, kind, index, ...m.slice(12, 15)])).toEqual([
        [sk.node('R.forearm')!, glint.FROM_KIND, glint.INDEX.right, 0.1, 0, 0].map(Math.fround),
        [sk.node('R.forearm')!, glint.TO_KIND, glint.INDEX.right, 0.3, 0, 0].map(Math.fround),
      ])
      expect(atts.filter(([, k]) => k === 3 || k === 5).length).toBe(4)
    }
    const nvb = nvbtool.parseNvb(r.adds.get('Misc/PLAYER_Synth.nvb')!)
    const fields = nvbtool.parseNdb(src().entry('Misc/defaults.ndb')).fields('PLAYER')
    const fx = new Effects(r.sets.get('Misc/game.nfx')!)
    for (const fid of [98, 99]) {
      const names = nvb.slots(fid, fields[fid][1])!.map((v) => latin1(v).split('\0')[0])
      expect(values(fx, names[0], 'marker_index')).toEqual([glint.INDEX.right])
    }
    expect(r.notes.some((n) => n.startsWith("blade sheen: moved (the right hand's on R.forearm)"))).toBe(true)

    c.aura.glint = OFF
    const off = new Builder(src(), c).build()
    const nvbOff = nvbtool.parseNvb(off.adds.get('Misc/PLAYER_Synth.nvb')!)
    for (const fid of [98, 99]) expect(nvbOff.slots(fid, fields[fid][1])!.every((v) => latin1(v).split('\0')[0] === '')).toBe(true)
    expect(ngmtool.read(off.adds.get('Bundles/synth.ngm')!)[1][0].attachments.some(([, k]) => k === glint.FROM_KIND)).toBe(false)
  })

  it("counts a sheen character in the tuning list's room", () => {
    const chars = [0, 1, 2, 3, 4].map((i) => ({ ...character('wolverine', `Sheen${i}`), aura: { mode: 'base', tint: 'all', color: '#40A0FF', alt_color: '#50FF50', glint: OFF } }))
    const [check, r] = checkBatch(src(), chars)
    expect(r).toBeNull()
    expect(check.problems.some(([l, m]) => l === 'error' && m.includes('tuning list take 70 bytes where it has 53 free'))).toBe(true)
  })

  it('puts the markers on a game bone given by number, and refuses one the model lacks', () => {
    const c = character('wolverine')
    c.aura.glint = { right: { bone: 39, from: [0, 0, 0], to: [0.4, 0, 0] }, left: null }
    const r = new Builder(src(), c).build()
    const marks = ngmtool.read(r.adds.get('Bundles/synth.ngm')!)[1][0].attachments.filter(([, k]) => k === glint.FROM_KIND || k === glint.TO_KIND)
    expect(marks.map(([node, kind]) => [node, kind])).toEqual([[39, glint.FROM_KIND], [39, glint.TO_KIND]])
    expect(r.notes.some((n) => n.startsWith("blade sheen: moved (the right hand's on game bone 39)"))).toBe(true)
    c.aura.glint = { right: { bone: 72, from: [0, 0, 0], to: [0.4, 0, 0] }, left: null }
    expect(() => new Builder(src(), c).build()).toThrow(/no game bone 72/)
  })
})