import { describe, expect, it } from 'vitest'
import { formatMoney, formatPercent, formatTokens } from '../src/client/panel/format.ts'

describe('formatMoney', () => {
  it('formats cents with the currency symbol', () => {
    expect(formatMoney(123, 'CNY')).toBe('¥1.23')
    expect(formatMoney(123456, 'CNY')).toBe('¥1,234.56')
    expect(formatMoney(0, 'CNY')).toBe('¥0.00')
    expect(formatMoney(17, 'USD')).toBe('$0.17')
  })
  it('converts when a display rate is configured', () => {
    expect(formatMoney(100, 'USD', 7.1)).toBe('¥7.10')
  })
  it('treats a zero rate as not configured', () => {
    expect(formatMoney(100, 'USD', 0)).toBe('$1.00')
  })
})
describe('formatTokens', () => {
  it('abbreviates large counts', () => {
    expect(formatTokens(999)).toBe('999')
    expect(formatTokens(12_345)).toBe('12.3K')
    expect(formatTokens(1_234_567)).toBe('1.2M')
  })
  it('carries a value that rounds up into the next unit', () => {
    expect(formatTokens(999_950)).toBe('1M')
  })
})
describe('formatPercent', () => {
  it('returns 0% when the total is zero', () => {
    expect(formatPercent(1, 0)).toBe('0%')
    expect(formatPercent(1, 4)).toBe('25%')
  })
})
