import { describe, expect, it, vi } from 'vitest'
import { buildBatch } from '../src/core/build/batch'
import * as cloth from '../src/core/build/cloth'
import { Effects } from '../src/core/build/effects'
import * as glint from '../src/core/build/glint'
import { dolFeatures } from '../src/core/build/features'
import { Builder, report } from '../src/core/build/patch'
import * as trails from '../src/core/build/trails'
import { equal, latin1, u32be } from '../src/core/bytes'
import * as D from '../src/core/game/dol'
import * as R from '../src/core/game/roster'
import { Templates } from '../src/core/game/roster'
import * as nfxtool from '../src/core/mnroi/nfxtool'
import * as ngmtool from '../src/core/mnroi/ngmtool'
import { RgbaImage } from '../src/core/image/rgba'
import * as shaders from '../src/core/build/shaders'
import { Skeleton } from '../src/core/model/skeleton'
import * as imperfect from '../src/core/package/imperfect'
import { Service } from '../src/worker/service'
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
    expect(broken((p) => { p.enhanced = 1 })).toThrow(/enhanced/)
    expect(imperfect.fromManifest((() => { const m = structuredClone(imperfect.manifest(c)); delete (m.cloth as { pieces: Record<string, unknown>[] }).pieces[0].width; return m })(), new Map(c.files)).cloth.pieces[0].width).toBe(imperfect.clothPreset('tail').width)
    expect(broken((p) => { p.texture = 'textures/nope.png' })).toThrow(/texture/)
  })

  it('turns enhanced on for a new cape only, and off for a file without the key', () => {
    expect(imperfect.CLOTH_PRESETS.filter((k) => imperfect.clothPreset(k).enhanced)).toEqual(['cape'])
    const c = packaged()
    c.cloth = { pieces: [imperfect.clothPreset('cape')] }
    const m = structuredClone(imperfect.manifest(c))
    expect(imperfect.fromManifest(m, new Map(c.files)).cloth.pieces[0].enhanced).toBe(true)
    delete (m.cloth as { pieces: Record<string, unknown>[] }).pieces[0].enhanced
    expect(imperfect.fromManifest(m, new Map(c.files)).cloth.pieces[0].enhanced).toBe(false)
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
    c.pieces[1].enhanced = false
    for (const alt of [false, true]) expect(cloth.textureNames(c, 'Synth', alt)).toEqual([cloth.STOCK_TEXTURE, 'Synthcloth1', 'Synthcloth1', 'Synthcloth2'])
    expect(cloth.twoSided(c, 'Synth')).toEqual([])
  })

  it('gives an enhanced piece its own two-sided texture per color', () => {
    const cape = { ...imperfect.clothPreset('cape'), texture: 'textures/b.png', color: '#FF0000', alt_color: '#00FF00' }
    const c: imperfect.Cloth = { pieces: [cape, { ...cape, enhanced: false }, { ...cape, alt_color: '#FF0000' }, { ...cape, texture: null, alt_color: '#00FF0000' }] }
    expect(cloth.textureNames(c, 'Synth', false)).toEqual(['clothzSynthn1', 'Synthcloth1', 'clothzSynthn1', 'clothzSynthn2'])
    expect(cloth.textureNames(c, 'Synth', true).slice(0, 3)).toEqual(['clothzSynthn3', 'Synthcloth1', 'clothzSynthn1'])
    expect(cloth.twoSided(c, 'Synth').sort()).toEqual(['clothzSynthn1', 'clothzSynthn2', 'clothzSynthn3'])
    const nsa = shaders.blocks(shaders.build(new Uint8Array(), [], undefined, [], cloth.twoSided(c, 'Synth')))
    expect([...nsa.get('clothzsynthn3')!]).toEqual([['shader', 'alpha'], ['texture', 'clothzSynthn3']])
  })

  it('lays an enhanced picture where the game reads it, tinted', () => {
    const im = new RgbaImage(2, 64)
    for (let y = 0; y < 64; y++) for (let x = 0; x < 2; x++) im.data.set([y * 4, x * 255, 200, 255], (y * 2 + x) * 4)
    for (const rows of [2, 8, 12]) {
      const out = cloth.painted(im, '#FFFF00', rows)
      expect(out.size).toEqual([128, 2])
      const read = (u: number, x: number) => out.data.slice((x * 128 + (Math.floor((0.5 + 0.5 * u) * 128) % 128)) * 4).slice(0, 4)
      const [top, bottom] = [cloth.readAt(0, rows)[0] + 0.01, cloth.readAt(rows - 2, rows)[1] - 0.02]
      expect(read(top, 0)[0]).toBeLessThan(12)
      expect(read(bottom, 0)[0]).toBeGreaterThan(236)
      expect(Math.abs(read((top + bottom) / 2, 0)[0] - 128)).toBeLessThan(14)
      expect([...read(top, 1)].slice(1)).toEqual([255, 0, 255])
    }
  })

  it('carries an enhanced picture on across every row', () => {
    const im = new RgbaImage(1, 256)
    for (let y = 0; y < 256; y++) im.data.set([y, y, y, 255], y * 4)
    for (const rows of [2, 3, 8, 12]) {
      const out = cloth.painted(im, '#FFFFFF', rows)
      const filtered = (at: number) => {
        const x = (0.5 + 0.5 * at) * 512 - 0.5, k = Math.floor(x)
        const texel = (n: number) => out.data[(n % 512) * 4]
        return texel(k) * (1 - x + k) + texel(k + 1) * (x - k)
      }
      for (let s = 0; s < rows - 1; s++) {
        const [from, to] = cloth.readAt(s, rows).map(filtered)
        expect(Math.abs(from - (255 * s) / (rows - 1))).toBeLessThan(1)
        expect(Math.abs(to - (255 * (s + 1)) / (rows - 1))).toBeLessThan(1)
      }
    }
  })

  it('never gives two characters one enhanced texture name', () => {
    const pieces = Array.from({ length: imperfect.CLOTH_MAX_PIECES }, (_, i) => ({ ...imperfect.clothPreset('cape'), color: `#0000${10 + i}`, alt_color: `#0000${30 + i}` }))
    const names = (internal: string) => cloth.twoSided({ pieces }, internal).map((n) => n.toLowerCase())
    const all = ['Synth', 'Synth1', 'Synthn', 'Synthn1'].flatMap(names)
    expect(all.length).toBe(4 * 2 * pieces.length)
    expect(new Set(all).size).toBe(all.length)
  })

  it('hangs an enhanced strip as two halves from its middle', () => {
    const fx = new Effects(new Uint8Array())
    const hair = imperfect.clothPreset('hair'), cape = { ...imperfect.clothPreset('cape'), color: '#50FF50' }
    const c: imperfect.Cloth = { pieces: [cape, hair] }
    expect(cloth.strips(cape)).toEqual([[2, 0], [2, 1]])
    expect(cloth.strips({ ...imperfect.clothPreset('tail'), enhanced: true })).toEqual([[3, 0], [3, 1], [4, 1], [4, 2], [5, 2], [5, 0]])
    expect(cloth.firstIndexes(c)).toEqual([0, 3])
    const block = fx.tree([cloth.effectNames(fx, c, 'Synth')![0]!]).filter((b) => b.type === nfxtool.TYPES.indexOf('cloth'))[0].name
    expect(value(fx, block, 'startcol')).toEqual(['(255,255,255,255)'])
    expect(Number(value(fx, block, 'length0')[0]) * (cape.rows - 1) / cape.rows).toBeCloseTo(cape.length, 4)
    expect(Number(value(fx, block, 'width')[0]) * (cape.columns - 1) / cape.columns).toBeCloseTo(cape.width / 2, 4)
    const points = Array.from({ length: imperfect.CLOTH_MAX_POINTS }, (_, i) => ({ bone: 'head', offset: [i / 100, 0, 0] as [number, number, number] }))
    const full = Array.from({ length: imperfect.CLOTH_MAX_PIECES }, () => ({ ...cape, points, closed: true }))
    cloth.effectNames(fx, { pieces: full }, 'Full')
    expect(nfxtool.problems(fx.items, 0x50000)[0]).toEqual([])
    expect(cloth.firstIndexes({ pieces: full }).at(-1)! + 24).toBeLessThan(256)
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
    const c = { cloth: { pieces: [imperfect.clothPreset('hair'), { ...imperfect.clothPreset('cape'), radius: 0.3, enhanced: false }] }, size: 2 }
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
    c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), enhanced: false, texture: 'textures/cloth1.png', color: '#FFFFFF' }, { ...imperfect.clothPreset('tail'), alt_color: '#00000000' }] }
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

  it('builds an enhanced cape with its middle marker, two-sided materials and a texture per color', () => {
    const c = character('ironman')
    c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), color: '#FF0000', alt_color: '#00FF00' }] }
    const r = new Builder(src(), c).build()
    const sk = Skeleton.ofBase(new R.BaseCharacter(src(), 'ironman'))
    const nsa = shaders.blocks(r.sets.get('Materials/Shaders/shaders.nsa')!)
    for (const [costume, name] of [['', 'clothzSynthn1'], ['_alt', 'clothzSynthn2']]) {
      const marks = ngmtool.read(r.adds.get(`Bundles/synth${costume}.ngm`)!)[1][0].attachments.filter(([, k]) => k === cloth.CLOTH_KIND)
      const at = marks.map(([node, , , m]) => [0, 1, 2].map((k) => sk.nodes[node].pos[k] + m[12 + k]))
      expect(marks.map(([, , index]) => index)).toEqual([0, 1, 2])
      expect([marks[0][0], marks[1][0]]).not.toContain(marks[2][0])
      at[2].forEach((v, k) => expect(v).toBeCloseTo((at[0][k] + at[1][k]) / 2, 4))
      const names = latin1(r.adds.get(`Bundles/synth${costume}.ngt`)!).split(/\s+/)
      expect(names).toContain(name)
      expect(names).not.toContain(cloth.STOCK_TEXTURE)
      expect(nsa.get(name.toLowerCase())!.get('shader')).toBe('alpha')
    }
    expect(r.notes.some((n) => n.startsWith('cloth: cape (1 panel, 1.2 m, enhanced, clothzSynthn1 and clothzSynthn2)'))).toBe(true)
  })

  it('shrinks a large picture before painting it in the preview', async () => {
    const c = character('ironman')
    c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), texture: 'textures/cloth1.png' }] }
    c.files.set('textures/cloth1.png', pngBytes(1024, 2048))
    const s = new Service()
    s.source = src()
    await s.setModel(c.glb)
    const painted = vi.spyOn(cloth, 'painted')
    const r = s.clothPreview(c)
    expect(typeof r).toBe('object')
    expect(painted.mock.calls.map(([im]) => im.size)).toEqual([[256, 512]])
    painted.mockRestore()
  })

  it('hooks the alpha shader for enhanced cloth only, once for a whole batch', () => {
    const word = (dol: Uint8Array, va: number) => u32be(dol, D.fileOffset(dol, va))
    const synth = (name: string, enhanced: boolean) => {
      const c = character('ironman', name)
      c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), enhanced }] }
      return c
    }
    const plain = synth('Synth', false), on = synth('Synth', true)
    const off = new Builder(src(), plain).build(), r = new Builder(src(), on).build()
    expect(dolFeatures(plain)).not.toContain('cloth_depth')
    expect(word(off.dol!, D.CLOTH_SITE[0]).toString(16)).toBe(D.CLOTH_SITE[1])
    expect(report(plain, off)).not.toContain('fn_8022AB50')
    expect(equal(r.dol!, D.cloth(off.dol!))).toBe(true)
    expect(report(on, r)).toContain('fn_8022AB50')
    const bl = word(r.dol!, D.CLOTH_SITE[0])
    expect([bl >>> 26, bl & 1]).toEqual([18, 1])
    expect(word(r.dol!, (D.CLOTH_SITE[0] + (((bl & 0x3fffffc) << 6) >> 6)) >>> 0).toString(16)).toBe('819e0014')
    const both = buildBatch(src(), [on, synth('Other', true)])
    expect(word(both.dol!, D.CLOTH_SITE[0]) >>> 26).toBe(18)
    on.cloth.pieces[0].color = on.cloth.pieces[0].alt_color = '#FFFFFF00'
    expect(cloth.writesDepth(on)).toBe(false)
  })

  it("keeps an uploaded picture apart from a material suffixed _cloth1, and notes costume 2's pictures", () => {
    const c = character('ironman')
    c.materials[0].suffix = '_cloth1'
    c.cloth = { pieces: [{ ...imperfect.clothPreset('cape'), enhanced: false, texture: 'textures/cloth1.png', color: '#FFFFFF', alt_color: '#FFFFFF' }] }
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