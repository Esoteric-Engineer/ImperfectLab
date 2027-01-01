import { animations, type Catalog, type Move, MOVE_IDS, MOVES, RANGED, shoots, shotAt } from '../core/build/moves'
import { keys } from '../core/game/roster'
import { NO_SHOTS } from '../core/package/imperfect'
import { store } from './store'

const SHOT_FROM: Record<string, string> = { male: 'ironman', female: 'storm', brute: 'megalith' }

export const shooters = (cat: Catalog) => keys().filter((k) => !NO_SHOTS.includes(k) && cat[k])
export const launchable = (cat: Catalog, move: Move) => move.states.some(shoots) && shooters(cat).some((k) => shotAt(cat, k, move) !== null)
export const launchMoves = (cat: Catalog) => MOVES.filter((m) => animations(cat, store.character.base, m) && launchable(cat, m))
// The character has an animation for the move to throw the grenade from.
export const grenadeThrowable = (cat: Catalog, m: Move) => Boolean(animations(cat, store.character.base, m) || store.character.moves[m.id])
export const rangedAdded = (cat: Catalog) => RANGED.map((id) => MOVE_IDS.get(id)!).filter((m) => !animations(cat, store.character.base, m))

function shotFrom(cat: Catalog): string {
  const c = store.character, body = cat[c.base].body
  if (cat[c.projectile.base]?.body === body && !NO_SHOTS.includes(c.projectile.base)) return c.projectile.base
  const all = shooters(cat), pick = SHOT_FROM[body]
  return all.includes(pick) ? pick : all.find((k) => cat[k].body === body) ?? all[0]
}

// unpicked skips moves already changed
export function takeShots(cat: Catalog, from: string, unpicked: boolean) {
  const c = store.character
  for (const m of [...launchMoves(cat), ...rangedAdded(cat)]) {
    if (shotAt(cat, from, m) === null) continue
    if (unpicked && (c.moves[m.id] || c.moveAnims[m.id] || c.moveIdle.includes(m.id))) continue
    delete c.moveAnims[m.id]
    c.moveIdle = c.moveIdle.filter((id) => id !== m.id)
    c.moves[m.id] = from
  }
}

export function giveProjectile(cat: Catalog | null, on: boolean) {
  const c = store.character, p = c.projectile
  p.on = on
  if (on) p.remove = false
  if (!NO_SHOTS.includes(c.base)) return
  if (!on) {
    for (const id of RANGED) {
      delete c.moves[id]
      delete c.moveEffects[id]
      delete c.moveAnims[id]
    }
    return
  }
  // Daredevil's baton throws already launch it
  if (cat?.[c.base] && c.base !== 'daredevil') takeShots(cat, shotFrom(cat), true)
}

export const batonTip = (where: string) => `The ranged attack, super attack far and dodge exit super attack launch it as the baton leaves the hand, and the baton still flies. For the shot alone, set Baton throw to "off, baton in hand" under ${where}.`