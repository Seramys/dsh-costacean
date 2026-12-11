/** Prices & caliber: active rules, FX and the statistics contract. */
import { useEffect, useMemo, useState } from 'react'
import type { InsightMeta, UnpricedRoute, UnpricedSuggestion } from '../../../insights.ts'
import type { PriceRule } from '../../../pricebook.ts'
import builtinPrices from '../../../prices/deepseek.json'
import { fetchPrices, putPrices } from '../../api.ts'
import { t } from '../../locale.ts'
import { DEFAULT_DISPLAY_RATE, getDisplayRate, setDisplayRate } from '../../prefs.ts'
import { formatTokens } from '../format.ts'
import { isUsableRate } from '../format.ts'
import { localDay } from './util.ts'

interface PricesProps {
  money: (cents: number) => string
  meta: InsightMeta | undefined
  displayRate: number | undefined
  query: string
  /** Refetch the shell's summaries and meta after a price rule changes. */
  onReload: () => void
}

function rateText(value: number, currency: string): string {
  // Price rules come from a user-editable file; a missing or malformed rate
  // should print a dash for that cell, not take down the whole page.
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return `${currency === 'USD' ? '$' : '¥'}${value.toFixed(value >= 1 ? 2 : 3)}/M`
}

/** Identity of a rule, used to tell a shipped row from one the user added. */
function ruleKeyOf(rule: PriceRule): string {
  return `${rule.provider}\u0000${rule.model}\u0000${rule.effectiveFrom}`
}

/** The rules this build ships; their rows are reference, not user data. */
const BUILTIN_PRICES = builtinPrices as unknown as readonly PriceRule[]

/** A new-model draft, all text until validated. */
interface ModelDraft {
  model: string
  input: string
  output: string
  cacheRead: string
  cacheWrite: string
}

const EMPTY_MODEL: ModelDraft = { model: '', input: '', output: '', cacheRead: '', cacheWrite: '' }

/** Parse one rate cell; blank means 0, anything non-numeric is invalid. */
function rateOf(text: string): number | undefined {
  if (text.trim() === '') return 0
  const value = Number(text)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

function offPeakText(rule: PriceRule): string | undefined {
  if (rule.offPeak === undefined) return undefined
  const values = Object.values(rule.offPeak.multipliers).filter(value => typeof value === 'number')
  if (values.length === 0) return t('dashOffPeak')
  const min = Math.min(...values)
  const max = Math.max(...values)
  return min === max ? t('dashOffPeakRatio', { ratio: `${min}×` }) : t('dashOffPeakRange', { min: `${min}×`, max: `${max}×` })
}

/**
 * The rule table. Shared by the user's own rules and the built-in reference
 * block so both read identically — only their surrounding context differs.
 * @param props - the rows to render.
 */
function PriceTable({ rules }: { rules: readonly PriceRule[] }) {
  return (
    <div className="dcTableWrap">
      <table className="dcTable dcPriceTable">
        <thead>
          <tr>
            <th>{t('dimModel')}</th>
            <th className="dcNum">{t('dashInput')}</th>
            <th className="dcNum">{t('dashOutput')}</th>
            <th className="dcNum">{t('dashCacheRead')}</th>
            <th className="dcNum">{t('dashCacheWrite')}</th>
            <th>{t('dashEffective')}</th>
            <th>{t('dashOffPeak')}</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((rule, index) => {
            const peak = offPeakText(rule)
            return (
              <tr key={`${rule.provider}-${rule.model}-${rule.effectiveFrom}-${index}`}>
                <td><span className="dcPriceModel">{rule.model}</span></td>
                <td className="dcNum">{rateText(rule.perMillion.input, rule.currency)}</td>
                <td className="dcNum">{rateText(rule.perMillion.output, rule.currency)}</td>
                <td className="dcNum">{rateText(rule.perMillion.cacheRead, rule.currency)}</td>
                <td className="dcNum">{rateText(rule.perMillion.cacheWrite, rule.currency)}</td>
                <td className="dcMuted">{rule.effectiveFrom}{rule.effectiveTo === undefined ? ' →' : ` → ${rule.effectiveTo}`}</td>
                <td>{peak === undefined ? <em className="dcMuted">—</em> : <span className="dcChip" data-tone="accent">{peak}</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The page. */
export function PricesPage({ meta, displayRate, query, onReload }: PricesProps) {
  const [rules, setRules] = useState<PriceRule[] | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  // The field starts at the rate amounts are actually shown at, so saving
  // without editing is a no-op and an empty box never reads as "no rate".
  const [rateDraft, setRateDraft] = useState(() => String(getDisplayRate() ?? ''))
  const [rateSaved, setRateSaved] = useState(false)
  const [rateError, setRateError] = useState<string | undefined>(undefined)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<ModelDraft>(EMPTY_MODEL)
  const [addError, setAddError] = useState<string | undefined>(undefined)
  const [adding_busy, setAddingBusy] = useState(false)
  /** The suggestion id currently being written, so its chip can show progress. */
  const [accepting, setAccepting] = useState<string | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    void fetchPrices().then(
      (next) => { if (!cancelled) setRules(next) },
      (reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason)) },
    )
    return () => { cancelled = true }
  }, [])

  /**
   * Split the rule set into what the user configured and what ships built in.
   *
   * The table is the user's own ledger: showing the four shipped DeepSeek rows
   * there made it look like they had configured something, and made "add a
   * model" sit next to rows it cannot affect. The shipped rows move to a
   * collapsed reference block instead, where they still answer "what does the
   * built-in table say" without pretending to be user data.
   */
  const { mine, builtin } = useMemo(() => {
    const all = rules ?? []
    const builtinKeys = new Set(BUILTIN_PRICES.map(rule => ruleKeyOf(rule)))
    const mineRows: PriceRule[] = []
    const builtinRows: PriceRule[] = []
    for (const rule of all) {
      if (builtinKeys.has(ruleKeyOf(rule))) builtinRows.push(rule)
      else mineRows.push(rule)
    }
    const needle = query.trim().toLowerCase()
    const match = (rule: PriceRule): boolean =>
      needle === '' || `${rule.provider} ${rule.model} ${rule.currency}`.toLowerCase().includes(needle)
    return { mine: mineRows.filter(match), builtin: builtinRows.filter(match) }
  }, [rules, query])

  // Routes that produced usage but matched no rule. Older hosts (and test
  // doubles) omit the field, so a missing array degrades to "nothing missing".
  const missingRoutes = useMemo(
    () => (Array.isArray(meta?.unpricedRoutes) ? meta.unpricedRoutes : []),
    [meta],
  )

  /**
   * Accept a catalogue suggestion for an unpriced route.
   *
   * Writes a rule naming the *original* model id at the suggested model's
   * rates. That is the point of the suggestion: the ledger records
   * `qoder-cn/fast`, the catalogue knows the model it is a deployment of, and
   * the rule bridges the two so future records price automatically.
   */
  const acceptSuggestion = async (
    suggestion: UnpricedSuggestion,
    route: UnpricedRoute,
  ): Promise<void> => {
    if (rules === undefined) return
    if (rules.some(rule => rule.model === route.model)) {
      setAddError(t('dashModelExists'))
      return
    }
    setAccepting(suggestion.id)
    setAddError(undefined)
    const rule: PriceRule = {
      provider: '*',
      model: route.model,
      currency: meta?.currency === 'CNY' ? 'CNY' : 'USD',
      perMillion: { ...suggestion.rates },
      effectiveFrom: localDay(),
    }
    try {
      await putPrices([...rules, rule])
      setRules([...rules, rule])
      // The unpriced route and the repriced summaries both change on the
      // host; without this the "missing prices" card still lists the route
      // the user just fixed.
      onReload()
    } catch (reason) {
      setAddError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setAccepting(undefined)
    }
  }

  const saveRate = (): void => {
    setRateError(undefined)
    const text = rateDraft.trim()
    // Empty restores the shipped default rather than dropping to the book's
    // raw currency — this field always has a number in it.
    if (text === '') {
      setDisplayRate(DEFAULT_DISPLAY_RATE)
      setRateDraft(String(DEFAULT_DISPLAY_RATE))
      setRateSaved(true)
      window.setTimeout(() => { setRateSaved(false) }, 1800)
      return
    }
    const value = Number(text)
    if (!Number.isFinite(value) || value <= 0) { setRateError(t('dashRateError')); return }
    setDisplayRate(value)
    setRateSaved(true)
    window.setTimeout(() => { setRateSaved(false) }, 1800)
  }

  /**
   * Append one model at the official rate shape.
   *
   * Built-in rules are provider-agnostic (`provider: "*"`), because a DeepSeek
   * model costs the same whichever route serves it; a rule the user adds here
   * matches on the model name alone for the same reason.
   */
  const addModel = async (): Promise<void> => {
    setAddError(undefined)
    const model = draft.model.trim()
    if (model === '') { setAddError(t('dashModelRequired')); return }
    const input = rateOf(draft.input)
    const output = rateOf(draft.output)
    const cacheRead = rateOf(draft.cacheRead)
    const cacheWrite = rateOf(draft.cacheWrite)
    if (input === undefined || output === undefined || cacheRead === undefined || cacheWrite === undefined) {
      setAddError(t('dashRateInvalid'))
      return
    }
    if (rules === undefined) return
    if (rules.some(rule => rule.model === model)) { setAddError(t('dashModelExists')); return }
    const rule: PriceRule = {
      provider: '*',
      model,
      currency: meta?.currency === 'CNY' ? 'CNY' : 'USD',
      perMillion: { input, output, cacheRead, cacheWrite },
      effectiveFrom: localDay(),
    }
    setAddingBusy(true)
    try {
      await putPrices([...rules, rule])
      setRules([...rules, rule])
      setDraft(EMPTY_MODEL)
      setAdding(false)
      onReload()
    } catch (reason) {
      setAddError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setAddingBusy(false)
    }
  }

  return (
    <div className="dcPrices">
      <div className="dcDashGrid2">
        <section className="dcDashCard">
          <div className="dcDashCardHead"><div><span className="dcDashOverline">{t('dashCaliber')}</span><h3>{t('dashDataContract')}</h3></div></div>
          <div className="dcDashKV dcDashKVWide">
            <div><span>{t('dashStorageCurrency')}</span><strong>{meta?.currency ?? 'USD'}</strong></div>
            <div><span>{t('dashTimezone')}</span><strong>{meta?.timezone ?? '—'}</strong></div>
            <div><span>{t('dashRecordCap')}</span><strong>{meta === undefined ? '—' : formatTokens(meta.maxRecordsPerSession)}</strong></div>
            <div><span>{t('dashRecords', { count: meta?.recordCount ?? 0 })}</span><strong>{meta === undefined ? '—' : meta.recordCount}</strong></div>
            <div><span>{t('dashSessions')}</span><strong>{meta?.sessionCount ?? '—'}</strong></div>
            <div><span>{t('dashTools')}</span><strong>{meta?.toolCount ?? '—'}</strong></div>
            <div><span>{t('dashUnpricedRecords')}</span><strong>{meta?.unpricedRecords ?? '—'}</strong></div>
            <div><span>{t('dashEstimatedRecords')}</span><strong>{meta?.estimatedRecords ?? '—'}</strong></div>
            <div><span>{t('dashCatalogRecords')}</span><strong>{meta?.catalogRecords ?? '—'}</strong></div>
            <div>
              <span>{t('dashCatalog')}</span>
              <strong>{meta?.catalogSize === undefined ? '—' : t('dashCatalogModels', { count: meta.catalogSize })}</strong>
              {meta?.catalogFetchedAt === undefined ? null : <em>{meta.catalogFetchedAt}</em>}
            </div>
          </div>
          <p className="dcDashHint">{t('dashDataLocal')}</p>
          <p className="dcDashHint">{t('dashCatalogHint')}</p>
          {meta?.firstDay !== undefined
            ? <p className="dcDashHint">{t('dashDataRange', { from: meta.firstDay, to: meta.lastDay ?? meta.firstDay })}</p>
            : null}
          {missingRoutes.length === 0
            ? null
            : (
                <div className="dcMissingRoutes">
                  <span className="dcDashOverline">{t('dashMissingPrices')}</span>
                  <p className="dcDashHint">{t('dashMissingPricesHint')}</p>
                  <ul className="dcMissingRouteList">
                    {missingRoutes.map(route => (
                      <li key={`${route.provider}-${route.model}`}>
                        <div className="dcMissingRouteRow">
                          <span className="dcMissingRouteName">
                            <b>{route.model}</b>
                            <em>{route.provider}</em>
                          </span>
                          <span className="dcMissingRouteMeta">
                            {t('dashRecords', { count: route.records })} · {formatTokens(route.tokens)} tokens
                          </span>
                        </div>
                        {route.suggestions === undefined || route.suggestions.length === 0
                          ? null
                          : (
                              <div className="dcMissingRouteSuggest">
                                <span className="dcMissingSuggestLabel">{t('dashSuggestLabel')}</span>
                                {route.suggestions.map(suggestion => (
                                  <button
                                    key={suggestion.id}
                                    type="button"
                                    className="dcSuggestChip"
                                    title={t('dashSuggestAccept', { id: suggestion.id, rate: rateText(suggestion.inputRate, 'USD') })}
                                    disabled={accepting === suggestion.id}
                                    onClick={() => { void acceptSuggestion(suggestion, route) }}
                                  >
                                    <span className="dcSuggestChipName">{suggestion.id}</span>
                                    <span className="dcSuggestChipRate">{rateText(suggestion.inputRate, 'USD')}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
        </section>

        <section className="dcDashCard">
          <div className="dcDashCardHead"><div><span className="dcDashOverline">{t('dashDisplayRate')}</span><h3>{t('dashFx')}</h3></div></div>
          <p className="dcDashHint">{t('dashFxHint')}</p>
          <div className="dcRateRow">
            <label>
              <span>1 USD =</span>
              <input
                type="text"
                inputMode="decimal"
                value={rateDraft}
                placeholder="7.1"
                onChange={(event) => { setRateDraft(event.target.value) }}
                onKeyDown={(event) => { if (event.key === 'Enter') saveRate() }}
              />
              <span>CNY</span>
            </label>
            <button type="button" className="dcDashBtn" onClick={saveRate}>{t('dashSave')}</button>
            {rateSaved ? <span className="dcDashSaved">{t('dashSaved')}</span> : null}
          </div>
          {rateError !== undefined ? <p className="dcDashErrorText">{rateError}</p> : null}
          <p className="dcDashHint">
            {isUsableRate(displayRate) ? t('dashRateActive', { rate: displayRate }) : t('dashRateOff')}
          </p>
        </section>
      </div>

      <section className="dcDashCard">
        <div className="dcDashCardHead">
          <div><span className="dcDashOverline">{t('pricesSection')}</span><h3>{t('dashActivePrices')}</h3></div>
          <div className="dcDashCardActions">
            <span className="dcDashPeak">{t('dashCustomCount', { count: mine.length })}</span>
            <button type="button" className="dcDashBtn" onClick={() => { setAdding(value => !value); setAddError(undefined) }}>
              {adding ? t('dashCancel') : `+ ${t('dashAddModel')}`}
            </button>
          </div>
        </div>

        {adding
          ? (
              <div className="dcAddModel">
                <label className="dcAddModelName">
                  <span>{t('dimModel')}</span>
                  <input
                    type="text"
                    value={draft.model}
                    placeholder="deepseek-v4-flash"
                    onChange={(event) => { setDraft(current => ({ ...current, model: event.target.value })) }}
                  />
                </label>
                {(['input', 'output', 'cacheRead', 'cacheWrite'] as const).map(field => (
                  <label key={field}>
                    <span>{t(`dash${field.charAt(0).toUpperCase()}${field.slice(1)}` as 'dashInput')}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draft[field]}
                      placeholder="0.000"
                      onChange={(event) => { setDraft(current => ({ ...current, [field]: event.target.value })) }}
                    />
                  </label>
                ))}
                <div className="dcAddModelFoot">
                  {addError === undefined ? null : <span className="dcDashErrorText">{addError}</span>}
                  <button type="button" className="dcDashBtn" disabled={adding_busy} onClick={() => { void addModel() }}>
                    {adding_busy ? t('dashSaving') : t('dashSave')}
                  </button>
                </div>
              </div>
            )
          : null}

        {error !== undefined ? <div className="dcDashError" role="alert"><span>{error}</span></div> : null}
        {rules === undefined && error === undefined ? <div className="dcDashLoading"><span /><span /><span /></div> : null}
        {rules !== undefined && mine.length === 0 ? <p className="dc-dashEmpty">{t('dashNoCustomPrices')}</p> : null}
        {mine.length > 0 ? <PriceTable rules={mine} /> : null}

        {/* Built-in rows: reference, not something the user maintains. */}
        {builtin.length === 0
          ? null
          : (
              <details className="dcBuiltinPrices">
                <summary>
                  {t('dashBuiltinPrices', { count: builtin.length })}
                  <span className="dcBuiltinHint">{t('dashBuiltinHint')}</span>
                </summary>
                <PriceTable rules={builtin} />
              </details>
            )}
        <p className="dcDashHint">{t('dashPriceEditHint')}</p>
      </section>
    </div>
  )
}
