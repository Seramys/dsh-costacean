/**
 * Rollup: price attributed records and cut them into summary dimensions.
 *
 * ## Money rules (load-bearing)
 *
 * - `totalCents` comes only from each record's own `tokens`. Every dimension
 *   bucket (`byWorkspace` / `byPreset` / `byModel` / `bySource`) is the *same*
 *   money cut a different way, so their sums add up to the total.
 * - `byTool` is a second cut of the input tokens already charged on the record:
 *   a tool share is the extra input the following step picked up, not extra
 *   spend. It must never be added to `totalCents`, or the same tokens would be
 *   billed twice.
 * - A share carries no route or time of its own, so it is priced with the
 *   **owning record's** `provider` / `model` / `startedAt` (including any
 *   off-peak multiplier that `resolve` applied for that instant).
 * - A record whose route has no rule is counted in `unpriced` and charged 0,
 *   but its tokens still appear in the token columns (including `byTool`):
 *   the session did happen, only the price is unknown.
 * - All money is in the price book's single `storageCurrency`. The book
 *   converts foreign-currency rules when built, so no mixed-currency sum can
 *   reach this module; `Summary.currency` is therefore just that currency.
 * - `ResolvedPrice.historical` (a cold session older than every rule) is a
 *   real estimate. Such records are folded into `estimated`, together with
 *   records the ledger already flagged, so the UI can label the figure instead
 *   of pretending it is exact.
 *
 * Amounts are integer cents: `Math.round(cost * 100)` per record (and per
 * share), summed as integers so no sub-cent drift accumulates.
 *
 * The module is a pure function: no I/O, no runtime dependencies beyond the
 * price book helpers, and it never mutates its input.
 */

import type { AttributedRecord } from './attributor.ts'
import type { Currency, PriceBook } from './pricebook.ts'
import { costOf } from './pricebook.ts'
import type { NormalizedTokens } from './pricebook.ts'

export type { Currency } from './pricebook.ts'

export interface Bucket {
  key: string
  cents: number
  tokens: number
}

/** One day in the ascending timeline; same shape as a regular bucket. */
export type DayBucket = Bucket

export interface Summary {
  /** Priced spend from record `tokens` only; never includes `byTool`. */
  totalCents: number
  /** The price book's storage currency; every record was quoted in it. */
  currency: Currency
  /**
   * Local hour-of-day buckets (`00`..`23`), ascending, present only when the
   * aggregate was asked for them (`AggregateOptions.byHour`). The day window
   * uses this for the home page's "today" line chart.
   */
  byHour?: DayBucket[]
  /** Full `cwd`, not the display basename (`workspaceOf` is for the UI). */
  byWorkspace: Bucket[]
  byPreset: Bucket[]
  /**
   * `provider\0model`, so ids containing `/` cannot collide. The NUL
   * separator cannot occur in a provider or model id.
   */
  byModel: Bucket[]
  /** A dimensional split of the record input tokens, not extra spend. */
  byTool: Bucket[]
  bySource: Bucket[]
  /** Ascending by calendar day in the configured timezone. */
  byDay: DayBucket[]
  /** Records no price rule matched. Their tokens are still in the buckets. */
  unpriced: number
  /**
   * True when any amount or token count is an estimate (see money rules).
   * Additive to the brief's contract and always set by `aggregate`; declared
   * optional so callers that only hand-build a Summary (routes, fixtures) do
   * not have to invent it.
   */
  estimated?: boolean
  /** Set when `opts.timezone` is not a valid IANA zone and UTC was used. */
  timezoneFallback?: true
}

export interface AggregateOptions {
  /** IANA zone used for `byDay` bucketing, independent of the host zone. */
  timezone: string
  /**
   * Also bucket the records by local hour of day. Only the day window asks
   * for this; on a month or all-history window the hours of different days
   * would collapse into one meaningless series.
   */
  byHour?: boolean
}

const NO_PRESET = '(none)'
const FALLBACK_TIMEZONE = 'UTC'

interface Accumulator {
  cents: number
  tokens: number
}

/**
 * Aggregate attributed records into price and token buckets.
 * @param records - attributed usage records in any order.
 * @param price - price book; each record is resolved at its own `startedAt`.
 * @param opts - timezone used for `byDay` keys.
 */
export function aggregate(
  records: readonly AttributedRecord[],
  price: PriceBook,
  opts: AggregateOptions,
): Summary {
  const byWorkspace = new Map<string, Accumulator>()
  const byPreset = new Map<string, Accumulator>()
  const byModel = new Map<string, Accumulator>()
  const byTool = new Map<string, Accumulator>()
  const bySource = new Map<string, Accumulator>()
  const byDay = new Map<string, Accumulator>()
  const byHour = opts.byHour === true ? new Map<string, Accumulator>() : undefined
  const zone = safeTimezone(opts.timezone)
  let totalCents = 0
  let unpriced = 0
  let estimated = false

  for (const record of records) {
    // Long-context tiers grade the prompt side: everything the model read.
    const contextTokens = record.tokens.input + record.tokens.cacheRead + record.tokens.cacheWrite
    const resolved = price.resolve(record.provider, record.model, record.startedAt, contextTokens)
    const tokens = totalTokens(record.tokens)
    // `record.tokens` is already normalized by the ledger; repricing through
    // `normalizeTokens` would need the raw wire counts and would be wrong here.
    const cents = resolved === undefined ? 0 : Math.round(costOf(record.tokens, resolved) * 100)

    if (record.estimated || resolved?.historical === true) estimated = true
    if (resolved === undefined) unpriced += 1
    else totalCents += cents

    // Tokens are recorded even when the route is unpriced: the usage is real,
    // only its money value is unknown.
    add(byWorkspace, record.cwd, cents, tokens)
    add(byPreset, presetKey(record.preset), cents, tokens)
    add(byModel, modelKey(record.provider, record.model), cents, tokens)
    add(bySource, record.source, cents, tokens)
    add(byDay, dayKey(record.startedAt, zone.timezone), cents, tokens)
    if (byHour !== undefined) add(byHour, hourKey(record.startedAt, zone.timezone), cents, tokens)

    // Every share is a cut of the record's own input tokens, priced with the
    // record's route and instant. An unpriced route still contributes its real
    // tokens at 0 cents, matching the record buckets.
    for (const share of record.toolShares) {
      const shareTokens: NormalizedTokens = {
        input: share.tokens,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
      }
      const shareCents = resolved === undefined
        ? 0
        : Math.round(costOf(shareTokens, resolved) * 100)
      add(byTool, share.tool, shareCents, share.tokens)
    }
  }

  const summary: Summary = {
    totalCents,
    currency: price.storageCurrency,
    byWorkspace: sortBuckets(byWorkspace),
    byPreset: sortBuckets(byPreset),
    byModel: sortBuckets(byModel),
    byTool: sortBuckets(byTool),
    bySource: sortBuckets(bySource),
    byDay: sortDays(byDay),
    unpriced,
    estimated,
  }
  if (byHour !== undefined) summary.byHour = sortDays(byHour)
  if (zone.fallback) summary.timezoneFallback = true
  return summary
}

/** Empty and missing presets both land in one bucket instead of an empty key. */
function presetKey(preset: string | undefined): string {
  return preset === undefined || preset === '' ? NO_PRESET : preset
}

/** NUL cannot appear in a provider or model id, so the key is unambiguous. */
function modelKey(provider: string, model: string): string {
  return `${provider}\u0000${model}`
}

/**
 * Validate the requested IANA zone once, before any record is bucketed, and
 * fall back to UTC instead of letting `RangeError` abort the whole summary.
 */
function safeTimezone(timezone: string): { timezone: string; fallback: boolean } {
  try {
    dayKey(0, timezone)
    return { timezone, fallback: false }
  } catch {
    return { timezone: FALLBACK_TIMEZONE, fallback: true }
  }
}

/** Sum a record's four buckets into one token figure. */
export function totalTokens(tokens: NormalizedTokens): number {
  return tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite
}

function add(target: Map<string, Accumulator>, key: string, cents: number, tokens: number): void {
  const bucket = target.get(key)
  if (bucket === undefined) {
    target.set(key, { cents, tokens })
    return
  }
  bucket.cents += cents
  bucket.tokens += tokens
}

/** Spending order: biggest first, ties by key ascending. */
function sortBuckets(map: ReadonlyMap<string, Accumulator>): Bucket[] {
  return [...map]
    .map(([key, value]) => ({ key, cents: value.cents, tokens: value.tokens }))
    .sort((left, right) => right.cents - left.cents || compareKeys(left.key, right.key))
}

/** Calendar order; `YYYY-MM-DD` sorts lexicographically. */
function sortDays(map: ReadonlyMap<string, Accumulator>): DayBucket[] {
  return [...map]
    .map(([key, value]) => ({ key, cents: value.cents, tokens: value.tokens }))
    .sort((left, right) => compareKeys(left.key, right.key))
}

/** Code-unit comparison: stable across locales, unlike `localeCompare`. */
function compareKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

const dayFormats = new Map<string, Intl.DateTimeFormat>()

/**
 * `YYYY-MM-DD` for an instant in `timezone`.
 *
 * `en-CA` formats as `YYYY-MM-DD`; an explicit zone is used instead of
 * hand-rolled offsets so DST and zone database updates stay authoritative.
 */
export function dayKey(at: number, timezone: string): string {
  let format = dayFormats.get(timezone)
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    dayFormats.set(timezone, format)
  }
  return format.format(new Date(at))
}

const hourFormats = new Map<string, Intl.DateTimeFormat>()

/**
 * `00`..`23` local hour for an instant in `timezone`, zero-padded so the
 * series sorts and indexes like the other bucket keys.
 * @param at - epoch milliseconds.
 * @param timezone - IANA zone.
 */
export function hourKey(at: number, timezone: string): string {
  let format = hourFormats.get(timezone)
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      hourCycle: 'h23',
    })
    hourFormats.set(timezone, format)
  }
  const hour = format.format(new Date(at))
  return hour.length === 1 ? `0${hour}` : hour
}
