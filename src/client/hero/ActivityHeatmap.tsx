/**
 * The home page's activity card — "活跃轨迹".
 *
 * ## The four time scales
 *
 * - 日 (default): **today**, an hour-by-hour line chart of today's spend.
 * - 周: **this month**, one bar per calendar week of the month.
 * - 月: **this month**, one heat cell per day, laid out as a calendar.
 * - 年: **this calendar year**, one heat cell per day (GitHub-style weeks).
 *
 * Every scale is anchored to the local today and drawn completely: days that
 * have not happened yet keep their outline (so the matrix never develops a
 * blank wedge), days without spend keep the level-0 fill, and the month grid
 * pads the calendar with empty tracks only where the month does not reach.
 *
 * ## Data
 *
 * `GET /dsh-costacean/api/summary?period=all` supplies the day timeline every
 * heat-cell view and the weekly bars fold; `GET …?period=day` carries
 * `byHour` for today's line chart. Both are already bucketed in the host's
 * timezone. A failed fetch leaves the card in its empty-but-complete state and
 * never blocks the composer.
 *
 * Placement: the frame puts it at the bottom of the blank home, under the
 * composer, as a quiet caption-sized card.
 */
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { DayBucket } from '../../rollup.ts'
import { fetchSummary } from '../api.ts'
import { formatEstimate, formatMoney, formatTokens } from '../panel/format.ts'
import { useAccentTone, useDisplayRate, useLocale } from '../hooks.ts'
import { t } from '../locale.ts'

/** The matrix granularities the selector offers, in display order. */
export const HEAT_UNITS = ['day', 'week', 'month', 'year'] as const

/** One view of the activity card. */
export type HeatUnit = (typeof HEAT_UNITS)[number]

/** Row labels, Monday first — the same order every calendar fills. */
function weekdayLabels(): string[] {
  return Array.from({ length: 7 }, (_unused, index) => t(`weekday_${index + 1}`))
}

/** One month's short name, from the active locale. */
function monthLabel(month: number): string {
  return t(`month_${month}`)
}

/** The hours labelled under the today line chart. */
const HOUR_TICKS = [0, 6, 12, 18, 23] as const

const DAY_MS = 86_400_000

/** Local calendar day as `YYYY-MM-DD` (ISO string comparison stays valid). */
export function todayKey(now: Date = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function dayMs(key: string): number {
  return Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)))
}

function keyOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function shiftKey(key: string, days: number): string {
  return keyOf(dayMs(key) + days * DAY_MS)
}

/** Monday-first weekday index (0 = 一 … 6 = 日). */
function weekdayIndex(key: string): number {
  return (new Date(dayMs(key)).getUTCDay() + 6) % 7
}

function mondayOf(key: string): string {
  return shiftKey(key, -weekdayIndex(key))
}

function lastDayOfMonth(year: number, month: number): string {
  return keyOf(Date.UTC(year, month, 0))
}

function rangeLabel(start: string, end: string): string {
  const short = (key: string): string => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`
  return start === end ? short(start) : `${short(start)}–${short(end)}`
}

function sumBetween(days: ReadonlyMap<string, DayBucket>, start: string, end: string): { cents: number; tokens: number } {
  let cents = 0
  let tokens = 0
  for (let key = start; key <= end; key = shiftKey(key, 1)) {
    const bucket = days.get(key)
    if (bucket === undefined) continue
    cents += bucket.cents
    tokens += bucket.tokens
  }
  return { cents, tokens }
}

/** 0..4 intensity buckets, with money as the fallback scale. */
function levelOf(tokens: number, cents: number, peakTokens: number, peakCents: number): number {
  const useTokens = peakTokens > 0
  const peak = useTokens ? peakTokens : peakCents
  const value = useTokens ? tokens : cents
  if (value <= 0 || peak <= 0) return 0
  const ratio = value / peak
  return ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1
}

/** One point of the today line chart. */
export interface HourPoint {
  hour: number
  /** Tooltip label, `HH:00`. */
  label: string
  cents: number
  tokens: number
}

/** Fold `byHour` into a dense 00..23 series; missing hours are zero. */
export function buildHourlySeries(hours: readonly DayBucket[] | undefined): HourPoint[] {
  const byHour = new Map((hours ?? []).map(bucket => [bucket.key, bucket]))
  return Array.from({ length: 24 }, (_unused, hour) => {
    const key = pad2(hour)
    const bucket = byHour.get(key)
    return { hour, label: `${key}:00`, cents: bucket?.cents ?? 0, tokens: bucket?.tokens ?? 0 }
  })
}

/** One bar of the month's weekly chart. */
export interface WeekBucket {
  /** 1-based week of the month. */
  index: number
  /** First day of the week that belongs to the month. */
  start: string
  /** Last day of the week that belongs to the month. */
  end: string
  range: string
  cents: number
  tokens: number
  level: number
}

/**
 * Cut the month into the Monday-first weeks that overlap it. Every bar is a
 * real seven-day week (Mon–Sun), including days that fall in the neighbouring
 * month — a "week" with six days would be a lie. December 2026 therefore
 * yields Nov 30–Dec 6, Dec 7–13, 14–20, 21–27 and Dec 28–Jan 3.
 */
export function buildMonthWeeks(days: readonly DayBucket[], today: string = todayKey()): WeekBucket[] {
  const byKey = new Map(days.map(day => [day.key, day]))
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const first = `${year}-${pad2(month)}-01`
  const last = lastDayOfMonth(year, month)
  const weeks: WeekBucket[] = []
  let cursor = mondayOf(first)
  let index = 1
  while (cursor <= last) {
    const end = shiftKey(cursor, 6)
    const totals = sumBetween(byKey, cursor, end)
    weeks.push({
      index, start: cursor, end,
      range: rangeLabel(cursor, end),
      cents: totals.cents,
      tokens: totals.tokens,
      level: 0,
    })
    index += 1
    cursor = shiftKey(cursor, 7)
  }
  const peakTokens = Math.max(0, ...weeks.map(week => week.tokens))
  const peakCents = Math.max(0, ...weeks.map(week => week.cents))
  for (const week of weeks) week.level = levelOf(week.tokens, week.cents, peakTokens, peakCents)
  return weeks
}

/** One day cell of the current-month calendar. */
export interface MonthCell {
  key: string
  day: number
  cents: number
  tokens: number
  level: number
  future: boolean
}

/** The current month laid out Monday-first, with nulls for calendar padding. */
export interface MonthCalendar {
  /** `null` marks a track outside the month. */
  cells: (MonthCell | null)[]
  /** Days in the month. */
  length: number
  totalCents: number
  totalTokens: number
  /** Days with spend or tokens. */
  active: number
  today: number | undefined
  /** The busiest day of the month, when any day has tokens. */
  peak: { day: number; tokens: number } | undefined
}

export function buildMonthCalendar(days: readonly DayBucket[], today: string = todayKey()): MonthCalendar {
  const byKey = new Map(days.map(day => [day.key, day]))
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const first = `${year}-${pad2(month)}-01`
  const last = lastDayOfMonth(year, month)
  const daysInMonth = Number(last.slice(8, 10))
  const inMonth: MonthCell[] = []
  let totalCents = 0
  let totalTokens = 0
  let active = 0
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${year}-${pad2(month)}-${pad2(day)}`
    const bucket = byKey.get(key)
    const cents = bucket?.cents ?? 0
    const tokens = bucket?.tokens ?? 0
    totalCents += cents
    totalTokens += tokens
    if (tokens > 0 || cents > 0) active += 1
    inMonth.push({ key, day, cents, tokens, level: 0, future: key > today })
  }
  const peakTokens = Math.max(0, ...inMonth.map(cell => cell.tokens))
  const peakCents = Math.max(0, ...inMonth.map(cell => cell.cents))
  for (const cell of inMonth) cell.level = levelOf(cell.tokens, cell.cents, peakTokens, peakCents)
  let peak: MonthCalendar['peak']
  for (const cell of inMonth) {
    if (cell.tokens > 0 && (peak === undefined || cell.tokens > peak.tokens)) {
      peak = { day: cell.day, tokens: cell.tokens }
    }
  }
  const lead = weekdayIndex(first)
  const cells: (MonthCell | null)[] = [...Array.from({ length: lead }, () => null), ...inMonth]
  while (cells.length % 7 !== 0) cells.push(null)
  return {
    cells,
    length: daysInMonth,
    totalCents,
    totalTokens,
    active,
    today: today.startsWith(`${year}-${pad2(month)}`) ? Number(today.slice(8, 10)) : undefined,
    peak,
  }
}

/** One rendered cell of the year calendar. */
export interface YearCell {
  key: string
  cents: number
  tokens: number
  level: number
  /** True for the days that do not belong to this calendar year. */
  outside: boolean
  future: boolean
}

/** One top-axis label placed at a 0-based column. */
export interface HeatAxisLabel {
  column: number
  label: string
}

/** The whole-year day matrix, the same shape the day calendar used to have. */
export interface YearCalendar {
  columns: number
  axis: HeatAxisLabel[]
  rows: { label: string; cells: YearCell[] }[]
  totalCents: number
  totalTokens: number
  active: number
  /** Key of the cell that is today, when the year contains it. */
  todayKey: string | undefined
}

/**
 * Lay the calendar year out Monday-first: the first column is the week that
 * contains January 1, the last is the week that contains December 31. Days in
 * those edge weeks that fall outside the year are marked `outside`, so the
 * matrix stays rectangular without pretending the year has 371 days.
 */
export function buildYearCalendar(days: readonly DayBucket[], today: string = todayKey()): YearCalendar {
  const byKey = new Map(days.map(day => [day.key, day]))
  const year = Number(today.slice(0, 4))
  const first = `${year}-01-01`
  const last = `${year}-12-31`
  const start = mondayOf(first)
  const end = shiftKey(mondayOf(last), 6)
  // `start` is a Monday and `end` a Sunday, so the span is 7n+6 days.
  const columns = Math.floor((dayMs(end) - dayMs(start)) / (7 * DAY_MS)) + 1
  const rows = weekdayLabels().map(label => ({ label, cells: [] as YearCell[] }))
  for (let week = 0; week < columns; week += 1) {
    for (let day = 0; day < 7; day += 1) {
      const key = shiftKey(start, week * 7 + day)
      const bucket = byKey.get(key)
      const outside = key < first || key > last
      rows[day]!.cells.push({
        key,
        cents: bucket?.cents ?? 0,
        tokens: bucket?.tokens ?? 0,
        level: 0,
        outside,
        future: !outside && key > today,
      })
    }
  }
  const cells = rows.flatMap(row => row.cells).filter(cell => !cell.outside)
  const peakTokens = Math.max(0, ...cells.map(cell => cell.tokens))
  const peakCents = Math.max(0, ...cells.map(cell => cell.cents))
  for (const cell of cells) cell.level = levelOf(cell.tokens, cell.cents, peakTokens, peakCents)

  // One month label per week where the month changes; the first/last week is
  // represented by its first day that lies inside the year.
  const axis: HeatAxisLabel[] = []
  let previous = -1
  for (let week = 0; week < columns; week += 1) {
    const weekStart = shiftKey(start, week * 7)
    let representative = weekStart
    for (let day = 0; day < 7; day += 1) {
      const key = shiftKey(weekStart, day)
      if (key >= first && key <= last) { representative = key; break }
    }
    const month = Number(representative.slice(5, 7))
    if (month === previous) continue
    axis.push({ column: week, label: monthLabel(month) })
    previous = month
  }

  let totalCents = 0
  let totalTokens = 0
  let active = 0
  for (const cell of cells) {
    totalCents += cell.cents
    totalTokens += cell.tokens
    if (cell.tokens > 0 || cell.cents > 0) active += 1
  }
  return {
    columns,
    axis,
    rows,
    totalCents,
    totalTokens,
    active,
    todayKey: today.slice(0, 4) === String(year) ? today : undefined,
  }
}

/** Content of the custom hover card. */
interface TipContent {
  title: string
  tokens: number
  cents: number
  level: number
}

/** One hover in progress, in viewport coordinates. */
interface TipState extends TipContent {
  x: number
  y: number
}

/** The hover handlers every view shares: show at the cursor, hide on leave. */
interface TipHandlers {
  show: (x: number, y: number, content: TipContent) => void
  hide: () => void
}

/** Where the card sits: under the composer, at its width, scaled to fit. */
interface HeatAnchor {
  left: number
  top: number
  width: number
  scale: number
}

/**
 * Pin the card directly under the host's composer card.
 *
 * The home composer is vertically centred by the host, so a viewport-bottom
 * `position: fixed` overlaps it as soon as the window is short. Measuring
 * `[data-composer-card]` keeps the card below the box with a fixed gap on
 * every device, and the width tracks the composer's own responsive width (so
 * the two share one proportion). When the remaining viewport height is
 * smaller than the card, the whole card scales down around its top centre
 * instead of colliding with the box or running off-screen.
 *
 * Re-measured on window resize, on composer size changes (ResizeObserver),
 * and on the card's own height changes (a unit switch), with one rAF per
 * burst.
 */
function useComposerAnchor(sectionRef: RefObject<HTMLElement | null>): HeatAnchor | undefined {
  const [anchor, setAnchor] = useState<HeatAnchor | undefined>(undefined)
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return undefined
    let frame = 0
    const measure = (): void => {
      frame = 0
      const section = sectionRef.current
      const card = document.querySelector('[data-composer-card]')
      if (section === null || card === null) return
      const rect = card.getBoundingClientRect()
      if (rect.width <= 0) return
      const gap = 20
      const top = rect.bottom + gap
      const height = section.offsetHeight
      // A narrow floor: keeping the card full-width (aligned with the input)
      // matters more than a large bottom margin; scaling is the last resort
      // for very short windows.
      const available = window.innerHeight - top - 6
      const scale = height <= 0 ? 1 : Math.min(1, Math.max(0.55, available / height))
      setAnchor(previous => {
        const next: HeatAnchor = {
          left: Math.round(rect.left),
          top: Math.round(top),
          width: Math.round(rect.width),
          scale: Math.round(scale * 1000) / 1000,
        }
        // Avoid a re-render every frame when nothing actually moved.
        if (previous !== undefined
          && previous.left === next.left
          && previous.top === next.top
          && previous.width === next.width
          && previous.scale === next.scale) return previous
        return next
      })
    }
    const schedule = (): void => {
      if (frame !== 0) return
      frame = requestAnimationFrame(measure)
    }
    measure()
    // The hero column settles over the first frames (fonts, the session
    // header's height, the workspace chip); measure again after those land so
    // the gap does not drift by a few pixels. The late pass catches the title
    // block's second reflow in the desktop shell.
    const settle = window.setTimeout(measure, 260)
    const settleLate = window.setTimeout(measure, 1000)
    window.addEventListener('resize', schedule)
    // A home that scrolls (small viewport) moves the composer too.
    window.addEventListener('scroll', schedule, true)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule)
    const card = document.querySelector('[data-composer-card]')
    if (card !== null) observer?.observe(card)
    if (sectionRef.current !== null) observer?.observe(sectionRef.current)
    return () => {
      window.clearTimeout(settle)
      window.clearTimeout(settleLate)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      observer?.disconnect()
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [sectionRef])
  return anchor
}

/** Build one smooth cubic path through the given points (Catmull-Rom style). */
function smoothPath(points: readonly { x: number; y: number }[]): string {
  if (points.length === 0) return ''
  const first = points[0]!
  if (points.length === 1) return `M ${first.x} ${first.y}`
  let path = `M ${first.x} ${first.y}`
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[Math.max(0, index - 1)]!
    const p1 = points[index]!
    const p2 = points[index + 1]!
    const p3 = points[Math.min(points.length - 1, index + 2)]!
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    path += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`
  }
  return path
}

interface ChartProps {
  points: readonly HourPoint[]
  emptyLabel: string
  tip: TipHandlers
}

/** Today's spend across the clock: a smooth gradient line with an area wash. */
function TodayLine({ points, emptyLabel, tip }: ChartProps) {
  const gradientId = useId()
  const width = 1000
  const height = 136
  const padX = 14
  const padTop = 12
  const axisHeight = 20
  const plotHeight = height - padTop - axisHeight
  const baseline = padTop + plotHeight
  // The chart is the token picture; money carries the scale only when every
  // record went unpriced and the token column would be a flat zero line.
  const useTokens = points.some(point => point.tokens > 0)
  const valueOf = (point: HourPoint): number => (useTokens ? point.tokens : point.cents)
  const peak = Math.max(0, ...points.map(valueOf))
  const coordinates = points.map((point, index) => ({
    x: padX + (index * (width - padX * 2)) / (points.length - 1),
    y: peak <= 0 ? baseline : padTop + (1 - valueOf(point) / peak) * plotHeight,
  }))
  const line = smoothPath(coordinates)
  const area = `${line} L ${coordinates.at(-1)!.x} ${baseline} L ${coordinates[0]!.x} ${baseline} Z`
  const total = points.reduce((sum, point) => sum + point.tokens, 0) + points.reduce((sum, point) => sum + point.cents, 0)
  return (
    <svg className="dshCostLine" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('heatmapAria')}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--dc-accent, #4f46e5)" stopOpacity="0.26" />
          <stop offset="100%" stopColor="var(--dc-accent, #4f46e5)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75, 1].map(fraction => (
        <line
          key={fraction}
          x1={padX}
          x2={width - padX}
          y1={padTop + plotHeight * (1 - fraction)}
          y2={padTop + plotHeight * (1 - fraction)}
          className="dshCostLine-grid"
        />
      ))}
      <line x1={padX} x2={width - padX} y1={baseline} y2={baseline} className="dshCostLine-base" />
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} className="dshCostLine-path" vectorEffect="non-scaling-stroke" />
      {coordinates.map((coordinate, index) => {
        const point = points[index]!
        return (
          <circle
            key={point.hour}
            cx={coordinate.x}
            cy={coordinate.y}
            r={2.4}
            className="dshCostLine-dot"
            vectorEffect="non-scaling-stroke"
          />
        )
      })}
      {/* Invisible hit targets: the visible dots stay small, the hover card is
          reachable anywhere near the hour. */}
      {coordinates.map((coordinate, index) => {
        const point = points[index]!
        return (
          <circle
            key={`hit-${point.hour}`}
            cx={coordinate.x}
            cy={coordinate.y}
            r={9}
            className="dshCostLine-hit"
            onMouseEnter={(event) => tip.show(event.clientX, event.clientY, {
              title: t('heatmapTipHour', { hour: point.label }),
              tokens: point.tokens,
              cents: point.cents,
              level: point.tokens > 0 ? 4 : 0,
            })}
            onMouseLeave={tip.hide}
          />
        )
      })}
      {HOUR_TICKS.map(hour => (
        <text
          key={hour}
          x={padX + (hour * (width - padX * 2)) / (points.length - 1)}
          y={height - 5}
          textAnchor={hour === 0 ? 'start' : hour === 23 ? 'end' : 'middle'}
          className="dshCostLine-tick"
        >
          {`${pad2(hour)}:00`}
        </text>
      ))}
      {total <= 0 ? <text x={width / 2} y={padTop + plotHeight / 2} textAnchor="middle" className="dshCostChart-empty">{emptyLabel}</text> : null}
    </svg>
  )
}

interface BarsProps {
  weeks: readonly WeekBucket[]
  emptyLabel: string
  tip: TipHandlers
}

/** This month's weeks as a quiet column chart with gradient caps. */
function MonthWeeks({ weeks, emptyLabel, tip }: BarsProps) {
  const peakTokens = Math.max(0, ...weeks.map(week => week.tokens))
  const peakCents = Math.max(0, ...weeks.map(week => week.cents))
  const useTokens = peakTokens > 0
  const peak = useTokens ? peakTokens : peakCents
  const empty = peak <= 0
  return (
    <div className="dshCostBars" role="img" aria-label={t('heatmapAria')}>
      <div className="dshCostBars-grid" aria-hidden="true">
        {[0.75, 0.5, 0.25].map(fraction => <span key={fraction} style={{ bottom: `${fraction * 100}%` }} />)}
      </div>
      {empty ? <span className="dshCostChart-empty dshCostBars-empty">{emptyLabel}</span> : null}
      {weeks.map(week => {
        const value = useTokens ? week.tokens : week.cents
        const ratio = peak <= 0 ? 0 : value / peak
        return (
          <div
            className="dshCostBars-col"
            key={week.index}
            onMouseEnter={(event) => tip.show(event.clientX, event.clientY, {
              title: `${t('heatmapWeekLabel', { week: week.index })} · ${week.range}`,
              tokens: week.tokens,
              cents: week.cents,
              level: week.level,
            })}
            onMouseLeave={tip.hide}
          >
            <span className="dshCostBars-value">{week.tokens > 0 ? formatTokens(week.tokens) : ''}</span>
            <div className="dshCostBars-track">
              <div
                className="dshCostBars-fill"
                data-level={empty ? 0 : week.level}
                style={{ height: `${Math.max(ratio * 100, value > 0 ? 6 : 2)}%` }}
              />
            </div>
            <span className="dshCostBars-label">{t('heatmapWeekLabel', { week: week.index })}</span>
            <span className="dshCostBars-range">{week.range}</span>
          </div>
        )
      })}
    </div>
  )
}

interface MonthProps {
  calendar: MonthCalendar
  money: (cents: number) => string
  tip: TipHandlers
}

/** One friendly date for the tooltip title. */
function tipDate(key: string): string {
  return t('heatmapTipDay', { month: Number(key.slice(5, 7)), day: Number(key.slice(8, 10)) })
}

/** The current month as a grid of heat cells, inside the card's fixed frame. */
function MonthHeat({ calendar, money, tip }: MonthProps) {
  return (
    <div className="dshCostMonth" role="img" aria-label={t('heatmapAria')}>
      <div className="dshCostMonthCal">
        <div className="dshCostMonth-weekdays" aria-hidden="true">
          {weekdayLabels().map((label, index) => <span key={index}>{label}</span>)}
        </div>
        <div className="dshCostMonth-grid">
          {calendar.cells.map((cell, index) => cell === null
            ? <span key={`pad-${index}`} className="dshCostMonth-pad" />
            : (
              <span
                key={cell.key}
                className="dshCostMonth-cell"
                data-level={cell.level}
                data-today={cell.day === calendar.today ? 'true' : undefined}
                onMouseEnter={(event) => tip.show(event.clientX, event.clientY, {
                  title: tipDate(cell.key),
                  tokens: cell.tokens,
                  cents: cell.cents,
                  level: cell.level,
                })}
                onMouseLeave={tip.hide}
              >
                <span className="dshCostMonth-day">{cell.day}</span>
                {cell.tokens > 0 ? <span className="dshCostMonth-value">{formatTokens(cell.tokens)}</span> : null}
              </span>
            ))}
        </div>
      </div>
      <aside className="dshCostMonthStats">
        <span className="dshCostMonthStatLabel">{t('heatmapMonthTotal')}</span>
        <strong className="dshCostMonthStatValue">{formatTokens(calendar.totalTokens)}</strong>
        <span className="dshCostMonthStatMoney">{money(calendar.totalCents)}</span>
        <span className="dshCostMonthStatMeta">
          {t('heatmapMonthActive', { days: calendar.active, total: calendar.length })}
        </span>
        {calendar.peak === undefined
          ? null
          : (
            <span className="dshCostMonthStatMeta">
              {t('heatmapMonthPeak', { day: calendar.peak.day, tokens: formatTokens(calendar.peak.tokens) })}
            </span>
          )}
      </aside>
    </div>
  )
}

interface YearProps {
  calendar: YearCalendar
  tip: TipHandlers
}

/** The whole calendar year as the GitHub-style day matrix. */
function YearHeat({ calendar, tip }: YearProps) {
  const template = `var(--heat-label) repeat(${calendar.columns}, minmax(0, var(--heat-cell)))`
  const style: CSSProperties = { gridTemplateColumns: template, justifyContent: 'center' }
  return (
    <div className="dshCostHeat-plot" role="img" aria-label={t('heatmapAria')}>
      <div className="dshCostHeat-axis" style={style} aria-hidden="true">
        {calendar.axis.map(item => (
          <span key={`${item.column}-${item.label}`} className="dshCostHeat-axisLabel" style={{ gridColumnStart: item.column + 2 }}>
            {item.label}
          </span>
        ))}
      </div>
      <div className="dshCostHeat-grid" style={style}>
        {calendar.rows.map(row => (
          <Fragment key={row.label}>
            <span className="dshCostHeat-rowLabel" aria-hidden="true">{row.label}</span>
            {row.cells.map(cell => (
              <span
                key={cell.key}
                className="dshCostHeat-cell"
                // Every slot of the year gets the same level fill — the days
                // at the edge weeks that belong to the neighbouring year used
                // to be transparent, which read as holes in the matrix.
                data-level={cell.level}
                data-today={cell.key === calendar.todayKey ? 'true' : undefined}
                onMouseEnter={cell.outside ? undefined : (event) => tip.show(event.clientX, event.clientY, {
                  title: tipDate(cell.key),
                  tokens: cell.tokens,
                  cents: cell.cents,
                  level: cell.level,
                })}
                onMouseLeave={cell.outside ? undefined : tip.hide}
              />
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  )
}

/** Clamp the hover card inside the viewport, above the cursor when it fits. */
function tipPosition(tip: TipState): CSSProperties {
  const width = 190
  const height = 96
  let left = tip.x + 14
  let top = tip.y - height - 12
  if (typeof window !== 'undefined') {
    if (left + width > window.innerWidth - 10) left = tip.x - width - 14
    if (top < 10) top = tip.y + 18
  }
  return { left, top, width }
}

/** The home activity card. */
export function ActivityHeatmap() {
  useLocale()
  const displayRate = useDisplayRate()
  const accent = useAccentTone()
  const [days, setDays] = useState<readonly DayBucket[] | undefined>(undefined)
  const [hours, setHours] = useState<readonly DayBucket[] | undefined>(undefined)
  const [currency, setCurrency] = useState<'CNY' | 'USD'>('USD')
  const [failed, setFailed] = useState(false)
  const [unit, setUnit] = useState<HeatUnit>('day')
  const [tip, setTip] = useState<TipState | undefined>(undefined)
  const sectionRef = useRef<HTMLElement | null>(null)
  const anchor = useComposerAnchor(sectionRef)
  const tipHandlers = useMemo<TipHandlers>(() => ({
    show: (x, y, content) => { setTip({ x, y, ...content }) },
    hide: () => { setTip(undefined) },
  }), [])

  useEffect(() => {
    let cancelled = false
    void fetchSummary('all').then(
      (summary) => {
        if (cancelled) return
        setDays(summary.byDay)
        setCurrency(summary.currency)
      },
      () => { if (!cancelled) setFailed(true) },
    )
    // Today's hourly cut feeds the line chart only; a failure leaves it as a
    // flat zero line instead of failing the whole card.
    void fetchSummary('day').then(
      (summary) => {
        if (cancelled) return
        setHours(summary.byHour ?? [])
        setCurrency(summary.currency)
      },
      () => { /* the flat line is the honest empty state */ },
    )
    return () => { cancelled = true }
  }, [])

  const today = todayKey()
  const hourly = useMemo(() => buildHourlySeries(hours), [hours])
  const weeks = useMemo(() => buildMonthWeeks(days ?? [], today), [days, today])
  const month = useMemo(() => buildMonthCalendar(days ?? [], today), [days, today])
  const year = useMemo(() => buildYearCalendar(days ?? [], today), [days, today])

  const money = (cents: number): string => formatMoney(cents, currency)

  const meta = (): string => {
    if (failed) return t('heatmapFailed')
    if (days === undefined) return t('loading')
    if (unit === 'day') {
      const cents = hourly.reduce((sum, point) => sum + point.cents, 0)
      return t('heatmapSummaryDay', { amount: money(cents) })
    }
    if (unit === 'week') {
      const active = weeks.filter(week => week.tokens > 0 || week.cents > 0).length
      const cents = weeks.reduce((sum, week) => sum + week.cents, 0)
      return t('heatmapSummaryWeeks', { weeks: active, amount: money(cents) })
    }
    if (unit === 'month') return t('heatmapSummary', { days: month.active, amount: money(month.totalCents) })
    return t('heatmapSummary', { days: year.active, amount: money(year.totalCents) })
  }

  const footerTokens = unit === 'day'
    ? hourly.reduce((sum, point) => sum + point.tokens, 0)
    : unit === 'week'
      ? weeks.reduce((sum, week) => sum + week.tokens, 0)
      : unit === 'month'
        ? month.totalTokens
        : year.totalTokens

  // Inline geometry wins over the stylesheet's fallback (bottom-centred).
  // `transform-origin: top center` in the stylesheet keeps a scaled card
  // centred on the composer's axis.
  const anchorStyle: CSSProperties | undefined = anchor === undefined
    ? undefined
    : {
      left: anchor.left,
      top: anchor.top,
      bottom: 'auto',
      width: anchor.width,
      transform: `scale(${anchor.scale})`,
    }

  return (
    <section ref={sectionRef} className="dshCostHeat" style={anchorStyle} data-accent={accent} data-unit={unit} aria-label={t('heatmapAria')}>
      <header className="dshCostHeat-head">
        <div className="dshCostHeat-headMain">
          <h3 className="dshCostHeat-title">{t('heatmapTitle')}</h3>
          <div className="dshCostHeat-units" role="group" aria-label={t('heatmapUnitsAria')}>
            {HEAT_UNITS.map(candidate => (
              <button
                key={candidate}
                type="button"
                className="dshCostHeat-unit"
                data-active={candidate === unit ? 'true' : undefined}
                aria-pressed={candidate === unit}
                onClick={() => { setTip(undefined); setUnit(candidate) }}
              >
                {t(`heatmapUnit_${candidate}`)}
              </button>
            ))}
          </div>
        </div>
        <span className="dshCostHeat-meta">{meta()}</span>
      </header>

      {/* One fixed frame: the selected unit only swaps this body's content. */}
      <div className="dshCostHeat-body">
        {unit === 'day' ? <TodayLine points={hourly} emptyLabel={t('heatmapEmpty')} tip={tipHandlers} /> : null}
        {unit === 'week' ? <MonthWeeks weeks={weeks} emptyLabel={t('heatmapEmpty')} tip={tipHandlers} /> : null}
        {unit === 'month' ? <MonthHeat calendar={month} money={money} tip={tipHandlers} /> : null}
        {unit === 'year' ? <YearHeat calendar={year} tip={tipHandlers} /> : null}
      </div>

      {tip === undefined || typeof document === 'undefined' ? null : createPortal(
        <div className="dshCostTip" style={tipPosition(tip)} role="tooltip">
          <span className="dshCostTipHead">
            <span className="dshCostTipDot" data-level={tip.level} aria-hidden="true" />
            <span className="dshCostTipTitle">{tip.title}</span>
          </span>
          <span className="dshCostTipRow">
            <span>{t('heatmapTipTokens')}</span>
            <strong>{formatTokens(tip.tokens)}</strong>
          </span>
          <span className="dshCostTipRow">
            <span>{t('heatmapTipCost')}</span>
            <strong>
              {money(tip.cents)}
              {formatEstimate(tip.cents, currency, displayRate) === undefined
                ? null
                : <em className="dshCostTipEstimate">{formatEstimate(tip.cents, currency, displayRate)}</em>}
            </strong>
          </span>
        </div>,
        document.body,
      )}

      <footer className="dshCostHeat-foot">
        <span>{t('heatmapTokens', { tokens: formatTokens(footerTokens) })}</span>
        <span className="dshCostHeat-legend" aria-hidden="true">
          <span className="dshCostHeat-legendText">{t('heatmapLess')}</span>
          {[0, 1, 2, 3, 4].map(level => (
            <span key={level} className="dshCostHeat-cell" data-level={level} />
          ))}
          <span className="dshCostHeat-legendText">{t('heatmapMore')}</span>
        </span>
      </footer>
    </section>
  )
}
