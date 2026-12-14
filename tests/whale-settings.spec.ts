// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'dsh-costacean.whale'

/** Fresh module state, as a page load would give. */
async function load() {
  vi.resetModules()
  return await import('../src/client/whale/settings.ts')
}

beforeEach(() => {
  localStorage.clear()
})

describe('pond pet prefs', () => {
  it('migrates an old preference without pets into one default pet', async () => {
    localStorage.setItem(KEY, JSON.stringify({ enabled: true, motion: 'full', skin: 'coral', auto: true }))
    const { whalePrefs } = await load()
    expect(whalePrefs.pets).toHaveLength(1)
    expect(whalePrefs.pets[0]!.skin).toBe('coral')
    expect(whalePrefs.pets[0]!.id).toBe('pet-default')
  })

  it('drops invalid pets but keeps the valid ones', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      pets: [
        { id: 'a', skin: 'mint', x: 0.2, y: 0.3 },
        { id: 'b', skin: 'not-a-skin', x: 0.4, y: 0.4 },
        { skin: 'coral', x: 0.5, y: 0.5 },
        { id: 'c', skin: 'amber', x: Number.NaN, y: 0.6 },
      ],
    }))
    const { whalePrefs } = await load()
    expect(whalePrefs.pets.map(pet => pet.id)).toEqual(['a', 'c'])
    expect(whalePrefs.pets[1]!.x).toBe(0.5)
  })

  it('falls back to one pet when every stored pet is invalid', async () => {
    localStorage.setItem(KEY, JSON.stringify({ pets: [{ id: 1 }, 'nope'] }))
    const { whalePrefs } = await load()
    expect(whalePrefs.pets).toHaveLength(1)
    expect(whalePrefs.pets[0]!.skin).toBe('ink')
  })

  it('adds a pet, keeps it in range and notifies', async () => {
    const { addPet, subscribeWhalePrefs, whalePrefs } = await load()
    const listener = vi.fn()
    subscribeWhalePrefs(listener)
    const pet = addPet()
    expect(whalePrefs.pets).toHaveLength(2)
    expect(pet.x).toBeGreaterThanOrEqual(0.02)
    expect(pet.x).toBeLessThanOrEqual(0.98)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('never removes the last pet', async () => {
    const { removePet, whalePrefs } = await load()
    removePet(whalePrefs.pets[0]!.id)
    expect(whalePrefs.pets).toHaveLength(1)
  })

  it('clamps a moved position into 0.02–0.98', async () => {
    const { movePet, whalePrefs } = await load()
    const id = whalePrefs.pets[0]!.id
    movePet(id, -3, 9)
    expect(whalePrefs.pets[0]).toMatchObject({ x: 0.02, y: 0.98 })
  })

  it('places the first pet at the composer corner', async () => {
    const { whalePrefs } = await load()
    expect(whalePrefs.pets[0]).toMatchObject({ x: 0.98, y: 0.98 })
  })

  it('moves a pet still sitting on the old shipped default', async () => {
    localStorage.setItem(KEY, JSON.stringify({ pets: [{ id: 'a', skin: 'ink', x: 0.92, y: 0.5 }] }))
    const { whalePrefs } = await load()
    expect(whalePrefs.pets[0]).toMatchObject({ x: 0.98, y: 0.98 })
  })

  it('duplicates a pet next to it, keeping its skin', async () => {
    const { addPet, duplicatePet, whalePrefs } = await load()
    addPet()
    const source = whalePrefs.pets[1]!
    const copy = duplicatePet(source.id)!
    expect(whalePrefs.pets).toHaveLength(3)
    expect(copy.skin).toBe(source.skin)
    // The copy steps left and up so it is visibly its own badge.
    expect(Math.abs(copy.x - source.x)).toBeGreaterThan(0.02)
    expect(copy.y).toBeLessThan(source.y)
  })

  it('cascades repeated copies into distinct positions', async () => {
    const { duplicatePet, whalePrefs } = await load()
    let id = whalePrefs.pets[0]!.id
    for (let i = 0; i < 6; i += 1) {
      // Mirrors the pond: each paste copies the previous copy.
      id = duplicatePet(id)!.id
    }
    const points = new Set(whalePrefs.pets.map(pet => `${pet.x.toFixed(3)},${pet.y.toFixed(3)}`))
    expect(points.size).toBe(whalePrefs.pets.length)
  })

  it('recolours exactly one pet', async () => {
    const { addPet, selectPetSkin, whalePrefs } = await load()
    const second = addPet()
    selectPetSkin(second.id, 'violet')
    expect(whalePrefs.pets[0]!.skin).not.toBe('violet')
    expect(whalePrefs.pets[1]!.skin).toBe('violet')
  })
})
