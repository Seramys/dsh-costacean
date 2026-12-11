import { describe, expect, it } from 'vitest'
import { bundledCatalog, createCatalog, normalizeModelId, stripTierSuffix } from '../src/catalog.ts'
import { createPriceBook } from '../src/pricebook.ts'

/** A minimal payload shaped like the shipped one. */
function payload(overrides: Partial<{ models: Record<string, unknown[]>; aliases: Record<string, string> }> = {}) {
  return {
    v: 1,
    source: 'models.dev',
    fetchedAt: '2026-12-10',
    sourceHash: 'test',
    models: {
      'deepseek-v4-flash': [0.15, 0.6, 0.003, 0],
      'claude-opus-4.7': [5, 25, 0.5, 6.25],
      'gpt-6-luna': [0.1, 0.5, 0.01, 0.125],
      'tiered-model': [1, 2, 0.1, 0, [[2, 4, 0.2, 0, 200_000]]],
      ...overrides.models,
    },
    aliases: {
      'deepseek-ai/deepseek-v4-flash': 'deepseek-v4-flash',
      'vendor/claude-opus-4.7': 'claude-opus-4.7',
      ...overrides.aliases,
    },
  }
}

describe('normalizeModelId', () => {
  it('strips routing prefixes, tags and regions', () => {
    // These are the shapes a DSH ledger actually records.
    expect(normalizeModelId('group/deepseek-v4.1-flash-1017')).toBe('deepseek-v4.1-flash-1017')
    expect(normalizeModelId('accounts/fireworks/models/deepseek-v4p1-flash-1017')).toBe('deepseek-v4p1-flash-1017')
    expect(normalizeModelId('deepseek/deepseek-v4-flash:thinking')).toBe('deepseek-v4-flash')
    expect(normalizeModelId('deepseek-v4.1-flash-1017@eu')).toBe('deepseek-v4.1-flash-1017')
    expect(normalizeModelId('  GPT-6-Luna  ')).toBe('gpt-6-luna')
  })

  it('returns an empty string for a blank id', () => {
    expect(normalizeModelId('')).toBe('')
    expect(normalizeModelId('   ')).toBe('')
  })
})

describe('stripTierSuffix', () => {
  it('strips the service-tier suffixes DSH exposes as model ids', () => {
    expect(stripTierSuffix('deepseek-v4.1-flash-ultrafast')).toBe('deepseek-v4.1-flash')
    expect(stripTierSuffix('kimi-k2-7-code-highspeed')).toBe('kimi-k2-7-code')
    expect(stripTierSuffix('glm-5.2-fast')).toBe('glm-5.2')
  })

  it('leaves an id without a tier suffix alone', () => {
    expect(stripTierSuffix('deepseek-v4-flash')).toBeUndefined()
    expect(stripTierSuffix('claude-opus-4.7')).toBeUndefined()
  })

  it('does not reduce a name to nothing', () => {
    // `fast` alone is a model name, not a suffix on an empty base.
    expect(stripTierSuffix('fast')).toBeUndefined()
  })
})

describe('createCatalog', () => {
  it('resolves a plain model id', () => {
    const catalog = createCatalog(payload())
    expect(catalog.resolve('deepseek-v4-flash')?.rates).toEqual({
      input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0,
    })
  })

  it('resolves through a routing prefix without an alias entry', () => {
    const catalog = createCatalog(payload())
    // No alias is registered for `group/…`; normalization alone must find it.
    expect(catalog.resolve('group/deepseek-v4-flash')?.id).toBe('deepseek-v4-flash')
  })

  it('resolves a vendor-qualified spelling through the alias table', () => {
    const catalog = createCatalog(payload())
    expect(catalog.resolve('deepseek-ai/deepseek-v4-flash')?.id).toBe('deepseek-v4-flash')
  })

  it('carries tiered rates in ascending order', () => {
    const catalog = createCatalog(payload())
    const tiers = catalog.resolve('tiered-model')?.tiers ?? []
    expect(tiers).toHaveLength(1)
    expect(tiers[0]?.size).toBe(200_000)
    expect(tiers[0]?.rates.input).toBe(2)
  })

  it('returns undefined for a model it does not know', () => {
    expect(createCatalog(payload()).resolve('made-up-model-9')).toBeUndefined()
  })

  it('falls back to the base model for an unlisted service tier', () => {
    const catalog = createCatalog(payload())
    const fast = catalog.resolve('deepseek-v4-flash-ultrafast')
    expect(fast?.rates.input).toBe(0.15)
    // The resolved id says which spelling was matched, so the UI can explain it.
    expect(fast?.id).toContain('deepseek-v4-flash')
  })

  it('prefers an exact tier listing over the base fallback', () => {
    const catalog = createCatalog(payload({ models: { 'tier-model-fast': [9, 9, 0, 0] } }))
    expect(catalog.resolve('tier-model-fast')?.rates.input).toBe(9)
  })

  it('refuses a payload from a newer layout instead of guessing', () => {
    expect(() => createCatalog({ ...payload(), v: 2 })).toThrow(/version 2 is not supported/)
  })
})

describe('suggest', () => {
  const catalog = createCatalog(payload({
    models: {
      'kimi-k3': [3, 15, 0.3, 3],
      'glm-5.3': [1.4, 4.4, 0.26, 0],
    },
  }))

  it('offers the base model for a build-tag variant', () => {
    const [first] = catalog.suggest('kimi-k3-turbo')
    expect(first?.id).toBe('kimi-k3')
    expect(first?.rates.input).toBe(3)
  })

  it('resolves a routing prefix to the exact catalogue id', () => {
    const [first] = catalog.suggest('group/deepseek-v4-flash')
    expect(first?.id).toBe('deepseek-v4-flash')
    expect(first?.score).toBe(1)
  })

  it('carries every rate so accepting writes a complete rule', () => {
    const [first] = catalog.suggest('glm-5.3')
    expect(first?.rates).toEqual({ input: 1.4, output: 4.4, cacheRead: 0.26, cacheWrite: 0 })
  })

  it('stays silent for an id too short to identify anything', () => {
    // `qoder-cn/fast` normalizes to `fast`; matching `fastgpt` would be noise.
    expect(catalog.suggest('qoder-cn/fast')).toEqual([])
    expect(catalog.suggest('codearts/speed')).toEqual([])
  })

  it('stays silent for an unrelated id', () => {
    expect(catalog.suggest('made-up-model-9')).toEqual([])
  })

  it('returns suggestions closest first', () => {
    const results = catalog.suggest('glm-5.3-turbo', 3)
    expect(results.length).toBeGreaterThan(0)
    for (let index = 1; index < results.length; index += 1) {
      expect(results[index - 1]!.score).toBeGreaterThanOrEqual(results[index]!.score)
    }
  })
})

describe('bundledCatalog', () => {
  it('ships a usable snapshot covering real model ids', () => {
    const catalog = bundledCatalog()
    expect(catalog.size).toBeGreaterThan(1000)
    // Spot-check the ids this plugin's own users hit.
    expect(catalog.resolve('deepseek-v4-flash')?.rates.input).toBeCloseTo(0.15, 6)
    expect(catalog.resolve('group/deepseek-v4.1-flash-1017')).toBeDefined()
    expect(catalog.resolve('gpt-6-luna')).toBeDefined()
  })

  it('agrees with the built-in DeepSeek table so the two cannot contradict', () => {
    const catalog = bundledCatalog()
    const official = catalog.resolve('deepseek-v4-pro')
    expect(official?.rates.input).toBeCloseTo(0.66, 6)
    expect(official?.rates.output).toBeCloseTo(1.98, 6)
    expect(official?.rates.cacheRead).toBeCloseTo(0.022, 6)
  })
})

describe('price book with a catalogue', () => {
  const catalog = createCatalog(payload())

  it('falls back to the catalogue when no rule matches', () => {
    const book = createPriceBook([], { storageCurrency: 'USD', catalog })
    const price = book.resolve('magpie', 'gpt-6-luna', Date.now())
    expect(price?.origin).toBe('catalog')
    expect(price?.perMillion.input).toBe(0.1)
  })

  it('lets a configured rule beat the catalogue', () => {
    const book = createPriceBook([{
      provider: '*', model: 'claude-opus-4.7', currency: 'USD',
      perMillion: { input: 9, output: 9, cacheRead: 9, cacheWrite: 9 },
      effectiveFrom: '2026-01-01',
    }], { storageCurrency: 'USD', catalog })
    const price = book.resolve('pi-ai', 'claude-opus-4.7', Date.parse('2026-06-01T00:00:00Z'))
    expect(price?.perMillion.input).toBe(9)
    expect(price?.origin).toBeUndefined()
  })

  it('leaves a model unknown to both unpriced', () => {
    const book = createPriceBook([], { storageCurrency: 'USD', catalog })
    expect(book.resolve('magpie', 'made-up-model-9', Date.now())).toBeUndefined()
  })

  it('does not quote a USD catalogue into a CNY book', () => {
    // The catalogue carries no fx rate; guessing one would misscale money.
    const book = createPriceBook([], { storageCurrency: 'CNY', catalog })
    expect(book.resolve('magpie', 'claude-opus-4.7', Date.now())).toBeUndefined()
  })

  it('applies a long-context tier once the prompt reaches it', () => {
    const book = createPriceBook([], { storageCurrency: 'USD', catalog })
    const at = Date.now()
    // `tiered-model` is $1/$2 below 200K, $2/$4 at or above it.
    const small = book.resolve('magpie', 'tiered-model', at, 150_000)
    expect(small?.perMillion.input).toBe(1)
    expect(small?.tierSize).toBeUndefined()

    const large = book.resolve('magpie', 'tiered-model', at, 200_000)
    expect(large?.perMillion.input).toBe(2)
    expect(large?.tierSize).toBe(200_000)
  })

  it('bills the flat rate when the caller passes no context size', () => {
    // Guessing a tier would overstate spend on a call that may not have earned it.
    const book = createPriceBook([], { storageCurrency: 'USD', catalog })
    const price = book.resolve('magpie', 'tiered-model', Date.now())
    expect(price?.perMillion.input).toBe(1)
    expect(price?.tierSize).toBeUndefined()
  })
})
