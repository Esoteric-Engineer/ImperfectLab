// Unindexed triangle lists for the 3D preview, all in the game's frame (Z up, facing +Y).
import { u16be, f32be, latin1 } from './bytes'
import type { Mat3, Vec3 } from './mnroi/ngbtool'
import type { BaseCharacter } from './game/roster'
import type { GameSource } from './game/source'
import { RgbaImage } from './image/rgba'
import { hueShift } from './image/filters'
import * as gxtex from './mnroi/gxtex'
import * as ngmtool from './mnroi/ngmtool'
import * as shaders from './build/shaders'
import { BATON } from './build/basemoves'
import { readAt, widthKey } from './build/cloth'
import * as holster from './build/holster'
import { conv, type Tri, unit } from './model/fit'
import type { Model } from './model/glb'
import type { Skeleton } from './model/skeleton'
import { type Character, type ClothPiece, type DamageStage, type Holster, image as readImage } from './package/imperfect'
import { LabError } from './errors'

export interface MeshData {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  image: RgbaImage | null
  alpha: number
  env: RgbaImage | null // sphere map, or the strip when `cel`
  cel: boolean
  envStrength: number
  keys: (string | number)[]
  influences: Float32Array
  influenceKeys: Int32Array
}

export type BoneLine = [[number, number, number], [number, number, number], string | number]

class MeshBuilder {
  pos: number[] = []
  nrm: number[] = []
  uv: number[] = []
  infKeys: number[] = []
  infW: number[] = []
  keys: (string | number)[] = []
  keyIndex = new Map<string | number, number>()

  vertex(p: ArrayLike<number>, n: ArrayLike<number>, uv: ArrayLike<number>, inf: [string | number, number][]) {
    this.pos.push(p[0], p[1], p[2])
    this.nrm.push(n[0], n[1], n[2])
    this.uv.push(uv[0], uv[1])
    for (let k = 0; k < 3; k++) {
      const e = inf[k]
      if (!e) {
        this.infKeys.push(-1)
        this.infW.push(0)
        continue
      }
      let ki = this.keyIndex.get(e[0])
      if (ki === undefined) {
        ki = this.keys.length
        this.keys.push(e[0])
        this.keyIndex.set(e[0], ki)
      }
      this.infKeys.push(ki)
      this.infW.push(e[1])
    }
  }

  done(image: RgbaImage | null, alpha = 1.0, env: RgbaImage | null = null, envStrength = 0, cel = false): MeshData {
    return {
      positions: Float32Array.from(this.pos), normals: Float32Array.from(this.nrm), uvs: Float32Array.from(this.uv),
      image, alpha, env, envStrength, cel, keys: this.keys, influences: Float32Array.from(this.infW), influenceKeys: Int32Array.from(this.infKeys),
    }
  }
}

export function materialImages(model: Model, c: Character): Map<number, RgbaImage> {
  const out = new Map<number, RgbaImage>()
  const specs = new Map(c.materials.map((m) => [m.gltfMaterial, m]))
  model.materials.forEach((mat, i) => {
    const m = specs.get(i)
    try {
      if (m && m.texture && c.files.has(m.texture)) out.set(i, readImage(c.files.get(m.texture)!))
      else if (mat.image !== null) out.set(i, model.image(mat.image))
    } catch {
      // a texture that cannot be read is drawn untextured
    }
  })
  return out
}

export function costumeImage(im: RgbaImage, alt: string, files: Map<string, Uint8Array>): RgbaImage {
  if (alt.startsWith('hue:')) return hueShift(im, parseFloat(alt.slice(4)))
  if (alt !== 'same' && files.has(alt)) return readImage(files.get(alt)!)
  return im
}

// A costume's texture at each damage stage from its undamaged one, null where the stage is off.
export function damageImages(own: RgbaImage, choices: string[], stages: DamageStage[], files: Map<string, Uint8Array>): (RgbaImage | null)[] {
  let prev = own
  return stages.map((st, k) => {
    if (!st.enabled) return null
    const v = choices[k]
    if (v.startsWith('hue:')) prev = hueShift(own, parseFloat(v.slice(4)))
    else if (v !== 'prev') {
      const body = files.get(v)
      if (!body) throw new LabError(`the damage stage ${k + 1} texture ${v} is missing`)
      prev = readImage(body)
    }
    return prev
  })
}

export function sourceMeshes(model: Model, c: Character, flip = false): MeshData[] {
  const images = materialImages(model, c)
  return model.prims.map((prim) => {
    const b = new MeshBuilder()
    for (const tri of prim.tris) for (const k of tri) b.vertex(conv(prim.pos[k], flip), unit(conv(prim.nrm[k], flip)), prim.uv[k], prim.skin[k])
    return b.done(prim.material !== null ? (images.get(prim.material) ?? null) : null)
  })
}

export function fittedMeshes(trisByMat: Map<number, Tri[]>, images: Map<number, RgbaImage | null>, size = 1, finishes = new Map<number, [RgbaImage, number, boolean]>()): MeshData[] {
  return [...trisByMat.keys()].sort((a, b) => a - b).map((slot) => {
    const b = new MeshBuilder()
    for (const t of trisByMat.get(slot)!) for (const [p, n, u, w] of t) b.vertex([p[0] * size, p[1] * size, p[2] * size], n, u, w)
    const [env, strength, cel] = finishes.get(slot) ?? [null, 0, false]
    return b.done(images.get(slot) ?? null, 1.0, env, strength, cel)
  })
}

export function rgba(im: gxtex.TplImage): RgbaImage {
  return new RgbaImage(im.width, im.height, gxtex.decode(im.format, im.base(), im.width, im.height))
}

export function envImage(source: GameSource, name: string): RgbaImage {
  const e = shaders.envMap(name)
  if (!e) throw new LabError(`unknown sphere map ${name}`)
  const names = latin1(source.entry(`Bundles/${e.bundle}.ngt`)).split(/\s+/).filter(Boolean).map((n) => n.toLowerCase())
  const at = names.indexOf(e.name.toLowerCase())
  if (at < 0) throw new LabError(`${e.donor} bundle has no texture ${e.name}`)
  return rgba(gxtex.readTpl(source.entry(`Bundles/${e.bundle}.tpl`))[0][at])
}

export function textureImage(source: GameSource, bundle: string, texture: string, label: string): RgbaImage {
  const names = latin1(source.entry(`Bundles/${bundle}.ngt`)).split(/\s+/).filter(Boolean).map((n) => n.toLowerCase())
  const at = names.indexOf(texture.toLowerCase())
  if (at < 0) throw new LabError(`${label} bundle has no texture ${texture}`)
  return rgba(gxtex.readTpl(source.entry(`Bundles/${bundle}.tpl`))[0][at])
}

// Averages shared edges as game/clothbody.s does. A panel's halves share their first column, and sibling panels their last.
function joinStrips(sheets: number[][][][], closed: boolean) {
  sheets.forEach((sheet, k) => {
    const next = sheets[k + 1] ?? (closed ? sheets[0] : null), end = sheet.length - 1, shared = k % 2 ? end : 0
    if (!next) return
    const half = sheet[shared].map((point, row) => point.map((v, i) => (next[shared][row][i] - v) / 2))
    sheet.forEach((column, c) => column.forEach((point, row) => point.forEach((_, i) => {
      const part = half[row][i] * (1 - Math.abs(c - shared) / end)
      point[i] += part
      next[c][row][i] -= part
    })))
  })
}

// Strips of cloth at rest, laid out as the game does (0x803C21CC), both sides drawn.
export function clothMeshes(strips: [[number, number, number], [number, number, number], Pick<ClothPiece, 'length' | 'width' | 'rows' | 'columns'>][], image: RgbaImage, joined?: { closed: boolean }): MeshData {
  const b = new MeshBuilder()
  const sheets = strips.map(([from, to, { length, width, rows, columns }]) => {
    const span = Math.hypot(...[0, 1, 2].map((i) => to[i] - from[i]))
    const across: [number, number, number] = [to[0] - from[0], to[1] - from[1], 0]
    const side = unit(across.some((v) => v) ? across : [1, 0, 0])
    const at = (row: number, col: number): number[] => {
      const top = [0, 1, 2].map((i) => from[i] + ((to[i] - from[i]) * col) / (columns - 1))
      if (!row) return top
      const down = row / (rows - 1)
      const out = (col * (span * (1 - down) + widthKey({ width, columns }) * down)) / columns
      return [from[0] + side[0] * out, from[1] + side[1] * out, top[2] - (row * length) / rows]
    }
    return Array.from({ length: columns }, (_, col) => Array.from({ length: rows }, (_, row) => at(row, col)))
  })
  if (joined) joinStrips(sheets, joined.closed)
  for (const [k, [from, to, { rows, columns }]] of strips.entries()) {
    const n = unit(to[0] !== from[0] || to[1] !== from[1] ? [to[1] - from[1], from[0] - to[0], 0] : [0, -1, 0])
    for (let col = 0; col + 1 < columns; col++) {
      for (let row = 0; row + 1 < rows; row++) {
        const quad = [[0, 0], [0, 1], [1, 1], [1, 0]].map(([r, c]): [number[], number[]] => [sheets[k][col + c][row + r], [0.5 + 0.5 * readAt(row, rows)[r], c]])
        for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) {
          for (const v of [i, j, k]) b.vertex(quad[v][0], n, quad[v][1], [])
          for (const v of [k, j, i]) b.vertex(quad[v][0], n.map((x) => -x), quad[v][1], [])
        }
      }
    }
  }
  return b.done(image)
}

// A small solid diamond at each point, for markers such as the glowing eyes.
export function pointMeshes(points: [number, number, number][], radius: number, rgba: [number, number, number, number]): MeshData {
  const b = new MeshBuilder()
  const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (const p of points) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const corner = [axes[0].map((v) => v * sx), axes[1].map((v) => v * sy), axes[2].map((v) => v * sz)]
      const tri = sx * sy * sz > 0 ? corner : [corner[0], corner[2], corner[1]]
      const n = unit([sx, sy, sz])
      for (const d of tri) b.vertex([p[0] + d[0] * radius, p[1] + d[1] * radius, p[2] + d[2] * radius], n, [0.5, 0.5], [])
    }
  }
  return b.done(RgbaImage.filled(1, 1, rgba))
}

// What is fixed to the prop bone alone, moved into the holster on the anchor bone.
export function holsteredTris(trisByMat: Map<number, Tri[]>, skeleton: Skeleton, h: Pick<Holster, 'position' | 'rotation'>, bone = BATON, anchor = holster.CHEST): Map<number, Tri[]> {
  const C = holster.center(trisByMat.values(), bone)
  const chest = skeleton.positions()[anchor]
  const R = holster.turn(h.rotation)
  const at = (p: number[]) => {
    const v = holster.apply(R, [p[0] - C[0], p[1] - C[1], p[2] - C[2]])
    return [0, 1, 2].map((k) => chest[k] + h.position[k] + v[k]) as [number, number, number]
  }
  const onBaton = (w: [number, number][]) => w.some(([b, x]) => b === bone && x > 0) && !w.some(([b, x]) => b !== bone && x > 0)
  return new Map([...trisByMat].map(([slot, tris]) => [slot, tris.map((t) => t.map((v): Tri[number] => (onBaton(v[3]) ? [at(v[0]), holster.apply(R, v[1]), v[2], v[3]] : v)) as Tri)]))
}

// What is fixed to the prop bone alone, turned about its middle and moved by the grip's nudge.
export function grippedTris(trisByMat: Map<number, Tri[]>, g: Pick<Holster, 'position' | 'rotation'>, bone = BATON): Map<number, Tri[]> {
  const C = holster.center(trisByMat.values(), bone)
  const R = holster.turn(g.rotation)
  const at = (p: number[]) => {
    const v = holster.apply(R, [p[0] - C[0], p[1] - C[1], p[2] - C[2]])
    return [0, 1, 2].map((k) => C[k] + g.position[k] + v[k]) as [number, number, number]
  }
  const onBaton = (w: [number, number][]) => w.some(([b, x]) => b === bone && x > 0) && !w.some(([b, x]) => b !== bone && x > 0)
  return new Map([...trisByMat].map(([slot, tris]) => [slot, tris.map((t) => t.map((v): Tri[number] => (onBaton(v[3]) ? [at(v[0]), holster.apply(R, v[1]), v[2], v[3]] : v)) as Tri)]))
}

export function baseMeshes(source: GameSource, base: BaseCharacter, alpha = 1.0): MeshData[] {
  const [ngm, ngt, tpl] = base.bundleFiles()
  const [, models] = ngmtool.read(ngm)
  const m = models[0]
  const names = latin1(ngt).split(/\s+/).filter(Boolean).map((n) => n.toLowerCase())
  const [tplImages] = gxtex.readTpl(tpl)
  const nsa = shaders.blocks(source.entry('Materials/Shaders/shaders.nsa'))
  const raw = source.entry('Misc/NormalTable.ngn')
  const count = u16be(raw, 0)
  const normals = Array.from({ length: count }, (_, i) => [f32be(raw, 2 + 12 * i), f32be(raw, 6 + 12 * i), f32be(raw, 10 + 12 * i)])
  const cache = new Map<string, RgbaImage | null>()
  const texture = (part: string): RgbaImage | null => {
    const name = shaders.firstWord(nsa.get(part.toLowerCase())?.get('texture') || part).toLowerCase()
    if (!cache.has(name)) {
      cache.set(name, null)
      const i = names.indexOf(name)
      if (i >= 0 && i < tplImages.length) cache.set(name, rgba(tplImages[i]))
    }
    return cache.get(name)!
  }
  const out: MeshData[] = []
  const start = new Array(m.streams.length).fill(0)
  let off = 0
  for (const [part, stream, strips, lists, count2, , nodes] of m.meshes) {
    const st = m.streams[stream]
    start[stream] += count2
    const idx = m.indices.slice(off, off + strips + lists)
    off += strips + lists
    const tris: number[][] = []
    for (let i = 0; i < strips - 2; i++) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2]
      if (a !== b && b !== c && a !== c) tris.push(i % 2 === 0 ? [a, b, c] : [b, a, c])
    }
    for (let k = strips; k < strips + lists; k += 3) tris.push(idx.slice(k, k + 3))
    const b = new MeshBuilder()
    for (const t of tris) {
      for (const r of t) {
        const [vi, ni, ui] = st.refs[r]
        const v = st.vertices[vi]
        const n = ni < normals.length ? normals[ni] : [0.0, 0.0, 1.0]
        const u = ui < m.uvs.length ? m.uvs[ui] : [0, 0]
        let inf: [number, number][]
        if (st.kind === 2) inf = [0, 1, 2].filter((j) => v[3 + j] > 0).map((j) => [v[6 + j], v[3 + j]])
        else if (st.kind === 1) inf = [[v[3], 1.0]]
        else inf = nodes.length ? [[nodes[0], 1.0]] : []
        b.vertex(v, n, [u[0] / 512.0, u[1] / 512.0], inf)
      }
    }
    out.push(b.done(part < m.parts.length ? texture(m.parts[part]) : null, alpha))
  }
  return out
}

export function gameBones(skeleton: Skeleton, size = 1): BoneLine[] {
  const J = skeleton.positions().map((p): [number, number, number] => [p[0] * size, p[1] * size, p[2] * size])
  return skeleton.nodes.filter((n) => n.parent !== null && n.parent >= 0).map((n) => [J[n.parent], J[n.index], n.index])
}

export function sourceBones(model: Model, flip = false): BoneLine[] {
  return model.joints.filter((j) => j.parent !== null).map((j) => [conv(model.joint(j.parent!).pos, flip), conv(j.pos, flip), j.name])
}

// Bind rotations are the identity, so each vertex follows its bones from where they rest.
export function skin(mesh: MeshData, posed: [Mat3, Vec3][], rest: Vec3[], pos: Float32Array, nrm: Float32Array) {
  const bones = mesh.keys.map((k) => (typeof k === 'number' && k < posed.length ? k : -1))
  const n = mesh.positions.length / 3
  for (let i = 0; i < n; i++) {
    const px = mesh.positions[i * 3], py = mesh.positions[i * 3 + 1], pz = mesh.positions[i * 3 + 2]
    const nx = mesh.normals[i * 3], ny = mesh.normals[i * 3 + 1], nz = mesh.normals[i * 3 + 2]
    let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0, sum = 0
    for (let k = 0; k < 3; k++) {
      const key = mesh.influenceKeys[i * 3 + k], w = mesh.influences[i * 3 + k]
      const bone = key < 0 ? -1 : bones[key]
      if (bone < 0 || w <= 0) continue
      const [R, T] = posed[bone], o = rest[bone]
      const dx = px - o[0], dy = py - o[1], dz = pz - o[2]
      x += w * (R[0][0] * dx + R[0][1] * dy + R[0][2] * dz + T[0])
      y += w * (R[1][0] * dx + R[1][1] * dy + R[1][2] * dz + T[1])
      z += w * (R[2][0] * dx + R[2][1] * dy + R[2][2] * dz + T[2])
      a += w * (R[0][0] * nx + R[0][1] * ny + R[0][2] * nz)
      b += w * (R[1][0] * nx + R[1][1] * ny + R[1][2] * nz)
      c += w * (R[2][0] * nx + R[2][1] * ny + R[2][2] * nz)
      sum += w
    }
    if (sum > 0) {
      pos[i * 3] = x / sum
      pos[i * 3 + 1] = y / sum
      pos[i * 3 + 2] = z / sum
      nrm[i * 3] = a / sum
      nrm[i * 3 + 1] = b / sum
      nrm[i * 3 + 2] = c / sum
    } else {
      pos.set([px, py, pz], i * 3)
      nrm.set([nx, ny, nz], i * 3)
    }
  }
}

export function posedBones(nodes: ngmtool.Node[], posed: [Mat3, Vec3][]): BoneLine[] {
  const out: BoneLine[] = []
  for (let i = 0; i < nodes.length; i++) {
    const parent = nodes[i][2]
    if (parent >= 0 && parent < i) out.push([posed[parent][1], posed[i][1], i])
  }
  return out
}