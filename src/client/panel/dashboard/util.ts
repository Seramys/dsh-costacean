/** Small shared helpers for the cost dashboard pages. */
import type { BudgetFocus, PeriodTotals, Totals } from '../../../budget.ts'
import type { SessionRow } from '../../../insights.ts'
import type { Bucket, Summary } from '../../../rollup.ts'

export type PageId = 'overview' | 'analysis' | 'sessions' | 'tools' | 'budget' | 'prices' | 'settings'

export const PAGE_IDS: readonly PageId[] = ['overview', 'analysis', 'sessions', 'tools', 'budget', 'prices', 'settings']

export type Metric = 'cents' | 'tokens'

const DAY_MS = 86_400_000

/** Basename for `/`- and `\`-separated paths, without touching the disk. */
export function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return cut === -1 ? trimmed : trimmed.slice(cut + 1)
}

/** Split a `provider\u0000model` bucket key; malformed keys stay whole. */
export function splitModelKey(key: string): { provider?: string; model: string } {
  const parts = key.split('\u0000')
  const provider = parts[0]
  if (parts.length < 2 || provider === undefined) return { model: key }
  return { provider, model: parts.slice(1).join('\u0000') }
}

/** A workspace's display name plus the full cwd for a tooltip. */
export function workspaceOf(key: string): { name: string; full: string } {
  const name = basename(key)
  return { name: name === '' ? key : name, full: key }
}

export function shortId(id: string, length = 10): string {
  return id.length <= length ? id : `${id.slice(0, length)}…`
}

export function percent(part: number, total: number): number {
  return total <= 0 ? 0 : Math.max(0, Math.min(1, part / total))
}

export function percentText(part: number, total: number): string {
  const value = percent(part, total) * 100
  if (value <= 0) return '0%'
  if (value < 1) return '<1%'
  return `${Math.round(value)}%`
}

/** Local calendar day as `YYYY-MM-DD`. */
export function localDay(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDays(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

export function startOfWeek(key: string): string {
  const at = new Date(`${key}T00:00:00Z`)
  const monday = (at.getUTCDay() + 6) % 7
  return addDays(key, -monday)
}

export function startOfMonth(key: string): string {
  return `${key.slice(0, 7)}-01`
}

/** `12/09` — compact axis label. */
export function dayShort(key: string): string {
  return `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`
}

/** A readable local date-time for a call/step row. */
export function timeText(at: number): string {
  const date = new Date(at)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${month}/${day} ${hours}:${minutes}`
}

/** An ISO day from a timestamp (local zone). */
export function dayOf(at: number): string {
  return localDay(new Date(at))
}

export function bucketValue(bucket: Bucket, metric: Metric): number {
  return metric === 'cents' ? bucket.cents : bucket.tokens
}

/** Sort a list of buckets by the chosen metric, biggest first. */
export function sortBuckets(buckets: readonly Bucket[], metric: Metric): Bucket[] {
  return [...buckets].sort((left, right) => bucketValue(right, metric) - bucketValue(left, metric))
}

/** Safe divide for averages. */
export function average(total: number, count: number): number {
  return count <= 0 ? 0 : total / count
}

/** A null-prototype bucket map, so a key literally named `__proto__` is safe. */
function emptyTotals(): Record<string, PeriodTotals> {
  return Object.create(null) as Record<string, PeriodTotals>
}

function addPeriod(
  target: Record<string, PeriodTotals>,
  key: string,
  period: 'day' | 'month',
  cents: number,
): void {
  const entry = target[key] ?? { day: 0, month: 0 }
  entry[period] = cents
  target[key] = entry
}

/**
 * Build the exact view `evaluateBudget` grades.
 *
 * The Overview hero and the Budgets page must use the same day/month windows as
 * the summaries they display; a session rule needs the session list's new
 * `dayCents` / `monthCents` counters, supplied by the host from the same
 * windows. Anything missing is zero, which grades a rule as quiet rather than
 * borrowing an all-time figure.
 */
export function totalsOf(
  day: Summary | undefined,
  month: Summary | undefined,
  sessions: readonly SessionRow[] = [],
): Totals {
  const byWorkspace = emptyTotals()
  const byPreset = emptyTotals()
  const bySession = emptyTotals()
  for (const bucket of day?.byWorkspace ?? []) addPeriod(byWorkspace, bucket.key, 'day', bucket.cents)
  for (const bucket of month?.byWorkspace ?? []) addPeriod(byWorkspace, bucket.key, 'month', bucket.cents)
  for (const bucket of day?.byPreset ?? []) addPeriod(byPreset, bucket.key, 'day', bucket.cents)
  for (const bucket of month?.byPreset ?? []) addPeriod(byPreset, bucket.key, 'month', bucket.cents)
  for (const row of sessions) bySession[row.id] = { day: row.dayCents ?? 0, month: row.monthCents ?? 0 }
  return {
    globalDayCents: day?.totalCents ?? 0,
    globalMonthCents: month?.totalCents ?? 0,
    bySession,
    byWorkspace,
    byPreset,
  }
}

/** The budget focus named by one session row, when the dashboard has one. */
export function focusOf(session: Pick<SessionRow, 'id' | 'cwd' | 'preset'> | undefined): BudgetFocus {
  if (session === undefined) return {}
  return {
    session: session.id,
    ...(session.cwd === '' ? {} : { workspace: session.cwd }),
    ...(session.preset === undefined ? {} : { preset: session.preset }),
  }
}
