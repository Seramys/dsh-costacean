/**
 * Host entry: fold live session events into attributed usage, price it, and
 * serve the read/write routes.
 *
 * ## Incremental folding (load-bearing)
 *
 * 1. Records are deduplicated by `(sessionId, turn, step, source)` before
 *    `attribute()` runs. A window boundary can emit the same step twice; merging
 *    (per-bucket max, unioned tool calls) keeps `byTool` from doubling.
 * 2. `attribute()` always receives the session's **cumulative** records: the
 *    last step's tool share depends on the *next* step's input, so a per-window
 *    slice would under-count.
 * 3. Windows are re-folded from the current `step/start` (and reset at
 *    `step/end` / `turn/end`). Folding from a mid-step boundary would lose the
 *    retry's extra chunks and the `estimated` flag; the merge above makes the
 *    repeated fold idempotent.
 *
 * The host API is consumed structurally so `@deepseek-ai/*` stays a peer
 * dependency with no runtime import. Both `session.events` and the older
 * `session.snapshotEvents()` are accepted.
 *
 * ## Summary bridge
 *
 * Day and month summaries are separate `aggregate` runs over the same
 * attributed records (the window is decided here, not in the pure modules).
 * `totalsFromSummaries` keeps cwd keys verbatim so a budget target only
 * matches the exact path stored in the session header.
 */

import { resolve } from 'node:path'
import type { BudgetRule, PeriodTotals, Totals } from './budget.ts'
import { attribute } from './attributor.ts'
import type { AttributedRecord } from './attributor.ts'
import {
  buildAnalysis,
  buildMeta,
  buildSessionDetail,
  buildSessionList,
  buildToolDetail,
  buildToolList,
  isValidDay,
  priceRecords,
  withCatalog,
  withCurrency,
} from './insights.ts'
import type { PricedRecord } from './insights.ts'
import { foldSession } from './ledger.ts'
import type { SessionEventLike, SessionHeaderLike, UsageRecord } from './ledger.ts'
import deepseekPrices from './prices/deepseek.json'
import { createPriceBook, type Currency, type PriceBook, type PriceBookOptions, type PriceRule } from './pricebook.ts'
import { bundledCatalog } from './catalog.ts'
import { defaultStateFile, readStateFile, writeStateFile, type PersistedState } from './state.ts'
import {
  registerRoutes,
  totalsFromSummaries,
  validateBudgetRules,
  validatePriceRules,
} from './routes.ts'
import type { ConnectionLike, SummaryPeriod, WebServerLike } from './routes.ts'
import { aggregate, dayKey } from './rollup.ts'
import type { Summary } from './rollup.ts'

export const name = 'dsh-costacean'
/**
 * Hard dependencies only. `connection` is NOT published by the rc.5 host — it
 * is created inside `client-connection`'s apply and never provided — and
 * `sessionPersistence` is absent in deployments without a persistence backend.
 * A hard `inject` on either leaves the plugin PENDING forever (Cordis makes the
 * fiber INACTIVE when any listed service is missing): it installs silently and
 * never runs. Both are read softly through `ctx.get` / `ctx.inject` below.
 */
export const inject = ['webServer', 'sessions']

/**
 * Per-session record cap. A long-lived session otherwise grows without bound;
 * when exceeded, whole oldest turns are dropped (see `evictOldestTurns`).
 */
export const DEFAULT_MAX_RECORDS_PER_SESSION = 20_000

/** Plugin config; everything is optional so the built-in table works alone. */
export interface CostConfig {
  /** Non-loopback authorities a read may come from (writes never leave loopback). */
  trustedHosts?: readonly string[]
  /**
   * Foreign-currency units per one storage-currency unit: `{ CNY: 7.1 }` with
   * USD storage means 7.1 CNY = 1 USD. Omitted means foreign-currency rules
   * stay unpriced — the correct behaviour when the user has not chosen a rate.
   */
  fx?: Partial<Record<Currency, number>>
  /** Rules appended after the built-in table; later declarations win ties. */
  prices?: readonly PriceRule[]
  /** Initial budget rules. */
  budgets?: readonly BudgetRule[]
  /** IANA zone for day/month buckets; defaults to the host zone. */
  timezone?: string
  /** Per-session record cap before whole oldest turns are dropped (default 20,000). */
  maxRecordsPerSession?: number
  /**
   * Where the panel's editable price and budget rules are persisted. A path
   * (absolute, or relative to the process cwd) enables persistence; `false`
   * disables it. Omitting the option uses `$DSH_COSTACEAN_STATE`, else
   * `$DSH_HOME/dsh-costacean.json`, else `~/.dsh/dsh-costacean.json`. Tests default to
   * disabled so a suite never writes the developer's real state.
   */
  stateFile?: string | false
}

// The JSON file is plain data; its inferred `currency: string` is narrowed by
// the cast, and `createPriceBook` validates the dated rules at construction.
const BUILTIN_PRICES = deepseekPrices as unknown as readonly PriceRule[]

interface LoggerLike {
  info(message: string): void
  warn(message: string): void
}

interface SessionLike {
  header: SessionHeaderLike
  /** Current API: an immutable snapshot getter. */
  events?: readonly SessionEventLike[]
  /** Older API: an immutable snapshot function. */
  snapshotEvents?(): readonly SessionEventLike[]
}

interface SessionStoreLike {
  get(id: string): SessionLike | undefined
  list(): SessionLike[]
}

interface InspectionLike {
  meta?: SessionHeaderLike
  header?: SessionHeaderLike
  events: readonly SessionEventLike[]
}

/** The rc.5+ read handle: `read` returns the stored event log. */
interface SessionHandleLike {
  read(offset?: number, length?: number, options?: { signal?: AbortSignal }): Promise<{ events: readonly SessionEventLike[] }>
  close(): Promise<void>
}

/**
 * The host's `sessionPersistence` service across versions: rc.5 lists
 * snapshots (`{ header }`) and reads through `open(id, 'read')`; older hosts
 * listed bare headers and offered `inspect`/`load`.
 */
interface SessionPersistenceLike {
  list(options?: unknown): Promise<readonly unknown[]>
  inspect?(id: string, signal?: AbortSignal): Promise<InspectionLike | undefined>
  load?(id: string, ...rest: unknown[]): Promise<InspectionLike | undefined>
  open?(id: string, access: 'read' | 'write', options?: { signal?: AbortSignal }): Promise<SessionHandleLike>
}

/** The plugin-context slice this host half touches. */
export interface HostContextLike {
  logger: LoggerLike
  effect(execute: () => (() => void) | void, label?: string): unknown
  on(event: 'session/event', listener: (session: SessionLike, event: SessionEventLike) => void): () => boolean
  sessions: SessionStoreLike
  webServer: WebServerLike
  /** Soft service lookup; unlike `inject`, a miss is not a fatal dependency. */
  get?(name: string): unknown
  /** Soft dependency: the callback starts when the service becomes available. */
  inject?(deps: string[], callback: (ctx: HostContextLike) => void): unknown
}

const RECORD_SEPARATOR = '\u0000'

/**
 * The session event slice that starts the next fold window: the latest
 * `step/start` while a step is open, or the seq after the last boundary.
 */
interface FoldCursor {
  fromSeq: number
  openStep: boolean
}

/** Cached summaries plus the calendar identity they were built for. */
interface ComputedSummaries {
  today: string
  month: string
  day: Summary
  monthSummary: Summary
  /** Every retained record, so the heatmap can fold its own coarse views. */
  allSummary: Summary
  /** The attributed timeline the insight pages price and slice. */
  attributed: AttributedRecord[]
  totals: Totals
}

/**
 * Install the host half.
 * @param ctx - Cordis context with the injected services.
 * @param config - optional deployment overrides.
 */
export function apply(ctx: HostContextLike, config?: CostConfig): void {
  // Deployment config is trusted but typed as data: a missing perMillion bucket
  // would become NaN cents, so reject it loudly instead of loading a broken book.
  if (config?.prices !== undefined && !validatePriceRules(config.prices)) {
    throw new Error('dsh-costacean: config.prices contains an invalid rule')
  }
  if (config?.budgets !== undefined && !validateBudgetRules(config.budgets)) {
    throw new Error('dsh-costacean: config.budgets contains an invalid rule')
  }
  const timezone = resolveTimezone(config?.timezone)
  const priceOptions = resolvePriceOptions(config)
  const maxRecords = resolveMaxRecords(config?.maxRecordsPerSession)
  const stateFile = resolveStateFile(config?.stateFile)
  let savedState: PersistedState | undefined
  if (stateFile !== undefined) {
    try {
      savedState = readStateFile(stateFile)
    } catch (error) {
      ctx.logger.warn(`dsh-costacean: ignoring saved state: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  let rules: PriceRule[] = savedState?.prices ?? [...BUILTIN_PRICES, ...(config?.prices ?? [])]
  let book: PriceBook
  try {
    book = createPriceBook(rules, priceOptions)
  } catch (error) {
    if (savedState === undefined) throw error
    // Shape-valid but date-invalid state (hand-edited or from a newer build):
    // fall back to the configured defaults instead of failing the host boot.
    ctx.logger.warn(`dsh-costacean: ignoring saved prices: ${error instanceof Error ? error.message : String(error)}`)
    rules = [...BUILTIN_PRICES, ...(config?.prices ?? [])]
    book = createPriceBook(rules, priceOptions)
  }
  let budgets: BudgetRule[] = savedState?.budgets ?? [...(config?.budgets ?? [])]
  // Records that started before this instant stay in memory (they are the
  // host's, not ours) but are folded out of every summary.
  let clearedBefore = savedState?.clearedBefore ?? 0

  /** sessionId → record key → merged record. */
  const records = new Map<string, Map<string, UsageRecord>>()
  const cursors = new Map<string, FoldCursor>()
  let cached: ComputedSummaries | undefined
  let cachedPriced: PricedRecord[] | undefined

  const invalidate = (): void => { cached = undefined; cachedPriced = undefined }

  /** One priced view of the retained timeline, rebuilt after every change. */
  const priced = (): PricedRecord[] => {
    if (cachedPriced === undefined) cachedPriced = priceRecords(compute().attributed, book, timezone)
    return cachedPriced
  }

  const getPrices = (): PriceRule[] => structuredClone(rules)
  const getBudgets = (): BudgetRule[] => structuredClone(budgets)

  /**
   * Persist before publishing. A failed disk write must not leave the process
   * serving rules that will vanish on the next restart, so the setters below
   * only move in-memory state after this returns.
   */
  const persist = (nextPrices: PriceRule[], nextBudgets: BudgetRule[], nextClearedBefore = clearedBefore): void => {
    if (stateFile === undefined) return
    writeStateFile(stateFile, { prices: nextPrices, budgets: nextBudgets, clearedBefore: nextClearedBefore })
  }

  /**
   * Replace the rule set atomically: the next book is built (and validated)
   * before either state variable moves, so a bad rule set leaves the live
   * prices untouched.
   */
  const setPrices = (next: PriceRule[]): void => {
    const copied = structuredClone(next)
    const nextBook = createPriceBook(copied, priceOptions)
    persist(copied, budgets)
    rules = copied
    book = nextBook
    invalidate()
  }

  const setBudgets = (next: BudgetRule[]): void => {
    const copied = structuredClone(next)
    persist(rules, copied)
    budgets = copied
    invalidate()
  }

  /**
   * Hide every retained record that started before `next` and remember it.
   * Persist first: if the disk refuses, the in-memory watermark must not move,
   * or a restart would resurrect records the user believes were cleared.
   */
  const setClearedBefore = (next: number): void => {
    persist(rules, budgets, next)
    clearedBefore = next
    invalidate()
  }

  /**
   * Clear the visible ledger. Records are counted before the watermark moves;
   * the count is what the settings screen confirms to the user.
   */
  const clearRecords = (): number => {
    const now = Date.now()
    let cleared = 0
    for (const byKey of records.values()) {
      for (const record of byKey.values()) {
        // Only records this clear newly hides: one already behind the
        // watermark must not inflate the count on a second clear.
        if (record.startedAt >= clearedBefore && record.startedAt < now) cleared++
      }
    }
    setClearedBefore(now)
    return cleared
  }

  const merge = (sessionId: string, incoming: UsageRecord): void => {
    let byKey = records.get(sessionId)
    if (byKey === undefined) {
      byKey = new Map()
      records.set(sessionId, byKey)
    }
    const key = [incoming.source, incoming.turn, incoming.step].join(RECORD_SEPARATOR)
    const previous = byKey.get(key)
    byKey.set(key, previous === undefined ? incoming : mergeUsage(previous, incoming))
    if (byKey.size > maxRecords) evictOldestTurns(byKey, maxRecords)
  }

  /** Fold a complete or incremental window and remember where the next one starts. */
  const foldWindow = (header: SessionHeaderLike, events: readonly SessionEventLike[], fromSeq: number): void => {
    if (events.length === 0) return
    const result = foldSession({ header, events, fromSeq })
    for (const record of result.records) merge(header.id, record)
    invalidate()
  }

  /** Fold a session's whole (non-seed) history and position its cursor. */
  const ingestAll = (header: SessionHeaderLike, events: readonly SessionEventLike[]): void => {
    const seed = header.seedLength ?? 0
    foldWindow(header, events, seed)
    cursors.set(header.id, cursorFromEvents(events, seed))
  }

  const onSessionEvent = (session: SessionLike, event: SessionEventLike): void => {
    // The host emits `(session, event)`. A probe or a future host version may
    // hand over a partial payload; a listener that throws would break the
    // emitter's loop for every other plugin, so an unusable event is ignored.
    if (session === undefined || session === null || event === undefined || event === null) return
    const header = session.header
    if (header === undefined || typeof header.id !== 'string') return
    if (typeof event.seq !== 'number') return
    if (event.seq < (header.seedLength ?? 0)) return // inherited fork/resume prefix

    let cursor = cursors.get(header.id)
    if (cursor === undefined) {
      // Plugin mounted mid-session: fold the live log once so the current
      // step's context (and every earlier step) is present.
      ingestAll(header, eventsOf(session))
      return
    }
    if (event.seq < cursor.fromSeq && !cursor.openStep) return

    foldWindow(header, eventsOf(session), cursor.fromSeq)

    if (event.type === 'step/start') cursor = { fromSeq: event.seq, openStep: true }
    else if (event.type === 'step/end' || event.type === 'turn/end') cursor = { fromSeq: event.seq + 1, openStep: false }
    else if (!cursor.openStep) cursor = { fromSeq: event.seq + 1, openStep: false }
    cursors.set(header.id, cursor)
  }

  const allRecords = (): UsageRecord[] => {
    const out: UsageRecord[] = []
    for (const byKey of records.values()) {
      for (const record of byKey.values()) {
        if (record.startedAt >= clearedBefore) out.push(record)
      }
    }
    // Stable input order: attribute() uses it only to break same-step ties.
    out.sort((left, right) => compareRecords(left, right))
    return out
  }

  /**
   * Build the cached summaries. Day and month are the same attributed set
   * filtered by calendar day, so tool shares that point at a step outside the
   * window still stay attached to the step that earned them.
   */
  const compute = (): ComputedSummaries => {
    const now = Date.now()
    const today = dayKey(now, timezone)
    const monthPrefix = today.slice(0, 7)
    // Day and month roll over on their own: invalidation only tracks data
    // changes, so the calendar keys are part of the cache identity as well.
    if (cached !== undefined && cached.today === today && cached.month === monthPrefix) return cached
    // A timestamp outside Date's range would make `dayKey` (and therefore
    // `aggregate`) throw; the record is dropped rather than failing the whole
    // summary. Attribute first so tool shares keep their cumulative context.
    const attributed = attribute(allRecords()).filter(record => recordDay(record, timezone) !== undefined)
    const dayRecords = attributed.filter(record => recordDay(record, timezone) === today)
    const monthRecords = attributed.filter(record => recordDay(record, timezone)?.startsWith(monthPrefix) === true)
    // The day window also carries an hour-of-day series: the home page's
    // "今日" line chart plots today's spend across the clock.
    const daySummary = aggregate(dayRecords, book, { timezone, byHour: true })
    const monthSummary = aggregate(monthRecords, book, { timezone })
    // The heatmap needs one day-by-day timeline across everything retained so
    // its week/month/year views can be folded client-side; the default
    // day/month windows stay untouched for every other consumer.
    const allSummary = aggregate(attributed, book, { timezone })
    const totals = totalsFromSummaries(
      daySummary,
      monthSummary,
      sessionPeriodTotals(dayRecords, monthRecords, book, timezone),
    )
    cached = { today, month: monthPrefix, day: daySummary, monthSummary, allSummary, attributed, totals }
    return cached
  }

  // Live sessions that predate the plugin are folded once; their subsequent
  // events arrive through the feed below.
  for (const session of ctx.sessions.list()) ingestAll(session.header, eventsOf(session))

  ctx.effect(
    () => ctx.on('session/event', onSessionEvent),
    'dsh-costacean: session/event',
  )

  // Cold sessions are the only source of history across restarts. Backfill is
  // best-effort: a missing backend or one bad artifact must not fail the boot,
  // and a deployment without persistence simply reports live sessions only.
  const startBackfill = (persistence: SessionPersistenceLike): void => {
    ctx.effect(() => {
      const controller = new AbortController()
      void backfillColdSessions(persistence, ctx, controller.signal, ingestAll)
        .catch((error: unknown) => {
          ctx.logger.warn(`dsh-costacean: cold-session backfill failed: ${String(error)}`)
        })
      return () => controller.abort()
    }, 'dsh-costacean: cold sessions')
  }
  const persistence = ctx.get?.('sessionPersistence') as SessionPersistenceLike | undefined
  if (persistence !== undefined) startBackfill(persistence)
  else ctx.inject?.(['sessionPersistence'], (injected) => {
    const later = injected.get?.('sessionPersistence') as SessionPersistenceLike | undefined
    if (later !== undefined) startBackfill(later)
  })

  // `ctx.get`, not a property read or an inject: rc.5's connection service is
  // not provided on the context at all, so a miss must degrade to our own fence.
  const connection = ctx.get?.('connection') as ConnectionLike | undefined

  const trustedHosts = config?.trustedHosts ?? []

  registerRoutes({
    webServer: ctx.webServer,
    getSummary: (period: SummaryPeriod | undefined) => {
      const summaries = compute()
      if (period === 'day') return summaries.day
      if (period === 'all') return summaries.allSummary
      return summaries.monthSummary
    },
    getPrices,
    setPrices,
    getBudgets,
    setBudgets,
    getAnalysis: (from, to) => {
      const today = dayKey(Date.now(), timezone)
      const start = from !== undefined && isValidDay(from) ? from : `${today.slice(0, 7)}-01`
      const end = to !== undefined && isValidDay(to) ? to : today
      return buildAnalysis(priced(), start, end, timezone)
    },
    listSessions: () => {
      const records = priced()
      return buildSessionList(records, maxRecords, compute().totals.bySession, sessionTokenTotals(records, timezone))
    },
    getSession: (id: string) => {
      const records = priced()
      return buildSessionDetail(records, id, maxRecords, compute().totals.bySession, sessionTokenTotals(records, timezone))
    },
    listTools: () => buildToolList(priced()),
    getTool: (name: string) => buildToolDetail(priced(), name),
    clearRecords,
    getMeta: () => withCatalog(
      withCurrency(buildMeta(priced(), timezone, maxRecords), book.storageCurrency),
      bundledCatalog(),
    ),
    logger: ctx.logger,
    effect: (execute, label) => ctx.effect(execute, label),
    ...(connection === undefined ? {} : { connection }),
  }, { trustedHosts: config?.trustedHosts ?? [] })
}

/** `session.events` on current hosts, `session.snapshotEvents()` on older ones. */
function eventsOf(session: SessionLike): readonly SessionEventLike[] {
  if (typeof session.snapshotEvents === 'function') return session.snapshotEvents()
  return session.events ?? []
}

/** Cursor for a log that has not been incrementally fed yet. */
function cursorFromEvents(events: readonly SessionEventLike[], seed: number): FoldCursor {
  let cursor: FoldCursor = { fromSeq: seed, openStep: false }
  for (const event of events) {
    if (event.seq < seed) continue
    if (event.type === 'step/start') cursor = { fromSeq: event.seq, openStep: true }
    else if (event.type === 'step/end' || event.type === 'turn/end') {
      cursor = { fromSeq: event.seq + 1, openStep: false }
    }
  }
  return cursor
}

/**
 * Merge a repeated fold of one step. Every re-fold starts at the step's
 * `step/start`, so the incoming record is the cumulative view; token buckets
 * take the maximum (a retry can report less than an earlier attempt), tool
 * calls union, and result lengths come from the cumulative side.
 */
function mergeUsage(previous: UsageRecord, incoming: UsageRecord): UsageRecord {
  const toolCalls = [...previous.toolCalls]
  for (const tool of incoming.toolCalls) {
    if (!toolCalls.includes(tool)) toolCalls.push(tool)
  }
  const merged: UsageRecord = {
    ...incoming,
    startedAt: Math.min(previous.startedAt, incoming.startedAt),
    settledAt: Math.max(previous.settledAt, incoming.settledAt),
    tokens: {
      input: Math.max(previous.tokens.input, incoming.tokens.input),
      output: Math.max(previous.tokens.output, incoming.tokens.output),
      cacheRead: Math.max(previous.tokens.cacheRead, incoming.tokens.cacheRead),
      cacheWrite: Math.max(previous.tokens.cacheWrite, incoming.tokens.cacheWrite),
    },
    estimated: previous.estimated || incoming.estimated,
    toolCalls,
  }
  const resultLengths = incoming.resultLengths ?? previous.resultLengths
  if (resultLengths !== undefined) merged.resultLengths = resultLengths
  return merged
}

/**
 * Bound one session's record map: drop the oldest **whole turns** until it
 * fits. Dropping individual steps would leave a gap that makes the preceding
 * remaining step's tool share look at a non-adjacent successor; whole turns
 * keep every surviving turn's step chain intact.
 */
function evictOldestTurns(byKey: Map<string, UsageRecord>, cap: number): void {
  while (byKey.size > cap) {
    let oldestTurn = Number.POSITIVE_INFINITY
    for (const record of byKey.values()) oldestTurn = Math.min(oldestTurn, record.turn)
    if (oldestTurn === Number.POSITIVE_INFINITY) return
    let removed = false
    for (const [key, record] of byKey) {
      if (record.turn !== oldestTurn) continue
      byKey.delete(key)
      removed = true
    }
    if (!removed) return
  }
}

/**
 * Day/month token counters per session, aligned with the summary windows.
 *
 * The session dimension on the Overview compares sessions inside one period,
 * so it needs period tokens, not the all-time `tokens` field the ledger keeps.
 */
function sessionTokenTotals(
  records: readonly PricedRecord[],
  timezone: string,
): Record<string, { day: number; month: number }> {
  const today = dayKey(Date.now(), timezone)
  const month = today.slice(0, 7)
  const out: Record<string, { day: number; month: number }> = Object.create(null) as Record<string, { day: number; month: number }>
  for (const record of records) {
    const tokens = record.tokens.input + record.tokens.output + record.tokens.cacheRead + record.tokens.cacheWrite
    const row = out[record.sessionId] ?? { day: 0, month: 0 }
    if (record.day === today) row.day += tokens
    if (record.day.startsWith(month)) row.month += tokens
    out[record.sessionId] = row
  }
  return out
}

/**
 * Resolve the persistence path. Explicit config wins; tests are off by default
 * so an unrelated suite never creates `~/.dsh/dsh-costacean.json`; a real deployment
 * gets the standard location unless it opted out.
 */
function resolveStateFile(configured: string | false | undefined): string | undefined {
  if (configured === false) return undefined
  if (typeof configured === 'string') {
    const trimmed = configured.trim()
    if (trimmed === '') throw new Error('dsh-costacean: config.stateFile must be a path or false')
    return resolve(trimmed)
  }
  if (process.env.VITEST !== undefined) return undefined
  return defaultStateFile()
}

/** Positive safe integer cap, falling back to the default on a bad config value. */
function resolveMaxRecords(configured: number | undefined): number {
  return typeof configured === 'number' && Number.isSafeInteger(configured) && configured > 0
    ? configured
    : DEFAULT_MAX_RECORDS_PER_SESSION
}

/** Calendar day of a record, or undefined when its timestamp is out of range. */
function recordDay(record: UsageRecord, timezone: string): string | undefined {
  try {
    return dayKey(record.startedAt, timezone)
  } catch {
    return undefined
  }
}

/** Deterministic fold order: session, turn, step, source, start time. */
function compareRecords(left: UsageRecord, right: UsageRecord): number {
  return compareStrings(left.sessionId, right.sessionId)
    || left.turn - right.turn
    || left.step - right.step
    || compareStrings(left.source, right.source)
    || left.startedAt - right.startedAt
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

/**
 * Per-session day/month cents, assembled from the same windows as the global
 * summaries. Sessions only in the month list get a zero day side and vice
 * versa, so every key is present with both periods.
 */
function sessionPeriodTotals(
  dayRecords: readonly AttributedRecord[],
  monthRecords: readonly AttributedRecord[],
  book: PriceBook,
  timezone: string,
): Record<string, PeriodTotals> {
  // Null-prototype: a cwd literally named `__proto__` must be a key, not a
  // prototype mutation.
  const out: Record<string, PeriodTotals> = Object.create(null) as Record<string, PeriodTotals>
  for (const [id, records] of groupBySession(dayRecords)) {
    out[id] = { day: aggregate(records, book, { timezone }).totalCents, month: 0 }
  }
  for (const [id, records] of groupBySession(monthRecords)) {
    const entry = out[id] ?? { day: 0, month: 0 }
    entry.month = aggregate(records, book, { timezone }).totalCents
    out[id] = entry
  }
  return out
}

function groupBySession(records: readonly AttributedRecord[]): Map<string, AttributedRecord[]> {
  const groups = new Map<string, AttributedRecord[]>()
  for (const record of records) {
    const group = groups.get(record.sessionId)
    if (group === undefined) groups.set(record.sessionId, [record])
    else group.push(record)
  }
  return groups
}

/** Host zone by default; an invalid configured zone falls back to UTC. */
function resolveTimezone(configured: string | undefined): string {
  const candidate = configured ?? safeHostTimezone()
  try {
    dayKey(Date.now(), candidate)
    return candidate
  } catch {
    return 'UTC'
  }
}

function safeHostTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** Never pass `fx` unless the user configured it: unset means "leave foreign rules unpriced". */
/**
 * Build the book's options, including the bundled catalogue as the fallback
 * for models no rule covers.
 *
 * The catalogue is passed lazily: `createPriceBook` only calls it after every
 * rule matcher misses, and `bundledCatalog()` parses the 244 KB payload on its
 * first call. A deployment that prices everything from rules never touches it.
 */
function resolvePriceOptions(config: CostConfig | undefined): PriceBookOptions {
  const base: PriceBookOptions = config?.fx === undefined
    ? { storageCurrency: 'USD' }
    : { storageCurrency: 'USD', fx: config.fx }
  return {
    ...base,
    catalog: {
      resolve: (model: string) => bundledCatalog().resolve(model),
    },
  }
}

/** Whether this host offers any way to read a stored session's log. */
function canReadStoredSessions(persistence: SessionPersistenceLike): boolean {
  return persistence.inspect !== undefined || persistence.load !== undefined || persistence.open !== undefined
}

/**
 * A stored session's header. rc.5's `list` returns snapshots (`{ header }`);
 * older hosts returned bare headers. Some hosts also expose the cwd only on
 * the snapshot, so both shapes are read defensively.
 */
function headerOf(entry: unknown): SessionHeaderLike | undefined {
  if (entry === null || typeof entry !== 'object') return undefined
  const candidate = (entry as { header?: unknown }).header
  const source = candidate ?? entry
  if (source === null || typeof source !== 'object') return undefined
  const id = (source as { id?: unknown }).id
  return typeof id === 'string' ? (source as SessionHeaderLike) : undefined
}

/** Read one stored session's log through whichever primitive this host has. */
async function readStoredSession(
  persistence: SessionPersistenceLike,
  header: SessionHeaderLike,
  signal: AbortSignal,
): Promise<InspectionLike | undefined> {
  if (persistence.inspect !== undefined) return persistence.inspect(header.id, signal)
  if (persistence.load !== undefined) return persistence.load(header.id, signal)
  if (persistence.open === undefined) return undefined
  const handle = await persistence.open(header.id, 'read', { signal })
  try {
    const result = await handle.read(0, undefined, { signal })
    return { header, events: result.events }
  } finally {
    await handle.close().catch(() => {})
  }
}

/** Fold every stored session that is not already live; failures are isolated. */
async function backfillColdSessions(
  persistence: SessionPersistenceLike,
  ctx: HostContextLike,
  signal: AbortSignal,
  ingestAll: (header: SessionHeaderLike, events: readonly SessionEventLike[]) => void,
): Promise<void> {
  // No read primitive on this host: nothing we can do for stored history.
  if (!canReadStoredSessions(persistence)) return
  const entries = await persistence.list({ signal })
  for (const entry of entries) {
    if (signal.aborted) return
    const header = headerOf(entry)
    if (header === undefined) continue
    if (ctx.sessions.get(header.id) !== undefined) continue
    try {
      const inspection = await readStoredSession(persistence, header, signal)
      // A single missing artifact must not abort the other sessions.
      if (inspection === undefined) continue
      const meta = inspection.meta ?? inspection.header ?? header
      ingestAll(meta, inspection.events)
    } catch (error) {
      if (signal.aborted) return
      ctx.logger.warn(`dsh-costacean: could not backfill session "${header.id}": ${String(error)}`)
    }
  }
}
