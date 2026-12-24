import { describe, expect, it } from 'vitest'
import { batchTints, buildBatch } from '../src/core/build/batch'
import * as blood from '../src/core/build/blood'
import * as budget from '../src/core/build/budget'
import * as effects from '../src/core/build/effects'
import { dolFeatures } from '../src/core/build/features'
import { Builder } from '../src/core/build/patch'
import * as ui from '../src/core/build/ui'
import { cstring, equal, u16be, u32be } from '../src/core/bytes'
import { LabError } from '../src/core/errors'
import * as D from '../src/core/game/dol'
import * as R from '../src/core/game/roster'
import * as mapping from '../src/core/model/mapping'
import { Model } from '../src/core/model/glb'
import { Skeleton } from '../src/core/model/skeleton'
import * as nfxtool from '../src/core/mnroi/nfxtool'
import * as imperfect from '../src/core/package/imperfect'
import { effectFigures } from '../src/worker/service'
import { convertedTwice, gameSource, ISO, makeGlb, pngBytes } from './helpers'

const src = () => gameSource()
const BG = ui.P + ui.BACKGROUND

function character(base: string, internal = 'Synth'): imperfect.Character {
  const c = imperfect.newCharacter()
  c.internalName = internal
  c.displayName = internal.toUpperCase()
  c.base = base
  c.glb = makeGlb()
  c.materials = [{ ...imperfect.newMaterial(0, 'skin', true, '', [64, 64]), texture: 'textures/skin.png' }]
  c.files = new Map([['textures/skin.png', pngBytes()]])
  const auto = mapping.autoMap(new Model(c.glb), Skeleton.ofBase(new R.BaseCharacter(src(), base)))
  c.mapping = auto.mapping
  c.overrides = auto.overrides
  return c
}

describe.skipIf(!ISO)('background color', () => {
  type Look = { items: number; label: string | null; at: number | null; colors: string[] }
  const looks = (data: Uint8Array, sprite: number): Look[] => {
    const [, , apt] = ui.openMovie(data)
    const ch = apt.character(sprite)
    return Array.from({ length: apt.u32(ch + 8) }, (_, f) => {
      const [n, items] = apt.frame(ch, f)
      const all = Array.from({ length: n }, (_, i) => apt.u32(items + 4 * i))
      const label = all.find((it) => apt.u32(it) === 2)
      const places = all.filter((it) => apt.u32(it) === 3)
      return { items: n, label: label === undefined ? null : apt.s(apt.u32(label + 4)), at: label === undefined ? null : apt.u32(label + 12),
        colors: places.map((it) => [8, 40, 44].map((o) => apt.u32(it + o).toString(16)).join()) }
    })
  }
  const RED = ['1,ff000000,a81c1c', '3,ff3f3f3f,8e1717']

  it("sets one id's two colors and leaves every other frame's", () => {
    const was = src().entry(BG)
    for (const sprite of [11, 16]) {
      const before = looks(was, sprite), after = looks(ui.patchBackground(was, 0xa81c1c, 18), sprite)
      expect(before.length).toBe(23)
      expect([before[20].items, before[21].label, before[22].label]).toEqual([0, 'LOCKED', 'ALTERNATE'])
      expect(after[19].colors).toEqual(RED)
      // the empty frame after it showed the same leftover teal
      expect(after[20].colors).toEqual(before[19].colors)
      expect(after.filter((_, f) => f !== 19 && f !== 20)).toEqual(before.filter((_, f) => f !== 19 && f !== 20))
      const second = looks(ui.patchBackground(was, 0xa81c1c, 19), sprite)
      expect(second[20].colors).toEqual(RED)
      expect(second.filter((_, f) => f !== 20)).toEqual(before.filter((_, f) => f !== 20))
    }
  })

  it('moves the locked and alternate frames past the last id once a third character has a color', () => {
    const was = src().entry(BG)
    for (const sprite of [11, 16]) {
      const before = looks(was, sprite)
      const once = ui.patchBackground(was, 0xa81c1c, 20), after = looks(once, sprite)
      expect(after.length).toBe(30)
      expect(after[21].colors).toEqual(RED)
      expect(after.slice(0, 21)).toEqual(before.slice(0, 21))
      for (const f of [22, 23, 27]) expect(after[f]).toEqual({ items: 2, label: null, at: null, colors: before[22].colors })
      expect(after[28]).toEqual({ ...before[21], at: 28 })
      expect(after[29]).toEqual({ ...before[22], at: 29 })
      const twice = looks(ui.patchBackground(once, 0x0000ff, 26), sprite)
      expect(twice[27].colors).toEqual(['1,ff000000,ff', '3,ff3f3f3f,d8'])
      expect(twice.filter((_, f) => f !== 27)).toEqual(after.filter((_, f) => f !== 27))
      // the fourth character alone: the third keeps the locked look it had
      const fourth = looks(ui.patchBackground(was, 0xa81c1c, 21), sprite)
      expect([fourth[21].colors, fourth[21].label, fourth[22].colors]).toEqual([before[21].colors, null, RED])
    }
  })

  it('leaves nothing the game would turn into an address twice as it loads the menu', () => {
    const was = src().entry(BG)
    const twice = (data: Uint8Array) => convertedTwice(ui.openMovie(data)[2])
    expect(twice(was)).toEqual([])
    for (let id = 18; id <= 26; id++) expect(twice(ui.patchBackground(was, 0xa81c1c, id))).toEqual([])
    let all = was
    for (let id = 18; id <= 26; id++) all = ui.patchBackground(all, 0x102030 * (id - 17), id)
    expect(twice(all)).toEqual([])
    // the check itself: two frames sharing one list
    const [, , apt] = ui.openMovie(was)
    const [n, items] = apt.frame(apt.character(11), 19), [, , empty] = apt.frame(apt.character(11), 20)
    apt.put32(empty, n)
    apt.put32(empty + 4, items)
    expect(convertedTwice(apt)).not.toEqual([])
  })

  it('is only written for a character with a color, on its own id in a batch', () => {
    const a = character('thing', 'One'), b = character('thing', 'Two'), c = character('thing', 'Three')
    expect(new Builder(src(), a).build().sets.has(BG)).toBe(false)
    c.ui.background = '#A81C1C'
    const r = buildBatch(src(), [a, b, c])
    expect(looks(r.sets.get(BG)!, 16)[21].colors).toEqual(RED)
    const menus = [...r.sets].filter(([, data]) => { try { return !!ui.openMovie(data) } catch { return false } })
    expect(menus.length).toBeGreaterThan(3)
    for (const [name, data] of menus) expect([name, convertedTwice(ui.openMovie(data)[2])]).toEqual([name, []])
  })
})

describe.skipIf(!ISO)('blood color', () => {
  const word = (d: Uint8Array, va: number) => u32be(d, D.fileOffset(d, va))
  const target = (d: Uint8Array, va: number) => (va + (((word(d, va) & 0x3fffffc) << 6) >> 6)) >>> 0
  const game = () => new effects.Effects(src().entry('Misc/game.nfx'))
  const hues = (fx: effects.Effects, name: string) => fx.tree([name]).flatMap((b) => b.lines).filter((l) => /^(start|end)col\s/i.test(l))
    .map((l) => /\((.*)\)/.exec(l)![1].split(',').slice(1).map(Number)).map(([r, g, b]) => (r > g && r > b ? 'red' : g > r && g > b ? 'green' : b > r && b > g ? 'blue' : 'gray'))

  function table(dol: Uint8Array) {
    const at = D.fileOffset(dol, target(dol, D.BLOOD_HIT_SITE[0]) - D.BLOOD_HIT + D.BLOOD_DATA)
    const n = u32be(dol, at + D.BLOOD_NAMES), count = u32be(dol, at + D.BLOOD_COUNT)
    const text = (o: number) => (o ? cstring(dol, at + o) : null)
    const names = Array.from({ length: n }, (_, k) => text(u16be(dol, at + D.BLOOD_LIST + 2 * k))!)
    const start = (D.BLOOD_LIST + 2 * n + 3) & ~3, size = D.BLOOD_COPIES + 4 * n
    return Array.from({ length: count }, (_, i) => {
      const e = start + size * i
      const copies = [0, 1].map((k) => Object.fromEntries(names.map((name, j) => [name, text(u16be(dol, at + e + D.BLOOD_COPIES + 2 * (k * n + j)))])))
      return { names: [text(e), text(e + 0x20)], copies }
    })
  }

  it('hooks the hit effects and both effect lookups, and lists each costume\'s copies', () => {
    const dol = src().dol, lo = D.arenaLo(dol)
    for (const [va, old] of [D.BLOOD_HIT_SITE, D.BLOOD_FIND_SITE, D.BLOOD_MAKE_SITE]) expect(word(dol, va).toString(16).padStart(8, '0')).toBe(old)
    expect(target(dol, D.BLOOD_HIT_SITE[0])).toBe(0x8039f8e4)
    const one = new Map([['clawFlesh', 'aa'], ['clawThng', 'bb']]), two = new Map([['clawFlesh', 'cc'], ['clawThng', 'bb']])
    const out = D.blood(dol, [{ internal: 'Synth', copies: [one, two] }, { internal: 'Other', copies: [new Map([['bloodSml', 'dd']]), new Map()] }])
    expect(target(out, D.BLOOD_HIT_SITE[0])).toBe(lo + D.BLOOD_HIT)
    expect(word(out, D.BLOOD_HIT_SITE[0]) & 1).toBe(1)
    expect([target(out, D.BLOOD_FIND_SITE[0]), target(out, D.BLOOD_MAKE_SITE[0])]).toEqual([lo + D.BLOOD_FIND, lo + D.BLOOD_MAKE])
    for (const va of [D.BLOOD_FIND_SITE[0], D.BLOOD_MAKE_SITE[0]]) expect(word(out, va) & 0xfc000003).toBe(0x48000000)
    expect(table(out)).toEqual([
      { names: ['plr_synth', 'plr_altSynth'], copies: [{ clawFlesh: 'aa', clawThng: 'bb', bloodSml: null }, { clawFlesh: 'cc', clawThng: 'bb', bloodSml: null }] },
      { names: ['plr_other', 'plr_altOther'], copies: [{ clawFlesh: null, clawThng: null, bloodSml: 'dd' }, { clawFlesh: null, clawThng: null, bloodSml: null }] },
    ])
    expect(() => D.blood(dol, [])).toThrow(LabError)
  })

  it('copies every effect that draws blood', () => {
    const known = new Set([...blood.EFFECTS, blood.THING].map((n) => n.toLowerCase()))
    const fx = game()
    const drawn = new Set(['bloodmistmed', 'clawflesh0', 'clawflesh1', 'bladebldtrl0', 'bladebldtrl1'])
    const using = [...fx.by.values()].filter((b) => b.lines.slice(1).some((l) => drawn.has(nfxtool.tokens(l)[1]?.toLowerCase()))).map((b) => b.name.toLowerCase())
    expect(using.filter((n) => !known.has(n))).toEqual([])
  })

  it('recolors the blood only, per costume', () => {
    const fx = game(), before = [...fx.by.values()].map((b) => [b.name, b.lines.join('\n')])
    const [one, two] = blood.build(fx, { color: '#00FF00', alt_color: '#0000FF' }, 'Synth')
    for (const n of blood.EFFECTS) {
      expect(new Set(hues(fx, n))).toEqual(new Set(['red']))
      expect(new Set(hues(fx, one.get(n)!))).toEqual(new Set(['green']))
      expect(new Set(hues(fx, two.get(n)!))).toEqual(new Set(['blue']))
    }
    const refs = (n: string) => fx.by.get(n.toLowerCase())!.lines.map((l) => nfxtool.tokens(l)).filter((t) => t[0] === 'effectname').map((t) => t[1])
    const was = refs(blood.THING), now = refs(one.get(blood.THING)!)
    expect(was.filter((n) => !now.includes(n))).toEqual(['bloodMistMed', 'clawFlesh'])
    expect(now[was.indexOf('clawFlesh')]).toBe(one.get('clawFlesh'))
    expect(before.every(([n, text]) => fx.by.get(n.toLowerCase())!.lines.join('\n') === text)).toBe(true)
    const cols = (name: string) => fx.tree([name]).flatMap((b) => b.lines).filter((l) => /^(start|end)col\s/i.test(l)).map((l) => /\((.*)\)/.exec(l)![1].split(',').map(Number))
    expect(cols(one.get('clawFlesh')!).map(([, ...rgb]) => rgb)).toEqual(cols('clawFlesh').map(() => [0, 255, 0]))
    expect(cols(one.get('clawFlesh')!).map(([a]) => a)).toEqual(cols('clawFlesh').map(([a]) => a))
    const same = blood.build(game(), { color: '#00ff00', alt_color: '#00FF00' }, 'Synth')
    expect(same[0]).toBe(same[1])
  })

  it('counts a color with and without its full opacity as one', () => {
    const cost = (color: string, alt_color: string) => blood.bytes(game, { color, alt_color })
    const one = cost('#30A010', '#30A010')
    expect(cost('#30A010', '#30a010ff')).toBe(one)
    expect(blood.costKey({ color: '#30A010FF', alt_color: '#30A010' })).toBe('one')
    expect(cost('#30A010', '#30A01080')).toBeGreaterThan(one)
    expect(cost('#30A010', '#30A011')).toBeGreaterThan(one)
    expect(blood.costKey({ color: '#30A01000', alt_color: '#FFFFFF00' })).toBe('hidden')
    const c = character('wolverine')
    c.blood = { color: '#30A010', alt_color: '#30a010FF' }
    expect(new Builder(src(), c).build().notes).toContain("blood: #30A010 in place of the game's red")
  })

  it('draws no blood at 0% opacity, but keeps the sparks and rock', () => {
    const fx = game()
    const [one] = blood.build(fx, { color: '#00FF0000', alt_color: '#00FF0000' }, 'Synth')
    for (const n of blood.EFFECTS) expect(hues(fx, one.get(n)!)).toEqual([])
    expect(fx.tree([one.get(blood.THING)!]).map((b) => b.name)).toEqual(expect.arrayContaining(['hitFlash', 'hitDust', 'thingDam0', 'thingDam1', 'clawMetal0']))
  })

  it("measures the copies for the pages as the build does", () => {
    const fig = budget.fromFigures(effectFigures(src())), exact = budget.measure(game)
    for (const [color, alt_color] of [['#123456', '#123456'], ['#30A010', '#FF00FF80'], ['#30A01000', '#30A010'], ['#30A01000', '#FFFFFF00']]) {
      const b = { color, alt_color }
      expect(exact.blood(b)).toBeGreaterThan(0)
      expect(Math.abs(fig.blood(b) - exact.blood(b))).toBeLessThan(16)
    }
    const c = character('wolverine')
    const plain = budget.sharedBytes(c, exact)
    c.blood = { color: '#30A010', alt_color: '#30A010' }
    expect(budget.sharedBytes(c, exact) - plain).toBe(exact.blood(c.blood))
    expect(batchTints(src(), [c, { ...character('storm', 'Other'), aura: { mode: 'tint', tint: 'all', color: '#40A0FF', alt_color: '#50FF50' } }])[1])
      .toBeGreaterThanOrEqual(batchTints(src(), [character('wolverine'), { ...character('storm', 'Other'), aura: { mode: 'tint', tint: 'all', color: '#40A0FF', alt_color: '#50FF50' } }])[1])
  })

  it('builds alone and in a batch, and changes nothing without it', () => {
    const c = character('wolverine')
    const without = new Builder(src(), c).build()
    expect(word(without.dol!, D.BLOOD_HIT_SITE[0])).toBe(0x4836c771)
    expect(dolFeatures(c)).not.toContain('blood')
    c.blood = { color: '#30A010', alt_color: '#8C19D2' }
    expect(dolFeatures(c)).toContain('blood')
    const r = new Builder(src(), c).build()
    expect(r.notes).toContain("blood: #30A010 (costume 1) and #8C19D2 (costume 2) in place of the game's red")
    const fx = new effects.Effects(r.sets.get('Misc/game.nfx')!)
    const [entry] = table(r.dol!)
    for (const map of entry.copies) for (const n of Object.values(map)) expect(fx.has(n)).toBe(true)
    const other = character('thing', 'Other')
    other.blood = { color: '#0000FF', alt_color: '#0000FF' }
    const b = buildBatch(src(), [c, character('storm', 'Plain'), other])
    const all = new effects.Effects(b.sets.get('Misc/game.nfx')!), rows = table(b.dol!)
    expect(rows.map((x) => x.names[0])).toEqual(['plr_synth', 'plr_other'])
    expect(hues(all, rows[0].copies[0].clawFlesh!)[0]).toBe('green')
    expect(new Set(hues(all, rows[1].copies[1].clawFlesh!))).toEqual(new Set(['blue']))
    expect(equal(src().dol, gameSource().dol)).toBe(true)
  })
})

describe('blood and background in the manifest', () => {
  const plain = () => {
    const c = imperfect.newCharacter()
    c.internalName = 'Synth'
    return c
  }
  it('saves and loads them, and leaves both out by default', () => {
    const c = plain()
    const text = JSON.stringify(imperfect.manifest(c))
    expect(text).not.toContain('blood')
    expect(text).not.toContain('background')
    c.blood = { color: '#30A010', alt_color: '#8C19D200' }
    c.ui.background = '#A81C1C'
    const back = imperfect.load(imperfect.save(c))
    expect(back.blood).toEqual(c.blood)
    expect(back.ui.background).toBe('#A81C1C')
    const m = imperfect.manifest(c)
    expect(imperfect.fromManifest({ ...m, blood: { color: '#112233' } }, new Map()).blood).toEqual({ color: '#112233', alt_color: '#112233' })
    expect(() => imperfect.fromManifest({ ...m, blood: { color: 'green' } }, new Map())).toThrow(LabError)
    expect(() => imperfect.fromManifest({ ...m, blood: { color: '#112233', amount: 2 } }, new Map())).toThrow(LabError)
    expect(() => imperfect.fromManifest({ ...m, ui: { background: 7 } }, new Map())).toThrow(LabError)
  })
})