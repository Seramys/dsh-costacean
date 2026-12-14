/**
 * The dashboard's chart primitives. Hand-built SVG/CSS — no chart dependency;
 * every surface uses the panel's own tokens and the custom hover card (never a
 * native tooltip).
 */
import { useState } from 'react'
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import type { DayBucket } from '../../../rollup.ts'
import { t } from '../../locale.ts'
import { dayShort, percent } from './util.ts'

export interface TipRow {
  label: string
  value: string
}

interface TipState {
  x: number
  y: number
  title: string
  rows: TipRow[]
}

/**
 * One hover card per chart/page. The card renders as a fixed-position child of
 * the panel scope (so the design tokens apply) and is clamped to the viewport.
 */
export function useHoverTip(): {
  show: (event: { clientX: number; clientY: number }, title: string, rows: TipRow[]) => void
  hide: () => void
  node: ReactNode
} {
  const [tip, setTip] = useState<TipState | undefined>(undefined)
  const show = (event: { clientX: number; clientY: number }, title: string, rows: TipRow[]): void => {
    setTip({ x: event.clientX, y: event.clientY, title, rows })
  }
  const hide = (): void => { setTip(undefined) }
  let node: ReactNode = null
  if (tip !== undefined) {
    const width = 210
    const height = 28 + tip.rows.length * 22
    let left = tip.x + 14
    let top = tip.y - height - 12
    if (typeof window !== 'undefined') {
      if (left + width > window.innerWidth - 10) left = tip.x - width - 14
      if (top < 10) top = tip.y + 18
    }
    node = (
      <div className="dcTip" style={{ left, top, width }} role="tooltip">
        <div className="dcTipTitle">{tip.title}</div>
        {tip.rows.map(row => (
          <div className="dcTipRow" key={row.label}>
            <span>{row.label}</span>
            <strong>{row.value}</strong>
          </div>
        ))}
      </div>
    )
  }
  return { show, hide, node }
}

interface AreaChartProps {
  days: readonly DayBucket[]
  metric: 'cents' | 'tokens'
  money: (cents: number) => string
  formatTokens: (tokens: number) => string
  height?: number
  labels?: boolean
}

/** A smooth daily area chart with a hover band per day. */
export function AreaChart({ days, metric, money, formatTokens, height = 220, labels = true }: AreaChartProps) {
  const tip = useHoverTip()
  const width = 900
  const padTop = 18
  const padBottom = labels ? 26 : 10
  const padX = 10
  const plot = height - padTop - padBottom
  const valueOf = (day: DayBucket): number => (metric === 'cents' ? day.cents : day.tokens)
  const peak = Math.max(1, ...days.map(valueOf))
  const step = days.length <= 1 ? 0 : (width - padX * 2) / (days.length - 1)
  const points = days.map((day, index) => ({
    x: padX + index * step,
    y: padTop + (1 - valueOf(day) / peak) * plot,
    day,
  }))
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ')
  const area = `${line} L ${points.at(-1)?.x ?? padX} ${padTop + plot} L ${padX} ${padTop + plot} Z`
  const tickStep = Math.max(1, Math.floor(days.length / 6))
  return (
    <div className="dcChart" style={{ '--dc-chart-h': `${height}px` } as CSSProperties}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" preserveAspectRatio="none">
        {[0.25, 0.5, 0.75].map(fraction => (
          <line
            key={fraction}
            x1={padX}
            x2={width - padX}
            y1={padTop + plot * fraction}
            y2={padTop + plot * fraction}
            className="dcChartGrid"
          />
        ))}
        <path d={area} className="dcChartArea" />
        <path d={line} className="dcChartLine" vectorEffect="non-scaling-stroke" />
        {points.map((point, index) => (
          <g key={point.day.key}>
            <rect
              x={point.x - step / 2}
              y={padTop}
              width={Math.max(step, 6)}
              height={plot}
              fill="transparent"
              onMouseEnter={(event) => tip.show(event, point.day.key, [
                { label: t('dashCost'), value: money(point.day.cents) },
                { label: t('dashTokens'), value: formatTokens(point.day.tokens) },
              ])}
              onMouseLeave={tip.hide}
            />
            {valueOf(point.day) > 0
              ? <circle cx={point.x} cy={point.y} r={2.2} className="dcChartDot" />
              : null}
            {labels && index % tickStep === 0
              ? (
                  <text x={point.x} y={height - 6} textAnchor="middle" className="dcChartTick">
                    {dayShort(point.day.key)}
                  </text>
                )
              : null}
          </g>
        ))}
      </svg>
      {tip.node}
    </div>
  )
}

/** A tiny inline trend for table rows. */
export function Sparkline({ days, metric, width = 96, height = 26 }: {
  days: readonly DayBucket[]
  metric: 'cents' | 'tokens'
  width?: number
  height?: number
}) {
  const values = days.map(day => (metric === 'cents' ? day.cents : day.tokens))
  const peak = Math.max(1, ...values)
  const step = values.length <= 1 ? 0 : (width - 4) / (values.length - 1)
  const path = values.map((value, index) => `${index === 0 ? 'M' : 'L'} ${(2 + index * step).toFixed(1)} ${(height - 3 - (value / peak) * (height - 6)).toFixed(1)}`).join(' ')
  return (
    <svg className="dcSpark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      <path d={path} />
    </svg>
  )
}

interface HeatGridProps {
  days: readonly DayBucket[]
  metric: 'cents' | 'tokens'
  money: (cents: number) => string
  formatTokens: (tokens: number) => string
}

/** The analysis heatmap: a Monday-first month calendar over the range. */
export function HeatGrid({ days, metric, money, formatTokens }: HeatGridProps) {
  const tip = useHoverTip()
  if (days.length === 0) return <p className="dc-dashEmpty">{t('dashNoData')}</p>
  const byKey = new Map(days.map(day => [day.key, day]))
  const dayMs = (key: string): number => Date.parse(`${key}T00:00:00Z`)
  const shift = (key: string, by: number): string => new Date(dayMs(key) + by * 86_400_000).toISOString().slice(0, 10)
  const first = days[0]!.key
  const last = days.at(-1)!.key
  const firstMonday = shift(first, -((new Date(dayMs(first)).getUTCDay() + 6) % 7))
  const lastSunday = shift(last, 6 - ((new Date(dayMs(last)).getUTCDay() + 6) % 7))
  const valueOf = (day: DayBucket): number => (metric === 'cents' ? day.cents : day.tokens)
  const peak = Math.max(1, ...days.map(valueOf))
  const levelOf = (day: DayBucket): number => {
    const value = valueOf(day)
    if (value <= 0) return 0
    const ratio = value / peak
    return ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1
  }
  const weeks: string[][] = []
  for (let start = firstMonday; start <= lastSunday; start = shift(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_unused, index) => shift(start, index)))
  }
  return (
    <div className="dcHeat">
      <div className="dcHeatWeekdays" aria-hidden="true">
        {Array.from({ length: 7 }, (_unused, index) => <span key={index}>{t(`weekday_${index + 1}`)}</span>)}
      </div>
      <div className="dcHeatGrid2" aria-hidden="true">
        {weeks.flatMap(week => week.map((key) => {
          const day = byKey.get(key)
          if (day === undefined) return <span key={key} className="dcHeatCell" data-level="pad" />
          return (
            <span
              key={key}
              className="dcHeatCell"
              data-level={levelOf(day)}
              onMouseEnter={(event) => tip.show(event, day.key, [
                { label: t('dashCost'), value: money(day.cents) },
                { label: t('dashTokens'), value: formatTokens(day.tokens) },
              ])}
              onMouseLeave={tip.hide}
            >
              <em>{Number(day.key.slice(8, 10))}</em>
            </span>
          )
        }))}
      </div>
      <div className="dcHeatMeta">
        <span>{days[0]!.key}</span>
        <span className="dcHeatLegend" aria-hidden="true">
          {t('dashLess')}
          {[0, 1, 2, 3, 4].map(level => <span key={level} className="dcHeatCell" data-level={level} />)}
          {t('dashMore')}
        </span>
        <span>{days.at(-1)!.key}</span>
      </div>
      {tip.node}
    </div>
  )
}

/** A two/three-segment share ring with the main share in the centre. */
export function Donut({ main, sub, subLabel }: { main: number; sub: number; subLabel?: string }) {
  const subName = subLabel ?? t('dashSubagent')
  const total = main + sub
  const mainShare = percent(main, total)
  const radius = 34
  const circumference = 2 * Math.PI * radius
  return (
    <div className="dcDonut">
      <svg viewBox="0 0 92 92" role="img">
        <circle cx="46" cy="46" r={radius} className="dcDonutTrack" />
        <circle
          cx="46" cy="46" r={radius} className="dcDonutSub"
          strokeDasharray={`${(1 - mainShare) * circumference} ${circumference}`}
          strokeDashoffset={-mainShare * circumference}
        />
        <circle
          cx="46" cy="46" r={radius} className="dcDonutMain"
          strokeDasharray={`${mainShare * circumference} ${circumference}`}
        />
        <text x="46" y="43" textAnchor="middle" className="dcDonutValue">{Math.round(mainShare * 100)}%</text>
        <text x="46" y="58" textAnchor="middle" className="dcDonutLabel">{t('dashMainSession')}</text>
      </svg>
      <div className="dcDonutLegend">
        <span><i data-kind="main" />{t('dashMainSession')}</span>
        <span><i data-kind="sub" />{subName} {Math.round((1 - mainShare) * 100)}%</span>
      </div>
    </div>
  )
}

/** A horizontal stacked share bar. */
export function SplitBar({ parts }: { parts: Array<{ label: string; value: number; tone?: string }> }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0)
  return (
    <div className="dcSplit">
      <div className="dcSplitBar" aria-hidden="true">
        {parts.map(part => (
          <span
            key={part.label}
            data-tone={part.tone}
            style={{ width: `${percent(part.value, total) * 100}%` }}
          />
        ))}
      </div>
      <div className="dcSplitLegend">
        {parts.map(part => (
          <span key={part.label}><i data-tone={part.tone} />{part.label}</span>
        ))}
      </div>
    </div>
  )
}

interface RangePillsProps<T extends string> {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
}

export function RangePills<T extends string>({ value, options, onChange }: RangePillsProps<T>) {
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

/** An invisible hit band used by custom tables/charts. */
export function hoverBind(
  show: ReturnType<typeof useHoverTip>['show'],
  hide: () => void,
  title: string,
  rows: TipRow[],
): { onMouseEnter: (event: ReactMouseEvent) => void; onMouseLeave: () => void } {
  return {
    onMouseEnter: (event) => { show(event, title, rows) },
    onMouseLeave: hide,
  }
}
