import { describe, expect, it } from 'vitest'
import { aggregate, dayKey } from '../src/rollup.ts'
import { createPriceBook } from '../src/pricebook.ts'
import type { AttributedRecord } from '../src/attributor.ts'

const book = createPriceBook([{
  provider: 'deepseek', model: '*', currency: 'CNY',
  perMillion: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 0 },
  effectiveFrom: '2026-01-01',
}])
const rec = (over: Partial<AttributedRecord>): AttributedRecord => ({
  sessionId: 's', turn: 0, step: 0, startedAt: Date.parse('2026-06-01T02:00:00Z'), settledAt: 0,
  provider: 'deepseek', model: 'deepseek-chat', source: 'message',
  cwd: '/repo/a', subagentDepth: 0, toolCalls: [], toolShares: [], estimated: false,
  tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 },
  ...over,
})

describe('dayKey', () => {
  it('buckets by the configured timezone, not the machine one', () => {
    // 2026-05-31T20:00Z === 2026-06-01 04:00 Asia/Shanghai
    expect(dayKey(Date.parse('2026-05-31T20:00:00Z'), 'Asia/Shanghai')).toBe('2026-06-01')
  })

  it('handles a zone behind UTC, where the local day is the previous one', () => {
    // 2026-06-01T01:00Z === 2026-05-31 21:00 America/New_York (EDT).
    expect(dayKey(Date.parse('2026-06-01T01:00:00Z'), 'America/New_York')).toBe('2026-05-31')
  })
})

describe('aggregate', () => {
  it('sums cost into cents and groups by workspace', () => {
    const s = aggregate([rec({}), rec({ cwd: '/repo/b', tokens: { input: 500_000, output: 0, cacheRead: 0, cacheWrite: 0 } })], book, { timezone: 'Asia/Shanghai' })
    // 1M input @2/M = 2 CNY = 200 分；0.5M = 100 分
    expect(s.totalCents).toBe(300)
    expect(s.byWorkspace).toEqual([
      { key: '/repo/a', cents: 200, tokens: 1_000_000 },
      { key: '/repo/b', cents: 100, tokens: 500_000 },
    ])
  })

  it('keeps compaction in its own source bucket', () => {
    const s = aggregate([rec({}), rec({ source: 'compaction', tokens: { input: 0, output: 1_000_000, cacheRead: 0, cacheWrite: 0 } })], book, { timezone: 'Asia/Shanghai' })
    expect(s.bySource).toEqual([
      { key: 'compaction', cents: 800, tokens: 1_000_000 },
      { key: 'message', cents: 200, tokens: 1_000_000 },
    ])
  })

  it('bills tool shares under the tool key', () => {
    const s = aggregate([rec({ toolShares: [{ tool: 'grep', tokens: 400_000 }] })], book, { timezone: 'Asia/Shanghai' })
    expect(s.byTool).toEqual([{ key: 'grep', cents: 80, tokens: 400_000 }])
  })

  it('skips records whose route has no price and counts them', () => {
    const s = aggregate([rec({ provider: 'mystery' })], book, { timezone: 'Asia/Shanghai' })
    expect(s.totalCents).toBe(0)
    expect(s.unpriced).toBe(1)
  })

  // The money is already inside the record's input bucket; tool shares are a
  // second cut of the same tokens, so adding them would double-bill.
  it('never adds tool shares to the total', () => {
    const s = aggregate([rec({ toolShares: [{ tool: 'grep', tokens: 400_000 }] })], book, { timezone: 'Asia/Shanghai' })
    expect(s.totalCents).toBe(200)
    expect(s.byTool).toEqual([{ key: 'grep', cents: 80, tokens: 400_000 }])
  })

  it('prices every share with its own record route and instant', () => {
    const routeBook = createPriceBook([
      {
        provider: 'deepseek', model: 'cheap', currency: 'CNY',
        perMillion: { input: 2, output: 0, cacheRead: 0, cacheWrite: 0 },
        effectiveFrom: '2026-01-01',
      },
      {
        provider: 'deepseek', model: 'pricey', currency: 'CNY',
        perMillion: { input: 10, output: 0, cacheRead: 0, cacheWrite: 0 },
        effectiveFrom: '2026-01-01',
      },
    ])
    const s = aggregate([
      rec({ model: 'cheap', tokens: { input: 100_000, output: 0, cacheRead: 0, cacheWrite: 0 }, toolShares: [{ tool: 'grep', tokens: 100_000 }] }),
      rec({ model: 'pricey', tokens: { input: 100_000, output: 0, cacheRead: 0, cacheWrite: 0 }, toolShares: [{ tool: 'read', tokens: 100_000 }] }),
    ], routeBook, { timezone: 'Asia/Shanghai' })
    // 100k @2/M = 0.2 CNY = 20 分; 100k @10/M = 1 CNY = 100 分.
    expect(s.byTool).toEqual([
      { key: 'read', cents: 100, tokens: 100_000 },
      { key: 'grep', cents: 20, tokens: 100_000 },
    ])
  })

  it('falls back to the earliest rule for a cold session and marks the summary estimated', () => {
    const coldBook = createPriceBook([{
      provider: 'deepseek', model: '*', currency: 'CNY',
      perMillion: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 0 },
      effectiveFrom: '2026-12-08',
    }])
    const s = aggregate([rec({ startedAt: Date.parse('2026-06-01T02:00:00Z') })], coldBook, { timezone: 'Asia/Shanghai' })
    // Still priced (historical fallback), and flagged so the UI can label it.
    expect(s.totalCents).toBe(200)
    expect(s.estimated).toBe(true)
  })

  it('keeps unpriced records in the token buckets while charging nothing', () => {
    const s = aggregate([
      rec({ provider: 'mystery' }),
      rec({ cwd: '/repo/b', tokens: { input: 500_000, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ], book, { timezone: 'Asia/Shanghai' })
    expect(s.totalCents).toBe(100)
    expect(s.unpriced).toBe(1)
    expect(s.byWorkspace).toEqual([
      { key: '/repo/b', cents: 100, tokens: 500_000 },
      { key: '/repo/a', cents: 0, tokens: 1_000_000 },
    ])
    expect(s.bySource).toEqual([
      { key: 'message', cents: 100, tokens: 1_500_000 },
    ])
  })

  it('groups presets, models and days, ordering days ascending', () => {
    const s = aggregate([
      rec({
        preset: 'standard',
        model: 'deepseek-chat',
        startedAt: Date.parse('2026-05-31T20:00:00Z'),
        tokens: { input: 500_000, output: 0, cacheRead: 0, cacheWrite: 0 },
      }),
      rec({
        startedAt: Date.parse('2026-05-30T20:00:00Z'),
        tokens: { input: 200_000, output: 0, cacheRead: 0, cacheWrite: 0 },
      }),
      rec({
        preset: 'standard',
        model: 'deepseek-reasoner',
        startedAt: Date.parse('2026-05-31T20:00:00Z'),
        tokens: { input: 300_000, output: 0, cacheRead: 0, cacheWrite: 0 },
      }),
    ], book, { timezone: 'Asia/Shanghai' })
    expect(s.byPreset).toEqual([
      { key: 'standard', cents: 160, tokens: 800_000 },
      { key: '(none)', cents: 40, tokens: 200_000 },
    ])
    expect(s.byModel).toEqual([
      { key: 'deepseek\u0000deepseek-chat', cents: 140, tokens: 700_000 },
      { key: 'deepseek\u0000deepseek-reasoner', cents: 60, tokens: 300_000 },
    ])
    expect(s.byDay).toEqual([
      { key: '2026-05-31', cents: 40, tokens: 200_000 },
      { key: '2026-06-01', cents: 160, tokens: 800_000 },
    ])
  })

  it('prices shares with the record instant, so off-peak windows apply', () => {
    const peakBook = createPriceBook([{
      provider: 'deepseek', model: '*', currency: 'CNY',
      perMillion: { input: 10, output: 0, cacheRead: 0, cacheWrite: 0 },
      effectiveFrom: '2026-01-01',
      offPeak: { timezone: 'UTC', windows: ['00:00-01:00'], multipliers: { input: 0.5 } },
    }])
    const share = [{ tool: 'grep', tokens: 100_000 }]
    const noInput = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
    const s = aggregate([
      rec({ startedAt: Date.parse('2026-06-01T00:30:00Z'), tokens: noInput, toolShares: share }),
      rec({ startedAt: Date.parse('2026-06-01T02:30:00Z'), tokens: noInput, toolShares: share }),
    ], peakBook, { timezone: 'UTC' })
    // 100k @5/M = 50 分 in the window; 100k @10/M = 100 分 outside it.
    expect(s.byTool).toEqual([{ key: 'grep', cents: 150, tokens: 200_000 }])
  })

  it('keeps tool shares of an unpriced record as zero-cent token buckets', () => {
    const s = aggregate([rec({ provider: 'mystery', toolShares: [{ tool: 'grep', tokens: 400_000 }] })], book, { timezone: 'UTC' })
    expect(s.totalCents).toBe(0)
    expect(s.unpriced).toBe(1)
    expect(s.byTool).toEqual([{ key: 'grep', cents: 0, tokens: 400_000 }])
  })

  it('folds an empty preset into the (none) bucket', () => {
    const s = aggregate([rec({ preset: '' })], book, { timezone: 'UTC' })
    expect(s.byPreset).toEqual([{ key: '(none)', cents: 200, tokens: 1_000_000 }])
  })

  it('falls back to UTC and flags an invalid timezone', () => {
    const s = aggregate([rec({ startedAt: Date.parse('2026-06-01T02:00:00Z') })], book, { timezone: 'Not/AZone' })
    expect(s.timezoneFallback).toBe(true)
    expect(s.byDay).toEqual([{ key: '2026-06-01', cents: 200, tokens: 1_000_000 }])
  })
})

describe('currency', () => {
  const usdRules = [{
    provider: 'deepseek', model: '*', currency: 'USD' as const,
    perMillion: { input: 0.15, output: 0, cacheRead: 0, cacheWrite: 0 },
    effectiveFrom: '2026-01-01',
  }]

  it('quotes a single-currency USD book in USD cents', () => {
    const usd = createPriceBook(usdRules, { storageCurrency: 'USD' })
    const s = aggregate([rec({})], usd, { timezone: 'UTC' })
    // 1M input @ $0.15/M = $0.15 = 15 分
    expect(s.totalCents).toBe(15)
    expect(s.currency).toBe('USD')
  })

  it('converts a CNY rule into the USD storage currency', () => {
    const mixed = createPriceBook([
      ...usdRules,
      {
        provider: 'other', model: '*', currency: 'CNY' as const,
        perMillion: { input: 7.1, output: 0, cacheRead: 0, cacheWrite: 0 },
        effectiveFrom: '2026-01-01',
      },
    ], { storageCurrency: 'USD', fx: { CNY: 7.1 } })
    const s = aggregate([rec({ provider: 'other' })], mixed, { timezone: 'UTC' })
    // 7.1 CNY/M ÷ 7.1 = $1/M → 1M input = $1 = 100 分
    expect(s.totalCents).toBe(100)
    expect(s.currency).toBe('USD')
  })

  it('treats a foreign-currency rule without a rate as unpriced', () => {
    const mixed = createPriceBook([
      ...usdRules,
      {
        provider: 'other', model: '*', currency: 'CNY' as const,
        perMillion: { input: 2, output: 0, cacheRead: 0, cacheWrite: 0 },
        effectiveFrom: '2026-01-01',
      },
    ], { storageCurrency: 'USD' })
    const s = aggregate([rec({}), rec({ provider: 'other' })], mixed, { timezone: 'UTC' })
    expect(s.totalCents).toBe(15)
    expect(s.unpriced).toBe(1)
    expect(mixed.resolve('other', 'x', Date.parse('2026-06-01'))).toBeUndefined()
  })
})
