// Cloth: the game's hanging strips (Elektra's hair, Paradox's tendrils).
import { LabError } from '../errors'
import * as gxtex from '../mnroi/gxtex'
import * as nfxtool from '../mnroi/nfxtool'
import type * as ngmtool from '../mnroi/ngmtool'
import { RgbaImage, tinted } from '../image/rgba'
import { textureHeader, encodeImage } from '../model/bundle'
import type { Skeleton } from '../model/skeleton'
import { CLOTH_FLOATS, clothLoops, clothPanels, type Character, type Cloth, type ClothPiece, type ClothPoint } from '../package/imperfect'
import { type Effects, hexAlpha, hexRgb, num } from './effects'
import * as flames from './flames'

export const CLOTH_KIND = 76 // past glint's 74/75
export const STOCK_TEXTURE = 'ElektraHairTest', STOCK_BUNDLE = 'elektra'
export const TEXTURE_MAX = 256

const CLOTH = nfxtool.TYPES.indexOf('cloth'), CONTROLLER = nfxtool.TYPES.indexOf('controller')
const PANELS_PER_CONTROLLER = 9 // 3 records each; a block holds at most 28

export const hasAny = (c: Cloth | null | undefined): c is Cloth => Boolean(c?.pieces.length)
export const shown = (p: ClothPiece, alt: boolean) => hexAlpha(alt ? p.alt_color : p.color) > 0
export const anyShown = (c: Cloth, alt: boolean) => c.pieces.some((p) => shown(p, alt))

// Marks an enhanced strip and its piece for game/clothbody.s
export const bodyFlags = (p: ClothPiece, first: number) => (0x40000000 | (first << 16) | (clothLoops(p) ? 0x1000 : 0) | (p.points.length << 8)) >>> 0

// The model's size scales its markers but not effect keys, so the cloth is scaled here.
export function sized(c: Pick<Character, 'cloth' | 'size'>): Cloth {
  const s = c.size
  if (s === 1) return c.cloth
  return { pieces: c.cloth.pieces.map((p) => ({ ...p, length: p.length * s, width: p.width * s, radius: p.radius * s })) }
}

export function firstIndexes(c: Cloth): number[] {
  const out: number[] = []
  let k = 0
  for (const p of c.pieces) {
    out.push(k)
    k += p.points.length + (p.enhanced ? clothPanels(p).length : 0)
  }
  return out
}

export function boneOf(sk: Skeleton, point: ClothPoint): number {
  const node = typeof point.bone === 'number' ? (point.bone < sk.nodes.length ? point.bone : undefined) : sk.node(point.bone)
  if (node === undefined) throw new LabError(`the model has no ${typeof point.bone === 'number' ? `game bone ${point.bone}` : `${point.bone} bone`} for its cloth`)
  return node
}

export function position(sk: Skeleton, point: ClothPoint): [number, number, number] {
  const at = sk.nodes[boneOf(sk, point)].pos
  return [0, 1, 2].map((i) => at[i] + point.offset[i]) as [number, number, number]
}

// The game flares a strip on its second side only, so an enhanced one is two halves from a shared middle marker.
export function strips(p: ClothPiece): [number, number][] {
  const edges = clothPanels(p)
  return p.enhanced ? edges.flatMap(([a, b], i): [number, number][] => [[p.points.length + i, a], [p.points.length + i, b]]) : edges
}

export function strip(p: ClothPiece): Pick<ClothPiece, 'length' | 'width' | 'columns'> {
  return p.enhanced ? { length: (p.length * p.rows) / (p.rows - 1), width: p.width / 2, columns: Math.max(3, p.columns) } : p
}

function sharedBone(sk: Skeleton, a: number, b: number): number {
  const above = new Set<number>()
  for (let n = a; n >= 0; n = sk.nodes[n].parent) above.add(n)
  for (let n = b; n >= 0; n = sk.nodes[n].parent) if (above.has(n)) return n
  return a
}

export function anchors(sk: Skeleton, p: ClothPiece): [number, [number, number, number]][] {
  const out = p.points.map((q): [number, [number, number, number]] => [boneOf(sk, q), q.offset])
  if (p.enhanced) {
    for (const [a, b] of clothPanels(p)) {
      const node = sharedBone(sk, out[a][0], out[b][0]), from = position(sk, p.points[a]), to = position(sk, p.points[b])
      out.push([node, [0, 1, 2].map((i) => (from[i] + to[i]) / 2 - sk.nodes[node].pos[i]) as [number, number, number]])
    }
  }
  return out
}

export function markers(render: ngmtool.Model, sk: Skeleton, c: Cloth, alt: boolean) {
  const first = firstIndexes(c)
  c.pieces.forEach((p, k) => {
    if (!shown(p, alt)) return
    anchors(sk, p).forEach(([node, offset], i) => render.attachments.push(flames.attachment(node, CLOTH_KIND, first[k] + i, offset)))
  })
}

const colorOf = (p: ClothPiece, alt: boolean) => (alt ? p.alt_color : p.color)
const paintKey = (p: ClothPiece, alt: boolean) => `${p.texture ?? ''}|${hexRgb(colorOf(p, alt)).join()}|${p.rows}`

export function textureNames(c: Cloth, internal: string, alt: boolean): string[] {
  const uploads = [...new Set(c.pieces.flatMap((p) => (p.texture && !p.enhanced ? [p.texture] : [])))]
  const painted = [...new Set([false, true].flatMap((side) => c.pieces.filter((p) => p.enhanced && shown(p, side)).map((p) => paintKey(p, side))))]
  return c.pieces.map((p) => {
    if (p.enhanced) return `clothz${internal}n${painted.indexOf(paintKey(p, alt)) + 1}`
    return p.texture ? `${internal}cloth${uploads.indexOf(p.texture) + 1}` : STOCK_TEXTURE
  })
}

export const enhanced = (c: Cloth, alt: boolean) => c.pieces.some((p) => p.enhanced && shown(p, alt))
export const writesDepth = (c: Pick<Character, 'cloth'>): boolean => c.cloth.pieces.some((p) => p.enhanced && (shown(p, false) || shown(p, true)))

export function twoSided(c: Cloth, internal: string): string[] {
  return [...new Set([false, true].flatMap((alt) => textureNames(c, internal, alt).filter((_, k) => c.pieces[k].enhanced && shown(c.pieces[k], alt))))]
}

export function textureSize(w: number, h: number): [number, number] {
  const fit = (d: number) => Math.max(8, Math.min(TEXTURE_MAX, 2 ** Math.floor(Math.log2(Math.max(1, d)))))
  return [fit(w), fit(h)]
}

export function texture(im: RgbaImage, template: gxtex.TplImage): gxtex.TplImage {
  const [w, h] = textureSize(im.width, im.height)
  return new gxtex.TplImage(textureHeader(template, w, h), encodeImage(im, [w, h]))
}

// Where the game reads a segment's two ends: 0 is middle, 1 is right edge (0x803C4AB8).
export const readAt = (segment: number, rows: number): [number, number] => [(segment + 1) / (rows - 1), (segment + 1) / (rows - 1) + 1 / rows]

// Turns the picture to where the game reads it.
export function painted(im: RgbaImage, color: string, rows: number): RgbaImage {
  const src = tinted(im, hexRgb(color))
  const out = new RgbaImage(2 * src.height, src.width)
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v))
  for (let x = 0; x < out.width; x++) {
    const read = ((x + 0.5) / src.height + 1) % 2
    const segment = clamp(Math.floor(read * (rows - 1)) - 1, rows - 2), [from, to] = readAt(segment, rows)
    const down = clamp(((segment + clamp((read - from) / (to - from), 1)) / (rows - 1)) * src.height - 0.5, src.height - 1)
    const row = Math.floor(down), next = Math.min(row + 1, src.height - 1), part = down - row
    for (let y = 0; y < out.height; y++) {
      const a = (row * src.width + y) * 4, b = (next * src.width + y) * 4, o = (y * out.width + x) * 4
      for (let k = 0; k < 4; k++) out.data[o + k] = Math.round(src.data[a + k] * (1 - part) + src.data[b + k] * part)
    }
  }
  return out
}

function colorLine(color: string): string {
  const [r, g, b] = hexRgb(color)
  return `startcol (${hexAlpha(color)},${r},${g},${b})`
}

// The game pulls each column gap toward width / columns, from (top edge) / columns just below the pinned top row.
export const widthKey = (p: Pick<ClothPiece, 'width' | 'columns'>) => (p.width * p.columns) / (p.columns - 1)

// Hanging uses elektraHair0's keys, floating winkFireB's.
function body(p: ClothPiece, material: string, color: string, first: number): string[] {
  const s = strip(p), radius = p.enhanced ? 0 : p.radius // its ball would push only a strip's first column
  const shared = [
    `material ${material}`,
    colorLine(p.enhanced ? '#FFFFFF' : color), // the game mixes up any other color's channels on every second edge
    `max_particles ${p.rows}`,
    `max_particles3 ${s.columns}`,
    'primitive 5',
    `markertype ${CLOTH_KIND}`,
    `endmarker ${CLOTH_KIND}`,
    `length0 ${num(s.length)}`,
    `width ${num(widthKey(s))}`,
    `mass ${num(p.mass)}`,
    `drag ${num(p.drag)}`,
    ...(p.cutscenes ? [] : ['flags2 0x100']), // hidden while a cutscene plays
    ...(p.enhanced ? [`clothflags 0x${bodyFlags(p, first).toString(16)}`] : []),
  ]
  if (!CLOTH_FLOATS[p.preset]) {
    return [...shared, 'max_particles2 2', `gravity ${num(p.gravity)}`, `turbulence ${num(p.turbulence)}`, 'type_flags2 0x8000080',
      `radius0 ${num(radius)}`, ...(p.enhanced ? [] : [`rendermax ${num(Math.max(10, 2 * p.length))}`])]
  }
  return [...shared, 'max_particles2 4', 'part_size0 1', `turbulence ${num(p.turbulence)}`, 'type_flags 0x400', `renderradius ${num(Math.max(10, 2 * p.length))}`,
    'anim0 1', 'anim1 1', ...(p.gravity ? [`gravity ${num(p.gravity)}`] : []), ...(radius ? [`radius0 ${num(radius)}`] : [])]
}

export function effectNames(fx: Effects, c: Cloth, internal: string): [string | null, string | null] | null {
  if (!hasAny(c)) return null
  const prefix = `${fx.prefix(internal)}cl`
  const first = firstIndexes(c)
  const costume = (alt: boolean): string | null => {
    const names = textureNames(c, internal, alt)
    const groups = c.pieces.flatMap((p, k) => {
      if (!shown(p, alt)) return []
      const name = flames.add(fx, CLOTH, body(p, names[k], colorOf(p, alt), first[k]), prefix)
      const panels = strips(p)
      const out: string[] = []
      for (let i = 0; i < panels.length; i += PANELS_PER_CONTROLLER) {
        out.push(flames.add(fx, CONTROLLER, panels.slice(i, i + PANELS_PER_CONTROLLER).flatMap(([a, b]) => [`effectname ${name}`, `marker_index ${first[k] + a}`, `endmarker_id ${first[k] + b}`]), prefix))
      }
      return out
    })
    return groups.length > 1 ? flames.add(fx, CONTROLLER, groups.map((n) => `effectname ${n}`), prefix) : groups[0] ?? null
  }
  return [costume(false), costume(true)]
}

export function label(c: Cloth): string {
  const n = c.pieces.length
  return n === 1 ? 'a cloth piece' : `${n} cloth pieces`
}