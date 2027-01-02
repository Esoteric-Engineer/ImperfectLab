import { describe, expect, it } from 'vitest'
import * as moves from '../src/core/build/moves'
import { LabError } from '../src/core/errors'
import { BASES } from '../src/core/game/roster'
import * as asftool from '../src/core/mnroi/asftool'
import { Model } from '../src/core/model/glb'
import * as imperfect from '../src/core/package/imperfect'
import type { Json } from '../src/core/mnroi/gltf'
import { archive, makeGlb, pngBytes, sha } from './helpers'

function character(): imperfect.Character {
  const c = imperfect.newCharacter()
  c.internalName = 'TestHero'
  c.displayName = 'TEST HERO'
  c.base = 'wolverine'
  c.glb = makeGlb()
  c.materials = [{ ...imperfect.newMaterial(0, 'skin', true, '', [64, 64]), texture: 'textures/skin.png', alt: 'hue:120' }]
  c.files = new Map([['textures/skin.png', pngBytes()], ['ui/hud.png', pngBytes(64, 64)]])
  c.mapping = new Map([[1, 'mixamorig:Hips']])
  c.overrides = new Map([['mixamorig:LeftHandMiddle1', 48]])
  c.stats = { normal: [1, 2, 3, 4, 5, 6], alt: [7, 6, 5, 4, 3, 2] }
  c.gameplay = { damage_taken: 0.8, lift: 'heavy', wire_swing: true, rage_duration: 15000 }
  c.aura = { mode: 'tint', tint: 'power', color: '#112233', alt_color: '#445566' }
  c.ui.select = { ready: { scale: 0.5, anchor: [10, 20], glow: '#11223344' } }
  c.credits = { author: 'me', description: 'a test', assets: [{ what: 'model', by: 'me', license: 'CC0', url: '' }] }
  return c
}

function withManifest(files: Record<string, Uint8Array>, edit?: (m: Json) => void): Uint8Array {
  const m = imperfect.manifest(character())
  m.files = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha(v)]))
  edit?.(m)
  return archive({ ...files, 'manifest.json': JSON.stringify(m) })
}

function rejected(data: Uint8Array, text = '') {
  expect(() => imperfect.load(data)).toThrow(LabError)
  expect(() => imperfect.load(data)).toThrow(text)
}

describe('round trip', () => {
  it('saves and loads the same character, byte for byte', () => {
    const c = character()
    const data = imperfect.save(c)
    const d = imperfect.load(data)
    expect(imperfect.manifest(d)).toEqual(imperfect.manifest(c))
    expect(imperfect.save(d)).toEqual(data)
  })

  it('writes aura.set only for an effect set, and refuses swapping one', () => {
    const c = character()
    expect(imperfect.manifest(c).aura).toEqual({ mode: 'tint', tint: 'power', color: '#112233', alt_color: '#445566' })
    c.aura.set = 'base'
    expect(imperfect.manifest(c).aura).toEqual({ mode: 'tint', tint: 'power', color: '#112233', alt_color: '#445566' })
    c.aura.set = 'doom'
    expect((imperfect.manifest(c).aura as Json).set).toBe('doom')
    const d = imperfect.load(imperfect.save(c))
    expect(imperfect.auraSet(d)).toBe('doom')
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
    expect(imperfect.problems(c).some(([level]) => level === 'error')).toBe(false)
    c.aura.mode = 'swap'
    expect(imperfect.problems(c)).toContainEqual(['error', 'the effect set has no costume 2 effects to swap in: pick Base or Tint on the Aura page'])
    expect(() => imperfect.fromManifest(imperfect.manifest(c), new Map(c.files))).toThrow(/can't be swapped/)
  })

  it('writes fit.floor_from_mesh only when it is on', () => {
    const c = character()
    expect((imperfect.manifest(c).model as Json).fit).toEqual({ scale: null, torso_squash: true, flip: null })
    expect(imperfect.load(imperfect.save(c)).fit.floor_from_mesh).toBe(false)
    c.fit.floor_from_mesh = true
    expect((imperfect.manifest(c).model as Json).fit).toEqual({ scale: null, torso_squash: true, flip: null, floor_from_mesh: true })
    const d = imperfect.load(imperfect.save(c))
    expect(d.fit.floor_from_mesh).toBe(true)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
  })

  it('writes model.size only when it is not 1', () => {
    const c = character()
    expect((imperfect.manifest(c).model as Json).size).toBeUndefined()
    expect(imperfect.load(imperfect.save(c)).size).toBe(1)
    c.size = 1.3
    expect((imperfect.manifest(c).model as Json).size).toBe(1.3)
    const d = imperfect.load(imperfect.save(c))
    expect(d.size).toBe(1.3)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
    const m = imperfect.manifest(c) as Json
    const bad = (size: unknown) => () => imperfect.fromManifest({ ...m, model: { ...(m.model as Json), size } }, new Map())
    expect(bad(0.05)).toThrow(/from 0.1 to 3/)
    expect(bad(4)).toThrow(/from 0.1 to 3/)
    expect(bad('big')).toThrow(/must be a number/)
  })

  it('saves and loads damage stages, and leaves them out at their defaults', () => {
    const c = character()
    const m0 = imperfect.manifest(c) as Json
    expect(m0.model.damage_stages).toBeUndefined()
    expect(m0.model.materials[0].damage).toBeUndefined()
    expect(imperfect.load(imperfect.save(c)).damageStages).toEqual(imperfect.defaultDamageStages())
    c.damageStages = [{ enabled: true, health: 80 }, { enabled: false, health: 50 }, { enabled: true, health: 20 }]
    c.materials[0].damage = { normal: ['textures/mat0_d1.png', 'prev', 'hue:-40'], alt: ['prev', 'prev', 'textures/mat0_d3_alt.png'] }
    c.files.set('textures/mat0_d1.png', pngBytes())
    c.files.set('textures/mat0_d3_alt.png', pngBytes())
    expect(imperfect.problems(c).filter(([level]) => level === 'error')).toEqual([])
    expect(imperfect.damageStages(c)).toEqual([[0, 0.8], [2, 0.2]])
    const d = imperfect.load(imperfect.save(c))
    expect(d.damageStages).toEqual(c.damageStages)
    expect(d.materials[0].damage).toEqual(c.materials[0].damage)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))

    const m = imperfect.manifest(c) as Json
    const files = new Map(c.files)
    const withStages = (stages: unknown) => () => imperfect.fromManifest({ ...m, model: { ...m.model, damage_stages: stages } }, files)
    expect(withStages([{ enabled: true, health: 0 }, { health: 50 }, { health: 25 }])).toThrow(/from 1 to 99/)
    expect(withStages([{ enabled: true, health: 100 }, { health: 50 }, { health: 25 }])).toThrow(/from 1 to 99/)
    expect(withStages([{ enabled: true, health: 50.5 }, { health: 50 }, { health: 25 }])).toThrow(/must be a number/)
    expect(withStages([{ health: 50 }])).toThrow(/3 stages/)
    expect(withStages([{ health: 50, color: 'red' }, { health: 50 }, { health: 25 }])).toThrow(/unknown key/)
    expect(withStages([{ health: 25 }, { health: 50 }, { health: 75 }])).not.toThrow()
    const withDamage = (damage: unknown) => () => imperfect.fromManifest({ ...m, model: { ...m.model, materials: [{ ...m.model.materials[0], damage }] } }, files)
    expect(withDamage({ normal: ['hue:999', 'prev', 'prev'] })).toThrow(/from -360 to 360/)
    expect(withDamage({ normal: ['ui/hud.png', 'prev', 'prev'] })).toThrow(/not valid/)
    expect(withDamage({ normal: ['textures/gone.png', 'prev', 'prev'] })).toThrow(/lacks/)
    expect(withDamage({ normal: ['prev'] })).toThrow(/3 stages/)
    expect(withDamage({ both: ['prev', 'prev', 'prev'] })).toThrow(/unknown key/)
    expect(withDamage({ alt: ['hue:10', 'prev', 'prev'] })().materials[0].damage).toEqual({ normal: ['prev', 'prev', 'prev'], alt: ['hue:10', 'prev', 'prev'] })

    c.damageStages = [{ enabled: true, health: 20 }, { enabled: false, health: 50 }, { enabled: true, health: 40 }]
    expect(imperfect.problems(c).map(([, msg]) => msg)).toContain('each damage stage must be at a lower health than the one before it: change the levels on the Materials page')
    c.damageStages = [{ enabled: true, health: 80 }, { enabled: false, health: 50 }, { enabled: true, health: 20 }]
    c.files.delete('textures/mat0_d3_alt.png')
    expect(imperfect.problems(c)).toContainEqual(['error', 'the damage stage 3 texture of skin (costume 2) is missing'])
    c.materials[0].damage = { normal: ['prev', 'textures/mat0_d1.png', 'prev'], alt: imperfect.noDamage().alt }
    expect(imperfect.damageStages(c)).toEqual([])
    expect(imperfect.problems(c)).toContainEqual(['warning', 'damage stages are ticked but no material changes texture at them: pick textures on the Materials page'])
  })

  it('saves and loads a material finish, and leaves it out when there is none', () => {
    const c = character()
    expect((imperfect.manifest(c) as Json).model.materials[0].finish).toBeUndefined()
    expect(imperfect.load(imperfect.save(c)).materials[0].finish).toBeNull()
    c.materials[0].finish = { envmap: 'GE_env_Iron', intensity: 0.65 }
    const d = imperfect.load(imperfect.save(c))
    expect(d.materials[0].finish).toEqual({ envmap: 'GE_env_Iron', intensity: 0.65 })
    expect(imperfect.save(d)).toEqual(imperfect.save(c))

    const m = imperfect.manifest(c) as Json
    const withFinish = (finish: unknown) => () => imperfect.fromManifest({ ...m, model: { ...m.model, materials: [{ ...m.model.materials[0], finish }] } }, new Map(c.files))
    expect(withFinish({ envmap: 'ge_env_winkonyx', intensity: 0.5 })().materials[0].finish).toEqual({ envmap: 'GE_env_WinkOnyx', intensity: 0.5 })
    expect(withFinish(null)().materials[0].finish).toBeNull()
    expect(withFinish({ envmap: 'GE_env_SpiderShine', intensity: 0.5 })).toThrow(/unknown finish envmap/)
    expect(withFinish({ envmap: 'GE_env_Iron', intensity: 1.5 })).toThrow(/from 0 to 1/)
    expect(withFinish({ envmap: 'GE_env_Iron' })).toThrow(/must be a number/)
    expect(withFinish({ intensity: 0.5 })).toThrow(/wrong type/)
    expect(withFinish({ envmap: 'GE_env_Iron', intensity: 0.5, alpha: 1 })).toThrow(/unknown key/)
  })

  it('loads a file with more than 64 members', () => {
    const c = character()
    for (let i = 0; i < 100; i++) c.files.set(`textures/extra${i}.png`, pngBytes())
    expect(imperfect.load(imperfect.save(c)).files.size).toBe(c.files.size)
    for (let i = 100; i < 260; i++) c.files.set(`textures/extra${i}.png`, pngBytes())
    expect(imperfect.problems(c).some(([level, msg]) => level === 'error' && msg.includes('at most 254'))).toBe(true)
  })

  it('warns as the project nears the size limit, and refuses a file over it', () => {
    const c = character()
    const noise = (n: number) => {
      const out = new Uint8Array(n)
      for (let i = 0, x = 1; i < n; i++) out[i] = (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16
      out.set(pngBytes())
      return out
    }
    const warned = () => imperfect.problems(c).filter(([, msg]) => msg.includes('holds at most 128 MB'))
    const base = imperfect.projectSize(c)
    expect(base).toBe(c.glb!.length + [...c.files.values()].reduce((n, d) => n + d.length, 0))
    const block = noise(16 << 20)
    for (let i = 0; i < 5; i++) c.files.set(`textures/big${i}.png`, block)
    expect(imperfect.projectSize(c)).toBe(base + (80 << 20))
    expect(warned()).toEqual([])
    const zip = (n: number) => {
      const files = Object.fromEntries(Array.from({ length: n }, (_, i) => [`textures/big${i}.png`, block]))
      return withManifest({ 'model/model.glb': makeGlb(), 'textures/skin.png': pngBytes(), ...files })
    }
    expect(imperfect.load(zip(5)).files.size).toBe(6)
    c.files.set('textures/big5.png', block)
    expect(warned()).toEqual([['warning', expect.stringContaining('remove what')]])
    for (let i = 6; i < 8; i++) c.files.set(`textures/big${i}.png`, block)
    expect(warned()).toEqual([['warning', expect.stringContaining("can't be saved")]])
    rejected(zip(8), 'more than 128 MB')
  }, 60000)

  it('finds problems', () => {
    const c = character()
    expect(imperfect.problems(c).filter((p) => p[0] === 'error')).toEqual([])
    c.internalName = 'Has Space'
    c.displayName = 'lower case'
    const msgs = imperfect.problems(c).map(([, m]) => m).join(' ')
    expect(msgs).toContain('internal name')
    expect(msgs).toContain('display name')
  })

  it('saves and loads base moves', () => {
    const c = character()
    c.base = 'daredevil'
    c.baseMoves = { throw_reach: 35, throw_cable: false }
    const d = imperfect.load(imperfect.save(c))
    expect(d.baseMoves).toEqual({ throw_reach: 35, throw_cable: false })
  })

  it('saves and loads the holster, which needs a prop on the baton and the cable off', () => {
    const c = character()
    c.base = 'daredevil'
    c.baseMoves = { holster: { position: [0.05, -0.2, 0.1], rotation: [0, 90, -45] } }
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    expect(errors(c)).toContain('cable')
    expect(errors(c)).toContain('bone 39')
    c.baseMoves.throw_cable = false
    c.materials[0].bind = 39
    expect(errors(c)).toBe('')
    const d = imperfect.load(imperfect.save(c))
    expect(d.baseMoves).toEqual(c.baseMoves)
    d.materials[0].bind = null
    d.mapping.set(39, 'mixamorig:RightHand')
    expect(errors(d)).toBe('')
    d.base = 'wolverine'
    expect(errors(d)).toContain('Daredevil')
  })

  it('saves and loads the grip, which needs a prop on the baton, and in the left hand the cable off', () => {
    const c = character()
    c.base = 'daredevil'
    c.baseMoves = { grip: { hand: 'left', position: [0.01, -0.02, 0.03], rotation: [0, 0, 45] } }
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    expect(errors(c)).toContain('cable')
    expect(errors(c)).toContain('bone 39')
    c.materials[0].bind = 39
    c.baseMoves.grip!.hand = 'right'
    expect(errors(c)).toBe('')
    c.baseMoves.grip!.hand = 'left'
    c.baseMoves.throw_cable = false
    expect(errors(c)).toBe('')
    const unaimed = (x: imperfect.Character) => imperfect.problems(x).some(([l, m]) => l === 'warning' && m.includes("can't aim up or down"))
    expect(unaimed(c)).toBe(true)
    c.baseMoves.no_throw = 'in_hand'
    expect(unaimed(c)).toBe(false)
    delete c.baseMoves.no_throw
    c.baseMoves.grip!.hand = 'right'
    expect(unaimed(c)).toBe(false)
    c.baseMoves.grip!.hand = 'left'
    expect(imperfect.load(imperfect.save(c)).baseMoves).toEqual(c.baseMoves)
    c.mapping.set(59, 'mixamorig:LeftHand')
    expect(errors(c)).toContain('bone 59')
    c.mapping.delete(59)
    c.zButton = { stealth: null, costume: null, stats: null, size: null, bullet: null, gun: imperfect.defaultGun('left'), laser: null, impersonate: null, requires: {} }
    expect(errors(c)).toContain('gun in the left hand')
    c.zButton = null
    const glb = makeGlb()
    const read = (grip: Json) => withManifest({ 'model/model.glb': glb }, (m) => { m.base = 'daredevil'; m.base_moves = { grip } })
    expect(imperfect.load(read({ hand: 'left' })).baseMoves.grip).toEqual(imperfect.defaultGrip('left'))
    rejected(read({ hand: 'middle' }), 'grip.hand')
    rejected(read({ position: [0, 0, 1] }), 'grip.position')
  })

  it('saves and loads the shield throw, which needs the prop, the grip and the baton throw as it is', () => {
    const c = character()
    c.base = 'daredevil'
    c.baseMoves = { shield_throw: { return: 'physics' } }
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    expect(errors(c)).toContain('bone 39')
    expect(errors(c)).toContain('Baton held in')
    expect(errors(c)).toContain('cable')
    c.materials[0].bind = 39
    c.baseMoves.grip = imperfect.defaultGrip('left')
    c.baseMoves.throw_cable = false
    expect(errors(c)).toBe('')
    expect(imperfect.problems(c).some(([, m]) => m.includes("can't aim up or down"))).toBe(false)
    const clash = (edit: (x: imperfect.Character) => void, text: string) => {
      const d = imperfect.load(imperfect.save(c))
      edit(d)
      expect(errors(d)).toContain(text)
    }
    clash((x) => (x.baseMoves.no_throw = 'in_hand'), 'baton throw, which is off')
    clash((x) => (x.baseMoves.throw_reach = 20), 'reach does nothing')
    clash((x) => (x.baseMoves.air_throw = true), 'air throw flies the baton')
    clash((x) => (x.projectile.remove = true), 'projectile removal')
    c.baseMoves.shield_throw = { return: 'fly_back' }
    expect(imperfect.load(imperfect.save(c)).baseMoves).toEqual(c.baseMoves)
    const glb = makeGlb()
    const read = (v: Json, base = 'daredevil') => withManifest({ 'model/model.glb': glb }, (m) => { m.base = base; m.base_moves = { shield_throw: v } })
    expect(imperfect.load(read({})).baseMoves.shield_throw).toEqual({ return: 'physics' })
    rejected(read({ return: 'boomerang' }), 'shield_throw.return')
    rejected(read({}, 'wolverine'), 'Daredevil')
  })

  it('saves and loads the baton ricochet, which needs the prop and the baton throws as they are', () => {
    const c = character()
    c.base = 'daredevil'
    c.baseMoves = { ricochet: imperfect.defaultRicochet() }
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    expect(errors(c)).toContain('bone 39')
    expect(errors(c)).toContain('cable')
    c.materials[0].bind = 39
    c.baseMoves.throw_cable = false
    expect(errors(c)).toBe('')
    const clash = (edit: (x: imperfect.Character) => void, text: string) => {
      const d = imperfect.load(imperfect.save(c))
      edit(d)
      expect(errors(d)).toContain(text)
    }
    clash((x) => (x.baseMoves.no_throw = 'in_hand'), 'baton throw, which is off')
    clash((x) => (x.baseMoves.shield_throw = { return: 'physics' }), 'both launch what the hand holds')
    clash((x) => (x.projectile.remove = true), 'projectile removal')
    clash((x) => (x.projectile.on = true), "another can't be swapped in")
    clash((x) => (x.moves = { RangedAttack: 'elektra' }), 'taken from another character')
    clash((x) => (x.moveReach = { SuperAttackFar: { distance: 9 } }), 'is stretched')
    clash((x) => (x.moveIdle = ['DodgeExitSuperAttack']), 'plays the idle')
    c.baseMoves = { ...c.baseMoves, throw_reach: 20, air_throw: true, air_throw_reach: 12, throw_return: true, grip: imperfect.defaultGrip('left'), ricochet: { min_bounces: 2, max_bounces: 10, knockback: false, repeat_hits: false, debris: false, return_time: 2.5, damage: 45, trail: { color: '#FF0000', alt_color: '#00FF0000' } } }
    expect(errors(c)).toBe('')
    expect(imperfect.problems(c).some(([, m]) => m.includes("can't aim up or down"))).toBe(false)
    expect(imperfect.longThrows(c)).toBe(false)
    expect(imperfect.load(imperfect.save(c)).baseMoves).toEqual(c.baseMoves)
    const glb = makeGlb()
    const read = (v: Json, base = 'daredevil') => withManifest({ 'model/model.glb': glb }, (m) => { m.base = base; m.base_moves = { ricochet: v } })
    const bounces = (v: Json) => imperfect.load(read(v)).baseMoves.ricochet
    expect(bounces({})).toEqual({ min_bounces: 1, max_bounces: 3, knockback: true, repeat_hits: true, debris: true, return_time: 5 })
    expect(bounces({ min_bounces: 5 })).toMatchObject({ min_bounces: 5, max_bounces: 5 })
    expect(bounces({ max_bounces: 1 })).toMatchObject({ min_bounces: 1, max_bounces: 1 })
    expect(bounces({ knockback: false })).toMatchObject({ knockback: false })
    expect(bounces({ repeat_hits: false })).toMatchObject({ knockback: true, repeat_hits: false })
    expect(bounces({ debris: false, return_time: 0 })).toMatchObject({ debris: false, return_time: 0 })
    expect(bounces({ return_time: 2.5 })).toMatchObject({ debris: true, return_time: 2.5 })
    expect(bounces({ damage: 12 })).toMatchObject({ damage: 12 })
    expect(bounces({ damage: null, trail: null, debris: null, return_time: null })).toEqual(imperfect.defaultRicochet())
    expect(bounces({ trail: {} })!.trail).toEqual({ color: imperfect.RICOCHET_TRAIL, alt_color: imperfect.RICOCHET_TRAIL })
    expect(bounces({ trail: { color: '#FF000080' } })!.trail).toEqual({ color: '#FF000080', alt_color: '#FF000080' })
    for (const v of [0, 1001, 2.5]) rejected(read({ damage: v }), 'ricochet.damage')
    rejected(read({ trail: { color: 'red' } }), 'ricochet.trail.color')
    rejected(read({ trail: { alt_color: 7 } }), 'ricochet.trail.alt_color')
    rejected(read({ trail: { colour: '#FF0000' } }), 'ricochet.trail')
    rejected(read({ knockback: 'yes' }), 'ricochet.knockback')
    rejected(read({ repeat_hits: 1 }), 'ricochet.repeat_hits')
    rejected(read({ debris: 'no' }), 'ricochet.debris')
    for (const v of [-1, 30.5, '5']) rejected(read({ return_time: v }), 'ricochet.return_time')
    rejected(read({ min_bounces: 0 }), 'ricochet.min_bounces')
    rejected(read({ max_bounces: 11 }), 'ricochet.max_bounces')
    rejected(read({ min_bounces: 1.5 }), 'ricochet.min_bounces')
    rejected(read({ min_bounces: 4, max_bounces: 2 }), 'at least min_bounces')
    rejected(read({ bounces: 2 }), 'ricochet')
    rejected(read({}, 'wolverine'), 'Daredevil')
  })

  it('saves and loads moves held apart from the holster default', () => {
    const c = character()
    c.base = 'daredevil'
    c.materials[0].bind = 39
    c.baseMoves = { throw_cable: false, holster: { ...imperfect.defaultHolster(), drawn: { Block: true, SuperBlock: false } } }
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    expect(errors(c)).toBe('')
    expect(imperfect.load(imperfect.save(c)).baseMoves).toEqual(c.baseMoves)
    c.baseMoves.holster!.drawn = { SuperAttackFar: false }
    expect(errors(c)).toContain('throws or hits with the baton')
    c.baseMoves.holster!.drawn = { PowerOn: true }
    expect(errors(c)).toContain('the holster decides')
  })

  it('saves and loads a gun as a Z action, which needs a part fixed to its bone', () => {
    const c = character()
    const g: imperfect.Gun = { ...imperfect.defaultGun('left'), damage: 25, energy: 12.5, bullets: 3, automatic: true }
    c.zButton = { stealth: null, costume: null, stats: null, size: null, bullet: null, gun: g, laser: null, impersonate: null, requires: {} }
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    expect(errors(c)).toContain('bone 59')
    c.materials[0].bind = 59
    expect(errors(c)).toBe('')
    const d = imperfect.load(imperfect.save(c))
    expect(imperfect.gunOf(d)).toEqual(g)
    expect(imperfect.gunOf(imperfect.load(imperfect.save(character())))).toBeNull()
    d.base = 'johnnyohm'
    expect(errors(d)).toBe('')
    d.base = 'daredevil'
    expect(errors(d)).toBe('')
    for (const [base, bone] of [['paradox', 81], ['thing', 66]] as const) {
      d.base = base
      expect(errors(d)).toContain(`bone ${bone}`)
    }
    d.zButton!.gun = { ...g, side: 'right' }
    d.base = 'daredevil'
    expect(errors(d)).toContain('bone 88')
    const m = imperfect.manifest(c) as Record<string, Record<string, Json>>
    expect(m.z_button.gun).toEqual({ side: 'left', damage: 25, energy: 12.5, bullets: 3, automatic: true, holster: imperfect.gunHolster('left'), flash: true })
    expect(m.gun).toBeUndefined()
    c.zButton!.gun = { ...g, sound: [116, 3] }
    expect(imperfect.gunOf(imperfect.load(imperfect.save(c)))).toEqual({ ...g, sound: [116, 3] })
    expect((imperfect.manifest(c) as Record<string, Record<string, Record<string, Json>>>).z_button.gun.sound).toBe('116:3')
  })

  it('saves and loads a gun holstered on the back with a part that swaps into it, which needs that part fixed to the swap bone', () => {
    const c = character()
    const holster = imperfect.gunHolster('left', 'back_left')
    const g: imperfect.Gun = { ...imperfect.defaultGun('left'), holster, swap: { position: [-0.04, -0.18, 0.06], rotation: [-90, -45, 0] } }
    c.zButton = { stealth: null, costume: null, stats: null, size: null, bullet: null, gun: g, laser: null, impersonate: null, requires: {} }
    c.materials[0].bind = 59
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    expect(errors(c)).toContain('bone 72 to swap')
    c.materials.push({ ...c.materials[0], gltfMaterial: 1, suffix: '_s', bind: 72 })
    expect(errors(c)).toBe('')
    expect(imperfect.gunOf(imperfect.load(imperfect.save(c)))).toEqual(g)
    expect((imperfect.manifest(c) as Record<string, Record<string, Record<string, Json>>>).z_button.gun.holster).toEqual({ place: 'back_left', position: [-0.05, -0.2, 0.05], rotation: [-90, -45, 180] })
    c.base = 'daredevil'
    expect(errors(c)).toContain('bone 88 to swap')
    expect(imperfect.swapBone('daredevil', 'right')).toBe(89)
    expect(imperfect.gunHolster('right', 'back_right')).toEqual({ place: 'back_right', position: [0.05, -0.2, 0.05], rotation: [-90, 45, 180] })
    expect(imperfect.gunHolster('right', 'hip_left')).toEqual({ place: 'hip_left', position: [-0.1, 0, -0.18], rotation: [0, 90, 0] })
    expect(imperfect.mirrorPlace('back_left')).toBe('back_right')
  })

  it("reads a gun from a file, and an earlier build's gun as a Z action", () => {
    const glb = makeGlb()
    // a file without flash has none, though a new gun gets one
    const unflashed = (side: imperfect.GunSide) => { const g = imperfect.defaultGun(side); delete g.flash; return g }
    const ok = (gun: Json) => imperfect.gunOf(imperfect.load(withManifest({ 'model/model.glb': glb }, (m) => { m.z_button = { gun } })))
    expect(ok({ side: 'right' })).toEqual(unflashed('right'))
    expect(ok({ side: 'left', damage: 40, bullets: 10, energy: 0 })).toMatchObject({ damage: 40, bullets: 10, energy: 0 })
    const bad = (gun: Json, text: string) => rejected(withManifest({ 'model/model.glb': glb }, (m) => { m.z_button = { gun } }), text)
    bad({ side: 'middle' }, 'gun.side')
    bad({ damage: 0 }, 'gun.damage')
    bad({ bullets: 11 }, 'gun.bullets')
    bad({ bullets: 2.5 }, 'gun.bullets')
    bad({ energy: 101 }, 'gun.energy')
    bad({ automatic: 1 }, 'gun.automatic')
    bad({ drawn: { Run: true } }, 'unknown key')
    bad({ holster: { position: [0, 0, 1], rotation: [0, 0, 0] } }, 'gun.holster.position')
    bad({ holster: { place: 'pocket' } }, 'gun.holster.place')
    bad({ swap: { position: [0, 0, 1] } }, 'gun.swap.position')
    bad({ swap: { at: 'back' } }, 'unknown key')
    expect(ok({ side: 'left', holster: { position: [-0.1, 0, -0.18], rotation: [0, -90, 0] } })).toEqual(unflashed('left'))
    expect(ok({ side: 'left', holster: { place: 'back_right' } })!.holster).toEqual(imperfect.gunHolster('left', 'back_right'))
    expect(ok({ holster: { place: 'back_left', rotation: [0, 0, 10] } })!.holster).toEqual({ ...imperfect.gunHolster('right', 'back_left'), rotation: [0, 0, 10] })
    expect(ok({ holster: { place: 'back_left' }, swap: {} })!.swap).toEqual({ position: [-0.05, -0.2, 0.05], rotation: [-90, 45, 0] })
    expect(ok({ sound: '20:900' })).toEqual({ ...unflashed('right'), sound: [20, 900] })
    for (const sound of ['none', 'loud', '116', '116:3:1', '65536:0', '1:4294967296', 116]) bad({ sound }, 'gun.sound')
    const old = imperfect.load(withManifest({ 'model/model.glb': glb }, (m) => {
      m.base = 'wolverine'
      m.gun = { side: 'left', damage: 30, holster: imperfect.gunHolster('left'), drawn: { Run: true } }
      m.z_button = { size: 2 }
    }))
    expect(old.zButton).toMatchObject({ size: 2, gun: { ...unflashed('left'), damage: 30 } })
    expect(imperfect.gunOf(imperfect.load(withManifest({ 'model/model.glb': glb }, (m) => { m.gun = { side: 'right' } })))).toEqual(unflashed('right'))
    rejected(withManifest({ 'model/model.glb': glb }, (m) => { m.gun = { side: 'right' }; m.z_button = { gun: { side: 'left' } } }), 'not also gun')
  })

  it('reads, saves and checks a muzzle flash, plain or tinted, and refuses it on a base with no launch-effect slot left', () => {
    const glb = makeGlb()
    const ok = (gun: Json) => imperfect.gunOf(imperfect.load(withManifest({ 'model/model.glb': glb }, (m) => { m.z_button = { gun } })))
    const bad = (gun: Json, text: string) => rejected(withManifest({ 'model/model.glb': glb }, (m) => { m.z_button = { gun } }), text)
    expect(imperfect.defaultGun().flash).toBe(true)
    expect(ok({ side: 'right' })!.flash).toBeUndefined()
    expect(ok({ flash: true })!.flash).toBe(true)
    expect(ok({ flash: false })!.flash).toBeUndefined()
    expect(ok({ flash: { color: '#FF8000', alt_color: '#00A0FF' } })!.flash).toEqual({ color: '#FF8000', alt_color: '#00A0FF' })
    expect(ok({ flash: { color: '#FF8000' } })!.flash).toEqual({ color: '#FF8000', alt_color: '#FF8000' })
    bad({ flash: { color: 'orange' } }, 'gun.flash.color')
    bad({ flash: { color: '#FF8000', alt_color: '#FF800080' } }, 'gun.flash.alt_color')
    bad({ flash: { color: '#FF8000', size: 2 } }, 'unknown key')
    bad({ flash: 1 }, 'gun.flash')
    const c = character()
    const g: imperfect.Gun = { ...imperfect.defaultGun('left'), flash: { color: '#FF8000', alt_color: '#00A0FF' } }
    c.zButton = { stealth: null, costume: null, stats: null, size: null, bullet: null, gun: g, laser: null, impersonate: null, requires: {} }
    c.materials[0].bind = 59
    expect(imperfect.gunOf(imperfect.load(imperfect.save(c)))).toEqual(g)
    expect((imperfect.manifest(c) as Record<string, Record<string, Record<string, Json>>>).z_button.gun.flash).toEqual({ color: '#FF8000', alt_color: '#00A0FF' })
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    expect(errors(c)).toBe('')
    for (const base of ['megalith', 'roekel']) {
      c.base = base
      expect(errors(c)).toContain("can't have a muzzle flash")
    }
  })

  it("saves and loads a burst gun and its reload clip, and checks the clip and the bullets a cooldown drops", () => {
    const c = character()
    c.materials[0].bind = 88
    const burst: imperfect.GunBurst = { pellets: 7, spread: 10, cooldown: 5 }
    c.base = 'daredevil'
    c.zButton = { stealth: null, costume: null, stats: null, size: null, bullet: null, gun: { ...imperfect.defaultGun('right'), bullets: 1, burst }, laser: null, impersonate: null, requires: {} }
    const errors = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'error').map(([, m]) => m).join(' ')
    const warnings = (x: imperfect.Character) => imperfect.problems(x).filter(([l]) => l === 'warning').map(([, m]) => m).join(' ')
    expect(errors(c)).toBe('')
    expect(imperfect.gunOf(imperfect.load(imperfect.save(c)))!.burst).toEqual(burst)
    expect((imperfect.manifest(c) as Record<string, Record<string, Record<string, Json>>>).z_button.gun.burst).toEqual({ pellets: 7, spread: 10, cooldown: 5 })
    c.zButton.gun!.bullets = 3
    expect(warnings(c)).toContain('only 1 of each shot')
    c.zButton.gun!.burst = { ...burst, cooldown: 0 }
    expect(warnings(c)).not.toContain('only 1 of each shot')
    c.files.set('animations/reload.glb', makeGlb())
    c.zButton.gun!.burst = { ...burst, reload: { file: 'animations/reload.glb', clip: 'reload' } }
    expect(errors(c)).toContain("plays reload, which animations/reload.glb doesn't have")
    expect(warnings(c)).not.toContain('reload.glb is in the project')
    expect(imperfect.gunOf(imperfect.load(imperfect.save(c)))!.burst).toEqual(c.zButton.gun!.burst)
    c.files.delete('animations/reload.glb')
    expect(errors(c)).toContain("the gun's reload animation file (animations/reload.glb) is missing")
  })

  it('reads a burst gun from a file', () => {
    const glb = makeGlb()
    const files = { 'model/model.glb': glb, 'animations/reload.glb': glb }
    const ok = (burst: Json) => imperfect.gunOf(imperfect.load(withManifest(files, (m) => { m.z_button = { gun: { burst } } })))!.burst
    expect(ok({ pellets: 2, spread: 0, cooldown: 0 })).toEqual({ pellets: 2, spread: 0, cooldown: 0 })
    expect(ok({ pellets: 16, spread: 45, cooldown: 60, reload: { file: 'animations/reload.glb', clip: 'x' } })).toEqual({ pellets: 16, spread: 45, cooldown: 60, reload: { file: 'animations/reload.glb', clip: 'x' } })
    const bad = (burst: Json, text: string) => rejected(withManifest(files, (m) => { m.z_button = { gun: { burst } } }), text)
    bad({ pellets: 1, spread: 0, cooldown: 0 }, 'gun.burst.pellets')
    bad({ pellets: 17, spread: 0, cooldown: 0 }, 'gun.burst.pellets')
    bad({ pellets: 2.5, spread: 0, cooldown: 0 }, 'gun.burst.pellets')
    bad({ pellets: 2, spread: 46, cooldown: 0 }, 'gun.burst.spread')
    bad({ pellets: 2, spread: 0, cooldown: 61 }, 'gun.burst.cooldown')
    bad({ pellets: 2, spread: 0 }, 'gun.burst.cooldown')
    bad({ pellets: 2, spread: 0, cooldown: 0, superthrow: 2 }, 'unknown key')
    bad({ pellets: 2, spread: 0, cooldown: 0, reload: { file: 'animations/other.glb', clip: 'x' } }, 'the file lacks')
    bad({ pellets: 2, spread: 0, cooldown: 0, reload: { file: 'model/model.glb', clip: 'x' } }, 'gun.burst.reload.file')
  })

  it('saves and loads props, and leaves the key out without them', () => {
    const c = character()
    expect(imperfect.manifest(c).props).toBeUndefined()
    c.base = 'daredevil'
    c.mapping.set(41, 'mixamorig:Hips')
    c.props = [{ bone: 41, hand: 'right', anchor: 'chest', holster: { position: [0.05, -0.2, 0.05], rotation: [-90, 45, 180] },
      moves: { SuperAttackStomp: null, SuperAirThrow: { position: [0, 0.02, 0], rotation: [0, 0, 90] } } }]
    const d = imperfect.load(imperfect.save(c))
    expect(d.props).toEqual(c.props)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
    expect(imperfect.propProblems(c)).toEqual([])
  })

  it('reads props from a file', () => {
    const files = { 'model/model.glb': makeGlb() }
    const ok = (props: Json) => imperfect.load(withManifest(files, (m) => { m.props = props })).props
    expect(ok([{ bone: 40, anchor: 'R.thigh' }])).toEqual([{ bone: 40, hand: 'right', anchor: 'R.thigh', holster: { position: [0, 0, 0], rotation: [0, 0, 0] }, moves: {} }])
    const bad = (props: Json, text: string) => rejected(withManifest(files, (m) => { m.props = props }), text)
    bad([{ bone: 40, anchor: 'tail' }], 'props[0].anchor')
    bad([{ bone: 40, anchor: 'chest', hand: 'both' }], 'props[0].hand')
    bad([{ bone: 256, anchor: 'chest' }], 'props[0].bone')
    bad([{ bone: 40, anchor: 'chest', moves: { Dance: null } }], 'unknown move')
    bad([{ bone: 40, anchor: 'chest', holster: { position: [0, 0, 0.7] } }], 'props[0].holster.position')
    bad([{ bone: 40, anchor: 'chest', strap: 66 }], 'unknown key')
    bad(Array(5).fill({ bone: 40, anchor: 'chest' }), 'at most 4')
  })

  it('saves and loads a grenade, and leaves the key out without one', () => {
    const c = character()
    expect(imperfect.manifest(c).added_projectiles).toBeUndefined()
    c.base = 'daredevil'
    c.mapping.set(59, 'mixamorig:Hips')
    c.grenade = { ...imperfect.defaultGrenade(59), fuse: 2500, explosion: 'megalith', damage: 40 }
    const d = imperfect.load(imperfect.save(c))
    expect(d.grenade).toEqual(c.grenade)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
    expect(imperfect.grenadeProblems(c)).toEqual([])
    const files = { 'model/model.glb': makeGlb() }
    expect(imperfect.load(withManifest(files, (m) => { m.added_projectiles = { grenade: { bone: 58 } } })).grenade).toEqual(imperfect.defaultGrenade(58))
    const bad = (g: Json, text: string) => rejected(withManifest(files, (m) => { m.added_projectiles = { grenade: g } }), text)
    bad({ bone: 58, fuse: 100 }, 'added_projectiles.grenade.fuse')
    bad({ bone: 58, explosion: 'nuke' }, 'added_projectiles.grenade.explosion')
    bad({ bone: 58, moves: ['Dance'] }, 'unknown move')
    bad({ bone: 58, hand: 'left' }, 'unknown key')
  })

  it("checks the grenade's bone and moves", () => {
    const c = character()
    c.base = 'daredevil'
    const errors = () => imperfect.grenadeProblems(c).filter(([l]) => l === 'error').map(([, t]) => t).join('\n')
    c.grenade = imperfect.defaultGrenade(58)
    expect(errors()).toContain('nothing is fixed to game bone 58')
    c.mapping.set(58, 'mixamorig:Hips')
    expect(errors()).toBe('')
    c.props = [imperfect.defaultHeldProp(58)]
    expect(errors()).toContain("prop 1's bone too")
    expect(imperfect.propTakenBones(c).get(58)).toBe('the grenade')
    c.props = []
    c.grenade = { ...c.grenade, moves: ['HugeReactFloor2', 'Special1'] }
    expect(errors().match(/(opponent's|never played)/g)).toHaveLength(2)
    c.grenade = { ...c.grenade, moves: [] }
    expect(imperfect.grenadeProblems(c)[0][0]).toBe('warning')
  })

  it('saves a move that holds a prop in its other hand, and drops a hand that is the prop\'s own', () => {
    const files = { 'model/model.glb': makeGlb() }
    const ok = (props: Json) => imperfect.load(withManifest(files, (m) => { m.props = props })).props
    const grip = { position: [0, 0.02, 0], rotation: [0, 0, 90] }
    expect(ok([{ bone: 40, anchor: 'R.thigh', hand: 'left', moves: { SuperThrow: { ...grip, hand: 'right' }, SuperAttack1: { ...grip, hand: 'left' } } }])[0].moves)
      .toEqual({ SuperThrow: { ...grip, hand: 'right' }, SuperAttack1: grip })
    rejected(withManifest(files, (m) => { m.props = [{ bone: 40, anchor: 'chest', moves: { SuperThrow: { ...grip, hand: 'both' } } }] }), 'props[0].moves.SuperThrow.hand')
    const c = character()
    c.base = 'daredevil'
    c.mapping.set(41, 'mixamorig:Hips')
    c.props = [{ ...imperfect.defaultHeldProp(41), moves: { SuperThrow: { position: [0, 0, 0], rotation: [0, 0, 0], hand: 'left' } } }]
    expect(imperfect.load(imperfect.save(c)).props).toEqual(c.props)
  })

  it("leaves a grip's hand out when it is the prop's own", () => {
    const c = character()
    c.base = 'daredevil'
    c.mapping.set(41, 'mixamorig:Hips')
    const grip = { position: [0, 0.02, 0] as [number, number, number], rotation: [0, 0, 90] as [number, number, number] }
    c.props = [{ ...imperfect.defaultHeldProp(41), hand: 'left', moves: { SuperThrow: { ...grip, hand: 'left' }, SuperAttack1: { ...grip, hand: 'right' } } }]
    expect(imperfect.manifest(c).props![0].moves).toEqual({ SuperThrow: grip, SuperAttack1: { ...grip, hand: 'right' } })
  })

  it('saves and loads a shot from a prop', () => {
    const c = character()
    c.base = 'daredevil'
    c.mapping.set(40, 'mixamorig:Hips')
    c.props = [imperfect.defaultHeldProp(40)]
    c.shot = { ...imperfect.defaultPropShot(40), projectile: 'spiderman', color: '#00FF00', moves: { SuperThrow: 1.25, SuperAttack1: null }, damage: 25, pierce: true }
    const d = imperfect.load(imperfect.save(c))
    expect(d.shot).toEqual(c.shot)
    expect(imperfect.save(d)).toEqual(imperfect.save(c))
    expect(imperfect.shotProblems(c)).toEqual([])
    const files = { 'model/model.glb': makeGlb() }
    expect(imperfect.load(withManifest(files, (m) => { m.added_projectiles = { shot: { prop: 40 } } })).shot).toEqual(imperfect.defaultPropShot(40))
    expect(imperfect.defaultPropShot(40)).toMatchObject({ projectile: 'gun', moves: { SuperThrow: null }, damage: 10, pierce: false })
    const bad = (g: Json, text: string) => rejected(withManifest(files, (m) => { m.added_projectiles = { shot: g } }), text)
    bad({ prop: 40, projectile: 'nuke' }, 'added_projectiles.shot.projectile')
    bad({ prop: 40, damage: 0 }, 'added_projectiles.shot.damage')
    bad({ prop: 40, moves: { Dance: null } }, 'unknown move')
    bad({ prop: 40, moves: { SuperThrow: 61 } }, 'added_projectiles.shot.moves.SuperThrow')
    bad({ prop: 40, pierce: 'yes' }, 'added_projectiles.shot.pierce')
    bad({ prop: 40, angle: 45 }, 'unknown key')
  })

  it("checks the shot's prop and moves", () => {
    const c = character()
    c.base = 'daredevil'
    const errors = () => imperfect.shotProblems(c).filter(([l]) => l === 'error').map(([, t]) => t).join('\n')
    c.shot = imperfect.defaultPropShot(40)
    expect(errors()).toContain('no prop is on that bone')
    c.props = [imperfect.defaultHeldProp(40)]
    expect(errors()).toBe('')
    c.shot = { ...c.shot, moves: { HugeReactFloor2: null, Special1: null } }
    expect(errors().match(/(opponent's|never played)/g)).toHaveLength(2)
    c.shot = { ...c.shot, moves: Object.fromEntries(['SuperAttack1', 'SuperAttack2', 'SuperAttack3', 'SuperAttack4', 'SuperAttackFar', 'SuperAttackStomp', 'SuperLowAttack', 'SuperRiseAttack', 'SuperThrow'].map((id) => [id, null])) }
    expect(errors()).toContain('more than 8')
    c.shot = { ...c.shot, moves: {} }
    expect(imperfect.shotProblems(c)[0][0]).toBe('warning')
  })

  it('checks what the props are fixed to and how often they are held', () => {
    const c = character()
    c.base = 'daredevil'
    const prop = (bone: number, moves: imperfect.HeldProp['moves']): imperfect.HeldProp => ({ ...imperfect.defaultHeldProp(bone), moves })
    const errors = () => imperfect.propProblems(c).filter(([l]) => l === 'error').map(([, t]) => t).join('\n')
    c.props = [prop(40, { SuperAttack1: null })]
    expect(errors()).toContain('nothing is fixed to game bone 40')
    c.mapping.set(40, 'mixamorig:Hips')
    expect(errors()).toBe('')
    c.props = [prop(39, { SuperAttack1: null })]
    c.mapping.set(39, 'mixamorig:Hips')
    expect(errors()).toContain("Daredevil's baton")
    expect([...imperfect.propTakenBones(c)]).toEqual([[39, "Daredevil's baton"]])
    c.baseMoves = { grip: imperfect.defaultGrip('left') }
    expect([...imperfect.propTakenBones(c).keys()]).toEqual([39, 59])
    c.baseMoves = {}
    c.props = [prop(40, { SuperAttack1: null }), prop(40, { SuperAttack2: null })]
    expect(errors()).toContain('prop 1')
    c.props = [prop(40, { HugeReactFloor2: null, Special1: null })]
    expect(errors().match(/is never played by the game/g)).toHaveLength(2)
    c.props = [prop(40, {})]
    expect(imperfect.propProblems(c)).toEqual([['warning', 'the prop on game bone 40 is never held: pick the moves that hold it on the Moves page']])
    const all = Object.fromEntries(['SuperAirThrow', 'AirThrow', 'Throw', 'SuperThrow', 'SuperWallAttackStart', 'WallAttackStart', 'SuperAttack1', 'SuperAttack2', 'SuperAttack3', 'Attack1', 'Attack2', 'Attack3', 'Block', 'DodgeForward', 'DodgeBack', 'SuperJumpAttackDesc'].map((id) => [id, null]))
    c.props = [prop(40, all)]
    expect(errors()).toContain('more than 32')
    c.props = [prop(40, Object.fromEntries(['Attack1', 'Attack2', 'Attack3', 'Attack4', 'SuperAttack1', 'SuperAttack2', 'SuperAttack3', 'SuperAttack4', 'AttackFar'].map((id) => [id, { position: [0, 0, 0], rotation: [0, 0, 0] }])))]
    expect(errors()).toContain('more than 8')
    c.base = 'wolverine'
    c.zButton = { stealth: null, costume: null, stats: null, size: null, bullet: null, gun: imperfect.defaultGun('right'), laser: null, impersonate: null, requires: {} }
    c.props = [prop(39, { SuperAttack1: null })]
    expect(errors()).toContain('the gun')
  })

  it.each(Object.keys(BASES).filter((b) => !imperfect.PICKUP_BASES.includes(b)))('saves and loads the range grab on %s', (base) => {
    const c = character()
    c.base = base
    c.baseMoves = { range_grab: true }
    c.moves = { WirePull: 'spiderman' }
    const d = imperfect.load(imperfect.save(c))
    expect(d.baseMoves).toEqual({ range_grab: true })
    expect(imperfect.problems(d).filter(([l]) => l === 'error')).toEqual([])
  })

  it.each(imperfect.PICKUP_BASES)('refuses a second range grab on %s', (base) => {
    const c = character()
    c.base = base
    c.baseMoves = { range_grab: true }
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes('already has the range grab'))).toBe(true)
    rejected(withManifest({ 'model/model.glb': makeGlb() }, (m) => { m.base = base; m.base_moves = { range_grab: true } }), 'base without the range grab')
  })

  it('asks the range grab in flight for flight or gliding', () => {
    const c = character()
    c.baseMoves = { range_grab: true }
    c.moves = { WirePull: 'spiderman', WirePullFly: 'magneto' }
    const idle = () => imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('neither flies nor glides'))
    c.base = 'ironman'
    expect(idle()).toBe(false)
    c.gameplay = { flight: false }
    expect(idle()).toBe(true)
    c.base = 'thing'
    c.gameplay = {}
    expect(idle()).toBe(true)
    c.gameplay = { glide: true }
    expect(idle()).toBe(false)
  })

  it('turns off the baton throw', () => {
    const c = character()
    c.base = 'daredevil'
    for (const no_throw of imperfect.NO_THROW) {
      c.baseMoves = { no_throw }
      const d = imperfect.load(imperfect.save(c))
      expect(d.baseMoves).toEqual({ no_throw })
      expect(imperfect.problems(d).filter(([l]) => l === 'error')).toEqual([])
    }
    c.gameplay = { attack_damage_throw: 40 }
    expect(imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('no move throws'))).toBe(true)
    c.baseMoves = { no_throw: 'in_hand', throw_reach: 20 }
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes('reach does nothing'))).toBe(true)
  })

  it('throws the baton from the air', () => {
    const c = character()
    c.base = 'daredevil'
    c.baseMoves = { air_throw: true }
    const d = imperfect.load(imperfect.save(c))
    expect(d.baseMoves).toEqual({ air_throw: true })
    expect(imperfect.problems(d).filter(([l]) => l === 'error')).toEqual([])
    const says = (f: (x: imperfect.Character) => void, text: string) => {
      const x = imperfect.load(imperfect.save(c))
      f(x)
      return imperfect.problems(x).some(([l, m]) => l === 'error' && m.includes(text))
    }
    expect(says((x) => (x.baseMoves.no_throw = 'attack_far'), 'baton throw is off')).toBe(true)
    expect(says((x) => ((x.baseMoves.air_throw_reach = 12), delete x.baseMoves.air_throw), 'air throw is off')).toBe(true)
    c.baseMoves = { air_throw: true, air_throw_reach: 12 }
    expect(imperfect.load(imperfect.save(c)).baseMoves).toEqual({ air_throw: true, air_throw_reach: 12 })
    for (const id of ['SuperRiseAttack', 'SuperAttackFar']) expect(says((x) => (x.moveReach[id] = { distance: 5 }), 'air throw reach and a stretched')).toBe(true)
    expect(says((x) => (x.moveReach.SuperRiseAttack = { distance: 5 }), 'long hit segment')).toBe(true)
    c.baseMoves = { air_throw: true }
    expect(says((x) => (x.moves.SuperJumpAttack = 'wolverine'), 'also changed')).toBe(true)
    expect(says((x) => (x.moveIdle = ['SuperJumpAttack']), 'also changed')).toBe(true)
    expect(says((x) => (x.moveReach.SuperJumpAttack = { distance: 1 }), 'stretch both')).toBe(true)
    expect(says((x) => ((x.baseMoves.throw_cable = false), (x.baseMoves.holster = { ...imperfect.defaultHolster(), drawn: { SuperJumpAttack: false } })), 'on the back')).toBe(true)
  })

  it('brings the baton back off a fighter', () => {
    const c = character()
    c.base = 'daredevil'
    c.baseMoves = { throw_return: true, throw_reach: 10 }
    const d = imperfect.load(imperfect.save(c))
    expect(d.baseMoves).toEqual({ throw_return: true, throw_reach: 10 })
    expect(imperfect.problems(d).filter(([l]) => l === 'error')).toEqual([])
    const says = (f: (x: imperfect.Character) => void, level: string, text: string) => {
      const x = imperfect.load(imperfect.save(c))
      f(x)
      return imperfect.problems(x).some(([l, m]) => l === level && m.includes(text))
    }
    expect(says((x) => (delete x.baseMoves.throw_reach, (x.baseMoves.no_throw = 'in_hand')), 'error', 'baton throw is off')).toBe(true)
    expect(says((x) => (x.baseMoves.shield_throw = { return: 'physics' }), 'error', 'its own return')).toBe(true)
    expect(says((x) => ((x.moves.SuperAttackFar = 'wolverine'), (x.moveIdle = ['SuperRiseAttack'])), 'warning', 'no baton throw is left')).toBe(true)
    expect(says((x) => (x.moves.SuperAttackFar = 'wolverine'), 'warning', 'no baton throw is left')).toBe(false)
  })

  it.each(['daredevil', 'thing'])('asks the range grab for its animation on %s', (base) => {
    const c = character()
    c.base = base
    c.baseMoves = { range_grab: true }
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes('ranged pickup'))).toBe(true)
    c.baseMoves = {}
    c.moves = { WirePull: 'spiderman' }
    expect(imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('never play'))).toBe(true)
  })

  it('turns off a base\'s ranged pickup', () => {
    const c = character()
    c.base = 'spiderman'
    c.gameplay = { range_grab: false }
    const d = imperfect.load(imperfect.save(c))
    expect(d.gameplay.range_grab).toBe(false)
    expect(imperfect.problems(d).filter(([l]) => l === 'error')).toEqual([])
    d.moveReach = { WirePull: {} }
    expect(imperfect.problems(d).some(([l, m]) => l === 'warning' && m.includes('never play'))).toBe(true)
    d.base = 'wolverine'
    d.moveReach = {}
    expect(imperfect.problems(d).some(([l, m]) => l === 'error' && m.includes('no range grab'))).toBe(true)
    rejected(withManifest({ 'model/model.glb': makeGlb() }, (m) => { m.stats.gameplay.range_grab = true }), 'range_grab can only be false')
  })

  it('keeps base moves to the bases that have them', () => {
    const c = character()
    c.baseMoves = { throw_reach: 20 }
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes('Daredevil'))).toBe(true)
    c.base = 'daredevil'
    expect(imperfect.problems(c).filter(([l]) => l === 'error')).toEqual([])
  })

  it('saves and loads moves taken from other bases', () => {
    const c = character()
    c.base = 'daredevil'
    c.moves = { SuperThrow: 'thing', Attack1: 'spiderman' }
    const d = imperfect.load(imperfect.save(c))
    expect(d.moves).toEqual({ SuperThrow: 'thing', Attack1: 'spiderman' })
  })

  it('saves and loads move effects, line colors and the super throw range', () => {
    const c = character()
    c.base = 'wolverine'
    expect(imperfect.manifest(c).move_effects).toBeUndefined()
    expect(imperfect.manifest(c).move_lines).toBeUndefined()
    c.moves = { SuperThrow: 'daredevil', Attack1: 'spiderman' }
    c.moveEffects = { SuperThrow: 'theirs', Attack1: 'none' }
    c.moveLines = { color: '#C0C0C0', alt_color: '#40A0FF80' }
    c.gameplay = { super_throw_range: 10 }
    const d = imperfect.load(imperfect.save(c))
    expect(d.moveEffects).toEqual(c.moveEffects)
    expect(d.moveLines).toEqual(c.moveLines)
    expect(d.gameplay.super_throw_range).toBe(10)
    const m = imperfect.manifest(c) as Json
    expect(() => imperfect.fromManifest({ ...m, move_effects: { Throw: 'theirs' } }, new Map())).toThrow(/base's own/)
    expect(() => imperfect.fromManifest({ ...m, move_effects: { SuperThrow: 'mine' } }, new Map())).toThrow(/theirs or none/)
    expect(() => imperfect.fromManifest({ ...m, move_lines: { color: 'grey' } }, new Map())).toThrow(LabError)
    expect(() => imperfect.fromManifest({ ...m, move_lines: { texture: 'x' } }, new Map())).toThrow(/unknown key/)
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { super_throw_range: 50 } } }, new Map())).toThrow(/from 1 to 20/)
    c.moveEffects = { Throw: 'theirs' }
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes("effects can't be changed"))).toBe(true)
  })

  it('saves and loads attack damage', () => {
    const c = character()
    c.gameplay = { attack_damage_1: 18, attack_damage_5: 70.5 }
    expect(imperfect.load(imperfect.save(c)).gameplay).toEqual(c.gameplay)
    const m = imperfect.manifest(c) as Json
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { attack_damage_2: 0 } } }, new Map())).toThrow(/from 1 to 1000/)
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { attack_damage_6: 10 } } }, new Map())).toThrow(/unknown key/)
    c.gameplay = { attack_damage_throw: 40 }
    expect(imperfect.load(imperfect.save(c)).gameplay).toEqual(c.gameplay)
    const baton = (base: string) => imperfect.problems({ ...c, base }).some(([l, msg]) => l === 'error' && msg.includes('baton throw damage'))
    expect(baton('daredevil')).toBe(false)
    expect(baton('thing')).toBe(true)
  })

  it('saves and loads energy costs', () => {
    const c = character()
    c.gameplay = { energy_super_attack: 0, energy_super_low: 0.5, energy_super_run: 2.5 }
    expect(imperfect.load(imperfect.save(c)).gameplay).toEqual(c.gameplay)
    const m = imperfect.manifest(c) as Json
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { energy_super_low: 0 } } }, new Map())).toThrow(/from 0.1 to 100/)
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { energy_super_throw: 101 } } }, new Map())).toThrow(/from 0 to 100/)
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { energy_super_dance: 10 } } }, new Map())).toThrow(/unknown key/)
  })

  it('saves and loads energy recharge rates', () => {
    const c = character()
    c.gameplay = { energy_regen: 0, energy_charge: 12.5 }
    expect(imperfect.load(imperfect.save(c)).gameplay).toEqual(c.gameplay)
    const m = imperfect.manifest(c) as Json
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { energy_charge: -1 } } }, new Map())).toThrow(/from 0 to 100/)
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { energy_regen: 101 } } }, new Map())).toThrow(/from 0 to 100/)
  })

  it('saves and loads health regeneration', () => {
    const c = character()
    c.gameplay = { health_regen: 1.5 }
    expect(imperfect.load(imperfect.save(c)).gameplay).toEqual(c.gameplay)
    const m = imperfect.manifest(c) as Json
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { health_regen: -1 } } }, new Map())).toThrow(/from 0 to 100/)
    expect(() => imperfect.fromManifest({ ...m, stats: { gameplay: { health_regen: 101 } } }, new Map())).toThrow(/from 0 to 100/)
  })

  it('warns about flight energy on a character that can\'t fly', () => {
    const c = character()
    c.gameplay = { energy_flight: 5 }
    expect(imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('flight energy'))).toBe(true)
    c.base = 'storm'
    expect(imperfect.problems(c).some(([, m]) => m.includes('flight energy'))).toBe(false)
    c.gameplay.flight = false
    expect(imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('flight energy'))).toBe(true)
  })

  it('saves and loads stretched moves', () => {
    const c = character()
    expect(imperfect.manifest(c).move_reach).toBeUndefined()
    c.moveReach = { SuperAttackFar: { distance: 15 }, WireSwing: {}, Attack1: { distance: 1.5, limbs: ['right_arm'] } }
    const d = imperfect.load(imperfect.save(c))
    expect(d.moveReach).toEqual(c.moveReach)
    const m = imperfect.manifest(c) as Json
    const bad = (move_reach: Json) => () => imperfect.fromManifest({ ...m, move_reach }, new Map())
    expect(bad({ Nothing: {} })).toThrow(/unknown move/)
    expect(bad({ Attack1: { distance: 50 } })).toThrow(/from 1 to 35/)
    expect(bad({ Attack1: { limbs: ['tail'] } })).toThrow(/limbs is a list/)
    expect(bad({ Attack1: { limbs: [] } })).toThrow(/limbs is a list/)
    expect(bad({ Attack1: { limbs: ['left_arm', 'left_arm'] } })).toThrow(/limbs is a list/)
    expect(bad({ Attack1: { speed: 2 } })).toThrow(/unknown key/)
    c.base = 'daredevil'
    c.baseMoves = { throw_reach: 30 }
    expect(imperfect.problems(c).some(([l, msg]) => l === 'error' && msg.includes('stretch'))).toBe(true)
  })

  it('drops the distance older files give a ranged pickup', () => {
    const m = imperfect.manifest(character()) as Json
    const older = imperfect.fromManifest({ ...m, base: 'spiderman', move_reach: { WirePull: { distance: 10 }, WirePullFly: { distance: 99, limbs: ['right_arm'] } } }, new Map())
    expect(older.moveReach).toEqual({ WirePull: {}, WirePullFly: { limbs: ['right_arm'] } })
    expect(older.gameplay.pickup_range).toBeUndefined()
    expect(imperfect.manifest(older).move_reach).toEqual({ WirePull: {}, WirePullFly: { limbs: ['right_arm'] } })
  })

  it('saves and loads stretched jumps', () => {
    const c = character()
    c.moveReach = { Jump: { distance: 0.8, hold: true }, SuperRunJump: { distance: 1.5, limbs: ['left_leg'] } }
    expect(imperfect.load(imperfect.save(c)).moveReach).toEqual(c.moveReach)
    const m = imperfect.manifest(c) as Json
    const bad = (move_reach: Json) => () => imperfect.fromManifest({ ...m, move_reach }, new Map())
    expect(bad({ Jump: { distance: 5 } })).toThrow(/from 0.25 to 3/)
    expect(bad({ Attack1: { distance: 0.5 } })).toThrow(/from 1 to 35/)
    expect(bad({ Attack1: { distance: 2, hold: true } })).toThrow(/jumps only/)
    expect(bad({ Jump: { distance: 1, hold: 'yes' } })).toThrow(/wrong type/)
  })

  it('saves and loads moves that play the idle', () => {
    const c = character()
    expect(imperfect.manifest(c).move_idle).toBeUndefined()
    c.moveIdle = ['Run', 'Attack1']
    expect(imperfect.load(imperfect.save(c)).moveIdle).toEqual(c.moveIdle)
    const m = imperfect.manifest(c) as Json
    const bad = (move_idle: Json, more: Json = {}) => () => imperfect.fromManifest({ ...m, ...more, move_idle }, new Map())
    expect(bad(['Nothing'])).toThrow(/unknown move/)
    expect(bad(['Stand'])).toThrow(/unknown move/)
    expect(bad(['Run', 'Run'])).toThrow(/twice/)
    expect(bad({ Run: true })).toThrow(/wrong type/)
    expect(bad(['Run'], { moves: { Run: 'thing' } })).toThrow(/taken from another base/)
    c.moveReach = { Attack1: { distance: 2 } }
    expect(imperfect.problems(c).some(([l, msg]) => l === 'error' && msg.includes("can't stretch"))).toBe(true)
  })

  it('saves and loads the Z button actions', () => {
    const c = character()
    expect(imperfect.manifest(c).z_button).toBeUndefined()
    const z: imperfect.ZButton = { stealth: { undetected: true, untouchable: false, visible: null }, costume: null, stats: null, size: null, bullet: null, gun: null, laser: null, impersonate: null, requires: {} }
    c.zButton = z
    expect(JSON.parse(JSON.stringify(imperfect.manifest(c).z_button))).toEqual({ stealth: { undetected: true } })
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual(z)
    z.stealth = { undetected: false, untouchable: true, visible: 0.35 }
    z.requires.energy = { seconds: 12, regen: true }
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual(z)
    c.files.set('textures/mat0_altz.png', pngBytes())
    z.costume = { normal: { 0: 'hue:40' }, alt: { 0: 'textures/mat0_altz.png' } }
    z.stats = { attack_damage_2: 30, damage_taken: 0.5, run_speed: 20.5, sprint_speed: 35, lift: 'heavy' }
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual(z)
    expect(imperfect.zTexture(z, 'normal', 1)).toBe('alt')
    expect(imperfect.zTexture(z, 'alt', 1)).toBe('normal')
    z.stealth = null
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual(z)
    z.size = 0.5
    expect(imperfect.manifest(c).z_button).toMatchObject({ size: 0.5 })
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual(z)
    z.stats = {}
    z.costume = null
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual({ ...z, stats: null })
    z.bullet = 0.35
    expect(imperfect.manifest(c).z_button).toMatchObject({ size: 0.5, bullet: 0.35 })
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual({ ...z, stats: null })
    z.bullet = null
    z.size = 1
    expect(imperfect.problems(c).some(([l, msg]) => l === 'warning' && msg.includes('Change Size'))).toBe(true)
    z.size = null
    expect(imperfect.problems(c).some(([l, msg]) => l === 'warning' && msg.includes('Stat Change'))).toBe(true)
    expect(imperfect.manifest(c).z_button).toBeUndefined()
    z.stats = null
    z.impersonate = { moves: true, model: false, stats: true }
    expect(JSON.parse(JSON.stringify(imperfect.manifest(c).z_button)).impersonate).toEqual({ moves: true, stats: true })
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual(z)
    z.impersonate = { moves: false, model: false, stats: false }
    expect(imperfect.manifest(c).z_button).toBeUndefined()
    expect(imperfect.problems(c).some(([l, msg]) => l === 'warning' && msg.includes('Impersonation'))).toBe(true)
    z.impersonate = { moves: true, model: true, stats: true }
    expect(imperfect.problems(c).filter(([l]) => l === 'error')).toEqual([])
    z.stats = { run_speed: 20 }
    z.costume = { normal: {}, alt: {} }
    z.gun = imperfect.defaultGun()
    const errors = imperfect.problems(c).filter(([l, msg]) => l === 'error' && /Impersonation/.test(msg))
    expect(errors).toHaveLength(4)
    z.stats = null
    z.costume = null
    z.gun = null
    z.impersonate = null

    const m = imperfect.manifest(c) as Json
    const legacy = imperfect.fromManifest({ ...m, z_button: { action: 'stealth', stealth: { visible: 0.2 } } } as Json, new Map())
    expect(legacy.zButton).toEqual({ stealth: { undetected: false, untouchable: false, visible: 0.2 }, costume: null, stats: null, size: null, bullet: null, gun: null, laser: null, impersonate: null, requires: {} })
    const bad = (z: unknown) => expect(() => imperfect.fromManifest({ ...m, z_button: z } as Json, new Map())).toThrow(/z_button/)
    bad('stealth')
    bad({})
    bad({ action: 'fly' })
    bad({ action: 'stealth' })
    bad({ stealth: { undetected: false } })
    bad({ stealth: { visible: 1 } })
    bad({ stealth: { hidden: true } })
    bad({ impersonate: {} })
    bad({ impersonate: { moves: false } })
    bad({ impersonate: { face: true } })
    bad({ impersonate: true })
    bad({ stealth: { untouchable: true }, requires: { health: {} } })
    bad({ stealth: { untouchable: true }, requires: { energy: { seconds: 0 } } })
    bad({ stealth: { untouchable: true }, requires: { energy: { seconds: 8, regen: 'yes' } } })
    bad({ stealth: { untouchable: true }, extra: 1 })
    bad({ costume: { normal: { x: 'alt' } } })
    bad({ costume: { normal: { 0: 'hue:999' } } })
    bad({ costume: { normal: { 0: 'textures/missing.png' } } })
    bad({ costume: { other: {} } })
    bad({ stats: {} })
    bad({ size: 4 })
    bad({ size: '2' })
    bad({ bullet: 0.1 })
    bad({ bullet: 1 })
    bad({ stats: { attack_damage_1: 0 } })
    bad({ stats: { lift: 'huge' } })
    bad({ stats: { health: 10 } })
  })

  it('saves and loads the laser beam', () => {
    const c = character()
    const z: imperfect.ZButton = { stealth: null, costume: null, stats: null, size: null, bullet: null, gun: null, laser: imperfect.defaultLaser(), impersonate: null, requires: {} }
    c.zButton = z
    expect(JSON.parse(JSON.stringify(imperfect.manifest(c).z_button))).toEqual({ laser: { color: '#FF2010', alt_color: '#FF2010', bone: 'chest', position: [0, 0.123, 0.073], damage: 20, range: 30 } })
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual(z)
    z.laser = { color: '#00FF40', alt_color: '#4000ff', bone: 'R.hand', position: [0.05, -0.2, 1], damage: 200, range: 5 }
    expect(imperfect.load(imperfect.save(c)).zButton).toEqual(z)
    // a laser alone never runs out, and can't share Z with the gun
    expect(imperfect.problems(c).some(([l, msg]) => l === 'note' && msg.includes('never runs out'))).toBe(true)
    z.requires.energy = { seconds: 6, regen: false }
    expect(imperfect.problems(c).some(([, msg]) => msg.includes('never runs out'))).toBe(false)
    z.gun = imperfect.defaultGun()
    expect(imperfect.problems(c).some(([l, msg]) => l === 'error' && msg.includes('both fire with Z'))).toBe(true)
    z.gun = null

    const m = imperfect.manifest(c) as Json
    const read = (laser: unknown) => imperfect.fromManifest({ ...m, z_button: { laser } } as Json, new Map()).zButton!.laser
    expect(read({})).toEqual(imperfect.defaultLaser())
    expect(read({ bone: 'head' })).toEqual({ ...imperfect.defaultLaser(), bone: 'head', position: [0, 0, 0] })
    const bad = (laser: unknown) => expect(() => read(laser)).toThrow(/z_button\.laser/)
    bad('on')
    bad({ bone: 'tail' })
    bad({ color: '#FF201080' })
    bad({ color: 'red' })
    bad({ position: [0, 0] })
    bad({ position: [0, 0, 1.5] })
    bad({ damage: 0 })
    bad({ damage: 2.5 })
    bad({ range: 61 })
    bad({ range: 4 })
    bad({ length: 10 })
  })

  it('finds problems with moves', () => {
    const c = character()
    c.base = 'daredevil'
    c.moves = { SuperAttackFar: 'wolverine' }
    expect(imperfect.problems(c).filter(([l]) => l === 'error')).toEqual([])
    c.baseMoves = { throw_reach: 30 }
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes('baton throw'))).toBe(true)
    c.baseMoves = {}
    c.moves = { SuperThrow: 'daredevil' }
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes('the base itself'))).toBe(true)
  })

  it('finds problems with wall climbing, and saves and loads it', () => {
    const c = character()
    c.base = 'thing'
    const errors = () => imperfect.problems(c).filter(([l]) => l === 'error').map(([, m]) => m)
    c.gameplay = { wall_climb: true }
    expect(errors().filter((m) => m.startsWith('wall climbing needs')).length).toBe(5)
    c.moves = Object.fromEntries(moves.WALL_CLIMB.map((id) => [id, 'venom']))
    expect(errors()).toEqual([])
    const back = imperfect.fromManifest(imperfect.manifest(c), new Map(c.files))
    expect(back.gameplay.wall_climb).toBe(true)
    expect(back.moves).toEqual(c.moves)
    c.gameplay = {}
    expect(imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('wall climbing is off'))).toBe(true)
    c.base = 'spiderman'
    c.moves = {}
    c.gameplay = { wall_climb: true }
    expect(errors().some((m) => m.includes('already climbs walls'))).toBe(true)
    expect(() => imperfect.fromManifest({ ...imperfect.manifest(c), stats: { gameplay: { wall_climb: 'yes' } } }, new Map())).toThrow(/wall_climb/)
  })

  it('turns off flight for a base that flies', () => {
    const c = character()
    c.base = 'storm'
    c.gameplay = { flight: false }
    expect(imperfect.problems(c).filter(([l]) => l === 'error')).toEqual([])
    expect(imperfect.load(imperfect.save(c)).gameplay).toEqual({ flight: false })
    c.base = 'thing'
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes("can't fly"))).toBe(true)
    expect(() => imperfect.fromManifest({ ...imperfect.manifest(c), stats: { gameplay: { flight: true } } }, new Map())).toThrow(/can only be false/)
  })

  it('finds problems with gliding, and saves and loads it', () => {
    const c = character()
    const errors = () => imperfect.problems(c).filter(([l]) => l === 'error').map(([, m]) => m)
    const warned = (part: string) => imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes(part))
    c.base = 'thing'
    c.gameplay = { glide: true, glide_sink: 3, glide_speed: 12 }
    expect(errors().some((m) => m.startsWith('gliding needs fly'))).toBe(true)
    c.moves = { FlyDown: 'roekel' }
    expect(errors()).toEqual([])
    expect(warned('no air attack')).toBe(true)
    c.moves = Object.fromEntries(moves.GLIDE.map((id) => [id, 'roekel']))
    expect(warned('no air attack')).toBe(false)
    const back = imperfect.load(imperfect.save(c))
    expect(back.gameplay).toEqual(c.gameplay)
    expect(back.moves).toEqual(c.moves)
    c.gameplay = { glide_sink: 3 }
    expect(warned('gliding is off, so they never play')).toBe(true)
    expect(warned('glide speeds are set')).toBe(true)
    c.base = 'storm'
    c.moves = {}
    c.gameplay = { glide: true }
    expect(errors()).toEqual([])
    expect(warned('flying up energy cost')).toBe(false)
    c.gameplay = { glide: true, energy_flight: 5 }
    expect(warned('flying up energy cost')).toBe(true)
    c.gameplay = { glide: true, flight: false }
    expect(errors().some((m) => m.startsWith('gliding needs flight'))).toBe(true)
    expect(() => imperfect.fromManifest({ ...imperfect.manifest(c), stats: { gameplay: { glide_sink: 0.5 } } }, new Map())).toThrow(/glide_sink/)
  })

  it('turns the low-energy stun off for Megalith and on for other bases', () => {
    const c = character()
    const errors = () => imperfect.problems(c).filter(([l]) => l === 'error').map(([, m]) => m)
    c.base = 'megalith'
    c.gameplay = { low_energy_stun: false }
    expect(errors()).toEqual([])
    expect(imperfect.load(imperfect.save(c)).gameplay).toEqual({ low_energy_stun: false })
    c.gameplay = { low_energy_stun: true }
    expect(errors().some((m) => m.includes('already has low-energy stun'))).toBe(true)
    c.base = 'wolverine'
    expect(errors().some((m) => m.includes('needs'))).toBe(true)
    c.moves = { LowEnergyStun: 'megalith' }
    expect(errors()).toEqual([])
    expect(imperfect.load(imperfect.save(c)).gameplay).toEqual({ low_energy_stun: true })
    c.gameplay = {}
    expect(imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('never plays'))).toBe(true)
    c.gameplay = { low_energy_stun: false }
    expect(errors().some((m) => m.includes('has no low-energy stun'))).toBe(true)
  })

  it('adds knockdown recovery through moves, and warns about states the game never plays', () => {
    const c = character()
    c.base = 'daredevil'
    c.moves = { HugeReactFloorRecover: 'wolverine', HugeReactWallRecover: 'wolverine' }
    expect(imperfect.problems(c).filter(([l, m]) => l === 'error' || m.includes('never'))).toEqual([])
    expect(imperfect.load(imperfect.save(c)).moves).toEqual(c.moves)
    c.base = 'spiderman'
    c.moves = { HugeReactFloorRecover2: 'wolverine' }
    expect(imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('never played'))).toBe(true)
  })

  it('finds problems with wall running, and keeps a base\'s own wall jumps apart', () => {
    const c = character()
    const errors = () => imperfect.problems(c).filter(([l]) => l === 'error').map(([, m]) => m)
    const unplayed = () => imperfect.problems(c).some(([l, m]) => l === 'warning' && m.includes('never play'))
    c.base = 'spiderman'
    c.gameplay = { wall_run: true }
    expect(errors().filter((m) => m.startsWith('wall running needs')).length).toBe(3)
    c.moves = Object.fromEntries(moves.WALL_RUN.map((id) => [id, 'wolverine']))
    expect(errors()).toEqual([])
    expect(imperfect.fromManifest(imperfect.manifest(c), new Map(c.files)).gameplay.wall_run).toBe(true)
    c.gameplay = {}
    expect(unplayed()).toBe(true)
    c.base = 'daredevil'
    c.moves = { WallJumpOff: 'spiderman' }
    expect(unplayed()).toBe(false)
    c.gameplay = { wall_run: true }
    expect(errors().some((m) => m.includes('already runs on walls'))).toBe(true)
    c.base = 'thing'
    c.gameplay = {}
    expect(unplayed()).toBe(true)
  })

  it('saves and loads chained dodges turned off, and warns where there are none', () => {
    const c = character()
    c.base = 'daredevil'
    c.gameplay = { chained_dodge: false }
    expect(imperfect.fromManifest(imperfect.manifest(c), new Map(c.files)).gameplay).toEqual({ chained_dodge: false })
    const m = structuredClone(imperfect.manifest(c)) as { stats: { gameplay: Record<string, unknown> } }
    m.stats.gameplay.chained_dodge = true
    expect(() => imperfect.fromManifest(m, new Map(c.files))).toThrow(LabError)
    const warned = () => imperfect.problems(c).filter(([l, msg]) => l === 'warning' && msg.includes('chained')).length
    expect(warned()).toBe(0)
    c.base = 'wolverine'
    expect(warned()).toBe(1)
  })

  it('saves and loads the wall rules, and warns off walls', () => {
    const c = character()
    c.base = 'daredevil'
    c.gameplay = { wall_run_up: false, wall_dive_range: 11.2 }
    const back = imperfect.fromManifest(imperfect.manifest(c), new Map(c.files)).gameplay
    expect(back).toEqual({ wall_run_up: false, wall_dive_range: 11.2 })
    expect(imperfect.noWallRunUp(c)).toBe(true)
    expect(imperfect.wallDiveRange(c)).toBe(11.2)
    const m = structuredClone(imperfect.manifest(c)) as { stats: { gameplay: Record<string, unknown> } }
    m.stats.gameplay.wall_run_up = true
    expect(() => imperfect.fromManifest(m, new Map(c.files))).toThrow(LabError)
    m.stats.gameplay = { wall_dive_range: 50 }
    expect(() => imperfect.fromManifest(m, new Map(c.files))).toThrow(LabError)
    const warned = () => imperfect.problems(c).filter(([l, msg]) => l === 'warning' && msg.includes('wall')).length
    expect(warned()).toBe(0)
    c.base = 'spiderman'
    expect(warned()).toBe(1)
    expect(imperfect.noWallRunUp(c)).toBe(false)
    c.base = 'thing'
    expect(warned()).toBe(2)
    expect(imperfect.wallDiveRange(c)).toBe(null)
  })

  it('saves and loads cutscenes and their audio, and leaves them out by default', () => {
    const c = character()
    expect(imperfect.manifest(c).cutscenes).toBeUndefined()
    expect(imperfect.load(imperfect.save(c)).cutscenes).toEqual({ audio: {}, effects: {}, animation: {} })
    const n = 3000
    const audio = asftool.build(asftool.encode([new Int16Array(n), new Int16Array(n)]))
    c.cutscenes = { finisher: 'thing', intro: 'storm', audio: { finisher_1: 'cutscenes/finisher_1.asf' }, effects: {}, animation: {} }
    c.files.set('cutscenes/finisher_1.asf', audio)
    const d = imperfect.load(imperfect.save(c))
    expect(d.cutscenes).toEqual(c.cutscenes)
    expect(d.files.get('cutscenes/finisher_1.asf')).toEqual(audio)
  })

  it('saves and loads new cutscene animations, and refuses bad ones', () => {
    const c = character()
    const glb = makeGlb()
    c.cutscenes = { audio: {}, effects: {}, animation: { intro_2: 'cutscenes/intro_2.glb' } }
    c.files.set('cutscenes/intro_2.glb', glb)
    expect(imperfect.hasCutscenes(c.cutscenes)).toBe(true)
    const d = imperfect.load(imperfect.save(c))
    expect(d.cutscenes).toEqual(c.cutscenes)
    expect(d.files.get('cutscenes/intro_2.glb')).toEqual(glb)
    expect(imperfect.problems(c).filter(([l]) => l === 'error')).toEqual([])
    c.files.delete('cutscenes/intro_2.glb')
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes('intro 2') && m.includes('missing'))).toBe(true)
    c.cutscenes = { audio: {}, effects: {}, animation: {} }
    const m = imperfect.manifest(c) as Json
    const files = new Map([['cutscenes/a.glb', glb]])
    const animation = (a: Json) => imperfect.fromManifest({ ...m, cutscenes: { animation: a } }, files).cutscenes.animation
    expect(animation({ intro_1: 'cutscenes/a.glb' })).toEqual({ intro_1: 'cutscenes/a.glb' })
    expect(() => animation({ outro_1: 'cutscenes/a.glb' })).toThrow(/unknown cutscene/)
    expect(() => animation({ intro_1: 'cutscenes/a.asf' })).toThrow(LabError)
    expect(() => animation({ intro_1: 'cutscenes/b.glb' })).toThrow(/lacks/)
  })

  it('finds problems with cutscenes, and refuses bad ones in a file', () => {
    const c = character()
    c.cutscenes = { victory: 'wolverine', audio: { intro_1: 'cutscenes/x.asf' }, effects: {}, animation: {} }
    const errors = () => imperfect.problems(c).filter(([l]) => l === 'error').map(([, m]) => m)
    expect(errors().some((m) => m.includes('victory') && m.includes('the base itself'))).toBe(true)
    expect(errors().some((m) => m.includes('intro 1') && m.includes('missing'))).toBe(true)
    c.cutscenes = { audio: {}, effects: {}, animation: {} }
    expect(errors()).toEqual([])
    c.cutscenes = { audio: {}, effects: { intro: 'theirs' }, animation: {} }
    expect(errors().some((m) => m.includes("effects can't be changed"))).toBe(true)
    c.cutscenes = { intro: 'storm', audio: {}, effects: { intro: 'theirs' }, animation: {} }
    expect(imperfect.load(imperfect.save(c)).cutscenes).toEqual(c.cutscenes)
    c.cutscenes = { audio: {}, effects: {}, animation: {} }
    const m = imperfect.manifest(c) as Json
    expect(() => imperfect.fromManifest({ ...m, cutscenes: { audio: {}, effects: { intro: 'theirs' } } }, new Map())).toThrow(/base's own/)
    expect(() => imperfect.fromManifest({ ...m, cutscenes: { intro: 'storm', audio: {}, effects: { intro: 'mine' } } }, new Map())).toThrow(/theirs or none/)
    // the first form, a list of kinds
    expect(imperfect.fromManifest({ ...m, cutscenes: { intro: 'storm', finisher: 'thing', audio: {}, effects: ['intro', 'finisher'] } }, new Map()).cutscenes.effects).toEqual({ intro: 'theirs', finisher: 'theirs' })
    expect(() => imperfect.fromManifest({ ...m, cutscenes: { intro: 'nobody', audio: {} } }, new Map())).toThrow(/unknown base/)
    expect(() => imperfect.fromManifest({ ...m, cutscenes: { intro: 'constructor', audio: {} } }, new Map())).toThrow(/unknown base/)
    expect(() => imperfect.fromManifest({ ...m, moves: { SuperAttackFar: 'toString' } }, new Map())).toThrow(/unknown base/)
    const silent = imperfect.newCharacter()
    silent.internalName = 'Synth'
    silent.cutscenes.audio = { intro_1: null }
    silent.zButton = { stealth: null, costume: null, stats: null, size: null, bullet: null, gun: { ...imperfect.defaultGun('right'), cutscenes: true }, laser: null, impersonate: null, requires: {} }
    const back = imperfect.load(imperfect.save(silent))
    expect(back.cutscenes.audio).toEqual({ intro_1: null })
    expect(back.zButton!.gun!.cutscenes).toBe(true)
    expect(imperfect.problems(silent).filter(([, t]) => t.includes('cutscene audio'))).toEqual([])
    expect(() => imperfect.fromManifest({ ...m, cutscenes: { audio: { outro_1: null } } }, new Map())).toThrow(/unknown cutscene audio/)
    expect(() => imperfect.fromManifest({ ...m, cutscenes: { audio: { outro_1: 'cutscenes/a.asf' } } }, new Map())).toThrow(/unknown cutscene audio/)
    expect(() => imperfect.fromManifest({ ...m, cutscenes: { audio: { intro_1: 'cutscenes/a.asf' } } }, new Map())).toThrow(/lacks/)
    expect(() => imperfect.checkMember('cutscenes/a.asf', pngBytes())).toThrow(LabError)
  })

  it('saves and loads flames, and leaves them out at their defaults', () => {
    const c = character()
    expect(imperfect.manifest(c).flames).toBeUndefined()
    expect(imperfect.load(imperfect.save(c)).flames).toEqual(imperfect.defaultFlames())
    c.flames = { parts: ['r_hand', 'head'], body: false, color: '#FF8000', alt_color: null, size: 1.5, base_effect: false }
    const d = imperfect.load(imperfect.save(c))
    expect(d.flames).toEqual({ ...c.flames, parts: ['head', 'r_hand'] })
  })

  it('saves and loads motion trails, and leaves them out when off', () => {
    const c = character()
    expect(imperfect.manifest(c).trails).toBeUndefined()
    expect(imperfect.load(imperfect.save(c)).trails).toEqual(imperfect.defaultTrails())
    c.trails = { parts: ['legs', 'arms'], color: '#00FF8080', alt_color: '#FFFFFF', length: 0.35 }
    expect(imperfect.load(imperfect.save(c)).trails).toEqual({ ...c.trails, parts: ['arms', 'legs'] })
  })

  it('saves and loads glowing eyes, and leaves them out when off', () => {
    const c = character()
    expect(imperfect.manifest(c).eyes).toBeUndefined()
    expect(imperfect.load(imperfect.save(c)).eyes).toEqual(imperfect.defaultEyes())
    c.eyes = { on: true, color: '#FF000080', alt_color: '#00FF0000', size: 1.5, position: [0.05, 0.11, -0.02] }
    expect(imperfect.manifest(c).eyes).toEqual({ color: '#FF000080', alt_color: '#00FF0000', size: 1.5, position: [0.05, 0.11, -0.02] })
    expect(imperfect.load(imperfect.save(c)).eyes).toEqual(c.eyes)
    c.eyes.on = false
    expect(imperfect.manifest(c).eyes).toBeUndefined()
  })

  it('saves and loads a projectile swap, and leaves it out when off', () => {
    const c = character()
    expect(imperfect.manifest(c).projectile).toBeUndefined()
    expect(imperfect.load(imperfect.save(c)).projectile).toEqual(imperfect.defaultProjectile())
    c.projectile = { on: true, base: 'ironman', color: '#FF2000', alt_color: '#0040FF80', from: 'bone', bone: 'L.forearm', position: [0.05, -0.2, 1], remove: false, melee: false }
    expect(imperfect.manifest(c).projectile).toEqual({ base: 'ironman', color: '#FF2000', alt_color: '#0040FF80', from: 'bone', bone: 'L.forearm', position: [0.05, -0.2, 1] })
    expect(imperfect.load(imperfect.save(c)).projectile).toEqual(c.projectile)
    // the base's own launch points need no spot
    c.projectile.from = 'own'
    expect(imperfect.manifest(c).projectile).toEqual({ base: 'ironman', color: '#FF2000', alt_color: '#0040FF80', from: 'own' })
    expect(imperfect.load(imperfect.save(c)).projectile).toEqual({ ...c.projectile, bone: 'head', position: imperfect.projectileDefault('head', 'ironman') })
    c.projectile.on = false
    expect(imperfect.manifest(c).projectile).toBeUndefined()
  })

  it("saves another base's projectile", () => {
    const c = character()
    for (const base of ['elektra', 'defcon']) {
      c.projectile = { ...imperfect.defaultProjectile(), on: true, base }
      expect(imperfect.manifest(c).projectile).toMatchObject({ base, from: 'bone', bone: 'head' })
      expect(imperfect.load(imperfect.save(c)).projectile).toEqual(c.projectile)
    }
  })

  it('saves and loads removed projectiles', () => {
    const c = character()
    c.projectile = { ...imperfect.defaultProjectile(), remove: true }
    expect(imperfect.manifest(c).projectile).toEqual({ remove: true })
    expect(imperfect.load(imperfect.save(c)).projectile).toEqual(c.projectile)
    c.projectile.melee = true
    expect(imperfect.manifest(c).projectile).toEqual({ remove: true, melee: true })
    expect(imperfect.load(imperfect.save(c)).projectile).toEqual(c.projectile)
  })

  it('refuses removed projectiles on a base that launches nothing, or with a swap', () => {
    const c = character()
    c.base = 'wolverine'
    c.projectile = { ...imperfect.defaultProjectile(), remove: true }
    expect(imperfect.problems(c).some(([kind, text]) => kind === 'error' && text.includes('no projectiles to remove'))).toBe(true)
    const d = character()
    d.projectile = { ...imperfect.defaultProjectile(), on: true, remove: true }
    expect(imperfect.problems(d).some(([kind, text]) => kind === 'error' && text.includes('both replaced and removed'))).toBe(true)
  })

  it('gives a projectile to a base that launches nothing, warning until a move launches it', () => {
    const c = character()
    c.base = 'wolverine'
    c.projectile = { ...imperfect.defaultProjectile(), on: true }
    const launchless = () => imperfect.problems(c).filter(([, text]) => text.includes('no move to launch it')).map(([kind]) => kind)
    expect(imperfect.problems(c).some(([kind]) => kind === 'error')).toBe(false)
    expect(launchless()).toEqual(['warning'])
    c.moves = { Attack1: 'ironman' }
    expect(launchless()).toEqual(['warning'])
    c.moves = { SuperRangedAttack: 'ironman' }
    c.moveAnims = { SuperRangedAttack: { file: 'animations/hero.glb', clip: 'aim' } }
    expect(launchless()).toEqual([])
    expect(imperfect.addedState(c, 'SuperRangedAttack')).toBe(true)
    c.moves = {}
    c.moveAnims = { SuperAttackStomp: { file: 'animations/hero.glb', clip: 'aim', shot: 0.4 } }
    expect(launchless()).toEqual([])
    c.base = 'daredevil'
    c.moveAnims = {}
    expect(launchless()).toEqual([])
  })

  it('keeps flames to the body or to parts', () => {
    const c = character()
    c.flames = { ...imperfect.defaultFlames(), parts: ['head'], body: true }
    expect(imperfect.problems(c).some(([l, m]) => l === 'error' && m.includes('whole body'))).toBe(true)
  })

  it('slims a GLB', () => {
    const raw = makeGlb(undefined, undefined, pngBytes())
    const slim = imperfect.slimGlb(raw, new Set())
    const a = new Model(raw), b = new Model(slim)
    expect(b.jointNames()).toEqual(a.jointNames())
    expect(b.prims.map((p) => p.pos)).toEqual(a.prims.map((p) => p.pos))
    expect(a.materials[0].image).not.toBeNull()
    expect(b.materials[0].image).toBeNull()
    expect(slim.length).toBeLessThan(raw.length)
  })
})

describe('hostile files', () => {
  const files = () => ({ 'model/model.glb': makeGlb(), 'textures/skin.png': pngBytes(), 'ui/hud.png': pngBytes(64, 64) })

  it('accepts a good file', () => {
    imperfect.load(withManifest(files()))
  })

  it('refuses path traversal and unknown members', () => {
    for (const name of ['../evil.png', '/abs.png', 'ui\\hud.png', 'textures/../../x.png', 'scripts/run.py', 'textures/x.exe']) {
      rejected(archive({ 'manifest.json': '{}', [name]: 'x' }), 'unexpected member')
    }
  })

  it('refuses what is not a zip', () => rejected(new TextEncoder().encode('not a zip'), 'not a .imperfect'))
  it('refuses a bad hash', () => rejected(withManifest(files(), (m) => (m.files['ui/hud.png'] = '0'.repeat(64))), 'damaged'))
  it('refuses an unlisted member', () => rejected(withManifest(files(), (m) => delete m.files['ui/hud.png']), 'file list'))
  it('refuses a fake PNG', () => {
    const gif = new Uint8Array(36)
    gif.set(new TextEncoder().encode('GIF89a'))
    rejected(withManifest({ ...files(), 'ui/hud.png': gif }), 'not a PNG')
  })
  it('refuses a huge PNG', () => {
    const body = pngBytes().slice()
    new DataView(body.buffer).setUint32(16, 5000)
    new DataView(body.buffer).setUint32(20, 5000)
    rejected(withManifest({ ...files(), 'ui/hud.png': body }), 'larger than')
  })
  it('refuses a zip bomb', () => {
    const bomb = new Uint8Array(8 + (4 << 20))
    bomb.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    rejected(withManifest({ ...files(), 'ui/banner.png': bomb }), 'compresses')
  })
  it('refuses bad JSON', () => rejected(archive({ 'manifest.json': '{not json' }), 'not valid JSON'))
  it('refuses unknown keys', () => rejected(withManifest(files(), (m) => (m.run = 'rm -rf /')), 'unknown key'))
  it('refuses newer versions', () => rejected(withManifest(files(), (m) => (m.version = 99)), 'newer ImperfectLab'))
  it('refuses bad values', () => {
    const cases: ((m: Json) => void)[] = [
      (m) => (m.character.internal_name = '../../x'),
      (m) => (m.character.display_name = 'x'.repeat(40)),
      (m) => (m.base = 'galactus'),
      (m) => (m.stats.display.normal = [9, 9, 9, 9, 9, 9]),
      (m) => (m.stats.gameplay.damage_taken = 'lots'),
      (m) => (m.stats.gameplay.attack_damage_1 = 'lots'),
      (m) => (m.stats.gameplay.energy_super_attack = 'lots'),
      (m) => (m.stats.gameplay.flight = true),
      (m) => (m.stats.gameplay.flight = 'no'),
      (m) => (m.stats.gameplay.low_energy_stun = 'no'),
      (m) => (m.model.materials[0].size = [300, 300]),
      (m) => (m.model.materials[0].texture = '../../etc/passwd'),
      (m) => (m.aura.mode = 'rainbow'),
      (m) => (m.aura.tint = 'most'),
      (m) => (m.aura.set = 'galactus'),
      (m) => (m.model.mapping = { pelvis: 'x' }),
      (m) => (m.base_moves = { throw_reach: 20 }),
      (m) => ((m.base = 'daredevil'), (m.moves = { throw_reach: 20 })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { throw_reach: 100 })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { throw_cable: 'no' })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { grab: 'thing' })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { range_grab: 'yes' })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { no_throw: 'drop' })),
      (m) => (m.base_moves = { no_throw: 'in_hand' }),
      (m) => (m.base_moves = { air_throw: true }),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { air_throw: 'yes' })),
      (m) => (m.base_moves = { throw_return: true }),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { throw_return: 'yes' })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { air_throw: true, air_throw_reach: 100 })),
      (m) => (m.base_moves = { holster: { position: [0, 0, 0], rotation: [0, 0, 0] } }),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { holster: { position: [0, 0, 2], rotation: [0, 0, 0] } })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { holster: { position: [0, 0], rotation: [0, 0, 0] } })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { holster: { position: [0, 0, 0] } })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { holster: { position: [0, 0, 0], rotation: [0, 0, 0], at: 'back' } })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { holster: { position: [0, 0, 0], rotation: [0, 0, 0], drawn: { Dance: true } } })),
      (m) => ((m.base = 'daredevil'), (m.base_moves = { holster: { position: [0, 0, 0], rotation: [0, 0, 0], drawn: { Block: 'yes' } } })),
      (m) => ((m.base = 'spiderman'), (m.base_moves = { range_grab: true })),
      (m) => (m.moves = { NotAMove: 'thing' }),
      (m) => (m.moves = { SuperThrow: 'galactus' }),
      (m) => (m.moves = { SuperThrow: 3 }),
      (m) => (m.moves = { SuperThrow: 'wolverine' }),
      (m) => (m.moves = ['SuperThrow']),
      (m) => (m.flames = { parts: ['tail'] }),
      (m) => (m.flames = { parts: ['head'], body: true }),
      (m) => (m.flames = { size: 5 }),
      (m) => (m.flames = { color: 'orange' }),
      (m) => (m.flames = { glow: true }),
      (m) => (m.trails = { parts: ['tail'] }),
      (m) => (m.trails = { parts: 'arms' }),
      (m) => (m.trails = { parts: ['arms'], length: 1 }),
      (m) => (m.trails = { parts: ['arms'], color: 'white' }),
      (m) => (m.trails = { parts: ['arms'], width: 2 }),
      (m) => (m.eyes = { size: 5 }),
      (m) => (m.eyes = { position: [-0.01, 0, 0] }),
      (m) => (m.eyes = { position: [0, 0.5, 0] }),
      (m) => (m.eyes = { position: [0, 0] }),
      (m) => (m.eyes = { color: 'red' }),
      (m) => (m.eyes = { on: true }),
      (m) => (m.eyes = true),
      (m) => (m.projectile = { base: 'wolverine' }),
      (m) => (m.projectile = { from: 'head' }),
      (m) => (m.projectile = { bone: 'tail' }),
      (m) => (m.projectile = { position: [0, 0, 5] }),
      (m) => (m.projectile = { position: [0, 0] }),
      (m) => (m.projectile = { position: [0, 'up', 0] }),
      (m) => (m.projectile = { color: 'red' }),
      (m) => (m.projectile = { on: true }),
      (m) => (m.projectile = { remove: false }),
      (m) => (m.projectile = { remove: true, melee: 'yes' }),
      (m) => (m.projectile = { remove: true, color: '#FF0000' }),
      (m) => (m.projectile = true),
    ]
    for (const edit of cases) rejected(withManifest(files(), edit))
  })
})