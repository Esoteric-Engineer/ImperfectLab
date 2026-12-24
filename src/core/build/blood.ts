// Copies of the game's blood effects, which game/blood.s starts in their place.
import { LabError } from '../errors'
import type { Blood } from '../package/imperfect'
import { type Effects, hexAlpha, hexRgb, paint, recolor } from './effects'

// Started by the hit code (fn_8039F8E4, fn_80032EFC) and, from the attacker's tuning, by finishers.
export const EFFECTS = ['clawFlesh', 'bloodSml', 'bloodBlobSml', 'clawBldTrlL', 'clawBldTrlR', 'bladeBldTrlL', 'bladeBldTrlR',
  'NISBloodL', 'NISBloodR', 'asNISBloodL', 'asNISBloodR', 'dc1NISBlood', 'magNISBlood']
// The Thing's and Megalith's, which draws sparks and rock besides blood.
export const THING = 'clawThng'

// Whether both costumes bleed alike; #RRGGBB is #RRGGBBFF.
export function same(b: Blood): boolean {
  const alpha = hexAlpha(b.color)
  return alpha === hexAlpha(b.alt_color) && (alpha === 0 || hexRgb(b.color).join() === hexRgb(b.alt_color).join())
}

function costume(fx: Effects, color: string, prefix: string): Map<string, string> {
  const map = fx.tinted(EFFECTS, color, prefix, hexAlpha(color) ? paint : recolor)
  map.set(THING.toLowerCase(), fx.relinked(THING, prefix, map))
  return new Map([...EFFECTS, THING].map((n) => [n, map.get(n.toLowerCase())!]))
}

export function build(fx: Effects, b: Blood, internal: string): [Map<string, string>, Map<string, string>] {
  for (const name of [...EFFECTS, THING]) if (!fx.has(name)) throw new LabError(`the game's effects have no ${name}`)
  const prefix = `${fx.prefix(internal)}bl`
  const own = costume(fx, b.color, prefix)
  return [own, same(b) ? own : costume(fx, b.alt_color, prefix)]
}

export function bytes(fresh: () => Effects, b: Blood): number {
  const fx = fresh()
  const before = fx.used()
  build(fx, b, 'xx')
  return fx.used() - before
}

// The copies' size depends only on which costumes share or hide theirs.
export const costKey = (b: Blood): 'one' | 'two' | 'hidden' | 'half' => {
  const gone = [b.color, b.alt_color].some((c) => hexAlpha(c) === 0)
  return same(b) ? (gone ? 'hidden' : 'one') : gone ? 'half' : 'two'
}