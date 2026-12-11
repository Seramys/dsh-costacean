import { describe, expect, it } from 'vitest'
import { evaluateBudget, type Totals } from '../src/budget.ts'

const totals = (over: Partial<Totals> = {}): Totals => ({
  globalDayCents: 0, globalMonthCents: 0,
  bySession: {}, byWorkspace: {}, byPreset: {},
  ...over,
})

describe('evaluateBudget', () => {
  it('reports ok below the warn threshold', () => {
    const v = evaluateBudget([{ scope: 'global', period: 'day', amountCents: 1000 }], totals({ globalDayCents: 700 }), Date.now())
    expect(v).toMatchObject({ level: 'ok', spentCents: 700, limitCents: 1000 })
  })
  it('warns at 80 percent', () => {
    const v = evaluateBudget([{ scope: 'global', period: 'day', amountCents: 1000 }], totals({ globalDayCents: 800 }), Date.now())
    expect(v.level).toBe('warn')
  })
  it('is critical at or above the limit', () => {
    const v = evaluateBudget([{ scope: 'global', period: 'day', amountCents: 1000 }], totals({ globalDayCents: 1000 }), Date.now())
    expect(v.level).toBe('critical')
  })
  it('picks the most specific matching rule', () => {
    const rules = [
      { scope: 'global' as const, period: 'day' as const, amountCents: 10_000 },
      { scope: 'workspace' as const, target: '/repo/a', period: 'day' as const, amountCents: 100 },
    ]
    const v = evaluateBudget(rules, totals({ globalDayCents: 5000, byWorkspace: { '/repo/a': { day: 150, month: 150 } } }), Date.now(), { workspace: '/repo/a' })
    expect(v.level).toBe('critical')
    expect(v.limitCents).toBe(100)
  })
  it('ignores rules for other scopes', () => {
    const v = evaluateBudget([{ scope: 'workspace', target: '/repo/b', period: 'day', amountCents: 1 }], totals({ byWorkspace: { '/repo/a': { day: 999, month: 999 } } }), Date.now(), { workspace: '/repo/a' })
    expect(v.level).toBe('ok')
  })
  it('skips rules with a zero, negative or NaN limit', () => {
    for (const amountCents of [0, -5, Number.NaN]) {
      const v = evaluateBudget([{ scope: 'global', period: 'day', amountCents }], totals({ globalDayCents: 999 }), Date.now())
      expect(v).toEqual({ level: 'ok', spentCents: 0, limitCents: 0 })
    }
  })
  it('matches a scoped rule only when focus supplies its key', () => {
    for (const scope of ['workspace', 'preset', 'session'] as const) {
      const v = evaluateBudget([{ scope, period: 'day', amountCents: 100 }], totals(), Date.now())
      expect(v).toEqual({ level: 'ok', spentCents: 0, limitCents: 0 })
    }
  })
  it('prefers the tighter of two rules at the same scope, in either order', () => {
    for (const amounts of [[500, 100], [100, 500]] as const) {
      const rules = amounts.map((amountCents) => ({ scope: 'workspace' as const, target: '/repo/a', period: 'day' as const, amountCents }))
      const v = evaluateBudget(rules, totals({ byWorkspace: { '/repo/a': { day: 150, month: 150 } } }), Date.now(), { workspace: '/repo/a' })
      expect(v).toMatchObject({ level: 'critical', spentCents: 150, limitCents: 100 })
    }
  })
  it('breaks a same-scope, same-amount tie in favour of the day rule, in either order', () => {
    const totalsUnderTest = totals({ globalDayCents: 900, globalMonthCents: 100 })
    for (const periods of [['day', 'month'], ['month', 'day']] as const) {
      const rules = periods.map(period => ({ scope: 'global' as const, period, amountCents: 1000 }))
      const v = evaluateBudget(rules, totalsUnderTest, Date.now())
      // The day rule is the tighter of the two, so its 900/1000 counter grades
      // this verdict regardless of the order the caller listed the rules in.
      expect(v).toMatchObject({ level: 'warn', spentCents: 900, limitCents: 1000, rule: { period: 'day' } })
    }
  })
  it('reads the counter of the rule period for a workspace rule', () => {
    const v = evaluateBudget([{ scope: 'workspace', target: '/repo/a', period: 'month', amountCents: 1000 }], totals({ byWorkspace: { '/repo/a': { day: 10, month: 900 } } }), Date.now(), { workspace: '/repo/a' })
    expect(v).toMatchObject({ level: 'warn', spentCents: 900, limitCents: 1000 })
  })
  it('reads the global month counter for a month rule', () => {
    const v = evaluateBudget([{ scope: 'global', period: 'month', amountCents: 1000 }], totals({ globalDayCents: 10, globalMonthCents: 900 }), Date.now())
    expect(v).toMatchObject({ level: 'warn', spentCents: 900, limitCents: 1000 })
  })
  it('returns a fresh verdict when no rule matches', () => {
    const a = evaluateBudget([], totals({ globalDayCents: 999 }), Date.now())
    const b = evaluateBudget([], totals({ globalDayCents: 999 }), Date.now())
    expect(a).not.toBe(b)
    expect(a).toEqual({ level: 'ok', spentCents: 0, limitCents: 0 })
  })
})
