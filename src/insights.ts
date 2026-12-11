/**
 * Insight cuts over the attributed records: per-record pricing, range
 * analysis, session ledgers and tool attribution.
 *
 * The summary endpoint answers "how much in total". These builders answer the
 * questions the dashboard's Analysis / Sessions / Tools pages ask, without
 * changing the Summary contract:
 *
 * - every record is priced once, with its own four-bucket cost, off-peak flag
 *   and cache-saving estimate;
 * - a range is folded into days, hours, models, workspaces, sources, depth,
 *   cache and peak/off-peak buckets;
 * - sessions and tools keep their step/call ledgers so the UI can drill down.
 *
 * All money is integer cents in the price book's storage currency; a record
 * with no matching price contributes its tokens at 0 cents and is counted as
 * unpriced, exactly as the summary does. The module is pure: no I/O.
 */
import type { AttributedRecord } from './attributor.ts'
import type { PeriodTotals } from './budget.ts'
import type { PriceBook, WindowKind } from './pricebook.ts'
import { costOf } from './pricebook.ts'
import { dayKey, hourKey, totalTokens } from './rollup.ts'
import type { Bucket, DayBucket } from './rollup.ts'

const DAY_MS = 86_400_000
const MAX_RANGE_DAYS = 400

/** One priced record plus the diagnostics the drill-down pages need. */
export interface PricedRecord extends AttributedRecord {
  /** Local calendar day in the configured zone. */
  day: string
  /** Local hour-of-day in the configured zone, `00`..`23`. */
  hour: string
  cents: number
  inputCents: number
  outputCents: number
  cacheReadCents: number
  cacheWriteCents: number
  /** What the cache-read tokens would have cost at the full input rate. */
  cacheSavedCents: number
  /** Set when a price window applied: `peak` for a surcharge, `discount` for a discount. */
  windowKind?: WindowKind
  /** True when the instant predates every rule, so the closed rule is an estimate. */
  historical: boolean
  unpriced: boolean
  /**
   * True when the rates came from the bundled catalogue rather than a rule the
   * user or deployment configured. The panel labels these so a shipped
   * snapshot is never mistaken for a rate the user set.
   */
  fromCatalog: boolean
  /**
   * The long-context tier that billed this record, when one applied. Absent for
   * a flat-priced call; a step showing a higher rate than its model's list
   * price is explained by this.
   */
  tierSize?: number
  toolShares: Array<{ tool: string; tokens: number; cents: number }>
}

export function isValidDay(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false
  const [year, month, day] = key.split('-').map(Number) as [number, number, number]
  const at = Date.UTC(year, month - 1, day)
  const date = new Date(at)
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function shiftDay(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Price every record once; invalid timestamps are dropped like the summary. */
export function priceRecords(
  records: readonly AttributedRecord[],
  book: PriceBook,
  timezone: string,
): PricedRecord[] {
  const out: PricedRecord[] = []
  for (const record of records) {
    let day: string
    let hour: string
    try {
      day = dayKey(record.startedAt, timezone)
      hour = hourKey(record.startedAt, timezone)
    } catch {
      continue
    }
    // Long-context tiers are graded on the prompt side: what the model had to
    // read, i.e. everything but its own output.
    const contextTokens = record.tokens.input + record.tokens.cacheRead + record.tokens.cacheWrite
    const resolved = book.resolve(record.provider, record.model, record.startedAt, contextTokens)
    const tokens = record.tokens
    let cents = 0
    let inputCents = 0
    let outputCents = 0
    let cacheReadCents = 0
    let cacheWriteCents = 0
    let cacheSavedCents = 0
    if (resolved !== undefined) {
      cents = Math.round(costOf(tokens, resolved) * 100)
      inputCents = Math.round(costOf({ input: tokens.input, output: 0, cacheRead: 0, cacheWrite: 0 }, resolved) * 100)
      outputCents = Math.round(costOf({ input: 0, output: tokens.output, cacheRead: 0, cacheWrite: 0 }, resolved) * 100)
      cacheReadCents = Math.round(costOf({ input: 0, output: 0, cacheRead: tokens.cacheRead, cacheWrite: 0 }, resolved) * 100)
      cacheWriteCents = Math.round(costOf({ input: 0, output: 0, cacheRead: 0, cacheWrite: tokens.cacheWrite }, resolved) * 100)
      const fullRead = (tokens.cacheRead * resolved.perMillion.input) / 1_000_000
      cacheSavedCents = Math.max(0, Math.round((fullRead - tokens.cacheRead * resolved.perMillion.cacheRead / 1_000_000) * 100))
    }
    const shares = resolved === undefined
      ? record.toolShares.map(share => ({ tool: share.tool, tokens: share.tokens, cents: 0 }))
      : record.toolShares.map(share => ({
        tool: share.tool,
        tokens: share.tokens,
        cents: Math.round(costOf({ input: share.tokens, output: 0, cacheRead: 0, cacheWrite: 0 }, resolved) * 100),
      }))
    out.push({
      ...record,
      day,
      hour,
      cents,
      inputCents,
      outputCents,
      cacheReadCents,
      cacheWriteCents,
      cacheSavedCents,
      ...(resolved?.windowKind === undefined ? {} : { windowKind: resolved.windowKind }),
      historical: resolved?.historical === true,
      unpriced: resolved === undefined,
      fromCatalog: resolved?.origin === 'catalog',
      ...(resolved?.tierSize === undefined ? {} : { tierSize: resolved.tierSize }),
      toolShares: shares,
    })
  }
  return out
}

export interface Analysis {
  from: string
  to: string
  days: DayBucket[]
  hours: Bucket[]
  byModel: Bucket[]
  byWorkspace: Bucket[]
  bySource: Bucket[]
  totalCents: number
  totalTokens: number
  activeDays: number
  records: number
  unpriced: number
  estimated: boolean
  cache: {
    readTokens: number
    writeTokens: number
    readCents: number
    writeCents: number
    savedCents: number
    hitRate: number
  }
  /**
   * Busy/quiet split. `peakCents` is every hour that is not discounted (normal
   * hours plus any surcharge window), `offPeakCents` is discounted spend.
   * `mode` says which special windows the matched rules actually used, so the
   * UI can label a surcharge as a surcharge instead of promising a discount.
   * `surchargeCents` isolates the surcharged part for `mode: 'peak'`.
   */
  peak: {
    peakCents: number
    offPeakCents: number
    peakTokens: number
    offPeakTokens: number
    mode: 'peak' | 'discount' | 'mixed' | 'none'
    surchargeCents: number
    surchargeTokens: number
  }
  depth: { mainCents: number; subagentCents: number; mainTokens: number; subagentTokens: number }
}

interface Acc {
  cents: number
  tokens: number
}

function add(map: Map<string, Acc>, key: string, cents: number, tokens: number): void {
  const bucket = map.get(key)
  if (bucket === undefined) map.set(key, { cents, tokens })
  else {
    bucket.cents += cents
    bucket.tokens += tokens
  }
}

function sorted(map: ReadonlyMap<string, Acc>): Bucket[] {
  return [...map].map(([key, value]) => ({ key, cents: value.cents, tokens: value.tokens }))
    .sort((left, right) => right.cents - left.cents || left.key.localeCompare(right.key))
}

/** Fold priced records into one analysis window. */
export function buildAnalysis(
  records: readonly PricedRecord[],
  from: string,
  to: string,
  timezone: string,
): Analysis {
  let start = from <= to ? from : to
  const end = from <= to ? to : from
  // The host validates dates but not their distance: a client could ask for a
  // century and make the day loop (and the payload) enormous. Keep the most
  // recent MAX_RANGE_DAYS window, which is longer than any retained history.
  if (shiftDay(start, MAX_RANGE_DAYS - 1) < end) start = shiftDay(end, -(MAX_RANGE_DAYS - 1))
  const daysByKey = new Map<string, Acc>()
  const hoursByKey = new Map<string, Acc>()
  const byModel = new Map<string, Acc>()
  const byWorkspace = new Map<string, Acc>()
  const bySource = new Map<string, Acc>()
  let totalCents = 0
  let totalTokens = 0
  let activeDays = 0
  let counted = 0
  let unpriced = 0
  let estimated = false
  let inputTokens = 0
  const cache = { readTokens: 0, writeTokens: 0, readCents: 0, writeCents: 0, savedCents: 0, hitRate: 0 }
  const peak = {
    peakCents: 0,
    offPeakCents: 0,
    peakTokens: 0,
    offPeakTokens: 0,
    surchargeCents: 0,
    surchargeTokens: 0,
  }
  const depth = { mainCents: 0, subagentCents: 0, mainTokens: 0, subagentTokens: 0 }
  const sawWindow = new Set<WindowKind>()

  for (const record of records) {
    if (record.day < start || record.day > end) continue
    counted += 1
    const tokens = record.tokens
    const count = tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite
    totalCents += record.cents
    totalTokens += count
    if (record.unpriced) unpriced += 1
    if (record.estimated || record.historical) estimated = true
    add(daysByKey, record.day, record.cents, count)
    add(hoursByKey, record.hour, record.cents, count)
    add(byModel, `${record.provider}\u0000${record.model}`, record.cents, count)
    add(byWorkspace, record.cwd, record.cents, count)
    add(bySource, record.source, record.cents, count)
    inputTokens += tokens.input
    cache.readTokens += tokens.cacheRead
    cache.writeTokens += tokens.cacheWrite
    cache.readCents += record.cacheReadCents
    cache.writeCents += record.cacheWriteCents
    cache.savedCents += record.cacheSavedCents
    // "Peak" means every non-discounted hour; a discounted window fills the
    // off-peak one. The two add up to the range total. A surcharge window also
    // lands in `surchargeCents`, so the UI can show how much of the busy side
    // was actually the provider's premium.
    if (record.windowKind === 'discount') {
      peak.offPeakCents += record.cents
      peak.offPeakTokens += count
    } else {
      peak.peakCents += record.cents
      peak.peakTokens += count
      if (record.windowKind === 'peak') {
        peak.surchargeCents += record.cents
        peak.surchargeTokens += count
      }
    }
    if (record.windowKind !== undefined) sawWindow.add(record.windowKind)
    if (record.subagentDepth > 0) {
      depth.subagentCents += record.cents
      depth.subagentTokens += count
    } else {
      depth.mainCents += record.cents
      depth.mainTokens += count
    }
  }

  const days: DayBucket[] = []
  let cursor = start
  let guard = 0
  while (cursor <= end && guard < MAX_RANGE_DAYS) {
    const bucket = daysByKey.get(cursor)
    days.push({ key: cursor, cents: bucket?.cents ?? 0, tokens: bucket?.tokens ?? 0 })
    if ((bucket?.cents ?? 0) > 0 || (bucket?.tokens ?? 0) > 0) activeDays += 1
    cursor = shiftDay(cursor, 1)
    guard += 1
  }
  const hours: Bucket[] = []
  for (let hour = 0; hour < 24; hour += 1) {
    const key = String(hour).padStart(2, '0')
    const bucket = hoursByKey.get(key)
    hours.push({ key, cents: bucket?.cents ?? 0, tokens: bucket?.tokens ?? 0 })
  }
  // Share of the prompt-side tokens that were served from cache: read hits
  // over read hits plus fresh input. Output and writes are not prompt reads.
  cache.hitRate = cache.readTokens <= 0 ? 0 : cache.readTokens / Math.max(1, cache.readTokens + inputTokens)
  const mode = sawWindow.has('peak')
    ? (sawWindow.has('discount') ? 'mixed' as const : 'peak' as const)
    : (sawWindow.has('discount') ? 'discount' as const : 'none' as const)
  return {
    from: start,
    to: end,
    days,
    hours,
    byModel: sorted(byModel),
    byWorkspace: sorted(byWorkspace),
    bySource: sorted(bySource),
    totalCents,
    totalTokens,
    activeDays,
    records: counted,
    unpriced,
    estimated,
    cache,
    peak: { ...peak, mode },
    depth,
  }
}

export interface SessionRow {
  id: string
  cwd: string
  preset?: string
  models: string[]
  /** All-time spend. */
  cents: number
  /** Today's spend for this session, from the same day window as the summary. */
  dayCents: number
  /** This calendar month's spend for this session. */
  monthCents: number
  /** Today's tokens, so the cost/token metric stays inside one period. */
  dayTokens: number
  /** This calendar month's tokens. */
  monthTokens: number
  /** All-time tokens. */
  tokens: number
  steps: number
  startedAt: number
  lastAt: number
  estimated: boolean
  unpriced: number
  depth: number
  parentSessionId?: string
  /** True when the record count reached the host's per-session retention cap. */
  partial: boolean
}

interface SessionAcc extends SessionRow {
  modelSet: Set<string>
}

/**
 * Group priced records into the sessions list, sorted by spend.
 *
 * @param totals - per-session day/month cents from the same windows the
 *   summary uses; without them the period fields are `0`, which still keeps
 *   the all-time figure honest.
 * @param tokens - per-session day/month token counts for the same windows.
 */
export function buildSessionList(
  records: readonly PricedRecord[],
  maxRecords = 0,
  totals?: Readonly<Record<string, PeriodTotals>>,
  tokens?: Readonly<Record<string, { day: number; month: number }>>,
): SessionRow[] {
  const map = new Map<string, SessionAcc>()
  for (const record of records) {
    let row = map.get(record.sessionId)
    if (row === undefined) {
      row = {
        id: record.sessionId,
        cwd: record.cwd,
        ...(record.preset === undefined ? {} : { preset: record.preset }),
        models: [],
        cents: 0,
        dayCents: 0,
        monthCents: 0,
        dayTokens: 0,
        monthTokens: 0,
        tokens: 0,
        steps: 0,
        startedAt: record.startedAt,
        lastAt: record.settledAt,
        estimated: false,
        unpriced: 0,
        depth: record.subagentDepth,
        partial: false,
        modelSet: new Set(),
      }
      map.set(record.sessionId, row)
    }
    row.cents += record.cents
    row.tokens += record.tokens.input + record.tokens.output + record.tokens.cacheRead + record.tokens.cacheWrite
    row.steps += 1
    row.startedAt = Math.min(row.startedAt, record.startedAt)
    row.lastAt = Math.max(row.lastAt, record.settledAt)
    row.estimated ||= record.estimated || record.historical
    if (record.unpriced) row.unpriced += 1
    row.depth = Math.max(row.depth, record.subagentDepth)
    if (row.parentSessionId === undefined && record.parentSessionId !== undefined) row.parentSessionId = record.parentSessionId
    if (row.cwd === '' && record.cwd !== '') row.cwd = record.cwd
    if (row.preset === undefined && record.preset !== undefined) row.preset = record.preset
    row.modelSet.add(record.model)
  }
  return [...map.values()].map((row) => {
    const { modelSet, ...rest } = row
    const period = totals?.[row.id]
    const periodTokens = tokens?.[row.id]
    return {
      ...rest,
      models: [...modelSet],
      dayCents: period?.day ?? 0,
      monthCents: period?.month ?? 0,
      dayTokens: periodTokens?.day ?? 0,
      monthTokens: periodTokens?.month ?? 0,
      partial: maxRecords > 0 && rest.steps >= maxRecords,
    }
  }).sort((left, right) => right.cents - left.cents || right.lastAt - left.lastAt)
}

export interface SessionStep {
  turn: number
  step: number
  startedAt: number
  settledAt: number
  source: string
  provider: string
  model: string
  tokens: AttributedRecord['tokens']
  cents: number
  estimated: boolean
  /** The estimate comes from a close-out rule predating the usage instant. */
  historical: boolean
  /** The long-context tier that billed this step, when one applied. */
  tierSize?: number
  toolCalls: string[]
  toolShares: Array<{ tool: string; tokens: number; cents: number }>
  depth: number
}

export interface SessionDetail {
  session: SessionRow
  steps: SessionStep[]
  tools: Bucket[]
  sources: Bucket[]
}

/** One session's step ledger and per-tool cut. */
export function buildSessionDetail(
  records: readonly PricedRecord[],
  id: string,
  maxRecords = 0,
  totals?: Readonly<Record<string, PeriodTotals>>,
  tokens?: Readonly<Record<string, { day: number; month: number }>>,
): SessionDetail | undefined {
  const own = records.filter(record => record.sessionId === id)
  if (own.length === 0) return undefined
  const row = buildSessionList(own, maxRecords, totals, tokens)[0]!
  const tools = new Map<string, Acc>()
  const sources = new Map<string, Acc>()
  for (const record of own) {
    const count = record.tokens.input + record.tokens.output + record.tokens.cacheRead + record.tokens.cacheWrite
    add(sources, record.source, record.cents, count)
    for (const share of record.toolShares) add(tools, share.tool, share.cents, share.tokens)
  }
  return {
    session: row,
    steps: own
      .slice()
      .sort((left, right) => left.startedAt - right.startedAt || left.turn - right.turn || left.step - right.step)
      .map(record => ({
        turn: record.turn,
        step: record.step,
        startedAt: record.startedAt,
        settledAt: record.settledAt,
        source: record.source,
        provider: record.provider,
        model: record.model,
        tokens: record.tokens,
        cents: record.cents,
        estimated: record.estimated || record.historical,
        historical: record.historical,
        ...(record.tierSize === undefined ? {} : { tierSize: record.tierSize }),
        toolCalls: record.toolCalls,
        toolShares: record.toolShares,
        depth: record.subagentDepth,
      })),
    tools: sorted(tools),
    sources: sorted(sources),
  }
}

export interface ToolRow {
  tool: string
  cents: number
  tokens: number
  calls: number
  shares: number
  resultChars: number
  avgTokens: number
  avgResult: number
}

/** Tool ranking: cost, calls, average contributed input and result size. */
export function buildToolList(records: readonly PricedRecord[]): ToolRow[] {
  const map = new Map<string, ToolRow>()
  const ensure = (tool: string): ToolRow => {
    let row = map.get(tool)
    if (row === undefined) {
      row = { tool, cents: 0, tokens: 0, calls: 0, shares: 0, resultChars: 0, avgTokens: 0, avgResult: 0 }
      map.set(tool, row)
    }
    return row
  }
  for (const record of records) {
    for (const tool of record.toolCalls) ensure(tool).calls += 1
    if (record.resultLengths !== undefined) {
      for (const [tool, chars] of Object.entries(record.resultLengths)) ensure(tool).resultChars += chars
    }
    for (const share of record.toolShares) {
      const row = ensure(share.tool)
      row.cents += share.cents
      row.tokens += share.tokens
      row.shares += 1
    }
  }
  return [...map.values()].map(row => ({
    ...row,
    avgTokens: row.shares === 0 ? 0 : row.tokens / row.shares,
    avgResult: row.calls === 0 ? 0 : row.resultChars / row.calls,
  })).sort((left, right) => right.cents - left.cents || right.tokens - left.tokens)
}

export interface ToolCallRow {
  sessionId: string
  turn: number
  step: number
  startedAt: number
  day: string
  model: string
  source: string
  tokens: number
  cents: number
  resultChars: number
  /** At least one component came from an estimate. */
  estimated: boolean
  /** That estimate is a historical close-out rather than a live fallback. */
  historical: boolean
}

export interface ToolDetail {
  tool: ToolRow
  daily: DayBucket[]
  calls: ToolCallRow[]
}

/** One tool's daily trend and per-call ledger. */
export function buildToolDetail(records: readonly PricedRecord[], tool: string): ToolDetail | undefined {
  const rows = buildToolList(records)
  const row = rows.find(candidate => candidate.tool === tool)
  if (row === undefined) return undefined
  const byDay = new Map<string, Acc>()
  const calls: ToolCallRow[] = []
  for (const record of records) {
    for (const share of record.toolShares) {
      if (share.tool !== tool) continue
      add(byDay, record.day, share.cents, share.tokens)
      calls.push({
        sessionId: record.sessionId,
        turn: record.turn,
        step: record.step,
        startedAt: record.startedAt,
        day: record.day,
        model: record.model,
        source: record.source,
        tokens: share.tokens,
        cents: share.cents,
        resultChars: record.resultLengths?.[tool] ?? 0,
        estimated: record.estimated || record.historical,
        historical: record.historical,
      })
    }
  }
  const daily = [...byDay].map(([key, value]) => ({ key, cents: value.cents, tokens: value.tokens }))
    .sort((left, right) => left.key.localeCompare(right.key))
  calls.sort((left, right) => right.startedAt - left.startedAt)
  return { tool: row, daily, calls }
}

/** A catalogue id offered as the likely match for an unpriced route. */
export interface UnpricedSuggestion {
  /** The catalogue id. */
  id: string
  /** Its input rate per million, so the user can judge before accepting. */
  inputRate: number
  /** All four rates, so accepting the suggestion can write a complete rule. */
  rates: { input: number; output: number; cacheRead: number; cacheWrite: number }
  /** Similarity in `0…1`. */
  score: number
}

/** A route that produced usage but matched no price rule. */
export interface UnpricedRoute {
  provider: string
  model: string
  /** Records on this route, in the retained window. */
  records: number
  /** Tokens those records moved; real usage even though its money is unknown. */
  tokens: number
  /**
   * Catalogue ids that look like this model, closest first.
   *
   * An unpriced route is usually a spelling the snapshot does not carry rather
   * than a model it has never seen, so the panel can offer a one-click fix
   * instead of asking the user to type four rates.
   */
  suggestions?: UnpricedSuggestion[]
}

export interface InsightMeta {
  currency: string
  timezone: string
  maxRecordsPerSession: number
  recordCount: number
  sessionCount: number
  toolCount: number
  firstDay?: string
  lastDay?: string
  unpricedRecords: number
  estimatedRecords: number
  /**
   * Which routes had no price rule, biggest first. A count alone tells the user
   * something is unpriced but not what to add; these names are what the Prices
   * page offers to prefill a rule with.
   */
  unpricedRoutes: UnpricedRoute[]
  /**
   * Records priced from the bundled catalogue rather than a configured rule.
   * They are not wrong, but they are an estimate from a snapshot, and the
   * Prices page says so.
   */
  catalogRecords: number
  /** The catalogue snapshot's date, when one is bundled. */
  catalogFetchedAt?: string
  /** How many model ids the snapshot carries. */
  catalogSize?: number
}

/** The prices/caliber page's static facts. */
export function buildMeta(
  records: readonly PricedRecord[],
  timezone: string,
  maxRecordsPerSession: number,
): InsightMeta {
  const days = records.map(record => record.day).sort()
  const tools = new Set(records.flatMap(record => record.toolCalls))
  const sessions = new Set(records.map(record => record.sessionId))
  return {
    currency: 'USD',
    timezone,
    maxRecordsPerSession,
    recordCount: records.length,
    sessionCount: sessions.size,
    toolCount: tools.size,
    ...(days.length === 0 ? {} : { firstDay: days[0]!, lastDay: days[days.length - 1]! }),
    unpricedRecords: records.filter(record => record.unpriced).length,
    estimatedRecords: records.filter(record => record.estimated || record.historical).length,
    catalogRecords: records.filter(record => record.fromCatalog).length,
    unpricedRoutes: unpricedRoutes(records),
  }
}

/**
 * Group the unpriced records by route, largest first.
 *
 * The Prices page uses this to say which provider/model needs a rule and to
 * prefill the editor with it — a bare "4 unpriced" leaves the user guessing
 * which of their configured models is missing from the table.
 */
function unpricedRoutes(records: readonly PricedRecord[]): UnpricedRoute[] {
  const byRoute = new Map<string, UnpricedRoute>()
  for (const record of records) {
    if (!record.unpriced) continue
    const key = `${record.provider}\u0000${record.model}`
    const row = byRoute.get(key)
    const tokens = totalTokens(record.tokens)
    if (row === undefined) {
      byRoute.set(key, { provider: record.provider, model: record.model, records: 1, tokens })
    } else {
      row.records += 1
      row.tokens += tokens
    }
  }
  return [...byRoute.values()].sort((left, right) => right.tokens - left.tokens || right.records - left.records)
}

/**
 * Attach catalogue suggestions to each unpriced route.
 *
 * Kept separate from {@link buildMeta} so the host decides whether it has a
 * catalogue to ask; a deployment with no snapshot still gets the plain list.
 *
 * @param routes - the unpriced routes to decorate.
 * @param catalog - the catalogue, when one is available.
 */
export function withSuggestions(
  routes: readonly UnpricedRoute[],
  catalog: { suggest(model: string): readonly UnpricedSuggestion[] } | undefined,
): UnpricedRoute[] {
  if (catalog === undefined) return [...routes]
  return routes.map((route) => {
    const suggestions = catalog.suggest(route.model)
    return suggestions.length === 0 ? { ...route } : { ...route, suggestions: [...suggestions] }
  })
}

/** The currency is filled by the caller (the book's storage currency). */
export function withCurrency(meta: InsightMeta, currency: string): InsightMeta {
  return { ...meta, currency }
}

/**
 * Attach the bundled catalogue's provenance, so the Prices page can say which
 * snapshot the fallback prices came from.
 * @param meta - the meta to decorate.
 * @param catalog - the bundled catalogue, when the host has one.
 */
export function withCatalog(
  meta: InsightMeta,
  catalog: { fetchedAt: string; size: number; suggest(model: string): readonly UnpricedSuggestion[] } | undefined,
): InsightMeta {
  if (catalog === undefined) return meta
  return {
    ...meta,
    catalogFetchedAt: catalog.fetchedAt,
    catalogSize: catalog.size,
    unpricedRoutes: withSuggestions(meta.unpricedRoutes, catalog),
  }
}
