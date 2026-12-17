/**
 * The cost dashboard shell: one page frame, six sub-pages.
 *
 * The plugin's native sidebar entry opens this surface. The shell owns the
 * shared data (day / month / all summaries, budgets, meta, the session index)
 * and the page router; each page owns its deeper fetch (analysis range,
 * session ledger, tool ledger, prices). Navigation is a segmented rail with
 * the same motion language as the rest of the plugin.
 */
import { Component, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { BudgetRule } from '../../../budget.ts'
import type { InsightMeta, SessionRow } from '../../../insights.ts'
import type { Summary } from '../../../rollup.ts'
import { fetchBudgets, fetchMeta, fetchSessions, fetchSummary } from '../../api.ts'
import { useDisplayRate, useLocale } from '../../hooks.ts'
import { t } from '../../locale.ts'
import { formatEstimate, formatMoney } from '../format.ts'
import { AnalysisPage } from './AnalysisPage.tsx'
import { BudgetsPage } from './BudgetsPage.tsx'
import { OverviewPage } from './OverviewPage.tsx'
import { PricesPage } from './PricesPage.tsx'
import { SessionsPage } from './SessionsPage.tsx'
import { SettingsPage } from './SettingsPage.tsx'
import { DshcLogo } from '../DshcLogo.tsx'
import { ToolsPage } from './ToolsPage.tsx'
import { PAGE_IDS } from './util.ts'
import type { PageId } from './util.ts'
import './dashboard.css'

/** A client-side bridge to the host session list's retained main session. */
export interface CurrentSessionSource {
  get(): string | undefined
  subscribe(listener: () => void): () => void
}

export interface BaseData {
  day: Summary
  month: Summary
  all: Summary
  budgets: BudgetRule[]
  budgetsUnavailable: boolean
  meta: InsightMeta | undefined
  sessions: SessionRow[]
  sessionsUnavailable: boolean
}

export interface DashboardProps {
  displayRate?: number
  elevated?: boolean
  onClose?: () => void
  currentSession?: CurrentSessionSource | undefined
}

/** Spend refresh cadence while the dashboard is visible. */
const DASH_REFRESH_MS = 30_000

const noSubscribe = (): (() => void) => () => {}
const noSession = (): string | undefined => undefined

const PAGE_LABEL: Readonly<Record<PageId, string>> = {
  overview: 'dashOverview',
  analysis: 'dashAnalysis',
  sessions: 'dashSessions',
  tools: 'dashTools',
  budget: 'dashBudget',
  prices: 'dashPrices',
  settings: 'dashSettings',
}

function PageIcon({ name }: { name: PageId }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (name) {
    case 'overview':
      return <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><rect x="2.5" y="2.5" width="5" height="5" rx="1.4" {...common} /><rect x="10.5" y="2.5" width="5" height="5" rx="1.4" {...common} /><rect x="2.5" y="10.5" width="5" height="5" rx="1.4" {...common} /><rect x="10.5" y="10.5" width="5" height="5" rx="1.4" {...common} /></svg>
    case 'analysis':
      return <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M2.5 13.5 6 9.5l3 2.2L15.5 4" {...common} /><path d="M2.5 15.5h13" {...common} /></svg>
    case 'sessions':
      return <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M3 5.5h12M3 9h12M3 12.5h8" {...common} /></svg>
    case 'tools':
      return <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M11.2 3.2a4 4 0 0 0-4.9 5.1L3.1 11.5a1.8 1.8 0 1 0 2.5 2.5l3.2-3.2a4 4 0 0 0 5.1-4.9l-2.4 2.4-2.7-2.7 2.4-2.4Z" {...common} /></svg>
    case 'budget':
      return <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M3 12.8a6.2 6.2 0 1 1 12 0" {...common} /><path d="M9 9.5 11.6 7" {...common} /><circle cx="9" cy="10" r="1.1" {...common} /></svg>
    case 'prices':
      return <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M3 3h5.2L15 9.8a1.4 1.4 0 0 1 0 2L11.8 15a1.4 1.4 0 0 1-2 0L3 8.2V3Z" {...common} /><circle cx="6" cy="6" r="1" {...common} /></svg>
    case 'settings':
      // A gear: eight teeth on a ring with a bore. The previous mark was a
      // sun (radial spokes), which read as "brightness", not "settings".
      return <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"><path d="M7.5 2.4h3l.4 1.7c.5.2 1 .5 1.4.8l1.6-.6 1.5 2.6-1.3 1.2c.1.6.1 1.2 0 1.8l1.3 1.2-1.5 2.6-1.6-.6c-.4.3-.9.6-1.4.8l-.4 1.7h-3l-.4-1.7c-.5-.2-1-.5-1.4-.8l-1.6.6-1.5-2.6 1.3-1.2a6 6 0 0 1 0-1.8L3.1 6.9l1.5-2.6 1.6.6c.4-.3.9-.6 1.4-.8z" {...common} /><circle cx="9" cy="9" r="2.1" {...common} /></svg>
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Turn a transport failure into something a person can act on.
 *
 * A 400 with no body is the host's own fallback for a route handler that does
 * not exist. The panel UI arrives with the browser bundle, so it can render
 * while the host half is absent — a plugin removed from the profile's
 * `dependencies`, or a host that has not finished starting. The raw text
 * ("request failed with 400") names neither cause nor fix.
 */
function dashboardErrorText(error: unknown): string {
  const status = (error as { status?: unknown } | null)?.status
  if (status === 400 || status === 404) return t('hostHalfMissing')
  return errorText(error)
}

interface PageBoundaryState {
  message: string | undefined
}

/**
 * Keeps a page's render error from unmounting the whole dashboard. Pages
 * render data that can come from user-edited files (price rules), so a
 * malformed value must degrade to an inline alert that still lets the user
 * switch tabs; retry remounts the page, which re-runs its own fetch.
 */
class PageBoundary extends Component<{ children: ReactNode }, PageBoundaryState> {
  override state: PageBoundaryState = { message: undefined }

  static getDerivedStateFromError(error: unknown): PageBoundaryState {
    return { message: errorText(error) }
  }

  override render(): ReactNode {
    if (this.state.message !== undefined) {
      return (
        <div className="dcDashError" role="alert">
          <span>{t('dashPageFailed')}: {this.state.message}</span>
          <button type="button" className="dcDashBtn" onClick={() => { this.setState({ message: undefined }) }}>{t('retry')}</button>
        </div>
      )
    }
    return this.props.children
  }
}

/**
 * The dashboard surface.
 * @param props - display-rate override, overlay state and the current-session bridge.
 */
export function Dashboard({ displayRate: displayRateProp, elevated = false, onClose, currentSession }: DashboardProps) {
  useLocale()
  const displayRate = useDisplayRate(displayRateProp)
  const [page, setPage] = useState<PageId>('overview')
  const [query, setQuery] = useState('')
  const [base, setBase] = useState<BaseData | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [sessionFocus, setSessionFocus] = useState<string | undefined>(undefined)
  const [toolFocus, setToolFocus] = useState<string | undefined>(undefined)
  const sessionId = useSyncExternalStore(
    currentSession?.subscribe ?? noSubscribe,
    currentSession?.get ?? noSession,
    currentSession?.get ?? noSession,
  )

  useEffect(() => {
    let cancelled = false
    setError(undefined)

    // The first paint needs everything. Later ticks refresh only the spend
    // data: budgets and meta change when the user edits them (which already
    // reloads), while day/month/all and the session index move on their own.
    // Without this poll the hero and the sessions table, already mounted,
    // stayed at their mount-time numbers until the panel was closed.
    const loadCore = (initial: boolean): void => {
      const requests = initial
        ? Promise.allSettled([
            fetchSummary('day'),
            fetchSummary('month'),
            fetchSummary('all'),
            fetchBudgets(),
            fetchMeta(),
            fetchSessions(),
          ] as const)
        : undefined
      if (requests === undefined) {
        void Promise.allSettled([
          fetchSummary('day'),
          fetchSummary('month'),
          fetchSummary('all'),
          fetchSessions(),
        ]).then(([day, month, all, sessions]) => {
          if (cancelled) return
          if (day.status === 'rejected' || month.status === 'rejected' || all.status === 'rejected') return
          const sessionRows = sessions.status === 'fulfilled' && Array.isArray(sessions.value) ? sessions.value : []
          setBase(previous => previous === undefined
            ? previous
            : {
                ...previous,
                day: day.value,
                month: month.value,
                all: all.value,
                sessions: sessionRows,
                sessionsUnavailable: sessions.status === 'rejected',
              })
        })
        return
      }
      void requests.then(([day, month, all, budgets, meta, sessions]) => {
        if (cancelled) return
        if (day.status === 'rejected') { setError(dashboardErrorText(day.reason)); return }
        if (month.status === 'rejected') { setError(dashboardErrorText(month.reason)); return }
        if (all.status === 'rejected') { setError(dashboardErrorText(all.reason)); return }
        // Every payload is checked, not just the promise: an older host (or a
        // test double) can answer 200 with a shape this page does not expect,
        // and a missing array must degrade to an empty list, never crash.
        const sessionRows = sessions.status === 'fulfilled' && Array.isArray(sessions.value) ? sessions.value : []
        const budgetRows = budgets.status === 'fulfilled' && Array.isArray(budgets.value) ? budgets.value : []
        setBase({
          day: day.value,
          month: month.value,
          all: all.value,
          budgets: budgetRows,
          budgetsUnavailable: budgets.status === 'rejected',
          meta: meta.status === 'fulfilled' && meta.value !== null && typeof meta.value === 'object' ? meta.value as InsightMeta : undefined,
          sessions: sessionRows,
          sessionsUnavailable: sessions.status === 'rejected',
        })
      })
    }

    loadCore(true)
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') loadCore(false)
    }, DASH_REFRESH_MS)
    // A dashboard left in a hidden tab should catch up as soon as it is shown
    // rather than waiting out the rest of the interval.
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') loadCore(false)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [attempt])

  const money = useMemo(() => {
    const currency = base?.month.currency ?? 'USD'
    return (cents: number): string => formatMoney(cents, currency)
  }, [base?.month.currency])

  // The CNY reference shown beside the primary figure. It is deliberately a
  // separate function: money stays the ledger's currency, this is an estimate.
  const estimate = useMemo(() => {
    const currency = base?.month.currency ?? 'USD'
    return (cents: number): string | undefined => formatEstimate(cents, currency, displayRate)
  }, [base?.month.currency, displayRate])

  const currentSessionRow = useMemo(() => {
    if (base === undefined || !Array.isArray(base.sessions)) return undefined
    if (sessionId !== undefined) {
      const found = base.sessions.find(row => row.id === sessionId)
      if (found !== undefined) return found
    }
    // The bridge is unavailable (or the session list lost the retained id):
    // fall back to the most recently active session so the card is useful
    // instead of permanently showing a dash.
    return [...base.sessions].sort((left, right) => right.lastAt - left.lastAt)[0]
  }, [base, sessionId])

  const navigate = useCallback((next: PageId) => {
    setPage(next)
    setQuery('')
  }, [])

  const openSession = useCallback((id: string) => {
    setSessionFocus(id)
    setPage('sessions')
  }, [])
  const openTool = useCallback((tool: string) => {
    setToolFocus(tool)
    setPage('tools')
  }, [])

  const searchable = page === 'overview' || page === 'sessions' || page === 'tools' || page === 'prices'

  const currentPage = (() => {
    if (base === undefined) return null
    switch (page) {
      case 'overview':
        return (
          <OverviewPage
            base={base}
            money={money}
            estimate={estimate}
            displayRate={displayRate}
            currentSession={currentSessionRow}
            query={query}
            onNavigate={navigate}
            onOpenTool={openTool}
          />
        )
      case 'analysis':
        return <AnalysisPage money={money} estimate={estimate} displayRate={displayRate} />
      case 'sessions':
        return (
          <SessionsPage
            money={money}
            sessions={base.sessions}
            sessionsUnavailable={base.sessionsUnavailable}
            currentSessionId={sessionId}
            query={query}
            focusId={sessionFocus}
            onFocusConsumed={() => { setSessionFocus(undefined) }}
            onOpenTool={openTool}
          />
        )
      case 'tools':
        return (
          <ToolsPage
            money={money}
            query={query}
            focusName={toolFocus}
            onFocusConsumed={() => { setToolFocus(undefined) }}
            onOpenSession={openSession}
          />
        )
      case 'budget':
        return (
          <BudgetsPage
            money={money}
            estimate={estimate}
            budgets={base.budgets}
            budgetsUnavailable={base.budgetsUnavailable}
            day={base.day}
            month={base.month}
            sessions={base.sessions}
            onReload={() => { setAttempt(value => value + 1) }}
          />
        )
      case 'prices':
        return (
          <PricesPage
            money={money}
            meta={base.meta}
            displayRate={displayRate}
            query={query}
            onReload={() => { setAttempt(value => value + 1) }}
          />
        )
      case 'settings':
        return <SettingsPage />
    }
  })()

  return (
    <div className="dcDash" data-page={page}>
      <header className="dcDashHead">
        <div className="dcDashHeadTop">
          {/* The product lockup: mark + wordmark, then the page's own subtitle. */}
          <div className="dcDashBrand">
            <span className="dcDashBrandMark" aria-hidden="true"><DshcLogo size={26} /></span>
            <div className="dcDashTitleWrap">
              <h2 className="dcDashTitle">{t('productName')}</h2>
              <span className="dcDashSub">{t('dashSubtitle')}</span>
            </div>
          </div>
          <div className="dcDashHeadActions">
            {base?.month.estimated === true ? <span className="dc-badge">{t('estimated')}</span> : null}
            {elevated
              ? (
                  <button type="button" className="dc-close" aria-label={t('closePanel')} onClick={() => { onClose?.() }}>×</button>
                )
              : null}
          </div>
        </div>

        <div className="dcDashNavRow">
          <nav className="dcDashNav" role="tablist" aria-label={t('dashNavAria')}>
            {PAGE_IDS.map(id => (
              <button
                key={id}
                type="button"
                role="tab"
                className="dcDashNavBtn"
                data-active={id === page ? 'true' : undefined}
                aria-selected={id === page}
                onClick={() => { navigate(id) }}
              >
                <PageIcon name={id} />
                <span>{t(PAGE_LABEL[id])}</span>
              </button>
            ))}
          </nav>
          {searchable
            ? (
                <label className="dcDashSearch">
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="m10.4 10.4 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                  <input
                    type="search"
                    value={query}
                    placeholder={t('dashSearch')}
                    aria-label={t('dashSearch')}
                    onChange={(event) => { setQuery(event.target.value) }}
                  />
                  {query === '' ? null : <button type="button" onClick={() => { setQuery('') }} aria-label={t('clearSearch')}>×</button>}
                </label>
              )
            : null}
        </div>
      </header>

      <div className="dcDashBody">
        {error !== undefined
          ? (
              <div className="dcDashError" role="alert">
                <span>{error}</span>
                <button type="button" className="dcDashBtn" onClick={() => { setAttempt(value => value + 1) }}>{t('retry')}</button>
              </div>
            )
          : null}
        {error === undefined && base === undefined ? <div className="dcDashLoading"><span /><span /><span /></div> : null}
        {error === undefined && base !== undefined
          ? <div className="dcDashPage" key={page}><PageBoundary>{currentPage}</PageBoundary></div>
          : null}
      </div>
    </div>
  )
}
