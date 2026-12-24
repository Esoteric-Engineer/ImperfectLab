import { beforeEach, describe, expect, it, vi } from 'vitest'
import { load, newCharacter } from '../src/core/package/imperfect'
import { pngBytes } from './helpers'

const written = vi.hoisted(() => [] as Uint8Array[])

vi.mock('../src/ui/engine', () => ({
  errorText: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  engine: { call: () => Promise.resolve(null) },
}))
vi.mock('../src/io/files', () => ({
  saveCharacter: (bytes: Uint8Array, name: string) => {
    written.push(bytes)
    return Promise.resolve({ name, handle: null })
  },
}))
vi.stubGlobal('window', { setTimeout: () => 0 })

const { store } = await import('../src/ui/store')
const { save } = await import('../src/ui/actions')

describe('saving', () => {
  beforeEach(async () => {
    written.length = 0
    store.dismissError()
    await store.setCharacter(newCharacter())
  })

  const refused = async (text: string) => {
    store.touch('character')
    expect(await save()).toBe(false)
    expect(written).toEqual([])
    expect(store.error).toContain(text)
    expect(store.dirty).toBe(true)
  }

  it('saves a new character', async () => {
    expect(await save()).toBe(true)
    expect(load(written[0]).internalName).toBe('NewHero')
    expect(store.error).toBeNull()
  })

  it('refuses a project over the size limit', async () => {
    store.character.files.set('textures/big.png', new Uint8Array((128 << 20) + 1))
    await refused('the project is 128.1 MB, and a .imperfect file holds at most 128 MB')
    expect(store.error).toContain('Remove or shrink some')
    expect(store.error).not.toContain('Remove unused animations')
  })

  it('points to the unused animations when there are some', async () => {
    store.character.files.set('animations/spare.glb', new Uint8Array((128 << 20) + 1))
    await refused('"Remove unused animations" on the Moves page')
  })

  it('refuses more files than can be opened', async () => {
    for (let i = 0; i < 256; i++) store.character.files.set(`textures/t${i}.png`, pngBytes())
    await refused('too many members')
  })

  it("refuses a name that can't be opened", async () => {
    store.character.internalName = 'Has Space'
    await refused("couldn't be opened again")
  })
})