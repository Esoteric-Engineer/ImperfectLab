// Misc/game.nfx: recolored copies of the base's effects for the aura tint, and the blocks flames.ts and trails.ts add.
// A tree of effect blocks (a block and every block its effectname/effect0-3 keys name) is copied under new names with every color turned to the chosen hue/lightness.
// The copies are appended; nothing of the base's changes. Memory limits: docs/LIMITATIONS.md.
import { latin1 } from '../bytes'
import { LabError } from '../errors'
import { formatG } from '../format'
import { type BaseCharacter, text } from '../game/roster'
import type { GameSource } from '../game/source'
import { readTpl, roundHalfEven } from '../mnroi/gxtex'
import * as nfxtool from '../mnroi/nfxtool'
import * as nvbtool from '../mnroi/nvbtool'
import { AURA_TINTS, type Cloth, type Eyes, type Flames, type Trails } from '../package/imperfect'
import * as auraparts from './auraparts'
import { hlsToRgb, rgbToHls } from './colorsys'
import * as effectsets from './effectsets'
import * as flames from './flames'
import { type BuildTarget, effectPrefix, GAMECUBE } from './target'
import * as templates from './templates'
import * as trails from './trails'
import * as tuning from './tuning'

const REFERENCES = ['effectname', 'effect0', 'effect1', 'effect2', 'effect3']
const COLOR_KEYS = ['startcol', 'endcol', 'startcol2', 'endcol2']
const HEX_KEYS = ['startcolor', 'endcolor', 'startcolor2', 'endcolor2']
const PARTICLES = ['partsys', 'partsysdam', 'billboard', 'billboardomni', 'partcylinder', 'partsubfx']
const ACTIONS = ['damage', 'ctrldamage', 'spawner']
const CONTROLLER = nfxtool.TYPES.indexOf('controller')
const SPAWNER = nfxtool.TYPES.indexOf('spawner')
const UNSEEN = ['damage', 'ctrldamage', 'worldfx'] // worldfx: camera shake and rumble
const HURTS = ['damagemin', 'damagemax', 'force', 'effect0']
// Damage that only leaves a ground mark.
const isMark = (b: nfxtool.Block) => nfxtool.TYPES[b.type] === 'damage' && !b.lines.some((l) => HURTS.includes(nfxtool.tokens(l)[0]?.toLowerCase()))
const SPAWNS = 'template'
export type EffectRules = Pick<BuildTarget, 'effectCacheMax' | 'wholeNamePrefixes'>
export const CACHE_MAX = GAMECUBE.effectCacheMax
const CACHE_MARGIN = 0x800

// The most a full tint may grow the cache by before it falls back to 'power'.
export const TINT_ALL_LIMIT = GAMECUBE.tintLimit

export function cacheSize(used: number): number {
  return used <= nfxtool.CACHE_SIZE ? nfxtool.CACHE_SIZE : Math.ceil((used + CACHE_MARGIN) / 0x400) * 0x400
}

// What a tint copies, per costume.
// replaced: an effect set's fields; it also replaces effect1
export function roots(fx: Effects, tun: tuning.Tuning, base: BaseCharacter, level = 'all', replaced: Set<number> | null = null, off: string[] = []): [string[], string[]] {
  const gone = new Set(auraparts.silent(fx, tun, base, off, replaced ?? undefined))
  const normal = replaced ? [] : [base.effect1], alt = replaced ? [] : [base.altEffect1]
  for (const fid of tun.fieldsOf(nvbtool.T_EFFECT)) {
    if (replaced?.has(fid) || gone.has(fid)) continue
    const n = tun.value(fid) as string, a = tun.value(fid, 5) as string
    if (tuning.POWER_EFFECTS.includes(fid) || (level === 'all' && n.toLowerCase() !== a.toLowerCase())) {
      normal.push(n)
      alt.push(a)
    }
  }
  const named = (t: string) => templates.chain(base.t, t).flatMap((c) => c.props.map(([, v]) => text(v)))
  for (const fid of level === 'all' ? tun.fieldsOf(nvbtool.T_TEMPLATE) : []) {
    const n = tun.value(fid) as string, a = tun.value(fid, 5) as string
    if (n.toLowerCase() !== a.toLowerCase()) {
      normal.push(...named(n))
      alt.push(...named(a))
    }
  }
  const unique = (names: (string | null)[]) => [...new Map(names.filter((r) => fx.has(r)).map((r) => [r!.toLowerCase(), r!])).values()]
  return [unique(normal), unique(alt)]
}

export interface SetCopies {
  own: [Map<string, string>, Map<string, string>] // the set's roots the level tints, per costume
  rest: [Map<string, string>, Map<string, string>] // base's effects, per costume; one copy for both unless a full tint
  one: boolean
  restRoots: [string[], string[]]
  quiet: Map<string, string> // the set's field effects that are off
}

// A set's full tint falls back to this before 'power': the set tinted, the base's other effects in its color.
export const SET_LEVEL = 'set'

const setRoots = (set: effectsets.EffectSet, level: string | null, off: string[]): string[] => {
  const gone = effectsets.chosen(set, off)
  return (level === 'all' || level === SET_LEVEL ? effectsets.roots(set) : level ? set.power : []).filter((n) => !gone.includes(n))
}

// A set's blocks and copies: level null is the set untinted.
export function setCopies(fx: Effects, tun: tuning.Tuning, base: BaseCharacter, set: effectsets.EffectSet, level: string | null, colors: [string, string], prefixes: [string, string], off: string[] = []): SetCopies {
  effectsets.add(fx, set)
  const own = setRoots(set, level, off)
  const quiet = fx.silence(effectsets.chosen(set, off).filter((n) => !set.fired.includes(n)), prefixes[0])
  const tinted: [Map<string, string>, Map<string, string>] = [fx.tinted(own, colors[0], prefixes[0]), fx.tinted(own, colors[1], prefixes[1])]
  const restRoots = roots(fx, tun, base, 'all', effectsets.replaced(set), off)
  if (level === 'all') return { own: tinted, rest: [fx.tinted(restRoots[0], colors[0], prefixes[0]), fx.tinted(restRoots[1], colors[1], prefixes[1])], one: false, restRoots, quiet }
  const rest = fx.tinted(restRoots[0], set.color, prefixes[0])
  return { own: tinted, rest: [rest, rest], one: true, restRoots, quiet }
}

export interface TintPlan {
  roots: string[]
  alt: string[]
  bytes: number
  extra: number
  used: number
  grey: [number, number]
}

export type Hidden = [boolean, boolean]
export const hidden = (color: string, altColor: string): Hidden => [hexAlpha(color) === 0, hexAlpha(altColor) === 0]
const stand = (hide: boolean) => (hide ? '#80808000' : '#808080')

// tintPlans' key for a level and the costumes it hides.
export function planKey(level: string, hide: Hidden = [false, false]): string {
  return hide[0] || hide[1] ? `${level} hide${hide.map(Number).join('')}` : level
}

const HIDES: Hidden[] = [[false, false], [true, false], [false, true], [true, true]]

// The bytes of the grey fire sprite a costume borrows from Human Torch costume 2 (0 when its own bundle has it).
export function greyBytes(source: GameSource, base: BaseCharacter, alt: boolean): number {
  const at = (bundle: string) => latin1(source.entry(`Bundles/${bundle}.ngt`)).split(/\s+/).filter(Boolean)
    .findIndex((n) => n.toLowerCase() === flames.GREY_SPRITE.toLowerCase())
  if (at(alt ? base.altBundle : base.bundle) >= 0) return 0
  const i = at(flames.GREY_BUNDLE)
  return i < 0 ? 0 : readTpl(source.entry(`Bundles/${flames.GREY_BUNDLE}.tpl`))[0][i].data.length
}

// Measured by making the copies the patch would make; 'none' is the set untinted.
export function tintPlans(source: GameSource, base: BaseCharacter, set: effectsets.EffectSet | null = null, nfx: Effects = new Effects(source.entry('Misc/game.nfx')), off: string[] = []): Record<string, TintPlan> {
  const tun = new tuning.Tuning(source, base)
  const before = nfx.used()
  const sized = (fx: Effects) => {
    const used = fx.used()
    return { bytes: used - before, extra: cacheSize(used) - nfxtool.CACHE_SIZE, used }
  }
  if (set) {
    const fires = (fx: Effects, c: SetCopies, hide: Hidden): [number, number] => [
      !(hide[0] && !c.one) && fx.drawsFire(c.restRoots[0]) ? greyBytes(source, base, false) : 0,
      !(hide[1] && !c.one) && fx.drawsFire(c.restRoots[c.one ? 0 : 1]) ? greyBytes(source, base, true) : 0]
    const plan = (level: string | null, hide: Hidden): TintPlan => {
      const fx = nfx.clone()
      const c = setCopies(fx, tun, base, set, level, [stand(hide[0]), stand(hide[1])], [fx.copyPrefix('xx', false), fx.copyPrefix('xx', true)], off)
      auraparts.values(fx, tun, base, off, 'xx', effectsets.replaced(set))
      const names = setRoots(set, level, off)
      return { roots: names, alt: names, ...sized(fx), grey: fires(fx, c, hide) }
    }
    return Object.fromEntries([['none', plan(null, [false, false])], ...[...AURA_TINTS, SET_LEVEL].flatMap((level) => HIDES.map((hide): [string, TintPlan] => [planKey(level, hide), plan(level, hide)]))])
  }
  return Object.fromEntries(AURA_TINTS.flatMap((level) => {
    const [normal, alt] = roots(nfx, tun, base, level, null, off)
    const fire = [nfx.drawsFire(normal) ? greyBytes(source, base, false) : 0, nfx.drawsFire(alt) ? greyBytes(source, base, true) : 0]
    return HIDES.map((hide): [string, TintPlan] => {
      const fx = nfx.clone()
      fx.tinted(normal, stand(hide[0]), fx.copyPrefix('xx', false))
      fx.tinted(alt, stand(hide[1]), fx.copyPrefix('xx', true))
      auraparts.values(fx, tun, base, off, 'xx')
      const grey: [number, number] = [hide[0] ? 0 : fire[0], hide[1] ? 0 : fire[1]]
      return [planKey(level, hide), { roots: normal, alt, ...sized(fx), grey }]
    })
  }))
}

// How much several characters' tints, effect sets and flames grow the cache together.
export function sharedExtra(source: GameSource, tints: [BaseCharacter, string | null, Hidden?, effectsets.EffectSet?, string[]?][], fires: [Flames, Trails, Eyes?, Cloth?][] = [], more: (fx: Effects) => void = () => {}, rules: EffectRules = GAMECUBE): number {
  const fx = new Effects(source.entry('Misc/game.nfx'), rules)
  tints.forEach(([base, level, hide = [false, false], set, off = []], i) => {
    if (!set && level === null && !off.length) return
    const tun = new tuning.Tuning(source, base)
    if (set) {
      setCopies(fx, tun, base, set, level, [stand(hide[0]), stand(hide[1])], [fx.copyPrefix(`x${i}`, false), fx.copyPrefix(`x${i}`, true)], off)
      auraparts.values(fx, tun, base, off, `x${i}`, effectsets.replaced(set))
      return
    }
    auraparts.values(fx, tun, base, off, `x${i}`)
    if (level === null) return
    const [normal, alt] = roots(fx, tun, base, level, null, off)
    fx.tinted(normal, stand(hide[0]), fx.copyPrefix(`x${i}`, false))
    fx.tinted(alt, stand(hide[1]), fx.copyPrefix(`x${i}`, true))
  })
  fires.forEach(([f, t, e, cl], i) => trails.alwaysOn(fx, f, t, `x${i}`, e ?? null, cl ?? null))
  more(fx)
  return cacheSize(fx.used()) - nfxtool.CACHE_SIZE
}

export function planExtra(p: TintPlan, more = 0): number {
  return more ? cacheSize(p.used + more) - nfxtool.CACHE_SIZE : p.extra
}

export function tintLevel(plans: Record<string, TintPlan>, level: string, more = 0, hide: Hidden = [false, false], limit = TINT_ALL_LIMIT): string {
  const fits = (l: string) => planExtra(plans[planKey(l, hide)], more) <= limit
  if (level !== 'all' || !plans[planKey('all', hide)] || fits('all')) return level
  return plans[planKey(SET_LEVEL, hide)] && fits(SET_LEVEL) ? SET_LEVEL : 'power'
}

// What a full tint that doesn't fit keeps at its fallback level.
export function fallback(level: string, set: effectsets.EffectSet | null, base: string): string {
  if (!set) return 'its idle and power-up effects are tinted'
  const rest = `${base}'s other effects take the set's color (${set.color})`
  return level === SET_LEVEL ? `${rest} instead of the tint` : `only ${set.effect1Label} and the power-mode glow are tinted, and ${rest}`
}

export function copyPrefix(internal: string, alt: boolean, rules: EffectRules = GAMECUBE): string {
  return effectPrefix(internal, rules) + (alt ? 'a' : 'f')
}

export function hexRgb(color: string): [number, number, number] {
  const c = color.replace(/^#+/, '')
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)]
}

// The opacity of #RRGGBBAA, 0-255 (255 when there is no AA).
export function hexAlpha(color: string): number {
  const c = color.replace(/^#+/, '')
  return c.length >= 8 ? parseInt(c.slice(6, 8), 16) : 255
}

export function tint(rgb: number[], target: number[]): [number, number, number] {
  const [, l] = rgbToHls(...(rgb.map((c) => Math.max(0.0, Math.min(255.0, c)) / 255.0) as [number, number, number]))
  const [th, , ts] = rgbToHls(...(target.map((c) => c / 255.0) as [number, number, number]))
  return hlsToRgb(th, l, ts).map((c) => 255.0 * c) as [number, number, number]
}

export const num = (x: number) => formatG(x).replace(/\.0$/, '')

// The game's orange fire sprite, and its mean color over the grey sprite's (82,48,19 over 50,50,50).
export const FIRE_SPRITE = 'GE_PAR_FireSprite_04'
const FIRE_COLOR = [82 / 50, 48 / 50, 19 / 50]

const draws = (sprite: string) => (line: string): boolean => {
  const t = nfxtool.tokens(line)
  return t.length >= 2 && t[0].toLowerCase() === 'material' && t[1].toLowerCase() === sprite.toLowerCase()
}
const isFire = draws(FIRE_SPRITE)

function onGrey(body: string[]): string[] {
  const fold = (rgb: number[]) => rgb.map((c, i) => Math.min(255, roundHalfEven(c * FIRE_COLOR[i])))
  const keys = new Set<string>()
  const out = body.map((line) => {
    const t = nfxtool.tokens(line)
    const key = t.length ? t[0].toLowerCase() : ''
    keys.add(key)
    if (isFire(line)) return `material ${flames.GREY_SPRITE}`
    if (COLOR_KEYS.includes(key) && t.length >= 2) {
      const vals = nfxtool.scanFloats(t[1], 4)
      if (vals.length === 4) return `${t[0]} (${num(vals[0])},${fold(vals.slice(1)).join(',')})`
    } else if (HEX_KEYS.includes(key) && t.length >= 2) {
      const v = nfxtool.scanHex(t[1])
      if (v) {
        const [r, g, b] = fold([(v >>> 16) & 255, (v >>> 8) & 255, v & 255])
        return `${t[0]} 0x${((v >>> 24) * 0x1000000 + r * 0x10000 + g * 0x100 + b).toString(16).padStart(8, '0')}`
      }
    }
    return line
  })
  for (const [col, hex] of [['startcol', 'startcolor'], ['endcol', 'endcolor']]) {
    if (!keys.has(col) && !keys.has(hex)) out.push(`${col} (255,${fold([255, 255, 255]).join(',')})`)
  }
  return out
}

export function recolor(type: number, body: string[], color: string): string[] {
  if (body.some(isFire)) body = onGrey(body)
  const alpha = hexAlpha(color), opacity = alpha / 255
  const dim = body.some(draws(flames.GREY_SPRITE)) ? opacity : 1
  const target = hexRgb(color)
  let colored = false
  const out = body.map((line) => {
    const t = nfxtool.tokens(line)
    const key = t.length ? t[0].toLowerCase() : ''
    if (COLOR_KEYS.includes(key) && t.length >= 2) {
      const vals = nfxtool.scanFloats(t[1], 4)
      if (vals.length === 4) {
        const [r, g, bl] = tint(vals.slice(1), target).map((c) => c * dim)
        colored = true
        return `${t[0]} (${num(vals[0] * opacity)},${roundHalfEven(r)},${roundHalfEven(g)},${roundHalfEven(bl)})`
      }
    } else if (HEX_KEYS.includes(key) && t.length >= 2) {
      const v = nfxtool.scanHex(t[1])
      if (v) {
        const [r, g, bl] = tint([(v >>> 16) & 255, (v >>> 8) & 255, v & 255], target).map((c) => c * dim)
        const out = roundHalfEven((v >>> 24) * opacity) * 0x1000000 + roundHalfEven(r) * 0x10000 + roundHalfEven(g) * 0x100 + roundHalfEven(bl)
        colored = true
        return `${t[0]} 0x${out.toString(16).padStart(8, '0')}`
      }
    }
    return line
  })
  if (!colored && PARTICLES.includes(nfxtool.TYPES[type])) out.push(`endcol (${alpha},${target.map((c) => roundHalfEven(c * dim)).join(',')})`)
  return out
}

// Every color set to color, its AA scaling the alpha as a tint's does.
export function paint(_type: number, body: string[], color: string): string[] {
  const [r, g, b] = hexRgb(color), opacity = hexAlpha(color) / 255
  return body.map((line) => {
    const t = nfxtool.tokens(line)
    const key = t.length ? t[0].toLowerCase() : ''
    if (COLOR_KEYS.includes(key) && t.length >= 2) {
      const vals = nfxtool.scanFloats(t[1], 4)
      if (vals.length === 4) return `${t[0]} (${num(vals[0] * opacity)},${r},${g},${b})`
    } else if (HEX_KEYS.includes(key) && t.length >= 2) {
      const v = nfxtool.scanHex(t[1])
      if (v) return `${t[0]} 0x${(roundHalfEven((v >>> 24) * opacity) * 0x1000000 + r * 0x10000 + g * 0x100 + b).toString(16).padStart(8, '0')}`
    }
    return line
  })
}

export function spawnedBy(b: nfxtool.Block): string[] {
  return b.lines.slice(1).map(nfxtool.tokens).filter((t) => t.length >= 2 && t[0].toLowerCase() === SPAWNS).map((t) => t[1].toLowerCase())
}

function hasColor(b: nfxtool.Block): boolean {
  return b.lines.slice(1).some((line) => {
    const t = nfxtool.tokens(line)
    if (t.length < 2) return false
    const key = t[0].toLowerCase()
    return (COLOR_KEYS.includes(key) && nfxtool.scanFloats(t[1], 4).length === 4) || (HEX_KEYS.includes(key) && Boolean(nfxtool.scanHex(t[1])))
  })
}

export class Effects {
  items: nfxtool.Item[]
  by = new Map<string, nfxtool.Block>()
  paints = new Map<string, string>()

  rules: EffectRules

  constructor(data: Uint8Array, rules: EffectRules = GAMECUBE) {
    this.rules = rules
    this.items = nfxtool.readNfx(data)
    for (const b of nfxtool.blocks(this.items)) if (!this.by.has(b.name.toLowerCase())) this.by.set(b.name.toLowerCase(), b)
  }

  // Shares blocks with this one: blocks are only ever added, never edited.
  clone(): Effects {
    const fx = Object.create(Effects.prototype) as Effects
    fx.rules = this.rules
    fx.items = [...this.items]
    fx.by = new Map(this.by)
    fx.paints = new Map(this.paints)
    return fx
  }

  prefix(internal: string): string {
    return effectPrefix(internal, this.rules)
  }

  copyPrefix(internal: string, alt: boolean): string {
    return copyPrefix(internal, alt, this.rules)
  }

  has(name: string | null | undefined): boolean {
    return Boolean(name) && this.by.has(name!.toLowerCase())
  }

  tree(roots: (string | null)[]): nfxtool.Block[] {
    const out: nfxtool.Block[] = []
    const todo = roots.filter((r) => this.has(r)) as string[]
    const seen = new Set<string>()
    while (todo.length) {
      const name = todo.shift()!
      if (seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      const block = this.by.get(name.toLowerCase())!
      out.push(block)
      for (const line of block.lines.slice(1)) {
        const t = nfxtool.tokens(line)
        if (t.length >= 2 && REFERENCES.includes(t[0].toLowerCase()) && this.has(t[1])) todo.push(t[1])
      }
    }
    return out
  }

  // The blocks of tree(roots) a tint changes.
  changed(roots: (string | null)[], spawned: Map<string, string> = new Map()): nfxtool.Block[] {
    const blocks = this.tree(roots)
    const low = (b: nfxtool.Block) => b.name.toLowerCase()
    const refs = (b: nfxtool.Block) => b.lines.slice(1).map(nfxtool.tokens)
      .filter((t) => t.length >= 2 && REFERENCES.includes(t[0].toLowerCase())).map((t) => t[1].toLowerCase())
    const out = new Set(blocks.filter((b) => PARTICLES.includes(nfxtool.TYPES[b.type]) || hasColor(b) || spawnedBy(b).some((n) => spawned.has(n))).map(low))
    for (let grew = true; grew;) {
      grew = false
      for (const b of blocks) {
        if (!out.has(low(b)) && refs(b).some((r) => out.has(r))) {
          out.add(low(b))
          grew = true
        }
      }
    }
    return blocks.filter((b) => out.has(low(b)))
  }

  drawsFire(roots: (string | null)[]): boolean {
    return this.changed(roots).some((b) => b.lines.some(isFire))
  }

  // A grab line: a constraint drawn between the two fighters (ddNeckAtt, spidSupAttL).
  isLine(name: string): boolean {
    return this.tree([name]).some((b) => nfxtool.TYPES[b.type] === 'constraint')
  }

  // Whether the effect only draws on the eye markers (Iron Man's irnManFX), so glowing eyes replace it.
  eyesOnly(name: string | null): boolean {
    const blocks = this.tree([name])
    return blocks.length > 0 && blocks.every((b) => nfxtool.TYPES[b.type] === 'billboard' &&
      b.lines.slice(1).map(nfxtool.tokens).some((t) => t.length >= 2 && t[0].toLowerCase() === 'markertype' && Number(t[1]) === 20))
  }

  // Each constraint in the effect's tree, null when unset.
  lines(name: string | null): { start: [number, number] | null; end: [number, number] | null }[] {
    return this.tree([name]).filter((b) => nfxtool.TYPES[b.type] === 'constraint').map((b) => {
      const kv = new Map(b.lines.slice(1).map(nfxtool.tokens).filter((t) => t.length >= 2).map((t) => [t[0].toLowerCase(), Number(t[1])]))
      const at = (kind: string, index: string): [number, number] | null => (kv.has(kind) ? [kv.get(kind)!, kv.get(index) ?? 0] : null)
      return { start: at('markertype', 'marker_index'), end: at('endmarker', 'endmarker_id') }
    })
  }

  painted(name: string, color: string, prefix: string): string {
    const key = `${name.toLowerCase()} ${color.toLowerCase()}`
    if (!this.paints.has(key)) this.paints.set(key, this.tinted([name], color, prefix, paint).get(name.toLowerCase()) ?? name)
    return this.paints.get(key)!
  }

  used(): number {
    return nfxtool.cacheUse(this.items)[1]
  }

  free(): number {
    return this.rules.effectCacheMax - this.used()
  }

  // The first name prefix + a base-36 counter (from k) that no block has and taken does not hold.
  fresh(prefix: string, taken: Set<string> = new Set(), k = 0): [string, number] {
    for (;;) {
      const next = `${prefix}${k.toString(36)}`
      k++
      if (!this.has(next) && !taken.has(next.toLowerCase())) {
        if (next.length > 31) throw new LabError(`effect name ${next} is too long`)
        return [next, k]
      }
    }
  }

  same(type: number, body: string[]): string | null {
    const want = body.join('\n')
    for (const b of nfxtool.blocks(this.items)) {
      if (b.type === type && b.ended && b.lines.length === body.length + 2 && b.lines.slice(1, -1).join('\n') === want) return b.name
    }
    return null
  }

  append(copies: nfxtool.Block[]) {
    const items = this.items
    const at = items.length && items[items.length - 1] === '' ? items.length - 1 : items.length
    items.splice(at, 0, ...copies)
    for (const c of copies) if (!this.by.has(c.name.toLowerCase())) this.by.set(c.name.toLowerCase(), c)
  }

  // spawned: template names a copy's spawner blocks launch instead (lowercase old to new).
  tinted(roots: (string | null)[], color: string, prefix: string, how = recolor, spawned: Map<string, string> = new Map()): Map<string, string> {
    if (how === recolor && hexAlpha(color) === 0) return this.hide(roots, prefix, spawned)
    return this.copied(this.changed(roots, spawned), prefix, new Map(), (type, body) => how(type, body, color), spawned)
  }

  hide(roots: (string | null)[], prefix: string, spawned: Map<string, string> = new Map()): Map<string, string> {
    const blocks = this.changed(roots, spawned)
    const low = (b: nfxtool.Block) => b.name.toLowerCase()
    const refs = (b: nfxtool.Block) => b.lines.slice(1).map(nfxtool.tokens)
      .filter((t) => t.length >= 2 && REFERENCES.includes(t[0].toLowerCase()) && this.has(t[1])).map((t) => t[1].toLowerCase())
    const drawn = new Set(blocks.filter((b) => b.type !== CONTROLLER && !ACTIONS.includes(nfxtool.TYPES[b.type])).map(low))
    for (let grew = true; grew;) {
      grew = false
      for (const b of blocks) {
        if (b.type === CONTROLLER && !drawn.has(low(b)) && refs(b).every((r) => drawn.has(r))) {
          drawn.add(low(b))
          grew = true
        }
      }
    }
    if (!drawn.size) return this.copied(blocks, prefix, new Map(), (_type, body) => body, spawned)
    const [none] = this.fresh(prefix)
    this.append([new nfxtool.Block(CONTROLLER, none, [`controller ${none}`, 'end'], true)])
    const names = new Map(blocks.filter((b) => drawn.has(low(b))).map((b) => [low(b), none]))
    return this.copied(blocks.filter((b) => !drawn.has(low(b))), prefix, names, (_type, body) => body, spawned)
  }

  // Unlike hide, also removes blocks without a color
  silence(roots: string[], prefix: string): Map<string, string> {
    const low = (n: string) => n.toLowerCase()
    const holds = (b: nfxtool.Block) => b.type === CONTROLLER || b.type === SPAWNER
    const refs = (b: nfxtool.Block) => b.lines.slice(1).map(nfxtool.tokens)
      .filter((t) => t.length >= 2 && REFERENCES.includes(t[0].toLowerCase()) && this.has(t[1])).map((t) => low(t[1]))
    const quiet = new Map<string, boolean>()
    const visit = (name: string): boolean => {
      if (!quiet.has(name)) {
        const b = this.by.get(name)!
        quiet.set(name, true)
        const inside = holds(b) ? refs(b).map(visit) : []
        quiet.set(name, (!UNSEEN.includes(nfxtool.TYPES[b.type]) || isMark(b)) && !spawnedBy(b).length && inside.every(Boolean))
      }
      return quiet.get(name)!
    }
    const own = roots.filter((r) => this.has(r)).map(low)
    own.forEach(visit)
    if (!own.length) return new Map()
    const [none] = this.fresh(prefix)
    this.append([new nfxtool.Block(CONTROLLER, none, [`controller ${none}`, 'end'], true)])
    const names = new Map([...quiet].filter(([, q]) => q).map(([n]) => [n, none]))
    const mixed = [...quiet].filter(([n, q]) => !q && holds(this.by.get(n)!)).map(([n]) => this.by.get(n)!)
    return this.copied(mixed, prefix, names, (_type, body) => body)
  }

  // A copy of one effect whose references follow names (lowercase old to new).
  relinked(name: string, prefix: string, names: Map<string, string>): string {
    const key = name.toLowerCase()
    return this.copied([this.by.get(key)!], prefix, new Map(names), (_type, body) => body).get(key)!
  }

  // Copies blocks under fresh names, their references following names.
  private copied(blocks: nfxtool.Block[], prefix: string, names: Map<string, string>, how: (type: number, body: string[]) => string[], spawned: Map<string, string> = new Map()): Map<string, string> {
    const taken = new Set([...names.values()].map((n) => n.toLowerCase()))
    let k = 0, next: string
    for (const b of blocks) {
      ;[next, k] = this.fresh(prefix, taken, k)
      taken.add(next.toLowerCase())
      names.set(b.name.toLowerCase(), next)
    }
    const copies: nfxtool.Block[] = []
    for (const b of blocks) {
      const body = b.lines.slice(1, b.lines.length - (b.ended ? 1 : 0)).map((line) => {
        const t = nfxtool.tokens(line)
        const key = t.length ? t[0].toLowerCase() : ''
        if (key === SPAWNS && t.length >= 2 && spawned.has(t[1].toLowerCase())) return `${t[0]} ${spawned.get(t[1].toLowerCase())}`
        return REFERENCES.includes(key) && t.length >= 2 && names.has(t[1].toLowerCase()) ? `${t[0]} ${names.get(t[1].toLowerCase())}` : line
      })
      const name = names.get(b.name.toLowerCase())!
      copies.push(new nfxtool.Block(b.type, name, [`${nfxtool.TYPES[b.type]} ${name}`, ...how(b.type, body), 'end'], true))
    }
    this.append(copies)
    return names
  }

  build(): Uint8Array {
    const [problems] = nfxtool.problems(this.items, this.rules.effectCacheMax)
    const bad = problems.filter((p) => p.includes('cache:') || p.includes('records'))
    if (bad.length) throw new LabError(`the effect file would be over its limits: ${bad.join('; ')}`)
    return nfxtool.buildNfx(this.items)
  }
}