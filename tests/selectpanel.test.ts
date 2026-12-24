import { describe, expect, it } from 'vitest'
import { posePicture } from '../src/core/build/patch'
import { paintPanel, type PanelLayers, panelLayers, tintPanel } from '../src/core/build/selectpanel'
import { SelectLayout } from '../src/core/build/portraits'
import * as R from '../src/core/game/roster'
import { encodePng } from '../src/core/image/png'
import { RgbaImage } from '../src/core/image/rgba'
import * as imperfect from '../src/core/package/imperfect'
import { gameSource, ISO } from './helpers'

const filled = (rgba: number[]) => RgbaImage.filled(40, 80, rgba)
const at = (im: RgbaImage, x: number, y: number) => [...im.data.subarray((y * im.width + x) * 4, (y * im.width + x) * 4 + 4)]

describe('the panel colors', () => {
  const layers = (texel: number[], light: number, over: number[] = [0, 0, 0, 0]): PanelLayers => ({
    picture: RgbaImage.filled(1, 1, texel), light: Uint8Array.of(light), over: RgbaImage.filled(1, 1, over), stock: [[0xff000000, 0x005771], [0xff6b6b6b, 0x005b72]],
  })

  it('multiplies the picture by both numbers and blends it over the flat color', () => {
    // Thing's own colors, as measured in the game
    expect(at(paintPanel(layers([68, 68, 68, 109], 255), [[0, 0xb4760a], [0xff6b6b6b, 0x705c34]]), 0, 0)).toEqual([128, 90, 24, 255])
    expect(at(tintPanel(layers([0, 0, 0, 0], 255), 0xa81c1c), 0, 0)).toEqual([0xa8, 0x1c, 0x1c, 255])
    expect(at(tintPanel(layers([255, 255, 255, 255], 255), 0xa81c1c), 0, 0)).toEqual([0x8e + 0x3f, 0x17 + 0x3f, 0x17 + 0x3f, 255])
  })

  it('uses the stock colors without one, and leaves out what is off the panel', () => {
    expect(at(tintPanel(layers([0, 0, 0, 0], 255), null), 0, 0)).toEqual([0, 0x57, 0x71, 255])
    expect(at(tintPanel(layers([255, 255, 255, 255], 0), null), 0, 0)).toEqual([0, 0, 0, 0])
    expect(at(tintPanel(layers([0, 0, 0, 0], 255, [9, 8, 7, 255]), 0xffffff), 0, 0)).toEqual([9, 8, 7, 255])
  })
})

describe("a pose's picture and placement", () => {
  const ready = filled([255, 0, 0, 255]), rest = filled([0, 255, 0, 255])
  const placement = (scale: number): imperfect.Placement => ({ scale, anchor: [1, 2], glow: null })

  it("is READY's when the pose has none of its own", () => {
    const c = imperfect.newCharacter()
    c.ui.select.ready = placement(3)
    expect(posePicture(c, 'rest', ready, null)).toEqual([ready, 3, [1, 2], null])
    expect(posePicture(c, 'readyalt', ready, rest)).toEqual([rest, 3, [1, 2], null])
    // a REST picture without a placement gets its own default
    expect(posePicture(c, 'rest', ready, rest)[1]).toBe(330 / 80)
    c.ui.select.rest = placement(5)
    expect(posePicture(c, 'rest', ready, null)[1]).toBe(5)
  })
})

describe.skipIf(!ISO)('the select-screen panel', () => {
  const layersOf = (c: imperfect.Character) => panelLayers(gameSource(), c, new R.BaseCharacter(gameSource(), c.base).selectId)

  it("draws every base's own REST portrait on it", () => {
    const seen = new Set<string>()
    for (const base of R.keys()) {
      const { light, over, picture, stock } = layersOf({ ...imperfect.newCharacter(), base })
      expect(over.size).toEqual(picture.size)
      expect(stock).toEqual([[0xff000000, 0x005771], [0xff6b6b6b, 0x005b72]])
      let inside = 0, outside = 0, below = 0
      for (let i = 0; i < light.length; i++) {
        if (over.data[i * 4 + 3] < 250) continue
        if (!light[i]) outside++
        else inside++
        if (i >= light.length - over.width * 20) below++
      }
      expect(outside, base).toBe(0)
      expect(inside / light.length, base).toBeGreaterThan(0.2)
      expect(below, base).toBeGreaterThan(1000)
      seen.add(over.data.filter((_, i) => i % 997 === 0).join())
    }
    expect(seen.size).toBe(R.keys().length)
  }, 30000)

  it("draws the character's REST picture, or READY's without one", () => {
    const c = imperfect.newCharacter()
    const middle = () => {
      const { over } = layersOf(c)
      return at(over, 330, 300)
    }
    c.files.set('ui/select_ready.png', encodePng(filled([255, 0, 0, 255])))
    expect(middle()).toEqual([255, 0, 0, 255])
    c.files.set('ui/select_rest.png', encodePng(filled([0, 255, 0, 255])))
    expect(middle()).toEqual([0, 255, 0, 255])
    // REST alone isn't built into the disc either
    c.files.delete('ui/select_ready.png')
    expect(middle()).not.toEqual([0, 255, 0, 255])
  })

  it("leaves out the corner of REST that the game doesn't draw", () => {
    const layout = new SelectLayout(gameSource())
    for (const [i, pose, [w, h]] of layout.canvases()) {
      const im = layout.compose(i, filled([255, 0, 0, 255]), 100, [20, 40], [0, 255, 0, 255], 0)
      const empty = Array.from({ length: w * h }, (_, k) => k).filter((k) => !im.data[k * 4 + 3])
      expect(empty.length, pose).toBe(pose === 'rest' ? 51 * 121 : 0)
      expect(empty.every((k) => k % w >= 256 && k < 121 * w)).toBe(true)
    }
  })
})
