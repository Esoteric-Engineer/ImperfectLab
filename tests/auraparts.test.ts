import { describe, expect, it } from 'vitest'
import * as auraparts from '../src/core/build/auraparts'
import { checkBatch } from '../src/core/build/batch'
import * as effects from '../src/core/build/effects'
import * as effectsets from '../src/core/build/effectsets'
import * as moves from '../src/core/build/moves'
import { Builder } from '../src/core/build/patch'
import type { Result } from '../src/core/build/patch'
import * as cutscenes from '../src/core/build/cutscenes'
import { EFFECT_FIELDS, OWN_EFFECTS } from '../src/core/build/effectslots'
import * as tuning from '../src/core/build/tuning'
import { latin1 } from '../src/core/bytes'
import { LabError } from '../src/core/errors'
import * as R from '../src/core/game/roster'
import * as cuttool from '../src/core/mnroi/cuttool'
import * as nfxtool from '../src/core/mnroi/nfxtool'
import * as ngbtool from '../src/core/mnroi/ngbtool'
import * as nmstool from '../src/core/mnroi/nmstool'
import * as nvbtool from '../src/core/mnroi/nvbtool'
import * as imperfect from '../src/core/package/imperfect'
import { Service } from '../src/worker/service'
import { character, gameSource, ISO, makeGlb, pngBytes } from './helpers'

const src = () => gameSource()

function packaged(off?: string[]): imperfect.Character {
  const c = imperfect.newCharacter()
  c.internalName = 'TestHero'
  c.displayName = 'TEST HERO'
  c.base = 'spiderman'
  c.glb = makeGlb()
  c.materials = [{ ...imperfect.newMaterial(0, 'skin', true, '', [64, 64]), texture: 'textures/skin.png' }]
  c.files = new Map([['textures/skin.png', pngBytes()]])
  if (off) c.aura.off = off
  return c
}

describe('aura.off manifest', () => {
  it('is written only when an effect is off, and reads back', () => {
    expect(imperfect.manifest(packaged()).aura).not.toHaveProperty('off')
    expect(imperfect.manifest(packaged([])).aura).not.toHaveProperty('off')
    const c = packaged(['spidPowerMode', imperfect.POWER_AURA])
    expect((imperfect.manifest(c).aura as Record<string, unknown>).off).toEqual(['spidPowerMode', 'power_aura'])
    const d = imperfect.load(imperfect.save(c))
    expect(d.aura.off).toEqual(c.aura.off)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
  })

  it('refuses anything but a list of effect names', () => {
    for (const off of ['spidPowerMode', [98], ['two words'], ['x'.repeat(32)]]) {
      const c = packaged()
      const m = imperfect.manifest(c)
      ;(m.aura as Record<string, unknown>).off = off
      expect(() => imperfect.fromManifest(m, new Map(c.files))).toThrow(/aura.off/)
    }
  })

  it("keeps only the effect sets' names when the base changes", () => {
    expect(effectsets.kept(['irnManBeam', 'DoomBlock', 'doomFlyFX', imperfect.POWER_AURA]).sort()).toEqual(['doomBlock', 'doomFlyFX'])
    expect(effectsets.kept(['irnManBeam'])).toEqual([])
  })

  it('ignores case when an effect is switched', () => {
    for (const name of ['spidPowerMode', imperfect.POWER_AURA]) {
      const off = [name.toUpperCase(), 'spidThread']
      expect(imperfect.isOff(off, name)).toBe(true)
      expect(imperfect.switchOff(off, name, true)).toEqual(['spidThread'])
      expect(imperfect.switchOff(off, name, false)).toEqual(['spidThread', name])
    }
    expect(imperfect.isOff(['spidThread'], 'spidPowerMode')).toBe(false)
  })

  it('applies with an effect set too', () => {
    const c = packaged(['spidWebArmL', 'doomBlock'])
    c.aura.set = 'doom'
    expect(imperfect.auraOff(c)).toEqual(['spidWebArmL', 'doomBlock'])
    expect(imperfect.problems(c).some(([, text]) => text.includes('turned off'))).toBe(false)
    expect(imperfect.auraOff(imperfect.load(imperfect.save(c)))).toEqual(['spidWebArmL', 'doomBlock'])
  })
})

describe.skipIf(!ISO)('aura parts', () => {
  const nfx = () => new effects.Effects(src().entry('Misc/game.nfx'))
  const at = (key: string) => {
    const base = new R.BaseCharacter(src(), key)
    return { base, tun: new tuning.Tuning(src(), base) }
  }
  const UNSEEN = ['damage', 'ctrldamage', 'worldfx']
  // the block types under an effect, less what a hit puts on the opponent
  const kinds = (fx: effects.Effects, name: string, seen = new Set<string>()): string[] => {
    const b = fx.by.get(name.toLowerCase())
    if (!b || seen.has(name.toLowerCase())) return []
    seen.add(name.toLowerCase())
    const type = nfxtool.TYPES[b.type]
    if (!['controller', 'spawner'].includes(type)) return [type]
    return b.lines.map(nfxtool.tokens).filter((t) => t[0]?.toLowerCase() === 'effectname').flatMap((t) => kinds(fx, t[1], seen))
  }
  const draws = (fx: effects.Effects, name: string) => kinds(fx, name).some((k) => !UNSEEN.includes(k))
  const built = (r: Result, key = 'spiderman') => {
    const nvb = nvbtool.parseNvb(r.adds.get('Misc/PLAYER_Synth.nvb') ?? src().entry(at(key).base.nvbName()))
    const fields = nvbtool.parseNdb(src().entry('Misc/defaults.ndb')).fields('PLAYER')
    return { fx: new effects.Effects(r.sets.get('Misc/game.nfx') ?? src().entry('Misc/game.nfx')), names: (fid: number) => (nvb.slots(fid, fields[fid][1]) ?? Array(tuning.SLOTS).fill(fields[fid][1])).map((v) => latin1(v).split('\0')[0]) }
  }
  const prop = (r: Result, name: string, pid: number) => R.text(new R.Templates(r.sets.get('Misc/Global.not')!).prop(name, pid))

  it("lists Spider-Man's body glow apart from his webs", () => {
    const { base, tun } = at('spiderman')
    const list = auraparts.parts(nfx(), tun, base)
    expect(list[0]).toEqual({ name: 'spidPowerMode', alt: 'altSpidPowerMode', fields: [98] })
    expect(list.map((p) => p.name)).toEqual(expect.arrayContaining(['spidSupAttL', 'spidSupAttR', 'spidThread', 'spidWebSpurt', 'spidManSupBlock']))
    expect(auraparts.hasPowerAura(base)).toBe(false)
  })

  it.each(['base', 'swap', 'tint'])("turns off only Spider-Man's body glow with the %s aura", (mode) => {
    const c = character('spiderman')
    Object.assign(c.aura, { mode, color: '#FF7B00FF', off: ['spidPowerMode'] })
    const { base, tun } = at('spiderman')
    const r = new Builder(src(), c).build()
    const { fx, names } = built(r)
    expect(names(98).some((n) => draws(fx, n))).toBe(false)
    expect(names(98).every((n) => fx.has(n))).toBe(true)
    for (const p of auraparts.parts(nfx(), tun, base).slice(1)) {
      for (const fid of p.fields) {
        expect(names(fid).every((n) => draws(fx, n)), p.name).toBe(true)
        if (mode === 'tint') expect(names(fid)).not.toContain(p.name)
        else expect(names(fid)).toEqual(Array.from({ length: tuning.SLOTS }, (_, s) => tun.value(fid, s)))
      }
    }
    expect(r.notes).toContain('aura: spidPowerMode turned off, in tuning field 98')
  })

  it("keeps Johnny Ohm's standing arcs with his Power Stand off, wherever it is named", () => {
    const c = character('johnnyohm')
    c.aura.off = ['jOhmPwrStand']
    const r = new Builder(src(), c).build()
    const { fx, names } = built(r)
    for (const fid of [87, 98]) expect(names(fid).some((n) => draws(fx, n))).toBe(false)
    expect(names(99)[0]).toBe('jOhmPowerOn')
    expect(prop(r, 'plr_Synth', R.P_EFFECT1)).toBe('jOhmStand')
    expect(prop(r, 'plr_Synth', R.P_CASTID)).toBe('JOHNNYOHM')
  })

  it('keeps the damage of an effect that is off', () => {
    const c = character('johnnyohm')
    c.aura.off = ['jOhmFlyFX']
    const { fx, names } = built(new Builder(src(), c).build())
    for (const n of names(101)) {
      expect(draws(fx, n)).toBe(false)
      expect(kinds(fx, n)).toContain('damage')
    }
  })

  it("silences the blocks a tint can't color: Johnny Ohm's hand charge and Storm's flashes", () => {
    for (const [key, name] of [['johnnyohm', 'jOhmHandChargeL'], ['storm', 'strmPowerFX']]) {
      const { base, tun } = at(key)
      const fx = nfx()
      expect(draws(fx, name)).toBe(true)
      const names = [...auraparts.values(fx, tun, base, [name], 'Synth').values()].flat()
      expect(names.length).toBeGreaterThan(0)
      for (const n of names) expect(draws(fx, n)).toBe(false)
    }
  })

  it('turns every part of every base off within the effect cache', () => {
    for (const key of R.keys()) {
      const { base, tun } = at(key)
      const fx = nfx()
      const list = auraparts.parts(fx, tun, base)
      const out = auraparts.values(fx, tun, base, list.map((p) => p.name), 'Synth')
      expect([...out.keys()].sort((a, b) => a - b), key).toEqual(list.flatMap((p) => p.fields).sort((a, b) => a - b))
      for (const p of list) expect(fx.has(p.name) && fx.has(p.alt), `${key} ${p.name}`).toBe(true)
      for (const n of [...out.values()].flat()) expect(n === '' || !draws(fx, n), `${key} ${n}`).toBe(true)
      expect(effects.cacheSize(fx.used()), key).toBe(nfxtool.CACHE_SIZE)
      expect(nfxtool.problems(fx.items)[0], key).toEqual([])
    }
  })

  it('leaves out what has its own switch: the always-on effect and the blade sheen', () => {
    const listed = (key: string) => {
      const { base, tun } = at(key)
      return auraparts.parts(nfx(), tun, base).map((p) => p.name)
    }
    expect(listed('johnnyohm')).not.toContain('jOhmStand')
    expect(listed('wolverine')).toEqual(['wolvSuperBlock'])
    expect(listed('elektra')).toEqual(['elekSuperBlock'])
    expect(listed('thing')).toEqual([])
  })

  it('takes the effects that are off out of the tint and its memory', () => {
    const { base, tun } = at('ironman')
    const off = auraparts.parts(nfx(), tun, base).map((p) => p.name)
    const [all, less] = [effects.tintPlans(src(), base), effects.tintPlans(src(), base, null, nfx(), off)]
    expect(less.all.used).toBeLessThan(all.all.used)
    expect(less.all.roots.some((n) => off.includes(n))).toBe(false)
    expect(effects.tintPlans(src(), base, null, nfx(), [])).toEqual(all)
  })

  it('names the moves that start an effect', () => {
    const { base, tun } = at('spiderman')
    const by = moves.effectMoves(src(), base)
    const label = (name: string) => auraparts.label(auraparts.parts(nfx(), tun, base).find((p) => p.name === name)!, by)
    expect(label('spidPowerMode')).toBe('Power mode')
    expect(label('spidThread')).toBe('Wire or grab line')
    expect(label('spidSupAttL')).toBe('Super attack 1, Super attack far (R + attack at range), Super air throw')
    expect(auraparts.label({ name: 'x', alt: 'y', fields: [80] }, new Map([[80, ['A', 'B', 'C', 'D', 'E']]]))).toBe('A, B, C and 2 more')
  })

  it("turns the built-in power aura off by its cast name, on bases that have one", () => {
    const c = character('storm')
    c.aura.off = [imperfect.POWER_AURA]
    const r = new Builder(src(), c).build()
    expect([prop(r, 'plr_Synth', R.P_CASTID), prop(r, 'plr_altSynth', R.P_CASTID)]).toEqual(auraparts.NO_AURA)
    expect(r.adds.has('Misc/PLAYER_Synth.nvb')).toBe(false)
    const cast = new Set(R.keys().flatMap((k) => [at(k).base.plr, at(k).base.alt].map((t) => R.text(at(k).base.t.prop(t, R.P_CASTID)))))
    for (const n of auraparts.NO_AURA) expect(cast.has(n)).toBe(false)
    const s = character('spiderman')
    s.aura.off = [imperfect.POWER_AURA]
    expect(prop(new Builder(src(), s).build(), 'plr_Synth', R.P_CASTID)).toBe('SPIDERMAN')
    expect(R.keys().filter((k) => auraparts.hasPowerAura(at(k).base))).toEqual(['johnnyohm', 'storm', 'heatwave', 'humantorch', 'ironman', 'megalith', 'roekel'])
  })

  const started = (names: (fid: number) => string[], ks: number[]) => [...new Set(ks.map((k) => names(EFFECT_FIELDS[k - 1])[0]))]
  const borrowed = (base: string, id: string, from: string, off: string[]) => {
    const c = character(base)
    c.moves = { [id]: from }
    c.moveEffects = { [id]: 'theirs' }
    c.aura.off = off
    const r = new Builder(src(), c).build()
    const anim = nmstool.parse(r.adds.get('Motions/Synth.nms')!).motions().get(id.toLowerCase())!.anim.toLowerCase()
    const rec = [...r.adds].filter(([n]) => /^Bundles\/synth.*\.ngb$/i.test(n)).flatMap(([, b]) => ngbtool.parse(b)).find((x) => x.name.toLowerCase() === anim)!
    const { fx, names } = built(r, base)
    return { fx, names, starts: started(names, rec.events.filter(([, t]) => OWN_EFFECTS.has(t)).map(([, , k]) => k)) }
  }

  it.each([['venom', 'SuperAttack1', 'spiderman', 'spidSupAttL', 85], ['humantorch', 'SuperAttack2', 'heatwave', 'victimBurn', 82]] as const)(
    "keeps the effects of %s's borrowed %s from %s with the base's %s off", (base, id, from, name, fid) => {
      const { fx, names, starts } = borrowed(base, id, from, [name])
      expect(draws(fx, names(fid)[0])).toBe(false)
      expect(starts).toContain(name)
      expect(starts.every((n) => draws(fx, n))).toBe(true)
      expect(borrowed(base, id, from, []).starts.sort()).toEqual(starts.sort())
    })

  it("keeps the effects of a borrowed finisher with the base's own off", () => {
    const c = character('venom')
    c.cutscenes = { finisher: 'spiderman', audio: {}, effects: { finisher: 'theirs' }, animation: {} }
    const starts = (off: string[]) => {
      c.aura.off = off
      const r = new Builder(src(), c).build()
      const { fx, names } = built(r, 'venom')
      const ks = [206, 207, 208].flatMap((fid) => names(fid)).map((n) => r.adds.get(`Cutscenes/${n}.cut`)).flatMap((b) => (b ? cuttool.read(b).chunks : [])).flatMap((ch) => ch.actors).flatMap((a) =>
        Array.from({ length: a.events.length / 12 }, (_, i) => [4, 6].map((o) => a.events[12 * i + o] | (a.events[12 * i + o + 1] << 8))).filter(([t]) => OWN_EFFECTS.has(t)).map(([, k]) => k))
      return { fx, names, list: started(names, ks) }
    }
    const { fx, names, list } = starts(['spidSupAttL'])
    expect(draws(fx, names(85)[0])).toBe(false)
    expect(list).toContain('spidSupAttL')
    expect(list.filter((n) => fx.has(n) && !draws(fx, n))).toEqual([])
  })

  it('counts the room for borrowed effects as the build does', () => {
    const { base, tun } = at('venom')
    const lines = { color: null, alt_color: null }, off = ['spidSupAttL']
    const moved = moves.movedEffects(src(), base, { SuperAttack1: 'spiderman' })
    const silent = auraparts.silent(nfx(), tun, base, off)
    const plan = moves.planEffects(src(), base, { SuperAttack1: 'theirs' }, nfx(), lines, ['xf', 'xa'], [], moved, silent)
    const to = [...plan.retargets.get('SuperAttack1')!.values()].map((k) => EFFECT_FIELDS[k - 1])
    expect(to.length).toBe(2)
    expect(to.some((fid) => silent.includes(fid))).toBe(false)
    const { fit, total } = plan.fits.get('SuperAttack1')!
    expect(moves.effectFit(src(), base, { SuperAttack1: 'theirs' }, lines, [], nfx, moved, silent).SuperAttack1).toMatchObject({ fit, total })
    const cuts = { finisher: 'johnnyohm', audio: {}, effects: { finisher: 'theirs' as const }, animation: {} }
    const choices = { moves: { SuperAttack1: 'spiderman' }, moveEffects: { SuperAttack1: 'theirs' as const }, moveLines: lines, cutscenes: cuts }
    expect(cutscenes.effectFit(src(), 'venom', choices).finisher).toMatchObject({ fit: 4, total: 4 })
    expect(cutscenes.effectFit(src(), 'venom', { ...choices, off }).finisher).toMatchObject({ fit: 3, total: 4 })
  })

  const doom = (off: string[], cutsceneEffects: imperfect.Cutscenes['effects'] = {}) => {
    const c = character('ironman')
    c.aura = { ...c.aura, mode: 'base', set: 'doom', off }
    c.cutscenes = { victory: 'magneto', finisher: 'johnnyohm', audio: {}, effects: cutsceneEffects, animation: {} }
    const r = new Builder(src(), c).build()
    const motions = nmstool.parse(r.adds.get(`Motions/${moves.motionSetName('Synth')}`)!).motions()
    const recs = new Map(ngbtool.parse(r.adds.get('Bundles/synth.ngb')!).map((x) => [x.name.toLowerCase(), x]))
    const { fx, names } = built(r, 'ironman')
    const starts = (state: string) => started(names, recs.get(motions.get(state.toLowerCase())!.anim.toLowerCase())!.events.filter(([, t]) => t === 0x48).map(([, , k]) => k))
    return { c, r, fx, names, starts }
  }

  it("turns off the chest beam an Iron Man base keeps under Doctor Doom's effects", () => {
    const { base, tun } = at('ironman')
    const left = auraparts.parts(nfx(), tun, base, effectsets.replaced(effectsets.DOOM))
    expect(left.find((p) => p.name === 'irnManBeam')?.fields).toEqual([82])
    expect(left.find((p) => p.name === 'irnManChrgFX')?.fields).toEqual([242])
    expect(left.flatMap((p) => p.fields).some((fid) => effectsets.replaced(effectsets.DOOM).has(fid))).toBe(false)
    const kept = doom([]), gone = doom(['irnManBeam'])
    expect(kept.names(82).every((n) => draws(kept.fx, n))).toBe(true)
    expect(gone.names(82)).toHaveLength(tuning.SLOTS)
    expect(gone.names(82).some((n) => draws(gone.fx, n))).toBe(false)
    // nor its scorch mark
    expect(gone.fx.tree(gone.names(82)).every((b) => nfxtool.TYPES[b.type] === 'controller')).toBe(true)
    expect(gone.fx.used()).toBeLessThan(kept.fx.used() - 1000)
    for (const fid of [80, 81, 85, 86, 242, 243]) expect(gone.names(fid).every((n) => draws(gone.fx, n)), `field ${fid}`).toBe(true)
    for (const fid of [98, 101, 203]) expect(gone.names(fid), `field ${fid}`).toEqual(kept.names(fid))
  })

  it("turns off the always-on and blade sheen effects a set leaves in other fields", () => {
    const fx = nfx(), replaced = effectsets.replaced(effectsets.DOOM)
    for (const [key, name, fid] of [['daredevil', 'ddFX', 84], ['humantorch', 'htBodyFire', 242], ['defcon', 'defconHair', 242], ['elektra', 'elektraHair', 84], ['wolverine', 'wolvAnimGlint', 80]] as [string, string, number][]) {
      const { base, tun } = at(key)
      expect(auraparts.parts(fx, tun, base).some((p) => p.name === name), key).toBe(false)
      expect(auraparts.parts(fx, tun, base, replaced).find((p) => p.name === name)?.fields, key).toEqual([fid])
      const c = character(key)
      c.aura = { ...c.aura, mode: 'base', set: 'doom', off: [name] }
      const { fx: out, names } = built(new Builder(src(), c).build(), key)
      expect(names(fid).some((n) => draws(out, n)), key).toBe(false)
    }
  })

  it('refuses a tint of nothing unless something of the base is really off', () => {
    const tint = (base: string, off: string[]) => {
      const c = character(base)
      c.aura = { ...c.aura, mode: 'tint', tint: 'all', off }
      return () => new Builder(src(), c).build()
    }
    for (const off of [[], ['doomBlock'], [imperfect.POWER_AURA], ['nope']]) expect(tint('thing', off), off.join()).toThrow(/has no effects to tint/)
    const { base, tun } = at('ironman')
    expect(tint('ironman', auraparts.parts(nfx(), tun, base).map((p) => p.name))).not.toThrow()
  })

  it("turns each of Doctor Doom's own effects off by itself", () => {
    const set = effectsets.DOOM, kept = doom([])
    expect(set.switches.map(([n]) => n).sort()).toEqual([...set.fields.map(([, n]) => n).filter(Boolean), ...set.fired].sort())
    const events = { doomBlock: 'BlockStart', doomHandChargeR: 'SuperAirRangedAttack' } as Record<string, string>
    for (const state of Object.values(events)) expect(kept.starts(state).length, state).toBe(1)
    for (const [name] of set.switches) {
      const { fx, names, starts } = doom([name])
      for (const [fid, n] of set.fields) {
        if (!n) continue
        if (n === name) expect(names(fid).some((x) => draws(fx, x)), name).toBe(false)
        else expect(names(fid), `${name}: field ${fid}`).toEqual(kept.names(fid))
      }
      for (const [n, state] of Object.entries(events)) expect(starts(state), `${name}: ${state}`).toEqual(n === name ? [] : [n])
    }
  })

  it('measures an effect set with parts off as the build makes it', () => {
    const { base } = at('ironman')
    const before = nfx().used()
    for (const off of [[], ['irnManBeam'], ['doomPowerOn'], ['doomBlock', 'irnManChrgFX', 'doomSuperBlock']]) {
      const c = character('ironman')
      c.aura = { ...c.aura, mode: 'tint', tint: 'power', set: 'doom', color: '#50FF50', alt_color: '#A840C4', off }
      const fx = new effects.Effects(new Builder(src(), c).build().sets.get('Misc/game.nfx')!)
      const plan = effects.tintPlans(src(), base, effectsets.DOOM, nfx(), off).power
      expect(fx.used() - before, off.join()).toBe(plan.bytes)
      const extra = effects.sharedExtra(src(), [[base, 'power', [false, false], effectsets.DOOM, off]])
      expect(extra, off.join()).toBe(plan.extra)
    }
  })

  it("counts the room for a cutscene's effects with the set's own slots taken", () => {
    const count = (off: string[]) => {
      const { c, r } = doom(off, { finisher: 'theirs' })
      const note = r.notes.find((n) => n.startsWith('cutscenes: finisher'))!
      const fit = cutscenes.effectFit(src(), 'ironman', { ...c, off, set: 'doom' }).finisher!
      expect(note, off.join()).toContain(`; ${fit.fit} of Johnny Ohm's effects`)
      expect(note.includes(`, ${fit.total - fit.fit} more left`), off.join()).toBe(fit.fit < fit.total)
      return fit.fit
    }
    const all = count([])
    expect(count(['doomBlock', 'doomHandChargeR'])).toBeGreaterThan(all)
  })

  it('turns an effect off whatever the case of its name', () => {
    const c = character('spiderman')
    c.aura.off = ['spidpowermode']
    const { fx, names } = built(new Builder(src(), c).build())
    expect(names(98).some((n) => draws(fx, n))).toBe(false)
    const s = character('storm')
    s.aura.off = ['Power_Aura']
    expect(prop(new Builder(src(), s).build(), 'plr_Synth', R.P_CASTID)).toBe(auraparts.NO_AURA[0])
  })

  it('still gives a base\'s details when its tuning or motion set is missing', () => {
    const { base } = at('spiderman')
    const motions = `Motions/${R.text(base.t.prop(base.plr, R.P_MOTIONSET))}`
    for (const lost of [base.nvbName(), motions]) {
      const s = new Service()
      const has = (n: string) => n.toLowerCase() !== lost.toLowerCase() && src().has(n)
      expect(src().has(lost)).toBe(true)
      s.source = Object.assign(Object.create(src()), { has, entry: (n: string) => {
        if (!has(n)) throw new LabError(`CLASH.BIG has no entry ${n}`)
        return src().entry(n)
      } })
      expect(s.baseDetails('spiderman').auraParts, lost).toEqual([])
      if (lost === base.nvbName()) expect(s.tintPlans('spiderman', ['spidPowerMode'])).toEqual({})
    }
    const s = new Service()
    s.source = src()
    expect(s.baseDetails('spiderman').auraParts[0]).toEqual({ name: 'spidPowerMode', label: 'Power mode' })
  })

  it('leaves names the base lacks out of the tuning list count', () => {
    const chars = (off: string[]) => [0, 1, 2, 3, 4].map((i) => {
      const c = character('spiderman', `Parts${i}`)
      c.aura.off = off
      return c
    })
    const full = (off: string[]) => checkBatch(src(), chars(off))[0].problems.some(([l, m]) => l === 'error' && m.includes('tuning list take'))
    expect(full(['nope', imperfect.POWER_AURA])).toBe(false)
    expect(full(['SPIDPOWERMODE'])).toBe(true)
  })

  it("counts the character in the tuning list's room", () => {
    const chars = [0, 1, 2, 3, 4].map((i) => {
      const c = character('spiderman', `Parts${i}`)
      c.aura.off = ['spidPowerMode']
      return c
    })
    const [check, r] = checkBatch(src(), chars)
    expect(r).toBeNull()
    expect(check.problems.some(([l, m]) => l === 'error' && m.includes('tuning list take 70 bytes'))).toBe(true)
  })
})