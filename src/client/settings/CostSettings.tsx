/**
 * Settings section: price rules, budgets and appearance.
 *
 * ## Validation before the wire
 *
 * The host validates too (`routes.ts`), but a bad row must not need a round
 * trip to be reported: {@link priceDraftError} / {@link budgetDraftError} run
 * first, the offending row shows the message, and **no request is sent** while
 * any row is invalid. Only a clean draft set reaches `putPrices` / `putBudgets`.
 *
 * ## Saving
 *
 * One Save button submits both rule sets, because the two lists are one
 * configuration. A failed write surfaces the server's `error.message` next to
 * the button and leaves every row exactly as edited; a successful write shows
 * "saved" for two seconds.
 *
 * ## Appearance
 *
 * The whale switch writes the shared preference (the mounted dock subscribes),
 * and the display rate writes the shared USD→CNY rate (the panel subscribes).
 * Neither touches the host: both are client display choices.
 */
import { useEffect, useRef, useState } from 'react'
import type { BudgetPeriod, BudgetRule, BudgetScope } from '../../budget.ts'
import { CostApiError, clearRecords, fetchBudgets, fetchPrices, putBudgets, putPrices } from '../api.ts'
import { useLocale } from '../hooks.ts'
import { setLocale, t } from '../locale.ts'
import type { LocaleId } from '../locale.ts'
import { getDefaultDimension, getDisplayRate, setDefaultDimension, setDisplayRate } from '../prefs.ts'
import type { Dimension } from '../prefs.ts'
import {
  setWhaleEnabled,
  setWhaleMotion,
  subscribeWhalePrefs,
  whalePrefs,
} from '../whale/settings.ts'
import type { MotionLevel } from '../whale/settings.ts'
import type { Currency, PriceRule } from '../../pricebook.ts'
import builtinPrices from '../../prices/deepseek.json'
import styles from './CostSettings.module.css'
import '../panel/panel.css'

/** A price row as edited: every numeric field is a string until validated. */
export interface PriceDraftInput {
  provider: string
  model: string
  currency: string
  input: string
  output: string
  cacheRead: string
  cacheWrite: string
  effectiveFrom: string
  effectiveTo: string
  /** Carried through untouched; the form does not edit peak windows. */
  offPeak?: PriceRule['offPeak'] | undefined
}

/** A budget row as edited. */
export interface BudgetDraft {
  scope: string
  target: string
  period: string
  amount: string
}

interface PriceDraft extends PriceDraftInput {
  id: number
  error?: string | undefined
}

interface BudgetDraftRow extends BudgetDraft {
  id: number
  error?: string | undefined
}

const BUILTIN_PRICES = builtinPrices as unknown as readonly PriceRule[]

const CURRENCIES: readonly Currency[] = ['USD', 'CNY']
const SCOPES: readonly BudgetScope[] = ['session', 'workspace', 'preset', 'global']
const PERIODS: readonly BudgetPeriod[] = ['day', 'month']

const SCOPE_LABEL: Readonly<Record<BudgetScope, string>> = {
  session: 'scopeSession',
  workspace: 'scopeWorkspace',
  preset: 'scopePreset',
  global: 'scopeGlobal',
}

/** Motion choices, in increasing strength order, with their locale keys. */
const MOTION_OPTIONS: readonly { value: MotionLevel; labelKey: string }[] = [
  { value: 'full', labelKey: 'motionFull' },
  { value: 'subtle', labelKey: 'motionSubtle' },
  { value: 'off', labelKey: 'motionOff' },
]

/** Dimension choices for the panel's default tab. */
const DIMENSION_OPTIONS: readonly Dimension[] = ['workspace', 'preset', 'model', 'tool', 'source', 'session']

const DIMENSION_LABEL: Readonly<Record<Dimension, string>> = {
  workspace: 'dimWorkspace',
  preset: 'dimPreset',
  model: 'dimModel',
  tool: 'dimTool',
  source: 'dimSource',
  session: 'dimSession',
}

const PERIOD_LABEL: Readonly<Record<BudgetPeriod, string>> = {
  day: 'periodDay',
  month: 'periodMonth',
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** A real calendar date in `YYYY-MM-DD` (rejects 2026-02-30 and 2026-13-01). */
function isValidDate(text: string): boolean {
  if (!DATE_PATTERN.test(text)) return false
  const [year, month, day] = text.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
}

/** A finite, non-negative rate; an empty field is not zero. */
function isRate(text: string): boolean {
  if (text.trim() === '') return false
  const value = Number(text)
  return Number.isFinite(value) && value >= 0
}

/**
 * The first problem in a price row, as a locale key; undefined when valid.
 * @param draft - the row's current values.
 */
export function priceDraftError(draft: PriceDraftInput): string | undefined {
  if (draft.provider.trim() === '' || draft.model.trim() === '') return 'errorProviderModel'
  if (draft.currency !== 'CNY' && draft.currency !== 'USD') return 'errorCurrency'
  for (const rate of [draft.input, draft.output, draft.cacheRead, draft.cacheWrite]) {
    if (!isRate(rate)) return 'errorRate'
  }
  if (!isValidDate(draft.effectiveFrom)) return 'errorDate'
  if (draft.effectiveTo !== '' && !isValidDate(draft.effectiveTo)) return 'errorDate'
  return undefined
}

/**
 * Convert a decimal amount to integer cents, rounding half away from zero.
 * @param text - the edited amount, in currency units.
 */
export function amountToCents(text: string): number {
  const value = Number(text)
  if (!Number.isFinite(value)) return 0
  const cents = Math.round(value * 100)
  // A value the host would refuse (or JSON cannot carry safely) is treated as
  // invalid here, so the error is inline rather than a 400 after the request.
  if (!Number.isSafeInteger(cents) || cents > 1e12) return 0
  return cents
}

/**
 * The first problem in a budget row, as a locale key; undefined when valid.
 * Mirrors the host's `validateBudgetRules`: positive cents, and a target for
 * every non-global scope.
 * @param draft - the row's current values.
 */
export function budgetDraftError(draft: BudgetDraft): string | undefined {
  if (!(amountToCents(draft.amount) > 0)) return 'errorAmount'
  if (draft.scope !== 'global' && draft.target.trim() === '') return 'errorTarget'
  return undefined
}

/** A price draft from a stored rule. */
function draftFromRule(rule: PriceRule, id: number): PriceDraft {
  return {
    id,
    provider: rule.provider,
    model: rule.model,
    currency: rule.currency,
    input: String(rule.perMillion.input),
    output: String(rule.perMillion.output),
    cacheRead: String(rule.perMillion.cacheRead),
    cacheWrite: String(rule.perMillion.cacheWrite),
    effectiveFrom: rule.effectiveFrom,
    effectiveTo: rule.effectiveTo ?? '',
    offPeak: rule.offPeak,
  }
}

/** A budget draft from a stored rule; the amount is shown in currency units. */
function draftFromBudget(rule: BudgetRule, id: number): BudgetDraftRow {
  return {
    id,
    scope: rule.scope,
    target: rule.target ?? '',
    period: rule.period,
    amount: (rule.amountCents / 100).toFixed(2),
  }
}

/** Build the wire shape from a validated draft. */
function ruleFromDraft(draft: PriceDraftInput): PriceRule {
  const rule: PriceRule = {
    provider: draft.provider.trim(),
    model: draft.model.trim(),
    currency: draft.currency as Currency,
    perMillion: {
      input: Number(draft.input),
      output: Number(draft.output),
      cacheRead: Number(draft.cacheRead),
      cacheWrite: Number(draft.cacheWrite),
    },
    effectiveFrom: draft.effectiveFrom,
  }
  if (draft.effectiveTo !== '') rule.effectiveTo = draft.effectiveTo
  if (draft.offPeak !== undefined) rule.offPeak = draft.offPeak
  return rule
}

/** Build the wire shape from a validated budget draft. */
function budgetFromDraft(draft: BudgetDraft): BudgetRule {
  const rule: BudgetRule = {
    scope: draft.scope as BudgetScope,
    period: draft.period as BudgetPeriod,
    amountCents: amountToCents(draft.amount),
  }
  if (draft.scope !== 'global') rule.target = draft.target.trim()
  return rule
}

/** A fresh, empty price row (a wildcard rule is the cheapest useful default). */
function emptyPrice(id: number): PriceDraft {
  return {
    id,
    provider: '*',
    model: '*',
    currency: 'USD',
    input: '0',
    output: '0',
    cacheRead: '0',
    cacheWrite: '0',
    effectiveFrom: new Date().toISOString().slice(0, 10),
    effectiveTo: '',
  }
}

/** A fresh budget row. */
function emptyBudget(id: number): BudgetDraftRow {
  return { id, scope: 'global', target: '', period: 'month', amount: '10.00' }
}

/** The error text the user should see for a failed write. */
function failureMessage(error: unknown): string {
  return error instanceof CostApiError || error instanceof Error ? error.message : String(error)
}

/**
 * Save both rule sets as one configuration. `putPrices` commits first; if
 * `putBudgets` then fails, the original price set is written back so the host
 * never keeps a new price table beside the old budgets. The returned error
 * carries a rollback note when the second write failed.
 *
 * @param nextPrices - the validated price rules.
 * @param nextBudgets - the validated budget rules.
 * @param originalPrices - the rules the editor loaded, used for the rollback.
 * @returns the error text, or undefined on full success.
 */
export async function saveRules(
  nextPrices: readonly PriceRule[],
  nextBudgets: readonly BudgetRule[],
  originalPrices: readonly PriceRule[],
): Promise<string | undefined> {
  try {
    await putPrices(nextPrices)
  } catch (error) {
    return failureMessage(error)
  }
  try {
    await putBudgets(nextBudgets)
    return undefined
  } catch (error) {
    // The price write already landed; restore it before reporting, so the two
    // rule sets stay consistent (old prices + old budgets).
    try {
      await putPrices(originalPrices)
      return `${failureMessage(error)} (${t('rolledBack')})`
    } catch (rollbackError) {
      // The rollback itself failed: say so plainly rather than implying a clean
      // state that is not there.
      return `${failureMessage(error)} (${t('rollbackFailed', { message: failureMessage(rollbackError) })})`
    }
  }
}

/**
 * The cost settings section (registered for `settings.section`).
 */
export function CostSettings() {
  // Subscribe so a locale switch repaints every label in place.
  const locale = useLocale()
  const [prices, setPrices] = useState<PriceDraft[] | null>(null)
  const [budgets, setBudgets] = useState<BudgetDraftRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [whaleEnabled, setWhaleEnabledState] = useState(whalePrefs.enabled)
  const [motion, setMotionState] = useState<MotionLevel>(whalePrefs.motion)
  const [defaultDimension, setDimensionState] = useState<Dimension>(getDefaultDimension)
  const [rateText, setRateText] = useState(() => {
    const rate = getDisplayRate()
    return rate === undefined ? '' : String(rate)
  })
  const [rateError, setRateError] = useState<string | undefined>(undefined)
  // Two-step clear: the first click arms, the second performs. `cleared` holds
  // the host's count so the confirmation names what actually went away.
  const [clearArmed, setClearArmed] = useState(false)
  const [clearBusy, setClearBusy] = useState(false)
  const [cleared, setCleared] = useState<number | undefined>(undefined)
  const [clearError, setClearError] = useState<string | undefined>(undefined)
  const nextId = useRef(1)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** The price rules the editor last loaded (or last saved), for rollback. */
  const loadedPrices = useRef<readonly PriceRule[]>([])
  const unmounted = useRef(false)

  useEffect(() => {
    let cancelled = false
    void Promise.allSettled([fetchPrices(), fetchBudgets()]).then(([priceResult, budgetResult]) => {
      if (cancelled) return
      if (priceResult.status === 'rejected' || budgetResult.status === 'rejected') {
        const failure = priceResult.status === 'rejected' ? priceResult.reason : budgetResult.status === 'rejected' ? budgetResult.reason : undefined
        setLoadError(failureMessage(failure))
        return
      }
      const loaded = Array.isArray(priceResult.value) ? priceResult.value : []
      loadedPrices.current = loaded
      setPrices(loaded.map((rule) => {
        const draft = draftFromRule(rule, nextId.current)
        nextId.current += 1
        return draft
      }))
      setBudgets((Array.isArray(budgetResult.value) ? budgetResult.value : []).map((rule) => {
        const draft = draftFromBudget(rule, nextId.current)
        nextId.current += 1
        return draft
      }))
    })
    return () => { cancelled = true }
  }, [])

  // The whale switch is shared state: keep the control in sync if it moves.
  useEffect(() => subscribeWhalePrefs(prefs => { setWhaleEnabledState(prefs.enabled) }), [])

  useEffect(() => () => {
    unmounted.current = true
    if (savedTimer.current !== undefined) clearTimeout(savedTimer.current)
  }, [])

  const editPrice = (id: number, field: keyof PriceDraftInput, value: string): void => {
    setPrices(current => current?.map(row => (row.id === id
      ? { ...row, [field]: value, error: undefined }
      : row)) ?? null)
  }

  const editBudget = (id: number, field: keyof BudgetDraft, value: string): void => {
    setBudgets(current => current?.map(row => (row.id === id
      ? { ...row, [field]: value, error: undefined }
      : row)) ?? null)
  }

  const addPrice = (): void => {
    setPrices(current => [...(current ?? []), emptyPrice(nextId.current++)])
  }

  const addBudget = (): void => {
    setBudgets(current => [...(current ?? []), emptyBudget(nextId.current++)])
  }

  const removePrice = (id: number): void => {
    setPrices(current => current?.filter(row => row.id !== id) ?? null)
  }

  const removeBudget = (id: number): void => {
    setBudgets(current => current?.filter(row => row.id !== id) ?? null)
  }

  const restoreBuiltin = (): void => {
    // Overwriting hand-edited rows is destructive; make the user confirm.
    if (typeof window !== 'undefined' && !window.confirm(t('restoreBuiltinConfirm'))) return
    setPrices(BUILTIN_PRICES.map((rule) => {
      const draft = draftFromRule(rule, nextId.current)
      nextId.current += 1
      return draft
    }))
    setSaveError(null)
  }

  const toggleWhale = (enabled: boolean): void => {
    setWhaleEnabled(enabled)
    setWhaleEnabledState(enabled)
  }

  const changeMotion = (next: string): void => {
    if (next !== 'full' && next !== 'subtle' && next !== 'off') return
    setWhaleMotion(next)
    setMotionState(next)
  }

  const changeDimension = (next: string): void => {
    if (!DIMENSION_OPTIONS.includes(next as Dimension)) return
    setDefaultDimension(next as Dimension)
    setDimensionState(next as Dimension)
  }

  const runClear = async (): Promise<void> => {
    if (!clearArmed) { setClearArmed(true); setCleared(undefined); setClearError(undefined); return }
    setClearArmed(false)
    setClearBusy(true)
    setClearError(undefined)
    try {
      const result = await clearRecords()
      if (unmounted.current) return
      setCleared(result.cleared)
    } catch (error) {
      if (!unmounted.current) setClearError(failureMessage(error))
    } finally {
      if (!unmounted.current) setClearBusy(false)
    }
  }

  const changeRate = (text: string): void => {
    setRateText(text)
    if (text.trim() === '') {
      setRateError(undefined)
      setDisplayRate(undefined)
      return
    }
    const value = Number(text)
    if (!Number.isFinite(value) || value <= 0) {
      // The field keeps the typed text, but the stored rate is cleared so the
      // panel never shows an amount computed from a value this input rejects.
      setRateError('errorRateValue')
      setDisplayRate(undefined)
      return
    }
    setRateError(undefined)
    setDisplayRate(value)
  }

  const save = async (): Promise<void> => {
    if (prices === null || budgets === null) return
    // Validate every row first; one bad row blocks the whole write so the user
    // never gets a half-applied configuration.
    const checkedPrices = prices.map(row => ({ ...row, error: priceDraftError(row) }))
    const checkedBudgets = budgets.map(row => ({ ...row, error: budgetDraftError(row) }))
    setPrices(checkedPrices)
    setBudgets(checkedBudgets)
    if (checkedPrices.some(row => row.error !== undefined) || checkedBudgets.some(row => row.error !== undefined)) {
      setSaveError(null)
      return
    }
    // Remember what was loaded before this save: a failed budget write rolls
    // the price table back to it.
    const originalPrices = loadedPrices.current
    setSaving(true)
    setSaveError(null)
    try {
      const failure = await saveRules(
        checkedPrices.map(ruleFromDraft),
        checkedBudgets.map(budgetFromDraft),
        originalPrices,
      )
      // The component may have unmounted while the writes were in flight.
      if (unmounted.current) return
      if (failure !== undefined) {
        setSaveError(failure)
        return
      }
      loadedPrices.current = checkedPrices.map(ruleFromDraft)
      setSaved(true)
      if (savedTimer.current !== undefined) clearTimeout(savedTimer.current)
      savedTimer.current = setTimeout(() => { setSaved(false) }, 2_000)
    } finally {
      if (!unmounted.current) setSaving(false)
    }
  }

  const loading = prices === null || budgets === null

  return (
    <section className={`${styles.root} dshCostScope`} data-dsh-costacean-settings="true" aria-label={t('settingsTitle')}>
      <header className={styles.header}>
        <h2 className={styles.title}>{t('settingsTitle')}</h2>
      </header>

      {loadError !== null
        ? <p className={styles.error} role="alert">{t('loadFailed', { message: loadError })}</p>
        : null}

      {loading && loadError === null ? <p className={styles.status}>{t('loading')}</p> : null}

      {prices !== null
        ? (
            <section className={styles.section} aria-label={t('pricesSection')}>
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>{t('pricesSection')}</h3>
                <div className={styles.sectionActions}>
                  <button type="button" className={styles.ghost} onClick={restoreBuiltin}>{t('restoreBuiltin')}</button>
                  <button type="button" className={styles.ghost} onClick={addPrice}>{t('addPrice')}</button>
                </div>
              </div>
              {prices.length === 0 ? <p className={styles.status}>{t('noRules')}</p> : null}
              <div className={styles.rows}>
                {prices.map(row => (
                  <div key={row.id} className={styles.row} data-dsh-costacean-price-row>
                    <div className={styles.rowHead}>
                      <span className={styles.rowTitle}>{row.provider || '—'} / {row.model || '—'}</span>
                      <button
                        type="button"
                        className={styles.remove}
                        aria-label={t('removeRow')}
                        onClick={() => { removePrice(row.id) }}
                      >
                        ×
                      </button>
                    </div>
                    <div className={styles.grid}>
                      <label className={styles.field}>
                        <span>{t('provider')}</span>
                        <input
                          data-field="provider"
                          value={row.provider}
                          onChange={(event) => { editPrice(row.id, 'provider', event.target.value) }}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{t('model')}</span>
                        <input
                          data-field="model"
                          value={row.model}
                          onChange={(event) => { editPrice(row.id, 'model', event.target.value) }}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{t('currency')}</span>
                        <select
                          data-field="currency"
                          value={row.currency}
                          onChange={(event) => { editPrice(row.id, 'currency', event.target.value) }}
                        >
                          {CURRENCIES.map(currency => <option key={currency} value={currency}>{currency}</option>)}
                        </select>
                      </label>
                      <label className={styles.field}>
                        <span>{t('priceInput')}</span>
                        <input
                          data-field="input"
                          inputMode="decimal"
                          value={row.input}
                          onChange={(event) => { editPrice(row.id, 'input', event.target.value) }}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{t('priceOutput')}</span>
                        <input
                          data-field="output"
                          inputMode="decimal"
                          value={row.output}
                          onChange={(event) => { editPrice(row.id, 'output', event.target.value) }}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{t('priceCacheRead')}</span>
                        <input
                          data-field="cacheRead"
                          inputMode="decimal"
                          value={row.cacheRead}
                          onChange={(event) => { editPrice(row.id, 'cacheRead', event.target.value) }}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{t('priceCacheWrite')}</span>
                        <input
                          data-field="cacheWrite"
                          inputMode="decimal"
                          value={row.cacheWrite}
                          onChange={(event) => { editPrice(row.id, 'cacheWrite', event.target.value) }}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{t('effectiveFrom')}</span>
                        <input
                          data-field="effectiveFrom"
                          value={row.effectiveFrom}
                          onChange={(event) => { editPrice(row.id, 'effectiveFrom', event.target.value) }}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{t('effectiveTo')}</span>
                        <input
                          data-field="effectiveTo"
                          value={row.effectiveTo}
                          onChange={(event) => { editPrice(row.id, 'effectiveTo', event.target.value) }}
                        />
                      </label>
                    </div>
                    <p className={styles.hint}>{t('priceUnitHint')}</p>
                    {row.error !== undefined
                      ? <p className={styles.rowError} role="alert">{t(row.error)}</p>
                      : null}
                  </div>
                ))}
              </div>
            </section>
          )
        : null}

      {budgets !== null
        ? (
            <section className={styles.section} aria-label={t('budgetsSection')}>
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>{t('budgetsSection')}</h3>
                <div className={styles.sectionActions}>
                  <button type="button" className={styles.ghost} onClick={addBudget}>{t('addBudget')}</button>
                </div>
              </div>
              {budgets.length === 0 ? <p className={styles.status}>{t('noRules')}</p> : null}
              <div className={styles.rows}>
                {budgets.map(row => (
                  <div key={row.id} className={styles.row} data-dsh-costacean-budget-row>
                    <div className={styles.rowHead}>
                      <span className={styles.rowTitle}>
                        {t(SCOPE_LABEL[row.scope as BudgetScope] ?? 'scopeGlobal')}
                        {row.scope === 'global' ? '' : ` · ${row.target || '—'}`}
                        {' · '}
                        {t(PERIOD_LABEL[row.period as BudgetPeriod] ?? 'periodMonth')}
                        {' · '}
                        {row.amount}
                      </span>
                      <button
                        type="button"
                        className={styles.remove}
                        aria-label={t('removeRow')}
                        onClick={() => { removeBudget(row.id) }}
                      >
                        ×
                      </button>
                    </div>
                    <div className={styles.grid}>
                      <label className={styles.field}>
                        <span>{t('scope')}</span>
                        <select
                          data-field="scope"
                          value={row.scope}
                          onChange={(event) => { editBudget(row.id, 'scope', event.target.value) }}
                        >
                          {SCOPES.map(scope => (
                            <option key={scope} value={scope}>{t(SCOPE_LABEL[scope])}</option>
                          ))}
                        </select>
                      </label>
                      <label className={styles.field}>
                        <span>{t('target')}</span>
                        <input
                          data-field="target"
                          value={row.target}
                          placeholder={t('targetHint')}
                          onChange={(event) => { editBudget(row.id, 'target', event.target.value) }}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{t('period')}</span>
                        <select
                          data-field="period"
                          value={row.period}
                          onChange={(event) => { editBudget(row.id, 'period', event.target.value) }}
                        >
                          {PERIODS.map(period => (
                            <option key={period} value={period}>{t(PERIOD_LABEL[period])}</option>
                          ))}
                        </select>
                      </label>
                      <label className={styles.field}>
                        <span>{t('amount')}</span>
                        <input
                          data-field="amount"
                          inputMode="decimal"
                          value={row.amount}
                          onChange={(event) => { editBudget(row.id, 'amount', event.target.value) }}
                        />
                      </label>
                    </div>
                    {row.error !== undefined
                      ? <p className={styles.rowError} role="alert">{t(row.error)}</p>
                      : null}
                  </div>
                ))}
              </div>
            </section>
          )
        : null}

      <section className={styles.section} aria-label={t('appearanceSection')}>
        <h3 className={styles.sectionTitle}>{t('appearanceSection')}</h3>
        <label className={styles.toggle}>
          <input
            type="checkbox"
            data-field="whale"
            checked={whaleEnabled}
            onChange={(event) => { toggleWhale(event.target.checked) }}
          />
          <span>{t('whaleToggle')}</span>
        </label>
        <label className={styles.field}>
          <span>{t('motion')}</span>
          <select
            data-field="motion"
            value={motion}
            onChange={(event) => { changeMotion(event.target.value) }}
          >
            {MOTION_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>{t(option.labelKey)}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>{t('language')}</span>
          <select
            data-field="locale"
            value={locale}
            onChange={(event) => { setLocale(event.target.value as LocaleId) }}
          >
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className={styles.field}>
          <span>{t('defaultDimension')}</span>
          <select
            data-field="defaultDimension"
            value={defaultDimension}
            onChange={(event) => { changeDimension(event.target.value) }}
          >
            {DIMENSION_OPTIONS.map(option => (
              <option key={option} value={option}>{t(DIMENSION_LABEL[option])}</option>
            ))}
          </select>
        </label>
      </section>

      <section className={styles.section} aria-label={t('advancedSection')}>
        <h3 className={styles.sectionTitle}>{t('advancedSection')}</h3>
        <label className={styles.field}>
          <span>{t('displayRate')}</span>
          <input
            data-field="displayRate"
            inputMode="decimal"
            value={rateText}
            placeholder="7.1"
            onChange={(event) => { changeRate(event.target.value) }}
          />
          <span className={styles.hint}>{t('displayRateHint')}</span>
          <span className={styles.hint}>{t('estimateNote')}</span>
          {rateError !== undefined
            ? <span className={styles.rowError} role="alert">{t(rateError)}</span>
            : null}
        </label>
      </section>

      <section className={styles.section} aria-label={t('recordsSection')}>
        <h3 className={styles.sectionTitle}>{t('recordsSection')}</h3>
        <p className={styles.hint}>{t('recordsClearHint')}</p>
        <div className={styles.sectionActions}>
          <button
            type="button"
            className={styles.ghost}
            data-dsh-costacean-clear="true"
            disabled={clearBusy}
            onClick={() => { void runClear() }}
            onBlur={() => { setClearArmed(false) }}
          >
            {clearBusy ? t('dashSaving') : clearArmed ? t('recordsClearConfirm') : t('recordsClear')}
          </button>
          {cleared === undefined ? null : <span className={styles.saved} role="status">{t('recordsCleared', { count: cleared })}</span>}
          {clearError === undefined ? null : <span className={styles.rowError} role="alert">{clearError}</span>}
        </div>
      </section>

      <footer className={styles.footer}>
        <button
          type="button"
          className={styles.save}
          disabled={saving || loading}
          onClick={() => { void save() }}
        >
          {t('save')}
        </button>
        {saved ? <span className={styles.saved} role="status">{t('saved')}</span> : null}
        {saveError !== null
          ? <span className={styles.error} role="alert">{saveError}</span>
          : null}
      </footer>
    </section>
  )
}
