import { describe, expect, it } from 'vitest'
import { costOf, createPriceBook, normalizeTokens } from '../src/pricebook.ts'

const deepseek = { provider: 'deepseek', model: 'deepseek-chat' }
const rules = [{
  provider: 'deepseek', model: '*', currency: 'CNY' as const,
  perMillion: { input: 2, cacheRead: 0.5, cacheWrite: 0, output: 8 },
  effectiveFrom: '2026-01-01',
}]

describe('normalizeTokens', () => {
  it('keeps DeepSeek buckets as already-disjoint', () => {
    const t = normalizeTokens('deepseek', { inputTokens: 100, outputTokens: 50, cacheReadTokens: 20 })
    expect(t).toEqual({ input: 100, output: 50, cacheRead: 20, cacheWrite: 0 })
  })
  it('does not subtract cacheRead for providers whose input already excludes it', () => {
    const t = normalizeTokens('pi-ai', { inputTokens: 100, outputTokens: 50, cacheReadTokens: 20, cacheWriteTokens: 5 })
    expect(t).toEqual({ input: 100, output: 50, cacheRead: 20, cacheWrite: 5 })
  })
  it('never adds reasoning tokens on top of output', () => {
    const t = normalizeTokens('deepseek', { inputTokens: 10, outputTokens: 40, reasoningTokens: 30 })
    expect(t.output).toBe(40)
  })
})

describe('costOf', () => {
  it('prices each bucket per million tokens', () => {
    const price = { perMillion: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 0 }, currency: 'CNY' as const, ruleId: 'r', historical: false, offPeak: false }
    const cost = costOf({ input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 0 }, price)
    expect(cost).toBeCloseTo(10.5, 6)
  })
})

describe('PriceBook', () => {
  it('falls back to a wildcard model rule', () => {
    const book = createPriceBook(rules)
    expect(book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-06-01'))?.ruleId).toBe('deepseek/*')
  })
  it('honours the rule effective range', () => {
    const book = createPriceBook([...rules, {
      provider: 'deepseek', model: '*', currency: 'CNY' as const,
      perMillion: { input: 4, cacheRead: 1, cacheWrite: 0, output: 16 },
      effectiveFrom: '2026-09-01',
    }])
    expect(book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-08-01'))?.perMillion.input).toBe(2)
    expect(book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-10-01'))?.perMillion.input).toBe(4)
  })
  it('applies per-bucket off-peak multipliers in the rule timezone', () => {
    const book = createPriceBook([{
      provider: 'deepseek', model: '*', currency: 'CNY' as const,
      perMillion: { input: 2, cacheRead: 0.5, cacheWrite: 0, output: 8 },
      effectiveFrom: '2026-01-01',
      offPeak: { timezone: 'Asia/Shanghai', windows: ['00:30-08:30'], multipliers: { input: 0.5, output: 0.5 } },
    }])
    // 2026-06-01 03:00 Asia/Shanghai === 2026-05-31T19:00Z
    const at = Date.parse('2026-05-31T19:00:00Z')
    expect(book.resolve('deepseek', 'deepseek-chat', at)?.perMillion.input).toBe(1)
    expect(book.resolve('deepseek', 'deepseek-chat', at)?.perMillion.output).toBe(4)
    expect(book.resolve('deepseek', 'deepseek-chat', at)?.perMillion.cacheRead).toBe(0.5)
  })
})

describe('route and model ids', () => {
  it('matches the concrete deepseek-official model rule before the wildcard', () => {
    const book = createPriceBook([{
      provider: 'deepseek-official', model: 'deepseek-v4-flash', currency: 'USD' as const,
      perMillion: { input: 0.15, cacheRead: 0.003, cacheWrite: 0, output: 0.6 },
      effectiveFrom: '2026-12-08',
    }, {
      provider: 'deepseek-official', model: '*', currency: 'USD' as const,
      perMillion: { input: 9, cacheRead: 9, cacheWrite: 0, output: 9 },
      effectiveFrom: '2026-12-08',
    }])
    const price = book.resolve('deepseek-official', 'deepseek-v4-flash', Date.parse('2026-12-08T12:00:00Z'))
    expect(price?.ruleId).toBe('deepseek-official/deepseek-v4-flash')
    expect(price?.perMillion.input).toBe(0.15)
  })
  it('treats deepseek-official cache writes as unbilled', () => {
    expect(normalizeTokens('deepseek-official', { inputTokens: 1, outputTokens: 2, cacheWriteTokens: 5 }))
      .toEqual({ input: 1, output: 2, cacheRead: 0, cacheWrite: 0 })
  })

  it('prices a model the same whichever provider route serves it', () => {
    // A DeepSeek model costs the same via the official route, a gateway or a
    // routing group; only the model name decides the price.
    const book = createPriceBook([{
      provider: '*', model: 'deepseek-v4-flash', currency: 'USD' as const,
      perMillion: { input: 0.15, cacheRead: 0.003, cacheWrite: 0, output: 0.6 },
      effectiveFrom: '2026-12-08',
    }])
    for (const provider of ['deepseek-official', 'magpie', 'pi-ai']) {
      const price = book.resolve(provider, 'deepseek-v4-flash', Date.parse('2026-12-08T12:00:00Z'))
      expect(price?.perMillion.input).toBe(0.15)
    }
  })

  it('matches a family pattern around a routing-group id', () => {
    // Routing groups prefix the real model with a namespace; a `*deepseek*`
    // family rule still has to find it, or the session shows $0.00.
    const book = createPriceBook([{
      provider: '*', model: '*deepseek*', currency: 'USD' as const,
      perMillion: { input: 0.15, cacheRead: 0.003, cacheWrite: 0, output: 0.6 },
      effectiveFrom: '2026-12-08',
    }])
    const price = book.resolve('magpie', 'group/deepseek-v4.1-flash-1017', Date.parse('2026-12-08T12:00:00Z'))
    expect(price?.perMillion.input).toBe(0.15)
  })

  it('leaves a non-DeepSeek model unpriced rather than guessing a rate', () => {
    const book = createPriceBook([{
      provider: '*', model: '*deepseek*', currency: 'USD' as const,
      perMillion: { input: 0.15, cacheRead: 0.003, cacheWrite: 0, output: 0.6 },
      effectiveFrom: '2026-12-08',
    }])
    expect(book.resolve('pi-ai', 'gpt-6-luna', Date.parse('2026-12-08T12:00:00Z'))).toBeUndefined()
  })
})

describe('invalid rules', () => {
  it('rejects unparseable effective dates instead of matching every instant', () => {
    expect(() => createPriceBook([{
      provider: 'deepseek', model: '*', currency: 'CNY' as const,
      perMillion: { input: 2, cacheRead: 0.5, cacheWrite: 0, output: 8 },
      effectiveFrom: '2026-13-45',
    }])).toThrow(/2026-13-45/)
  })
})

describe('off-peak weekdays', () => {
  const weekdayRule = {
    provider: 'deepseek', model: '*', currency: 'CNY' as const,
    perMillion: { input: 2, cacheRead: 0.5, cacheWrite: 0, output: 8 },
    effectiveFrom: '2026-01-01',
    offPeak: {
      timezone: 'UTC', windows: ['09:00-17:00'], weekdays: [1, 2, 3, 4, 5],
      multipliers: { input: 0.5 },
    },
  }
  it('applies the window on a configured weekday', () => {
    // 2026-06-01 is a Monday.
    const price = createPriceBook([weekdayRule])
      .resolve('deepseek', 'deepseek-chat', Date.parse('2026-06-01T12:00:00Z'))
    expect(price?.perMillion.input).toBe(1)
  })
  it('skips the window on a weekend', () => {
    // 2026-06-06 is a Saturday.
    const price = createPriceBook([weekdayRule])
      .resolve('deepseek', 'deepseek-chat', Date.parse('2026-06-06T12:00:00Z'))
    expect(price?.perMillion.input).toBe(2)
  })
  it('handles a window that crosses midnight', () => {
    const book = createPriceBook([{
      ...weekdayRule,
      offPeak: { timezone: 'UTC', windows: ['22:00-02:00'], multipliers: { input: 0.5 } },
    }])
    expect(book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-06-01T23:00:00Z'))?.perMillion.input).toBe(1)
    expect(book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-06-02T01:00:00Z'))?.perMillion.input).toBe(1)
    expect(book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-06-02T02:00:00Z'))?.perMillion.input).toBe(2)
  })
})

describe('historical fallback', () => {
  const book = createPriceBook([{
    provider: 'deepseek', model: '*', currency: 'CNY' as const,
    perMillion: { input: 2, cacheRead: 0.5, cacheWrite: 0, output: 8 },
    effectiveFrom: '2026-12-08',
  }])
  it('returns the earliest rule before its effective date and flags it historical', () => {
    const price = book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-06-01'))
    expect(price?.perMillion.input).toBe(2)
    expect(price?.historical).toBe(true)
  })
  it('marks in-range matches as exact', () => {
    expect(book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-12-09'))?.historical).toBe(false)
  })
})

describe('storage currency', () => {
  it('labels a converted rule with the storage currency even when the rate is one', () => {
    const book = createPriceBook([{
      provider: 'foreign', model: '*', currency: 'CNY' as const,
      perMillion: { input: 1, cacheRead: 0, cacheWrite: 0, output: 1 },
      effectiveFrom: '2026-01-01',
    }], { storageCurrency: 'USD', fx: { CNY: 1 } })
    const price = book.resolve('foreign', 'x', Date.parse('2026-06-01'))
    // The amount is unchanged (rate 1), but the label must be the storage
    // currency so the UI picks the right symbol.
    expect(price?.currency).toBe('USD')
    expect(price?.perMillion.input).toBe(1)
  })
})

describe('rule ids', () => {
  it('appends the effective date only when a provider/model has several rules', () => {
    const book = createPriceBook([rules[0]!, {
      provider: 'deepseek', model: '*', currency: 'CNY' as const,
      perMillion: { input: 4, cacheRead: 1, cacheWrite: 0, output: 16 },
      effectiveFrom: '2026-09-01',
    }])
    expect(book.resolve('deepseek', 'deepseek-chat', Date.parse('2026-10-01'))?.ruleId).toBe('deepseek/*@2026-09-01')
    expect(createPriceBook([rules[0]!])
      .resolve('deepseek', 'deepseek-chat', Date.parse('2026-10-01'))?.ruleId).toBe('deepseek/*')
  })
})
