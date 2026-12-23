// Projectile swap (manifest `projectile`): use a tinted copy of another base's projectile, and change the spawn location.
// Field slots 0-4 are costume 1's, the rest are costume 2's.
import { latin1 } from '../bytes'
import { LabError } from '../errors'
import * as R from '../game/roster'
import type { GameSource } from '../game/source'
import * as nfxtool from '../mnroi/nfxtool'
import * as ngmtool from '../mnroi/ngmtool'
import * as nottool from '../mnroi/nottool'
import { Skeleton } from '../model/skeleton'
import { PROJECTILE_LEAD, type Projectile } from '../package/imperfect'
import { type Effects, hexAlpha, recolor, spawnedBy } from './effects'
import { attachment, GREY_BUNDLE } from './flames'
import * as gun from './gun'
import { FIELDS, filled, LAUNCH_INDEX, SPAWN_KIND } from './projectiles'
import * as shaders from './shaders'
import * as templates from './templates'
import * as tuning from './tuning'

export interface Donor {
  label: string
  template: string
  bytes: number
  right?: string // the shot whose beam ends on the right hand
}

// The gun's bullet and tracer (gun.ts), on Elektra's star template
export const GUN = 'gun'

// From the costume whose sprites tint best: Iron Man's, Heatwave's and Human Torch's costume 2 draw black-and-white or grey ones.
export const DONORS: Record<string, Donor> = {
  thing: { label: "Thing's shock wave", template: 'proj_thingShockForce', bytes: 160 },
  elektra: { label: "Elektra's throwing star", template: 'proj_elektraThrowStar', bytes: 320 },
  johnnyohm: { label: "Johnny Ohm's lightning bolt", template: 'proj_jOhmRangeAttL', bytes: 1200, right: 'proj_jOhmRangeAttR' },
  spiderman: { label: "Spider-Man's web ball", template: 'proj_spidMnWebBall', bytes: 420 },
  storm: { label: "Storm's lightning", template: 'proj_strmLightning', bytes: 980 },
  venom: { label: "Venom's web ball", template: 'proj_venomWebBall', bytes: 560 },
  heatwave: { label: "Heatwave's heat blast", template: 'proj_altheatwRangeAtt', bytes: 1240 },
  humantorch: { label: "Human Torch's fireball", template: 'proj_althtFireball', bytes: 1150 },
  ironman: { label: "Iron Man's repulsor", template: 'proj_altIronManRepulsor', bytes: 780 },
  megalith: { label: "Megalith's plasma bomb", template: 'proj_megArmShot', bytes: 720 },
  magneto: { label: "Magneto's magnetic blast", template: 'proj_magProjectile', bytes: 1080 },
  biohazard: { label: "Biohazard's slime blob", template: 'proj_bioHazBlob', bytes: 1450 },
  defcon: { label: "DefCon's mine trail", template: 'proj_dc1RangeAtt', bytes: 1840 },
  roekel: { label: "Van Roekel's plasma bomb", template: 'proj_vrLghtRepulsor', bytes: 500 },
  gun: { label: 'Gun bullet (custom)', template: 'proj_elektraThrowStar', bytes: 260 },
}

// Donors whose shot draws a model of its own (Elektra's star, the plasma bomb), copied into the bundle.
export const MODELED = ['elektra', 'megalith', 'roekel']

const P_SOUND = 0x70, P_DAMAGE = 0x4b
const GLOBAL = 'global'

export interface Shot {
  donor: R.BaseCharacter
  label: string
  fields: number[]
  values: string[]
  templates: nottool.Template[]
  borrow: [string, string][][]
  models: ngmtool.Model[][]
  given: boolean
  ends: EndMarker[]
}

// nfx endmarker/endmarker_id, placed as on the donor's model
export interface EndMarker {
  kind: number
  index: number
  role: string
  mat: number[]
}

function endsOf(fx: Effects, roots: string[]): [number, number][] {
  const out = new Map<string, [number, number]>()
  for (const b of fx.tree(roots)) {
    const t = b.lines.slice(1).map(nfxtool.tokens)
    const kind = t.find((x) => x[0]?.toLowerCase() === 'endmarker')
    if (!kind) continue
    const id = t.find((x) => x[0]?.toLowerCase() === 'endmarker_id')
    const pair: [number, number] = [Number(kind[1]), id ? Number(id[1]) : 0]
    out.set(pair.join(), pair)
  }
  return [...out.values()]
}

const textureNames = (src: GameSource, bundle: string) =>
  new Set(latin1(src.entry(`Bundles/${bundle}.ngt`)).split(/\s+/).filter(Boolean).map((n) => n.toLowerCase()))

const keyed = (fx: Effects, roots: string[], key: string): string[] =>
  [...new Set(fx.tree(roots).flatMap((b) => b.lines.slice(1).map(nfxtool.tokens).filter((t) => t.length >= 2 && t[0].toLowerCase() === key).map((t) => t[1])))]

const effectRoots = (fx: Effects, ts: nottool.Template[]): string[] => ts.flatMap((t) => {
  const s = R.text(t.get(R.P_EFFECT1))
  return s && fx.has(s) ? [s] : []
})

function spawnedOf(T: R.Templates, fx: Effects, template: string): string[] {
  const out: string[] = []
  for (let grew = true; grew;) {
    grew = false
    for (const b of fx.tree(effectRoots(fx, templates.chains(T, [template, ...out])))) {
      for (const n of spawnedBy(b)) {
        if (T.has(n) && n !== template.toLowerCase() && !out.includes(n)) {
          out.push(n)
          grew = true
        }
      }
    }
  }
  return out.map((n) => T.get(n).name)
}

const rightSide = (p: Donated) => p.from === 'bone' && p.bone.startsWith('R.')

export function templateOf(p: Donated): string {
  const d = DONORS[p.base]
  return d.right && rightSide(p) ? d.right : d.template
}

export function ownSound(T: R.Templates, p: Donated): Uint8Array | null {
  if (p.base === GUN) return null
  const t = templateOf(p)
  return T.has(t) ? T.get(t).get(P_SOUND) ?? null : null
}

export const labelOf = (p: Donated): string => (DONORS[p.base].right && rightSide(p) ? `${DONORS[p.base].label} (right-hand)` : DONORS[p.base].label)

const modelName = (n: string) => n.toLowerCase().replace(/\.nod$/, '')

export type Donated = Pick<Projectile, 'base' | 'color' | 'alt_color' | 'from' | 'bone'>

export interface Copies {
  donor: R.BaseCharacter
  label: string
  names: [string, string] // the shot's template per costume
  templates: nottool.Template[]
  borrow: [string, string][][]
  models: ngmtool.Model[][]
  ends: EndMarker[]
}

// newName: templates.namer's, shared with the aura tint's copies.
export function build(src: GameSource, base: R.BaseCharacter, fx: Effects, p: Projectile, internal: string, newName: (old: string) => string): Shot {
  if (!DONORS[p.base]) throw new LabError(`there is no projectile ${p.base} to swap in`)
  const tun = new tuning.Tuning(src, base)
  const has = filled(tun)
  const given = !has.some(Boolean)
  // any pick a copied move carries launches the shot
  const fields = given ? FIELDS : FIELDS.filter((_, i) => has[i])
  const soundOf = (costume: number) => {
    const replaced = String(tun.value(fields[0], costume ? tuning.SLOTS - 1 : 0))
    return base.t.has(replaced) ? base.t.get(replaced).get(P_SOUND) : null
  }
  const out = copies(src, base, fx, p, internal, newName, soundOf)
  const values = Array.from({ length: tuning.SLOTS }, (_, s) => out.names[s === tuning.SLOTS - 1 ? 1 : 0])
  return { donor: out.donor, label: out.label, fields, values, templates: out.templates, borrow: out.borrow, models: out.models, given, ends: out.ends }
}

// The donor's shot, tinted per costume color; damage, when given, is its hit.
export function copies(src: GameSource, base: R.BaseCharacter, fx: Effects, p: Donated, internal: string, newName: (old: string) => string,
  soundOf: (costume: number) => Uint8Array | null, damage?: number): Copies {
  if (p.base === GUN) return gunCopies(src, base, fx, p, internal, newName, soundOf, damage)
  const donorInfo = DONORS[p.base]
  if (!donorInfo) throw new LabError(`there is no projectile ${p.base} to copy`)
  const T = base.t
  const template = templateOf(p)
  if (!T.has(template)) throw new LabError(`Global.not has no ${template}`)
  const spawned = spawnedOf(T, fx, template)
  const own = templates.chain(T, template).map((t) => t.name.toLowerCase())
  const all = templates.chains(T, [template, ...spawned])
  const roots = effectRoots(fx, all)
  const prefix = `${fx.prefix(internal)}pj`
  const out: nottool.Template[] = []
  const made = new Map<string, string>()
  const copiesOf = new Map<string, nottool.Template[]>()
  const names = [0, 1].map((costume) => {
    const color = costume ? p.alt_color : p.color
    const sound = soundOf(costume)
    const key = `${color.toLowerCase()} ${sound ? [...sound].join(',') : ''}`
    if (!made.has(key)) {
      const renamed = new Map(all.map((t) => [t.name.toLowerCase(), newName(t.name)]))
      const map = fx.tinted(roots, color, prefix, recolor, new Map(spawned.map((n) => [n.toLowerCase(), renamed.get(n.toLowerCase())!])))
      const r = templates.retarget(T, template, map, (old) => renamed.get(old.toLowerCase())!, spawned)
      if (!r) throw new LabError(`${donorInfo.label} has no effects to tint`)
      const [name, copies] = r
      const shot = copies.find((t) => t.name.toLowerCase() === name.toLowerCase())!
      if (sound) shot.set(P_SOUND, sound.slice())
      else shot.props = shot.props.filter(([pid]) => pid !== P_SOUND)
      if (damage !== undefined) shot.set(P_DAMAGE, nottool.vInt(Math.round(damage)))
      const ownCopies = new Set(own.map((n) => renamed.get(n)!.toLowerCase()))
      for (const t of copies) if (!ownCopies.has(t.name.toLowerCase())) t.props = t.props.filter(([pid]) => pid !== P_SOUND)
      if (!hexAlpha(color)) for (const t of copies) t.props = t.props.filter(([pid]) => pid !== R.P_MODEL)
      out.push(...copies)
      made.set(key, name)
      copiesOf.set(name, copies)
    }
    return made.get(key)!
  })
  const donor = new R.BaseCharacter(src, p.base, T)
  const global = textureNames(src, GLOBAL)
  const defs = shaders.blocks(src.entry('Materials/Shaders/definitions.nsa'))
  const nsa = shaders.blocks(src.entry('Materials/Shaders/shaders.nsa'))
  const models = [false, true].map((alt) => {
    const copies = copiesOf.get(names[alt ? 1 : 0])!
    const wanted = new Set([...copies.flatMap((t) => R.text(t.get(R.P_MODEL)) ?? []), ...keyed(fx, effectRoots(fx, copies), 'model')].map(modelName))
    const have = new Set(ngmtool.read(base.bundleFiles(alt)[0])[1].map((m) => modelName(m.name)))
    const from = ngmtool.read(donor.bundleFiles(alt)[0])[1]
    return [...wanted].filter((n) => !have.has(n)).map((n) => {
      const m = from.find((x) => modelName(x.name) === n)
      if (!m) throw new LabError(`${donorInfo.label} draws the model ${n}, which ${donor.label}'s bundle does not have`)
      return m
    })
  })
  const borrow = [false, true].map((alt): [string, string][] => {
    const copies = copiesOf.get(names[alt ? 1 : 0])!
    const ownTextures = textureNames(src, alt ? base.altBundle : base.bundle)
    const drawn = keyed(fx, effectRoots(fx, copies), 'material').map((m) => shaders.firstWord(defs.get(m.toLowerCase())?.get('texture')) || m)
    const parts = models[alt ? 1 : 0].flatMap((m) => m.parts).flatMap((part) => ['texture', 'texture2', 'envmap'].map((k) => shaders.firstWord(nsa.get(part.toLowerCase())?.get(k))).filter(Boolean))
    const needed = [...new Map([...drawn, ...parts].map((t) => [t.toLowerCase(), t])).values()]
    return needed.filter((m) => !global.has(m.toLowerCase()) && !ownTextures.has(m.toLowerCase())).map((m) => {
      const from = [alt ? donor.altBundle : donor.bundle, donor.bundle, donor.altBundle, GREY_BUNDLE].find((b) => textureNames(src, b).has(m.toLowerCase()))
      if (!from) throw new LabError(`${donorInfo.label} draws ${m}, which no bundle the character can borrow from has`)
      return [from, m]
    })
  })
  const donorModel = ngmtool.read(donor.bundleFiles()[0])[1][0]
  const donorSk = new Skeleton(donorModel, donor.body)
  const ends = endsOf(fx, effectRoots(fx, out)).flatMap(([kind, index]): EndMarker[] => {
    const a = donorModel.attachments.find(([, k, i]) => k === kind && i === index)
    const role = a && donorSk.nodes[a[0]]?.role
    return a && role ? [{ kind, index, role, mat: [...a[3]] }] : []
  })
  return { donor, label: labelOf(p), names: [names[0], names[1]], templates: out, borrow, models, ends }
}

// The gun's bullet, its tracer recolored per costume
function gunCopies(src: GameSource, base: R.BaseCharacter, fx: Effects, p: Donated, internal: string, newName: (old: string) => string,
  soundOf: (costume: number) => Uint8Array | null, damage = gun.DEFAULT_DAMAGE): Copies {
  const out: nottool.Template[] = []
  const made = new Map<string, string>()
  const names = [0, 1].map((costume) => {
    const color = costume ? p.alt_color : p.color
    const sound = soundOf(costume)
    const key = `${color.toLowerCase()} ${sound ? [...sound].join(',') : ''}`
    if (!made.has(key)) {
      const effect = hexAlpha(color) ? gun.tracer(fx, internal, (type, body) => recolor(type, body, color)) : null
      const t = gun.bullet(base.t, internal, damage, effect ?? '', newName(gun.TEMPLATE))
      if (!effect) t.props = t.props.filter(([pid]) => pid !== R.P_EFFECT1)
      if (sound) t.set(P_SOUND, sound.slice())
      out.push(t)
      made.set(key, t.name)
    }
    return made.get(key)!
  })
  return { donor: new R.BaseCharacter(src, gun.DONOR, base.t), label: DONORS[GUN].label, names: [names[0], names[1]], templates: out, borrow: [[], []], models: [[], []], ends: [] }
}

export function endMarkers(render: ngmtool.Model, sk: Skeleton, shot: Pick<Shot, 'ends'>): [EndMarker[], string[]] {
  const placed: EndMarker[] = [], missing: string[] = []
  for (const e of shot.ends) {
    if (render.attachments.some(([, k, i]) => k === e.kind && i === e.index)) continue
    const node = sk.node(e.role)
    if (node === undefined) {
      missing.push(e.role)
      continue
    }
    render.attachments.push([node, e.kind, e.index, e.mat])
    placed.push(e)
  }
  return [placed, missing]
}

// How far ahead of the eyes the head's spot is put to hide the shot's first-frame tail (PROJECTILE_LEAD).
export const lead = (p: Projectile): number => PROJECTILE_LEAD[p.base] ?? 0

function boneOf(sk: Skeleton, p: Projectile): number {
  const node = sk.node(p.bone)
  if (node === undefined) throw new LabError(`the base has no ${p.bone} bone to launch projectiles from`)
  return node
}

export function marker(render: ngmtool.Model, sk: Skeleton, p: Projectile) {
  render.attachments = [...render.attachments.filter(([, kind, index]) => !(kind === SPAWN_KIND && index === LAUNCH_INDEX)), attachment(boneOf(sk, p), SPAWN_KIND, LAUNCH_INDEX, p.position)]
}

export function launchPoint(sk: Skeleton, p: Projectile): [[number, number, number], [number, number, number]] {
  const at = sk.nodes[boneOf(sk, p)].pos
  return [[...at], [0, 1, 2].map((i) => at[i] + p.position[i]) as [number, number, number]]
}

// The effect cache a projectile swap takes: one copy, or one per costume when their colors differ.
export function bytes(p: Projectile): number {
  return p.on ? copyBytes(p) : 0
}

export const copyBytes = (p: Pick<Donated, 'base' | 'color' | 'alt_color'>): number =>
  (DONORS[p.base]?.bytes ?? 0) * (p.color.toUpperCase() === p.alt_color.toUpperCase() ? 1 : 2)