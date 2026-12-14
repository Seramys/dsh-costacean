/** Sessions: the spend ledger list and one session's step/tool detail. */
import { useEffect, useMemo, useState } from 'react'
import type { SessionDetail, SessionRow } from '../../../insights.ts'
import { fetchSession } from '../../api.ts'
import { t } from '../../locale.ts'
import { formatTokens } from '../format.ts'
import { SplitBar } from './charts.tsx'
import { basename, percentText, shortId, timeText } from './util.ts'

interface SessionsProps {
  money: (cents: number) => string
  sessions: SessionRow[]
  sessionsUnavailable: boolean
  currentSessionId: string | undefined
  query: string
  focusId: string | undefined
  onFocusConsumed: () => void
  onOpenTool: (tool: string) => void
}

type Sort = 'cost' | 'time' | 'steps'

/** The page. */
export function SessionsPage({
  money,
  sessions,
  sessionsUnavailable,
  currentSessionId,
  query,
  focusId,
  onFocusConsumed,
  onOpenTool,
}: SessionsProps) {
  const [selected, setSelected] = useState<string | undefined>(undefined)
  const [sort, setSort] = useState<Sort>('cost')
  const [detail, setDetail] = useState<SessionDetail | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (focusId === undefined) return
    setSelected(focusId)
    onFocusConsumed()
  }, [focusId, onFocusConsumed])

  useEffect(() => {
    if (selected === undefined) { setDetail(undefined); return undefined }
    let cancelled = false
    setLoading(true)
    setError(undefined)
    void fetchSession(selected).then(
      (next) => { if (!cancelled) { setDetail(next); setLoading(false) } },
      (reason) => {
        if (cancelled) return
        setError(reason instanceof Error ? reason.message : String(reason))
        setLoading(false)
      },
    )
    return () => { cancelled = true }
  }, [selected])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const rows = needle === ''
      ? sessions
      : sessions.filter(row =>
        row.id.toLowerCase().includes(needle)
        || row.cwd.toLowerCase().includes(needle)
        || (row.preset ?? '').toLowerCase().includes(needle)
        || row.models.some(model => model.toLowerCase().includes(needle)))
    const sorted = [...rows]
    if (sort === 'cost') sorted.sort((left, right) => right.cents - left.cents)
    if (sort === 'time') sorted.sort((left, right) => right.lastAt - left.lastAt)
    if (sort === 'steps') sorted.sort((left, right) => right.steps - left.steps)
    return sorted
  }, [sessions, query, sort])

  const totalCents = filtered.reduce((sum, row) => sum + row.cents, 0)

  if (selected !== undefined) {
    return (
      <div className="dcSessionsDetail">
        <div className="dcDashToolbar">
          <button type="button" className="dcDashBack" onClick={() => { setSelected(undefined); setError(undefined) }}>
            ← {t('dashBack')}
          </button>
          <div className="dcDashSpacer" />
          <span className="dcDashFootMeta">{shortId(selected, 22)}</span>
        </div>
        {error !== undefined ? <div className="dcDashError" role="alert"><span>{error}</span></div> : null}
        {loading && detail === undefined ? <div className="dcDashLoading"><span /><span /><span /></div> : null}
        {detail !== undefined
          ? (
              <>
                {detail.session.partial ? <p className="dcDashNotice" data-tone="warn">{t('dashPartialSession')}</p> : null}
                <div className="dcSessionHero">
                  <div>
                    <span className="dcDashOverline">{t('dashSessionDetail')}</span>
                    <h3 className="dcSessionTitle" title={detail.session.cwd}>{detail.session.cwd === '' ? detail.session.id : basename(detail.session.cwd)}</h3>
                    <p className="dcSessionSub">
                      {detail.session.preset === undefined ? t('dashNoPreset') : detail.session.preset}
                      {' · '}
                      {timeText(detail.session.startedAt)} → {timeText(detail.session.lastAt)}
                    </p>
                  </div>
                  <div className="dcSessionHeroStats">
                    <div><span>{t('dashSpend')}</span><strong>{money(detail.session.cents)}</strong></div>
                    <div><span>Tokens</span><strong>{formatTokens(detail.session.tokens)}</strong></div>
                    <div><span>{t('dashSteps')}</span><strong>{detail.session.steps}</strong></div>
                  </div>
                </div>

                <div className="dcDashGrid2">
                  <section className="dcDashCard">
                    <div className="dcDashCardHead"><div><span className="dcDashOverline">{t('dashSource')}</span><h3>{t('dashSessionSources')}</h3></div></div>
                    <SplitBar parts={detail.sources.map(bucket => ({
                      label: bucket.key === 'compaction' ? t('dashCompaction') : t('dashMessages'),
                      value: bucket.cents,
                      tone: bucket.key === 'compaction' ? 'warn' : 'accent',
                    }))} />
                  </section>
                  <section className="dcDashCard">
                    <div className="dcDashCardHead"><div><span className="dcDashOverline">{t('dimTool')}</span><h3>{t('dashSessionTools')}</h3></div></div>
                    {detail.tools.length === 0 ? <p className="dc-dashEmpty">{t('dashNoTools')}</p> : (
                      <ol className="dcDashMiniList">
                        {detail.tools.slice(0, 8).map(bucket => (
                          <li key={bucket.key}>
                            <button type="button" className="dcDashMiniBtn" onClick={() => { onOpenTool(bucket.key) }}>
                              <span className="dcDashMiniMain"><span>{bucket.key}</span></span>
                              <span className="dcDashMiniValue">{money(bucket.cents)}</span>
                              <span className="dcDashMiniBar"><span style={{ width: `${Math.max(2, (bucket.cents / Math.max(1, detail.session.cents)) * 100)}%` }} /></span>
                              <span className="dcDashMiniPct">{percentText(bucket.cents, detail.session.cents)}</span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                </div>

                <section className="dcDashCard">
                  <div className="dcDashCardHead">
                    <div><span className="dcDashOverline">{t('dashSteps')}</span><h3>{t('dashStepLedger')}</h3></div>
                    <span className="dcDashPeak">{detail.session.models.join(' · ')}</span>
                  </div>
                  <div className="dcTableWrap">
                    <table className="dcTable">
                      <thead>
                        <tr>
                          <th>{t('dashTurnStep')}</th>
                          <th>{t('dashTime')}</th>
                          <th>{t('dimModel')}</th>
                          <th>{t('dimSource')}</th>
                          <th className="dcNum">{t('dashColIn')}</th>
                          <th className="dcNum">{t('dashColOut')}</th>
                          <th className="dcNum">{t('dashColCache')}</th>
                          <th className="dcNum">{t('dashSpend')}</th>
                          <th>{t('dimTool')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.steps.map(step => (
                          <tr key={`${step.turn}-${step.step}-${step.startedAt}`}>
                            <td className="dcMono">T{step.turn}·S{step.step}</td>
                            <td className="dcMuted">{timeText(step.startedAt)}</td>
                            <td>{step.model}</td>
                            <td>{step.source === 'compaction' ? t('dashCompaction') : t('dashMessages')}</td>
                            <td className="dcNum">{formatTokens(step.tokens.input)}</td>
                            <td className="dcNum">{formatTokens(step.tokens.output)}</td>
                            <td className="dcNum">{formatTokens(step.tokens.cacheRead)}/{formatTokens(step.tokens.cacheWrite)}</td>
                            <td className="dcNum dcStrong">
                              <span title={step.historical ? t('dashHistorical') : undefined}>
                                {money(step.cents)}{step.estimated ? ' *' : ''}
                              </span>
                              {/* A long-context step bills at a higher tier; say so
                                * here, or the figure looks like a pricing error. */}
                              {step.tierSize === undefined
                                ? null
                                : <span className="dcChip" data-tone="accent">{t('dashTier', { size: formatTokens(step.tierSize) })}</span>}
                            </td>
                            <td>
                              <span className="dcChips">
                                {step.toolCalls.length === 0 ? <em className="dcMuted">—</em> : step.toolCalls.map(tool => <span key={tool} className="dcChip">{tool}</span>)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )
          : null}
      </div>
    )
  }

  return (
    <div className="dcSessions">
      <div className="dcDashToolbar">
        <RangePillsSort value={sort} onChange={setSort} />
        <div className="dcDashSpacer" />
        <span className="dcDashFootMeta">{t('dashSessionsCount', { count: filtered.length })} · {money(totalCents)}</span>
      </div>
      {sessionsUnavailable ? <p className="dcDashNotice" data-tone="warn">{t('dashSessionsUnavailable')}</p> : null}
      {filtered.length === 0
        ? <p className="dc-dashEmpty">{t('dashNoSessions')}</p>
        : (
            <div className="dcDashCard dcSessionsCard">
              <div className="dcTableWrap">
                <table className="dcTable dcSessionTable">
                  <thead>
                    <tr>
                      <th>{t('dashSession')}</th>
                      <th>{t('dimModel')}</th>
                      <th className="dcNum">{t('dashSteps')}</th>
                      <th className="dcNum">{t('dashTokens')}</th>
                      <th className="dcNum">{t('dashSpend')}</th>
                      <th>{t('dashLastActive')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(row => (
                      <tr
                        key={row.id}
                        className="dcRowBtn"
                        data-current={row.id === currentSessionId ? 'true' : undefined}
                        onClick={() => { setSelected(row.id) }}
                      >
                        <td>
                          <span className="dcSessionName">
                            {row.id === currentSessionId ? <i className="dcDot" aria-label={t('dashCurrent')} /> : null}
                            <span title={row.cwd}>{row.cwd === '' ? shortId(row.id, 18) : basename(row.cwd)}</span>
                            {row.depth > 0 ? <span className="dcChip" data-tone="sub">{t('dashSubagent')}</span> : null}
                            {row.partial ? <span className="dcChip" data-tone="warn">{t('dashPartial')}</span> : null}
                            {row.estimated ? <span className="dcChip" data-tone="warn">{t('estimated')}</span> : null}
                          </span>
                          <span className="dcSessionId">{shortId(row.id, 14)}{row.preset === undefined ? '' : ` · ${row.preset}`}</span>
                        </td>
                        <td className="dcMuted">{row.models.join(', ')}</td>
                        <td className="dcNum">{row.steps}</td>
                        <td className="dcNum">{formatTokens(row.tokens)}</td>
                        <td className="dcNum dcStrong">{money(row.cents)}</td>
                        <td className="dcMuted">{timeText(row.lastAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
    </div>
  )
}

function RangePillsSort({ value, onChange }: { value: Sort; onChange: (next: Sort) => void }) {
  const options: ReadonlyArray<{ value: Sort; label: string }> = [
    { value: 'cost', label: t('dashSortCost') },
    { value: 'time', label: t('dashSortTime') },
    { value: 'steps', label: t('dashSortSteps') },
  ]
  return (
    <div className="dcRangePills" role="group">
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          data-active={option.value === value ? 'true' : undefined}
          aria-pressed={option.value === value}
          onClick={() => { onChange(option.value) }}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
