/**
 * A styled date field: a pill button that opens the dashboard's own calendar.
 *
 * The native `<input type="date">` picker cannot be themed — it renders the
 * browser's chrome, which is the one surface that looked foreign inside the
 * panel. This component keeps the same value contract (`YYYY-MM-DD`) and
 * reimplements the popover with the panel's tokens: month navigation, a
 * Monday-first grid, and 清除 / 今天 actions.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../../locale.ts'
import { localDay } from './util.ts'

interface DateFieldProps {
  value: string
  /** Inclusive lower bound, `YYYY-MM-DD`. */
  min?: string | undefined
  /** Inclusive upper bound, `YYYY-MM-DD`. */
  max?: string | undefined
  onChange: (value: string) => void
  ariaLabel?: string
}

/** Monday-first weekday initials, from the active locale. */
function weekdayLabels(): string[] {
  return Array.from({ length: 7 }, (_unused, index) => t(`weekday_${index + 1}`))
}

/** One month's display name, from the active locale. */
function monthLabel(monthNumber: number): string {
  return t(`month_${monthNumber}`)
}

/** `2026-11` → the first day of the next month. */
function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number) as [number, number]
  const at = new Date(Date.UTC(year, month - 1 + delta, 1))
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Days in a `YYYY-MM` month. */
function daysInMonth(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Monday-first weekday index (`0`…`6`) for the month's first day. */
function firstWeekday(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number) as [number, number]
  return (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7
}

/** One calendar cell: a day key, or null for the leading/trailing blanks. */
type Cell = string | null

function cellsOf(monthKey: string): Cell[] {
  const total = daysInMonth(monthKey)
  const lead = firstWeekday(monthKey)
  const cells: Cell[] = Array.from({ length: lead }, () => null)
  for (let day = 1; day <= total; day += 1) {
    cells.push(`${monthKey}-${String(day).padStart(2, '0')}`)
  }
  // Pad to whole weeks so the grid's row height stays uniform.
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

/** `2026-11-11` → `2026/11/11`. */
function displayOf(key: string): string {
  return key.replaceAll('-', '/')
}

/**
 * A date field with the panel's own calendar popover.
 * @param props - the day key, optional bounds, and the change sink.
 */
export function DateField({ value, min, max, onChange, ariaLabel }: DateFieldProps) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(() => value.slice(0, 7))
  const root = useRef<HTMLDivElement | null>(null)

  // Reopening lands on the selected day's month, not wherever the last visit
  // scrolled to.
  useEffect(() => {
    if (open) setMonth(value.slice(0, 7))
  }, [open, value])

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event: MouseEvent): void => {
      if (root.current !== null && !root.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const cells = useMemo(() => cellsOf(month), [month])
  const today = localDay()
  const [year, monthNumber] = month.split('-').map(Number) as [number, number]

  const pick = (day: string): void => {
    if (min !== undefined && day < min) return
    if (max !== undefined && day > max) return
    onChange(day)
    setOpen(false)
  }

  const inBounds = (day: string): boolean =>
    (min === undefined || day >= min) && (max === undefined || day <= max)

  return (
    <div className="dcDateField" ref={root}>
      <button
        type="button"
        className="dcDateBtn"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => { setOpen(current => !current) }}
      >
        <span className="dcDateBtnText">{displayOf(value)}</span>
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <rect x="2.4" y="3.2" width="11.2" height="10.4" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M2.4 6.6h11.2M5.4 1.9v2.6M10.6 1.9v2.6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </button>

      {open
        ? (
            <div className="dcDatePop" role="dialog" aria-label={ariaLabel}>
              <div className="dcDatePopHead">
                <button type="button" className="dcDateNav" aria-label={t('dashPrevMonth')} onClick={() => { setMonth(shiftMonth(month, -1)) }}>‹</button>
                <span className="dcDatePopTitle">{t('dateMonthTitle', { year, month: monthLabel(monthNumber) })}</span>
                <button type="button" className="dcDateNav" aria-label={t('dashNextMonth')} onClick={() => { setMonth(shiftMonth(month, 1)) }}>›</button>
              </div>
              <div className="dcDateGrid">
                {weekdayLabels().map((day, index) => <span key={index} className="dcDateWeekday">{day}</span>)}
                {cells.map((cell, index) => {
                  if (cell === null) return <span key={`blank-${index}`} className="dcDateBlank" />
                  const allowed = inBounds(cell)
                  const day = Number(cell.slice(8, 10))
                  return (
                    <button
                      key={cell}
                      type="button"
                      className="dcDateCell"
                      data-selected={cell === value ? 'true' : undefined}
                      data-today={cell === today ? 'true' : undefined}
                      disabled={!allowed}
                      onClick={() => { pick(cell) }}
                    >
                      {day}
                    </button>
                  )
                })}
              </div>
              <div className="dcDatePopFoot">
                <button type="button" className="dcDashLink" onClick={() => { setOpen(false) }}>{t('dashCancel')}</button>
                <button type="button" className="dcDashLink" onClick={() => { pick(today) }}>{t('dashToday')}</button>
              </div>
            </div>
          )
        : null}
    </div>
  )
}
