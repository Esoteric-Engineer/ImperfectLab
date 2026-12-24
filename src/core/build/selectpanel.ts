// The select screen's panel for player 1 as the game draws it.
import { f32be } from '../bytes'
import { LabError } from '../errors'
import type { GameSource } from '../game/source'
import { resizeLanczos } from '../image/resample'
import { RgbaImage } from '../image/rgba'
import type { Apt } from '../mnroi/apt'
import * as gshtool from '../mnroi/gshtool'
import { type Character, image as readImage } from '../package/imperfect'
import { posePicture } from './patch'
import * as portraits from './portraits'
import { BACKGROUND, backgroundColors, NEW_ID, openMovie, P } from './ui'

// Pixels per menu unit: a 4:3 screen shows the menu a tenth taller than wide
const ZOOM = [2, 2.2]
// The part of the panel that a 4:3 screen shows between the 855x480 menu's black bars
const VIEW = { x: 107.5, y: 107.85, width: 352, height: 257 }
const SIZE: [number, number] = [VIEW.width * ZOOM[0], Math.floor(VIEW.height * ZOOM[1])]
const PANEL = { sprite: 16, x: 229.9, y: 240 }
const PORTRAIT = { x: 3.6, y: 101.1 }
const SHADE = { x: 223.2, y: 49.1, lean: 75, height: 355, light: 127 }
const BAND = { bottom: 142.2, alpha: 0x65 }

export type Colors = [mul: number, add: number][]

export interface PanelLayers {
  picture: RgbaImage
  light: Uint8Array
  over: RgbaImage
  stock: Colors
}

type Matrix = [number, number, number, number, number, number]
interface Piece { points: number[][]; at: Matrix; texture: RgbaImage | null; uv: Matrix }

const placed = (apt: Apt, it: number) => [16, 20, 24, 28, 32, 36].map((o) => f32be(apt.d, it + o)) as Matrix
const apply = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
const join = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], ...(apply(a, b[4], b[5]) as [number, number]),
]

function piecesOf(movie: Uint8Array, sprite: number | null, frame: number, at: Matrix): Piece[] {
  const [, files, apt] = openMovie(movie)
  const records = new Map(gshtool.readGeo(files.get('geo')![1]))
  const bank = gshtool.readGsh(files.get('gsh')![1])
  const textures = new Map<number, RgbaImage>()
  const texture = (n: number) => {
    let im = textures.get(n)
    if (!im) {
      const record = bank.record(String(n)), pic = new gshtool.Picture(record)
      textures.set(n, (im = new RgbaImage(pic.width, pic.height, pic.decode(record))))
    }
    return im
  }
  const out: Piece[] = []
  const walk = (ch: number, f: number, m: Matrix) => {
    if (apt.u32(ch) !== 1) {
      for (const [it] of apt.framePlaces(ch, f)) walk(apt.character(apt.u32(it + 12)), 0, join(m, placed(apt, it)))
      return
    }
    for (const items of records.get(apt.u32(ch + 24)) ?? []) {
      const points = items.flatMap((i) => (i.kind === 'triangle' ? i.points : []))
      const fill = items.find((i) => i.kind === 'texture')
      const t = fill?.kind === 'texture' ? fill.matrix : null
      if (points.length) out.push({ points, at: m, texture: fill?.kind === 'texture' ? texture(fill.tex) : null, uv: t ? [t[0], t[1], t[4], t[5], t[12], t[13]] : [1, 0, 0, 1, 0, 0] })
    }
  }
  walk(sprite === null ? apt.aptOff : apt.character(sprite), frame, at)
  return out
}

function sample(im: RgbaImage, u: number, v: number, out: number[]) {
  const x = Math.min(im.width - 1, Math.max(0, u - 0.5)), y = Math.min(im.height - 1, Math.max(0, v - 0.5))
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0
  const x1 = Math.min(im.width - 1, x0 + 1), y1 = Math.min(im.height - 1, y0 + 1)
  const a = (y0 * im.width + x0) * 4, b = (y0 * im.width + x1) * 4, c = (y1 * im.width + x0) * 4, d = (y1 * im.width + x1) * 4
  for (let k = 0; k < 4; k++) out[k] = (im.data[a + k] * (1 - fx) + im.data[b + k] * fx) * (1 - fy) + (im.data[c + k] * (1 - fx) + im.data[d + k] * fx) * fy
}

function draw(pieces: Piece[]): RgbaImage {
  const [W, H] = SIZE
  const out = new RgbaImage(W, H)
  const color = [255, 255, 255, 255]
  for (const { points, at, texture, uv } of pieces) {
    const det = at[0] * at[3] - at[1] * at[2]
    // a mirrored piece (Daredevil's logo) is for player 2's mirrored portrait
    if (det <= 0) continue
    const layer = new RgbaImage(W, H)
    for (let t = 0; t < points.length; t += 3) {
      const tri = points.slice(t, t + 3).map(([x, y]) => apply(at, x, y)).map(([x, y]) => [(x - VIEW.x) * ZOOM[0], (y - VIEW.y) * ZOOM[1]])
      const xs = tri.map((p) => p[0]), ys = tri.map((p) => p[1])
      const side = (a: number[], b: number[], x: number, y: number) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])
      const turn = Math.sign(side(tri[0], tri[1], tri[2][0], tri[2][1]))
      if (!turn) continue
      for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H, Math.max(...ys)); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(W, Math.max(...xs)); x++) {
          const px = x + 0.5, py = y + 0.5
          if (side(tri[0], tri[1], px, py) * turn < 0 || side(tri[1], tri[2], px, py) * turn < 0 || side(tri[2], tri[0], px, py) * turn < 0) continue
          if (texture) {
            const dx = px / ZOOM[0] + VIEW.x - at[4], dy = py / ZOOM[1] + VIEW.y - at[5]
            const [u, v] = apply(uv, (at[3] * dx - at[2] * dy) / det, (at[0] * dy - at[1] * dx) / det)
            sample(texture, u, v, color)
          }
          layer.data.set(color, (y * W + x) * 4)
        }
      }
    }
    out.alphaComposite(layer)
  }
  return out
}

function stockColors(movie: Uint8Array): Colors {
  const [, , apt] = openMovie(movie)
  return apt.framePlaces(apt.character(PANEL.sprite), NEW_ID + 1).map(([it]) => [apt.u32(it + 40), apt.u32(it + 44)])
}

function restPortrait(src: GameSource, c: Character, selectId: number): RgbaImage {
  const ready = c.files.get('ui/select_ready.png')
  if (!ready) return draw(piecesOf(src.entry(portraits.archiveName('c', selectId)), null, 0, [1, 0, 0, 1, PORTRAIT.x, PORTRAIT.y]))
  const own = c.files.get('ui/select_rest.png')
  const [picture, scale, anchor, glow] = posePicture(c, 'rest', readImage(ready), own ? readImage(own) : null)
  const layout = new portraits.SelectLayout(src)
  const canvas = layout.canvases().find(([, pose]) => pose === 'rest')
  if (!canvas) throw new LabError("the select screen's portrait has no REST picture")
  const [s, x, y, w, h] = layout.screenBox(layout.records[canvas[0]])
  const im = layout.compose(canvas[0], picture, scale, anchor, glow, c.ui.fade ?? portraits.FADE)
  const out = new RgbaImage(...SIZE)
  out.paste(resizeLanczos(im, Math.round((w / s) * ZOOM[0]), Math.round((h / s) * ZOOM[1])), Math.round((x + PORTRAIT.x - VIEW.x) * ZOOM[0]), Math.round((y + PORTRAIT.y - VIEW.y) * ZOOM[1]))
  return out
}

export function panelLayers(src: GameSource, c: Character, selectId: number): PanelLayers {
  const [W, H] = SIZE
  const movie = src.entry(P + BACKGROUND)
  // every frame but the first only changes the colors
  const pieces = piecesOf(movie, PANEL.sprite, 1, [1, 0, 0, 1, PANEL.x - 1.45, PANEL.y + 1.05])
  const panel = draw(pieces.filter((p) => !p.texture)), picture = draw(pieces.filter((p) => p.texture))
  const over = restPortrait(src, c, selectId)
  const band = new RgbaImage(W, H)
  const light = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) {
    const my = (y + 0.5) / ZOOM[1] + VIEW.y
    const edge = SHADE.x + SHADE.lean * (1 - (my - SHADE.y) / SHADE.height)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (panel.data[i * 4 + 3]) light[i] = (x + 0.5) / ZOOM[0] + VIEW.x > edge ? SHADE.light : 255
      else over.data[i * 4 + 3] = 0
      if (light[i] && my < BAND.bottom) band.data[i * 4 + 3] = BAND.alpha
    }
  }
  over.alphaComposite(band)
  return { picture, light, over, stock: stockColors(movie) }
}

const channels = (v: number) => [(v >> 16) & 255, (v >> 8) & 255, v & 255]

export function tintPanel(layers: PanelLayers, color: number | null): RgbaImage {
  return paintPanel(layers, color === null ? layers.stock : backgroundColors(color))
}

export function paintPanel({ picture, light, over }: PanelLayers, colors: Colors): RgbaImage {
  const out = new RgbaImage(picture.width, picture.height)
  const panel = channels(colors[0][1])
  // the game multiplies a texel by both numbers' sum
  const mul = channels(colors[1][0]), tint = channels(colors[1][1]).map((v, k) => Math.min(255, v + mul[k]))
  const s = picture.data, o = over.data, d = out.data
  for (let i = 0, p = 0; i < light.length; i++, p += 4) {
    if (!light[i]) continue
    const a = s[p + 3] / 255, above = o[p + 3] / 255, k = (light[i] / 255) * (1 - above)
    for (let c = 0; c < 3; c++) d[p + c] = (panel[c] * (1 - a) + (s[p + c] * tint[c] * a) / 255) * k + o[p + c] * above
    d[p + 3] = 255
  }
  return out
}