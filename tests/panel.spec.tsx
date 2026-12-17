// @vitest-environment jsdom
import { act } from 'react'
import type { ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import type { Analysis, InsightMeta, SessionRow } from '../src/insights.ts'
import type { BudgetRule } from '../src/budget.ts'
import { CostPanel } from '../src/client/panel/CostPanel.tsx'
import { setLocale } from '../src/client/locale.ts'
import { setDisplayRate } from '../src/client/prefs.ts'
import type { Summary } from '../src/rollup.ts'

const EMPTY = (): Summary => ({
  totalCents: 0,
  currency: 'USD',
  byWorkspace: [],
  byPreset: [],
  byModel: [],
  byTool: [],
  bySource: [],
  byDay: [],
  unpriced: 0,
  estimated: false,
})

function summary(overrides: Partial<Summary> = {}): Summary {
  return {
    ...EMPTY(),
    totalCents: 123,
    byWorkspace: [{ key: '/home/me/project', cents: 123, tokens: 1_000 }],
    byModel: [{ key: 'deepseek-official\u0000deepseek-v4-flash', cents: 123, tokens: 1_000 }],
    byDay: [{ key: '2026-12-09', cents: 123, tokens: 1_000 }],
    ...overrides,
  }
}

const META: InsightMeta = {
  currency: 'USD', timezone: 'UTC', maxRecordsPerSession: 20_000, recordCount: 0,
  sessionCount: 0, toolCount: 0, unpricedRecords: 0, estimatedRecords: 0,
  unpricedRoutes: [],
  catalogRecords: 0,
}

const SESSION: SessionRow = {
  id: 'sess-1', cwd: '/home/me/project', preset: 'standard', models: ['deepseek-v4-flash'],
  cents: 123, dayCents: 23, monthCents: 123, dayTokens: 200, monthTokens: 1_000, tokens: 1_000,
  steps: 2, startedAt: Date.now() - 60_000, lastAt: Date.now(),
  estimated: false, unpriced: 0, depth: 0, partial: false,
}

const ANALYSIS: Analysis = {
  from: '2026-12-01', to: '2026-12-09',
  days: [{ key: '2026-12-01', cents: 10, tokens: 100 }, { key: '2026-12-02', cents: 20, tokens: 200 }],
  hours: Array.from({ length: 24 }, (_unused, hour) => ({ key: String(hour).padStart(2, '0'), cents: 0, tokens: 0 })),
  byModel: [], byWorkspace: [], bySource: [],
  totalCents: 30, totalTokens: 300, activeDays: 2, records: 2, unpriced: 0, estimated: false,
  cache: { readTokens: 0, writeTokens: 0, readCents: 0, writeCents: 0, savedCents: 0, hitRate: 0 },
  peak: { peakCents: 30, offPeakCents: 0, peakTokens: 300, offPeakTokens: 0, mode: 'none', surchargeCents: 0, surchargeTokens: 0 },
  depth: { mainCents: 30, subagentCents: 0, mainTokens: 300, subagentTokens: 0 },
}

function stubFetch(day: Summary, month: Summary, budgets: BudgetRule[] = [], sessions: SessionRow[] = []): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (urlInput: string) => {
    const url = String(urlInput)
    let body: unknown
    if (url.includes('/sessions/')) {
      body = { session: SESSION, steps: [], tools: [], sources: [] }
    } else if (url.includes('/sessions')) {
      body = sessions
    } else if (url.includes('/analysis')) {
      body = ANALYSIS
    } else if (url.includes('/meta')) {
      body = META
    } else if (url.includes('/prices')) {
      body = []
    } else if (url.includes('/tools/')) {
      body = { tool: { tool: 'grep', cents: 0, tokens: 0, calls: 0, shares: 0, resultChars: 0, avgTokens: 0, avgResult: 0 }, daily: [], calls: [] }
    } else if (url.includes('/tools')) {
      body = []
    } else if (url.includes('/budgets')) {
      body = budgets
    } else if (url.includes('/summary')) {
      body = url.includes('period=day') ? day : month
    } else {
      body = {}
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function mount(ui: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(ui) })
  return {
    container,
    async flush() {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    },
    unmount() {
      act(() => { root.unmount() })
      container.remove()
    },
  }
}

function findButton(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(button => (button.textContent ?? '').includes(text)) as HTMLButtonElement | undefined
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setLocale('zh')
  setDisplayRate(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setLocale('zh')
  document.body.replaceChildren()
})

describe('CostPanel dashboard', () => {
  it('explains a 400 instead of showing the raw status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 400 })))
    const view = mount(<CostPanel />)
    await view.flush()
    expect(view.container.textContent).toContain('宿主侧没有响应')
    expect(view.container.textContent).not.toContain('request failed with 400')
    view.unmount()
  })

  it('is a real React element', () => {
    expect(React.isValidElement(<CostPanel />)).toBe(true)
  })

  it('renders the six-page navigation and repaints on locale switch', async () => {
    stubFetch(summary(), summary())
    setLocale('en')
    const view = mount(<CostPanel />)
    await view.flush()

    // The product name is locale-independent; the subtitle is not.
    expect(view.container.textContent).toContain('DSHCostAcean')
    expect(view.container.textContent).toContain('Cost & usage')
    expect(view.container.textContent).toContain('Overview')
    expect(view.container.textContent).toContain('Analysis')
    expect(view.container.textContent).toContain('Sessions')
    expect(view.container.textContent).toContain('Tools')
    expect(view.container.textContent).not.toContain('成本与用量')

    await act(async () => { setLocale('zh') })
    expect(view.container.textContent).toContain('成本与用量')
    expect(view.container.textContent).toContain('概览')
    view.unmount()
  })

  it('keeps USD as the primary figure and adds a CNY estimate', async () => {
    stubFetch(summary({ totalCents: 1000 }), summary({ totalCents: 1000 }))
    const view = mount(<CostPanel />)
    await view.flush()
    expect(view.container.querySelector('.dcHeroNumber strong')?.textContent).toBe('$10.00')
    expect(view.container.querySelector('.dcHeroNumber .dcEstimate')).toBeNull()

    await act(async () => { setDisplayRate(7.1) })
    expect(view.container.querySelector('.dcHeroNumber strong')?.textContent).toBe('$10.00')
    expect(view.container.querySelector('.dcHeroNumber .dcEstimate')?.textContent).toContain('≈¥71.00')
    view.unmount()
  })

  it('renders the fetched summary with the price-book currency and basenames', async () => {
    stubFetch(summary(), summary())
    const view = mount(<CostPanel />)
    await view.flush()

    expect(view.container.textContent).toContain('$1.23')
    expect(view.container.textContent).toContain('project')
    expect(view.container.textContent).not.toContain('/home/me/project')

    await act(async () => { findButton(view.container, '模型')?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(view.container.textContent).toContain('deepseek-v4-flash')
    expect(view.container.textContent).toContain('deepseek-official')
    expect(view.container.textContent).not.toContain('\u0000')
    view.unmount()
  })

  it('renders an empty summary without inventing data', async () => {
    stubFetch(EMPTY(), EMPTY())
    const view = mount(<CostPanel />)
    await view.flush()

    expect(view.container.textContent).toContain('$0.00')
    expect(view.container.textContent).toContain('本月暂无数据')
    expect(view.container.querySelectorAll('.dcChart').length).toBeGreaterThan(0)
    view.unmount()
  })

  it('draws no bar for a zero-cent bucket and reports a zero peak', async () => {
    const zero = summary({
      totalCents: 123,
      byWorkspace: [
        { key: '/tmp/zero', cents: 0, tokens: 50 },
        { key: '/tmp/paid', cents: 123, tokens: 1_000 },
      ],
      byModel: [],
      byDay: [{ key: '2026-12-09', cents: 0, tokens: 50 }],
    })
    stubFetch(zero, zero)
    const view = mount(<CostPanel />)
    await view.flush()

    const rows = [...view.container.querySelectorAll('.dcDashBucket')]
    expect(rows).toHaveLength(2)
    const fills = [...view.container.querySelectorAll<HTMLElement>('.dcDashBucketTrack > span')]
    // Sorted by spend: the paid workspace first, the zero one second.
    expect(fills[0]?.style.width).toBe('100%')
    expect(fills[1]?.style.width).toBe('0%')
    expect(view.container.textContent).toContain('峰值 $0.00')
    view.unmount()
  })

  it('warns about unpriced records and labels estimates', async () => {
    const estimated = summary({ unpriced: 2, estimated: true })
    stubFetch(estimated, estimated)
    const view = mount(<CostPanel />)
    await view.flush()

    expect(view.container.textContent).toMatch(/2\s*条记录未命中价格规则/)
    expect(view.container.textContent).toContain('估算')
    view.unmount()
  })

  it('connects the current-session card through the bridge', async () => {
    stubFetch(summary(), summary(), [], [SESSION])
    const view = mount(
      <CostPanel currentSession={{ get: () => 'sess-1', subscribe: () => () => {} }} />,
    )
    await view.flush()
    // The stat cards are buttons; the third one is the session card.
    const statButtons = [...view.container.querySelectorAll('button')].filter(button => (button.textContent ?? '').includes('本会话'))
    expect(statButtons.length).toBeGreaterThan(0)
    expect(statButtons[0]?.textContent).toContain('$1.23')
    view.unmount()
  })

  it('navigates to the analysis page and loads its window', async () => {
    stubFetch(summary(), summary())
    const view = mount(<CostPanel />)
    await view.flush()
    await act(async () => { findButton(view.container, '分析')?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    await view.flush()
    expect(view.container.textContent).toContain('每日热力')
    expect(view.container.textContent).toContain('缓存账本')
    view.unmount()
  })

  it('navigates to the sessions list', async () => {
    stubFetch(summary(), summary(), [], [SESSION])
    const view = mount(<CostPanel />)
    await view.flush()
    await act(async () => { findButton(view.container, '会话')?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    await view.flush()
    expect(view.container.textContent).toContain('sess-1')
    expect(view.container.textContent).toContain('1 个会话')
    view.unmount()
  })

  it('keeps the fetched summary when only the budget request fails', async () => {
    const fetchMock = vi.fn(async (urlInput: string) => {
      const url = String(urlInput)
      if (url.includes('/budgets')) throw new TypeError('budgets down')
      let body: unknown = {}
      if (url.includes('/summary')) body = summary()
      else if (url.includes('/sessions')) body = []
      else if (url.includes('/meta')) body = META
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const view = mount(<CostPanel />)
    await view.flush()

    expect(view.container.textContent).toContain('$1.23')
    expect(view.container.textContent).toContain('预算规则暂不可用')
    view.unmount()
  })

  it('surfaces the UTC fallback', async () => {
    const fallback = summary({ timezoneFallback: true })
    stubFetch(fallback, fallback)
    const view = mount(<CostPanel />)
    await view.flush()
    expect(view.container.textContent).toContain('UTC')
    view.unmount()
  })

  it('draws the floating form when the overlay elevates it and closes on demand', async () => {
    stubFetch(summary(), summary())
    const onClose = vi.fn()
    const view = mount(<CostPanel elevated onClose={onClose} />)
    await view.flush()

    expect(view.container.querySelector('[data-dsh-costacean-panel="overlay"]')).not.toBeNull()
    expect(view.container.querySelector('[data-dsh-costacean-elevated="true"]')).not.toBeNull()

    const close = view.container.querySelector('[aria-label="关闭 DSHC 面板"]') as HTMLButtonElement
    await act(async () => { close.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(onClose).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('shows an error bar with a retry that refetches', async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError('offline') })
    vi.stubGlobal('fetch', fetchMock)
    const view = mount(<CostPanel />)
    await view.flush()

    expect(view.container.textContent).toContain('offline')
    const retry = findButton(view.container, '重试')
    expect(retry).toBeDefined()

    await act(async () => { retry?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    await view.flush()

    expect(fetchMock.mock.calls.length).toBeGreaterThan(6)
    view.unmount()
  })
})
