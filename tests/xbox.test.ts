import { describe, expect, it } from 'vitest'
import { equal, f32le, u32le } from '../src/core/bytes'
import { bankPath, catalog } from '../src/core/build/sounds'
import * as D from '../src/core/game/dol'
import * as asftool from '../src/core/mnroi/asftool'
import * as abk from '../src/core/xbox/abk'
import * as asf from '../src/core/xbox/asf'
import { parseBig, saveBig } from '../src/core/xbox/big'
import { xboxSound } from '../src/core/xbox/convert'
import { XboxDisc } from '../src/core/xbox/disc'
import { decodeDxt1, encodeDxt1 } from '../src/core/xbox/dxt'
import * as SX from '../src/core/xbox/shpx'
import { dxt1Format, readXpr, texBytes, writeXpr } from '../src/core/xbox/xpr'
import { fileReader, gameSource, ISO } from './helpers'

const XBOX = process.env.IMPERFECTLAB_XBOX

describe('Xbox formats', () => {
  it('round-trips DXT1, keeping flat colors and see-through pixels', () => {
    const w = 8, h = 4, px = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i++) px.set(i % w < 4 ? [200, 40, 40, 255] : [0, 0, 0, 0], 4 * i)
    const back = decodeDxt1(encodeDxt1(px, w, h), w, h)
    for (let i = 0; i < w * h; i++) {
      if (i % w < 4) expect([...back.subarray(4 * i, 4 * i + 4)].map((v, k) => Math.abs(v - [200, 40, 40, 255][k]) <= 8)).toEqual([true, true, true, true])
      else expect(back[4 * i + 3]).toBe(0)
    }
  })

  it('round-trips XPR packs and BIGF archives', () => {
    const format = dxt1Format(4, 4, 1)
    const texs = [{ name: 'a', format, data: new Uint8Array(texBytes(format)).fill(7) }]
    expect(readXpr(writeXpr(texs))).toEqual(texs)
    expect(new DataView(writeXpr(texs).buffer).getUint32(8, true)).toBe(2048)
    const many = Array.from({ length: 60 }, (_, i) => ({ name: `texture_${i}`, format, data: new Uint8Array(texBytes(format)).fill(i) }))
    const big = writeXpr(many)
    expect(new DataView(big.buffer).getUint32(8, true)).toBe(4096)
    expect(readXpr(big)).toEqual(many)
    const files: [string, Uint8Array][] = [['x.apt', Uint8Array.of(1, 2, 3)], ['x.const', Uint8Array.of(4)]]
    const [back, tag] = parseBig(saveBig(files, Uint8Array.of(9, 9)))
    expect(back).toEqual(files)
    expect([...tag]).toEqual([9, 9])
  })

  it('writes main.dol tables little-endian after a count', () => {
    const h = D.healthTableLE([{ internal: 'Synth', stages: [0.75, 0.25], kept: 1, z: null }])
    expect(u32le(h, 0)).toBe(1)
    expect(f32le(h, 4)).toBe(0.75)
    expect(f32le(h, 12)).toBe(-1)
  })

  it('keeps sound through Xbox IMA ADPCM', () => {
    const pcm = Int16Array.from({ length: 640 }, (_, i) => Math.round(6000 * Math.sin(i / 5)))
    const back = abk.imaDecode(abk.imaEncode(pcm), pcm.length)
    const err = pcm.reduce((n, v, i) => n + Math.abs(v - back[i]), 0) / pcm.length
    expect(err).toBeLessThan(300)
  })
})

describe('Xbox sound slots', () => {
  it("skips the two power-ups Biohazard's Xbox bank leaves out", () => {
    expect([40, 41, 42, 43, 78].map((i) => xboxSound('biohazard', i))).toEqual([40, null, null, 41, 76])
    expect(xboxSound('wolverine', 79)).toBe(79)
  })
})

describe.skipIf(!ISO || !XBOX)('Xbox sound banks against the GameCube ones', () => {
  it('pairs every GameCube sound with an Xbox one of the same length', () => {
    const cat = catalog(gameSource()), x = new XboxDisc(fileReader(XBOX!))
    const tag = (s: abk.Sample, t: number) => s.tags.get(t)!.reduce((a, b) => a * 256 + b, 0)
    for (const [base, info] of Object.entries(cat)) {
      const xs = abk.read(x.entry(bankPath(info.bank))).samples
      const kept = info.sounds.map((_, i) => xboxSound(base, i)).filter((i) => i !== null)
      expect(kept.length, base).toBe(xs.length)
      info.sounds.forEach((s, i) => {
        const xi = xboxSound(base, i)
        if (xi === null) return
        const ratio = (tag(xs[xi], 0x85) / abk.rate(xs[xi])) / (s.samples / s.rate)
        expect(Math.min(Math.abs(ratio - 1), Math.abs(ratio - 24000 / 22050)), `${base} ${i + 1}`).toBeLessThan(0.03)
      })
    }
  })
})

describe.skipIf(!ISO)('cutscene voices for the Xbox', () => {
  it('converts a GameCube stream to the Xbox rate and container', () => {
    const name = gameSource().names('Sounds/ASF/', '.asf').find((n) => /english/i.test(n))!
    const x = asf.readXbox(asf.gcToXbox(gameSource().entry(name)))
    expect(asftool.info(x).rate).toBe(asf.XBOX_RATE)
  })
})

describe.skipIf(!XBOX)('retail Xbox files', () => {
  const disc = () => new XboxDisc(fileReader(XBOX!))

  it('reads the disc and rebuilds texture packs and image banks byte for byte', () => {
    const x = disc()
    const packs = x.list('Bundles/').filter((n) => /^Bundles\/[a-z]+(_alt)?\.xpr$/.test(n))
    expect(packs.length).toBeGreaterThan(0)
    for (const p of packs) expect(equal(writeXpr(readXpr(x.entry(p))), x.entry(p)), p).toBe(true)
    const banks = x.list('HUD/').filter((n) => n.toLowerCase().endsWith('.xsh'))
    for (const b of banks) expect(equal(SX.buildBank(SX.readBank(x.entry(b))), x.entry(b)), b).toBe(true)
  })

  it('rebuilds a sound bank unchanged when nothing is replaced', () => {
    const x = disc()
    const bank = x.list('Sounds/').find((n) => /SFX_Iron/i.test(n))!
    const d = x.entry(bank)
    expect(abk.read(abk.build(abk.read(d), new Map())).samples.length).toBe(abk.read(d).samples.length)
  })
})