/** Analysis: ranges, trend, calendar heat, cache and peak/off-peak. */
import { useEffect, useMemo, useState } from 'react'
import type { Analysis } from '../../../insights.ts'
import { fetchAnalysis } from '../../api.ts'
import { t } from '../../locale.ts'
import { formatTokens, isUsableRate } from '../format.ts'
import { AreaChart, Donut, HeatGrid, RangePills, SplitBar } from './charts.tsx'
import { DateField } from './DateField.tsx'
import {
  addDays,
  basename,
  dayShort,
  localDay,
  percentText,
  splitModelKey,
  startOfMonth,
  startOfWeek,
} from './util.ts'
import type { Metric } from './util.ts'

interface AnalysisProps {
  money: (cents: number) => string
  /** The CNY reference beside a USD figure; `undefined` when no rate is set. */
  estimate: (cents: number) => string | undefined
  displayRate: number | undefined
}

type Preset = 'today' | 'week' | 'month' | 'custom'

const PRESETS = [
  { value: 'today' as const, label: 'dashToday' },
  { value: 'week' as const, label: 'dashWeek' },
  { value: 'month' as const, label: 'dashMonth' },
  { value: 'custom' as const, label: 'dashCustom' },
]

function rangeOf(preset: Preset, from: string, to: string): { from: string; to: string } {
  const today = localDay()
  if (preset === 'today') return { from: today, to: today }
  if (preset === 'week') return { from: startOfWeek(today), to: today }
  if (preset === 'month') return { from: startOfMonth(today), to: today }
  return from <= to ? { from, to } : { from: to, to: from }
}

/** The page. */
export function AnalysisPage({ money, estimate, displayRate }: AnalysisProps) {
  const [preset, setPreset] = useState<Preset>('month')
  const [customFrom, setCustomFrom] = useState(() => addDays(localDay(), -29))
  const [customTo, setCustomTo] = useState(() => localDay())
  const [metric, setMetric] = useState<Metric>('cents')
  const [data, setData] = useState<Analysis | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const range = useMemo(() => rangeOf(preset, customFrom, customTo), [preset, customFrom, customTo])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(undefined)
    void fetchAnalysis(range.from, range.to).then(
      (next) => { if (!cancelled) { setData(next); setLoading(false) } },
      (reason) => {
        if (cancelled) return
        setError(reason instanceof Error ? reason.message : String(reason))
        setLoading(false)
      },
    )
    return () => { cancelled = true }
  }, [range.from, range.to])

  const dayAverage = data === undefined || data.days.length === 0 ? 0 : data.totalCents / data.days.length
  const cache = data?.cache
  const peak = data?.peak
  // A surcharge window ("peak") is the opposite advice from a discount one:
  // showing it under "off-peak discount" would tell the user to shift work
  // into the more expensive hours. Split it by what the rules actually did.
  const peakMode = peak?.mode ?? 'none'
  const surchargeCents = peak?.surchargeCents ?? 0
  const standardCents = Math.max(0, (data?.totalCents ?? 0) - surchargeCents)
  const depth = data?.depth
  const topModels = data?.byModel.slice(0, 6) ?? []
  const topWorkspaces = data?.byWorkspace.slice(0, 5) ?? []

  return (
    <div className="dcAnalysis">
      <div className="dcDashToolbar">
        <RangePills
          value={preset}
          options={PRESETS.map(item => ({ value: item.value, label: t(item.label) }))}
          onChange={setPreset}
        />
        {preset === 'custom'
          ? (
              <div className="dcDashDates">
                <DateField
                  value={customFrom}
                  max={customTo}
                  ariaLabel={t('dashRangeFrom')}
                  onChange={setCustomFrom}
                />
                <span>→</span>
                <DateField
                  value={customTo}
                  min={customFrom}
                  max={localDay()}
                  ariaLabel={t('dashRangeTo')}
                  onChange={setCustomTo}
                />
              </div>
            )
          : null}
        <div className="dcDashSpacer" />
        <RangePills
          value={metric}
          options={[
            { value: 'cents' as const, label: t('dashCost') },
            { value: 'tokens' as const, label: t('dashTokens') },
          ]}
          onChange={setMetric}
        />
      </div>

      {error !== undefined ? <div className="dcDashError" role="alert"><span>{error}</span></div> : null}
      {loading && data === undefined ? <div className="dcDashLoading"><span /><span /><span /></div> : null}

      {data !== undefined
        ? (
            <>
              <div className="dcDashStats">
                <div className="dcDashStat">
                  <span className="dcDashStatLabel">{t('dashTotalSpend')}</span>
                  <span className="dcDashStatValue">
                    {money(data.totalCents)}
                    {estimate(data.totalCents) === undefined
                      ? null
                      : <em className="dcEstimate">{estimate(data.totalCents)}</em>}
                  </span>
                  <span className="dcDashStatHint">{t('dashRecords', { count: data.records })}</span>
                </div>
                <div className="dcDashStat">
                  <span className="dcDashStatLabel">{t('dashTokens')}</span>
                  <span className="dcDashStatValue">{formatTokens(data.totalTokens)}</span>
                  <span className="dcDashStatHint">{t('dashAvgDay', { value: formatTokens(data.totalTokens / Math.max(1, data.days.length)) })}</span>
                </div>
                <div className="dcDashStat">
                  <span className="dcDashStatLabel">{t('dashActiveDays')}</span>
                  <span className="dcDashStatValue">{data.activeDays}</span>
                  <span className="dcDashStatHint">{`${data.days[0]?.key ?? ''} → ${data.days.at(-1)?.key ?? ''}`}</span>
                </div>
                <div className="dcDashStat">
                  <span className="dcDashStatLabel">{t('dashDailyAverage')}</span>
                  <span className="dcDashStatValue">{money(Math.round(dayAverage))}</span>
                  <span className="dcDashStatHint">{data.estimated ? t('dashHasEstimate') : t('dashExact')}</span>
                </div>
              </div>

              <section className="dcDashCard">
                <div className="dcDashCardHead">
                  <div><span className="dcDashOverline">{t('dashTrend')}</span><h3>{t('dashSpendTrend')}</h3></div>
                  <span className="dcDashPeak">{dayShort(data.days[0]?.key ?? '')} → {dayShort(data.days.at(-1)?.key ?? '')}</span>
                </div>
                <AreaChart days={data.days} metric={metric} money={money} formatTokens={formatTokens} height={230} />
              </section>

              <div className="dcDashGrid2">
                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dashCalendar')}</span><h3>{t('dashDailyHeat')}</h3></div>
                  </div>
                  <HeatGrid days={data.days} metric={metric} money={money} formatTokens={formatTokens} />
                </section>

                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dashPeak')}</span><h3>{t('dashPeakSplit')}</h3></div>
                  </div>
                  {peak === undefined ? null : peakMode === 'peak' ? (
                    <>
                      <SplitBar parts={[
                        { label: t('dashSurchargeHours'), value: surchargeCents, tone: 'accent' },
                        { label: t('dashStdHours'), value: standardCents, tone: 'soft' },
                      ]} />
                      <div className="dcDashKV">
                        <div><span>{t('dashSurchargeHours')}</span><strong>{money(surchargeCents)}</strong><em>{formatTokens(peak.surchargeTokens)}</em></div>
                        <div><span>{t('dashStdHours')}</span><strong>{money(standardCents)}</strong><em>{formatTokens(Math.max(0, peak.peakTokens - peak.surchargeTokens))}</em></div>
                      </div>
                      <p className="dcDashHint">{t('dashPeakHintSurcharge')}</p>
                    </>
                  ) : (
                    <>
                      <SplitBar parts={[
                        { label: t('dashPeakHours'), value: peak.peakCents, tone: 'accent' },
                        { label: t('dashOffPeakHours'), value: peak.offPeakCents, tone: 'soft' },
                      ]} />
                      <div className="dcDashKV">
                        <div><span>{t('dashPeakHours')}</span><strong>{money(peak.peakCents)}</strong><em>{formatTokens(peak.peakTokens)}</em></div>
                        <div><span>{t('dashOffPeakHours')}</span><strong>{money(peak.offPeakCents)}</strong><em>{formatTokens(peak.offPeakTokens)}</em></div>
                      </div>
                      <p className="dcDashHint">{t(peakMode === 'mixed' ? 'dashPeakHintMixed' : 'dashPeakHint')}</p>
                    </>
                  )}
                </section>
              </div>

              <div className="dcDashGrid2">
                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dashCache')}</span><h3>{t('dashCacheLedger')}</h3></div>
                    <span className="dcDashMetric">{Math.round((cache?.hitRate ?? 0) * 100)}%</span>
                  </div>
                  <div className="dcDashMeter">
                    <span style={{ width: `${Math.round((cache?.hitRate ?? 0) * 100)}%` }} />
                  </div>
                  <div className="dcDashKV">
                    <div><span>{t('dashCacheRead')}</span><strong>{formatTokens(cache?.readTokens ?? 0)}</strong><em>{money(cache?.readCents ?? 0)}</em></div>
                    <div><span>{t('dashCacheWrite')}</span><strong>{formatTokens(cache?.writeTokens ?? 0)}</strong><em>{money(cache?.writeCents ?? 0)}</em></div>
                    <div><span>{t('dashCacheSaved')}</span><strong>{money(cache?.savedCents ?? 0)}</strong><em>{t('dashCacheSavedHint')}</em></div>
                  </div>
                </section>

                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dashDepth')}</span><h3>{t('dashSubagentShare')}</h3></div>
                  </div>
                  <Donut main={depth?.mainCents ?? 0} sub={depth?.subagentCents ?? 0} />
                  <div className="dcDashKV">
                    <div><span>{t('dashMainAgent')}</span><strong>{money(depth?.mainCents ?? 0)}</strong><em>{formatTokens(depth?.mainTokens ?? 0)}</em></div>
                    <div><span>{t('dashSubagent')}</span><strong>{money(depth?.subagentCents ?? 0)}</strong><em>{formatTokens(depth?.subagentTokens ?? 0)}</em></div>
                  </div>
                </section>
              </div>

              <div className="dcDashGrid2">
                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dimModel')}</span><h3>{t('dashModelRank')}</h3></div>
                  </div>
                  <ol className="dcDashMiniList">
                    {topModels.map((bucket) => {
                      const { model, provider } = splitModelKey(bucket.key)
                      return (
                        <li key={bucket.key}>
                          <span className="dcDashMiniMain">
                            <span>{model}</span>
                            {provider === undefined ? null : <em>{provider}</em>}
                          </span>
                          <span className="dcDashMiniValue">{money(bucket.cents)}</span>
                          <span className="dcDashMiniBar"><span style={{ width: `${Math.max(2, (bucket.cents / Math.max(1, data.totalCents)) * 100)}%` }} /></span>
                          <span className="dcDashMiniPct">{percentText(bucket.cents, data.totalCents)}</span>
                        </li>
                      )
                    })}
                  </ol>
                </section>

                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dimWorkspace')}</span><h3>{t('dashWorkspaceRank')}</h3></div>
                  </div>
                  <ol className="dcDashMiniList">
                    {topWorkspaces.map((bucket) => (
                      <li key={bucket.key} title={bucket.key}>
                        <span className="dcDashMiniMain"><span>{basename(bucket.key) || bucket.key}</span></span>
                        <span className="dcDashMiniValue">{money(bucket.cents)}</span>
                        <span className="dcDashMiniBar"><span style={{ width: `${Math.max(2, (bucket.cents / Math.max(1, data.totalCents)) * 100)}%` }} /></span>
                        <span className="dcDashMiniPct">{percentText(bucket.cents, data.totalCents)}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              </div>

              <div className="dcDashFoot">
                <span>{t('dashRecords', { count: data.records })}</span>
                <span>{data.unpriced > 0 ? t('dashUnpriced', { count: data.unpriced }) : t('dashAllPriced')}</span>
                {isUsableRate(displayRate) ? <span>{t('dashRateActive', { rate: displayRate })}</span> : null}
              </div>
            </>
          )
        : null}
    </div>
  )
}
