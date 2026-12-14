/** Budgets: rules, live progress and a quick-create form. */
import { useMemo, useState } from 'react'
import type { BudgetFocus, BudgetPeriod, BudgetRule, BudgetScope } from '../../../budget.ts'
import { budgetLevel, evaluateBudget } from '../../../budget.ts'
import { putBudgets } from '../../api.ts'
import { t } from '../../locale.ts'
import type { BaseData } from './Dashboard.tsx'
import { basename, percentText, totalsOf } from './util.ts'

interface BudgetsProps {
  money: (cents: number) => string
  /** The CNY reference beside a USD figure; `undefined` when no rate is set. */
  estimate: (cents: number) => string | undefined
  budgets: readonly BudgetRule[]
  budgetsUnavailable: boolean
  day: BaseData['day']
  month: BaseData['month']
  sessions: BaseData['sessions']
  onReload: () => void
}

const SCOPES: readonly BudgetScope[] = ['global', 'workspace', 'preset', 'session']
const PERIODS: readonly BudgetPeriod[] = ['day', 'month']

const SCOPE_LABEL: Readonly<Record<BudgetScope, string>> = {
  global: 'scopeGlobal',
  workspace: 'scopeWorkspace',
  preset: 'scopePreset',
  session: 'scopeSession',
}

const PERIOD_LABEL: Readonly<Record<BudgetPeriod, string>> = {
  day: 'periodDay',
  month: 'periodMonth',
}

/** The page. */
export function BudgetsPage({ money, estimate, budgets, budgetsUnavailable, day, month, sessions, onReload }: BudgetsProps) {
  const [creating, setCreating] = useState(false)
  const [scope, setScope] = useState<BudgetScope>('global')
  const [target, setTarget] = useState('')
  const [period, setPeriod] = useState<BudgetPeriod>('month')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<number | undefined>(undefined)
  const [query, setQuery] = useState('')

  const targets = useMemo(() => {
    if (scope === 'workspace') return month.byWorkspace.map(bucket => bucket.key)
    if (scope === 'preset') return month.byPreset.map(bucket => bucket.key)
    if (scope === 'session') return sessions.map(row => row.id)
    return []
  }, [scope, month.byWorkspace, month.byPreset, sessions])

  // Every card reads the same day/month counters the host grades budgets
  // against. The old session branch read the all-time `cents`, so a session's
  // month budget could show "over" from history that predates the month.
  const totals = useMemo(() => totalsOf(day, month, sessions), [day, month, sessions])

  const spendOf = (rule: BudgetRule): number => {
    // A rule with no target can never match, so the focus stays empty and the
    // verdict reports zero rather than borrowing another entity's counter.
    const target = rule.target
    const focus: BudgetFocus = target === undefined
      ? {}
      : rule.scope === 'workspace'
        ? { workspace: target }
        : rule.scope === 'preset'
          ? { preset: target }
          : rule.scope === 'session'
            ? { session: target }
            : {}
    return evaluateBudget([rule], totals, Date.now(), focus).spentCents
  }

  const filtered = budgets.filter((_rule, index) => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return true
    const rule = budgets[index]!
    return `${rule.scope} ${rule.target ?? ''} ${rule.period}`.toLowerCase().includes(needle)
  })

  const submit = async (): Promise<void> => {
    setError(undefined)
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) { setError(t('dashBudgetAmountError')); return }
    if (scope !== 'global' && target.trim() === '') { setError(t('dashBudgetTargetError')); return }
    const rule: BudgetRule = {
      scope,
      period,
      amountCents: Math.round(value * 100),
      ...(scope === 'global' ? {} : { target: target.trim() }),
    }
    setSaving(true)
    try {
      await putBudgets([...budgets, rule])
      setSaved(true)
      setCreating(false)
      setAmount('')
      setTarget('')
      onReload()
      window.setTimeout(() => { setSaved(false) }, 1800)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (index: number): Promise<void> => {
    if (pendingDelete !== index) { setPendingDelete(index); return }
    setPendingDelete(undefined)
    try {
      await putBudgets(budgets.filter((_rule, at) => at !== index))
      onReload()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  return (
    <div className="dcBudgets">
      <div className="dcDashToolbar">
        <label className="dcDashSearch">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="m10.4 10.4 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          <input type="search" value={query} placeholder={t('dashSearchBudgets')} onChange={(event) => { setQuery(event.target.value) }} />
        </label>
        <div className="dcDashSpacer" />
        {saved ? <span className="dcDashSaved">{t('dashSaved')}</span> : null}
        <button type="button" className="dcDashBtn" onClick={() => { setCreating(value => !value) }}>
          {creating ? t('dashCancel') : `+ ${t('dashNewBudget')}`}
        </button>
      </div>

      {budgetsUnavailable ? <p className="dcDashNotice" data-tone="warn">{t('budgetUnavailable')}</p> : null}
      {error !== undefined ? <div className="dcDashError" role="alert"><span>{error}</span></div> : null}

      {creating
        ? (
            <section className="dcDashCard dcBudgetForm">
              <div className="dcDashCardHead"><div><span className="dcDashOverline">{t('dashNewBudget')}</span><h3>{t('dashBudgetRule')}</h3></div></div>
              <div className="dcBudgetFormGrid">
                <label>
                  <span>{t('dashScope')}</span>
                  <select value={scope} onChange={(event) => { setScope(event.target.value as BudgetScope); setTarget('') }}>
                    {SCOPES.map(item => <option key={item} value={item}>{t(SCOPE_LABEL[item])}</option>)}
                  </select>
                </label>
                {scope === 'global'
                  ? null
                  : (
                      <label>
                        <span>{t('dashTarget')}</span>
                        <input list="dc-budget-targets" value={target} onChange={(event) => { setTarget(event.target.value) }} placeholder={t('dashTargetPlaceholder')} />
                        <datalist id="dc-budget-targets">
                          {targets.map(item => <option key={item} value={item} />)}
                        </datalist>
                      </label>
                    )}
                <label>
                  <span>{t('dashPeriod')}</span>
                  <select value={period} onChange={(event) => { setPeriod(event.target.value as BudgetPeriod) }}>
                    {PERIODS.map(item => <option key={item} value={item}>{t(PERIOD_LABEL[item])}</option>)}
                  </select>
                </label>
                <label>
                  <span>{t('dashAmount')}</span>
                  <input type="number" min="0" step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value) }} placeholder="10.00" />
                </label>
              </div>
              <div className="dcBudgetFormActions">
                <span className="dcDashHint">{t('dashBudgetCurrencyHint', { currency: month.currency })}</span>
                <button type="button" className="dcDashBtn" disabled={saving} onClick={() => { void submit() }}>
                  {saving ? t('dashSaving') : t('dashCreateBudget')}
                </button>
              </div>
            </section>
          )
        : null}

      {filtered.length === 0
        ? <p className="dc-dashEmpty">{t('dashNoBudgets')}</p>
        : (
            <div className="dcBudgetGrid">
              {filtered.map((rule) => {
                const index = budgets.indexOf(rule)
                const spent = spendOf(rule)
                const ratio = rule.amountCents <= 0 ? 0 : Math.min(1, spent / rule.amountCents)
                const level = budgetLevel(spent, rule.amountCents)
                const left = Math.max(0, rule.amountCents - spent)
                return (
                  <section className="dcBudgetCard" key={`${rule.scope}-${rule.target ?? 'global'}-${rule.period}-${index}`} data-level={level}>
                    <div className="dcBudgetCardHead">
                      <span className="dcDashOverline">{t(SCOPE_LABEL[rule.scope])} · {t(PERIOD_LABEL[rule.period])}</span>
                      <span className="dcChip" data-tone={level === 'ok' ? 'accent' : 'warn'}>
                        {t(`budget${level === 'ok' ? 'Ok' : level === 'warn' ? 'Warn' : 'Over'}` as never)}
                      </span>
                    </div>
                    <h3 className="dcBudgetCardTitle">{rule.scope === 'global' ? t('scopeGlobal') : (rule.scope === 'workspace' ? basename(rule.target ?? '') : (rule.target ?? ''))}</h3>
                    <div className="dcBudgetCardFigure">
                      <strong>{money(spent)}</strong>
                      <span>/ {money(rule.amountCents)}</span>
                      {estimate(spent) === undefined
                        ? null
                        : <em className="dcEstimate">{estimate(spent)}</em>}
                    </div>
                    <div className="dcDashBudgetTrack"><span style={{ width: `${Math.min(100, Math.round(ratio * 100))}%` }} /></div>
                    <div className="dcBudgetCardStats">
                      <div><span>{t('dashBudgetUsed')}</span><strong>{percentText(spent, rule.amountCents)}</strong></div>
                      <div><span>{t('dashBudgetLeft')}</span><strong>{money(left)}</strong></div>
                    </div>
                    <div className="dcBudgetCardFoot">
                      <button
                        type="button"
                        className="dcDashLinkDanger"
                        onClick={() => { void remove(index) }}
                        onBlur={() => { setPendingDelete(undefined) }}
                      >
                        {pendingDelete === index ? t('dashConfirmDelete') : t('dashDelete')}
                      </button>
                    </div>
                  </section>
                )
              })}
            </div>
          )}
      <p className="dcDashHint">{t('dashBudgetHint')}</p>
    </div>
  )
}
