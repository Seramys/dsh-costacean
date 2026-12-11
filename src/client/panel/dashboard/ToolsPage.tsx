/** Tools: the attribution ranking and one tool's daily/call ledger. */
import { useEffect, useMemo, useState } from 'react'
import type { ToolDetail, ToolRow } from '../../../insights.ts'
import { fetchTool, fetchTools } from '../../api.ts'
import { t } from '../../locale.ts'
import { formatTokens } from '../format.ts'
import { AreaChart } from './charts.tsx'
import { percentText, shortId, timeText } from './util.ts'

interface ToolsProps {
  money: (cents: number) => string
  query: string
  focusName: string | undefined
  onFocusConsumed: () => void
  onOpenSession: (id: string) => void
}

/** The page. */
export function ToolsPage({ money, query, focusName, onFocusConsumed, onOpenSession }: ToolsProps) {
  const [tools, setTools] = useState<ToolRow[] | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [selected, setSelected] = useState<string | undefined>(undefined)
  const [detail, setDetail] = useState<ToolDetail | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [sort, setSort] = useState<'cost' | 'calls'>('cost')

  useEffect(() => {
    let cancelled = false
    void fetchTools().then(
      (rows) => { if (!cancelled) setTools(rows) },
      (reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason)) },
    )
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (focusName === undefined) return
    setSelected(focusName)
    onFocusConsumed()
  }, [focusName, onFocusConsumed])

  useEffect(() => {
    if (selected === undefined) { setDetail(undefined); return undefined }
    let cancelled = false
    setLoading(true)
    setError(undefined)
    void fetchTool(selected).then(
      (next) => { if (!cancelled) { setDetail(next); setLoading(false) } },
      (reason) => {
        if (cancelled) return
        setError(reason instanceof Error ? reason.message : String(reason))
        setLoading(false)
      },
    )
    return () => { cancelled = true }
  }, [selected])

  const totalCents = useMemo(() => (tools ?? []).reduce((sum, tool) => sum + tool.cents, 0), [tools])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const rows = (tools ?? []).filter(tool => needle === '' || tool.tool.toLowerCase().includes(needle))
    return [...rows].sort((left, right) => (sort === 'cost'
      ? right.cents - left.cents
      : right.calls - left.calls))
  }, [tools, query, sort])

  if (selected !== undefined) {
    return (
      <div className="dcToolsDetail">
        <div className="dcDashToolbar">
          <button type="button" className="dcDashBack" onClick={() => { setSelected(undefined); setError(undefined) }}>← {t('dashBack')}</button>
          <div className="dcDashSpacer" />
          <span className="dcDashFootMeta">{selected}</span>
        </div>
        {error !== undefined ? <div className="dcDashError" role="alert"><span>{error}</span></div> : null}
        {loading && detail === undefined ? <div className="dcDashLoading"><span /><span /><span /></div> : null}
        {detail !== undefined
          ? (
              <>
                <div className="dcSessionHero">
                  <div>
                    <span className="dcDashOverline">{t('dashToolDetail')}</span>
                    <h3 className="dcSessionTitle">{detail.tool.tool}</h3>
                    <p className="dcSessionSub">{t('dashToolAttribution')}</p>
                  </div>
                  <div className="dcSessionHeroStats">
                    <div><span>{t('dashSpend')}</span><strong>{money(detail.tool.cents)}</strong></div>
                    <div><span>{t('dashCalls')}</span><strong>{detail.tool.calls}</strong></div>
                    <div><span>{t('dashAvgTokens')}</span><strong>{formatTokens(detail.tool.avgTokens)}</strong></div>
                  </div>
                </div>
                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dashTrend')}</span><h3>{t('dashToolDaily')}</h3></div>
                    <span className="dcDashPeak">{t('dashResultChars', { chars: formatTokens(detail.tool.resultChars) })}</span>
                  </div>
                  <AreaChart
                    days={detail.daily.length === 0 ? [{ key: detail.calls[0]?.day ?? '', cents: 0, tokens: 0 }] : detail.daily}
                    metric="cents"
                    money={money}
                    formatTokens={formatTokens}
                    height={190}
                  />
                </section>
                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dashCalls')}</span><h3>{t('dashCallLedger')}</h3></div>
                  </div>
                  {detail.calls.length === 0
                    ? <p className="dc-dashEmpty">{t('dashNoCalls')}</p>
                    : (
                        <div className="dcTableWrap">
                          <table className="dcTable">
                            <thead>
                              <tr>
                                <th>{t('dashTime')}</th>
                                <th>{t('dashSession')}</th>
                                <th>{t('dashTurnStep')}</th>
                                <th>{t('dimModel')}</th>
                                <th className="dcNum">{t('dashContributed')}</th>
                                <th className="dcNum">{t('dashSpend')}</th>
                                <th className="dcNum">{t('dashResultCharsShort')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detail.calls.map((call, index) => (
                                <tr key={`${call.sessionId}-${call.turn}-${call.step}-${index}`}>
                                  <td className="dcMuted">{timeText(call.startedAt)}</td>
                                  <td>
                                    <button type="button" className="dcDashLink" onClick={() => { onOpenSession(call.sessionId) }}>
                                      {shortId(call.sessionId, 14)}
                                    </button>
                                  </td>
                                  <td className="dcMono">T{call.turn}·S{call.step}</td>
                                  <td>{call.model}</td>
                                  <td className="dcNum">{formatTokens(call.tokens)}</td>
                                  <td className="dcNum dcStrong">{money(call.cents)}</td>
                                  <td className="dcNum">{formatTokens(call.resultChars)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                </section>
              </>
            )
          : null}
      </div>
    )
  }

  const totalCalls = filtered.reduce((sum, tool) => sum + tool.calls, 0)
  const top = filtered[0]
  return (
    <div className="dcTools">
      <div className="dcDashToolbar">
        <div className="dcRangePills" role="group">
          {(['cost', 'calls'] as const).map(option => (
            <button
              key={option}
              type="button"
              data-active={option === sort ? 'true' : undefined}
              aria-pressed={option === sort}
              onClick={() => { setSort(option) }}
            >
              {option === 'cost' ? t('dashSortCost') : t('dashSortCalls')}
            </button>
          ))}
        </div>
        <div className="dcDashSpacer" />
        <span className="dcDashFootMeta">{t('dashToolsCount', { count: filtered.length })} · {money(totalCents)}</span>
      </div>
      {error !== undefined ? <div className="dcDashError" role="alert"><span>{error}</span></div> : null}
      {tools === undefined && error === undefined ? <div className="dcDashLoading"><span /><span /><span /></div> : null}

      {filtered.length > 0
        ? (
            <>
              <div className="dcDashStats">
                <div className="dcDashStat">
                  <span className="dcDashStatLabel">{t('dashToolSpend')}</span>
                  <span className="dcDashStatValue">{money(totalCents)}</span>
                  <span className="dcDashStatHint">{t('dashToolsCount', { count: filtered.length })}</span>
                </div>
                <div className="dcDashStat">
                  <span className="dcDashStatLabel">{t('dashTopTool')}</span>
                  <span className="dcDashStatValue">{top?.tool ?? '—'}</span>
                  <span className="dcDashStatHint">{top === undefined ? '' : `${money(top.cents)} · ${percentText(top.cents, totalCents)}`}</span>
                </div>
                <div className="dcDashStat">
                  <span className="dcDashStatLabel">{t('dashCalls')}</span>
                  <span className="dcDashStatValue">{totalCalls}</span>
                  <span className="dcDashStatHint">{t('dashAvgPerCall', { value: money(Math.round(totalCents / Math.max(1, totalCalls))) })}</span>
                </div>
                <div className="dcDashStat">
                  <span className="dcDashStatLabel">{t('dashAvgResult')}</span>
                  <span className="dcDashStatValue">{formatTokens(Math.round(filtered.reduce((sum, tool) => sum + tool.avgResult, 0) / Math.max(1, filtered.length)))}</span>
                  <span className="dcDashStatHint">{t('dashResultCharsShort')}</span>
                </div>
              </div>

              <div className="dcToolGrid">
                {filtered.map(tool => {
                  const share = tool.cents / Math.max(1, totalCents)
                  return (
                    <button
                      key={tool.tool}
                      type="button"
                      className="dcToolCard"
                      onClick={() => { setSelected(tool.tool) }}
                    >
                      <span className="dcToolCardTop">
                        <span className="dcToolName"><i className="dcToolDot" />{tool.tool}</span>
                        <span className="dcToolCardCost">{money(tool.cents)}</span>
                      </span>
                      <span className="dcToolCardBar" aria-hidden="true">
                        <span style={{ width: `${Math.max(2, share * 100)}%` }} />
                      </span>
                      <span className="dcToolCardMeta">
                        <span>{percentText(tool.cents, totalCents)}</span>
                        <span>{t('dashCalls')} {tool.calls}</span>
                        <span>{formatTokens(tool.avgTokens)}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )
        : tools !== undefined
          ? <p className="dc-dashEmpty">{t('dashNoTools')}</p>
          : null}
    </div>
  )
}
