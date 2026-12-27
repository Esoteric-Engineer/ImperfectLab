import { useSyncExternalStore } from 'react'
import type { Catalog as CutsceneCatalog, EffectChoices, EffectFit } from '../core/build/cutscenes'
import type { Catalog, MoveEffectFit } from '../core/build/moves'
import type { Catalog as SoundCatalog } from '../core/build/sounds'
import type { Joint, JointModel } from '../core/model/glb'
import type { DiscDetails, RememberedDisc } from '../io/discHandle'
import { type BatchSlot, publishBatch, recallBatch } from '../io/sharedList'
import { Skeleton } from '../core/model/skeleton'
import { auraOff, auraSet, type Character, copyCharacter, newCharacter, snapshotCharacter } from '../core/package/imperfect'
import type { BaseDetails, BaseInfo, BatchCheckResult, ModelInfo } from '../worker/protocol'
import { engine, errorText } from './engine'
import { History } from './history'

export type { BatchSlot }

const DISCRETE_INPUTS = new Set(['checkbox', 'radio', 'button', 'file', 'submit', 'reset'])
const controlIds = new WeakMap<Element, number>()
let controls = 0

function editKey(what: Change): string | null {
  const el = globalThis.document?.activeElement
  if (!el) return null
  const continuous = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !DISCRETE_INPUTS.has((el as HTMLInputElement).type))
  if (!continuous) return null
  if (!controlIds.has(el)) controlIds.set(el, ++controls)
  return `${what}:${controlIds.get(el)}`
}

export interface CreditsView { name: string; color: string; tile: string | null; author: string; description: string; assets: string[] }

export class ModelView implements JointModel {
  info: ModelInfo
  joints: Joint[]
  private byName: Map<string, Joint>
  private weightedMap: Map<string, number>

  constructor(info: ModelInfo) {
    this.info = info
    this.joints = info.joints.map((j) => ({ name: j.name, parent: j.parent, pos: j.pos }))
    this.byName = new Map(this.joints.map((j) => [j.name, j]))
    this.weightedMap = new Map(info.weighted)
  }

  jointNames() {
    return this.joints.map((j) => j.name)
  }

  weighted() {
    return this.weightedMap
  }

  joint(name: string): Joint {
    const j = this.byName.get(name)
    if (!j) throw new Error(`the model has no joint ${name}`)
    return j
  }
}

export interface Game {
  name: string
  key: string
  verified: boolean
  bases: BaseInfo[]
  details: DiscDetails
}

export type Change = 'character' | 'model' | 'mapping' | 'game'

class Store {
  character: Character = newCharacter()
  fileName: string | null = null
  fileHandle: FileSystemFileHandle | null = null
  dirty = false
  game: Game | null = null
  rememberedDisc: RememberedDisc | null = null
  restoringDisc = false
  model: ModelView | null = null
  modelError: string | null = null
  status = ''
  error: string | null = null
  credits: CreditsView | null = null
  busy = 0
  batch: BatchSlot[] = []
  batchCheck: BatchCheckResult | null = null
  versions: Record<Change, number> = { character: 0, model: 0, mapping: 0, game: 0 }
  private version = 0
  private history = new History(snapshotCharacter(this.character))
  private loads = 0
  restores = 0
  private editing = 0
  private listeners = new Set<() => void>()
  private skeletons = new Map<string, Skeleton | null>()
  private details = new Map<string, BaseDetails | 'loading'>()
  private tints = new Map<string, BaseDetails['tint'] | 'loading'>()
  private moves: Catalog | 'loading' | null = null
  private travels = new Map<string, string[] | 'loading'>()
  private cutscenes: CutsceneCatalog | Promise<CutsceneCatalog> | null = null
  private effectFits = new Map<string, EffectFit | 'loading'>()
  private moveFits = new Map<string, Record<string, MoveEffectFit> | 'loading'>()
  private lastMoveFit: { base: string; moves: Record<string, string>; fits: Record<string, MoveEffectFit> } | null = null
  private opened = 0
  private sounds: SoundCatalog | 'loading' | null = null
  private statusTimer = 0
  private fit: { key: string; problem: string | null } | null = null
  private fitAsked: string | null = null

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  snapshot = () => this.version

  emit() {
    this.version++
    for (const fn of this.listeners) fn()
  }

  touch(what: Change = 'character', dirty = true) {
    if (dirty) this.dirty = true
    if (what !== 'game') this.history.record(snapshotCharacter(this.character), editKey(what), Date.now())
    this.versions[what]++
    this.emit()
  }

  message(text: string, timeout = 6000) {
    this.status = text
    clearTimeout(this.statusTimer)
    this.statusTimer = window.setTimeout(() => {
      this.status = ''
      this.emit()
    }, timeout)
    this.emit()
  }

  fail(e: unknown) {
    this.error = errorText(e)
    this.emit()
  }

  dismissError() {
    this.error = null
    this.emit()
  }

  async setCharacter(c: Character, fileName: string | null = null, handle: FileSystemFileHandle | null = null) {
    this.character = c
    this.fileName = fileName
    this.fileHandle = handle
    this.dirty = false
    this.history.reset(snapshotCharacter(c))
    this.lastMoveFit = null
    this.opened++
    await this.loadModel()
    for (const k of Object.keys(this.versions) as Change[]) this.versions[k]++
    this.emit()
  }

  savePoint(): Character {
    return this.history.latest
  }

  markSaved(point: Character) {
    this.history.markSaved(point)
    this.dirty = !this.history.isSaved
  }

  async edit<T>(work: () => Promise<T>): Promise<T> {
    this.editing++
    this.emit()
    try {
      return await work()
    } finally {
      this.editing--
      this.emit()
    }
  }

  // Use a model the worker already holds, superseding any load still in flight.
  adoptModel(info: ModelInfo) {
    this.loads++
    this.model = new ModelView(info)
    this.modelError = null
  }

  // A newer load supersedes an older one still waiting on the worker.
  async loadModel() {
    const load = ++this.loads
    this.model = null
    this.modelError = null
    try {
      const info = await engine.call<ModelInfo | null>('setModel', [this.character.glb])
      if (load === this.loads) this.model = info ? new ModelView(info) : null
    } catch (e) {
      if (load === this.loads) this.modelError = errorText(e)
    }
  }

  get canUndo(): boolean {
    return this.editing === 0 && this.history.canUndo
  }

  get canRedo(): boolean {
    return this.editing === 0 && this.history.canRedo
  }

  undo() {
    return this.restore(this.canUndo ? this.history.undo() : null)
  }

  redo() {
    return this.restore(this.canRedo ? this.history.redo() : null)
  }

  private async restore(target: Character | null) {
    if (!target) return
    const modelChanged = target.glb !== this.character.glb
    Object.assign(this.character, snapshotCharacter(target))
    this.dirty = !this.history.isSaved
    this.restores++
    this.versions.character++
    this.versions.mapping++
    this.versions.model++
    const loading = modelChanged ? this.loadModel() : null
    this.emit()
    if (!loading) return
    await loading
    this.versions.model++
    this.emit()
  }

  // Every change makes a new array, so a check started on the old one can tell.
  private changeBatch(next: BatchSlot[]) {
    this.batch = next
    this.batchCheck = null
    this.emit()
    publishBatch(next)
  }

  async restoreBatch() {
    const saved = await recallBatch()
    if (!saved.length || this.batch.length) return
    this.batch = saved
    this.emit()
  }

  addToBatch(slot: BatchSlot) {
    this.changeBatch([...this.batch, slot])
  }

  setBatch(i: number, slot: BatchSlot) {
    this.changeBatch(this.batch.map((s, k) => (k === i ? slot : s)))
  }

  removeFromBatch(i: number) {
    this.changeBatch(this.batch.filter((_, k) => k !== i))
  }

  clearBatch() {
    this.changeBatch([])
  }

  moveInBatch(i: number, delta: number) {
    const j = i + delta
    if (j < 0 || j >= this.batch.length) return
    const next = [...this.batch]
    ;[next[i], next[j]] = [next[j], next[i]]
    this.changeBatch(next)
  }

  setRememberedDisc(disc: RememberedDisc | null) {
    this.rememberedDisc = disc
    this.emit()
  }

  setRestoringDisc(on: boolean) {
    this.restoringDisc = on
    this.emit()
  }

  setGame(game: Game | null) {
    this.game = game
    this.batchCheck = null
    this.skeletons.clear()
    this.details.clear()
    this.tints.clear()
    this.moves = null
    this.travels.clear()
    this.cutscenes = null
    this.effectFits.clear()
    this.moveFits.clear()
    this.lastMoveFit = null
    this.sounds = null
    this.touch('game', false)
  }

  base(key = this.character.base): BaseInfo | null {
    return this.game?.bases.find((b) => b.key === key) ?? null
  }

  skeleton(key = this.character.base): Skeleton | null {
    if (!this.game) return null
    if (!this.skeletons.has(key)) {
      const b = this.base(key)
      this.skeletons.set(key, b?.skeleton ? new Skeleton({ nodes: b.skeleton.nodes }, b.skeleton.body) : null)
    }
    return this.skeletons.get(key)!
  }

  setFitProblem(key: string, problem: string | null) {
    this.fit = { key, problem }
    this.emit()
  }

  fitKey(): string {
    const v = this.versions
    return `${v.character}.${v.mapping}.${v.model}.${v.game}`
  }

  lastFitProblem(): string | null {
    return this.fit?.problem ?? null
  }

  fitProblem(): string | null {
    if (!this.game || !this.model) return null
    const key = this.fitKey()
    if (this.fit?.key === key) return this.fit.problem
    if (this.fitAsked !== key) {
      this.fitAsked = key
      engine.call<string | null>('fitCheck', [copyCharacter({ ...this.character, glb: null })]).then((problem) => {
        if (this.fitKey() === key) this.setFitProblem(key, problem)
      }, () => {})
    }
    return null
  }

  baseDetails(key = this.character.base): BaseDetails | null {
    if (!this.game) return null
    const d = this.details.get(key)
    if (d === undefined) {
      this.details.set(key, 'loading')
      engine.call<BaseDetails>('baseDetails', [key]).then((v) => {
        this.details.set(key, v)
        this.emit()
      }, (e) => this.fail(e))
      return null
    }
    return d === 'loading' ? null : d
  }

  // Falls back to the plans with every effect while loading.
  tintPlans(): BaseDetails['tint'] | undefined {
    const details = this.baseDetails(), off = auraOff(this.character), set = auraSet(this.character)
    const all = set === 'base' ? details?.tint : details?.setTint[set]
    if (!all || !off.length) return all
    const key = JSON.stringify([this.character.base, set, ...off])
    const d = this.tints.get(key)
    if (d === undefined) {
      this.tints.set(key, 'loading')
      const game = this.game
      engine.call<BaseDetails['tint']>('tintPlans', [this.character.base, off, set]).then((v) => {
        if (this.game !== game) return
        this.tints.set(key, v)
        this.emit()
      }, (e) => this.fail(e))
    }
    return d === undefined || d === 'loading' ? all : d
  }

  // null while loading
  moveTravels(base = this.character.base): Set<string> | null {
    if (!this.game) return null
    const d = this.travels.get(base)
    if (d === undefined) {
      this.travels.set(base, 'loading')
      const game = this.game
      engine.call<string[]>('moveTravels', [base]).then((v) => {
        if (this.game !== game) return
        this.travels.set(base, v)
        this.emit()
      }, (e) => this.fail(e))
      return null
    }
    return d === 'loading' ? null : new Set(d)
  }

  moveCatalog(): Catalog | null {
    if (!this.game) return null
    if (this.moves === null) {
      this.moves = 'loading'
      const game = this.game
      engine.call<Catalog>('moveCatalog', []).then((v) => {
        if (this.game !== game) return
        this.moves = v
        this.emit()
      }, (e) => this.fail(e))
      return null
    }
    return this.moves === 'loading' ? null : this.moves
  }

  effectFit(): EffectFit | null {
    const c = this.character
    if (!this.game || !Object.keys(c.cutscenes).some((k) => k !== 'audio' && k !== 'effects' && k !== 'animation')) return null
    const picked = { moves: c.moves, moveEffects: c.moveEffects, moveLines: c.moveLines, cutscenes: { ...c.cutscenes, audio: {}, animation: {} }, off: auraOff(c), set: auraSet(c) }
    const key = JSON.stringify([c.base, picked])
    const d = this.effectFits.get(key)
    if (d === undefined) {
      this.effectFits.set(key, 'loading')
      const game = this.game
      engine.call<EffectFit>('cutsceneEffects', [c.base, picked]).then((v) => {
        if (this.game !== game) return
        this.effectFits.set(key, v)
        this.emit()
      }, (e) => this.fail(e))
      return null
    }
    return d === 'loading' ? null : d
  }

  private moveFitKey(): [string, EffectChoices] {
    const c = this.character
    const picked = { moves: c.moves, moveEffects: c.moveEffects, moveLines: c.moveLines, cutscenes: { ...c.cutscenes, audio: {}, animation: {} }, off: auraOff(c), set: auraSet(c) }
    return [JSON.stringify([c.base, picked]), picked]
  }

  // The swapped moves whose animations fire effects, and how many of those fit; the last ones while new ones load.
  moveEffectFit(): Record<string, MoveEffectFit> | null {
    const c = this.character
    if (!this.game || !Object.keys(c.moves).length) return null
    const [key, picked] = this.moveFitKey()
    const d = this.moveFits.get(key)
    const kept = this.lastMoveFit?.base === c.base ? this.lastMoveFit : null
    // drop moves whose donor changed
    const last = kept && Object.fromEntries(Object.entries(kept.fits).filter(([id]) => kept.moves[id] === c.moves[id]))
    if (d === undefined) {
      this.moveFits.set(key, 'loading')
      const game = this.game, base = c.base, opened = this.opened, moves = { ...c.moves }
      engine.call<Record<string, MoveEffectFit>>('moveEffects', [base, picked]).then((v) => {
        if (this.game !== game) return
        this.moveFits.set(key, v)
        if (this.opened === opened && this.character.base === base) this.lastMoveFit = { base, moves, fits: v }
        this.emit()
      }, (e) => this.fail(e))
      return last
    }
    if (d === 'loading') return last
    this.lastMoveFit = { base: c.base, moves: { ...c.moves }, fits: d }
    return d
  }

  // True while a changed move's fit is loading.
  moveEffectFitLoading(id: string): boolean {
    return this.lastMoveFit?.moves[id] !== this.character.moves[id] && this.moveFits.get(this.moveFitKey()[0]) === 'loading'
  }

  cutsceneCatalog(): CutsceneCatalog | null {
    if (!this.game) return null
    if (this.cutscenes === null) this.readCutscenes().catch((e) => this.fail(e))
    return this.cutscenes instanceof Promise ? null : this.cutscenes
  }

  readCutscenes(): Promise<CutsceneCatalog> {
    if (this.cutscenes !== null) return Promise.resolve(this.cutscenes)
    const game = this.game
    const read = engine.call<CutsceneCatalog>('cutsceneCatalog', [])
    this.cutscenes = read
    read.then((v) => {
      if (this.game !== game) return
      this.cutscenes = v
      this.emit()
    }, () => {})
    return read
  }

  soundCatalog(): SoundCatalog | null {
    if (!this.game) return null
    if (this.sounds === null) {
      this.sounds = 'loading'
      const game = this.game
      engine.call<SoundCatalog>('soundCatalog', []).then((v) => {
        if (this.game !== game) return
        this.sounds = v
        this.emit()
      }, (e) => this.fail(e))
      return null
    }
    return this.sounds === 'loading' ? null : this.sounds
  }

  title(): string {
    const name = this.fileName ?? `${this.character.displayName} (unsaved)`
    return `${name}${this.dirty ? ' *' : ''} - ImperfectLab`
  }
}

export const store = new Store()

export function useStore(): Store {
  useSyncExternalStore(store.subscribe, store.snapshot)
  return store
}