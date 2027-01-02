import { airThrows, type Character, damageStages, glides, gunOf, longThrows, noWallRunUp, ricochets, shieldThrows, throwReturns, wallDiveRange } from '../package/imperfect'
import { hasAny as hasCel } from './cel'
import { writesDepth } from './cloth'
import { laserOf, ownSounds, pulls, splitsCharge, stretchReturns, throwsDamage } from './patch'

// What a character needs from main.dol patches, for targets that have to provide it another way.
export type DolFeature =
  | 'long_throw' | 'stretch_return' | 'charge_rate' | 'air_throw' | 'shield_throw' | 'ricochet' | 'throw_return' | 'throw_damage' | 'sounds'
  | 'z_energy' | 'z_stealth' | 'z_costume' | 'z_stats' | 'z_size' | 'z_bullet_time' | 'damage_stages' | 'gun' | 'laser'
  | 'impersonate_moves' | 'impersonate_model' | 'impersonate_stats' | 'glide' | 'gun_burst' | 'gun_flash' | 'gun_cutscenes' | 'props' | 'grenade' | 'shot' | 'shot_pierce'
  | 'wall_run_up' | 'wall_dive' | 'blood' | 'cel' | 'range_pull' | 'cloth_depth' | 'cloth_body'

export function dolFeatures(c: Character): DolFeature[] {
  const z = c.zButton
  const out: [DolFeature, boolean][] = [
    ['long_throw', longThrows(c)],
    ['stretch_return', stretchReturns(c)],
    ['charge_rate', splitsCharge(c)],
    ['air_throw', airThrows(c)],
    ['shield_throw', shieldThrows(c)],
    ['ricochet', ricochets(c)],
    ['throw_return', throwReturns(c)],
    ['throw_damage', throwsDamage(c)],
    ['sounds', ownSounds(c)],
    ['z_energy', Boolean(z?.requires.energy)],
    ['z_stealth', Boolean(z?.stealth)],
    ['z_costume', Boolean(z?.costume)],
    ['z_stats', Boolean(z?.stats)],
    ['z_size', z?.size != null],
    ['z_bullet_time', z?.bullet != null],
    ['damage_stages', damageStages(c).length > 0],
    ['gun', gunOf(c) !== null],
    ['laser', laserOf(c) !== null],
    ['impersonate_moves', Boolean(z?.impersonate?.moves)],
    ['impersonate_model', Boolean(z?.impersonate?.model)],
    ['impersonate_stats', Boolean(z?.impersonate?.stats)],
    ['glide', glides(c)],
    ['gun_burst', Boolean(gunOf(c)?.burst)],
    ['gun_cutscenes', Boolean(gunOf(c)?.cutscenes)],
    ['gun_flash', Boolean(gunOf(c)?.flash)],
    ['props', c.props.length > 0],
    ['grenade', c.grenade !== null],
    ['shot', c.shot !== null],
    ['shot_pierce', Boolean(c.shot?.pierce)],
    ['wall_run_up', noWallRunUp(c)],
    ['wall_dive', wallDiveRange(c) !== null],
    ['blood', c.blood !== null],
    ['cel', hasCel(c)],
    ['range_pull', pulls(c)],
    ['cloth_depth', writesDepth(c)],
    ['cloth_body', writesDepth(c)],
  ]
  return out.flatMap(([f, on]) => (on ? [f] : []))
}