/**
 * Display formatting for the cost panel.
 *
 * Money arrives as integer cents in the price book's storage currency (the
 * built-in table is USD). The ledger's currency is the fact, so `formatMoney`
 * always prints that currency's own symbol. A CNY figure is a *reference*
 * beside it — `formatEstimate` — never a replacement.
 */

export type DisplayCurrency = 'CNY' | 'USD'

const SYMBOLS: Readonly<Record<DisplayCurrency, string>> = {
  CNY: '¥',
  USD: '$',
}

const amountFormat = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const tokenFormat = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

const countFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })

/**
 * Format integer cents in the currency they are denominated in.
 * @param cents - amount in the storage currency's cents.
 * @param currency - the currency those cents are denominated in.
 * @returns e.g. `¥1.23`, `$0.17`.
 */
export function formatMoney(cents: number, currency: DisplayCurrency): string {
  return `${SYMBOLS[currency]}${amountFormat.format(cents / 100)}`
}

/**
 * A CNY reference value beside a USD figure, clearly marked as an estimate.
 *
 * Only a USD amount gets one: a CNY rule set is already CNY, and printing a
 * second CNY number would be arithmetic that means nothing. The caller renders
 * this in parentheses next to `formatMoney`, never instead of it.
 *
 * @param cents - amount in the storage currency's cents.
 * @param currency - the currency those cents are denominated in.
 * @param rate - CNY units per USD; unset or unusable means "no estimate".
 * @returns e.g. `≈¥17.75`, or `undefined` when no estimate applies.
 */
export function formatEstimate(cents: number, currency: DisplayCurrency, rate?: number): string | undefined {
  if (currency !== 'USD' || !isUsableRate(rate)) return undefined
  return `≈¥${amountFormat.format((cents / 100) * rate)}`
}

/** A display rate only means something when it converts at a positive rate. */
export function isUsableRate(displayRate: number | undefined): displayRate is number {
  return displayRate !== undefined && Number.isFinite(displayRate) && displayRate > 0
}

/** Append a unit to a 1-decimal value, dropping a trailing `.0`. */
function withUnit(value: number, unit: string): string {
  const text = tokenFormat.format(value)
  return `${text.endsWith('.0') ? text.slice(0, -2) : text}${unit}`
}

/**
 * Abbreviate a token count: `999`, `12.3K`, `1.2M`.
 * @param n - token count.
 */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const magnitude = Math.abs(n)
  // 999,950 K-scales to 1000.0K; carry it into M instead of printing "1000K".
  if (magnitude >= 999_950) return withUnit(n / 1_000_000, 'M')
  if (magnitude >= 1_000) return withUnit(n / 1_000, 'K')
  return countFormat.format(n)
}

/**
 * Format a share of a total as a whole percentage.
 * @param part - the share.
 * @param total - the denominator; zero (or non-finite) yields `0%`.
 */
export function formatPercent(part: number, total: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return '0%'
  return `${Math.round((part / total) * 100)}%`
}
