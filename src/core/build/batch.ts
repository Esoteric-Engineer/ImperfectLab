// One to nine characters at once, as select-screen entries 19 to 27 (ids 18 to 26), the select grid's third row.
// Each is built on the files the ones before it changed, and main.dol gets all their roster records (dol.ts, patchMany).
import { LabError } from '../errors'
import * as D from '../game/dol'
import * as R from '../game/roster'
import { type GameSource, LayeredSource } from '../game/source'
import * as nfxtool from '../mnroi/nfxtool'
import { Model } from '../model/glb'
import * as mapping from '../model/mapping'
import { Skeleton } from '../model/skeleton'
import { airThrows, auraOff, auraSet, glides, glintOf, launchesBaton, noWallRunUp, throwReturns, type Character, gunOf, hasCutscenes, problems as characterProblems, type Problem } from '../package/imperfect'
import * as auraparts from './auraparts'
import * as blood from './blood'
import * as cel from './cel'
import * as cloth from './cloth'
import * as effects from './effects'
import * as effectsets from './effectsets'
import * as flash from './flash'
import * as grenade from './grenade'
import * as gun from './gun'
import { impersonationData } from './impersonate'
import * as moves from './moves'
import * as laser from './laser'
import * as projectileswap from './projectileswap'
import * as shield from './shield'
import { motionSetName, SLOTS } from './moves'
import { airThrowCharacter, Builder, impersonates, mirrors, ownMotions, ownSounds, paintsReach, type PatchOutput, type Progress, Result, splitsCharge, throwsDamage, tuningFields, wallDives, write, zCharacters, healthCharacters, propShotDonor } from './patch'
import { type BuildTarget, GAMECUBE } from './target'
import * as templates from './templates'
import { templateNames } from './templates'
import * as tuning from './tuning'
import * as ui from './ui'

export type Batch = Character[]
export const MAX_BATCH = D.MAX_NEW

// 19th, 20th, 21st, ... for the character at index i.
export function ordinal(i: number): string {
  const n = 19 + i
  const end = n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'
  return `${n}${end}`
}

// The tint levels they get: as asked, unless together (with their flames) they grow the effect cache by more than one full tint may.
export function batchTints(source: GameSource, chars: Batch, target: BuildTarget = GAMECUBE): [(string | null)[], number] {
  const bases = chars.map((c) => new R.BaseCharacter(source, c.base))
  const asked = chars.map((c) => (c.aura.mode === 'tint' ? c.aura.tint : null))
  const sets = chars.map((c) => auraSet(c) !== 'base')
  // an effect set's full tint first gives up the base's effects it leaves
  const lower = (level: string | null, i: number) => (level === 'all' && sets[i] ? effects.SET_LEVEL : level === 'all' || level === effects.SET_LEVEL ? 'power' : level)
  const rounds = (from: (string | null)[]) => {
    const full = from.flatMap((t, i) => (t === 'all' || t === effects.SET_LEVEL ? [i] : [])).reverse()
    const cut = (which: number[]) => from.map((t, i) => (which.includes(i) ? lower(t, i) : t))
    return [from, ...full.map((i) => cut([i])), ...full.slice(1).map((_, k) => cut(full.slice(0, k + 2)))]
  }
  const tries = rounds(asked)
  if (tries[tries.length - 1].includes(effects.SET_LEVEL)) tries.push(...rounds(tries[tries.length - 1]).slice(1))
  const lines = (fx: effects.Effects) => chars.forEach((c, i) => {
    if (c.projectile.on) projectileswap.build(source, bases[i], fx, c.projectile, `x${i}`, templates.namer(bases[i].t, `x${i}`))
    if (c.zButton?.laser) laser.build(fx, c.zButton.laser, `x${i}`)
    const g = gunOf(c)
    if (g) gun.tracer(fx, `x${i}`)
    if (g?.flash) flash.values(fx, `x${i}`, g.flash, tuning.SLOTS)
    if (c.grenade && grenade.EXPLOSIONS[c.grenade.explosion]?.template === null) grenade.fragEffect(fx, `x${i}`)
    if (c.shot) projectileswap.copies(source, bases[i], fx, propShotDonor(c), `x${i}`, templates.namer(bases[i].t, `x${i}s`), () => null)
    if (c.blood) blood.build(fx, c.blood, `x${i}`)
    if (launchesBaton(c)) shield.effects(fx, `x${i}`, c.baseMoves.ricochet?.trail)
    if (c.moveLines.color === null && c.moveLines.alt_color === null) return
    const prefixes: [string, string] = [`x${i}f`, `x${i}a`]
    if (Object.values(c.moveEffects).includes('theirs')) moves.planEffects(source, bases[i], c.moveEffects, fx, c.moveLines, prefixes, [], moves.movedEffects(source, bases[i], c.moves))
    if (paintsReach(c)) {
      const fids = moves.reachLineFields(source, bases[i], c.moveReach, c.moves, c.moveEffects, fx)
      moves.paintLines(fx, new tuning.Tuning(source, bases[i]), fids, c.moveLines, prefixes)
    }
  })
  const seen = new Map<string, number>()
  for (const t of tries) {
    const key = t.join()
    if (!seen.has(key)) seen.set(key, effects.sharedExtra(source, t.map((level, i) => [bases[i], level, effects.hidden(chars[i].aura.color, chars[i].aura.alt_color), effectsets.setOf(auraSet(chars[i])) ?? undefined, auraOff(chars[i])]), chars.map((c) => [c.flames, c.trails, c.eyes, cloth.sized(c)]), lines, target))
    if (seen.get(key)! <= target.tintLimit) return [t, seen.get(key)!]
  }
  const last = tries[tries.length - 1]
  return [last, seen.get(last.join())!]
}

export function withVoices(chars: Batch): [Batch, string[]] {
  const last = chars.findLastIndex((c) => c.ui.ready_voice)
  const notes: string[] = []
  const out = chars.map((c, i) => {
    if (i > last || c.ui.ready_voice) return c
    const voice = R.VOICES[c.base]
    notes.push(`${c.displayName}: no ready voice, but ${chars[last].displayName} has one, so ${c.displayName} uses ${R.label(c.base)}'s (${voice})`)
    return { ...c, ui: { ...c.ui, ready_voice: voice } }
  })
  return [out, notes]
}

function setIn(map: Map<string, Uint8Array>, name: string, data: Uint8Array) {
  for (const k of map.keys()) {
    if (k.toLowerCase() === name.toLowerCase()) {
      map.set(k, data)
      return
    }
  }
  map.set(name, data)
}

function sameNames(chars: Batch): [number, number][] {
  const out: [number, number][] = []
  chars.forEach((a, i) => chars.forEach((b, j) => {
    if (i < j && a.internalName.toLowerCase() === b.internalName.toLowerCase()) out.push([i, j])
  }))
  return out
}

export function buildBatch(source: GameSource, chars: Batch, progress: Progress = () => {}, models: (Model | undefined)[] = [], target: BuildTarget = GAMECUBE): Result {
  const max = target.maxCharacters
  if (!chars.length || chars.length > max) throw new LabError(`a patch takes 1 to ${max} characters, not ${chars.length}`)
  const same = sameNames(chars)[0]
  if (same) throw new LabError(`the ${ordinal(same[0])} and ${ordinal(same[1])} characters both have the internal name ${chars[same[0]].internalName}: one of them needs another`)
  const [batch, notes] = withVoices(chars)
  const [tints] = batchTints(source, batch, target)
  batch.forEach((c, i) => {
    if (c.aura.mode === 'tint' && tints[i] !== c.aura.tint) notes.push(`${c.displayName}: aura tint: the tints together need more effect memory than a match can spare; ${effects.fallback(tints[i]!, effectsets.setOf(auraSet(c)), R.label(c.base))}`)
  })

  const r = new Result()
  const added = new Set<string>()
  const results: Result[] = []
  let src = source
  batch.forEach((c, i) => {
    const name = batch.length > 1 ? `${c.displayName} (${i + 1} of ${batch.length})` : c.displayName
    const b = new Builder(src, c, (stage, done, total) => progress(`${name}: ${stage}`, done, total), models[i], target)
    b.selectId = ui.NEW_ID + i
    b.tint = tints[i]
    b.checkNames()
    const x = b.buildFiles()
    results.push(x)
    for (const [k, v] of x.sets) setIn(added.has(k.toLowerCase()) ? r.adds : r.sets, k, v)
    for (const [k, v] of x.adds) {
      setIn(r.adds, k, v)
      added.add(k.toLowerCase())
    }
    if (i < batch.length - 1) src = new LayeredSource(source, new Map([...r.sets, ...r.adds]))
  })

  r.guns = results.flatMap((x) => (x.gun ? [x.gun] : []))
  r.pulls = results.flatMap((x) => (x.pull ? [x.pull] : []))
  r.propsChars = results.flatMap((x) => (x.props ? [x.props] : []))
  r.grenades = results.flatMap((x) => (x.grenade ? [x.grenade] : []))
  r.shots = results.flatMap((x) => (x.shot ? [x.shot] : []))
  r.bloods = results.flatMap((x) => (x.blood ? [x.blood] : []))
  r.lasers = results.flatMap((x) => (x.laser ? [x.laser] : []))
  r.shields = results.flatMap((x) => (x.shield ? [x.shield] : []))
  r.ricochets = results.flatMap((x) => (x.ricochet ? [x.ricochet] : []))
  r.notes = [...notes, ...results.flatMap((x, i) => x.notes.map((n) => `${batch[i].displayName}: ${n}`))]
  const caches = results.map((x) => x.cache).filter((x) => x !== null)
  if (!target.patchDol) {
    if (caches.length) r.cache = Math.max(...caches)
    return r
  }

  progress('Roster')
  const records = batch.map((c) => ({ internal: c.internalName, display: c.displayName, stats: c.stats.normal, altStats: c.stats.alt }))
  r.dol = D.skinWait(D.bundleFit(records.length === 1 ? D.patch(source.dol, records[0].internal, records[0].display, records[0].stats, records[0].altStats) : D.patchMany(source.dol, records)))
  // each tint was measured with the earlier ones' copies already in the file
  if (caches.length) {
    r.cache = Math.max(...caches)
    r.dol = D.growEffectCache(r.dol, r.cache)
  }
  if (batch.some(mirrors)) r.dol = D.mirrorSkip(r.dol)
  if (batch.some(splitsCharge)) r.dol = D.chargeRate(r.dol)
  const launched = [...r.shields, ...r.ricochets]
  if (batch.some(airThrows) || launched.length || batch.some(throwReturns) || batch.some(glides)) {
    r.dol = D.moveHooks(r.dol, batch.filter(airThrows).map(airThrowCharacter), launched, batch.filter(throwReturns).map((c) => c.internalName), batch.some(glides))
  }
  if (batch.some(throwsDamage)) r.dol = D.throwDamage(r.dol)
  if (batch.some(ownSounds)) r.dol = D.soundBanks(r.dol, batch.filter(ownSounds).map((c) => c.internalName))
  if (batch.some((c) => c.zButton)) r.dol = D.zActions(r.dol, zCharacters(batch))
  const health = healthCharacters(batch)
  if (health.length) r.dol = D.health(r.dol, health)
  if (r.pulls.length) r.dol = D.pull(r.dol, r.pulls)
  if (r.guns.length) r.dol = D.gun(r.dol, r.guns)
  if (r.propsChars.length) r.dol = D.props(r.dol, r.propsChars)
  if (r.grenades.length) r.dol = D.grenade(r.dol, r.grenades)
  if (r.shots.length) r.dol = D.shot(r.dol, r.shots)
  if (r.lasers.length) r.dol = D.laser(r.dol, r.lasers)
  if (r.bloods.length) r.dol = D.blood(r.dol, r.bloods)
  if (batch.some(cel.hasAny)) r.dol = D.cel(r.dol)
  if (batch.some(cloth.writesDepth)) r.dol = D.cloth(r.dol)
  const dives = wallDives(batch)
  if (batch.some(noWallRunUp) || dives.length) r.dol = D.walls(r.dol, batch.some(noWallRunUp), dives)
  if (batch.some(impersonates)) r.dol = D.impersonate(r.dol, impersonationData())
  return r
}

export async function patchBatch(source: GameSource, chars: Batch, out: PatchOutput, progress: Progress = () => {}, isVerified = false, models: (Model | undefined)[] = []): Promise<Result> {
  return write(source, out, progress, isVerified, () => buildBatch(source, chars, progress, models))
}

export interface BatchCheck {
  problems: Problem[]
  // each one's model bundle (.ngm and .tpl, the larger costume), and the largest of the game's own
  models: [string, number][]
  largest: number
  // how much the effect cache grows by, over the game's 300,000 bytes
  cacheExtra: number
  notes: string[]
}

// The names a character adds to the game's files, lowercased.
function claims(c: Character): Set<string> {
  const n = c.internalName.toLowerCase()
  return new Set([
    ...templateNames(c.internalName).map((t) => t.toLowerCase()),
    `bundles/${n}`, `bundles/${n}_alt`, `misc/player_${n}.nvb`,
    `plr_${n}_rage`, `plr_alt${n}_rage`, ...R.LANGS.map((l) => `ovr_${n}${l.toLowerCase()}`),
    ...(ownMotions(c) ? [`motions/${motionSetName(c.internalName).toLowerCase()}`, ...SLOTS.map((slot) => `bundles/${n}${slot}.ngb`)] : []),
    ...(ownSounds(c) ? [`sounds/sfx_${n}.abk`] : []),
  ])
}

// Whether the character gets its own tuning file, and so a line in Misc/nvblist.txt (Builder.tuning).
const tuned = (c: Character) => gunOf(c) !== null || c.projectile.on || c.aura.mode === 'tint' || auraSet(c) !== 'base' || glintOf(c) !== null || Object.keys(tuningFields(c)).length > 0 || hasCutscenes(c.cutscenes) || Object.values(c.moveEffects).includes('theirs') || paintsReach(c) || launchesBaton(c)

const gameBundle = (source: GameSource, name: string) => ['ngm', 'tpl'].reduce((n, ext) => n + (source.index.byName.get(`bundles/${name}.${ext}`)?.size ?? 0), 0)
const builtBundle = (adds: Map<string, Uint8Array>, name: string) => ['ngm', 'tpl'].reduce((n, ext) => n + (adds.get(`Bundles/${name}.${ext}`)?.length ?? 0), 0)

// Everything that would stop the batch or that a match might not survive, cheapest first; the build is only tried when nothing simpler is wrong.
export function checkBatch(source: GameSource, chars: Batch, progress: Progress = () => {}, models: (Model | undefined)[] = [], target: BuildTarget = GAMECUBE): [BatchCheck, Result | null] {
  const out: BatchCheck = { problems: [], models: [], largest: 0, cacheExtra: 0, notes: [] }
  const add = (level: Problem[0], text: string) => out.problems.push([level, text])
  const errors = () => out.problems.some(([l]) => l === 'error')
  const named = chars.map((c, i) => `${ordinal(i)} (${c.displayName})`)

  if (!chars.length || chars.length > target.maxCharacters) {
    add('error', `choose 1 to ${target.maxCharacters} characters`)
    return [out, null]
  }
  chars.forEach((c, i) => {
    for (const [level, msg] of characterProblems(c)) add(level, `${named[i]}: ${msg}`)
    if (!c.glb || !(c.base in R.BASES)) return
    try {
      const sk = Skeleton.ofBase(new R.BaseCharacter(source, c.base))
      for (const [level, msg] of mapping.check(models[i] ?? new Model(c.glb), sk, c.mapping, c.overrides)) add(level, `${named[i]}: ${msg}`)
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      add('error', `${named[i]}: ${e.message}`)
    }
  })
  if (errors()) return [out, null]

  chars.forEach((c, i) => {
    try {
      new Builder(source, c, undefined, undefined, target).checkNames()
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      add('error', `${named[i]}: ${e.message}`)
    }
  })
  const same = sameNames(chars)
  for (const [i, j] of same) add('error', `${named[i]} and ${named[j]} both have the internal name ${chars[i].internalName}: one of them needs another`)
  chars.forEach((a, i) => chars.forEach((b, j) => {
    if (i >= j || same.some(([x, y]) => x === i && y === j)) return
    const both = [...claims(a)].filter((n) => claims(b).has(n))
    if (both.length) add('error', `${named[i]} and ${named[j]} both would add ${both.join(', ')} to the game: change one internal name`)
  }))
  let nfx: effects.Effects | null = null
  const silenced = (c: Character) => {
    if (!auraOff(c).length) return false
    const base = new R.BaseCharacter(source, c.base)
    return auraparts.silent(nfx ??= new effects.Effects(source.entry('Misc/game.nfx')), new tuning.Tuning(source, base), base, auraOff(c)).length > 0
  }
  const lines = chars.flatMap((c, i) => (tuned(c) || silenced(c) ? [i] : []))
  const need = lines.reduce((n, i) => n + tuning.listCost(chars[i].internalName), 0)
  const room = tuning.listRoom(source.entry('Misc/nvblist.txt'), target.listBuffer)
  if (need > room) {
    add('error', `${lines.map((i) => named[i]).join(', ')} each need their own tuning file (a tinted aura, changed gameplay or cutscenes), and their lines in the game's tuning list take ${need} bytes where it has ${room} free (a line costs its internal name's length plus 8): give some of them the Base or Swap aura, default gameplay and their base's cutscenes, or shorter internal names`)
  }
  if (errors()) return [out, null]

  const [batch, voiceNotes] = withVoices(chars)
  for (const n of voiceNotes) add('warning', n)
  const [tints, extra] = batchTints(source, batch, target)
  batch.forEach((c, i) => {
    if (c.aura.mode === 'tint' && tints[i] !== c.aura.tint) {
      add('warning', `${named[i]}: the tints together need more effect memory than a match can spare (the patch can grow it by ${target.tintLimit.toLocaleString('en-US')} bytes), so ${effects.fallback(tints[i]!, effectsets.setOf(auraSet(c)), R.label(c.base))}`)
    }
  })
  chars.forEach((a, i) => chars.forEach((b, j) => {
    if (i < j && a.base === b.base && (ownSounds(a) || ownSounds(b))) {
      add('note', `${named[i]} and ${named[j]} share a base, so in a match between them both fighters use the first player's sounds`)
    }
  }))
  if (extra > target.tintLimit) add('warning', `even cut back, the tints and flames grow the effect cache by ${extra.toLocaleString('en-US')} bytes, more than has been tested`)

  let r: Result
  try {
    r = buildBatch(source, chars, progress, models, target)
  } catch (e) {
    if (!(e instanceof LabError)) throw e
    add('error', `the patch cannot be built: ${e.message}`)
    return [out, null]
  }
  out.notes = r.notes
  out.cacheExtra = (r.cache ?? nfxtool.CACHE_SIZE) - nfxtool.CACHE_SIZE
  for (const key of R.keys()) {
    const b = new R.BaseCharacter(source, key)
    out.largest = Math.max(out.largest, gameBundle(source, b.bundle), gameBundle(source, b.altBundle))
  }
  out.models = chars.map((c, i) => {
    const n = c.internalName.toLowerCase()
    return [named[i], Math.max(builtBundle(r.adds, n), builtBundle(r.adds, n + '_alt'))]
  })
  out.models.forEach(([name, size]) => {
    if (size > out.largest) add('warning', `${name}: its model takes ${kb(size)}, more than any of the game's own (${kb(out.largest)}): a match may run out of memory and crash on the loading screen`)
  })
  // A match loads two: the two largest are the most it can be asked for.
  const [first, second] = [...out.models].sort((a, b) => b[1] - a[1])
  if (second) {
    const total = first[1] + second[1]
    if (total > 2 * out.largest && out.models.every(([, size]) => size <= out.largest)) {
      add('warning', `${chars.length === 2 ? 'the two models' : `the two largest models, the ${first[0]} and the ${second[0]},`} together take ${kb(total)}, more than any two of the game's own: a match between them may run out of memory`)
    }
  }
  return [out, r]
}

const kb = (n: number) => `${Math.round(n / 1024).toLocaleString('en-US')} KB`