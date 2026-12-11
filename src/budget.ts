/**
 * Budgets: turn rollup totals into a soft gate verdict.
 *
 * ## Rules (load-bearing)
 *
 * - The module is a pure judgement: no I/O, no currency conversion, no clock
 *   effects. Totals are already in the price book's storage currency in cents
 *   (Task 5's `Summary` cut into the shape below), and `now` is accepted only
 *   so a host can pin the instant; both day and month windows are already in
 *   `Totals`, so nothing here depends on it.
 * - A rule matches when its scope has a value to compare: `global` always
 *   matches; the other scopes match only when `focus` supplies that key and
 *   `rule.target` equals it. A rule with `amountCents <= 0` is invalid and
 *   skipped (it would warn forever or divide by zero).
 * - Precedence is `session > workspace > preset > global`; among equal scopes
 *   the smallest `amountCents` wins (the tightest limit), and an equal amount
 *   is broken in favour of `period: 'day'` — a day limit of the same size is
 *   the tighter of the two, and the tie must not depend on array order. The
 *   chosen rule's own `period` selects the counter compared against its limit.
 * - `warn` at 80% of the limit (inclusive), `critical` at 100% (inclusive);
 *   when both hold the verdict is `critical`. The 80% comparison is
 *   cross-multiplied so the boundary stays exact for integer cents.
 * - No matching rule is a neutral verdict, not `undefined`:
 *   `{ level: 'ok', spentCents: 0, limitCents: 0 }`.
 */

export type BudgetScope = 'session' | 'workspace' | 'preset' | 'global'
export type BudgetPeriod = 'day' | 'month'
export type BudgetLevel = 'ok' | 'warn' | 'critical'

export interface BudgetRule {
  scope: BudgetScope
  /** Required for non-global scopes; must equal the focus value to match. */
  target?: string
  period: BudgetPeriod
  /** Limit in the price book's storage currency cents. Must be > 0 to apply. */
  amountCents: number
}

/** Per-key spend in the price book's storage currency cents. */
export interface PeriodTotals {
  day: number
  month: number
}

export interface Totals {
  globalDayCents: number
  globalMonthCents: number
  bySession: Record<string, PeriodTotals>
  byWorkspace: Record<string, PeriodTotals>
  byPreset: Record<string, PeriodTotals>
}

export interface BudgetVerdict {
  level: BudgetLevel
  /** Spend charged against the chosen rule's counter, in cents. */
  spentCents: number
  /** The chosen rule's limit, in cents; `0` when no rule matched. */
  limitCents: number
  /** The rule that produced this verdict; absent when none matched. */
  rule?: BudgetRule
}

/** Which entity the caller is asking about. Missing keys match nothing. */
export interface BudgetFocus {
  workspace?: string
  preset?: string
  session?: string
}

// Both thresholds are kept as exact fractions so the boundary comparisons are
// integer-only; the float ratios below are the display/contract form.
const WARN_NUM = 4
const WARN_DEN = 5
const CRITICAL_NUM = 1
const CRITICAL_DEN = 1
/** `warn` when spend reaches this share of the limit (inclusive). */
export const WARN_RATIO = WARN_NUM / WARN_DEN
/** `critical` at or above this share of the limit (inclusive). */
export const CRITICAL_RATIO = CRITICAL_NUM / CRITICAL_DEN

const SCOPE_RANK: Record<BudgetScope, number> = {
  session: 0,
  workspace: 1,
  preset: 2,
  global: 3,
}

function matches(rule: BudgetRule, focus: BudgetFocus): boolean {
  if (!(rule.amountCents > 0)) return false // also rejects NaN
  switch (rule.scope) {
    case 'global':
      return true
    case 'workspace':
      return focus.workspace !== undefined && rule.target === focus.workspace
    case 'preset':
      return focus.preset !== undefined && rule.target === focus.preset
    case 'session':
      return focus.session !== undefined && rule.target === focus.session
  }
}

/** A matching rule always has its key in `focus`, so the lookup is defined. */
function spentFor(rule: BudgetRule, totals: Totals, focus: BudgetFocus): number {
  switch (rule.scope) {
    case 'global':
      return rule.period === 'day' ? totals.globalDayCents : totals.globalMonthCents
    case 'workspace':
      return (focus.workspace === undefined ? undefined : totals.byWorkspace[focus.workspace])?.[rule.period] ?? 0
    case 'preset':
      return (focus.preset === undefined ? undefined : totals.byPreset[focus.preset])?.[rule.period] ?? 0
    case 'session':
      return (focus.session === undefined ? undefined : totals.bySession[focus.session])?.[rule.period] ?? 0
  }
}

/**
 * Grade one spend/limit pair with the same inclusive boundaries as
 * {@link evaluateBudget}. Exported for the panel's per-rule progress bars,
 * which need the tone without re-deriving the fractions.
 */
export function budgetLevel(spentCents: number, limitCents: number): BudgetLevel {
  return levelOf(spentCents, limitCents)
}

function levelOf(spentCents: number, limitCents: number): BudgetLevel {
  if (spentCents * CRITICAL_DEN >= limitCents * CRITICAL_NUM) return 'critical'
  // `WARN_RATIO` is WARN_NUM/WARN_DEN; cross-multiplication keeps integer
  // cents on the exact side of the boundary, where `limit * 0.8` can be off
  // by an ulp.
  if (spentCents * WARN_DEN >= limitCents * WARN_NUM) return 'warn'
  return 'ok'
}

/**
 * Pick the highest-precedence matching rule, then grade its spend.
 *
 * `now` is intentionally unused: both windows are already materialized in
 * `totals`. It stays in the signature for the host to pin the evaluation
 * instant (labels, future rollover) without changing this contract.
 */
export function evaluateBudget(
  rules: readonly BudgetRule[],
  totals: Totals,
  now: number,
  focus: BudgetFocus = {},
): BudgetVerdict {
  void now

  let best: BudgetRule | undefined
  for (const rule of rules) {
    if (!matches(rule, focus)) continue
    if (best === undefined) {
      best = rule
      continue
    }
    const rank = SCOPE_RANK[rule.scope] - SCOPE_RANK[best.scope]
    if (rank < 0) {
      best = rule
      continue
    }
    if (rank > 0) continue
    if (rule.amountCents < best.amountCents) best = rule
    // Same scope, same limit: the day window is the tighter of the two, so it
    // wins regardless of which rule the caller happened to list first.
    else if (rule.amountCents === best.amountCents && rule.period === 'day' && best.period === 'month') best = rule
  }
  if (best === undefined) return { level: 'ok', spentCents: 0, limitCents: 0 }

  const spentCents = spentFor(best, totals, focus)
  const limitCents = best.amountCents
  return { level: levelOf(spentCents, limitCents), spentCents, limitCents, rule: best }
}
