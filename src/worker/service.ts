import { sha256 } from '@noble/hashes/sha2.js'
import * as dsp from '../core/audio/dspadpcm'
import { toHex } from '../core/bytes'
import { type Batch, buildBatch, checkBatch } from '../core/build/batch'
import * as cutscenes from '../core/build/cutscenes'
import { airThrowPlan, Builder, glowRgba, gripCenterOf, gripPropOf, gripTris, gunPlanOf, noShots, onBackPlan, patch, type Progress, propShape, report, type Result, WIRE, write } from '../core/build/patch'
import * as auraparts from '../core/build/auraparts'
import * as budget from '../core/build/budget'
import * as cel from '../core/build/cel'
import * as effects from '../core/build/effects'
import * as effectsets from '../core/build/effectsets'
import * as eyes from '../core/build/eyes'
import * as cloth from '../core/build/cloth'
import * as glint from '../core/build/glint'
import * as gun from '../core/build/gun'
import * as props from '../core/build/props'
import { animGlb, animsOf, ClipFile, guessTurn, parseChoice, stateClips, type Timing, type Travel } from '../core/build/moveanim'
import * as moveexport from '../core/build/moveexport'
import * as reach from '../core/build/reach'
import { patchSecret, type SecretOptions, secretReport } from '../core/build/secret'
import * as moves from '../core/build/moves'
import * as portraits from '../core/build/portraits'
import * as laser from '../core/build/laser'
import * as projectileswap from '../core/build/projectileswap'
import * as selectpanel from '../core/build/selectpanel'
import * as sounds from '../core/build/sounds'
import * as tuning from '../core/build/tuning'
import * as ui from '../core/build/ui'
import { LabError } from '../core/errors'
import { type FolderDisc, folderDisc, ImageDisc, type ReadAt, type Sink } from '../core/game/disc'
import * as R from '../core/game/roster'
import { menuCity } from '../core/game/menuart'
import { GameSource } from '../core/game/source'
import { decodePng, encodePng } from '../core/image/png'
import { resizeNearest } from '../core/image/resample'
import { RgbaImage, tinted } from '../core/image/rgba'
import * as asftool from '../core/mnroi/asftool'
import * as gshtool from '../core/mnroi/gshtool'
import * as ngmtool from '../core/mnroi/ngmtool'
import * as bundle from '../core/model/bundle'
import { Fit, type MaterialSlots, type Tri } from '../core/model/fit'
import { type ImageDecoder, Model } from '../core/model/glb'
import * as mapping from '../core/model/mapping'
import { Skeleton } from '../core/model/skeleton'
import * as imperfect from '../core/package/imperfect'
import { baseMeshes, type BoneLine, clothMeshes, costumeImage, damageImages, envImage, fittedMeshes, gameBones, grippedTris, holsteredTris, materialImages, type MeshData, pointMeshes, sourceBones, sourceMeshes, textureImage } from '../core/preview'
import type { BaseDetails, BaseInfo, CheckResult, ComposeArgs, DiscInfo, ImportedAnimations, ImportedModel, BatchCheckResult, LayoutInfo, ModelInfo, MovePreview, PreviewResult } from './protocol'

const DEFAULT_SIZES: Record<string, [number, number]> = {
  tile0: [64, 32], tile1: [64, 32], hud: [64, 64], strip0: [128, 256], strip1: [32, 256], strip0_alt: [128, 256], strip1_alt: [32, 256],
}


function shrink(im: RgbaImage | null, side: number): RgbaImage | null {
  if (!im) return null
  const k = Math.min(1, side / Math.max(im.width, im.height))
  return k < 1 ? resizeNearest(im, Math.max(1, Math.round(im.width * k)), Math.max(1, Math.round(im.height * k))) : im.copy()
}

function previewTextures(meshes: MeshData[]): MeshData[] {
  const seen = new Map<RgbaImage, RgbaImage | null>()
  const fresh = (im: RgbaImage | null) => {
    if (!im) return null
    if (!seen.has(im)) seen.set(im, shrink(im, 512))
    return seen.get(im)!
  }
  return meshes.map((m) => (m.image || m.env ? { ...m, image: fresh(m.image), env: fresh(m.env) } : m))
}

// States the motion build reads from other moves.
const READ_STATES = ['stand', 'attackfar', 'walk', 'run']

export function previewScope(c: imperfect.Character, move: moves.Move): imperfect.Character {
  const states = new Set([...move.states.map((s) => s.toLowerCase()), ...READ_STATES])
  const near = (id: string) => moves.MOVE_IDS.get(id)?.states.some((s) => states.has(s.toLowerCase())) ?? true
  const keep = <T>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).filter(([id]) => near(id)))
  return { ...c, moves: keep(c.moves), moveAnims: keep(c.moveAnims), moveReach: keep(c.moveReach), moveIdle: c.moveIdle.filter(near) }
}

export function defaultMaterials(model: Model): imperfect.Material[] {
  const used = [...new Set(model.prims.map((p) => p.material).filter((m): m is number => m !== null))].sort((a, b) => a - b)
  const pow2 = (d: number) => Math.min(512, 1 << Math.max(3, 32 - Math.clz32(Math.max(8, d) - 1)))
  return used.map((i, k) => {
    const mat = model.materials[i]
    let size: [number, number] = [256, 256]
    if (mat.image !== null) {
      try {
        const im = model.image(mat.image)
        size = [pow2(im.width), pow2(im.height)]
      } catch {
        // keep the default size
      }
    }
    return imperfect.newMaterial(i, mat.name, true, k === 0 ? '' : `_m${k}`, size)
  })
}

export function modelInfo(m: Model): ModelInfo {
  return {
    joints: m.joints.map((j) => ({ name: j.name, parent: j.parent, pos: j.pos })),
    weighted: [...m.weighted()],
    materials: m.materials.map((x) => ({ name: x.name, image: x.image })),
    triangles: m.triangleCount(),
  }
}

// The laser's, the gun's, the grenade's, the blood's and the baton's effect bytes on this disc.
const figures = new WeakMap<GameSource, budget.Figures>()
export function effectFigures(src: GameSource): budget.Figures {
  let out = figures.get(src)
  if (!out) {
    try {
      out = budget.figures(budget.measure(() => new effects.Effects(src.entry('Misc/game.nfx'))), imperfect.defaultLaser())
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      out = { laser: [0, 0], gun: [0, 0, 0], grenade: 0, blood: { one: 0, two: 0, hidden: 0, half: 0 }, baton: { plain: 0, one: 0, two: 0, hidden: 0 } }
    }
    figures.set(src, out)
  }
  return out
}

export class Service {
  source: GameSource | null = null
  private templates: R.Templates | null = null
  private bases = new Map<string, R.BaseCharacter>()
  private skeletons = new Map<string, Skeleton | null>()
  private model: Model | null = null
  private modelBytes: Uint8Array | null = null
  private layoutCache: portraits.SelectLayout | null = null
  private pictures = new Map<string, RgbaImage>()
  private batchBuild: { token: number; result: Result } | null = null
  private batchTokens = 0
  private motionCache = new Map<string, moves.MotionFiles>()
  private clipKeys = new WeakMap<Uint8Array, string>()
  private motionModel: Model | null = null
  private clipFiles = new Map<string, ClipFile>()
  private envs = new Map<string, RgbaImage>()
  private clothStock: RgbaImage | null = null
  decoder: ImageDecoder | null = null

  openDisc(disc: ImageDisc | FolderDisc): DiscInfo {
    const src = new GameSource(disc)
    this.source = src
    this.batchBuild = null
    this.clothStock = null
    this.templates = null
    this.bases.clear()
    this.skeletons.clear()
    this.envs.clear()
    this.layoutCache = null
    return { name: disc.name, gameId: disc.gameId }
  }

  openImage(r: ReadAt, name: string): DiscInfo {
    return this.openDisc(new ImageDisc(r, name))
  }

  openFolder(entries: Map<string, ReadAt>, name: string): DiscInfo {
    return this.openDisc(folderDisc(entries, name))
  }

  private src(): GameSource {
    if (!this.source) throw new LabError('choose your game disc first')
    return this.source
  }

  verify(progress: Progress) {
    this.src().verify((done, total) => progress('Checking the disc', done, total))
  }

  private base(key: string): R.BaseCharacter {
    let b = this.bases.get(key)
    if (!b) {
      this.templates ??= new R.Templates(this.src().entry('Misc/Global.not'))
      b = new R.BaseCharacter(this.src(), key, this.templates)
      this.bases.set(key, b)
    }
    return b
  }

  private skeleton(key: string): Skeleton | null {
    if (!this.skeletons.has(key)) {
      try {
        this.skeletons.set(key, Skeleton.ofBase(this.base(key)))
      } catch (e) {
        if (!(e instanceof LabError)) throw e
        this.skeletons.set(key, null)
      }
    }
    return this.skeletons.get(key)!
  }

  baseList(): BaseInfo[] {
    let hud: gshtool.Bank | null = null
    try {
      hud = gshtool.readGsh(this.src().entry('HUD/hudENG.1.gsh'))
    } catch {
      hud = null
    }
    return R.keys().map((key) => {
      try {
        const b = this.base(key)
        const sk = this.skeleton(key)
        const rec = hud?.records.get(`plr_${b.hudName}`)
        let icon: RgbaImage | null = null
        if (rec) {
          const pic = new gshtool.Picture(rec)
          const w = Math.min(pic.width, 52), h = Math.min(pic.height, 50) // every icon is the same size, and the content is only in the top left corner
          const full = pic.decode(rec)
          const data = new Uint8Array(w * h * 4)
          for (let y = 0; y < h; y++) data.set(full.subarray(y * pic.width * 4, (y * pic.width + w) * 4), y * w * 4)
          icon = new RgbaImage(w, h, data)
        }
        const [, models] = ngmtool.read(b.bundleFiles()[0])
        return {
          key, label: b.label, body: b.body, stats: b.stats, altStats: b.altStats, hudName: b.hudName, icon,
          skeleton: sk ? { body: sk.body, nodes: models[0].nodes.map(([a, bb, p, x]) => [a, bb, p, x]) } : null, error: null,
        }
      } catch (e) {
        if (!(e instanceof LabError)) throw e
        return { key, label: R.label(key), body: 'male', stats: [], altStats: [], hudName: '', icon: null, skeleton: null, error: e.message }
      }
    })
  }

  moveTravels(base: string): string[] {
    return moves.traveling(this.src(), this.base(base))
  }

  moveCatalog(): moves.Catalog {
    const src = this.src()
    return moves.catalog(src, new effects.Effects(src.entry('Misc/game.nfx')))
  }

  cutsceneCatalog(): cutscenes.Catalog {
    return cutscenes.catalog(this.src())
  }

  cutsceneEffects(base: string, c: cutscenes.EffectChoices): cutscenes.EffectFit {
    return cutscenes.effectFit(this.src(), base, c)
  }

  moveEffects(base: string, c: cutscenes.EffectChoices): Record<string, moves.MoveEffectFit> {
    const src = this.src(), b = this.base(base), set = effectsets.setOf(c.set ?? 'base')
    const fx = new effects.Effects(src.entry('Misc/game.nfx'))
    return moves.effectFit(src, b, c.moveEffects, c.moveLines, cutscenes.effectKs(src, b, c.cutscenes), () => fx.clone(), moves.movedEffects(src, b, c.moves), auraparts.silent(fx, new tuning.Tuning(src, b), b, c.off ?? [], set ? effectsets.replaced(set) : undefined))
  }

  cutscenePcm(base: string, kind: imperfect.CutsceneKind, key: string): [Int16Array[], number] {
    return cutscenes.pcm(this.src(), base, kind, key)
  }

  cutsceneAnimation(base: string, kind: imperfect.CutsceneKind, key: string): Uint8Array {
    return cutscenes.animationGlb(this.src(), base, kind, key)
  }

  checkCutsceneAnimation(base: string, kind: imperfect.CutsceneKind, key: string, glb: Uint8Array): string[] {
    return cutscenes.checkAnimation(this.src(), base, kind, key, glb)
  }

  // `channels` are already at asftool.RATE.
  encodeCutsceneAudio(channels: Int16Array[]): Uint8Array {
    return asftool.build(asftool.encode(channels))
  }

  decodeCutsceneAudio(data: Uint8Array): [Int16Array[], number] {
    const a = asftool.read(data)
    return [asftool.decode(a), asftool.info(a).rate]
  }

  soundCatalog(): sounds.Catalog {
    return sounds.catalog(this.src())
  }

  soundPcm(base: string, index: number): [Int16Array, number] {
    return sounds.pcm(this.src(), base, index)
  }

  voicePcm(name: string): [Int16Array, number] {
    return sounds.voicePcm(this.src(), name)
  }

  encodeSound(pcm: Int16Array, rate: number): Uint8Array {
    return dsp.writeDsp({ ...dsp.encode(pcm), rate, loop: null, loopContext: { ps: 0, hist1: 0, hist2: 0 } })
  }

  baseDetails(key: string): BaseDetails {
    const b = this.base(key), src = this.src()
    let gameplay: Record<string, number> = {}
    try {
      gameplay = new tuning.Tuning(src, b).gameplay()
    } catch (e) {
      if (!(e instanceof LabError)) throw e
    }
    const ab = b.abilities
    let nfx: effects.Effects | undefined
    const plans = (set: effectsets.EffectSet | null = null): Record<string, effects.TintPlan> => {
      try {
        nfx ??= new effects.Effects(src.entry('Misc/game.nfx'))
        return effects.tintPlans(src, b, set, nfx)
      } catch (e) {
        if (!(e instanceof LabError)) throw e
        return {}
      }
    }
    const tint = plans()
    const setTint = Object.fromEntries(Object.entries(effectsets.SETS).map(([k, set]) => [k, plans(set)]))
    let sizes: Record<string, [number, number]>
    try {
      const tiles = ui.tileSizes(src.entry(ui.P + 'screens/clashCharSelect_thumbs.big'))
      const strips = portraits.stripSizes(src), stripsAlt = portraits.stripSizes(src, true)
      sizes = { tile0: tiles[0], tile1: tiles[1], strip0: strips[0], strip1: strips[1], strip0_alt: stripsAlt[0], strip1_alt: stripsAlt[1] }
      const hud = ui.bankImageSize(src.entry('HUD/hudENG.1.gsh'), `plr_${b.hudName}`)
      const banner = ui.bankImageSize(src.entry('HUD/hudENG.2.gsh'), `ovr_${b.hudName}ENG`)
      if (hud) sizes.hud = hud
      if (banner) sizes.banner = banner
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      sizes = { ...DEFAULT_SIZES }
    }
    return {
      gameplay,
      lift: ab & 0x20 ? 'heavy' : ab & 0x10 ? 'medium' : 'light',
      wireSwing: ab & WIRE ? 'on' : 'off',
      hasWire: Boolean(ab & WIRE),
      health: R.u32(b.t.prop(b.plr, R.P_MAXHEALTH)) || 100,
      tint,
      setTint,
      alwaysOn: b.effect1,
      auraParts: this.auraParts(b, nfx),
      setParts: Object.fromEntries(Object.entries(effectsets.SETS).map(([k, set]) => [k, this.auraParts(b, nfx, effectsets.replaced(set))])),
      powerAura: auraparts.hasPowerAura(b),
      effects: effectFigures(src),
      sizes,
    }
  }

  tintPlans(key: string, off: string[], set = 'base'): Record<string, effects.TintPlan> {
    const src = this.src()
    try {
      return effects.tintPlans(src, this.base(key), effectsets.setOf(set), new effects.Effects(src.entry('Misc/game.nfx')), off)
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return {}
    }
  }

  private auraParts(b: R.BaseCharacter, nfx: effects.Effects | undefined, replaced?: Set<number>): BaseDetails['auraParts'] {
    if (!nfx) return []
    const src = this.src()
    try {
      const by = moves.effectMoves(src, b)
      return auraparts.parts(nfx, new tuning.Tuning(src, b), b, replaced).map((p) => ({ name: p.name, label: auraparts.label(p, by) }))
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return []
    }
  }

  private async decodeImages(m: Model) {
    await m.decodeWith(this.decoder)
  }

  async importModel(raw: Uint8Array): Promise<ImportedModel> {
    const full = new Model(raw)
    const keep = new Set(full.materials.map((m) => m.image).filter((i): i is number => i !== null))
    const slim = imperfect.slimGlb(raw, keep)
    const model = new Model(slim)
    await this.decodeImages(model)
    this.model = model
    this.modelBytes = slim
    return { slim, info: modelInfo(model), materials: defaultMaterials(model) }
  }

  async setModel(glb: Uint8Array | null): Promise<ModelInfo | null> {
    if (glb === null) {
      this.model = null
      this.modelBytes = null
      return null
    }
    if (this.modelBytes && this.modelBytes.length === glb.length && this.modelBytes.every((b, i) => b === glb[i])) return modelInfo(this.model!)
    const m = new Model(glb)
    await this.decodeImages(m)
    this.model = m
    this.modelBytes = glb
    return modelInfo(m)
  }

  private currentModel(): Model {
    if (!this.model) throw new LabError('import a model (.glb)')
    return this.model
  }

  autoMap(key: string): mapping.AutoMap | null {
    const sk = this.skeleton(key)
    if (!sk || !this.model) return null
    return mapping.autoMap(this.model, sk)
  }

  // The base's skeleton with the gun's bone, which it may lack, and the swap bone (gun.ts, rig).
  private gunSkeleton(key: string, side: imperfect.GunSide, swap: boolean): Skeleton {
    const base = this.base(key)
    return new Skeleton(gun.rig(ngmtool.read(base.bundleFiles()[0])[1][0], base.body, side === 'left' ? 'L' : 'R', swap), base.body)
  }

  private fitted(c: imperfect.Character): { m: Model; sk: Skeleton; f: Fit; included: imperfect.Character['materials']; tris: Map<number, Tri[]> } {
    const m = this.currentModel()
    const g = imperfect.gunOf(c)
    const sk = g && this.skeleton(c.base) ? this.gunSkeleton(c.base, g.side, g.swap !== undefined) : this.skeleton(c.base)
    if (!sk) throw new LabError(`${R.label(c.base)}'s skeleton is not supported yet; pick another base`)
    const f = new Fit(m, sk, c.mapping, c.overrides, c.fit.scale, c.fit.torso_squash ?? true, c.fit.flip, c.fit.floor_from_mesh ?? false)
    const included = c.materials.filter((x) => x.include)
    const slots: MaterialSlots = new Map()
    for (const x of c.materials) slots.set(x.gltfMaterial, [null, false])
    included.forEach((x, i) => slots.set(x.gltfMaterial, [i, x.twoSided, x.bind]))
    return { m, sk, f, included, tris: f.triangles(slots) }
  }

  private build(c: imperfect.Character, tris: Map<number, Tri[]>, included: imperfect.Character['materials']): PreviewResult['stats'] {
    const base = this.base(c.base)
    const ngm = base.bundleFiles()[0]
    const [, models] = ngmtool.read(ngm)
    const nidx = new bundle.NormalIndex(bundle.readNormals(this.src().entry('Misc/NormalTable.ngn')))
    const render = bundle.renderModel(models[0], new Map([...tris].map(([k, v]) => [k, [...v]])), nidx, 'x', included.map(() => 'm'), models[0].meshes[0][5])
    const [data] = bundle.buildNgm(ngm, render, new Map())
    return [render.meshes.length, render.indices.length / 3, data.length, ngm.length]
  }

  fitCheck(c: imperfect.Character): string | null {
    if (!this.model) return null
    try {
      const { included, tris } = this.fitted(c)
      this.build(c, tris, included)
      return null
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  preview(c: imperfect.Character, needBase: boolean): PreviewResult {
    const { m, sk, f, included, tris } = this.fitted(c)
    const base = this.base(c.base)
    const images = materialImages(m, c)
    const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
    const fitted = fittedMeshes(tris, bySlot, c.size)
    let stats: PreviewResult['stats']
    try {
      stats = this.build(c, tris, included)
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      stats = e.message
    }
    return {
      scale: f.S,
      flip: f.flip,
      fitted: previewTextures(fitted),
      source: previewTextures(sourceMeshes(m, c, f.flip)),
      base: needBase ? previewTextures(baseMeshes(this.src(), base)) : null,
      gameBones: gameBones(sk, c.size),
      sourceBones: sourceBones(m, f.flip),
      stats,
    }
  }

  holsterPreview(c: imperfect.Character, kind: 'baton' | 'gun' | 'swap' | 'grip' | 'prop' | 'propgrip' = 'baton', index = 0, move = ''): { meshes: MeshData[]; bones: BoneLine[] } | string {
    if (kind === 'prop' || kind === 'propgrip') {
      const p = c.props[index]
      if (!p) return 'the prop is gone'
      try {
        const { m, sk, included, tris } = this.fitted(c)
        const images = materialImages(m, c)
        const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
        let moved = tris
        c.props.forEach((q, i) => {
          if (kind === 'propgrip' && i === index) return
          const anchor = sk.node(q.anchor)
          if (anchor === undefined) throw new LabError(`the skeleton has no ${q.anchor} bone to holster a prop on`)
          moved = holsteredTris(moved, sk, q.holster, q.bone, anchor)
        })
        const grip = kind === 'propgrip' ? p.moves[move] : null
        const handPos = (side: imperfect.GunSide) => sk.nodes[sk.node(`${side === 'left' ? 'L' : 'R'}.hand`) ?? 0].pos as [number, number, number]
        if (grip) moved = grippedTris(moved, grip.hand && grip.hand !== p.hand ? props.otherHand(grip, handPos(p.hand), handPos(grip.hand)) : grip, p.bone)
        return { meshes: previewTextures(fittedMeshes(moved, bySlot, c.size)), bones: gameBones(sk, c.size) }
      } catch (e) {
        if (!(e instanceof LabError)) throw e
        return e.message
      }
    }
    if (kind === 'grip') {
      const grip = c.baseMoves.grip
      if (!grip) return 'the baton is held in Daredevil\'s grip'
      try {
        const { m, sk, included, tris } = this.fitted(c)
        const images = materialImages(m, c)
        const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
        return { meshes: previewTextures(fittedMeshes(grippedTris(tris, grip), bySlot, c.size)), bones: gameBones(sk, c.size) }
      } catch (e) {
        if (!(e instanceof LabError)) throw e
        return e.message
      }
    }
    const g = kind === 'baton' ? null : imperfect.gunOf(c), h = kind === 'baton' ? c.baseMoves.holster : kind === 'gun' ? g?.holster : g?.swap
    if (!h) return 'the holster is off'
    try {
      const { m, sk, included, tris } = this.fitted(c)
      const images = materialImages(m, c)
      const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
      const bone = g && (kind === 'gun' ? imperfect.gunBone : imperfect.swapBone)(c.base, g.side)
      const moved = g ? holsteredTris(tris, sk, h, bone!, gun.anchorOf(sk, g.holster.place)) : holsteredTris(tris, sk, h)
      return { meshes: previewTextures(fittedMeshes(moved, bySlot, c.size)), bones: gameBones(sk, c.size) }
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  private finishes(c: imperfect.Character, included: imperfect.Material[], alt: boolean): Map<number, [RgbaImage, number, boolean]> {
    const out = new Map<number, [RgbaImage, number, boolean]>()
    const strip = c.cel && cel.strip(c.cel, alt)
    included.forEach((x, i) => {
      if (strip && cel.shaded(c, x)) out.set(i, [strip, 1, true])
      if (!x.finish) return
      let env = this.envs.get(x.finish.envmap)
      if (!env) this.envs.set(x.finish.envmap, (env = envImage(this.src(), x.finish.envmap)))
      out.set(i, [env, x.finish.intensity, false])
    })
    return out
  }

  materialPreview(c: imperfect.Character, alt: boolean): { meshes: MeshData[]; bones: BoneLine[] } | string {
    try {
      const { m, sk, included, tris } = this.fitted(c)
      const images = materialImages(m, c)
      const bySlot = new Map(included.map((x, i) => {
        const im = images.get(x.gltfMaterial) ?? null
        return [i, im && alt ? costumeImage(im, x.alt, c.files) : im]
      }))
      return { meshes: previewTextures(fittedMeshes(tris, bySlot, c.size, this.finishes(c, included, alt))), bones: gameBones(sk, c.size) }
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  // The model with a dot at each glowing eye, in costume 1's color (costume 2's when costume 1 has none).
  eyesPreview(c: imperfect.Character): { meshes: MeshData[]; bones: BoneLine[]; focus: [[number, number, number], number] } | string {
    if (!c.eyes.on) return 'the glowing eyes are off'
    try {
      const { m, sk, included, tris } = this.fitted(c)
      const images = materialImages(m, c)
      const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
      const color = effects.hexAlpha(c.eyes.color) ? c.eyes.color : c.eyes.alt_color
      const at = eyes.positions(sk, c.eyes).map((p) => p.map((v) => v * c.size) as [number, number, number])
      const dots = pointMeshes(at, 0.012 * c.eyes.size * c.size, [...effects.hexRgb(color), 255])
      // framed on the head
      const head = sk.nodes[sk.node('head')!].pos.map((v) => v * c.size)
      const middle = [0, 1, 2].map((i) => (at[0][i] + at[1][i] + head[i]) / 3) as [number, number, number]
      return { meshes: [...previewTextures(fittedMeshes(tris, bySlot, c.size)), dots], bones: gameBones(sk, c.size), focus: [middle, 0.25 * c.size] }
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  projectilePreview(c: imperfect.Character): { meshes: MeshData[]; bones: BoneLine[]; focus: [[number, number, number], number] } | string {
    const p = c.projectile
    if (!p.on) return 'the projectile swap is off'
    if (p.from !== 'bone') return "the projectile launches from the base's own points"
    try {
      const { m, sk, included, tris } = this.fitted(c)
      const images = materialImages(m, c)
      const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
      const color = effects.hexAlpha(p.color) ? p.color : p.alt_color
      const [bone, at] = projectileswap.launchPoint(sk, p).map((q) => q.map((v) => v * c.size) as [number, number, number])
      const dot = pointMeshes([at], 0.02 * c.size, [...effects.hexRgb(color), 255])
      const root = pointMeshes([bone], 0.008 * c.size, [255, 255, 255, 255])
      const middle = [0, 1, 2].map((i) => (bone[i] + at[i]) / 2) as [number, number, number]
      const half = Math.hypot(...[0, 1, 2].map((i) => at[i] - bone[i])) / 2
      return { meshes: [...previewTextures(fittedMeshes(tris, bySlot, c.size)), dot, root], bones: gameBones(sk, c.size), focus: [middle, Math.max(0.3 * c.size, half + 0.15 * c.size)] }
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  // The model with a dot at the laser's origin and a short dotted line where it fires (forward, level), in costume 1's color.
  laserPreview(c: imperfect.Character): { meshes: MeshData[]; bones: BoneLine[]; focus: [[number, number, number], number] } | string {
    const l = c.zButton?.laser
    if (!l) return 'the laser beam is off'
    try {
      const { m, sk, included, tris } = this.fitted(c)
      const images = materialImages(m, c)
      const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
      const [bone, at] = laser.origin(sk, l).map((q) => q.map((v) => v * c.size) as [number, number, number])
      const rgba: [number, number, number, number] = [...effects.hexRgb(l.color), 255]
      const ray = [1, 2, 3, 4, 5, 6].map((k): [number, number, number] => [at[0], at[1] + 0.06 * k * c.size, at[2]])
      const dot = pointMeshes([at], 0.02 * c.size, rgba)
      const line = pointMeshes(ray, 0.008 * c.size, rgba)
      const root = pointMeshes([bone], 0.008 * c.size, [255, 255, 255, 255])
      const middle = [0, 1, 2].map((i) => (bone[i] + at[i]) / 2) as [number, number, number]
      const half = Math.hypot(...[0, 1, 2].map((i) => at[i] - bone[i])) / 2
      return { meshes: [...previewTextures(fittedMeshes(tris, bySlot, c.size)), dot, line, root], bones: gameBones(sk, c.size), focus: [middle, Math.max(0.4 * c.size, half + 0.2 * c.size)] }
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  // The model with each moved blade sheen as a dotted line, its start dot larger.
  glintPreview(c: imperfect.Character): { meshes: MeshData[]; bones: BoneLine[]; focus: [[number, number, number], number] } | string {
    const g = imperfect.glintOf(c)
    if (!g || glint.isOff(g)) return 'the blade sheen is not moved'
    try {
      const { m, sk, included, tris } = this.fitted(c)
      const images = materialImages(m, c)
      const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
      const rgba: [number, number, number, number] = [120, 190, 255, 255]
      const ends = imperfect.GLINT_HANDS.flatMap((h) => (g[h] ? [glint.line(sk, g[h]).map((q) => q.map((v) => v * c.size) as [number, number, number])] : []))
      const dots = pointMeshes(ends.map(([from]) => from), 0.015 * c.size, rgba)
      const lines = pointMeshes(ends.flatMap(([from, to]) => [1, 2, 3, 4, 5, 6, 7, 8].map((k): [number, number, number] => [0, 1, 2].map((i) => from[i] + ((to[i] - from[i]) * k) / 8) as [number, number, number])), 0.007 * c.size, rgba)
      const all = ends.flat()
      const lo = [0, 1, 2].map((i) => Math.min(...all.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...all.map((p) => p[i])))
      const middle = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2) as [number, number, number]
      const half = Math.hypot(...[0, 1, 2].map((i) => hi[i] - lo[i])) / 2
      return { meshes: [...previewTextures(fittedMeshes(tris, bySlot, c.size)), dots, lines], bones: gameBones(sk, c.size), focus: [middle, Math.max(0.4 * c.size, half + 0.2 * c.size)] }
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  // The model with each cloth strip at rest, in costume 1's tint (costume 2's when costume 1 has none).
  clothPreview(c: imperfect.Character): { meshes: MeshData[]; bones: BoneLine[]; focus: [[number, number, number], number] } | string {
    if (!cloth.hasAny(c.cloth)) return 'there is no cloth'
    try {
      const { m, sk, included, tris } = this.fitted(c)
      const images = materialImages(m, c)
      const bySlot = new Map(included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null]))
      const scaled = (p: [number, number, number]) => p.map((v) => v * c.size) as [number, number, number]
      const pieces = c.cloth.pieces.filter((p) => cloth.shown(p, false) || cloth.shown(p, true))
      if (!pieces.length) return 'the cloth is hidden in both costumes'
      const panels: MeshData[] = [], dots: [number, number, number][] = []
      for (const p of pieces) {
        const at = cloth.anchors(sk, p).map(([node, offset]) => scaled(offset.map((v, i) => sk.nodes[node].pos[i] + v) as [number, number, number]))
        dots.push(...at.slice(0, p.points.length))
        const color = cloth.shown(p, false) ? p.color : p.alt_color
        this.clothStock ??= textureImage(this.src(), cloth.STOCK_BUNDLE, cloth.STOCK_TEXTURE, "Elektra's")
        const im = shrink(p.texture && c.files.has(p.texture) ? imperfect.image(c.files.get(p.texture)!) : this.clothStock, 512)!
        const s = cloth.strip(p)
        const size = { length: s.length * c.size, width: s.width * c.size, columns: s.columns, rows: p.rows }
        panels.push(clothMeshes(cloth.strips(p).map(([a, b]) => [at[a], at[b], size]), p.enhanced ? cloth.painted(im, color, p.rows) : tinted(im, effects.hexRgb(color)), p.enhanced ? { closed: imperfect.clothLoops(p) } : undefined))
      }
      const lo = [0, 1, 2].map((i) => Math.min(...dots.map((q) => q[i]))), hi = [0, 1, 2].map((i) => Math.max(...dots.map((q) => q[i])))
      const longest = Math.max(...pieces.map((p) => p.length)) * c.size
      lo[2] -= longest
      const middle = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2) as [number, number, number]
      const half = Math.hypot(...[0, 1, 2].map((i) => hi[i] - lo[i])) / 2
      return { meshes: [...previewTextures([...fittedMeshes(tris, bySlot, c.size), ...panels]), pointMeshes(dots, 0.012 * c.size, [255, 200, 60, 255])], bones: gameBones(sk, c.size), focus: [middle, Math.max(0.4 * c.size, half + 0.2 * c.size)] }
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  glintFit(c: imperfect.Character, node: number): Pick<imperfect.GlintSpot, 'from' | 'to'> | string {
    try {
      const { sk, included, tris } = this.fitted(c)
      if (node >= sk.nodes.length) return `the model has no game bone ${node}`
      const points = included.flatMap((x, i) => (x.bind === node ? (tris.get(i) ?? []).flatMap((t) => t.map((v) => v[0])) : []))
      return glint.fit(points, sk.nodes[node].pos)
    } catch (e) {
      if (!(e instanceof LabError)) throw e
      return e.message
    }
  }

  private clipKey(data: Uint8Array): string {
    let key = this.clipKeys.get(data)
    if (key === undefined) {
      key = toHex(sha256(data))
      this.clipKeys.set(data, key)
    }
    return key
  }

  // An animation file, read once per content.
  private clipFile(data: Uint8Array): ClipFile {
    const key = this.clipKey(data)
    let f = this.clipFiles.get(key)
    if (!f) {
      f = new ClipFile(data)
      this.clipFiles.set(key, f)
      if (this.clipFiles.size > 4) this.clipFiles.delete(this.clipFiles.keys().next().value!)
    }
    return f
  }

  // An animation file to add to the project.
  importAnimations(raw: Uint8Array, base: string | null = null, map: mapping.Mapping | null = null): ImportedAnimations {
    const slim = animGlb(raw)
    const file = this.clipFile(slim)
    const sk = base ? this.skeleton(base) : null
    let turn = 0
    try {
      if (sk) turn = guessTurn(file, sk, map && map.size ? map : null)
    } catch (e) {
      if (!(e instanceof LabError)) throw e
    }
    // Sketchfab and other exporters put the author and license in the asset's extras
    const x = file.g.j.asset?.extras ?? {}
    const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : '')
    return { slim, clips: file.clips, joints: file.joints.size, turn, credit: { by: text(x.author), license: text(x.license), url: text(x.source) } }
  }

  moveAnimations(base: string): Uint8Array {
    return moveexport.movesGlb(this.src(), this.base(base))
  }

  changedClips(c: imperfect.Character, member: string): moveexport.Changes {
    const data = c.files.get(member)
    if (!data) throw new LabError(`the project has no animation file ${member}`)
    return moveexport.changedClips(this.src(), this.base(c.base), this.clipFile(data), c.moveAnimFiles[member]?.turn ?? 0)
  }

  movePreview(c: imperfect.Character, moveId: string, from: string | null = null, timing: Timing | null = null, travel: Travel | null = null): MovePreview | string {
    const move = moves.MOVE_IDS.get(moveId)
    if (!move) return `there is no move ${moveId}`
    if (from !== null) {
      c = { ...c, moves: { ...c.moves }, moveReach: { ...c.moveReach }, moveIdle: c.moveIdle.filter((id) => id !== moveId), moveAnims: { ...c.moveAnims } }
      delete c.moveReach[moveId]
      delete c.moveAnims[moveId]
      const clip = parseChoice(from)
      if (clip) {
        // a state the base lacks keeps its donor: the clip plays over it
        if (!imperfect.addedState(c, moveId)) delete c.moves[moveId]
        const data = c.files.get(clip.file)
        const states = data ? stateClips(move.states, clip.clip, this.clipFile(data).clips.map((x) => x.name)) : undefined
        c.moveAnims[moveId] = { ...clip, ...(states && { states }), ...(timing && { timing }), ...(travel && { travel }) }
      } else if (from === c.base) delete c.moves[moveId]
      else c.moves[moveId] = from
    }
    c = previewScope(c, move)
    const src = this.src(), base = this.base(c.base)
    const notes: string[] = []
    let custom: MeshData[] | null = null, tris: Map<number, Tri[]> | null = null, sk: Skeleton | null = null
    if (!this.model) notes.push('Import a model on the Model page to see the move on it.')
    else {
      try {
        const f = this.fitted(c)
        tris = f.tris
        sk = f.sk
        const images = materialImages(f.m, c)
        custom = previewTextures(fittedMeshes(gripTris(c, tris), new Map(f.included.map((x, i) => [i, images.get(x.gltfMaterial) ?? null])), c.size, this.finishes(c, f.included, false)))
      } catch (e) {
        if (!(e instanceof LabError)) throw e
        notes.push(`The custom model can't be shown: ${e.message}`)
      }
    }
    const animFiles = [...new Set(Object.values(c.moveAnims).map((p) => p.file))].map((f) => [f, c.files.has(f) ? this.clipKey(c.files.get(f)!) : null])
    const reworked = move.states.map((st) => st.toLowerCase())
    const key = JSON.stringify([reworked, c.base, c.internalName, c.moves, c.moveIdle, c.moveReach, c.moveAnims, c.moveAnimFiles, animFiles, c.size, c.baseMoves, imperfect.gunOf(c), c.projectile.remove, c.projectile.melee, imperfect.givesShot(c), [...c.mapping], [...c.overrides], c.fit, c.materials])
    if (this.motionModel !== this.model) {
      this.motionCache.clear()
      this.motionModel = this.model
    }
    let mf = this.motionCache.get(key)
    if (!mf) {
      const baseModel = ngmtool.read(base.bundleFiles()[0])[1][0]
      const [center, geometry, swapCenter] = tris && sk ? propShape(c, baseModel, base.body, tris, sk) : [null, null, null]
      const shooter = gunPlanOf(c, baseModel, base.body, center, geometry, swapCenter)
      const grip = tris ? gripPropOf(c, baseModel, base.body, gripCenterOf(c, tris)) : null
      const fx = Object.keys(c.moveReach).length ? new effects.Effects(src.entry('Misc/game.nfx')) : null
      try {
        const anims = animsOf(c, this.model, (d) => this.clipFile(d))
        mf = moves.motionFiles(src, base, c.internalName, c.moves, imperfect.ricochets(c) ? undefined : c.baseMoves.throw_reach, {}, null, c.moveReach, fx, c.size, c.moveIdle, onBackPlan(c, center, grip), false, shooter, null, anims, noShots(c), null, airThrowPlan(c), grip, false, null, new Set(reworked), imperfect.givesShot(c), null, null, imperfect.ricochets(c))
      } catch (e) {
        if (!(e instanceof LabError)) throw e
        return e.message
      }
      this.motionCache.set(key, mf)
      if (this.motionCache.size > 16) this.motionCache.delete(this.motionCache.keys().next().value!)
    }
    if ((c.baseMoves.holster || c.baseMoves.grip || imperfect.gunOf(c)) && !tris) notes.push('The holstered prop needs the custom model, so the move plays without it.')
    notes.push(...mf.notes.filter((n) => n.startsWith(`moves: ${move.label} `) || n.startsWith(`reach: ${move.label} `)).map((n) => n.slice(n.indexOf(': ') + 2)))
    if (reach.PULLS.includes(move.id) && c.moveReach[move.id]) notes.push('The hand goes out to the object in the game, so the stretch is not shown here.')
    const variants = moves.played(src, mf, c.internalName, move).map((p) => ({ state: p.state, slot: p.slot, fps: moves.motionFps(p.opts), rec: p.rec }))
    const baseMesh = baseMeshes(src, base).map((m) => (c.size === 1 ? m : { ...m, positions: m.positions.map((v) => v * c.size) }))
    let hitBones: MovePreview['hitBones'] = {}
    try {
      hitBones = reach.bonesOf(new Skeleton(mf.model, base.body))
    } catch (e) {
      if (!(e instanceof LabError)) throw e
    }
    return { nodes: mf.model.nodes, variants, custom, base: previewTextures(baseMesh), notes, hitBones }
  }

  private materialSource(c: imperfect.Character, x: imperfect.Material): RgbaImage | null {
    const m = this.model
    try {
      if (x.texture && c.files.has(x.texture)) return imperfect.image(c.files.get(x.texture)!)
      if (m && x.gltfMaterial < m.materials.length && m.materials[x.gltfMaterial].image !== null) return m.image(m.materials[x.gltfMaterial].image!)
    } catch (e) {
      if (!(e instanceof LabError)) throw e
    }
    return null
  }

  // Per material: costume 1, costume 2, and each costume's damage stages (null where a stage is off).
  materialThumbs(c: imperfect.Character): [RgbaImage | null, RgbaImage | null, (RgbaImage | null)[][]][] {
    return c.materials.map((x) => {
      const small = shrink(this.materialSource(c, x), 128)
      let alt = small
      try {
        if (small) alt = shrink(costumeImage(small, x.alt, c.files), 128)
      } catch (e) {
        if (!(e instanceof LabError)) throw e
      }
      return [small, alt, [small, alt].map((own, k) => this.stageImages(c, x, own, k).map((im) => shrink(im, 128)))]
    })
  }

  materialPngs(c: imperfect.Character, index: number | null): [Uint8Array | null, Uint8Array | null, (Uint8Array | null)[][]][] {
    return c.materials.map((x, i) => {
      if (index !== null && i !== index) return [null, null, []]
      const im = this.materialSource(c, x)
      if (!im) return [null, null, []]
      let alt: Uint8Array | null = null, altIm = im
      try {
        altIm = costumeImage(im, x.alt, c.files)
        if (x.alt !== 'same') alt = encodePng(altIm)
      } catch (e) {
        if (!(e instanceof LabError)) throw e
      }
      return [encodePng(im), alt, [im, altIm].map((own, k) => this.stageImages(c, x, own, k).map((s) => (s ? encodePng(s) : null)))]
    })
  }

  private stageImages(c: imperfect.Character, x: imperfect.Material, own: RgbaImage | null, k: number): (RgbaImage | null)[] {
    try {
      if (own) return damageImages(own, x.damage[imperfect.Z_COSTUMES[k]], c.damageStages, c.files)
    } catch (e) {
      if (!(e instanceof LabError)) throw e
    }
    return c.damageStages.map(() => null)
  }

  menuArt(): Uint8Array {
    return encodePng(menuCity(this.src()))
  }

  private layout(): portraits.SelectLayout {
    this.layoutCache ??= new portraits.SelectLayout(this.src())
    return this.layoutCache
  }

  layoutInfo(): LayoutInfo {
    const layout = this.layout()
    const canvases: LayoutInfo['canvases'] = {}
    for (const [i, pose, size] of layout.canvases()) {
      const cur = canvases[pose]
      if (!cur || size[0] * size[1] > cur.size[0] * cur.size[1]) canvases[pose] = { index: i, size, scale: layout.screenBox(layout.records[i])[0] }
    }
    const originals: Record<string, RgbaImage | null> = {}
    for (const pose of portraits.POSES) originals[pose] = layout.original(pose)
    return { canvases, sR: layout.sR, originals }
  }

  selectPanel(c: imperfect.Character): selectpanel.PanelLayers {
    return selectpanel.panelLayers(this.src(), c, this.base(c.base).selectId)
  }

  stripOutlines(): [RgbaImage[], RgbaImage[]] {
    return [portraits.stripOutlines(this.src()), portraits.stripOutlines(this.src(), true)]
  }

  setPictures(pictures: Record<string, Uint8Array>) {
    this.pictures = new Map(Object.entries(pictures).map(([k, v]) => [k, decodePng(v)]))
  }

  compose(a: ComposeArgs, index: number): RgbaImage {
    const pic = this.pictures.get(a.pose)
    if (!pic) throw new LabError(`no picture for ${a.pose}`)
    return this.layout().compose(index, pic, a.scale, a.anchor, a.glow ? glowRgba(a.glow) : null, a.fade)
  }

  private withModel(c: imperfect.Character): imperfect.Character {
    this.currentModel()
    return { ...c, glb: this.modelBytes }
  }

  check(c: imperfect.Character, progress: Progress): CheckResult {
    const r = new Builder(this.src(), this.withModel(c), progress, this.currentModel()).build()
    return { notes: r.notes, sets: [...r.sets.keys()].sort(), adds: [...r.adds.keys()].sort() }
  }

  // A model that cannot be read is left to the check, which reports it.
  private async batchModels(chars: Batch): Promise<(Model | undefined)[]> {
    return Promise.all(chars.map(async (c) => {
      if (!c.glb) return undefined
      try {
        const m = new Model(c.glb)
        await this.decodeImages(m)
        return m
      } catch (e) {
        if (!(e instanceof LabError)) throw e
        return undefined
      }
    }))
  }

  async checkBatch(chars: Batch, progress: Progress): Promise<BatchCheckResult> {
    this.batchBuild = null
    const [check, r] = checkBatch(this.src(), chars, progress, await this.batchModels(chars))
    if (!r) return { ...check, token: null }
    this.batchBuild = { token: ++this.batchTokens, result: r }
    return { ...check, token: this.batchBuild.token }
  }

  async patchBatch(chars: Batch, sink: Sink, verified: boolean, token: number | null, progress: Progress): Promise<string> {
    const built = this.batchBuild?.token === token ? this.batchBuild.result : null
    const models = built ? [] : await this.batchModels(chars)
    const r = await write(this.src(), { sink }, progress, verified, () => built ?? buildBatch(this.src(), chars, progress, models))
    return report(chars, r)
  }

  async patchSecret(opts: SecretOptions, sink: Sink, verified: boolean, progress: Progress): Promise<string> {
    const r = await patchSecret(this.src(), opts, { sink }, progress, verified)
    return secretReport(opts, r)
  }

  async patch(c: imperfect.Character, sink: Sink, verified: boolean, progress: Progress): Promise<string> {
    const full = this.withModel(c)
    const r = await patch(this.src(), full, { sink }, progress, verified, this.currentModel())
    return report(full, r)
  }
}