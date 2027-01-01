// The versus character-select UI for a new select-screen id (18 to 26): the select screen's lists and grid, the tile, the hero name and color, and the in-match HUD portraits.
// Each edit takes the lists as they are for that id, so each new character is added on top of the ones before it.
import { f32be, i32be, putF32be, putU32be } from '../bytes'
import { LabError } from '../errors'
import type { RgbaImage } from '../image/rgba'
import { Apt, type ConstValue } from '../mnroi/apt'
import * as gshtool from '../mnroi/gshtool'
import * as nbig from '../mnroi/nbig'
import * as images from './images'

export const NEW_ID = 18
export const P = 'Apt/clash/'
const TILE_TEMPLATE = 4
// the third row's depths: 9 backings, then 9 tiles
const ROW_DEPTH = 2, ROW_DEPTHS = 32
const TILE_BACK = 62, TILE_BACK_COLOR = 0xff091f2c
// the first tile's cover; the rest of its row goes down by 2
const FIRST_COVER = 116

export class Archive extends Array<nbig.ArchiveFile> {
  tag: Uint8Array = nbig.TAG
}

export function loadArchive(data: Uint8Array): Archive {
  const [files, tag] = nbig.parse(data)
  const out = new Archive()
  out.push(...files)
  out.tag = tag
  return out
}

function split(files: nbig.ArchiveFile[]): Map<string, nbig.ArchiveFile> {
  const out = new Map<string, nbig.ArchiveFile>()
  for (const [n, b] of files) out.set(n.split('.').pop()!.toLowerCase(), [n, b])
  return out
}

export function rebuild(files: Archive, aptBytes: Uint8Array, constBytes: Uint8Array, other: Record<string, Uint8Array> = {}): Uint8Array {
  const o: Record<string, Uint8Array> = { ...other, apt: aptBytes, const: constBytes }
  return nbig.save(files.map(([n, b]) => [n, o[n.split('.').pop()!.toLowerCase()] ?? b]), true, files.tag)
}

export function openMovie(data: Uint8Array): [Archive, Map<string, nbig.ArchiveFile>, Apt] {
  const files = loadArchive(data)
  const d = split(files)
  const apt = d.get('apt'), cst = d.get('const')
  if (!apt || !cst) throw new LabError('the movie archive has no .apt or .const')
  return [files, d, new Apt(apt[1], cst[1])]
}

const last = (v: ConstValue[]) => v[v.length - 1]
const same = (a: ConstValue[], b: ConstValue[]) => a.length === b.length && a.every((x, i) => x === b[i])

export function patchCharselect(data: Uint8Array, voice: number | null = null, id = NEW_ID): Uint8Array {
  const [files, , apt] = openMovie(data)
  const block = apt.frameActions(apt.aptOff, 0)[0]

  let at = apt.findPush(block, (v) => v[0] === 'aObject' && last(v) === id && v.includes(`thumb${id - 1}`))
  let items = apt.getPush(at)
  const thumb = apt.pushStr(block, `thumb${id}`)
  apt.setPush(at, [items[0], thumb, ...items.slice(1, -1), apt.constInt(id + 1)])

  // the grid is 9 wide: 27 slots make a third row
  at = apt.findPush(block, (v) => v[0] === 'aCharObject' && (last(v) === 18 || last(v) === 27))
  items = apt.getPush(at)
  apt.setPush(at, [items[0], ...new Array(27).fill(items[1]), apt.constInt(27)])

  at = apt.findPush(block, (v) => v[0] === 'g_aCharacterOrder' && last(v) === id && v[1] === id - 1)
  items = apt.getPush(at)
  apt.setPush(at, [items[0], apt.constInt(id), ...items.slice(1, -1), apt.constInt(id + 1)])

  if (voice !== null) addVoice(apt, block, voice, id)
  const [a, c] = apt.build()
  return rebuild(files, a, c)
}

function addVoice(apt: Apt, block: number, voice: number, id: number) {
  const pool = apt.pool(block)
  const ops = apt.walk(block)
  const vals = (at: number) => apt.getPush(at).map((i) => apt.constValue(i, pool))
  const start = ops.findIndex(([at, op]) => {
    if (op !== 0x96) return false
    const v = vals(at)
    return v[0] === 'g_aCharacterAudio' && last(v) === '_global' && v.slice(1, -1).every((x) => typeof x === 'number')
  })
  if (start < 0) throw new LabError("the select screen's voice list was not found")
  let count = -1
  for (let k = start; k < Math.min(ops.length - 1, start + 120); k++) {
    if (ops[k][1] === 0x96 && ops[k + 1][1] === 0x42 && same(vals(ops[k][0]), [id])) {
      count = k
      break
    }
  }
  if (count < 0) throw new LabError(`the select screen's voice list does not reach id ${id - 1}`)
  const at = ops[start][0]
  const items = apt.getPush(at)
  apt.setPush(at, [items[0], apt.constInt(voice), ...items.slice(1)])
  apt.setPush(ops[count][0], [apt.constInt(id + 1)])
}

export function sfxValues(mainData: Uint8Array): Map<string, number> {
  const [, , apt] = openMovie(mainData)
  const out = new Map<string, number>()
  const movie = apt.aptOff
  for (let f = 0; f < apt.u32(movie + 8); f++) {
    for (const block of apt.frameActions(movie, f)) {
      if (apt.d[block] !== 0x88) continue
      const pool = apt.pool(block)
      for (const [at, op] of apt.walk(block)) {
        if (op !== 0x96) continue
        const vals = apt.getPush(at).map((i) => apt.constValue(i, pool))
        if (vals.length === 2 && typeof vals[0] === 'string' && vals[0].startsWith('FE_SFX_') && typeof vals[1] === 'number' && !out.has(vals[0])) {
          out.set(vals[0], vals[1])
        }
      }
    }
  }
  return out
}

export function patchThumbs(data: Uint8Array, aliasId: number, pics: [RgbaImage, RgbaImage] | null = null, id = NEW_ID): Uint8Array {
  const [files, d, apt] = openMovie(data)
  const exports = new Map(apt.exports())
  let holder: number | null = null
  for (let n = 0; n < apt.u32(apt.aptOff + 20); n++) {
    const c = apt.character(n)
    if (c && apt.u32(c) === 5 && apt.framePlaces(c, 0).some(([, nm]) => nm === 'thumb17')) holder = c
  }
  if (holder === null) throw new LabError("the select screen's thumbnail holder was not found")
  const places = new Map<string, number>()
  for (const [it, nm] of apt.framePlaces(holder, 0)) if (nm) places.set(nm, it)

  const slot = id - NEW_ID
  const above = places.get(`thumb${id - 9}`), top = places.get(`thumb${id - 18}`)
  if (above === undefined || top === undefined) throw new LabError(`the select screen has no tiles above slot ${id}`)
  const step = [32, 36].map((o) => f32be(apt.d, above + o) - f32be(apt.d, top + o))
  const at = [32, 36].map((o, i) => f32be(apt.d, above + o) + step[i])
  if (slot === 0) makeRow(apt, holder, step[1])
  apt.addFrameItem(holder, 0, tileBack(apt, d.get('geo')![1], at, ROW_DEPTH + slot))
  const rec = apt.slice(above, above + 64)
  at.forEach((v, i) => putF32be(rec, 32 + 4 * i, v))
  putU32be(rec, 8, ROW_DEPTH + 9 + slot)
  putU32be(rec, 52, apt.appendStr(`thumb${id}`))
  apt.addFrameItem(holder, 0, apt.append(rec))
  addCover(apt, slot, step)

  for (const block of apt.frameActions(holder, 0)) {
    const pool = apt.pool(block)
    for (const [at, op] of apt.walk(block)) {
      if (op === 0x96 && same(apt.getPush(at).map((i) => apt.constValue(i, pool)), [id])) apt.setPush(at, [apt.constInt(id + 1)])
    }
  }

  let replaced: Record<string, Uint8Array> = {}
  if (pics) {
    const [sprite, geo, gsh] = addTile(apt, exports.get(`char${TILE_TEMPLATE}`)!, d.get('geo')![1], d.get('gsh')![1], pics)
    apt.addExport(`char${id}`, sprite)
    replaced = { geo, gsh }
  } else {
    const alias = exports.get(`char${aliasId}`)
    if (alias === undefined) throw new LabError(`the select screen has no tile char${aliasId}`)
    apt.addExport(`char${id}`, alias)
  }
  const [a, c] = apt.build()
  return rebuild(files, a, c, replaced)
}

// Opens depths for the third row under the other two, which hide its black outlines, and moves the strip that trims the last row down to it.
function makeRow(apt: Apt, holder: number, step: number) {
  const places = apt.framePlaces(holder, 0)
  const strip = places.find(([it]) => i32be(apt.d, it + 8) > 1 && apt.u32(apt.character(apt.u32(it + 12))) === 1)
  if (!strip) throw new LabError("the select screen's strip under the tiles was not found")
  putF32be(apt.d, strip[0] + 36, f32be(apt.d, strip[0] + 36) + step)
  for (const [it] of places) {
    const depth = i32be(apt.d, it + 8)
    if (depth >= ROW_DEPTH) apt.put32(it + 8, depth + ROW_DEPTHS)
  }
}

// Dark blue behind a tile's see-through edges.
function tileBack(apt: Apt, geo: Uint8Array, at: number[], depth: number): number {
  const shape = apt.character(TILE_BACK)
  const record = apt.u32(shape) === 1 ? gshtool.readGeo(geo).find(([r]) => r === apt.u32(shape + 24)) : undefined
  if (!record?.[1].flat().some((it) => it.kind === 'solid' && it.color >>> 0 === TILE_BACK_COLOR)) throw new LabError("the select screen's tile backing was not found")
  const rec = new Uint8Array(64)
  const words: [number, number][] = [[0, 3], [4, 6], [8, depth], [12, TILE_BACK], [40, 0xffffffff], [56, 0xffffffff]]
  for (const [o, v] of words) putU32be(rec, o, v)
  // fits the shape inside the tile's black outline
  const matrix = [1.108, 0, 0, 1.196, at[0] + 30.24, at[1] + 14.29]
  matrix.forEach((v, i) => putF32be(rec, 16 + 4 * i, v))
  return apt.append(rec)
}

// Black cover that fades off a tile as the screen opens.
function addCover(apt: Apt, slot: number, step: number[]) {
  const movie = apt.aptOff
  let found = false
  for (let f = 0; f < apt.u32(movie + 8); f++) {
    for (const [it] of apt.framePlaces(movie, f)) {
      if (i32be(apt.d, it + 8) !== FIRST_COVER - 2 * slot) continue
      const rec = apt.slice(it, it + 64)
      putU32be(rec, 8, FIRST_COVER + 2 + 2 * slot)
      step.forEach((v, i) => putF32be(rec, 32 + 4 * i, f32be(rec, 32 + 4 * i) + 2 * v))
      apt.addFrameItem(movie, f, apt.append(rec))
      found = true
    }
  }
  if (!found) throw new LabError("the select screen's tile covers were not found")
}

export function tileSizes(data: Uint8Array): [number, number][] {
  const [, d, apt] = openMovie(data)
  const sprite = apt.character(new Map(apt.exports()).get(`char${TILE_TEMPLATE}`)!)
  const records = gshtool.readGeo(d.get('geo')![1])
  const bank = gshtool.readGsh(d.get('gsh')![1])
  const out: [number, number][] = []
  const seen = new Set<number>()
  for (let f = 0; f < apt.u32(sprite + 8); f++) {
    for (const [it] of apt.framePlaces(sprite, f)) {
      const sh = apt.u32(it + 12)
      if (seen.has(sh)) continue
      seen.add(sh)
      const pic = new gshtool.Picture(bank.record(String(geoTexture(records, apt.u32(apt.character(sh) + 24)))))
      out.push([pic.width, pic.height])
    }
  }
  return out
}

function addTile(apt: Apt, spriteId: number, geo: Uint8Array, gsh: Uint8Array, pics: [RgbaImage, RgbaImage]): [number, Uint8Array, Uint8Array] {
  const movie = apt.aptOff
  const nchars = apt.u32(movie + 20), chars = apt.u32(movie + 24)
  const src = apt.character(spriteId)
  const nframes = apt.u32(src + 8)
  const table = Array.from({ length: nchars }, (_, i) => apt.u32(chars + 4 * i))
  const records = gshtool.readGeo(geo)
  const bank = gshtool.readGsh(gsh)
  const shapeMap = new Map<number, number>(), imageMap = new Map<number, number>()
  const geoNew = new Map<number, [number, Map<number, number>]>()
  const imgNew = new Map<string, [string, RgbaImage]>()
  const order: number[] = []
  for (let f = 0; f < nframes; f++) {
    for (const [it] of apt.framePlaces(src, f)) {
      const sh = apt.u32(it + 12)
      if (shapeMap.has(sh)) continue
      const shp = apt.character(sh)
      if (apt.u32(shp) !== 1) throw new LabError('the tile sprite places a non-shape')
      const geoId = apt.u32(shp + 24)
      const newShape = table.length
      table.push(apt.append(apt.slice(shp, shp + 28)))
      apt.put32(table[table.length - 1] + 24, newShape)
      shapeMap.set(sh, newShape)
      const oldTex = geoTexture(records, geoId)
      const img = apt.character(oldTex)
      const newImg = table.length
      table.push(apt.append(apt.slice(img, img + 12)))
      apt.put32(table[table.length - 1] + 8, newImg)
      imageMap.set(oldTex, newImg)
      geoNew.set(newShape, [geoId, new Map([[oldTex, newImg]])])
      order.push(oldTex)
    }
  }
  if (order.length !== 2) throw new LabError(`expected two tile pictures (unselected, selected), found ${order.length}`)
  order.forEach((t, i) => {
    const im = pics[i]
    const pic = new gshtool.Picture(bank.record(String(t)))
    if (im.width !== pic.width || im.height !== pic.height) throw new LabError(`the tile picture is ${im.width}x${im.height}, not ${pic.width}x${pic.height}`)
    imgNew.set(String(imageMap.get(t)), [String(t), im])
  })
  const newFrames: number[] = []
  for (let f = 0; f < nframes; f++) {
    const [n, items] = apt.frame(src, f)
    const ptrs: number[] = []
    for (let i = 0; i < n; i++) {
      const it = apt.u32(items + 4 * i)
      const kind = apt.u32(it)
      if (!(kind in ITEM_SIZES)) throw new LabError(`tile sprite frame item type ${kind} is not copied`)
      const rec = apt.slice(it, it + ITEM_SIZES[kind])
      if (kind === 1) putU32be(rec, 4, copyAction(apt, apt.u32(it + 4)))
      else if (kind === 3) {
        if (apt.u32(it + 52) || apt.u32(it + 60)) throw new LabError('tile PlaceObject with a name or clip actions is not copied')
        putU32be(rec, 12, shapeMap.get(apt.u32(it + 12))!)
      }
      ptrs.push(apt.append(rec))
    }
    newFrames.push(n, apt.appendU32s(ptrs))
  }
  const frameBytes = new Uint8Array(4 * newFrames.length)
  newFrames.forEach((v, i) => putU32be(frameBytes, 4 * i, v))
  const spr = apt.slice(src, src + 20)
  putU32be(spr, 12, apt.append(frameBytes))
  const newSprite = table.length
  table.push(apt.append(spr))
  apt.put32(movie + 24, apt.appendU32s(table))
  apt.put32(movie + 20, table.length)
  const newGeo = gshtool.buildGeo(gshtool.addShapes(records, geoNew))
  const newGsh = gshtool.buildGsh(images.add(bank, imgNew))
  return [newSprite, newGeo, newGsh]
}

const ITEM_SIZES: Record<number, number> = { 1: 8, 2: 16, 3: 64, 4: 8 }

function copyAction(apt: Apt, block: number): number {
  let end = block
  for (const [at, op] of apt.walk(block)) {
    if (op === 0x8e || op === 0x9b) throw new LabError(`action block 0x${block.toString(16).toUpperCase()} defines a function: not copied`)
    end = at + 1
  }
  apt.pad((((block - apt.length) % 4) + 4) % 4)
  const next = apt.append(apt.slice(block, end), 1)
  for (const [at, op] of apt.walk(next)) {
    if (op === 0x88 || op === 0x96) {
      const o = (at + 4) & ~3
      const n = apt.u32(o), arr = apt.u32(o + 4)
      apt.put32(o + 4, apt.appendU32s(Array.from({ length: n }, (_, k) => apt.u32(arr + 4 * k))))
    }
  }
  return next
}

export function geoTexture(records: gshtool.GeoRecord[], rid: number): number {
  for (const [r, shapes] of records) {
    if (r === rid) {
      const tex = shapes.flat().filter((it) => it.kind === 'texture')
      if (shapes.length !== 1 || tex.length !== 1) throw new LabError(`.geo record ${rid} is not one textured piece`)
      return (tex[0] as { tex: number }).tex
    }
  }
  throw new LabError(`no .geo record ${rid}`)
}

// The name and color lists are pushed last element first
export function patchMain(data: Uint8Array, name: string, color = 0xffffff, id = NEW_ID): Uint8Array {
  const [files, , apt] = openMovie(data)
  const movie = apt.aptOff
  const done = new Set<string>()
  for (let f = 0; f < apt.u32(movie + 8); f++) {
    for (const block of apt.frameActions(movie, f)) {
      if (apt.d[block] !== 0x88) continue
      const pool = apt.pool(block)
      for (const [at, op] of apt.walk(block)) {
        if (op !== 0x96) continue
        const items = apt.getPush(at)
        const vals = items.map((i) => apt.constValue(i, pool))
        const n = vals.length
        const below = n - 1 - id
        if (n >= id + 1 && vals[n - 1] === id && vals[n - 2] === '~kT_THING' && vals[n - 19] === '~kT_VANROEKEL') {
          apt.setPush(at, [...items.slice(0, below), apt.pushStr(block, name), ...items.slice(below, -1), apt.constInt(id + 1)])
          done.add('names')
        } else if (n >= id + 1 && vals[n - 1] === id && vals[n - 2] === 11897431 && vals[n - 19] === 9484461) {
          apt.setPush(at, [...items.slice(0, below), apt.constInt(color), ...items.slice(below, -1), apt.constInt(id + 1)])
          done.add('colors')
        } else if (n >= 2 && vals[n - 2] === 'kGlobal_Max_NumChar' && vals[n - 1] === id) {
          apt.setPush(at, [...items.slice(0, -1), apt.constInt(id + 1)])
          done.add('max')
        }
      }
    }
  }
  const missing = ['colors', 'max', 'names'].filter((k) => !done.has(k))
  if (missing.length) throw new LabError(`main movie: lists not found: [${missing.map((m) => `'${m}'`).join(', ')}]`)
  const [a, c] = apt.build()
  return rebuild(files, a, c)
}

export const BACKGROUND = 'gamelib/bg_main.big'
// The background's color sprites (players 2 and 1): frame id + 1 is a character's, then LOCKED's and ALTERNATE's.
const BACKGROUND_SPRITES = [11, 16]
const LOCKED = 21, LAST_ID = NEW_ID + 8

// The panel's and its picture's (multiply, add); the picture is multiplied to a quarter, then gets 85% of the color.
export function backgroundColors(color: number): [number, number][] {
  const second = [16, 8, 0].reduce((v, k) => v | (Math.floor((((color >> k) & 255) * 85) / 100) << k), 0)
  return [[0xff000000, color], [0xff3f3f3f, second]]
}

export function patchBackground(data: Uint8Array, color: number, id = NEW_ID): Uint8Array {
  const [files, , apt] = openMovie(data)
  for (const n of BACKGROUND_SPRITES) {
    const sprite = apt.character(n)
    const moved = LAST_ID + 2
    if (id + 1 >= LOCKED && apt.u32(sprite + 8) < moved) growBackground(apt, sprite, moved)
    const from = apt.u32(sprite + 8) > moved ? moved : LOCKED
    const places = apt.framePlaces(sprite, from).map(([it]) => apt.slice(it, it + 64))
    if (places.length !== 2) throw new LabError(`the select screen's background sprite ${n} has ${places.length} colors, not 2`)
    backgroundColors(color).forEach(([mul, add], k) => {
      putU32be(places[k], 40, mul)
      putU32be(places[k], 44, add)
    })
    const [count, items, rec] = apt.frame(sprite, id + 1)
    // an empty frame shows the one before it
    const [nextCount, , next] = apt.frame(sprite, id + 2)
    if (!nextCount) [count, copyLook(apt, [count, items])].forEach((v, k) => apt.put32(next + 4 * k, v))
    apt.put32(rec + 4, apt.appendU32s(places.map((p) => apt.append(p))))
    apt.put32(rec, places.length)
  }
  const [a, c] = apt.build()
  return rebuild(files, a, c)
}

// A frame's list with records of its own: the game turns their offsets into addresses once per frame.
function copyLook(apt: Apt, [n, items]: number[]): number {
  return apt.appendU32s(Array.from({ length: n }, (_, i) => {
    const it = apt.u32(items + 4 * i)
    if (apt.u32(it) !== 3 || apt.u32(it + 60)) throw new LabError("the select screen's background has a frame that is not only colors")
    return apt.append(apt.slice(it, it + ITEM_SIZES[3]))
  }))
}

// Moves LOCKED and ALTERNATE to at and at + 1
function growBackground(apt: Apt, sprite: number, at: number) {
  const frames = Array.from({ length: apt.u32(sprite + 8) }, (_, f) => apt.frame(sprite, f))
  if (frames.length !== LOCKED + 2) throw new LabError(`the select screen's background has ${frames.length} frames, not ${LOCKED + 2}`)
  const items = ([n, list]: [number, number, number]) => Array.from({ length: n }, (_, i) => apt.u32(list + 4 * i))
  const labeled = [LOCKED, LOCKED + 1].map((f, k) => {
    const all = items(frames[f]), label = all.find((it) => apt.u32(it) === 2)
    if (label === undefined) throw new LabError(`frame ${f} of the select screen's background has no label`)
    apt.put32(label + 12, at + k)
    return { frame: frames[f].slice(0, 2), plain: all.filter((it) => it !== label) }
  })
  const [locked, alternate] = labeled.map(({ plain }) => [plain.length, apt.appendU32s(plain)])
  const own = (look: number[]) => [look[0], copyLook(apt, look)]
  const table = [...frames.slice(0, LOCKED).map((f) => f.slice(0, 2)), own(locked), ...Array.from({ length: at - LOCKED - 1 }, () => own(alternate)), ...labeled.map((l) => l.frame)]
  apt.put32(sprite + 12, apt.appendU32s(table.flat()))
  apt.put32(sprite + 8, table.length)
}

export function renameArchive(data: Uint8Array, old: string, next: string): Uint8Array {
  const files = loadArchive(data)
  const out: nbig.ArchiveFile[] = files.map(([n, b]) => {
    if (!n.toLowerCase().startsWith(old.toLowerCase() + '.')) throw new LabError(`unexpected file ${n} in ${old}`)
    return [next + n.slice(old.length), b]
  })
  return nbig.save(out, true, files.tag)
}

export function addBankImages(data: Uint8Array, pictures: Map<string, [string, RgbaImage]> = new Map(), copies: Map<string, string> = new Map()): Uint8Array {
  const bank = gshtool.readGsh(data)
  images.add(bank, pictures)
  const sort = images.isSorted(bank.names)
  for (const [name, template] of copies) {
    if (bank.records.has(name)) throw new LabError(`image ${name} exists`)
    bank.records.set(name, bank.record(template))
    bank.names.push(name)
  }
  if (sort) bank.names.sort(images.compareStrings)
  return gshtool.buildGsh(bank)
}

export function bankImageSize(data: Uint8Array, name: string): [number, number] | null {
  const bank = gshtool.readGsh(data)
  const rec = bank.records.get(name)
  if (!rec) return null
  const pic = new gshtool.Picture(rec)
  return [pic.width, pic.height]
}