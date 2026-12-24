import { describe, expect, it } from 'vitest'
import * as eaxa from '../src/core/audio/eaxa'
import { buildBatch, checkBatch } from '../src/core/build/batch'
import * as cutanim from '../src/core/build/cutanim'
import * as cutscenes from '../src/core/build/cutscenes'
import { EFFECT_FIELDS, VICTIM_SLOTS } from '../src/core/build/effectslots'
import { Builder } from '../src/core/build/patch'
import * as tuning from '../src/core/build/tuning'
import { equal, u32le } from '../src/core/bytes'
import * as R from '../src/core/game/roster'
import * as asftool from '../src/core/mnroi/asftool'
import * as cuttool from '../src/core/mnroi/cuttool'
import { GLB, type Json } from '../src/core/mnroi/gltf'
import * as ngbtool from '../src/core/mnroi/ngbtool'
import * as ngmtool from '../src/core/mnroi/ngmtool'
import * as nvbtool from '../src/core/mnroi/nvbtool'
import * as imperfect from '../src/core/package/imperfect'
import { character, gameSource, ISO, makeGlb, pngBytes } from './helpers'

function snr(a: Int16Array, b: Int16Array): number {
  let sig = 0, err = 0
  for (let i = 0; i < a.length; i++) {
    sig += a[i] * a[i]
    err += (a[i] - b[i]) ** 2
  }
  return 10 * Math.log10(sig / Math.max(err, 1))
}

function tone(n: number, noise = 0): Int16Array {
  let seed = 1
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1
  return Int16Array.from({ length: n }, (_, i) => Math.round(8000 * Math.sin(i * 0.05) + 3000 * Math.sin(i * 0.31) + noise * rnd()))
}

describe('EA-XA', () => {
  it('encodes and decodes a tone and noise closely', () => {
    for (const [x, min] of [[tone(5000), 30], [tone(5000, 6000), 18]] as [Int16Array, number][]) {
      const h = { h1: 0, h2: 0 }
      const frames = eaxa.encode(x, 0, x.length, h)
      const y = new Int16Array(x.length)
      const end = eaxa.decode(frames, 0, x.length, { h1: 0, h2: 0 }, y, 0)
      expect(end).toBe(frames.length)
      expect(snr(x, y)).toBeGreaterThan(min)
    }
  })

  it('writes a stream laid out like the game\'s, and reads it back', () => {
    const left = tone(10000), right = tone(10000, 2000)
    const data = asftool.build(asftool.encode([left, right]))
    const a = asftool.check(data, 1)
    expect(asftool.info(a)).toEqual({ channels: 2, rate: 32000, samples: 10000, codec: 0x0a })
    expect(a.blocks.map((b) => b.samples)).toEqual([2156, 2128, 2128, 2128, 1460])
    expect(asftool.build(a)).toEqual(data)
    const [l, r] = asftool.decode(a)
    expect(snr(left, l)).toBeGreaterThan(25)
    expect(snr(right, r)).toBeGreaterThan(25)
    expect(() => asftool.check(data, 0.2)).toThrow(/longer/)
  })
})

describe('new cutscene audio', () => {
  it('drops audio that does not fit where a kind is taken from', () => {
    const slot = (key: string, seconds: number) => ({ key, label: key, stream: `${key}.asf`, seconds, samples: Math.round(seconds * asftool.RATE) })
    const kinds = (intro: cutscenes.AudioSlot[]) => ({ intro: { cuts: [], slots: intro, animations: [] }, victory: { cuts: [], slots: [], animations: [] }, finisher: { cuts: [], slots: [], animations: [] } })
    const cat: cutscenes.Catalog = { wolverine: { body: 'male', kinds: kinds([slot('intro_1', 2), slot('intro_2', 2)]) }, thing: { body: 'brute', kinds: kinds([slot('intro_1', 1)]) } }
    const c = imperfect.newCharacter()
    c.base = 'wolverine'
    c.cutscenes.audio = { intro_1: 'cutscenes/intro_1.asf', intro_2: 'cutscenes/intro_2.asf', victory_1: 'cutscenes/victory_1.asf' }
    c.files = new Map([['cutscenes/intro_1.asf', clip(1)], ['cutscenes/intro_2.asf', clip(1)], ['cutscenes/victory_1.asf', clip(1)]])
    expect(cutscenes.dropUnfitAudio(c, cat, 'intro')).toEqual([])
    c.base = 'thing'
    expect(cutscenes.dropUnfitAudio(c, cat, 'intro')).toEqual(['intro_2'])
    expect(Object.keys(c.cutscenes.audio)).toEqual(['intro_1', 'victory_1'])
    expect(c.files.has('cutscenes/intro_2.asf')).toBe(false)
    c.files.set('cutscenes/intro_1.asf', clip(1.5))
    expect(cutscenes.dropUnfitAudio(c, cat, 'intro')).toEqual([])
    c.cutscenes.audio = { intro_1: null, intro_2: null }
    expect(cutscenes.dropUnfitAudio(c, cat, 'intro')).toEqual(['intro_2'])
    expect(c.cutscenes.audio).toEqual({ intro_1: null })
  })
})

describe('new cutscene animations', () => {
  it('drops a kind\'s animations and their files', () => {
    const c = imperfect.newCharacter()
    c.cutscenes.animation = { intro_1: 'cutscenes/intro_1.glb', intro_2: 'cutscenes/intro_2.glb', victory_1: 'cutscenes/victory_1.glb' }
    c.files = new Map(Object.values(c.cutscenes.animation).map((m) => [m, new Uint8Array(4)]))
    expect(cutscenes.dropAnimations(c, 'intro')).toEqual(['intro_1', 'intro_2'])
    expect(Object.keys(c.cutscenes.animation)).toEqual(['victory_1'])
    expect([...c.files.keys()]).toEqual(['cutscenes/victory_1.glb'])
  })
})

const choices = (cutscenes: imperfect.Cutscenes) => ({ moves: {}, moveEffects: {}, moveLines: { color: null, alt_color: null }, cutscenes })

describe.skipIf(!ISO)('cutscene files on the disc', () => {
  it('rebuilds every playable cutscene byte for byte', () => {
    const src = gameSource()
    let n = 0
    for (const name of src.names('Cutscenes/', '.cut')) {
      const d = src.entry(name)
      if (u32le(d, 0) !== cuttool.MAGIC) continue
      const cut = cuttool.read(d)
      const out = cuttool.build(cut)
      expect(equal(name.toLowerCase().endsWith('mov_8.cut') ? cuttool.build(cut, cut.sizes) : out, d), name).toBe(true)
      n++
    }
    expect(n).toBeGreaterThan(380)
  })

  it('rebuilds every cutscene stream byte for byte, and re-encodes them closely', () => {
    const src = gameSource()
    const names = src.names('Sounds/ASF/', '.asf').filter((n) => /\/(mp|fm)_[^/]*$/i.test(n))
    expect(names.length).toBe(198)
    for (const [i, name] of names.entries()) {
      const d = src.entry(name)
      const a = asftool.check(d, 120)
      expect(equal(asftool.build(a), d), name).toBe(true)
      if (i % 20) continue
      const pcm = asftool.decode(a)
      const again = asftool.decode(asftool.read(asftool.build(asftool.encode(pcm))))
      pcm.forEach((c, k) => expect(snr(c, again[k]), name).toBeGreaterThan(20))
    }
  })
})

function clip(seconds: number): Uint8Array {
  const n = Math.round(seconds * asftool.RATE)
  return asftool.build(asftool.encode([tone(n), tone(n)]))
}

const fieldValues = (nvb: Uint8Array, fid: number) => {
  const t = Object.create(tuning.Tuning.prototype) as tuning.Tuning
  t.fields = nvbtool.parseNdb(gameSource().entry('Misc/defaults.ndb')).fields('PLAYER')
  t.nvb = nvbtool.parseNvb(nvb)
  return Array.from({ length: tuning.SLOTS }, (_, s) => t.value(fid, s) as string)
}

describe.skipIf(!ISO)('cutscene length', () => {
  const read = () => cuttool.read(gameSource().entry('Cutscenes/fm_dd_male_1.cut'))
  const cues = (cut: cuttool.Cut) => {
    const out: [string, number][] = []
    let at = 0
    for (const ch of cut.chunks) {
      for (const a of ch.actors) for (let i = 0; i < a.events.length; i += 12) if (a.events[i + 4] === 0x0d) out.push([cuttool.recordName(a.record), at + new DataView(a.events.buffer, a.events.byteOffset + i).getFloat32(0, true)])
      at += cuttool.frames(ch)
    }
    return out
  }
  const lastFrames = (ch: cuttool.Chunk) => ch.actors.flatMap((a) => a.tracks.map((t) => cuttool.keys(t).at(-1)![0]))

  it('holds the last pose to run longer', () => {
    const cut = read(), was = read()
    cuttool.retime(cut, cuttool.length(was) + 100)
    expect(cuttool.length(cut)).toBe(cuttool.length(was) + 100)
    expect(cut.chunks.length).toBe(was.chunks.length)
    const last = cut.chunks.at(-1)!, before = was.chunks.at(-1)!
    expect(new Set(lastFrames(last))).toEqual(new Set([cuttool.frames(last)]))
    last.actors.forEach((a, k) => {
      expect(new DataView(a.header.buffer, a.header.byteOffset).getFloat32(0x28, true)).toBe(cuttool.frames(last))
      a.tracks.forEach((t, n) => {
        const ks = cuttool.keys(t), old = cuttool.keys(before.actors[k].tracks[n])
        expect(ks.slice(0, old.length)).toEqual(old)
        expect(ks.at(-1)![1]).toEqual(old.at(-1)![1])
      })
      expect(a.events).toEqual(before.actors[k].events)
    })
    expect(cues(cut)).toEqual(cues(was))
    expect(cuttool.read(cuttool.build(cut)).chunks.length).toBe(cut.chunks.length)
  })

  it('ends early, keeping its cue', () => {
    const cut = read(), was = read()
    expect(cues(was).map(([n]) => n)).toEqual(['NIS_CAMERA'])
    cuttool.retime(cut, 100)
    expect(cuttool.length(cut)).toBe(100)
    expect(cut.chunks.length).toBeLessThan(was.chunks.length)
    expect(new Set(lastFrames(cut.chunks.at(-1)!))).toEqual(new Set([cuttool.frames(cut.chunks.at(-1)!)]))
    expect(cues(cut)).toEqual([['NIS_CAMERA', 99]])
    const back = cuttool.read(cuttool.build(cut))
    expect(back.chunks.length).toBe(cut.chunks.length)
    expect(cuttool.length(back)).toBe(100)
  })

  it('cuts a chunk between keys at an in-between pose', () => {
    const cut = read(), was = read()
    cuttool.retime(cut, cuttool.frames(was.chunks[0]) - 0.5)
    const t = cut.chunks[0].actors[0].tracks.find((t) => t.head[4] === 1)!
    const old = cuttool.keys(was.chunks[0].actors[0].tracks.find((t) => t.head[4] === 1)!)
    const [, a] = old.at(-2)!, [, b] = old.at(-1)!
    const mid = ngbtool.translation(cuttool.keys(t).at(-1)![1]), pa = ngbtool.translation(a), pb = ngbtool.translation(b)
    mid.forEach((v, k) => expect(v).toBeCloseTo((pa[k] + pb[k]) / 2, 3))
  })
})

describe.skipIf(!ISO)('cutscenes', () => {
  const src = () => gameSource()

  it('lists every base\'s cutscenes and their audio', () => {
    const cat = cutscenes.catalog(src())
    expect(Object.keys(cat).sort()).toEqual(R.keys().sort())
    const wl = cat.wolverine.kinds
    expect(wl.intro.cuts).toEqual(['mp_wl_int_1', 'mp_wl_int_2'])
    expect(wl.intro.slots.map((s) => [s.key, s.label, s.stream.toLowerCase()])).toEqual([
      ['intro_1', 'Intro 1, player 1 side', 'mp_wl_int_1.asf'], ['intro_2', 'Intro 1, player 2 side', 'mp_wl_int_2.asf'], ['intro_3', 'Intro 2', 'mp_wl_int_3.asf']])
    expect(wl.victory.slots.map((s) => s.label)).toEqual(['Victory 1', 'Victory 2'])
    expect(wl.finisher.cuts).toEqual(['fm_wl_male_1', 'fm_wl_female_1', 'fm_wl_brute_1'])
    expect(wl.finisher.slots.map((s) => [s.label, s.stream])).toEqual([['Finisher', 'fm_wl.asf']])
    expect(wl.finisher.slots[0].seconds).toBeCloseTo(498620 / 32000, 3)
    expect(cat.paradox.kinds.finisher.cuts[0]).toBe('fm_wk_male_1')
    expect(cat.paradox.kinds.finisher.slots[0].stream.toLowerCase()).toBe('fm_pr.asf')
    expect(cat.defcon.kinds.victory.cuts[0]).toBe('mp_dc_ext_1.cut')
    expect(cat.thing.body).toBe('brute')
    for (const b of Object.values(cat)) for (const k of Object.values(b.kinds)) for (const sl of k.slots) expect(sl.seconds).toBeGreaterThan(0)
  })

  it('gives Daredevil Wolverine\'s cutscenes with only tuning strings', () => {
    const c = character('daredevil')
    c.cutscenes = { intro: 'wolverine', victory: 'wolverine', finisher: 'wolverine', audio: {}, effects: {}, animation: {} }
    const p = cutscenes.plan(src(), new R.BaseCharacter(src(), 'daredevil'), c)
    expect(p.files.size).toBe(0)
    const wl = new tuning.Tuning(src(), new R.BaseCharacter(src(), 'wolverine'))
    for (const fid of [170, 171, 172, 173, 174, 175, 206, 207, 208]) {
      expect(p.fields.get(fid)).toEqual(Array.from({ length: tuning.SLOTS }, (_, s) => wl.value(fid, s)))
    }
    const r = new Builder(src(), c).build()
    const nvb = r.adds.get('Misc/PLAYER_Synth.nvb')!
    expect(fieldValues(nvb, 170)).toEqual(['mp_wl_int_1', 'mp_wl_int_1', 'mp_wl_int_1', 'mp_wl_int_1', 'mp_wl_int_1', 'mp_a_wl_int_1'])
    expect(fieldValues(nvb, 207)[0]).toBe('fm_wl_female_1')
    expect(latin(r.sets.get('Misc/nvblist.txt')!)).toContain('PLAYER Synth\r\n')
    const t = new R.Templates(r.sets.get('Misc/Global.not')!)
    expect(R.text(t.prop('plr_Synth', R.P_DESCRIPTIONID))).toBe('Synth')
  })

  it('remaps the Thing\'s finisher onto a male skeleton', () => {
    const c = character('daredevil')
    c.cutscenes = { finisher: 'thing', audio: {}, effects: {}, animation: {} }
    const p = cutscenes.plan(src(), new R.BaseCharacter(src(), 'daredevil'), c)
    expect([...p.files.keys()]).toEqual(['Cutscenes/fm_synth_finisher1.cut', 'Cutscenes/fm_synth_finisher2.cut', 'Cutscenes/fm_synth_finisher3.cut'])
    expect(p.fields.get(206)![0]).toBe('fm_synth_finisher1')
    // music is only muted for cutscenes named fm* (fn_8011AFB0)
    for (const fid of [206, 207, 208]) for (const v of p.fields.get(fid)!) expect(v.startsWith('fm')).toBe(true)
    const nodes = ngmtool.read(new R.BaseCharacter(src(), 'daredevil').bundleFiles()[0])[1][0].nodes.length
    const own = cuttool.read(p.files.get('Cutscenes/fm_synth_finisher1.cut')!)
    const theirs = cuttool.read(src().entry('Cutscenes/fm_th_male_1.cut'))
    own.chunks.forEach((ch, i) => ch.actors.forEach((a, k) => {
      const name = cuttool.recordName(a.record).toLowerCase()
      if (name === 'thing') expect(a.tracks.every((t) => (cuttool.bone(t) & 0xffff) < nodes)).toBe(true)
      else expect(a.tracks).toEqual(theirs.chunks[i].actors[k].tracks)
    }))
    expect(p.notes.some((n) => n.includes('approximate'))).toBe(true)
  })

  it('keeps flagged tracks when it remaps, and ends the cutscene with short audio', () => {
    const c = character('daredevil')
    c.cutscenes = { victory: 'megalith', audio: { victory_1: 'cutscenes/v.asf' }, effects: {}, animation: {} }
    c.files.set('cutscenes/v.asf', clip(1))
    const p = cutscenes.plan(src(), new R.BaseCharacter(src(), 'daredevil'), c)
    const theirs = cuttool.read(src().entry('Cutscenes/mp_ml_ext_1.cut'))
    const mine = cuttool.read(p.files.get(`Cutscenes/${p.fields.get(173)![0]}.cut`)!)
    const megalith = (cut: cuttool.Cut) => cut.chunks[0].actors.find((a) => cuttool.recordName(a.record).toLowerCase() === 'megalith')!
    const flagged = (cut: cuttool.Cut) => megalith(cut).tracks.filter((t) => cuttool.bone(t) > 0xffff).length
    expect(flagged(theirs)).toBeGreaterThan(30)
    expect(flagged(mine)).toBe(flagged(theirs))
    // only the thumb tips, which a male skeleton lacks, are left behind
    expect(megalith(theirs).tracks.length - megalith(mine).tracks.length).toBeLessThanOrEqual(4)
    const audio = asftool.read(p.files.get('Sounds/ASF/english/synth_victory_1.asf')!)
    expect(asftool.info(audio).samples).toBe(asftool.RATE)
    expect(cuttool.length(mine)).toBe(Math.ceil(cuttool.fps(mine)))
    expect(p.notes.some((n) => n.includes('lengths follow the new audio'))).toBe(true)
  })

  it('points copies of the cutscenes at new audio, for both costumes and both sides', () => {
    const c = character('daredevil')
    c.cutscenes = { intro: 'wolverine', audio: { intro_2: 'cutscenes/intro_2.asf', finisher_1: 'cutscenes/finisher_1.asf' }, effects: {}, animation: {} }
    c.files.set('cutscenes/intro_2.asf', clip(1))
    c.files.set('cutscenes/finisher_1.asf', clip(2))
    const p = cutscenes.plan(src(), new R.BaseCharacter(src(), 'daredevil'), c)
    expect(asftool.seconds(asftool.read(p.files.get('Sounds/ASF/english/synth_intro_2.asf')!))).toBeCloseTo(1, 3)
    const intro = p.fields.get(170)!
    expect(intro[0]).toBe('synth_intro1')
    expect(intro[5]).toBe('synth_intro2')
    expect(cuttool.streams(cuttool.read(p.files.get('Cutscenes/synth_intro1.cut')!))).toEqual(['MP_WL_INT_1.asf', 'synth_intro_2.asf', ''])
    expect(cuttool.streams(cuttool.read(p.files.get('Cutscenes/synth_intro2.cut')!))[1]).toBe('synth_intro_2.asf')
    // player 1's side keeps its original track, the longer one
    const intro1 = cuttool.read(p.files.get('Cutscenes/synth_intro1.cut')!)
    expect(cuttool.length(intro1)).toBe(Math.ceil(cutscenes.catalog(src()).wolverine.kinds.intro.slots[0].seconds * cuttool.fps(intro1)))
    // the second intro has no player 2 stream of its own
    expect(p.fields.get(171)![0]).toBe('mp_wl_int_2')
    for (const [i, fid] of [206, 207, 208].entries()) {
      const name = p.fields.get(fid)![0]
      expect(name).toBe(`fm_synth_finisher${i + 1}`)
      expect(cuttool.streams(cuttool.read(p.files.get(`Cutscenes/${name}.cut`)!))[0]).toBe('synth_finisher_1.asf')
    }
    c.files.set('cutscenes/finisher_1.asf', clip(40))
    const long = cutscenes.plan(src(), new R.BaseCharacter(src(), 'daredevil'), c)
    for (const n of [1, 2, 3]) {
      const cut = cuttool.read(long.files.get(`Cutscenes/fm_synth_finisher${n}.cut`)!)
      expect(cuttool.length(cut)).toBe(Math.ceil(40 * cuttool.fps(cut)))
    }
  })

  it('plays silence for a track set to no audio, and leaves the cutscene its length', () => {
    const base = new R.BaseCharacter(src(), 'daredevil'), c = character('daredevil')
    c.cutscenes.audio = { intro_1: null, intro_2: null, victory_1: null }
    const p = cutscenes.plan(src(), base, c)
    const slots = cutscenes.catalog(src()).daredevil.kinds
    for (const s of [slots.intro.slots[0], slots.intro.slots[1], slots.victory.slots[0]]) {
      const a = asftool.check(p.files.get(`Sounds/ASF/english/synth_${s.key}.asf`)!, 60)
      expect(asftool.info(a)).toEqual({ channels: 2, rate: asftool.RATE, samples: s.samples, codec: 0x0a })
      expect(asftool.decode(a).every((ch) => ch.every((v) => v === 0))).toBe(true)
    }
    const made = (q: cutscenes.Plan, fid: number) => cuttool.read(q.files.get(`Cutscenes/${q.fields.get(fid)![0]}.cut`)!)
    const stock = (name: string) => cuttool.read(src().entry(`Cutscenes/${name}.cut`))
    expect(cuttool.streams(made(p, 170)).slice(0, 2)).toEqual(['synth_intro_1.asf', 'synth_intro_2.asf'])
    expect(cuttool.length(made(p, 170))).toBe(cuttool.length(stock('mp_dd_int_1')))
    expect(cuttool.length(made(p, 173))).toBe(cuttool.length(stock('mp_dd_ext_1')))
    expect(p.fields.get(171)![0].trim().toLowerCase()).toBe('mp_dd_int_2')
    expect(p.notes).toContain('cutscenes: intro no audio (intro 1, player 1 side; intro 1, player 2 side)')
    expect(p.notes.some((n) => n.includes('lengths follow'))).toBe(false)
    // beside an uploaded track, the longer of it and the silenced one sets the length
    c.cutscenes.audio.intro_2 = 'cutscenes/i.asf'
    for (const [seconds, want] of [[9, 9], [1, slots.intro.slots[0].seconds]]) {
      c.files.set('cutscenes/i.asf', clip(seconds))
      const cut = made(cutscenes.plan(src(), base, c), 170)
      expect(cuttool.length(cut)).toBe(Math.ceil(want * cuttool.fps(cut)))
    }
  })

  it('leaves alone a track set to no audio that the disc lacks', () => {
    const lost = `Sounds/ASF/english/${cutscenes.catalog(src()).daredevil.kinds.intro.slots[0].stream}`.toLowerCase()
    const disc: ReturnType<typeof src> = Object.assign(Object.create(src()), { has: (name: string) => name.toLowerCase() !== lost && src().has(name) })
    const base = new R.BaseCharacter(disc, 'daredevil'), c = character('daredevil')
    c.cutscenes.audio = { intro_1: null }
    const p = cutscenes.plan(disc, base, c)
    expect(p.files.size).toBe(0)
    expect(p.notes).toEqual([])
    expect(p.fields).toEqual(cutscenes.plan(disc, base, character('daredevil')).fields)
    c.cutscenes.audio.intro_2 = null
    const q = cutscenes.plan(disc, base, c)
    expect([...q.files.keys()].filter((k) => k.endsWith('.asf'))).toEqual(['Sounds/ASF/english/synth_intro_2.asf'])
    expect(q.notes).toEqual(['cutscenes: intro no audio (intro 1, player 2 side)'])
  })

  it('knows every effect slot a victim can play', () => {
    const fx = new Set([0x48, 0x49, 0x5d, 0x5e])
    const seen = new Set<number>()
    for (const n of src().names('Bundles/', '.ngb')) {
      for (const r of ngbtool.parse(src().entry(n))) if (/victim/i.test(r.name)) for (const [, t, k] of r.events) if (fx.has(t)) seen.add(k)
    }
    for (const n of src().names('Cutscenes/', '.cut')) {
      const d = src().entry(n)
      if (u32le(d, 0) !== cuttool.MAGIC) continue
      for (const ch of cuttool.read(d).chunks) for (const a of ch.actors) {
        if (cuttool.recordName(a.record).toLowerCase() !== 'victim') continue
        for (let i = 0; i < a.events.length; i += 12) if (fx.has(a.events[i + 4] | (a.events[i + 5] << 8))) seen.add(a.events[i + 6] | (a.events[i + 7] << 8))
      }
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(VICTIM_SLOTS)
  })

  it('plays Iron Man\'s effects in his finisher on Daredevil', () => {
    const c = character('daredevil')
    c.cutscenes = { finisher: 'ironman', audio: {}, effects: { finisher: 'theirs' }, animation: {} }
    const dd = new R.BaseCharacter(src(), 'daredevil')
    const p = cutscenes.plan(src(), dd, c)
    expect(p.files.size).toBe(3)
    const im = new tuning.Tuning(src(), new R.BaseCharacter(src(), 'ironman'))
    const own = new tuning.Tuning(src(), dd)
    const ddKs = new Set(['', '-t0', '-t1', '-t2'].flatMap((t) => ngbtool.parse(src().entry(`Bundles/daredevil${t}.ngb`)).flatMap((r) => r.events.filter((e) => [0x48, 0x49, 0x5d, 0x5e].includes(e[1])).map((e) => e[2]))))
    const performer = (cut: cuttool.Cut) => cut.chunks.flatMap((ch) => ch.actors.filter((a) => cuttool.recordName(a.record).toLowerCase() === 'ironman'))
    const events = (a: cuttool.Actor) => Array.from({ length: a.events.length / 12 }, (_, i) => [a.events[12 * i + 4] | (a.events[12 * i + 5] << 8), a.events[12 * i + 6] | (a.events[12 * i + 7] << 8)])
    const effects = (t: tuning.Tuning, k: number) => Array.from({ length: tuning.SLOTS }, (_, s) => t.value(EFFECT_FIELDS[k - 1], s))
    let moved = 0
    for (const [i, body] of ['male', 'female', 'brute'].entries()) {
      const name = p.fields.get(206 + i)![0]
      const mine = performer(cuttool.read(p.files.get(`Cutscenes/${name}.cut`)!))
      const theirs = performer(cuttool.read(src().entry(`Cutscenes/fm_im_${body}_1.cut`)))
      mine.forEach((a, n) => events(a).forEach(([type, k], e) => {
        const was = events(theirs[n])[e][1]
        if (![0x48, 0x49, 0x5d, 0x5e].includes(type) || k === was) return
        moved++
        expect(ddKs.has(k)).toBe(false)
        expect(effects(own, k).every((v) => !v)).toBe(true)
        expect(p.fields.get(EFFECT_FIELDS[k - 1])).toEqual(effects(im, was))
      }))
    }
    expect(moved).toBeGreaterThan(0)
    expect(p.notes.some((n) => /of Iron Man's effects/.test(n))).toBe(true)
  })

  it('plays no effects in Megalith\'s intro on Daredevil when told to', () => {
    const c = character('daredevil')
    c.cutscenes = { intro: 'megalith', audio: {}, effects: { intro: 'none' }, animation: {} }
    const p = cutscenes.plan(src(), new R.BaseCharacter(src(), 'daredevil'), c)
    const fx = (cut: cuttool.Cut) => cut.chunks.flatMap((ch) => ch.actors.filter((a) => cuttool.recordName(a.record).toLowerCase() === 'megalith'))
      .flatMap((a) => Array.from({ length: a.events.length / 12 }, (_, i) => a.events[12 * i + 4] | (a.events[12 * i + 5] << 8)))
    expect(fx(cuttool.read(src().entry('Cutscenes/mp_ml_int_1.cut')))).toContain(0x48)
    for (const fid of [170, 171, 172]) {
      for (const name of new Set(p.fields.get(fid)!)) {
        const events = fx(cuttool.read(p.files.get(`Cutscenes/${name}.cut`)!))
        expect(events.some((t) => [0x48, 0x49, 0x5d, 0x5e].includes(t))).toBe(false)
      }
    }
    expect(p.notes.some((n) => n.includes('no effects'))).toBe(true)
  })

  it('says how many effects have room before and after they are chosen', () => {
    const none: imperfect.Cutscenes = { audio: {}, effects: {}, animation: {} }
    expect(cutscenes.effectFit(src(), 'daredevil', choices(none))).toEqual({})
    const dd = cutscenes.effectFit(src(), 'daredevil', choices({ ...none, finisher: 'ironman', intro: 'wolverine' }))
    expect(dd.finisher!.chosen).toBe(false)
    expect(dd.finisher!.total).toBeGreaterThan(0)
    expect(dd.finisher!.fit).toBe(dd.finisher!.total)
    expect(dd.intro!.fit).toBe(dd.intro!.total)
    expect(cutscenes.effectFit(src(), 'daredevil', choices({ ...none, finisher: 'wolverine' })).finisher).toEqual({ fit: 0, total: 0, chosen: false })
    // Johnny Ohm has room for Iron Man's finisher alone, but not along with his intro and victory
    const alone = cutscenes.effectFit(src(), 'johnnyohm', choices({ ...none, finisher: 'ironman', effects: { finisher: 'theirs' } }))
    expect(alone.finisher!.fit).toBe(alone.finisher!.total)
    const all: imperfect.Cutscenes = { intro: 'ironman', victory: 'ironman', finisher: 'ironman', audio: {}, effects: { intro: 'theirs', victory: 'theirs', finisher: 'theirs' }, animation: {} }
    const jo = cutscenes.effectFit(src(), 'johnnyohm', choices(all))
    expect(jo.finisher!.chosen).toBe(true)
    expect(jo.finisher!.fit).toBeLessThan(jo.finisher!.total)
    const c = character('johnnyohm')
    c.cutscenes = all
    const note = cutscenes.plan(src(), new R.BaseCharacter(src(), 'johnnyohm'), c).notes.find((n) => n.includes('finisher'))!
    expect(note).toContain(`${jo.finisher!.fit} of Iron Man's effects, ${jo.finisher!.total - jo.finisher!.fit} more left as Johnny Ohm's`)
  })

  it('lists each kind\'s cutscenes to animate, downloads them for Blender and checks uploads', () => {
    const wl = cutscenes.catalog(src()).wolverine.kinds
    expect(wl.intro.animations.map((a) => [a.key, a.label, a.cut])).toEqual([['intro_1', 'Intro 1', 'mp_wl_int_1'], ['intro_2', 'Intro 2', 'mp_wl_int_2']])
    expect(wl.finisher.animations.map((a) => a.label)).toEqual(['Finisher on a male opponent', 'Finisher on a female opponent', 'Finisher on a brute opponent'])
    const j = (d: Uint8Array) => new GLB(d).j
    const fin = j(cutscenes.animationGlb(src(), 'wolverine', 'finisher', 'finisher_2'))
    expect(fin.skins.map((s: Json) => s.name).sort()).toEqual(['victim', 'wolverine'])
    expect(fin.cameras.length).toBe(1)
    const intro = cutscenes.animationGlb(src(), 'wolverine', 'intro', 'intro_1')
    expect(j(intro).cameras.map((c: Json) => c.name).sort()).toEqual(['nis_camera', 'nis_camera2'])
    expect(cutscenes.checkAnimation(src(), 'wolverine', 'intro', 'intro_1', intro)).toEqual([])
    // Johnny Ohm's other costume has a longer first intro
    const jo = cutscenes.animationGlb(src(), 'johnnyohm', 'intro', 'intro_1')
    expect(cutscenes.checkAnimation(src(), 'johnnyohm', 'intro', 'intro_1', jo)).toEqual(["the other costume's copy: the glTF's animation runs 164 frames, the cutscene 198: its last pose is held"])
    expect(() => cutscenes.animationGlb(src(), 'wolverine', 'intro', 'intro_3')).toThrow(/no cutscene intro_3/)
    expect(() => cutscenes.checkAnimation(src(), 'wolverine', 'intro', 'intro_1', pngBytes())).toThrow(/not a binary glTF/)
    expect(() => cutscenes.checkAnimation(src(), 'wolverine', 'intro', 'intro_1', makeGlb())).toThrow(/nothing in the glTF matches/)
  })

  it('re-animates both costumes\' copies of a cutscene from a glTF', () => {
    const wolverine = new R.BaseCharacter(src(), 'wolverine')
    // the first intro with its main camera a metre higher
    const raised = cuttool.read(src().entry('Cutscenes/mp_wl_int_1.cut'))
    for (const ch of raised.chunks) {
      for (const a of ch.actors) {
        if (cuttool.recordName(a.record).toLowerCase() !== 'nis_camera') continue
        const rec = cuttool.record(a)
        rec.tracks = rec.tracks.map(([b, k, keys]) => [b, k, k !== 1 ? keys : keys.map(([f, p]): ngbtool.Key => {
          const [x, y, z] = ngbtool.translation(p)
          return [f, ngbtool.encodeTranslation([x, y, z + 1])]
        })])
        cuttool.setRecord(a, rec)
      }
    }
    const c = character('wolverine')
    c.cutscenes.animation = { intro_1: 'cutscenes/intro_1.glb' }
    c.files.set('cutscenes/intro_1.glb', cutanim.toGlb(raised, new Map([['wolverine', cutanim.rig(wolverine)]])))
    const p = cutscenes.plan(src(), wolverine, c)
    const intro = p.fields.get(170)!
    expect([intro[0], intro[5]]).toEqual(['synth_intro1', 'synth_intro2'])
    expect(p.fields.get(172)).toEqual(intro)
    expect(p.fields.get(171)![0]).toBe('mp_wl_int_2')
    expect(p.notes.some((n) => n.includes('intro') && n.includes('1 new animation'))).toBe(true)
    const camera = (cut: cuttool.Cut, name: string, chunk: number) => {
      const a = cut.chunks[chunk].actors.find((x) => cuttool.recordName(x.record).toLowerCase() === name)!
      return cuttool.keys(a.tracks.find((t) => t.head[4] === 1)!).map(([f, k]): [number, ngbtool.Vec3] => [f, ngbtool.translation(k)])
    }
    const orig = cuttool.read(src().entry('Cutscenes/mp_wl_int_1.cut'))
    const mine = cuttool.read(p.files.get('Cutscenes/synth_intro1.cut')!)
    const alt = cuttool.read(p.files.get('Cutscenes/synth_intro2.cut')!)
    for (const [i] of orig.chunks.entries()) {
      for (const [k, [f, [x, y, z]]] of camera(orig, 'nis_camera', i).entries()) {
        const [g, [x2, y2, z2]] = camera(mine, 'nis_camera', i)[k]
        expect(g).toBeCloseTo(f, 2)
        expect(Math.hypot(x2 - x, y2 - y, z2 - z - 1)).toBeLessThan(2e-3)
      }
      expect(camera(mine, 'nis_camera2', i).every(([, v], k) => Math.hypot(...v.map((x, n) => x - camera(orig, 'nis_camera2', i)[k][1][n])) < 2e-3)).toBe(true)
      expect(camera(alt, 'nis_camera', i)).toEqual(camera(mine, 'nis_camera', i))
    }
    c.files.delete('cutscenes/intro_1.glb')
    expect(() => cutscenes.plan(src(), wolverine, c)).toThrow(/animation for cutscene intro 1 is missing/)
  })

  it('re-animates a cutscene taken from another body class before remapping it', () => {
    const c = character('daredevil')
    c.cutscenes = { finisher: 'thing', audio: {}, effects: {}, animation: { finisher_1: 'cutscenes/f.glb' } }
    c.files.set('cutscenes/f.glb', cutscenes.animationGlb(src(), 'thing', 'finisher', 'finisher_1'))
    expect(cutscenes.checkAnimation(src(), 'thing', 'finisher', 'finisher_1', c.files.get('cutscenes/f.glb')!)).toEqual([])
    const p = cutscenes.plan(src(), new R.BaseCharacter(src(), 'daredevil'), c)
    expect(p.notes.some((n) => n.includes("Thing's") && n.includes('1 new animation') && n.includes('approximate'))).toBe(true)
    const nodes = ngmtool.read(new R.BaseCharacter(src(), 'daredevil').bundleFiles()[0])[1][0].nodes.length
    const own = cuttool.read(p.files.get(`Cutscenes/${p.fields.get(206)![0]}.cut`)!)
    for (const ch of own.chunks) for (const a of ch.actors) if (cuttool.recordName(a.record).toLowerCase() === 'thing') expect(a.tracks.every((t) => (cuttool.bone(t) & 0xffff) < nodes)).toBe(true)
  })

  it('patches two characters with cutscenes together', () => {
    const a = character('daredevil')
    a.cutscenes = { finisher: 'thing', audio: { finisher_1: 'cutscenes/f.asf' }, effects: {}, animation: {} }
    a.files.set('cutscenes/f.asf', clip(1))
    const b = character('storm', 'Other')
    b.cutscenes = { victory: 'elektra', audio: {}, effects: {}, animation: {} }
    const [check] = checkBatch(src(), [a, b])
    expect(check.problems.filter(([l]) => l === 'error')).toEqual([])
    const r = buildBatch(src(), [a, b])
    for (const n of ['Cutscenes/fm_synth_finisher1.cut', 'Sounds/ASF/english/synth_finisher_1.asf', 'Misc/PLAYER_Synth.nvb', 'Misc/PLAYER_Other.nvb']) expect(r.adds.has(n)).toBe(true)
    expect(fieldValues(r.adds.get('Misc/PLAYER_Other.nvb')!, 173)[0]).toBe('mp_el_ext_1')
  })
})

const latin = (d: Uint8Array) => String.fromCharCode(...d)