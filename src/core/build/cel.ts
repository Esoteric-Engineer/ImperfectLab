// The strip charlight's texture2 names, drawn by game/cel.s.
import { RgbaImage } from '../image/rgba'
import * as gxtex from '../mnroi/gxtex'
import { textureHeader } from '../model/bundle'
import type { Cel, Character, Material } from '../package/imperfect'
import { hexAlpha, hexRgb } from './effects'

export const SIZE = 64
// Toward the key light in camera space, matches cel.s.
export const KEY: [number, number, number] = [-0.5472, 0.6082, 0.5764]
// Strip row a camera-facing surface reads, matches cel.s.
export const FACING = 0.484
export const PREFIX = 'cel_'

const INK_EDGE = 0.2, INK = 0.12
const RIM_EDGE = 0.4, RIM_LIGHT = 0.3
// shadow threshold at `amount` 0 and 1
const SHADOW: [number, number] = [-0.7, 0.9]

export const shaded = (c: Character, m: Material): boolean => c.cel !== null && m.include && m.cel && !m.finish
export const hasAny = (c: Character): boolean => c.materials.some((m) => shaded(c, m))
export const stripName = (internal: string, alt: boolean) => `${PREFIX}${internal.toLowerCase()}${alt ? '_alt' : ''}`

// X is dark to lit. The top half multiplies the texture (edge-on first), the bottom half adds (edge-on last).
export function strip(cel: Cel, alt: boolean): RgbaImage {
  const shadow = hexRgb(alt ? cel.alt_shadow : cel.shadow), rimColor = alt ? cel.alt_rim : cel.rim
  const rim = hexRgb(rimColor), strength = hexAlpha(rimColor) / 255
  const dark = SHADOW[0] + (SHADOW[1] - SHADOW[0]) * cel.amount
  const im = RgbaImage.filled(SIZE, SIZE, [0, 0, 0, 255])
  for (let y = 0; y < SIZE; y++) {
    const added = y >= SIZE / 2
    const facing = (added ? 1 - (y + 0.5) / SIZE : (y + 0.5) / SIZE) / FACING
    for (let x = 0; x < SIZE; x++) {
      const light = ((x + 0.5) / SIZE) * 2 - 1
      const rimmed = facing < RIM_EDGE && light > RIM_LIGHT ? strength : 0
      const ink = facing < INK_EDGE ? INK : 1
      const px = [0, 1, 2].map((k) => (added ? rim[k] * rimmed : (light > dark ? 255 : shadow[k]) * ink * (1 - rimmed)))
      im.data.set([...px.map(Math.round), 255], (y * SIZE + x) * 4)
    }
  }
  return im
}

export function texture(cel: Cel, alt: boolean, template: gxtex.TplImage): gxtex.TplImage {
  const header = textureHeader(template, SIZE, SIZE)
  header[2] = gxtex.RGB565
  return new gxtex.TplImage(header, gxtex.encode(gxtex.RGB565, new Uint8Array(strip(cel, alt).data), SIZE, SIZE))
}