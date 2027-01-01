// A character's own sound bank: a copy of its base's with some samples replaced (docs/LIMITATIONS.md, Sounds).
import * as dsp from '../audio/dspadpcm'
import { concat, equal, putF32be, putU16be, putU32be, u32be } from '../bytes'
import { LabError } from '../errors'
import * as D from '../game/dol'
import { BASES } from '../game/roster'
import type { GameSource } from '../game/source'
import * as abktool from '../mnroi/abktool'
import type { Character, SoundSource } from '../package/imperfect'
import uses from '../game/sound-uses.json'
import names from '../game/sounds.json'
import * as ui from './ui'

// SFX_Roekel.abk, the largest character bank. A Roekel mirror match loads two, so a bank this size fits any match.
export const MAX_BANK = 969672

export const bankName = (base: string) => D.gameSoundBank(BASES[base][3])
export const bankPath = (name: string) => `Sounds/${name}.abk`

type Names = Record<string, Record<string, string>>
const NAMES: Names = names //sounds.json: EA's actual labels for each sound
const USES: Names = uses // sound-uses.json: above labels aren't very descriptive, so these are more descriptive names

const lookup = (table: Names, base: string, index: number) => (Object.hasOwn(table, base) && Object.hasOwn(table[base], String(index + 1)) && table[base][String(index + 1)]) || null

export const soundName = (base: string, index: number): string | null => lookup(NAMES, base, index)
export const soundUse = (base: string, index: number): string | null => lookup(USES, base, index)

export interface Sound {
  rate: number
  samples: number
  loop: boolean
  stereo: boolean
  bytes: number
}

export interface BankInfo {
  bank: string
  bytes: number
  sounds: Sound[]
}

export type Catalog = Record<string, BankInfo>

export function catalog(src: GameSource): Catalog {
  const out: Catalog = {}
  for (const base of Object.keys(BASES)) {
    const name = bankName(base), path = bankPath(name)
    if (!src.has(path)) continue
    const b = abktool.read(src.entry(path))
    out[base] = {
      bank: name,
      bytes: b.abk.length,
      sounds: b.samples.map((s) => {
        const i = abktool.info(s)
        return { rate: i.rate, samples: i.samples, loop: i.loop !== null, stereo: i.channels > 1, bytes: i.bytes }
      }),
    }
  }
  return out
}

export function gameRef(ref: string): [string, number] {
  const m = /^([a-z]+):(\d{1,3})$/.exec(ref)
  if (!m || !(m[1] in BASES)) throw new LabError(`there is no game sound ${JSON.stringify(ref.slice(0, 40))}`)
  return [m[1], Number(m[2])]
}

class Banks {
  src: GameSource
  cache = new Map<string, abktool.Bank>()

  constructor(src: GameSource) {
    this.src = src
  }

  get(base: string): abktool.Bank {
    if (!this.cache.has(base)) this.cache.set(base, abktool.read(this.src.entry(bankPath(bankName(base)))))
    return this.cache.get(base)!
  }

  sample(base: string, index: number): abktool.Sample {
    const s = this.get(base).samples[index]
    if (!s) throw new LabError(`${BASES[base][0]}'s sound bank has no sound ${index + 1}`)
    return s
  }
}

export function pcm(src: GameSource, base: string, index: number): [Int16Array, number] {
  const s = new Banks(src).sample(base, index)
  return [dsp.decode(abktool.channel0(s)), abktool.info(s).rate]
}

function adpcm(banks: Banks, c: Character, from: SoundSource): [dsp.Adpcm, number] {
  if ('file' in from) {
    const body = c.files.get(from.file)
    if (!body) throw new LabError(`the sound file ${from.file} is missing`)
    const d = dsp.readDsp(body)
    return [d, d.rate]
  }
  const s = banks.sample(...gameRef(from.game))
  return [abktool.channel0(s), abktool.info(s).rate]
}

export function build(src: GameSource, c: Character): Uint8Array | null {
  const slots = Object.entries(c.sounds)
  if (!slots.length) return null
  const banks = new Banks(src)
  const bank = banks.get(c.base)
  const reps = new Map<number, abktool.Replacement>()
  const sources = new Map<string, [dsp.Adpcm, number]>()
  for (const [slot, from] of slots) {
    const i = Number(slot)
    const target = banks.sample(c.base, i)
    const key = 'file' in from ? from.file : from.game
    if (!sources.has(key)) sources.set(key, adpcm(banks, c, from))
    const [a, rate] = sources.get(key)!
    reps.set(i, { ...a, rate, loop: abktool.info(target).loop !== null })
  }
  const out = abktool.build(bank, reps)
  if (out.length > MAX_BANK) {
    throw new LabError(`the new sounds make the sound bank ${out.length} bytes, more than the ${MAX_BANK} a match can load: shorten them or lower their rate`)
  }
  return out
}

export const MENU_BANK = bankPath('SFX_FE')
const VOICE_MODULE = 0x406
export const FIRST_VOICE = 20 // slots 20-29 empty, unused by any module
const SPARE_VOICES = 10
const PLAYS = 0x88
const PLAYS_ROOM = 51

export function voicePcm(src: GameSource, name: string): [Int16Array, number] {
  const value = ui.sfxValues(src.entry(ui.P + 'main.big')).get(name)
  if (value === undefined) throw new LabError(`the game has no select-screen voice ${name}`)
  const bank = abktool.read(src.entry(MENU_BANK))
  const s = bank.samples[u32be(bank.abk, abktool.poolEntry(bank, abktool.moduleOf(bank, VOICE_MODULE), value)) - 1]
  if (!s) throw new LabError(`the game has no sound for ${name}`)
  return [dsp.decode(abktool.channel0(s)), abktool.info(s).rate]
}

// Plays 20-47. The game's are 30-47.
// Numbers past either end take that end's entry, so both are 0.
function voiceTable(): Uint8Array {
  const first = FIRST_VOICE - 1, last = 48, n = last - first + 1
  const head = new Uint8Array(16)
  head[0] = 1
  putU16be(head, 2, n)
  putU32be(head, 4, first)
  putU32be(head, 8, last)
  putF32be(head, 12, 1)
  return concat([head, Uint8Array.from({ length: PLAYS_ROOM }, (_, i) => (i > 0 && i < n - 1 ? 1 : 0))])
}

export function addVoice(abk: Uint8Array, slot: number, d: dsp.DspFile): Uint8Array {
  if (!(slot >= 0 && slot < SPARE_VOICES)) throw new LabError(`the menus have room for ${SPARE_VOICES} more voices`)
  const bank = abktool.read(abk)
  const m = abktool.moduleOf(bank, VOICE_MODULE)
  const entry = abktool.poolEntry(bank, m, FIRST_VOICE + slot), plays = u32be(abk, m.data + PLAYS), table = voiceTable()
  const stock = u32be(abk, plays) === 0x01000033 && u32be(abk, plays + 4) === 28 && u32be(abk, plays + 8) === 50
  if (u32be(abk, entry) || !(stock || equal(abk.subarray(plays, plays + table.length), table))) throw new LabError("the menus' sound bank is not the game's own")
  const out = abktool.build(bank, new Map(), false, [{ ...d, loop: false }])
  out.set(table, plays)
  putU32be(out, entry, bank.samples.length + 1)
  return out
}