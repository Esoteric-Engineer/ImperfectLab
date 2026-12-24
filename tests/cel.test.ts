import { describe, expect, it } from 'vitest'
import { buildBatch } from '../src/core/build/batch'
import * as cel from '../src/core/build/cel'
import { dolFeatures } from '../src/core/build/features'
import { Builder, report } from '../src/core/build/patch'
import * as shaders from '../src/core/build/shaders'
import { GAMECUBE } from '../src/core/build/target'
import { equal, latin1, u32be } from '../src/core/bytes'
import * as D from '../src/core/game/dol'
import * as imperfect from '../src/core/package/imperfect'
import { character, gameSource, ISO, pngBytes } from './helpers'

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any

const NSA = 'Materials/Shaders/shaders.nsa'
const look: imperfect.Cel = { shadow: '#102040', alt_shadow: '#400000', rim: '#80C0FF', alt_rim: '#80C0FF00', amount: 0.5 }

describe('cel shading strip', () => {
  const at = (im: { data: Uint8ClampedArray | Uint8Array }, x: number, y: number) => [...im.data.slice((y * cel.SIZE + x) * 4, (y * cel.SIZE + x) * 4 + 3)]
  const facing = Math.floor(cel.FACING * cel.SIZE), last = cel.SIZE - 1

  it('has hard bands facing the camera, ink at the unlit edge and the rim at the lit one', () => {
    const im = cel.strip(look, false)
    const across = Array.from({ length: cel.SIZE }, (_, x) => at(im, x, facing).join())
    expect([...new Set(across)]).toEqual(['16,32,64', '255,255,255'])
    expect(at(im, 0, 0).every((v) => v < 10)).toBe(true)
    expect(at(im, last, last)).toEqual([128, 192, 255])
    expect(at(im, last, 0)).toEqual([0, 0, 0])
    expect(at(im, 0, last)).toEqual([0, 0, 0])
    expect(at(im, last, cel.SIZE - 1 - facing)).toEqual([0, 0, 0])
  })

  it('takes costume 2\'s colors, and no rim at 0% opacity', () => {
    const im = cel.strip(look, true)
    expect(at(im, 0, facing)).toEqual([64, 0, 0])
    expect(at(im, last, last)).toEqual([0, 0, 0])
    expect(at(im, last, 0)).toEqual([31, 31, 31])
  })

  it('keeps the ink under a faint rim', () => {
    const im = cel.strip({ ...look, rim: '#80C0FF03' }, false)
    expect(at(im, last, 0)).toEqual([30, 30, 30])
    expect(Math.max(...at(im, last, last))).toBeLessThan(5)
  })

  it('shadows more of the character as the amount rises', () => {
    const lit = (amount: number) => {
      const im = cel.strip({ ...look, amount }, false)
      return Array.from({ length: cel.SIZE }, (_, x) => at(im, x, facing)[0]).filter((v) => v === 255).length
    }
    expect(lit(0)).toBeGreaterThan(lit(0.5))
    expect(lit(0.5)).toBeGreaterThan(lit(1))
    expect(lit(1)).toBeGreaterThan(0)
  })
})

describe('cel shading in the file', () => {
  const plain = () => {
    const c = imperfect.newCharacter()
    c.materials = [imperfect.newMaterial(0, 'skin')]
    return c
  }

  it('saves and loads, and leaves it out when off', () => {
    const c = plain(), off = (imperfect.manifest(c) as Json).model
    expect([off.cel, off.materials[0].cel]).toEqual([undefined, undefined])
    c.cel = { ...look }
    c.materials[0].cel = false
    const model = JSON.parse(JSON.stringify((imperfect.manifest(c) as Json).model))
    const d = imperfect.fromManifest({ ...(imperfect.manifest(c) as Json), model }, new Map())
    expect([d.cel, d.materials[0].cel]).toEqual([look, false])
  })

  it('fills what is left out and refuses bad values', () => {
    const m = imperfect.manifest(plain()) as Json
    const read = (v: unknown) => () => imperfect.fromManifest({ ...m, model: { ...m.model, cel: v } }, new Map()).cel
    expect(read({})()).toEqual(imperfect.defaultCel())
    expect(read({ shadow: '#010203', rim: '#040506' })()).toMatchObject({ alt_shadow: '#010203', alt_rim: '#040506' })
    expect(read(null)()).toBeNull()
    for (const bad of [{ amount: 1.5 }, { amount: 'x' }, { shadow: 'red' }, { bands: 3 }, []]) expect(read(bad), JSON.stringify(bad)).toThrow()
  })
})

describe.skipIf(!ISO)('cel shading on the disc', () => {
  const shaded = () => {
    const c = character('wolverine')
    const mat = (i: number, name: string, suffix: string): imperfect.Material => ({ ...imperfect.newMaterial(i, name, true, suffix, [64, 64]), texture: 'textures/skin.png' })
    c.materials = [mat(0, 'skin', ''), { ...mat(1, 'armor', '_a'), finish: { envmap: 'GE_env_Iron', intensity: 0.4 } }, { ...mat(2, 'cape', '_c'), cel: false }]
    c.cel = { ...look }
    c.files.set('ui/hud.png', pngBytes(64, 64))
    return c
  }
  const strips = (r: { sets: Map<string, Uint8Array> }) => {
    const nsa = shaders.blocks(r.sets.get(NSA)!)
    return ['synth', 'synth_alt', 'synth_a', 'synth_c', 'synth_alt_c'].map((n) => nsa.get(n)!.get('texture2'))
  }

  it('gives each costume its strip, but not materials that are left out or metallic', () => {
    const c = shaded(), r = new Builder(gameSource(), c).build()
    expect(strips(r)).toEqual(['cel_synth', 'cel_synth_alt', 'ge_charlight', 'ge_charlight', 'ge_charlight'])
    expect(shaders.blocks(r.sets.get(NSA)!).get('synth')!.get('shader')).toBe('charlight')
    for (const [bundle, strip] of [['synth', 'cel_synth'], ['synth_alt', 'cel_synth_alt']]) {
      expect(latin1(r.adds.get(`Bundles/${bundle}.ngt`)!).split(/\s+/).filter((n) => n.startsWith(cel.PREFIX))).toEqual([strip])
    }
    expect(dolFeatures(c)).toContain('cel')
    expect(report(c, r)).toContain('cel shading')
  })

  it('hooks the charlight draw once, however many characters use it', () => {
    const stock = gameSource().dol, out = D.cel(stock)
    expect(u32be(stock, D.fileOffset(stock, D.CEL_SITE[0])).toString(16)).toBe(D.CEL_SITE[1])
    const word = u32be(out, D.fileOffset(out, D.CEL_SITE[0]))
    const target = (D.CEL_SITE[0] + (((word & 0x3fffffc) << 6) >> 6)) >>> 0
    expect(word >>> 26).toBe(18)
    expect(word & 1).toBe(1)
    expect(u32be(out, D.fileOffset(out, target)).toString(16)).toBe('81830018')
    const other = shaded()
    other.internalName = 'Other'
    other.displayName = 'OTHER'
    const r = buildBatch(gameSource(), [shaded(), other])
    expect(u32be(r.dol!, D.fileOffset(r.dol!, D.CEL_SITE[0])) >>> 26).toBe(18)
  })

  it('changes nothing while off, and keeps the strip for targets that leave main.dol alone', () => {
    const c = shaded()
    c.cel = null
    const off = new Builder(gameSource(), c).build()
    expect(strips(off)).toEqual(Array(5).fill('ge_charlight'))
    expect(dolFeatures(c)).not.toContain('cel')
    c.materials[2].cel = true
    const same = new Builder(gameSource(), c).build()
    expect(equal(same.dol!, off.dol!)).toBe(true)
    expect(u32be(off.dol!, D.fileOffset(off.dol!, D.CEL_SITE[0])).toString(16)).toBe(D.CEL_SITE[1])
    const r = buildBatch(gameSource(), [shaded()], undefined, [], { ...GAMECUBE, patchDol: false })
    expect(r.dol).toBeNull()
    expect(strips(r)).toEqual(['cel_synth', 'cel_synth_alt', 'ge_charlight', 'ge_charlight', 'ge_charlight'])
  })

  it('uses a name no texture of the game has', () => {
    const names = [...shaders.blocks(gameSource().entry(NSA)).values()].flatMap((b) => [b.get('texture'), b.get('texture2')])
    expect(names.length).toBeGreaterThan(100)
    expect(names.filter((n) => n?.toLowerCase().startsWith(cel.PREFIX))).toEqual([])
  })
})