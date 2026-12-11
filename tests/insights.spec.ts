import { describe, expect, it } from 'vitest'
import type { AttributedRecord } from '../src/attributor.ts'
import { buildMeta, priceRecords } from '../src/insights.ts'
import { createPriceBook } from '../src/pricebook.ts'

const book = createPriceBook([{
  provider: 'deepseek-official', model: '*', currency: 'USD',
  perMillion: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0 },
  effectiveFrom: '2026-01-01',
}])

const rec = (over: Partial<AttributedRecord>): AttributedRecord => ({
  sessionId: 's', turn: 0, step: 0, startedAt: Date.parse('2026-06-01T02:00:00Z'), settledAt: 0,
  provider: 'deepseek-official', model: 'deepseek-v4-flash', source: 'message',
  cwd: '/repo/a', subagentDepth: 0, toolCalls: [], toolShares: [], estimated: false,
  tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 },
  ...over,
})

describe('buildMeta unpriced routes', () => {
  it('names the routes a price rule is missing for, biggest usage first', () => {
    const priced = priceRecords([
      rec({}),
      // Two routes the table does not cover, with different volumes.
      rec({ provider: 'pi-ai', model: 'gpt-6-luna', tokens: { input: 10_000, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ provider: 'pi-ai', model: 'gpt-6-luna', tokens: { input: 10_000, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ provider: 'magpie', model: 'glm-5.2', tokens: { input: 90_000, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ], book, 'UTC')
    const meta = buildMeta(priced, 'UTC', 20_000)

    expect(meta.unpricedRecords).toBe(3)
    expect(meta.unpricedRoutes).toEqual([
      { provider: 'magpie', model: 'glm-5.2', records: 1, tokens: 90_000 },
      { provider: 'pi-ai', model: 'gpt-6-luna', records: 2, tokens: 20_000 },
    ])
  })

  it('reports no missing routes when every record matched', () => {
    const meta = buildMeta(priceRecords([rec({})], book, 'UTC'), 'UTC', 20_000)
    expect(meta.unpricedRecords).toBe(0)
    expect(meta.unpricedRoutes).toEqual([])
  })
})
