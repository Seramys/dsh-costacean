import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { STATE_VERSION, readStateFile, writeStateFile } from '../src/state.ts'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'dshc-state-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

const prices = [{
  provider: '*', model: 'm', currency: 'USD' as const,
  perMillion: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  effectiveFrom: '2026-01-01',
}]

describe('state v2', () => {
  it('round-trips clearedBefore', () => {
    const file = join(dir, 'state.json')
    writeStateFile(file, { prices, budgets: [], clearedBefore: 1234 })
    expect(readStateFile(file)).toEqual({ version: 2, prices, budgets: [], clearedBefore: 1234 })
  })
  it('migrates a v1 file with clearedBefore 0', () => {
    const file = join(dir, 'v1.json')
    writeFileSync(file, JSON.stringify({ version: 1, prices, budgets: [] }))
    expect(readStateFile(file)).toEqual({ version: 2, prices, budgets: [], clearedBefore: 0 })
  })
  it('rejects an unknown version', () => {
    const file = join(dir, 'bad.json')
    writeFileSync(file, JSON.stringify({ version: 99, prices: [], budgets: [] }))
    expect(() => readStateFile(file)).toThrow()
  })
  it('exports version 2', () => {
    expect(STATE_VERSION).toBe(2)
  })
})
