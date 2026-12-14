// @vitest-environment jsdom
/**
 * The hero frame must render with the host's real HOC props — `{ owner,
 * children }` — and must never alter the content it wraps. The activity card's
 * builders must always produce a complete window for every scale.
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { HeroFrame } from '../src/client/hero/HeroFrame.tsx'
import {
  buildHourlySeries,
  buildMonthCalendar,
  buildMonthWeeks,
  buildYearCalendar,
  todayKey,
} from '../src/client/hero/ActivityHeatmap.tsx'
import { setHeroScene } from '../src/client/prefs.ts'
import { setLocale } from '../src/client/locale.ts'
import type { DayBucket } from '../src/rollup.ts'

function mount(node: ReturnType<typeof createElement>) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  return {
    container,
    unmount: () => { act(() => { root.unmount() }); container.remove() },
  }
}

beforeEach(() => {
  // The axis labels come from the active locale; pin Chinese for this suite.
  setLocale('zh')
  setHeroScene('aurora')
  // The activity card fetches; the hero itself must not await it.
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    totalCents: 0, currency: 'USD', byWorkspace: [], byPreset: [], byModel: [],
    byTool: [], bySource: [], byDay: [], unpriced: 0, estimated: false,
  }), { status: 200, headers: { 'content-type': 'application/json' } })))
})

afterEach(() => {
  vi.unstubAllGlobals()
  setHeroScene('aurora')
})

describe('HeroFrame', () => {
  it('adds no layout wrapper: the host content stays exactly as given', () => {
    const view = mount(createElement(HeroFrame, { owner: { hero: true } },
      createElement('div', { 'data-testid': 'host-body' }, 'host content')))
    // A fragment: the host's node is a direct child of the mounted root, and
    // the frame contributes no wrapper element around it.
    const body = view.container.querySelector('[data-testid="host-body"]')
    expect(body).not.toBeNull()
    expect(body!.textContent).toBe('host content')
    expect(body!.parentElement).toBe(view.container)
    expect(view.container.querySelector('.dshCostHeat')).not.toBeNull()
    view.unmount()
  })

  it('paints the scene as a pointer-transparent layer behind the content', () => {
    const view = mount(createElement(HeroFrame, { owner: { hero: true } }, createElement('div')))
    const scene = view.container.querySelector('.dshCostScene')
    expect(scene).not.toBeNull()
    expect(scene!.getAttribute('data-scene')).toBe('aurora')
    expect(scene!.getAttribute('aria-hidden')).toBe('true')
    view.unmount()
  })

  it('renders no scene when the setting is none', () => {
    setHeroScene('none')
    const view = mount(createElement(HeroFrame, { owner: { hero: true } }, createElement('div')))
    expect(view.container.querySelector('.dshCostScene')).toBeNull()
    view.unmount()
  })

  it('renders no activity strip or scene on a live session', () => {
    const view = mount(createElement(HeroFrame, { owner: { hero: false } },
      createElement('div', { 'data-testid': 'host-body' }, 'session')))
    expect(view.container.querySelector('.dshCostHeat')).toBeNull()
    expect(view.container.querySelector('.dshCostScene')).toBeNull()
    expect(view.container.textContent).toContain('session')
    view.unmount()
  })

  it('marks the body while the blank home is mounted', () => {
    const view = mount(createElement(HeroFrame, { owner: { hero: true } }, createElement('div')))
    expect(document.body.getAttribute('data-dsh-costacean-hero')).toBe('true')
    view.unmount()
    expect(document.body.getAttribute('data-dsh-costacean-hero')).toBeNull()
  })

  it('also accepts the owner fields inline', () => {
    const view = mount(createElement(HeroFrame, { hero: true }, createElement('div')))
    expect(view.container.querySelector('.dshCostHeat')).not.toBeNull()
    view.unmount()
  })
})

describe('activity card builders', () => {
  const day = (key: string, tokens: number, cents = tokens): DayBucket => ({ key, cents, tokens })

  it('folds the hourly cut into a dense 00..23 series for today', () => {
    const series = buildHourlySeries([day('09', 500), day('23', 200), day('07', 300)])
    expect(series).toHaveLength(24)
    expect(series[0]!.tokens).toBe(0)
    expect(series[7]!.tokens).toBe(300)
    expect(series[9]!.tokens).toBe(500)
    expect(series[23]!.tokens).toBe(200)
    expect(series[9]!.label).toBe('09:00')
  })

  it('cuts the month into real seven-day Monday-first weeks', () => {
    const weeks = buildMonthWeeks([
      day('2026-12-01', 10),
      day('2026-12-08', 20),
      day('2026-12-31', 30),
      day('2026-11-30', 999),
    ], '2026-12-09')
    expect(weeks).toHaveLength(5)
    // The first week is the calendar week that contains Dec 1: a full seven
    // days, including the last day of November.
    expect(weeks[0]!.start).toBe('2026-11-30')
    expect(weeks[0]!.end).toBe('2026-12-06')
    expect(weeks[0]!.range).toBe('11/30–12/6')
    expect(weeks[0]!.tokens).toBe(1009)
    expect(weeks[1]!.start).toBe('2026-12-07')
    expect(weeks[1]!.end).toBe('2026-12-13')
    expect(weeks[1]!.tokens).toBe(20)
    expect(weeks[4]!.start).toBe('2026-12-28')
    expect(weeks[4]!.end).toBe('2027-01-03')
    expect(weeks[4]!.tokens).toBe(30)
    // Every bar spans exactly seven days.
    for (const week of weeks) {
      expect((Date.parse(`${week.end}T00:00:00Z`) - Date.parse(`${week.start}T00:00:00Z`)) / 86_400_000).toBe(6)
    }
  })

  it('lays the current month out as a full weekday calendar', () => {
    const calendar = buildMonthCalendar([
      day('2026-12-02', 100),
      day('2026-12-09', 400),
    ], '2026-12-09')
    expect(calendar.length).toBe(31)
    // December 1 2026 is a Tuesday: one Monday track before it.
    expect(calendar.cells[0]).toBeNull()
    expect(calendar.cells[1]!.day).toBe(1)
    expect(calendar.cells).toHaveLength(35)
    expect(calendar.cells[2]!.level).toBe(1)
    expect(calendar.cells[9]!.level).toBe(4)
    expect(calendar.cells[9]!.key).toBe('2026-12-09')
    expect(calendar.cells[10]!.future).toBe(true)
    expect(calendar.today).toBe(9)
    expect(calendar.active).toBe(2)
    expect(calendar.totalTokens).toBe(500)
    expect(calendar.peak).toEqual({ day: 9, tokens: 400 })
  })

  it('lays the calendar year out Monday-first with every day present', () => {
    const calendar = buildYearCalendar([
      day('2026-01-01', 50),
      day('2026-12-09', 500),
    ], '2026-12-09')
    expect(calendar.rows).toHaveLength(7)
    expect(calendar.columns).toBe(53)
    expect(calendar.rows.every(row => row.cells.length === 53)).toBe(true)
    // The first column starts on the Monday before January 1 (2025-12-29).
    expect(calendar.rows[0]!.cells[0]!.key).toBe('2025-12-29')
    expect(calendar.rows[0]!.cells[0]!.outside).toBe(true)
    expect(calendar.rows[3]!.cells[0]!.key).toBe('2026-01-01')
    expect(calendar.rows[3]!.cells[0]!.outside).toBe(false)
    // Wednesday of the week containing Dec 9.
    const week = calendar.rows[2]!.cells.find(cell => cell.key === '2026-12-09')!
    expect(week.level).toBe(4)
    expect(week.future).toBe(false)
    expect(calendar.axis.map(label => label.label)).toEqual([
      '1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月',
    ])
    expect(calendar.todayKey).toBe('2026-12-09')
    expect(calendar.active).toBe(2)
  })

  it('defaults every window to the local today', () => {
    expect(todayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(buildMonthCalendar([], todayKey()).length).toBeGreaterThanOrEqual(28)
    expect(buildYearCalendar([], todayKey()).rows).toHaveLength(7)
  })
})
