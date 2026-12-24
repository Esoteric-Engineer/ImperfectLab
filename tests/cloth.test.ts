import { describe, expect, it } from 'vitest'
import * as cloth from '../src/core/build/cloth'
import { Effects } from '../src/core/build/effects'
import * as glint from '../src/core/build/glint'
import { Builder } from '../src/core/build/patch'
import * as trails from '../src/core/build/trails'
import { latin1 } from '../src/core/bytes'
import * as R from '../src/core/game/roster'
import { Templates } from '../src/core/game/roster'
import * as nfxtool from '../src/core/mnroi/nfxtool'
import * as ngmtool from '../src/core/mnroi/ngmtool'
import { Skeleton } from '../src/core/model/skeleton'
import * as imperfect from '../src/core/package/imperfect'
import { character, gameSource, ISO, makeGlb, pngBytes } from './helpers'

const src = () => gameSource()
const tokens = (fx: Effects, name: string) => fx.by.get(name.toLowerCase())!.lines.slice(1, -1).map(nfxtool.tokens)
const value = (fx: Effects, name: string, key: string) => tokens(fx, name).filter((t) => t[0] === key).map((t) => t[1])

function packaged(): imperfect.Character {
  const c = imperfect.newCharacter()
  c.internalName = 'TestHero'
  c.base = 'ironman'
  c.glb = makeGlb()
  c.materials = [{ ...imperfect.newMaterial(0, 'skin', true, '', [64, 64]), texture: 'textures/skin.png' }]
  c.files = new Map([['textures/skin.png', pngBytes()]])
  return c
}

describe('cloth manifest', () => {
  it('writes cloth only with pieces, and reads it back', () => {
    const c = packaged()
    expect(imperfect.manifest(c).cloth).toBeUndefined()
    const cape = { ...imperfect.clothPreset('cape'), texture: 'textures/cloth1.png', color: '#FFFFFF', alt_color: '#FFFFFF00' }
    c.cloth = { pieces: [imperfect.clothPreset('hair'), cape, { ...imperfect.clothPreset('tail'), points: [{ bone: 1, offset: [0, -0.1, 0] }, { bone: 'pelvis', offset: [0.01, -0.1, 0] }] }] }
    c.files.set('textures/cloth1.png', pngBytes())
    const d = imperfect.load(imperfect.save(c))
    expect(d.cloth).toEqual(c.cloth)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
  })

  it('refuses unknown presets and bones, too few points, and settings out of range', () => {
    const c = packaged()
    c.cloth = { pieces: [imperfect.clothPreset('tail')] }
    const broken = (edit: (p: Record<string, unknown>) => void) => {
      const m = structuredClone(imperfect.manifest(c))
      edit((m.cloth as { pieces: Record<string, unknown>[] }).pieces[0])
      return () => imperfect.fromManifest(m, new Map(c.files))
    }
    expect(broken((p) => { p.preset = 'wig' })).toThrow(/cloth.pieces\[0\].preset/)
    expect(broken((p) => { p.points = [{ bone: 'tail', offset: [0, 0, 0] }, { bone: 'pelvis', offset: [0, 0, 0] }] })).toThrow(/points\[0\].bone/)
    expect(broken((p) => { p.points = [{ bone: 'pelvis', offset: [0, 0, 0] }] })).toThrow(/2 to 12 points/)
    expect(broken((p) => { p.columns = 1 })).toThrow(/columns/)
    expect(broken((p) => { p.width = -0.1 })).toThrow(/width/)
    expect(broken((p) => { p.cutscenes = 1 })).toThrow(/cutscenes/)
    expect(imperfect.fromManifest((() => { const m = structuredClone(imperfect.manifest(c)); delete (m.cloth as { pieces: Record<string, unknown>[] }).pieces[0].width; return m })(), new Map(c.files)).cloth.pieces[0].width).toBe(imperfect.clothPreset('tail').width)
    expect(broken((p) => { p.texture = 'textures/nope.png' })).toThrow(/texture/)
  })

  it('reports a missing texture', () => {
    const c = packaged()
    c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), texture: 'textures/cloth1.png' }] }
    expect(imperfect.problems(c).some(([level, text]) => level === 'error' && text.includes('cloth piece 1'))).toBe(true)
  })

  it('splits a piece of more than nine panels over controllers of at most 28 records', () => {
    const fx = new Effects(new Uint8Array())
    const points = Array.from({ length: imperfect.CLOTH_MAX_POINTS }, (_, i) => ({ bone: 'head', offset: [i / 100, 0, 0] as [number, number, number] }))
    const [normal] = cloth.effectNames(fx, { pieces: [{ ...imperfect.clothPreset('hair'), points, closed: true }] }, 'Synth')!
    expect(nfxtool.problems(fx.items, 0x50000)[0]).toEqual([])
    const kids = tokens(fx, normal!).filter((t) => t[0] === 'effectname').map((t) => t[1])
    expect(kids.map((k) => tokens(fx, k).filter((t) => t[0] === 'effectname').length)).toEqual([9, 3])
  })

  it('links neighboring points, and the last to the first when closed', () => {
    expect(imperfect.clothPanels(imperfect.clothPreset('cape'))).toEqual([[0, 1]])
    expect(imperfect.clothPanels(imperfect.clothPreset('tail'))).toEqual([[0, 1], [1, 2], [2, 0]])
    expect(imperfect.clothPanels(imperfect.clothPreset('tendrils'))).toEqual([[0, 1], [1, 2], [2, 0]])
    expect(imperfect.clothPanels(imperfect.clothPreset('hair')).length).toBe(8)
  })
})

describe('cloth effects', () => {
  it('sizes uploads to powers of two up to 256', () => {
    expect(cloth.textureSize(300, 100)).toEqual([256, 64])
    expect(cloth.textureSize(5, 1024)).toEqual([8, 256])
  })

  it('names one texture per upload, and the game hair for the rest', () => {
    const c: imperfect.Cloth = { pieces: [imperfect.clothPreset('hair'), { ...imperfect.clothPreset('cape'), texture: 'textures/b.png' }, { ...imperfect.clothPreset('tail'), texture: 'textures/b.png' }, { ...imperfect.clothPreset('tail'), texture: 'textures/a.png' }] }
    expect(cloth.textureNames(c, 'Synth')).toEqual([cloth.STOCK_TEXTURE, 'Synthcloth1', 'Synthcloth1', 'Synthcloth2'])
  })

  it('hangs each piece from its own markers, in one controller per costume', () => {
    const fx = new Effects(new Uint8Array())
    const hair = imperfect.clothPreset('hair'), tendrils = { ...imperfect.clothPreset('tendrils'), alt_color: '#00000000' }
    const [normal, alt] = cloth.effectNames(fx, { pieces: [hair, tendrils] }, 'Synth')!
    const entries = (name: string): [string, number, number][] => {
      const t = tokens(fx, name)
      return t.flatMap((x, i) => (x[0] !== 'effectname' ? [] : t[i + 1]?.[0] === 'marker_index' ? [[x[1], Number(t[i + 1][1]), Number(t[i + 2][1])] as [string, number, number]] : entries(x[1])))
    }
    const n = entries(normal!)
    expect(n.map(([, a, b]) => [a, b])).toEqual([...imperfect.clothPanels(hair), ...imperfect.clothPanels(tendrils).map(([a, b]) => [a + 9, b + 9])])
    const [hairBlock, tendrilBlock] = [n[0][0] as string, n[8][0] as string]
    expect(value(fx, hairBlock, 'markertype')).toEqual([String(cloth.CLOTH_KIND)])
    expect(value(fx, hairBlock, 'endmarker')).toEqual([String(cloth.CLOTH_KIND)])
    expect(value(fx, hairBlock, 'mass')).toEqual(['5'])
    expect(value(fx, hairBlock, 'type_flags2')).toEqual(['0x8000080'])
    expect(value(fx, tendrilBlock, 'type_flags')).toEqual(['0x400'])
    expect(value(fx, tendrilBlock, 'radius0')).toEqual([])
    expect([value(fx, hairBlock, 'flags2'), value(fx, tendrilBlock, 'flags2')]).toEqual([['0x100'], []])
    const shownHair = cloth.effectNames(fx, { pieces: [{ ...hair, cutscenes: true }] }, 'Synth')![0]!
    expect(value(fx, shownHair, 'flags2')).toEqual([])
    expect(entries(alt!).length).toBe(8)
    expect(nfxtool.problems(fx.items, 0x50000)[0]).toEqual([])
    expect(cloth.effectNames(fx, { pieces: [{ ...hair, color: '#00000000', alt_color: '#00000000' }] }, 'Synth')).toEqual([null, null])
  })

  it('scales length, width and radius with the model size', () => {
    const c = { cloth: { pieces: [imperfect.clothPreset('hair'), { ...imperfect.clothPreset('cape'), radius: 0.3 }] }, size: 2 }
    expect(cloth.sized({ ...c, size: 1 })).toBe(c.cloth)
    const fx = new Effects(new Uint8Array())
    const [normal] = cloth.effectNames(fx, cloth.sized(c), 'Synth')!
    const block = fx.tree([normal!]).filter((b) => b.type === nfxtool.TYPES.indexOf('cloth'))[1].name
    const cape = c.cloth.pieces[1]
    expect([value(fx, block, 'length0'), value(fx, block, 'width'), value(fx, block, 'radius0')].map((v) => Number(v[0])))
      .toEqual([2 * cape.length, 2 * cloth.widthKey(cape), 2 * cape.radius])
    expect(c.cloth.pieces[1].length).toBe(cape.length)
  })

  it('knows a textures/ member is still named by a cloth piece or a material', () => {
    const c = packaged()
    c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), texture: 'textures/cloth1.png' }] }
    expect(imperfect.textureNamed(c, 'textures/cloth1.png')).toBe(true)
    expect(imperfect.textureNamed(c, 'textures/skin.png')).toBe(true)
    expect(imperfect.textureNamed(c, 'textures/other.png')).toBe(false)
  })

  it('counts its effect memory with the other always-on effects', () => {
    const f = imperfect.defaultFlames(), t = imperfect.defaultTrails()
    const c: imperfect.Cloth = { pieces: [imperfect.clothPreset('cape')] }
    expect(trails.cost(f, t, null, imperfect.defaultCloth())).toBe(0)
    const fx = new Effects(new Uint8Array())
    fx.append([new nfxtool.Block(nfxtool.TYPES.indexOf('partsys'), 'x', ['partsys x', 'material x', 'end'], true)])
    const before = fx.used()
    trails.alwaysOn(fx, f, t, 'Synth', null, c)
    expect(Math.abs(fx.used() - before - trails.cost(f, t, null, c))).toBeLessThan(16)
    expect(trails.label(f, t, null, c)).toBe('cloth')
    expect(trails.label(f, t, null, c, { color: '#30A010', alt_color: '#30A010' })).toBe('cloth and blood color')
  })
})

describe.skipIf(!ISO)('cloth', () => {
  it('uses a marker kind no shipped model or effect does', () => {
    const kinds = new Set<number>()
    for (const key of Object.keys(R.BASES)) {
      const b = new R.BaseCharacter(src(), key)
      for (const alt of [false, true]) for (const m of ngmtool.read(b.bundleFiles(alt)[0])[1]) for (const [, kind] of m.attachments) kinds.add(kind)
    }
    for (const b of nfxtool.blocks(new Effects(src().entry('Misc/game.nfx')).items)) {
      for (const t of b.lines.map(nfxtool.tokens)) if (['markertype', 'endmarker'].includes(t[0]?.toLowerCase()) && t.length >= 2) kinds.add(Number(t[1]))
    }
    expect(kinds.has(45) && kinds.has(26)).toBe(true)
    expect(kinds.has(cloth.CLOTH_KIND) || [glint.FROM_KIND, glint.TO_KIND].includes(cloth.CLOTH_KIND as number)).toBe(false)
  })

  it("matches the presets to Elektra's and Paradox's own cloth", () => {
    const fx = new Effects(src().entry('Misc/game.nfx'))
    const own = (name: string, key: string) => value(fx, name, key)
    const hair = imperfect.clothPreset('hair'), tendrils = imperfect.clothPreset('tendrils')
    expect([own('elektraHair0', 'length0'), own('elektraHair0', 'mass'), own('elektraHair0', 'radius0'), own('elektraHair0', 'max_particles')]).toEqual([[String(hair.length)], [String(hair.mass)], [String(hair.radius)], [String(hair.rows)]])
    expect([own('winkFireB', 'length0'), own('winkFireB', 'mass'), own('winkFireB', 'drag'), own('winkFireB', 'turbulence')]).toEqual([[String(tendrils.length)], [String(tendrils.mass)], [String(tendrils.drag)], [String(tendrils.turbulence)]])
    expect([own('elektraHair0', 'flags2'), own('winkFireB', 'flags2')]).toEqual([hair.cutscenes ? [] : ['0x100'], tendrils.cutscenes ? [] : ['0x100']])
    expect([Number(own('elektraHair0', 'width')[0]), Number(own('winkFireB', 'width')[0])]).toEqual([cloth.widthKey(hair), cloth.widthKey(tendrils)])
    const sk = Skeleton.ofBase(new R.BaseCharacter(src(), 'elektra'))
    const m = ngmtool.read(new R.BaseCharacter(src(), 'elektra').bundleFiles()[0])[1][0]
    const ring = m.attachments.filter(([, k]) => k === 45).sort((a, b) => a[2] - b[2])
    expect(ring.map(([n]) => n)).toEqual(hair.points.map((p) => sk.node(p.bone as string)))
    ring.forEach(([, , , mat], i) => [0, 1, 2].forEach((k) => expect(mat[12 + k]).toBeCloseTo(hair.points[i].offset[k], 3)))
  })

  it('builds the markers, effect, texture and note', () => {
    const c = character('ironman')
    c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), texture: 'textures/cloth1.png', color: '#FFFFFF' }, { ...imperfect.clothPreset('tail'), alt_color: '#00000000' }] }
    c.files.set('textures/cloth1.png', pngBytes())
    const r = new Builder(src(), c).build()
    const sk = Skeleton.ofBase(new R.BaseCharacter(src(), 'ironman'))
    const marks = (costume: string) => ngmtool.read(r.adds.get(`Bundles/synth${costume}.ngm`)!)[1][0].attachments.filter(([, k]) => k === cloth.CLOTH_KIND)
      .map(([node, , index, m]) => [node, index, ...m.slice(12, 15)])
    expect(marks('')).toEqual([
      [sk.node('R.clavicle')!, 0, 0.17, -0.15, -0.02], [sk.node('L.clavicle')!, 1, -0.17, -0.15, -0.02],
      [sk.node('pelvis')!, 2, 0.035, -0.13, -0.05], [sk.node('pelvis')!, 3, -0.035, -0.13, -0.05], [sk.node('pelvis')!, 4, 0, -0.19, -0.05],
    ].map((row) => row.map(Math.fround)))
    expect(marks('_alt').map(([, index]) => index)).toEqual([0, 1])
    for (const costume of ['', '_alt']) {
      const names = latin1(r.adds.get(`Bundles/synth${costume}.ngt`)!).split(/\s+/)
      expect(names).toContain('Synthcloth1')
      expect(names.includes(cloth.STOCK_TEXTURE)).toBe(costume === '')
    }
    const fx = new Effects(r.sets.get('Misc/game.nfx')!)
    const T = new Templates(r.sets.get('Misc/Global.not') ?? src().entry('Misc/Global.not'))
    const effect2 = (plr: string) => R.text(T.prop(plr, R.P_EFFECT2))!
    const blocks = (name: string) => fx.tree([name]).filter((b) => b.type === nfxtool.TYPES.indexOf('cloth'))
    expect(blocks(effect2('plr_Synth')).length).toBe(2)
    expect(blocks(effect2('plr_altSynth')).length).toBe(1)
    expect(value(fx, blocks(effect2('plr_Synth'))[0].name, 'material')).toEqual(['Synthcloth1'])
    expect(r.notes.some((n) => n.startsWith('cloth: cape (1 panel, 1.2 m, Synthcloth1)'))).toBe(true)
  })

  it("keeps an uploaded picture apart from a material suffixed _cloth1, and notes costume 2's pictures", () => {
    const c = character('ironman')
    c.materials[0].suffix = '_cloth1'
    c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), texture: 'textures/cloth1.png', color: '#FFFFFF', alt_color: '#FFFFFF' }] }
    c.files.set('textures/cloth1.png', pngBytes())
    const r = new Builder(src(), c).build()
    for (const costume of ['', '_alt']) {
      const names = latin1(r.adds.get(`Bundles/synth${costume}.ngt`)!).split(/\s+/).filter(Boolean).map((n) => n.toLowerCase())
      expect(new Set(names).size).toBe(names.length)
      expect(names).toContain('synthcloth1')
      expect(names).toContain(costume === '' ? 'synth_cloth1' : 'synth_alt_cloth1')
    }
    expect(r.notes.some((n) => n.startsWith('cloth (costume 2): Synthcloth1'))).toBe(true)
  })
})