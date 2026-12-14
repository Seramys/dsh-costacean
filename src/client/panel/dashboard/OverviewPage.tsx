/** Overview: the headline health page. */
import { useMemo, useState } from 'react'
import type { BudgetRule, BudgetVerdict } from '../../../budget.ts'
import { evaluateBudget } from '../../../budget.ts'
import type { Bucket } from '../../../rollup.ts'
import { useDefaultDimension } from '../../hooks.ts'
import { t } from '../../locale.ts'
import { formatTokens } from '../format.ts'
import { AreaChart, Sparkline } from './charts.tsx'
import type { BaseData } from './Dashboard.tsx'
import type { PageId } from './util.ts'
import { addDays, basename, focusOf, localDay, percentText, shortId, sortBuckets, splitModelKey, totalsOf } from './util.ts'

interface OverviewProps {
  base: BaseData
  money: (cents: number) => string
  /** The CNY reference beside a USD figure; `undefined` when no rate is set. */
  estimate: (cents: number) => string | undefined
  displayRate: number | undefined
  currentSession: BaseData['sessions'][number] | undefined
  query: string
  onNavigate: (page: PageId) => void
  onOpenTool: (tool: string) => void
}

type Dim = 'workspace' | 'preset' | 'model' | 'tool' | 'source' | 'session'

const DIMS: ReadonlyArray<{ id: Dim; label: string }> = [
  { id: 'workspace', label: 'dimWorkspace' },
  { id: 'preset', label: 'dimPreset' },
  { id: 'model', label: 'dimModel' },
  { id: 'tool', label: 'dimTool' },
  { id: 'source', label: 'dimSource' },
  { id: 'session', label: 'dimSession' },
]

function bucketsFor(base: BaseData, dim: Dim): Bucket[] {
  switch (dim) {
    case 'workspace': return base.month.byWorkspace
    case 'preset': return base.month.byPreset
    case 'model': return base.month.byModel
    case 'tool': return base.month.byTool
    case 'source': return base.month.bySource
    case 'session':
      // Period counters, not the all-time session total: switching the table
      // to sessions must still answer the same "this month" question.
      return base.sessions.map(row => ({ key: row.id, cents: row.monthCents, tokens: row.monthTokens }))
  }
}

function labelOf(dim: Dim, bucket: Bucket): { primary: string; title: string; secondary?: string } {
  if (dim === 'workspace') {
    const name = basename(bucket.key)
    return { primary: name === '' ? bucket.key : name, title: bucket.key }
  }
  if (dim === 'model') {
    const { provider, model } = splitModelKey(bucket.key)
    return provider === undefined
      ? { primary: model, title: model }
      : { primary: model, title: `${provider} / ${model}`, secondary: provider }
  }
  if (dim === 'session') return { primary: shortId(bucket.key), title: bucket.key }
  return { primary: bucket.key, title: bucket.key }
}

function budgetCopy(verdict: BudgetVerdict, budgets: readonly BudgetRule[]): string {
  if (verdict.limitCents > 0) return ''
  const scoped = budgets.filter(rule => rule.scope !== 'global').length
  return scoped > 0 ? t('budgetScoped', { count: scoped }) : t('budgetNone')
}

/** Days left in the current calendar month, today included as spent. */
function daysLeftInMonth(): number {
  const now = new Date()
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  return Math.max(0, daysInMonth - now.getDate())
}

/** The page. */
export function OverviewPage({ base, money, estimate, currentSession, query, onNavigate, onOpenTool }: OverviewProps) {
  const storedDimension = useDefaultDimension()
  const [dim, setDim] = useState<Dim>(storedDimension)
  const [showAll, setShowAll] = useState(false)
  const [trendDays, setTrendDays] = useState<'7' | '14' | '30'>('14')
  // The hero grades the focused session first (a session rule is more specific
  // than a workspace or global one); its workspace and preset ride along so a
  // scoped rule still finds its counter and the workspace table shares one map.
  const verdict = useMemo(
    () => evaluateBudget(
      base.budgets,
      totalsOf(base.day, base.month, base.sessions),
      Date.now(),
      focusOf(currentSession),
    ),
    [base.budgets, base.day, base.month, base.sessions, currentSession],
  )

  const trend = useMemo(() => {
    const count = Number(trendDays)
    const today = localDay()
    const byKey = new Map(base.all.byDay.map(day => [day.key, day]))
    return Array.from({ length: count }, (_unused, index) => {
      const key = addDays(today, index - count + 1)
      const day = byKey.get(key)
      return { key, cents: day?.cents ?? 0, tokens: day?.tokens ?? 0 }
    })
  }, [base.all.byDay, trendDays])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = sortBuckets(bucketsFor(base, dim), 'cents')
    const filtered = needle === ''
      ? sorted
      : sorted.filter((bucket) => {
        const display = labelOf(dim, bucket)
        return display.primary.toLowerCase().includes(needle) || bucket.key.toLowerCase().includes(needle)
      })
    return showAll ? filtered : filtered.slice(0, 6)
  }, [base, dim, query, showAll])

  const monthTokens = base.month.byDay.reduce((sum, day) => sum + day.tokens, 0)
  const dayTokens = base.day.byDay.reduce((sum, day) => sum + day.tokens, 0)
  const monthPeak = Math.max(0, ...base.month.byDay.map(day => day.cents))
  const peakDay = useMemo(
    () => base.month.byDay.reduce(
      (best, day) => (day.cents > best.cents ? day : best),
      { key: '', cents: 0, tokens: 0 },
    ),
    [base.month.byDay],
  )
  const topWorkspace = useMemo(() => sortBuckets(base.month.byWorkspace, 'cents')[0], [base.month.byWorkspace])
  const limit = verdict.limitCents
  const usedRatio = limit <= 0 ? 0 : Math.min(1, verdict.spentCents / limit)
  const ring = 2 * Math.PI * 46
  const recentDays = base.month.byDay.slice(-14)
  const left = Math.max(0, limit - verdict.spentCents)
  const monthRule = verdict.rule?.period === 'month'

  const warnLine = limit <= 0
    ? undefined
    : verdict.level === 'critical'
      ? { tone: 'danger', text: t('dashOverBy', { amount: money(verdict.spentCents - limit) }) }
      : verdict.level === 'warn'
        ? { tone: 'warn', text: t('dashToLimit', { amount: money(left) }) }
        : { tone: 'muted', text: t('dashWarnAhead', { pct: 80, amount: money(Math.max(0, limit * 0.8 - verdict.spentCents)) }) }

  const topName = topWorkspace === undefined ? '' : basename(topWorkspace.key) || topWorkspace.key

  // The models the price table does not cover, named in the notice so the user
  // can add the rule without hunting for it. Capped: a long list would wrap the
  // notice to several lines, and the Prices page carries the full list.
  const missingModels = (() => {
    const routes = Array.isArray(base.meta?.unpricedRoutes) ? base.meta.unpricedRoutes : []
    if (routes.length === 0) return ''
    const names = routes.slice(0, 3).map(route => route.model)
    return routes.length > names.length ? `${names.join(', ')} +${routes.length - names.length}` : names.join(', ')
  })()

  return (
    <div className="dcOverview">
      {base.month.unpriced > 0
        ? (
            <div className="dcDashNotice" data-tone="warn">
              <span>{t('unpricedNotice', { count: base.month.unpriced })}</span>
              {missingModels === ''
                ? null
                : (
                    <button type="button" className="dcDashNoticeAction" onClick={() => { onNavigate('prices') }}>
                      {t('dashMissingShort', { models: missingModels })} →
                    </button>
                  )}
            </div>
          )
        : null}
      {base.month.timezoneFallback === true ? <p className="dcDashNotice">{t('timezoneFallback')}</p> : null}
      {base.budgetsUnavailable ? <p className="dcDashNotice" data-tone="warn">{t('budgetUnavailable')}</p> : null}

      <div className="dcOvGrid">
        <aside className="dcOvSide">
          {/* Hero: the month's number, then the budget ring with its ledger. */}
          <section className="dcHero" data-level={verdict.level}>
            <div className="dcHeroMain">
              <span className="dcHeroOverline">{t('month')} · {t('dashTotalSpend')}</span>
              <div className="dcHeroNumber">
                <strong>{money(base.month.totalCents)}</strong>
                {estimate(base.month.totalCents) === undefined
                  ? null
                  : <em className="dcEstimate">{estimate(base.month.totalCents)}</em>}
                <span className="dcHeroSpark" aria-hidden="true">
                  <Sparkline days={recentDays} metric="cents" width={104} height={34} />
                </span>
              </div>
              <span className="dcHeroHint">
                {formatTokens(monthTokens)} tokens · {t('peak', { amount: money(monthPeak) })}
              </span>

              <div className="dcHeroBudget">
                <div className="dcHeroRingRow">
                  <div className="dcHeroRing" aria-hidden="true">
                    <svg viewBox="0 0 104 104">
                      <circle cx="52" cy="52" r="46" className="dcHeroRingTrack" />
                      <circle
                        cx="52" cy="52" r="46" className="dcHeroRingFill"
                        strokeDasharray={`${usedRatio * ring} ${ring}`}
                        strokeDashoffset={0}
                      />
                    </svg>
                    <span>{limit > 0 ? `${Math.round(usedRatio * 100)}%` : '—'}</span>
                  </div>
                  <div className="dcHeroMeta">
                    {limit > 0
                      ? (
                          <>
                            <div className="dcHeroMetaLine">
                              <span>{t('dashUsedOfLimit')}</span>
                              <b>{money(verdict.spentCents)} / {money(limit)}</b>
                            </div>
                            <div className="dcHeroMetaLine">
                              <span>{t('dashBudgetLeft')}</span>
                              <b>
                                {money(left)}
                                {monthRule ? ` · ${t('dashDaysN', { count: daysLeftInMonth() })}` : ''}
                              </b>
                            </div>
                            {warnLine === undefined ? null : <span className="dcHeroWarn" data-tone={warnLine.tone}>{warnLine.text}</span>}
                          </>
                        )
                      : (
                          <div className="dcHeroMetaLine">
                            <span>{budgetCopy(verdict, base.budgets)}</span>
                            <button type="button" className="dcDashLink" onClick={() => { onNavigate('budget') }}>{t('dashSetBudget')} →</button>
                          </div>
                        )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          <div className="dcHeroStats">
            <button type="button" className="dcHeroStat" onClick={() => { onNavigate('sessions') }}>
              <span className="dcHeroStatLabel">{t('session')}</span>
              <span className="dcHeroStatValue">{currentSession === undefined ? '—' : money(currentSession.cents)}</span>
              <span className="dcHeroStatHint">
                {currentSession === undefined ? t('needSessionContext') : formatTokens(currentSession.tokens) + ' tokens'}
              </span>
            </button>
            <button type="button" className="dcHeroStat" onClick={() => { onNavigate('analysis') }}>
              <span className="dcHeroStatLabel">{t('estimated')}</span>
              <span className="dcHeroStatValue">{base.month.estimated === true ? t('estimateYes') : t('estimateNo')}</span>
              <span className="dcHeroStatHint">
                {base.month.unpriced > 0 ? t('dashUnpriced', { count: base.month.unpriced }) : t('exactHint')}
              </span>
            </button>
            <button type="button" className="dcHeroStat" data-wide="true" onClick={() => { onNavigate('analysis') }}>
              <span className="dcHeroStatLabel">{t('today')}</span>
              <span className="dcHeroStatValue">{money(base.day.totalCents)}</span>
              <span className="dcHeroStatHint">{formatTokens(dayTokens)} tokens</span>
            </button>
          </div>
        </aside>

        <main className="dcOvMain">
          <section className="dcDashCard dcTrendCard">
            <div className="dcDashCardHead">
              <div>
                <span className="dcDashOverline">{t('dashTrend')}</span>
                <h3>{t('dashSpendTrend')}</h3>
              </div>
              <div className="dcRangePills" role="group">
                {(['7', '14', '30'] as const).map(option => (
                  <button
                    key={option}
                    type="button"
                    data-active={option === trendDays ? 'true' : undefined}
                    aria-pressed={option === trendDays}
                    onClick={() => { setTrendDays(option) }}
                  >
                    {t(`dash${option}d` as 'dash7d')}
                  </button>
                ))}
              </div>
            </div>
            <AreaChart days={trend} metric="cents" money={money} formatTokens={formatTokens} height={252} />
          </section>

          <section className="dcDashCard dcRankCard">
            <div className="dcDashCardHead">
              <div>
                <span className="dcDashOverline">{t('dashBreakdown')}</span>
                <h3>{t('dashTopSpend')}</h3>
              </div>
              <button type="button" className="dcDashLink" onClick={() => { setShowAll(value => !value) }}>
                {showAll ? t('dashCollapse') : t('dashViewAll')}
              </button>
            </div>
            <div className="dcDashDimTabs" role="tablist">
              {DIMS.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  data-active={item.id === dim ? 'true' : undefined}
                  aria-selected={item.id === dim}
                  onClick={() => { setDim(item.id) }}
                >
                  {t(item.label)}
                </button>
              ))}
            </div>
            {rows.length === 0
              ? <p className="dc-dashEmpty">{query === '' ? t('emptyBuckets') : t('dashNoMatch')}</p>
              : (
                  <ol className="dcDashBuckets">
                    {rows.map((bucket) => {
                      const display = labelOf(dim, bucket)
                      const width = bucket.cents <= 0 || base.month.totalCents <= 0
                        ? 0
                        : Math.max(2, Math.round((bucket.cents / base.month.totalCents) * 100))
                      return (
                        <li key={bucket.key} className="dcDashBucket" title={display.title}>
                          <button
                            type="button"
                            className="dcDashBucketBtn"
                            onClick={() => { if (dim === 'tool') onOpenTool(bucket.key) }}
                            disabled={dim !== 'tool'}
                          >
                            <span className="dcDashBucketTop">
                              <span className="dcDashBucketName">{display.primary}</span>
                              <span className="dcDashBucketAmount">{money(bucket.cents)}</span>
                            </span>
                            <span className="dcDashBucketTrack"><span style={{ width: `${width}%` }} /></span>
                            <span className="dcDashBucketMeta">
                              {display.secondary === undefined ? null : <span>{display.secondary}</span>}
                              <span>{formatTokens(bucket.tokens)} tokens</span>
                              <span>{percentText(bucket.cents, base.month.totalCents)}</span>
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                )}
          </section>

          {topWorkspace === undefined
            ? null
            : (
                <div className="dcInsight">
                  <span className="dcInsightIcon" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                      <path d="M8 1.5l1.9 4.1 4.5.5-3.4 3 1 4.4L8 11.3l-4 2.2 1-4.4-3.4-3 4.5-.5L8 1.5z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <p>
                    <b>{t('dashInsightLead', { name: topName, pct: percentText(topWorkspace.cents, base.month.totalCents) })}</b>
                    {' '}
                    {peakDay.key === '' ? null : t('dashInsightPeak', { day: peakDay.key, amount: money(peakDay.cents) })}
                  </p>
                </div>
              )}
        </main>
      </div>

      <footer className="dcDashFoot">
        <button type="button" className="dcDashLink" onClick={() => { onNavigate('prices') }}>{t('dashCaliberLink')} →</button>
        <span className="dcDashFootMeta">{t('dashDaysCount', { count: base.all.byDay.length })}</span>
      </footer>
    </div>
  )
}
