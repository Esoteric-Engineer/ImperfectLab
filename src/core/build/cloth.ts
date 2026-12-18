// Cloth: the game's hanging strips (Elektra's hair, Paradox's tendrils).
import { LabError } from '../errors'
import * as gxtex from '../mnroi/gxtex'
import * as nfxtool from '../mnroi/nfxtool'
import type * as ngmtool from '../mnroi/ngmtool'
import type { RgbaImage } from '../image/rgba'
import { textureHeader, encodeImage } from '../model/bundle'
import type { Skeleton } from '../model/skeleton'
import { CLOTH_FLOATS, clothPanels, type Character, type Cloth, type ClothPiece, type ClothPoint } from '../package/imperfect'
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
    k += p.points.length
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

export function markers(render: ngmtool.Model, sk: Skeleton, c: Cloth, alt: boolean) {
  const first = firstIndexes(c)
  c.pieces.forEach((p, k) => {
    if (!shown(p, alt)) return
    p.points.forEach((q, i) => render.attachments.push(flames.attachment(boneOf(sk, q), CLOTH_KIND, first[k] + i, q.offset)))
  })
}

// Each piece's texture: the game's hair, or an upload named without an underscore so no material suffix matches it.
export function textureNames(c: Cloth, internal: string): string[] {
  const uploads = [...new Set(c.pieces.flatMap((p) => (p.texture ? [p.texture] : [])))]
  return c.pieces.map((p) => (p.texture ? `${internal}cloth${uploads.indexOf(p.texture) + 1}` : STOCK_TEXTURE))
}

export function textureSize(w: number, h: number): [number, number] {
  const fit = (d: number) => Math.max(8, Math.min(TEXTURE_MAX, 2 ** Math.floor(Math.log2(Math.max(1, d)))))
  return [fit(w), fit(h)]
}

export function texture(im: RgbaImage, template: gxtex.TplImage): gxtex.TplImage {
  const [w, h] = textureSize(im.width, im.height)
  return new gxtex.TplImage(textureHeader(template, w, h), encodeImage(im, [w, h]))
}

function colorLine(color: string): string {
  const [r, g, b] = hexRgb(color)
  return `startcol (${hexAlpha(color)},${r},${g},${b})`
}

// The game pulls each column gap toward width / columns, from (top edge) / columns just below the pinned top row.
export const widthKey = (p: ClothPiece) => (p.width * p.columns) / (p.columns - 1)

// Hanging uses elektraHair0's keys, floating winkFireB's.
function body(p: ClothPiece, material: string, color: string): string[] {
  const shared = [
    `material ${material}`,
    colorLine(color),
    `max_particles ${p.rows}`,
    `max_particles3 ${p.columns}`,
    'primitive 5',
    `markertype ${CLOTH_KIND}`,
    `endmarker ${CLOTH_KIND}`,
    `length0 ${num(p.length)}`,
    `width ${num(widthKey(p))}`,
    `mass ${num(p.mass)}`,
    `drag ${num(p.drag)}`,
    ...(p.cutscenes ? [] : ['flags2 0x100']), // hidden while a cutscene plays
  ]
  if (!CLOTH_FLOATS[p.preset]) {
    return [...shared, 'max_particles2 2', `gravity ${num(p.gravity)}`, `turbulence ${num(p.turbulence)}`, 'type_flags2 0x8000080',
      `radius0 ${num(p.radius)}`, `rendermax ${num(Math.max(10, 2 * p.length))}`]
  }
  return [...shared, 'max_particles2 4', 'part_size0 1', `turbulence ${num(p.turbulence)}`, 'type_flags 0x400', `renderradius ${num(Math.max(10, 2 * p.length))}`,
    'anim0 1', 'anim1 1', ...(p.gravity ? [`gravity ${num(p.gravity)}`] : []), ...(p.radius ? [`radius0 ${num(p.radius)}`] : [])]
}

export function effectNames(fx: Effects, c: Cloth, internal: string): [string | null, string | null] | null {
  if (!hasAny(c)) return null
  const prefix = `${fx.prefix(internal)}cl`
  const names = textureNames(c, internal)
  const first = firstIndexes(c)
  const costume = (alt: boolean): string | null => {
    const groups = c.pieces.flatMap((p, k) => {
      if (!shown(p, alt)) return []
      const name = flames.add(fx, CLOTH, body(p, names[k], alt ? p.alt_color : p.color), prefix)
      const panels = clothPanels(p)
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