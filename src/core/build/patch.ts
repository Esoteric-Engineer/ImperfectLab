// The actual character patcher.
// The builder works out every changed and added file as bytes, then patch() streams the new disc image.
import { readDsp } from '../audio/dspadpcm'
import { latin1 } from '../bytes'
import { LabError } from '../errors'
import { formatG } from '../format'
import { GC_DISC_SIZE, type Sink, writeIso } from '../game/disc'
import { planRepack, writeBig } from '../game/bigrepack'
import * as D from '../game/dol'
import * as R from '../game/roster'
import type { GameSource } from '../game/source'
import { hueShift } from '../image/filters'
import { damageImages, rgba } from '../preview'
import { resizeLanczos } from '../image/resample'
import { RgbaImage } from '../image/rgba'
import * as gshtool from '../mnroi/gshtool'
import * as gxtex from '../mnroi/gxtex'
import * as nfxtool from '../mnroi/nfxtool'
import * as nottool from '../mnroi/nottool'
import * as nvbtool from '../mnroi/nvbtool'
import type * as ngbtool from '../mnroi/ngbtool'
import * as ngmtool from '../mnroi/ngmtool'
import * as bundle from '../model/bundle'
import { Fit, type MaterialSlots, type Tri } from '../model/fit'
import { Model } from '../model/glb'
import { Skeleton } from '../model/skeleton'
import { airThrows, auraOff, auraSet, clothPanels, FLYERS, givesShot, glides, glintOf, GLINT_HANDS, shieldThrows, throwReturns, type Character, type GunSide, damageStages, gunOf, hasCutscenes, image as readImage, isOff, launchesBaton, longThrows, type Material, MAX_VOICE_SECONDS, noWallRunUp, POWER_AURA, problems, rangeGrabs, ricochets, type Placement, type Pose, voiceFile, WALL, wallDiveRange, type WallKey, type ZCostume, zTexture } from '../package/imperfect'
import * as auraparts from './auraparts'
import * as blood from './blood'
import * as cel from './cel'
import * as cutscenes from './cutscenes'
import * as damage from './damage'
import * as effects from './effects'
import * as effectsets from './effectsets'
import * as basemoves from './basemoves'
import * as cloth from './cloth'
import * as clothbody from './clothbody'
import * as eyes from './eyes'
import * as glint from './glint'
import * as flames from './flames'
import * as budget from './budget'
import * as flash from './flash'
import * as gun from './gun'
import * as grenade from './grenade'
import * as projectiles from './projectiles'
import * as props from './props'
import * as projectileswap from './projectileswap'
import * as ricochet from './ricochet'
import * as shield from './shield'
import * as shotmod from './shot'
import * as holster from './holster'
import { impersonationData } from './impersonate'
import * as laser from './laser'
import { animsOf, ClipFile, clipList } from './moveanim'
import * as moves from './moves'
import * as portraits from './portraits'
import * as reach from './reach'
import * as shaders from './shaders'
import * as sounds from './sounds'
import { type BuildTarget, GAMECUBE } from './target'
import * as templates from './templates'
import * as trails from './trails'
import * as tuning from './tuning'
import * as ui from './ui'

const LIFT_BITS: Record<string, [number, number]> = { light: [0, 0x30], medium: [0x10, 0x20], heavy: [0x20, 0] }
export const WIRE = 0x80
const WALL_BITS: Record<WallKey, number> = { wall_climb: 0x2, wall_run: 0x4000000 }
const HEALTH_REGEN_BIT = 0x400000
const RANGE_GRAB_BIT = 0x2000
export const CHAINED_DODGE_BIT = 0x20000 // fn_8008609C
const FLIGHT = 0x100001
const FLY_UNCARRIED = 0x1 // flight while carrying nothing (fn_800CBF20)
const LOW_ENERGY_STUN = 0x8000

export type Progress = (stage: string, done?: number, total?: number) => void

export class Result {
  dol: Uint8Array | null = null
  // the effect cache main.dol needs, when a tint or flames outgrow the game's
  cache: number | null = null
  sets = new Map<string, Uint8Array>()
  adds = new Map<string, Uint8Array>()
  notes: string[] = []
  gun: D.GunCharacter | null = null
  pull: D.PullCharacter | null = null
  props: D.PropsCharacter | null = null
  grenade: D.GrenadeCharacter | null = null
  shot: D.ShotCharacter | null = null
  laser: D.LaserCharacter | null = null
  shield: D.ShieldCharacter | null = null
  ricochet: D.ShieldCharacter | null = null
  blood: D.BloodCharacter | null = null
  guns: D.GunCharacter[] = []
  pulls: D.PullCharacter[] = []
  propsChars: D.PropsCharacter[] = []
  grenades: D.GrenadeCharacter[] = []
  shots: D.ShotCharacter[] = []
  lasers: D.LaserCharacter[] = []
  shields: D.ShieldCharacter[] = []
  ricochets: D.ShieldCharacter[] = []
  bloods: D.BloodCharacter[] = []
}

// a faded character's see-through twins (for the Xbox recomp, since it doesn't do transparency correctly)
export function ghostTwinned(c: Character, target: BuildTarget): boolean {
  const visible = c.zButton?.stealth?.visible ?? 1
  return target.ghostTwins && !c.zButton?.costume && visible > 0 && visible < 1
}

export function colorInt(color: string): number {
  return parseInt(color.replace(/^#+/, '').slice(0, 6), 16)
}

export function glowRgba(color: string): [number, number, number, number] {
  const c = color.replace(/^#+/, '')
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16), c.length === 8 ? parseInt(c.slice(6, 8), 16) : 110]
}

export class Builder {
  src: GameSource
  c: Character
  progress: Progress
  base: R.BaseCharacter
  r = new Result()
  texture2 = 'ge_charlight'
  bundleAdds = new Map<string, Uint8Array>()
  uiAdds = new Map<string, Uint8Array>()
  fit: Fit | null = null
  model: Model | null
  selectId = ui.NEW_ID
  tint: string | null = null
  greyTint: [boolean, boolean] = [false, false] // whether tinted effects draw the grey fire sprite
  eyesReplace = false // whether the glowing eyes replace the base's own always-on effect
  moveFx: moves.EffectPlan | null = null
  setKs = new Map<string, number>() // the event slot of each effect an effect set's animations start
  propCenter: [number, number, number] | null = null
  gunGeometry: gun.Geometry | null = null
  swapCenter: [number, number, number] | null = null
  gripCenter: [number, number, number] | null = null
  propCenters: [number, number, number][] = []
  shot: projectileswap.Shot | null = null
  shieldSparkle: string | null = null
  shieldBind: [number, number, number] | null = null
  grenadeBorrow: [string, string][] = []
  propShot: projectileswap.Copies | null = null
  propShotGeometry: gun.Geometry | null = null
  target: BuildTarget
  private star: ngmtool.Model | null = null
  private namer: ((old: string) => string) | null = null

  constructor(source: GameSource, character: Character, progress?: Progress, model?: Model, target: BuildTarget = GAMECUBE) {
    this.src = source
    this.c = character
    this.progress = progress ?? (() => {})
    this.base = new R.BaseCharacter(source, character.base)
    this.model = model ?? null
    this.target = target
  }

  private nfx(): effects.Effects {
    return new effects.Effects(this.src.entry('Misc/game.nfx'), this.target)
  }

  note(text: string) {
    this.r.notes.push(text)
  }

  checkNames() {
    const c = this.c, n = c.internalName.toLowerCase()
    const errors = problems(c).filter(([level]) => level === 'error').map(([, msg]) => msg)
    if (errors.length) throw new LabError(errors.join('; '))
    const t = new R.Templates(this.src.entry('Misc/Global.not'))
    for (const name of templates.templateNames(c.internalName)) {
      if (t.has(name)) throw new LabError(`the game already has a character template ${name}: pick another internal name`)
    }
    for (const costume of ['', '_alt']) {
      if (this.src.has(`Bundles/${n}${costume}.ngm`)) throw new LabError(`the game already has a model bundle ${n}${costume}: pick another internal name`)
    }
    if (this.src.has(`Misc/PLAYER_${c.internalName}.nvb`)) throw new LabError(`the game already has a tuning file for ${c.internalName}: pick another internal name`)
    if (ownMotions(c)) {
      for (const name of [`Motions/${moves.motionSetName(c.internalName)}`, ...moves.SLOTS.map((slot) => `Bundles/${n}${slot}.ngb`)]) {
        if (this.src.has(name)) throw new LabError(`the game already has ${name}: pick another internal name`)
      }
    }
    if (ownSounds(c) && this.src.has(sounds.bankPath(D.soundBankName(c.internalName)))) {
      throw new LabError(`the game already has a sound bank ${D.soundBankName(c.internalName)}: pick another internal name`)
    }
    const hud = gshtool.readGsh(this.src.entry('HUD/hudENG.1.gsh'))
    if (hud.records.has('plr_' + n) || hud.records.has('plr_alt' + n)) throw new LabError(`the game already has HUD portraits named plr_${n}: pick another internal name`)
  }

  build(): Result {
    this.checkNames()
    const c = this.c
    this.progress('Roster')
    this.r.dol = D.skinWait(D.bundleFit(D.patch(this.src.dol, c.internalName, c.displayName, c.stats.normal, c.stats.alt)))
    this.buildFiles()
    if (this.r.cache !== null) this.r.dol = D.growEffectCache(this.r.dol, this.r.cache)
    if (mirrors(c)) this.r.dol = D.mirrorSkip(this.r.dol)
    if (splitsCharge(c)) this.r.dol = D.chargeRate(this.r.dol)
    const launched = [this.r.shield, this.r.ricochet].filter((x) => x !== null)
    if (airThrows(c) || launched.length || throwReturns(c) || glides(c)) {
      this.r.dol = D.moveHooks(this.r.dol, airThrows(c) ? [airThrowCharacter(c)] : [], launched, throwReturns(c) ? [c.internalName] : [], glides(c))
    }
    if (throwsDamage(c)) this.r.dol = D.throwDamage(this.r.dol)
    if (ownSounds(c)) this.r.dol = D.soundBanks(this.r.dol, [c.internalName])
    if (c.zButton) this.r.dol = D.zActions(this.r.dol, zCharacters([c]))
    const health = healthCharacters([c])
    if (health.length) this.r.dol = D.health(this.r.dol, health)
    if (this.r.pull) this.r.dol = D.pull(this.r.dol, [this.r.pull])
    if (this.r.gun) this.r.dol = D.gun(this.r.dol, [this.r.gun])
    if (this.r.props) this.r.dol = D.props(this.r.dol, [this.r.props])
    if (this.r.grenade) this.r.dol = D.grenade(this.r.dol, [this.r.grenade])
    if (this.r.shot) this.r.dol = D.shot(this.r.dol, [this.r.shot])
    if (this.r.laser) this.r.dol = D.laser(this.r.dol, [this.r.laser])
    if (this.r.blood) this.r.dol = D.blood(this.r.dol, [this.r.blood])
    if (cel.hasAny(c)) this.r.dol = D.cel(this.r.dol)
    if (cloth.writesDepth(c)) this.r.dol = D.cloth(this.r.dol)
    const dives = wallDives([c])
    if (noWallRunUp(c) || dives.length) this.r.dol = D.walls(this.r.dol, noWallRunUp(c), dives)
    if (impersonates(c)) this.r.dol = D.impersonate(this.r.dol, impersonationData())
    return this.r
  }

  // Every file but main.dol.
  buildFiles(): Result {
    this.progress('Effects')
    const [effect1, power, projectiles, effect2] = this.effects()
    this.progress('Model')
    const materials = this.buildModel()
    this.progress('Templates, materials and tuning')
    const description = this.tuning(power)
    const motionSet = this.motions()
    this.templates(effect1, description, projectiles, motionSet, effect2)
    this.sounds()
    const set = effectsets.setOf(auraSet(this.c))
    const additive = [...(laserOf(this.c) ? laser.TEXTURES.map(([, n]) => n) : []), ...(set ? [set.texture.name] : [])]
    this.r.sets.set('Materials/Shaders/shaders.nsa', shaders.build(this.src.entry('Materials/Shaders/shaders.nsa'), materials, this.texture2, additive, cloth.twoSided(this.c.cloth, this.c.internalName)))
    this.progress('Select screen, portraits and HUD')
    this.ui()
    this.r.adds = new Map([...this.uiAdds, ...this.bundleAdds, ...this.r.adds])
    const sh = this.c.baseMoves.shield_throw
    if (sh) this.r.shield = shield.character(this.c.internalName, sh.return, this.shieldSparkle!, shieldBone(this.c), this.shieldBind!, this.c.size)
    const rico = this.c.baseMoves.ricochet
    if (rico) {
      const { throw_reach: far, air_throw_reach: air } = this.c.baseMoves
      const reach = far ?? new tuning.Tuning(this.src, this.base).num(tuning.AIM_RANGE)
      this.r.ricochet = ricochet.character(this.c.internalName, rico, reach, airThrows(this.c) ? (air ?? reach) : 0, this.shieldSparkle!, shieldBone(this.c), this.shieldBind!, this.c.size)
    }
    if (this.c.props.length) this.r.props = this.propsEntry()
    if (pulls(this.c)) this.r.pull = this.pullEntry()
    return this.r
  }

  pullEntry(): D.PullCharacter {
    const c = this.c, { limb, ids } = moves.pullArm(this.src, this.base, c.moveReach, c.moves)!
    const bone = reach.bonesOf(new Skeleton(ngmtool.read(this.base.bundleFiles()[0])[1][0], this.base.body))[limb]
    this.note(`reach: ${ids.map((id) => moves.MOVE_IDS.get(id)!.label).join(' and ')} stretch${ids.length > 1 ? '' : 'es'} the ${reach.LIMB_LABELS[limb]} out to the object and back with it`)
    return { internal: c.internalName, bone, hand: limb === 'left_arm' ? 2 : 1, ground: ids.includes('WirePull'), fly: ids.includes('WirePullFly'), stay: pullStay(c, limb, ids) }
  }

  // The props' entry in props.s's table; needs propCenters from the fitted model.
  propsEntry(): D.PropsCharacter {
    const c = this.c, base0 = ngmtool.read(this.base.bundleFiles()[0])[1][0]
    const rigged = gunOf(c) ? gun.rig(base0, this.base.body, gunSide(c), gunSwaps(c)) : base0
    const sk = new Skeleton(rigged, this.base.body)
    const plans = c.props.map((p, i) => propPlanOf(p, sk, this.base.label, this.propCenters[i]))
    plans.forEach((p, i) => {
      const far = holster.norm(holster.sub(p.center, sk.nodes[p.hand].pos))
      if (far > props.HAND_REACH) this.note(`warning: the prop on game bone ${p.bone} is ${formatG(Math.round(far * 100) / 100)} m from the ${c.props[i].hand} hand as modeled, so it floats away from the hand while held: model it in the hand that holds it`)
    })
    const model = c.size !== 1 ? bundle.scaleModel(rigged, c.size) : rigged
    const e = props.entry(c.internalName, model, plans.map((p) => props.sized(p, c.size)), D.motionStates(this.src.dol))
    for (const [i, p] of c.props.entries()) {
      const n = e.lines.filter((l) => l.prop === i).length
      this.note(`props: game bone ${p.bone} in the ${p.hand} hand for ${n} motion${n === 1 ? '' : 's'}, otherwise holstered on the ${p.anchor} bone`)
    }
    return e
  }

  // Elektra's star, used as a single-node base for the shield
  shieldStar(): ngmtool.Model {
    if (!this.star) {
      const elektra = new R.BaseCharacter(this.src, 'elektra', this.base.t)
      const star = ngmtool.read(elektra.bundleFiles(false)[0])[1].find((m) => m.name.toLowerCase() === 'elektra_shiruken.nod')
      if (!star) throw new LabError("Elektra's bundle has no Elektra_shiruken.nod to draw the shield on")
      this.star = star
    }
    return this.star
  }

  materialImages(model: Model): [Material, RgbaImage, RgbaImage][] {
    const c = this.c
    const out: [Material, RgbaImage, RgbaImage][] = []
    for (const m of c.materials) {
      if (!m.include) continue
      let im: RgbaImage
      if (m.texture) {
        im = readImage(c.files.get(m.texture)!)
      } else {
        const idx = m.gltfMaterial < model.materials.length ? model.materials[m.gltfMaterial].image : null
        if (idx === null) throw new LabError(`material ${m.name} has no texture in the GLB: give it a PNG`)
        im = model.image(idx)
      }
      let alt: RgbaImage
      if (m.alt === 'same') alt = im
      else if (m.alt.startsWith('hue:')) alt = hueShift(im, parseFloat(m.alt.slice(4)))
      else {
        const body = c.files.get(m.alt)
        if (!body) throw new LabError(`the costume 2 texture of ${m.name} is missing`)
        alt = readImage(body)
      }
      out.push([m, im, alt])
    }
    return out
  }

  // Each included material's texture while Z is held, as [name, image or null when it is the costume's own].
  zImages(imgs: [Material, RgbaImage, RgbaImage][], alt: boolean): [string, RgbaImage | null][] {
    const c = this.c, z = c.zButton!
    const costume: ZCostume = alt ? 'alt' : 'normal'
    return imgs.map(([m, im, imAlt]) => {
      const v = zTexture(z, costume, m.gltfMaterial)
      const name = c.internalName + (alt ? '_altz' : '_z') + m.suffix
      if (v === costume) return [name, null]
      if (v === 'normal') return [name, im]
      if (v === 'alt') return [name, imAlt]
      if (v.startsWith('hue:')) return [name, hueShift(im, parseFloat(v.slice(4)))]
      const body = c.files.get(v)
      if (!body) throw new LabError(`the Z costume texture of ${m.name} is missing`)
      return [name, readImage(body)]
    })
  }

  // Each damage stage's block of parts.
  stageImages(imgs: [Material, RgbaImage, RgbaImage][], alt: boolean, stages: [number, number][]): [string, RgbaImage | null, string][][] {
    const c = this.c
    const costume: ZCostume = alt ? 'alt' : 'normal'
    const drawn = imgs.map(([m]) => c.internalName + (alt ? '_alt' : '') + m.suffix)
    const resolved = imgs.map(([m, im, imAlt]) => damageImages(alt ? imAlt : im, m.damage[costume], c.damageStages, c.files))
    return stages.map(([k]) => imgs.map(([m], i): [string, RgbaImage | null, string] => {
      const name = c.internalName + (alt ? '_altd' : '_d') + (k + 1) + m.suffix
      if (m.damage[costume][k] === 'prev') return [name, null, drawn[i]]
      drawn[i] = name
      return [name, resolved[i][k], name]
    }))
  }

  buildModel(): shaders.ShaderMaterial[] {
    const c = this.c, base = this.base
    const model = this.model ?? new Model(c.glb!)
    const side = gunOf(c) ? gunSide(c) : null
    const baseModel = ngmtool.read(base.bundleFiles()[0])[1][0]
    const extraNodes = side ? gun.extraNode(baseModel, base.body, side, gunSwaps(c)) : []
    const sk = side ? new Skeleton(gun.rig(baseModel, base.body, side, gunSwaps(c)), base.body) : Skeleton.ofBase(base)
    const f = new Fit(model, sk, c.mapping, c.overrides, c.fit.scale, c.fit.torso_squash ?? true, c.fit.flip, c.fit.floor_from_mesh ?? false)
    const included = c.materials.filter((m) => m.include)
    const slots: MaterialSlots = new Map()
    for (const m of c.materials) slots.set(m.gltfMaterial, [null, false])
    included.forEach((m, i) => slots.set(m.gltfMaterial, [i, m.twoSided, m.bind]))
    for (const m of included) {
      if (m.bind !== null && m.bind >= sk.nodes.length) throw new LabError(`material ${m.name} is bound to game bone ${m.bind}, which ${base.label} does not have`)
    }
    const fitted = f.triangles(slots)
    ;[this.propCenter, this.gunGeometry, this.swapCenter] = propShape(c, baseModel, base.body, fitted, sk)
    this.gripCenter = gripCenterOf(c, fitted)
    this.propCenters = c.props.map((p) => holster.center(fitted.values(), p.bone))
    this.propShotGeometry = c.shot ? propShotGeometry(c, sk, fitted, base.label) : null
    const tris = gripTris(c, fitted)
    const far = Object.keys(c.moveReach).length ? moves.farLimb(this.src, base, c.moveReach, c.moves) : null
    const imgs = this.materialImages(model)
    const normals = new bundle.NormalIndex(bundle.readNormals(this.src.entry('Misc/NormalTable.ngn')))
    const nsa = shaders.blocks(this.src.entry('Materials/Shaders/shaders.nsa'))
    this.texture2 = 'ge_charlight'
    this.bundleAdds = new Map()
    const allMaterials: shaders.ShaderMaterial[] = []
    const stats = new bundle.Stats()
    const first = (v: string | undefined) => shaders.firstWord(v).toLowerCase()
    const stages = damageStages(c)
    const envMaps = shaders.ENV_MAPS.filter((e) => included.some((m) => m.finish?.envmap === e.name))
    const set = effectsets.setOf(auraSet(c))
    const strips = cel.hasAny(c)
    for (const [costume, alt] of [['', false], ['_alt', true]] as [string, boolean][]) {
      const [ngm, ngt, tpl] = base.bundleFiles(alt)
      const [, models] = ngmtool.read(ngm)
      const renderBase = side ? gun.rig(models[0], base.body, side, gunSwaps(c)) : models[0]
      const replaced = new Set<string>(), keptByOthers = new Set<string>()
      for (const part of renderBase.parts) {
        const keys = nsa.get(part.toLowerCase()) ?? new Map<string, string>()
        replaced.add(part.toLowerCase())
        for (const k of ['texture', 'texture2', 'envmap']) if (keys.get(k)) replaced.add(first(keys.get(k)))
        if (!alt && shaders.firstWord(keys.get('shader')) === 'charlight' && keys.get('texture2') && this.texture2 === 'ge_charlight') {
          this.texture2 = shaders.firstWord(keys.get('texture2'))
        }
      }
      for (const m of models.slice(1)) {
        for (const part of m.parts) {
          const keys = nsa.get(part.toLowerCase()) ?? new Map<string, string>()
          keptByOthers.add(part.toLowerCase())
          for (const k of ['texture', 'texture2', 'envmap']) if (keys.get(k)) keptByOthers.add(first(keys.get(k)))
        }
      }
      const names = latin1(ngt).split(/\s+/).filter(Boolean)
      const has = (texture: string) => names.some((n) => n.toLowerCase() === texture.toLowerCase())
      const keep = names.filter((n) => !replaced.has(n.toLowerCase()) || keptByOthers.has(n.toLowerCase()) || n.toLowerCase() === this.texture2.toLowerCase() ||
        envMaps.some((e) => e.name.toLowerCase() === n.toLowerCase()))
      const extra: [string, gxtex.TplImage][] = []
      if (!has(this.texture2)) extra.push(this.borrowTexture('johnnyohm', "Johnny Ohm's", this.texture2))
      if (((alt ? c.flames.alt_color : c.flames.color) !== null && flames.hasAny(c.flames)) || this.greyTint[alt ? 1 : 0]) {
        extra.push(this.borrowTexture(flames.GREY_BUNDLE, "Human Torch's costume 2", flames.GREY_SPRITE))
      }
      if (laserOf(c)) {
        for (const [from, to] of laser.TEXTURES) {
          if (!extra.some(([n]) => n.toLowerCase() === to.toLowerCase())) extra.push([to, laser.grey(this.borrowTexture(laser.TEXTURE_BUNDLE, "Iron Man's costume 2", from)[1])])
        }
      }
      if (cloth.hasAny(c.cloth) && cloth.anyShown(c.cloth, alt)) extra.push(...this.clothTextures(alt, has, extra, gxtex.readTpl(tpl)[0][0]))
      if (strips) extra.push([cel.stripName(c.internalName, alt), cel.texture(c.cel!, alt, gxtex.readTpl(tpl)[0][0])])
      if (set && !has(set.texture.name)) extra.push([set.texture.name, effectsets.textureImage(set, gxtex.readTpl(tpl)[0][0], bundle.textureHeader)])
      for (const e of envMaps) {
        if (has(e.name) || extra.some(([n]) => n.toLowerCase() === e.name.toLowerCase())) continue
        const borrowed = this.borrowTexture(e.bundle, e.donor, e.name)
        extra.push(borrowed)
        this.note(`metallic finish${alt ? ' (costume 2)' : ''}: ${e.name} from ${e.donor} bundle, ${Math.round(borrowed[1].size() / 1024)} KB`)
      }
      for (const [bundleName, texture] of this.shot?.borrow[alt ? 1 : 0] ?? []) {
        if (!has(texture) && !extra.some(([n]) => n.toLowerCase() === texture.toLowerCase())) {
          extra.push(this.borrowTexture(bundleName, `${this.shot!.donor.label}'s`, texture))
        }
      }
      for (const [bundleName, texture] of this.propShot?.borrow[alt ? 1 : 0] ?? []) {
        if (!has(texture) && !extra.some(([n]) => n.toLowerCase() === texture.toLowerCase())) {
          extra.push(this.borrowTexture(bundleName, `${this.propShot!.donor.label}'s`, texture))
        }
      }
      for (const [bundleName, texture] of this.grenadeBorrow) {
        if (!has(texture) && !extra.some(([n]) => n.toLowerCase() === texture.toLowerCase())) extra.push(this.borrowTexture(bundleName, `the ${bundleName}`, texture))
      }
      const mats = included.map((m) => c.internalName + costume + m.suffix)
      const shade = (name: string, texture: string, i: number): shaders.ShaderMaterial => ({ name, texture, finish: included[i].finish, ...(strips && cel.shaded(c, included[i]) ? { strip: cel.stripName(c.internalName, alt) } : {}) })
      allMaterials.push(...mats.map((name, i) => shade(name, name, i)))
      const zs: [string, RgbaImage | null][] = c.zButton?.costume ? this.zImages(imgs, alt)
        : ghostTwinned(c, this.target) ? imgs.map(([m]) => [c.internalName + (alt ? '_altz' : '_z') + m.suffix, null]) : []
      const kept = zs.length || stages.length ? included.map((m) => c.internalName + (alt ? '_altzo' : '_zo') + m.suffix) : []
      const staged = stages.length ? this.stageImages(imgs, alt, stages) : []
      allMaterials.push(...zs.map(([name, im], i) => shade(name, im ? name : mats[i], i)), ...kept.map((name, i) => shade(name, mats[i], i)),
        ...staged.flatMap((block) => block.map(([name, , drawn], i) => shade(name, drawn, i))))
      const nm = templates.modelNames(c.internalName, costume)
      const plr = alt ? base.alt : base.plr
      const renames = new Map<string, string>()
      for (const [pid, key] of [[R.P_PHYSMODEL, 'PHYSMODEL'], [R.P_SHADOWMODEL, 'SHADOWMODEL']] as [number, 'PHYSMODEL' | 'SHADOWMODEL'][]) {
        const old = R.text(base.t.prop(plr, pid))
        if (old) renames.set(old.toLowerCase(), nm[key])
      }
      const copy = new Map([...tris].map(([k, v]) => [k, [...v]]))
      const render = bundle.renderModel(renderBase, copy, normals, nm.MODEL, [...mats, ...zs.map(([name]) => name), ...kept, ...staged.flat().map(([name]) => name)],
        renderBase.meshes.length ? renderBase.meshes[0][5] : [0, 0, 0], stats)
      if (longThrows(c)) basemoves.hitSegment(render)
      if (side && this.gunGeometry) render.attachments.push(gun.muzzleAttachment(gun.bone(models[0], base.body, side)[0], renderBase, this.gunGeometry))
      if (far && reach.farVolume(render, far, reach.bonesOf(sk)[far]) && !alt) {
        this.note(`reach: ${base.label}'s long hit segment (attachments 43 and 44) moves to the ${reach.LIMB_LABELS[far]}, so moves that hit with it hit from there`)
      }
      if (c.flames.parts.length) {
        const empty = flames.markers(render, sk, copy, c.flames.parts)
        if (!alt && empty.length) this.note(`flames: no part of the model follows the ${empty.join(', ')} bone, so its flame sits on the bone itself`)
      }
      if (eyes.hasAny(c.eyes)) eyes.markers(render, sk, c.eyes)
      if (set) {
        const missing = effectsets.markers(render, sk, copy, set, eyes.hasAny(c.eyes) ? [eyes.EYE_KIND] : [])
        if (!alt && missing.length) this.note(`aura: ${base.label} has no ${missing.join(', ')} bone, so ${set.label} effects there have no marker`)
      }
      if (boneShots(c)) projectileswap.marker(render, sk, c.projectile)
      if (this.shot) {
        const [placed, missing] = projectileswap.endMarkers(render, sk, this.shot)
        if (!alt && placed.length) this.note(`projectile: its beams end on ${placed.map((e) => `the ${e.role} bone`).join(' and ')}, as on ${this.shot.donor.label}, where ${base.label}'s model had no marker for them`)
        if (!alt && missing.length) this.note(`projectile: ${base.label} has no ${missing.join(', ')} bone, so the beams that end there start at the feet`)
      }
      const ownModels: ngmtool.Model[] = []
      if (launchesBaton(c)) {
        const bone = shieldBone(c), prop = shield.propTris(copy, bone)
        if (!prop.size) throw new LabError(`the ${shieldThrows(c) ? 'shield throw' : 'baton ricochet'} throws what is fixed to game bone ${basemoves.BATON}, and nothing is`)
        const center = holster.center(prop.values(), bone)
        shield.marker(render, bone, center, sk.nodes[bone].pos as [number, number, number])
        const lit = mats.map((_, i) => shield.materialName(c.internalName, alt, included[i].suffix))
        allMaterials.push(...[...prop.keys()].map((i) => ({ name: lit[i], texture: mats[i], finish: null, plain: true })))
        ownModels.push(shield.model(this.shieldStar(), prop, lit, normals, shield.modelName(c.internalName, alt), renderBase.meshes.length ? renderBase.meshes[0][5] : [0, 0, 0], c.size))
        if (!alt) this.shieldBind = sk.nodes[bone].pos as [number, number, number]
      }
      const gr = c.grenade
      if (gr) {
        if (!props.isPropBone(sk, gr.bone)) throw new LabError(`the grenade's game bone ${gr.bone} is not one of ${base.label}'s prop bones (${props.propBones(sk).join(', ')})`)
        const prop = shield.propTris(copy, gr.bone)
        if (!prop.size) throw new LabError(`nothing is fixed to game bone ${gr.bone} alone to be the grenade`)
        const center = holster.center(prop.values(), gr.bone)
        grenade.marker(render, gr.bone, center, sk.nodes[gr.bone].pos as [number, number, number])
        const lit = mats.map((_, i) => grenade.materialName(c.internalName, alt, included[i].suffix))
        allMaterials.push(...[...prop.keys()].map((i) => ({ name: lit[i], texture: mats[i], finish: null, plain: true })))
        ownModels.push(shield.model(this.shieldStar(), prop, lit, normals, grenade.modelName(c.internalName, alt), renderBase.meshes.length ? renderBase.meshes[0][5] : [0, 0, 0], c.size))
        if (!alt) this.note(`grenade: ${[...prop.values()].reduce((n, l) => n + l.length, 0)} triangles on game bone ${gr.bone}, held until the throw and thrown as ${grenade.modelName(c.internalName, false)}`)
      }
      if (c.shot && this.propShotGeometry) {
        shotmod.marker(render, c.shot.prop, renderBase, this.propShotGeometry)
        if (this.propShot) {
          const [placed, missing] = projectileswap.endMarkers(render, sk, this.propShot)
          if (!alt && placed.length) this.note(`shot: its beams end on ${placed.map((e) => `the ${e.role} bone`).join(' and ')}, as on ${this.propShot.donor.label}`)
          if (!alt && missing.length) this.note(`shot: ${base.label} has no ${missing.join(', ')} bone, so the beams that end there start at the feet`)
        }
      }
      const beam = laserOf(c)
      if (beam) laser.marker(render, sk, beam)
      const sheen = glintOf(c)
      if (sheen && !glint.isOff(sheen)) glint.markers(render, sk, sheen)
      if (cloth.hasAny(c.cloth)) cloth.markers(render, sk, c.cloth, alt)
      if (cloth.enhanced(c.cloth, alt)) {
        const list = clothbody.shapes(sk, copy)
        clothbody.markers(render, list, c.size)
        if (!list.length) this.note(`enhanced cloth${alt ? ' (costume 2)' : ''}: too little of the model follows the torso bones, so the cloth can pass through the body`)
      }
      if (trails.hasAny(c.trails) && !effects.hidden(c.trails.color, c.trails.alt_color)[alt ? 1 : 0]) {
        const empty = trails.markers(render, sk, copy, c.trails.parts)
        if (empty.length) this.note(`motion trails: no part of the model follows the ${empty.join(', ')} bone, so its trail ends at the bone itself`)
      }
      const [data] = bundle.buildNgm(ngm, render, renames, c.size, extraNodes, uniqueModels([...(this.shot?.models[alt ? 1 : 0] ?? []), ...(this.propShot?.models[alt ? 1 : 0] ?? [])]).concat(ownModels))
      const otherNames = new Set(models.slice(1).map((m) => m.name.toLowerCase()))
      const missing = [...renames.keys()].filter((old) => !otherNames.has(old))
      if (missing.length) this.note(`the base bundle has no model named ${missing.join(', ')}`)
      const textures: [string, RgbaImage, [number, number]][] = mats.map((mat, i) => {
        const [m, im, imAlt] = imgs[i]
        return [mat, alt ? imAlt : im, m.size]
      })
      zs.forEach(([name, im], i) => {
        if (im) textures.push([name, im, imgs[i][0].size])
      })
      let stageBytes = 0
      for (const block of staged) {
        block.forEach(([name, im], i) => {
          if (!im) return
          const [w, h] = imgs[i][0].size
          textures.push([name, im, [w, h]])
          stageBytes += (w * h) / 2
        })
      }
      const [tplOut, ngtOut] = bundle.buildTpl(tpl, ngt, textures, keep, extra)
      if (zs.length) this.note(`Z costume${alt ? ' (costume 2)' : ''}: ${zs.filter(([, im]) => im).length} of ${zs.length} materials draw their own texture`)
      if (staged.length) {
        this.note(`damage stages${alt ? ' (costume 2)' : ''} at ${stages.map(([, f]) => `${Math.round(f * 100)}%`).join(', ')} health: ${staged.flat().filter(([, im]) => im).length} textures, ${Math.round(stageBytes / 1024)} KB`)
      }
      const b = c.internalName.toLowerCase() + costume
      this.bundleAdds.set(`Bundles/${b}.ngm`, data)
      this.bundleAdds.set(`Bundles/${b}.ngt`, ngtOut)
      this.bundleAdds.set(`Bundles/${b}.tpl`, tplOut)
      if (!alt) {
        const st = render.streams[0]
        this.note(`model: ${render.meshes.length} parts, ${st.vertices.length} positions, ${st.refs.length} vertices, ${render.indices.length / 3} triangles; scale ${f.S.toFixed(3)}${c.size !== 1 ? `; size ${formatG(c.size)}x the base's` : ''}; .ngm ${data.length} bytes, .tpl ${tplOut.length} bytes`)
      }
    }
    const named = allMaterials.map((m) => m.name.toLowerCase())
    const twice = named.find((n, i) => named.indexOf(n) !== i)
    if (twice) throw new LabError(`two materials would both be named ${twice}: change a material's suffix on the Materials page`)
    if (stats.clampedUvs) this.note(`warning: ${stats.clampedUvs} UVs were outside the range the game stores and were clamped`)
    this.fit = f
    return allMaterials
  }

  // One namer for every template copy of the build, so the tint's and the projectile's don't collide.
  templateName(): (old: string) => string {
    return (this.namer ??= templates.namer(this.base.t, this.c.internalName))
  }

  sharedBytes(): number {
    return budget.sharedBytes(this.c, budget.measure(() => this.nfx()))
  }

  private clothTextures(alt: boolean, has: (texture: string) => boolean, extra: [string, gxtex.TplImage][], template: gxtex.TplImage): [string, gxtex.TplImage][] {
    const c = this.c
    const names = cloth.textureNames(c.cloth, c.internalName, alt)
    const out: [string, gxtex.TplImage][] = []
    const taken = (n: string) => has(n) || [...extra, ...out].some(([m]) => m.toLowerCase() === n.toLowerCase())
    c.cloth.pieces.forEach((p, k) => {
      if (!cloth.shown(p, alt) || taken(names[k])) return
      const upload = p.texture ? readImage(c.files.get(p.texture)!) : null
      const stock = () => this.borrowTexture(cloth.STOCK_BUNDLE, "Elektra's", cloth.STOCK_TEXTURE)
      if (p.enhanced) out.push([names[k], cloth.texture(cloth.painted(upload ?? rgba(stock()[1]), alt ? p.alt_color : p.color, p.rows), template)])
      else out.push(upload ? [names[k], cloth.texture(upload, template)] : stock())
    })
    if (out.length) this.note(`cloth${alt ? ' (costume 2)' : ''}: ${out.map(([n, t]) => `${n} ${Math.round(t.size() / 1024 * 10) / 10} KB`).join(', ')} added to the bundle`)
    return out
  }

  borrowTexture(bundleName: string, label: string, texture: string): [string, gxtex.TplImage] {
    const names = latin1(this.src.entry(`Bundles/${bundleName}.ngt`)).split(/\s+/).filter(Boolean).map((n) => n.toLowerCase())
    const [ims] = gxtex.readTpl(this.src.entry(`Bundles/${bundleName}.tpl`))
    const at = names.indexOf(texture.toLowerCase())
    if (at < 0) throw new LabError(`${label} bundle has no texture ${texture}`)
    return [texture, ims[at]]
  }

  // The aura tint's copies, the flames' blocks and the swapped and stretched moves' recolored lines, in one effect file.
  effects(): [[string, string] | null, Map<number, string[]> | null, nottool.Template[], [string | null, string | null] | null] {
    const c = this.c
    const tinted = c.aura.mode === 'tint', fire = flames.hasAny(c.flames), trailed = trails.hasAny(c.trails), theirs = Object.values(c.moveEffects).includes('theirs'), lined = paintsReach(c), eyed = eyes.hasAny(c.eyes), clothed = cloth.hasAny(c.cloth)
    const shoots = c.projectile.on, beam = laserOf(c), shielded = launchesBaton(c), set = effectsets.setOf(auraSet(c)), sheen = glintOf(c), off = auraOff(c)
    if (!tinted && !set && !off.length && !fire && !trailed && !theirs && !lined && !eyed && !clothed && !gunOf(c) && !shoots && !beam && !shielded && !sheen && !c.grenade && !c.shot && !c.blood) return [null, null, [], null]
    const fx = this.nfx()
    const before = fx.used()
    const prefixes: [string, string] = [fx.copyPrefix(c.internalName, false), fx.copyPrefix(c.internalName, true)]
    const replaced = set ? effectsets.replaced(set) : undefined
    if (theirs) {
      const used = hasCutscenes(c.cutscenes) ? cutscenes.effectKs(this.src, this.base, c.cutscenes) : []
      this.moveFx = moves.planEffects(this.src, this.base, c.moveEffects, fx, c.moveLines, prefixes, used, moves.movedEffects(this.src, this.base, c.moves), auraparts.silent(fx, new tuning.Tuning(this.src, this.base), this.base, off, replaced))
    }
    const [effect1, tintPower, extra]: [[string, string] | null, Map<number, string[]> | null, nottool.Template[]] = set ? this.setEffects(fx, set, prefixes) : tinted ? this.tinted(fx) : [null, null, []]
    let power = tintPower
    if (off.length) {
      const tun = new tuning.Tuning(this.src, this.base)
      const gone = auraparts.chosen(fx, tun, this.base, off, replaced)
      power = new Map([...(power ?? []), ...auraparts.values(fx, tun, this.base, off, c.internalName, replaced)])
      if (gone.length) this.note(`aura: ${gone.map((p) => p.name).join(', ')} turned off, in tuning field${gone.flatMap((p) => p.fields).length === 1 ? '' : 's'} ${gone.flatMap((p) => p.fields).join(', ')}`)
      if (this.powerAuraOff()) this.note(`aura: ${this.base.label}'s built-in power aura turned off`)
    }
    if (sheen) {
      const fields = glint.values(fx, new tuning.Tuning(this.src, this.base), sheen, c.internalName, power ?? new Map())
      power = new Map([...(power ?? []), ...fields])
      const hands = GLINT_HANDS.filter((h) => sheen[h]).map((h) => `the ${h} hand's on ${typeof sheen[h]!.bone === 'number' ? `game bone ${sheen[h]!.bone}` : sheen[h]!.bone}`)
      this.note(`blade sheen: ${hands.length ? `moved (${hands.join(', ')})` : 'off'}, in tuning fields ${[...fields.keys()].join(', ')}`)
    }
    if (lined) {
      const fids = moves.reachLineFields(this.src, this.base, c.moveReach, c.moves, c.moveEffects, fx)
      const paints = moves.paintLines(fx, new tuning.Tuning(this.src, this.base), fids, c.moveLines, prefixes, power ?? new Map())
      if (paints.size) {
        power = new Map([...(power ?? []), ...paints])
        this.note(`reach: ${paints.size} line effect${paints.size === 1 ? '' : 's'} recolored, in every move that draws ${paints.size === 1 ? 'it' : 'them'}`)
      }
    }
    const g = gunOf(c)
    if (g) {
      const bullet = gun.bullet(this.base.t, c.internalName, g.damage, gun.tracer(fx, c.internalName))
      extra.push(bullet)
      power = new Map([...(power ?? []), [gun.FIELD, Array(tuning.SLOTS).fill(bullet.name)]])
      this.note(`gun: each bullet launches ${bullet.name} (Elektra's sai without its model) from tuning field ${gun.FIELD}, hitting for ${g.damage}`)
      if (g.flash) {
        const fid = this.gunFlashField()!
        const names = flash.values(fx, c.internalName, g.flash, tuning.SLOTS)
        power = new Map([...(power ?? []), [fid, names]])
        this.note(`gun: muzzle flash ${[...new Set(names)].join(' and ')} in tuning field ${fid}, started by each shot at the muzzle`)
      }
    }
    if (shoots) {
      const shot = projectileswap.build(this.src, this.base, fx, c.projectile, c.internalName, this.templateName())
      this.shot = shot
      extra.push(...shot.templates)
      power = new Map([...(power ?? []), ...shot.fields.map((fid): [number, string[]] => [fid, shot.values])])
      const colors = c.projectile.color.toUpperCase() === c.projectile.alt_color.toUpperCase() ? c.projectile.color : `${c.projectile.color} and ${c.projectile.alt_color}`
      const borrowed = [...new Set(shot.borrow.flat().map(([b, t]) => `${t} (${b})`))]
      const copied = [...new Set(shot.models.flat().map((m) => m.name))]
      this.note(`projectile: ${shot.label} tinted ${colors} ${shot.given ? `as ${this.base.label}'s projectile (it had none)` : `in place of ${this.base.label}'s`}, in tuning field${shot.fields.length === 1 ? '' : 's'} ${shot.fields.join(', ')}, from ${boneShots(c) ? `the ${c.projectile.bone} bone at (${c.projectile.position.map((v) => formatG(v)).join(', ')})` : `${this.base.label}'s own launch points`}${borrowed.length ? `; textures ${borrowed.join(', ')} borrowed` : ''}${copied.length ? `; ${copied.join(', ')} copied from ${shot.donor.label}'s models` : ''}`)
    }
    if (shielded) {
      const tint = c.baseMoves.ricochet?.trail
      const { trails, sparkle } = shield.effects(fx, c.internalName, tint)
      this.shieldSparkle = sparkle
      power = new Map([...(power ?? []), [shield.FIELD, shield.fieldValues(c.internalName, tuning.SLOTS)]])
      const how = c.baseMoves.shield_throw?.return
      if (how) {
        extra.push(...shield.templatesFor(c.internalName, how, trails))
        this.note(`shield throw: the throw launches ${shield.templateName(c.internalName, false)} from tuning field ${shield.FIELD} (PSP Captain America's: ${shield.DAMAGE} damage, ${how === 'physics' ? 'bounces off what it hits and is caught when it comes back within reach' : 'turns back after a hit or 20 m and flies to the hand'}); the shield on the arm is hidden while it flies, and takes 10-20% off the damage while it's there`)
      } else {
        const r = c.baseMoves.ricochet!, { min_bounces: lo, max_bounces: hi, damage: own } = r
        const hit = own ?? damage.throwDamage(c.gameplay, new tuning.Tuning(this.src, this.base).num(tuning.FIELDS[damage.KEYS[damage.THROW_TIER]] as number))
        extra.push(...ricochet.templatesFor(c.internalName, r, hit, trails))
        const looks = tint && [tint.color, tint.alt_color].map((v, i) => (trails[i] ? v : 'hidden'))
        this.note(`baton ricochet: the throws launch ${shield.templateName(c.internalName, false)} from tuning field ${shield.FIELD}, hitting for ${hit} ${r.knockback ? 'and knocking opponents back' : 'and making opponents stumble'}, with ${lo === hi ? lo : `${lo} to ${hi}`} bounce${hi === 1 ? '' : 's'}${r.repeat_hits ? '' : ', hitting each opponent and object once'}${r.debris ? '' : ', ignoring loose pieces'}; it returns ${formatG(r.return_time)} s after it's dropped or lost${looks ? `; its trail is ${looks[0] === looks[1] ? looks[0] : looks.join(' and ')}` : ''}`)
      }
    }
    const gr = c.grenade
    if (gr) {
      const [exp, effect] = grenade.explosionTemplate(this.base.t, fx, c.internalName, gr.explosion)
      extra.push(...[false, true].map((alt) => grenade.template(c.internalName, alt, gr.damage, gr.fuse, c.size)), exp)
      power = new Map([...(power ?? []), [grenade.FIELD, grenade.fieldValues(c.internalName, tuning.SLOTS)]])
      this.grenadeBorrow = effect ? grenade.borrowed(this.src, this.base, fx, effect, grenade.EXPLOSIONS[gr.explosion].owner) : []
      const lent = this.grenadeBorrow.map(([b, t]) => `${t} (${b})`)
      this.note(`grenade: launches ${grenade.templateName(c.internalName, false)} from tuning field ${grenade.FIELD}, hitting for ${gr.damage}; it bounces until it hits a fighter or an object or ${formatG(gr.fuse / 1000)} s pass, then explodes as ${grenade.EXPLOSIONS[gr.explosion].label} (${exp.name})${lent.length ? `; textures ${lent.join(', ')} borrowed` : ''}`)
    }
    const ps = c.shot
    if (ps) {
      const p = propShotDonor(c)
      const out = projectileswap.copies(this.src, this.base, fx, p, c.internalName, this.templateName(), () => projectileswap.ownSound(this.base.t, p), ps.damage)
      this.propShot = out
      extra.push(...out.templates)
      power = new Map([...(power ?? []), [shotmod.FIELD, shotmod.fieldValues(out.names, tuning.SLOTS)]])
      const colors = ps.color.toUpperCase() === ps.alt_color.toUpperCase() ? ps.color : `${ps.color} and ${ps.alt_color}`
      const borrowed = [...new Set(out.borrow.flat().map(([b, t]) => `${t} (${b})`))]
      this.note(`shot: launches ${out.label} tinted ${colors} (${[...new Set(out.names)].join(' and ')}) from tuning field ${shotmod.FIELD} at the muzzle of the prop on game bone ${ps.prop}, hitting for ${ps.damage}${ps.pierce ? ', straight to health past the shield' : ''}${borrowed.length ? `; textures ${borrowed.join(', ')} borrowed` : ''}`)
    }
    if (beam) {
      const names = laser.build(fx, beam, c.internalName)
      this.r.laser = { internal: c.internalName, range: beam.range, damage: beam.damage, size: c.size, effects: names }
      const colors = beam.color.toUpperCase() === beam.alt_color.toUpperCase() ? beam.color : `${beam.color} and ${beam.alt_color}`
      this.note(`laser beam: Iron Man's finisher beam tinted ${colors} (${[...new Set(names)].join(', ')}), from the ${beam.bone} bone at (${beam.position.map((v) => formatG(v)).join(', ')}), up to ${beam.range} m, ${beam.damage} damage a second in ticks of ${formatG(beam.damage * D.LASER_TICK_SECONDS)}; ${laser.TEXTURES.map(([, n]) => n).join(' and ')} are grey copies of Iron Man's ${laser.TEXTURES.map(([t]) => t).join(' and ')}`)
    }
    if (c.blood) {
      this.r.blood = { internal: c.internalName, copies: blood.build(fx, c.blood, c.internalName) }
      const [one, two] = [c.blood.color, c.blood.alt_color].map((v) => (effects.hexAlpha(v) ? v : 'none'))
      this.note(`blood: ${blood.same(c.blood) ? one : `${one} (costume 1) and ${two} (costume 2)`} in place of the game's red`)
    }
    const effect2 = trails.alwaysOn(fx, c.flames, c.trails, c.internalName, c.eyes, cloth.sized(c))
    if (eyed) {
      const p = c.eyes.position.map((v) => formatG(v)).join(', ')
      const hiddenIn = ['1', '2'].filter((_, i) => effects.hidden(c.eyes.color, c.eyes.alt_color)[i])
      this.note(`glowing eyes: at ±${p} m from the head bone, ${formatG(c.eyes.size)}x Iron Man's size${hiddenIn.length ? `; costume ${hiddenIn[0]} has none` : ''}`)
      const own = set ? [set.effect1, set.effect1] : [this.base.effect1, this.base.altEffect1]
      this.eyesReplace = Boolean(own[0]) && fx.eyesOnly(own[0]) && fx.eyesOnly(own[1])
      if (this.eyesReplace) this.note(`glowing eyes: they replace ${set ? set.label : `${this.base.label}'s own`} (${own[0]})`)
    }
    if (clothed) {
      const names = [false, true].map((alt) => cloth.textureNames(c.cloth, c.internalName, alt))
      const pieces = c.cloth.pieces.map((p, k) => `${p.preset} (${clothPanels(p).length} panel${clothPanels(p).length === 1 ? '' : 's'}, ${formatG(p.length)} m${p.enhanced ? ', enhanced' : ''}, ${[...new Set(names.filter((_, i) => cloth.shown(p, i === 1)).map((n) => n[k]))].join(' and ') || names[0][k]}${['1', '2'].filter((_, i) => !cloth.shown(p, i === 1)).map((n) => `, none in costume ${n}`).join('')})`)
      this.note(`cloth: ${pieces.join('; ')}`)
    }
    if (fire) this.note(`flames: ${c.flames.body ? "over the whole body (Human Torch's body fire)" : `on the ${c.flames.parts.join(', ')}`}`)
    if (trailed) {
      const hiddenIn = ['1', '2'].filter((_, i) => effects.hidden(c.trails.color, c.trails.alt_color)[i])
      this.note(`motion trails: on the ${c.trails.parts.join(', ')}${hiddenIn.length ? `; costume ${hiddenIn[0]} has none` : ''}`)
    }
    // the game's own body fire adds nothing
    if (fx.used() === before) return [effect1, power, extra, effect2]
    this.r.sets.set('Misc/game.nfx', fx.build())
    const size = effects.cacheSize(fx.used())
    if (size > nfxtool.CACHE_SIZE) this.r.cache = size
    this.note(`effects: ${fx.used() - before} bytes added, ${fx.used()} of ${size} bytes of effect cache used`)
    return [effect1, power, extra, effect2]
  }

  private powerAuraOff(): boolean {
    return auraSet(this.c) === 'base' && isOff(auraOff(this.c), POWER_AURA) && auraparts.hasPowerAura(this.base)
  }

  // An effect set in place of the base's, tinted per costume when the aura is a tint.
  private setEffects(fx: effects.Effects, set: effectsets.EffectSet, prefixes: [string, string]): [[string, string], Map<number, string[]>, nottool.Template[]] {
    const c = this.c, off = auraOff(c)
    const tun = new tuning.Tuning(this.src, this.base)
    const hide = effects.hidden(c.aura.color, c.aura.alt_color)
    let level: string | null = null
    if (c.aura.mode === 'tint') {
      const more = this.sharedBytes()
      level = this.tint ?? (c.aura.tint === 'all' ? effects.tintLevel(effects.tintPlans(this.src, this.base, set, this.nfx(), off), 'all', more, hide, this.target.tintLimit) : c.aura.tint)
      if (this.tint === null && level !== c.aura.tint) this.note(`aura tint: ${set.label} full tint needs more memory than a match can spare; ${effects.fallback(level, set, this.base.label)}`)
    }
    const copies = effects.setCopies(fx, tun, this.base, set, level, [c.aura.color, c.aura.alt_color], prefixes, off)
    const [mn, ma] = copies.own, [rn, ra] = copies.rest
    const shown = (i: number) => copies.one || !hide[i]
    this.greyTint = [shown(0) && fx.drawsFire(copies.restRoots[0]), shown(1) && fx.drawsFire(copies.restRoots[copies.one ? 0 : 1])]
    if (level) {
      const hiddenIn = ['1', '2'].filter((_, i) => hide[i])
      this.note(`aura tint: ${new Set([...mn.values(), ...ma.values()]).size} effect blocks added${hiddenIn.length ? `; costume ${hiddenIn.join(' and ')}'s effects hidden` : ''}`)
    }
    const recolored = new Set([...rn.values(), ...ra.values()]).size
    if (recolored) this.note(`aura: ${this.base.label}'s other effects (${copies.restRoots[0].join(', ')}) recolored ${copies.one ? set.color : 'with the tint'}: ${recolored} effect blocks added`)
    const pick = (m: Map<string, string>, name: string) => (name ? m.get(name.toLowerCase()) ?? name : name)
    const slots = (name: string) => Array.from({ length: tuning.SLOTS }, (_, s) => pick(s === tuning.SLOTS - 1 ? ma : mn, name))
    if (set.fired.length) {
      const used = hasCutscenes(c.cutscenes) ? cutscenes.effectKs(this.src, this.base, c.cutscenes) : []
      this.moveFx ??= moves.planEffects(this.src, this.base, c.moveEffects, fx, c.moveLines, prefixes, used, moves.movedEffects(this.src, this.base, c.moves), auraparts.silent(fx, tun, this.base, off, effectsets.replaced(set)))
      const missed: string[] = []
      for (const [name, k] of effectsets.claim(set, this.moveFx.slots, off, slots)) {
        if (k === null) missed.push(name)
        else this.setKs.set(name.toLowerCase(), k)
      }
      if (missed.length) this.note(`aura: no free effect slot for ${missed.join(', ')}, so the moves don't start ${missed.length === 1 ? 'it' : 'them'}`)
    }
    this.note(`aura: ${set.label} effects (${set.parts.join(', ')}); ${this.base.label}'s own power aura is off`)
    const [power, extra] = this.follow(tun, rn, ra, effectsets.replaced(set), copies.one)
    for (const [fid, name] of set.fields) power.set(fid, copies.quiet.has(name.toLowerCase()) ? Array(tuning.SLOTS).fill(copies.quiet.get(name.toLowerCase())) : slots(name))
    const gone = effectsets.chosen(set, off)
    if (gone.length) this.note(`aura: ${set.label} ${gone.join(', ')} turned off`)
    return [[pick(mn, set.effect1), pick(ma, set.effect1)], power, extra]
  }

  private tinted(fx: effects.Effects): [[string, string] | null, Map<number, string[]>, nottool.Template[]] {
    const c = this.c, base = this.base, off = auraOff(c)
    const tun = new tuning.Tuning(this.src, base)
    const hide = effects.hidden(c.aura.color, c.aura.alt_color)
    const level = this.tint ?? (c.aura.tint === 'all' ? effects.tintLevel(effects.tintPlans(this.src, base, null, this.nfx(), off), 'all', this.sharedBytes(), hide, this.target.tintLimit) : c.aura.tint)
    if (this.tint === null && level !== c.aura.tint) this.note(`aura tint: ${base.label}'s full tint needs more memory than a match can spare; its idle and power-up effects are tinted`)
    const [rootsN, rootsA] = effects.roots(fx, tun, base, level, null, off)
    if (!rootsN.length && !rootsA.length && !auraparts.anyOff(off, auraparts.parts(fx, tun, base), auraparts.hasPowerAura(base))) throw new LabError(`${base.label} has no effects to tint; use the Base or Swap aura`)
    this.greyTint = [!hide[0] && fx.drawsFire(rootsN), !hide[1] && fx.drawsFire(rootsA)]
    const mn = fx.tinted(rootsN, c.aura.color, fx.copyPrefix(c.internalName, false))
    const ma = fx.tinted(rootsA, c.aura.alt_color, fx.copyPrefix(c.internalName, true))
    const hiddenIn = ['1', '2'].filter((_, i) => hide[i])
    this.note(`aura tint: ${new Set([...mn.values(), ...ma.values()]).size} effect blocks added${hiddenIn.length ? `; costume ${hiddenIn.join(' and ')}'s effects hidden` : ''}`)
    const pick = (m: Map<string, string>, name: string | null) => m.get((name ?? '').toLowerCase()) ?? name!
    const effect1: [string, string] | null = base.effect1 ? [pick(mn, base.effect1), pick(ma, base.altEffect1)] : null
    return [effect1, ...this.follow(tun, mn, ma)]
  }

  // Every effect field naming a copied block follows it, and a projectile's templates naming one are copied too.
  // one: costume 2 takes costume 1's copies.
  private follow(tun: tuning.Tuning, mn: Map<string, string>, ma: Map<string, string>, skip: Set<number> = new Set(), one = false): [Map<number, string[]>, nottool.Template[]] {
    const last = tuning.SLOTS - 1
    const power = new Map<number, string[]>()
    const slotsOf = (fid: number) => Array.from({ length: tuning.SLOTS }, (_, s) => tun.value(fid, s) as string)
    const from = (vals: string[], s: number, has: (v: string) => boolean): [number, string] => (s !== last ? [0, vals[s]] : one && has(vals[0]) ? [0, vals[0]] : [1, vals[s]])
    for (const fid of tun.fieldsOf(nvbtool.T_EFFECT)) {
      if (skip.has(fid)) continue
      const vals = slotsOf(fid)
      const next = vals.map((_, s) => {
        const [alt, v] = from(vals, s, (n) => mn.has(n.toLowerCase()))
        return (alt ? ma : mn).get(v.toLowerCase()) ?? vals[s]
      })
      if (next.some((v, s) => v !== vals[s])) power.set(fid, next)
    }
    const extra: nottool.Template[] = []
    const copies = [new Map<string, string>(), new Map<string, string>()]
    const newName = this.templateName()
    const copy = (alt: number, v: string): string => {
      if (!copies[alt].has(v.toLowerCase())) {
        const r = templates.retarget(this.base.t, v, alt ? ma : mn, newName)
        if (r) extra.push(...r[1])
        copies[alt].set(v.toLowerCase(), r ? r[0] : v)
      }
      return copies[alt].get(v.toLowerCase())!
    }
    for (const fid of tun.fieldsOf(nvbtool.T_TEMPLATE)) {
      if (skip.has(fid)) continue
      const vals = slotsOf(fid)
      const next = vals.map((_, s) => copy(...from(vals, s, (n) => copy(0, n) !== n)))
      if (next.some((v, s) => v !== vals[s])) power.set(fid, next)
    }
    return [power, extra]
  }

  tuning(power: Map<number, string[]> | null): string | null {
    const c = this.c
    const fields = tuningFields(c)
    const strings = new Map(power)
    if (fields.pickup_range !== undefined) this.note(`pickup: props can be grabbed from ${fields.pickup_range} m away`)
    const onBack = this.onBack() ?? (gunOf(c)?.cutscenes ? null : this.gunPlan()?.holster) ?? null
    const grip = this.gripProp()
    if (hasCutscenes(c.cutscenes) || onBack || grip) {
      let stow: ((rec: ngbtool.Record) => ngbtool.Record) | null = null
      let hold: ((rec: ngbtool.Record) => ngbtool.Record) | null = null
      if (onBack || grip) {
        const base0 = ngmtool.read(this.base.bundleFiles()[0])[1][0]
        const own = gunOf(c) ? gun.rig(base0, this.base.body, gunSide(c), gunSwaps(c)) : base0
        const model = c.size !== 1 ? bundle.scaleModel(own, c.size) : own
        if (onBack) {
          const plan = holster.sized(onBack, c.size)
          stow = (rec) => holster.withTwin(holster.stow(rec, model, plan), model, plan.prop ?? holster.BATON_PROP)
        }
        if (grip) {
          const prop = holster.sizedProp(grip, c.size)
          hold = (rec) => holster.withTwin(holster.holdProp(rec, model, prop), model, prop)
          // the baton holster's intro keeps the baton on the back; the gun's still holds it
          if (stow && !this.onBack()) {
            const gunStow = stow
            stow = (rec) => hold!(gunStow(rec))
          }
        }
      }
      const cuts = cutscenes.plan(this.src, this.base, c, this.moveFx?.slots ?? cutscenes.moveSlots(this.src, this.base, { ...c, off: auraOff(c), set: auraSet(c) }), stow, hold)
      for (const [fid, names] of cuts.fields) strings.set(fid, names)
      for (const [k, v] of cuts.files) this.r.adds.set(k, v)
      for (const n of cuts.notes) this.note(n)
    }
    if (gunOf(c)?.cutscenes) this.note('gun: in the hand in cutscenes')
    for (const [fid, names] of this.moveFx?.slots.fields() ?? []) strings.set(fid, names)
    if (!Object.keys(fields).length && !strings.size) return null
    const tun = new tuning.Tuning(this.src, this.base)
    const [name, nvb, listed] = tun.build(c.internalName, fields, strings, this.target.listBuffer)
    this.r.adds.set(name, nvb)
    this.r.sets.set('Misc/nvblist.txt', listed)
    return c.internalName
  }

  // The holster's plan, once the model has given the prop's middle.
  onBack(): holster.Plan | null {
    return onBackPlan(this.c, this.propCenter, this.gripProp())
  }

  // The baton held fixed in a hand, once the model has given the baton's middle.
  gripProp(): holster.Prop | null {
    return gripPropOf(this.c, ngmtool.read(this.base.bundleFiles()[0])[1][0], this.base.body, this.gripCenter)
  }

  gunFlashField(): number | null {
    if (!gunOf(this.c)?.flash) return null
    const fid = flash.field(new tuning.Tuning(this.src, this.base), tuning.SLOTS, moves.launchPicks(this.src, this.base, this.c.moves))
    if (fid === null) throw new LabError(`${Object.keys(this.c.moves).length ? `${this.base.label} and its swapped moves use` : `${this.base.label} uses`} all four launch-effect slots for their own shots, so the gun can't have a muzzle flash`)
    return fid
  }

  // The gun's plan, once the model has given the gun's middle and shape.
  gunPlan(): gun.Plan | null {
    const found = gunPlanOf(this.c, ngmtool.read(this.base.bundleFiles()[0])[1][0], this.base.body, this.propCenter, this.gunGeometry, this.swapCenter)
    const fid = found && this.gunFlashField()
    const plan = found && fid !== null ? { ...found, flash: flash.index(fid) } : found
    const r = gunOf(this.c)?.burst?.reload
    if (!plan?.burst || !r) return plan
    const c = this.c, data = c.files.get(r.file)
    const seconds = data && clipList(data).find((x) => x.name === r.clip)?.seconds
    if (!data || seconds === undefined) throw new LabError(`the gun's reload clip ${r.clip} is not in ${r.file}`)
    if (seconds > gun.RELOAD_MAX) throw new LabError(`the gun's reload clip lasts more than ${gun.RELOAD_MAX} s`)
    const rig = { model: c.glb ? (this.model ?? new Model(c.glb)) : null, mapping: c.mapping, overrides: c.overrides, fit: c.fit }
    return { ...plan, burst: { ...plan.burst, reload: { file: new ClipFile(data), clip: r.clip, turn: c.moveAnimFiles[r.file]?.turn ?? 0, rig, seconds } } }
  }

  gunEntry(plan: gun.Plan): D.GunCharacter {
    const g = gunOf(this.c)!
    const rigged = gun.rig(ngmtool.read(this.base.bundleFiles()[0])[1][0], this.base.body, gunSide(this.c), gunSwaps(this.c))
    const model = this.c.size !== 1 ? bundle.scaleModel(rigged, this.c.size) : rigged
    const arm = holster.armOf(new Skeleton(rigged, this.base.body), gunSide(this.c))
    const swap = plan.swap && { ...holster.sized(plan.swap, this.c.size), bone: plan.swap.bone }
    return gun.entry(this.c.internalName, model, holster.sized(plan.holster, this.c.size), g.energy, g.automatic, arm, swap, undefined, plan.burst, plan.flash, g.cutscenes)
  }

  grenadeMoves(): moves.GrenadeMoves | null {
    const c = this.c, gr = c.grenade
    if (!gr) return null
    const shots = Object.fromEntries(gr.moves.flatMap((id) => (c.moveAnims[id]?.shot !== undefined ? [[id, c.moveAnims[id].shot!]] : [])))
    const quiet = this.quietLaunch()
    return { moves: gr.moves, shots, quiet: quiet === 0 ? null : quiet }
  }

  // A launch-effect index that draws nothing (0 when field 94 is empty), or null when none is free.
  quietLaunch(): number | null {
    const tun = new tuning.Tuning(this.src, this.base)
    const filled = (fid: number) => Array.from({ length: tuning.SLOTS }, (_, s) => tun.value(fid, s)).some(Boolean)
    const flashed = this.gunFlashField()
    return filled(gun.LAUNCH_FIELD) || flashed !== null ? grenade.quietIndex(filled, [...moves.launchPicks(this.src, this.base, this.c.moves), ...(flashed === null ? [] : [flashed])]) : 0
  }

  // The gun's muzzle flash when there is one, else nothing.
  shotMoves(): moves.ShotMoves | null {
    const c = this.c, ps = c.shot
    if (!ps) return null
    const flashed = this.gunFlashField()
    const timed = Object.fromEntries(Object.entries(ps.moves).map(([id, t]) => [id, t ?? c.moveAnims[id]?.shot ?? null]))
    return { moves: timed, launch: flashed !== null ? flashed - gun.LAUNCH_FIELD : this.quietLaunch() }
  }

  // The grenade's table entry in grenade.s.
  grenadeEntry(m: moves.MotionFiles): D.GrenadeCharacter {
    const c = this.c, gr = c.grenade!
    const states = new Map([...D.motionStates(this.src.dol)].map(([k, v]) => [k.toLowerCase(), v]))
    const throws = new Map<number, number>()
    for (const id of gr.moves) {
      for (const p of moves.played(this.src, m, c.internalName, moves.MOVE_IDS.get(id)!)) {
        const fire = p.rec.events.find(([, t]) => t === projectiles.FIRE)
        const motion = states.get(p.state.toLowerCase())
        if (!fire || !grenade.throwsGrenade(p.rec)) continue
        if (motion === undefined) throw new LabError(`${moves.MOVE_IDS.get(id)!.label} throws the grenade in ${p.state}, which the game has no motion for`)
        if (throws.has(motion)) continue
        throws.set(motion, (fire[0] / moves.motionFps(p.opts)) * 1000)
      }
    }
    if (throws.size > D.GRENADE_THROWS) throw new LabError(`the grenade is thrown in ${throws.size} motions, more than ${D.GRENADE_THROWS}: untick some moves on the Projectiles page`)
    return grenade.entry(c.internalName, gr.bone, gr.fuse, [...throws].map(([motion, ms]) => ({ motion, ms })))
  }

  // The character's own motion set, when a move changes an animation.
  motions(): string | null {
    const c = this.c
    if (!ownMotions(c)) return null
    const thrown = ricochets(c) ? undefined : c.baseMoves.throw_reach
    const fx = Object.keys(c.moveReach).length ? this.nfx() : null
    const shooter = this.gunPlan()
    const anims = animsOf(c, c.glb ? (this.model ?? new Model(c.glb)) : null)
    const set = effectsets.setOf(auraSet(c))
    // a projectile swap's shots keep their own launch points
    const shots = set && !c.projectile.on ? effectsets.shotPlan(set, new tuning.Tuning(this.src, this.base), this.base.t, this.nfx()) : null
    const fxEvents = set && (set.events.length || shots) ? (state: string, rec: ngbtool.Record, borrowed: boolean) => {
      const out = effectsets.withEvents(set, state, rec, this.setKs, borrowed)
      return shots && !borrowed && moves.shoots(state) ? effectsets.handShot(out, shots, !boneShots(c)) : out
    } : null
    const m = moves.motionFiles(this.src, this.base, c.internalName, c.moves, thrown, c.moveEffects, this.moveFx, c.moveReach, fx, c.size, c.moveIdle, this.onBack(), throwsDamage(c), shooter, boneShots(c) ? projectiles.LAUNCH_INDEX : null, anims, noShots(c), noThrow(c), airThrowPlan(c), this.gripProp(), shieldThrows(c), fxEvents, null, givesShot(c), this.grenadeMoves(), this.shotMoves(), ricochets(c))
    if (shooter) this.r.gun = this.gunEntry(shooter)
    if (c.grenade) this.r.grenade = this.grenadeEntry(m)
    if (c.shot) this.r.shot = { internal: c.internalName, pierce: c.shot.pierce ? [...new Set(this.propShot!.names)] : [] }
    for (const [k, v] of m.files) this.r.adds.set(k, v)
    if (thrown !== undefined) this.note(`baton throw: reaches ${thrown} m (${this.base.label}'s about 8)`)
    if (throwsDamage(c)) this.note(`baton throw: hits for ${c.gameplay.attack_damage_throw}`)
    for (const n of m.notes) this.note(n)
    return m.motionSet
  }

  sounds() {
    const c = this.c
    const bank = sounds.build(this.src, c)
    if (!bank) return
    this.r.adds.set(sounds.bankPath(D.soundBankName(c.internalName)), bank)
    this.note(`sounds: ${Object.keys(c.sounds).length} of ${this.base.label}'s replaced; ${D.soundBankName(c.internalName)} is ${bank.length} of ${sounds.MAX_BANK} bytes`)
  }

  templates(effect1: [string, string] | null, description: string | null, extra: nottool.Template[], motionSet: string | null = null,
    effect2: [string | null, string | null] | null = null) {
    const c = this.c, gp = c.gameplay
    let on = 0, off = 0
    if (gp.lift) {
      const [a, b] = LIFT_BITS[gp.lift]
      on |= a
      off |= b
    }
    if (gp.wire_swing !== undefined && gp.wire_swing !== null) {
      if (gp.wire_swing) on |= WIRE
      else off |= WIRE
    }
    if (gp.flight === false) off |= FLIGHT
    if (gp.range_grab === false) off |= RANGE_GRAB_BIT
    if (gp.chained_dodge === false) off |= CHAINED_DODGE_BIT
    if (gp.low_energy_stun) on |= LOW_ENERGY_STUN
    else if (gp.low_energy_stun === false) off |= LOW_ENERGY_STUN
    for (const w of WALL) if (gp[w.key]) on |= WALL_BITS[w.key]
    if ((gp.health_regen ?? 0) > 0) on |= HEALTH_REGEN_BIT
    if (noWallRunUp(c)) on |= D.NO_WALL_RUN_UP_BIT
    const dive = wallDiveRange(c)
    if (noWallRunUp(c) || dive !== null) {
      this.note(`walls: ${[noWallRunUp(c) ? 'runs along walls but not up them' : '', dive !== null ? `the super wall attack homes only within ${dive} m across` : ''].filter(Boolean).join('; ')}`)
    }
    if (gp.glide) on |= D.GLIDE_BIT | (FLYERS.includes(c.base) ? 0 : FLY_UNCARRIED)
    if (c.baseMoves.range_grab) on |= RANGE_GRAB_BIT
    if (stretchReturns(c)) on |= reach.RETURN_ABILITY
    if (shieldThrows(c) || (givesShot(c) && moves.RANGED.some((id) => c.moves[id]))) on |= shield.RANGED_ABILITY
    const mode = c.aura.mode === 'swap' ? 'swap' : 'base'
    this.r.sets.set('Misc/Global.not', templates.build(this.src.entry('Misc/Global.not'), this.base, c.internalName, mode, effect1, description,
      on || off ? [on, off] : null, gp.health ?? null, extra, motionSet, (c.baseMoves.throw_cable ?? true) && c.flames.base_effect && !this.eyesReplace, effect2, c.size,
      effectsets.setOf(auraSet(c))?.castid ?? (this.powerAuraOff() ? auraparts.NO_AURA : null)))
  }

  picture(slot: string): RgbaImage | null {
    const body = this.c.files.get(`ui/${slot}.png`)
    return body ? readImage(body) : null
  }

  ui() {
    const c = this.c, base = this.base, src = this.src
    const P = ui.P
    const sets = this.r.sets, adds = new Map<string, Uint8Array>()
    let voice: number | null = null
    const own = voiceFile(c)
    if (own) {
      const body = c.files.get(own)
      if (!body) throw new LabError(`the sound file ${own} is missing`)
      const d = readDsp(body, MAX_VOICE_SECONDS), slot = this.selectId - ui.NEW_ID
      voice = sounds.FIRST_VOICE + slot
      sets.set(sounds.MENU_BANK, sounds.addVoice(src.entry(sounds.MENU_BANK), slot, d))
      this.note(`menu selection sound: ${(d.samples / d.rate).toFixed(2)} s`)
    } else if (c.ui.ready_voice) {
      const values = ui.sfxValues(src.entry(P + 'main.big'))
      if (!values.has(c.ui.ready_voice)) throw new LabError(`the game has no select-screen voice ${c.ui.ready_voice}`)
      voice = values.get(c.ui.ready_voice)!
    }
    const id = this.selectId
    sets.set(P + 'screens/clashCharSelect.big', ui.patchCharselect(src.entry(P + 'screens/clashCharSelect.big'), voice, id))
    const tiles = [this.picture('tile'), this.picture('tile_selected')]
    if (tiles[0] && !tiles[1]) tiles[1] = tiles[0]
    const thumbs = src.entry(P + 'screens/clashCharSelect_thumbs.big')
    sets.set(P + 'screens/clashCharSelect_thumbs.big', ui.patchThumbs(thumbs, base.selectId, tiles[0] ? [tiles[0], tiles[1]!] : null, id))
    for (const name of ['main.big', 'mainBE.big']) sets.set(P + name, ui.patchMain(src.entry(P + name), c.displayName, colorInt(c.nameColor), id))
    if (c.ui.background) sets.set(P + ui.BACKGROUND, ui.patchBackground(src.entry(P + ui.BACKGROUND), colorInt(c.ui.background), id))
    this.hud()
    const ready = this.picture('select_ready')
    if (ready === null) {
      for (const [name, data] of portraits.renamed(src, base.selectId, id)) (src.has(name) ? sets : adds).set(name, data)
      this.note(`no select-screen portrait: ${base.label}'s portraits are used`)
    } else {
      for (const [k, v] of this.selectPortrait(ready)) (src.has(k) ? sets : adds).set(k, v)
      for (const alt of [false, true]) {
        const name = portraits.archiveName('cvs', id, alt)
        ;(src.has(name) ? sets : adds).set(name, portraits.loadingArchive(src, this.strips(ready, alt), alt, id))
      }
    }
    this.uiAdds = adds
  }

  selectPortrait(ready: RgbaImage): Map<string, Uint8Array> {
    const c = this.c
    const layout = new portraits.SelectLayout(this.src)
    const poses = new Map(portraits.POSES.map((pose) => [pose, posePicture(c, pose, ready, pose === 'ready' ? ready : this.picture(`select_${pose}`))]))
    return new Map([[portraits.archiveName('c', this.selectId), layout.build(poses, c.ui.fade ?? portraits.FADE, this.selectId)]])
  }

  strips(ready: RgbaImage, alt: boolean): RgbaImage[] {
    let own = alt ? [this.picture('load_wide_alt'), this.picture('load_narrow_alt')] : [this.picture('load_wide'), this.picture('load_narrow')]
    if (alt && !own.every(Boolean)) own = [this.picture('load_wide'), this.picture('load_narrow')]
    const sizes = portraits.stripSizes(this.src, alt)
    if (own.every(Boolean) && sizes.length === own.length && own.every((im, i) => im!.width === sizes[i][0] && im!.height === sizes[i][1])) return own as RgbaImage[]
    const sel = this.c.ui.select
    const p = (alt ? sel.readyalt : sel.ready) ?? sel.ready ?? defaultPlacement(ready)
    const altPic = alt ? this.picture('select_readyalt') : null
    const pic = altPic ?? ready
    const scale = this.c.ui.strip_scale || 3.0 * p.scale
    return portraits.stripCrop(this.src, pic, p.anchor, scale, alt)
  }

  hud() {
    const c = this.c, base = this.base, src = this.src
    const n = c.internalName.toLowerCase(), b = base.hudName
    const icon = this.picture('hud'), rage = this.picture('hud_rage')
    const iconAlt = this.picture('hud_alt'), rageAlt = this.picture('hud_alt_rage')
    const added: [string, [string, RgbaImage | null]][] = [
      [`plr_${n}`, [`plr_${b}`, icon]],
      [`plr_${n}_rage`, [`plr_${b}_rage`, rage ?? icon]],
      [`plr_alt${n}`, [`plr_alt${b}`, iconAlt ?? icon]],
      [`plr_alt${n}_rage`, [`plr_alt${b}_rage`, rageAlt ?? rage ?? iconAlt ?? icon]],
    ]
    const pics = new Map<string, [string, RgbaImage]>()
    const copies = new Map<string, string>()
    for (const [k, [tmpl, im]] of added) {
      if (im !== null) pics.set(k, [tmpl, im])
      else copies.set(k, tmpl)
    }
    const banner = c.ui.banner ?? true ? this.picture('banner') : null
    for (const lang of R.LANGS) {
      const name = `HUD/hud${lang}.1.gsh`
      this.r.sets.set(name, ui.addBankImages(src.entry(name), pics, copies))
      if (banner !== null) {
        const name2 = `HUD/hud${lang}.2.gsh`
        const tmpl = `ovr_${b}${lang}`
        const size = ui.bankImageSize(src.entry(name2), tmpl)
        if (size === null) {
          this.note(`no ${lang} banner to copy for ${base.label}`)
          continue
        }
        const im = banner.width === size[0] && banner.height === size[1] ? banner : fitBanner(banner, size)
        this.r.sets.set(name2, ui.addBankImages(src.entry(name2), new Map([[`ovr_${n}${lang}`, [tmpl, im]]])))
      }
    }
    if (copies.size) this.note(`HUD portraits not supplied (${[...copies.keys()].sort().join(', ')}): ${base.label}'s are used`)
  }
}

// Whether the character gets its own motion set and animation bundles (Builder.motions).
export function ownMotions(c: Character): boolean {
  return Boolean(effectsets.setOf(auraSet(c))?.events.length) || gunOf(c) !== null || c.baseMoves.throw_reach !== undefined || c.baseMoves.holster !== undefined || c.baseMoves.grip !== undefined || throwsDamage(c) || Object.keys(c.moves).length > 0 || Object.keys(c.moveAnims).length > 0 || Object.keys(c.moveReach).some((id) => !reach.PULLS.includes(id)) || c.moveIdle.length > 0 || c.size !== 1 || boneShots(c) || c.projectile.remove || c.baseMoves.no_throw !== undefined || airThrows(c) || launchesBaton(c) || c.grenade !== null || c.shot !== null
}

export const boneShots = (c: Character): boolean => c.projectile.on && c.projectile.from === 'bone'
export const noShots = (c: Character): moves.NoShots | null =>
  c.projectile.remove ? { melee: c.projectile.melee, keep: changedMoves(c) } : null
const changedMoves = (c: Character) => [...new Set([...Object.keys(c.moves), ...Object.keys(c.moveAnims), ...c.moveIdle, ...Object.keys(c.moveReach)])]
export const noThrow = (c: Character): moves.NoShots | null =>
  c.baseMoves.no_throw ? { melee: c.baseMoves.no_throw === 'attack_far', keep: changedMoves(c) } : null
export const laserOf = (c: Character) => c.zButton?.laser ?? null

export const gunSide = (c: Character): holster.Side => (gunOf(c)?.side === 'left' ? 'L' : 'R')
export const gunSwaps = (c: Character): boolean => gunOf(c)?.swap !== undefined

// The holster prop's middle, the gun's shape, and the middle of what swaps into the gun's holster.
export function propShape(c: Character, baseModel: ngmtool.Model, body: string, tris: Map<number, Tri[]>, sk: Skeleton): [ngbtool.Vec3 | null, gun.Geometry | null, ngbtool.Vec3 | null] {
  if (!gunOf(c)) return [c.baseMoves.holster ? holster.center(tris.values()) : null, null, null]
  const prop = gun.prop(baseModel, body, gunSide(c))
  const swap = gunSwaps(c) ? holster.center(tris.values(), gun.swapBone(baseModel, body, gunSide(c))) : null
  return [holster.center(tris.values(), prop.bone), gun.geometry(tris.values(), prop.bone, sk.nodes[prop.hand!].pos), swap]
}

export function onBackPlan(c: Character, center: ngbtool.Vec3 | null, grip: holster.Prop | null = null): holster.Plan | null {
  const h = c.baseMoves.holster
  return h && center ? { ...h, center, ...(grip ? { prop: grip } : {}) } : null
}

export const shieldBone = (c: Character) => (c.baseMoves.grip?.hand === 'left' ? basemoves.LEFT_BATON : basemoves.BATON)
export const gripCenterOf = (c: Character, tris: Map<number, Tri[]>): ngbtool.Vec3 | null => (c.baseMoves.grip ? holster.center(tris.values(), basemoves.BATON) : null)

// In the left hand, what is fixed to the baton is drawn on the left forearm prop, and the baton (its hit volume) follows its middle.
export function gripPropOf(c: Character, baseModel: ngmtool.Model, body: string, center: ngbtool.Vec3 | null): holster.Prop | null {
  const g = c.baseMoves.grip
  if (!g || !center) return null
  const side: holster.Side = g.hand === 'left' ? 'L' : 'R'
  const hand = new Skeleton(baseModel, body).node(`${side}.hand`)
  if (hand === undefined) throw new LabError(`the skeleton has no ${g.hand} hand to hold the baton`)
  const grip = { position: g.position, rotation: g.rotation, center }
  if (side === 'R') return { bone: basemoves.BATON, anchor: holster.CHEST, side, hand, grip }
  if (basemoves.LEFT_BATON >= baseModel.nodes.length) throw new LabError(`the skeleton has no game bone ${basemoves.LEFT_BATON} to hold the baton in the left hand`)
  return { bone: basemoves.LEFT_BATON, anchor: holster.CHEST, side, hand, grip, twin: basemoves.BATON }
}

export function gripTris(c: Character, tris: Map<number, Tri[]>): Map<number, Tri[]> {
  if (c.baseMoves.grip?.hand !== 'left') return tris
  const to = basemoves.LEFT_BATON
  const moved = (w: [number, number][]): [number, number][] => w.map(([b, x]) => [b === basemoves.BATON ? to : b, x])
  return new Map([...tris].map(([slot, list]) => [slot, list.map((t) => t.map((v): Tri[number] => [v[0], v[1], v[2], moved(v[3])]) as Tri)]))
}

// The shot's donor, on the side of the prop's hand.
export function propShotDonor(c: Character): projectileswap.Donated {
  const ps = c.shot!, hand = c.props.find((p) => p.bone === ps.prop)?.hand ?? 'right'
  return { base: ps.projectile, color: ps.color, alt_color: ps.alt_color, from: 'bone', bone: `${hand === 'left' ? 'L' : 'R'}.hand` }
}

// The shot's prop's muzzle: its far end from the hand that holds it as modeled.
function propShotGeometry(c: Character, sk: Skeleton, tris: Map<number, Tri[]>, label: string): gun.Geometry {
  const ps = c.shot!, held = c.props.find((p) => p.bone === ps.prop)
  if (!held) throw new LabError(`the shot is fired from game bone ${ps.prop}, and no prop is on that bone`)
  if (!props.isPropBone(sk, ps.prop)) throw new LabError(`the shot's game bone ${ps.prop} is not one of ${label}'s prop bones (${props.propBones(sk).join(', ')})`)
  const hand = sk.node(`${held.hand === 'left' ? 'L' : 'R'}.hand`)
  if (hand === undefined) throw new LabError(`the skeleton has no ${held.hand} hand to hold the shot's prop`)
  return gun.geometry(tris.values(), ps.prop, sk.nodes[hand].pos as ngbtool.Vec3)
}

const uniqueModels = (list: ngmtool.Model[]) => list.filter((m, i) => list.findIndex((x) => x.name.toLowerCase() === m.name.toLowerCase()) === i)

export function propPlanOf(p: Character['props'][number], sk: Skeleton, label: string, center: ngbtool.Vec3): props.Plan {
  if (!props.isPropBone(sk, p.bone)) {
    const free = props.propBones(sk)
    throw new LabError(`game bone ${p.bone} is not a prop bone of ${label}${free.length ? `: pick one of ${free.join(', ')}` : ' (its skeleton has none)'}`)
  }
  const handOf = (side: GunSide) => {
    const n = sk.node(`${side === 'left' ? 'L' : 'R'}.hand`)
    if (n === undefined) throw new LabError(`the skeleton has no ${side} hand to hold a prop`)
    return n
  }
  const anchor = sk.node(p.anchor)
  if (anchor === undefined) throw new LabError(`the skeleton has no ${p.anchor} bone to holster a prop on`)
  const moves = Object.fromEntries(Object.entries(p.moves).map(([id, g]) => [id, g && { position: g.position, rotation: g.rotation, ...(g.hand ? { hand: handOf(g.hand) } : {}) }]))
  return { bone: p.bone, hand: handOf(p.hand), anchor, holster: p.holster, center, moves }
}

export function gunPlanOf(c: Character, baseModel: ngmtool.Model, body: string, center: ngbtool.Vec3 | null, geometry: gun.Geometry | null,
  swapCenter: ngbtool.Vec3 | null = null): gun.Plan | null {
  const g = gunOf(c)
  if (!g || !center || !geometry || (g.swap && !swapCenter)) return null
  const { place, position, rotation } = g.holster
  const prop = gun.prop(baseModel, body, gunSide(c), place)
  const swap = g.swap && swapCenter ? { ...g.swap, center: swapCenter, bone: gun.swapBone(baseModel, body, gunSide(c)) } : null
  const burst = g.burst ? { pellets: g.burst.pellets, spread: g.burst.spread, cooldown: g.burst.cooldown, reload: null } : null
  return { place, holster: { position, rotation, center, prop }, swap, geometry, sound: g.sound ?? null, bullets: g.bullets, automatic: g.automatic, burst }
}

export const pulls = (c: Character): boolean => rangeGrabs(c) && reach.PULLS.some((id) => c.moveReach[id])

// The baton, when the pickup's arm isn't holding it.
export function pullStay(c: Character, limb: reach.Limb, ids: string[]): D.PullStay | null {
  const { holster: h, grip } = c.baseMoves
  const left = grip?.hand === 'left', arm = limb === 'left_arm'
  const stays = (id: string) => ids.includes(id) && ((left && !arm) || (Boolean(h) && left === arm && (gunOf(c) !== null || !h!.drawn?.[id])))
  const ground = stays('WirePull'), fly = stays('WirePullFly')
  return ground || fly ? { bone: arm ? basemoves.LEFT_BATON : basemoves.BATON, ground, fly } : null
}

// A stretched hit that comes back from where it lands needs RETURN_ABILITY and main.dol's mirrored skip.
export const stretchReturns = (c: Character) => reach.RETURNS.some((id) => c.moveReach[id])
export const mirrors = (c: Character) => longThrows(c) || stretchReturns(c)
export const airThrowCharacter = (c: Character): D.AirThrowCharacter => ({ internal: c.internalName, drop: basemoves.AIM_FROM * c.size - basemoves.AIM_AT })
export const airThrowPlan = (c: Character): moves.AirThrow | null => (c.baseMoves.air_throw ? { reach: ricochets(c) ? undefined : c.baseMoves.air_throw_reach } : null)
export const splitsCharge = (c: Character) => c.gameplay.energy_regen !== undefined || c.gameplay.energy_charge !== undefined
export const throwsDamage = (c: Character) => c.gameplay.attack_damage_throw !== undefined
export const impersonates = (c: Character) => Boolean(c.zButton?.impersonate && Object.values(c.zButton.impersonate).some(Boolean))

// Whether stretched moves' own lines are recolored, which takes the character's tuning file.
export const paintsReach = (c: Character) => Object.keys(c.moveReach).some((id) => !reach.JUMPS.includes(id)) && (c.moveLines.color !== null || c.moveLines.alt_color !== null)

export function ownSounds(c: Character): boolean {
  return Object.keys(c.sounds).length > 0
}

export function zCharacters(chars: Character[]): D.ZCharacter[] {
  return chars.flatMap((c) => {
    const z = c.zButton
    if (!z) return []
    const st = z.stats ?? {}
    return [{
      internal: c.internalName, seconds: z.requires.energy?.seconds ?? 0, regen: z.requires.energy?.regen ?? false,
      undetected: z.stealth?.undetected ?? false, untouchable: z.stealth?.untouchable ?? false, visible: z.stealth?.visible ?? 1,
      costume: z.costume !== null, staged: z.costume !== null && damageStages(c).length > 0, damage: damage.KEYS.map((k) => st[k] ?? null), taken: st.damage_taken ?? null, lift: st.lift ?? null,
      run: st.run_speed ?? null, sprint: st.sprint_speed ?? null,
      size: z.size, slow: z.bullet, gun: z.gun !== null, laser: Boolean(z.laser), impersonate: z.impersonate,
    }]
  })
}

// The characters whose costumes change with their health, and where their parts' blocks are (Builder.buildModel lays them out).
export function healthCharacters(chars: Character[], target: BuildTarget = GAMECUBE): D.HealthCharacter[] {
  return chars.flatMap((c) => {
    const stages = damageStages(c)
    if (!stages.length) return []
    const z = c.zButton?.costume || ghostTwinned(c, target) ? 1 : null
    return [{ internal: c.internalName, stages: stages.map(([, f]) => f), kept: z === null ? 1 : 2, z }]
  })
}

export function wallDives(chars: Character[]): D.WallDiveCharacter[] {
  return chars.flatMap((c) => {
    const range = wallDiveRange(c)
    return range === null ? [] : [{ internal: c.internalName, range }]
  })
}

// The gameplay fields that go in the character's own tuning file.
export function tuningFields(c: Character): Record<string, unknown> {
  const out: Record<string, unknown> = Object.fromEntries(Object.entries(c.gameplay).filter(([k]) => (k in tuning.FIELDS && (glides(c) || !(k in tuning.GLIDE_FIELDS)) && (k !== 'pickup_range' || rangeGrabs(c))) || k === 'damage_taken' || k === 'energy_charge' || k === damage.THROW_KEY))
  if (c.baseMoves.throw_reach !== undefined) out.throw_reach = c.baseMoves.throw_reach
  const far = c.moveReach.SuperAttackFar?.distance
  if (far !== undefined) out.throw_reach = far
  return out
}

// A select-screen pose's picture and placement, READY's when it has none of its own
export function posePicture(c: Character, pose: Pose, ready: RgbaImage, own: RgbaImage | null): [RgbaImage, number, [number, number], portraits.Rgba | null] {
  const sel = c.ui.select, picture = own ?? ready
  const p = sel[pose] ?? (pose === 'rest' && own ? defaultPlacement(own) : (sel.ready ?? defaultPlacement(ready)))
  return [picture, p.scale, p.anchor, p.glow ? glowRgba(p.glow) : null]
}

export function defaultPlacement(picture: RgbaImage): Placement {
  const bbox = picture.bbox() ?? [0, 0, picture.width, picture.height]
  const scale = 330.0 / Math.max(1, bbox[3] - bbox[1])
  return { scale, anchor: [(bbox[0] + bbox[2]) / 2.0, bbox[1] + (bbox[3] - bbox[1]) * 0.12], glow: null }
}

export function fitBanner(im: RgbaImage, size: [number, number]): RgbaImage {
  const [w, h] = size
  const k = Math.min(w / im.width, h / im.height)
  const small = resizeLanczos(im, Math.max(1, Math.trunc(im.width * k)), Math.max(1, Math.trunc(im.height * k)))
  const out = new RgbaImage(w, h)
  out.paste(small, Math.floor((w - small.width) / 2), Math.floor((h - small.height) / 2))
  return out
}

export interface PatchOutput {
  sink: Sink
  freeSpace?: number
}

export async function patch(source: GameSource, character: Character, out: PatchOutput, progress: Progress = () => {}, isVerified = false, model?: Model): Promise<Result> {
  return write(source, out, progress, isVerified, () => new Builder(source, character, progress, model).build())
}

export async function write(source: GameSource, out: PatchOutput, progress: Progress, isVerified: boolean, build: () => Result): Promise<Result> {
  if (out.freeSpace !== undefined && out.freeSpace < GC_DISC_SIZE + (64 << 20)) throw new LabError('not enough free space (a patched disc takes 1.4 GB)')
  if (!isVerified) {
    progress('Checking the source disc')
    source.verify((done, total) => progress('Checking the source disc', done, total))
  }
  const r = build()
  const repack = planRepack(source, r.sets, r.adds)
  let bigTotal = 0
  for (const [, , size] of repack.plan) bigTotal += size
  let written = 0
  progress('Writing', 0, bigTotal)
  await writeIso(out.sink, source.disc, r.dol!, new Map<string, Uint8Array | { size: number; write: (s: Sink) => Promise<void> }>([
    ['CLASH.BH', repack.bh],
    ['CLASH.BIG', { size: repack.total, write: async (s: Sink) => { await writeBig(source, repack, s, (n) => { written += n; progress('Writing', written, bigTotal) }) } }],
  ]))
  return r
}

export function report(characters: Character | Character[], result: Result): string {
  const chars = Array.isArray(characters) ? characters : [characters]
  const lines = ['ImperfectLab patch report', '']
  for (const c of chars) lines.push(`Character: ${c.displayName} (${c.internalName}), base ${R.label(c.base)}`)
  lines.push('')
  if (chars.length === 1) lines.push('main.dol: roster record 19, select-screen limits 18 -> 19')
  else lines.push(`main.dol: roster records 19 to ${18 + chars.length} in a new data section, select-screen limits 18 -> ${18 + chars.length}`, `main.dol: arena starts at 0x${D.arenaLo(result.dol!).toString(16).toUpperCase()}`)
  if (chars.some(mirrors)) lines.push('main.dol: fn_8019DB24 mirrors a long throw\'s or stretch\'s return on a hit')
  if (chars.some(throwReturns)) lines.push('main.dol: fn_800E7A4C brings a thrown baton back on a fighter hit, as on a prop')
  if (chars.some(ricochets)) lines.push('main.dol: the thrown baton flies as a projectile, and each bounce (fn_8009EA20, fn_8009EE60) sends it to another target or home')
  if (chars.some(glides)) lines.push('main.dol: fn_800C0F48, fn_800CBF20, fn_800D3398 and fn_800D3DC0 turn flight into a glide for actors with ability 0x80000: no take-off from the ground or while rising, no climb, a steady sink, flying on through the super air ranged attack, and a landing')
  if (chars.some(airThrows)) lines.push('main.dol: fn_800DDCB4 aims the air throw\'s super jump attack at the opponent\'s height, and event 0x7F clears that aim')
  if (chars.some(splitsCharge)) lines.push('main.dol: fn_8009D71C adds tuning field 245 to the energy recharge rate while holding R')
  if (chars.some(throwsDamage)) lines.push('main.dol: fn_800E1788 reads tuning field 217 for an animation\'s damage event with param 5 (the baton throw)')
  if (chars.some(ownSounds)) lines.push('main.dol: fn_80114420 loads a new character\'s own sound bank, and one bank per type ID')
  if (chars.some((c) => c.zButton)) {
    const names: [keyof NonNullable<Character['zButton']>, string][] = [['stealth', 'Stealth Mode'], ['costume', 'Costume Change'], ['stats', 'Stat Change'], ['size', 'Change Size'], ['bullet', 'Bullet Time'], ['laser', 'Laser Beam'], ['impersonate', 'Impersonation']]
    const used = names.filter(([k]) => chars.some((c) => c.zButton?.[k])).map(([, label]) => label)
    lines.push(`main.dol: Z is bound for every human player; fn_80137494, fn_80148B50 and fn_80132838 are rewritten to run ${used.join(', ')}, hooked from fn_800FB944, fn_80085F4C, fn_800E07A4, fn_80150200, fn_80461948, fn_8014F8BC, fn_801A479C, fn_801AF790, fn_80094E04, fn_80074814, fn_800748A4, fn_80061A10, fn_800BD2D0 and fn_800BD3A8; fn_800B1884 and fn_80086C80 are rewritten in place`)
  }
  if (chars.some((c) => c.zButton?.laser)) lines.push('main.dol: a new text section fires the Z laser beam, hooked from fn_80074954 and fn_800CC1D4, and the dyngeom effects\' length getter (fn_803F85C8 in the vtable at 0x8050F168)')
  if (chars.some(impersonates)) lines.push('main.dol: a new text section runs Z\'s Impersonation, hooked from fn_800FB944 (in place of the Z actions\' hook), fn_800B1884, fn_800B18EC, fn_800ACD20, fn_8010CDCC, fn_80097614, fn_80097CE8, fn_8019C75C, fn_8019D128, fn_8019CEA0, fn_80024D78 and fn_8001A7BC')
  if (chars.some((c) => damageStages(c).length)) lines.push('main.dol: a new text section changes each fighter\'s costume textures with its health, hooked from fn_801A479C')
  if (chars.some(cel.hasAny)) lines.push('main.dol: fn_8023BC54 draws a material whose texture2 is named cel_* with cel shading')
  if (chars.some(cloth.writesDepth)) lines.push('main.dol: fn_8022AB50 makes a material whose texture is named clothz* write depth and repeat its texture')
  if (chars.some(cloth.writesDepth)) lines.push('main.dol: a new text section joins enhanced cloth into one sheet and keeps it out of the body, hooked from fn_803C2CB4 and fn_803C1A8C')
  const cache = result.dol ? D.readEffectCache(result.dol) : null
  if (cache && cache !== nfxtool.CACHE_SIZE) lines.push(`main.dol: effect cache ${nfxtool.CACHE_SIZE} -> ${cache} bytes`)
  const sorted = (m: Map<string, Uint8Array>) => [...m].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  for (const [k, v] of sorted(result.sets)) lines.push(`changed: ${k} (${v.length} bytes)`)
  for (const [k, v] of sorted(result.adds)) lines.push(`added:   ${k} (${v.length} bytes)`)
  lines.push('', ...result.notes)
  for (const c of chars) {
    const credits = c.credits
    if (credits.author || credits.assets.length) {
      lines.push('', `Credits${chars.length > 1 ? ` (${c.displayName})` : ''}: ${credits.author}`)
      for (const a of credits.assets) lines.push(`  ${a.what} by ${a.by} (${a.license}) ${a.url}`)
    }
  }
  return lines.join('\n') + '\n'
}