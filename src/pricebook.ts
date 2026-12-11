/**
 * Price book: normalized token buckets, dated price rules and off-peak windows.
 *
 * ## Vendor bucket semantics
 *
 * The harness `TokenUsage` shape is shared by providers that disagree about
 * what `inputTokens` contains. The table below records those semantics so the
 * normalization step is explicit instead of guessed:
 *
 * - `deepseek-official` — the provider route registered by
 *   `packages/llm/llm-deepseek/src/index.ts`; `packages/llm/llm-deepseek/src/translate.ts`
 *   (`mapUsage`): `inputTokens = prompt_tokens - cacheRead`, i.e. already
 *   disjoint from the cache-read bucket; `cacheReadTokens` carries
 *   `prompt_cache_hit_tokens`; `cacheWriteTokens` is never set (DeepSeek does
 *   not bill cache writes); `reasoningTokens` is a subset of `outputTokens`.
 *   `deepseek` is kept as an alias for older or self-configured routes.
 * - `pi-ai` (Anthropic) — `packages/llm/llm-pi-ai/src/stream.ts` (`mapUsage`):
 *   `inputTokens = usage.input`, which does *not* include cache reads;
 *   `cacheReadTokens` and `cacheWriteTokens` are both reported.
 * - Unknown providers are treated conservatively: input is assumed *not* to
 *   exclude cache reads, and cache writes are assumed billable.
 *
 * `normalizeTokens` therefore only moves fields and defaults missing ones to
 * zero. It never subtracts cache reads from input: DeepSeek adapters already
 * did that upstream, and subtracting again would produce negative input.
 */

/** Structural copy of the harness `TokenUsage`; only the shape is needed here. */
export interface TokenUsageLike {
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
}

export interface NormalizedTokens {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export type Currency = 'CNY' | 'USD'

/** Whether a price window discounts the base rate or surcharges it. */
export type WindowKind = 'peak' | 'discount'

export interface PriceRule {
  provider: string
  model: string
  currency: Currency
  perMillion: NormalizedTokens
  /** Inclusive local calendar date (`YYYY-MM-DD`), parsed as UTC midnight. */
  effectiveFrom: string
  /** Inclusive local calendar date (`YYYY-MM-DD`). Absent means open-ended. */
  effectiveTo?: string
  offPeak?: {
    timezone: string
    /** Local `HH:mm-HH:mm` windows; a window may cross midnight. */
    windows: string[]
    /** Factors applied to the base price while a window is active. */
    multipliers: Partial<NormalizedTokens>
    /**
     * Optional ISO weekday filter (1 = Monday … 7 = Sunday). Absent means every
     * day. Used by providers whose peak windows only apply on weekdays.
     */
    weekdays?: readonly number[]
    /**
     * What the window means for the price. `discount` (the default) is the
     * familiar off-peak discount; `peak` is a surcharge on a provider's busy
     * hours, which is what DeepSeek's 2× windows are. The key name `offPeak`
     * is kept for stored-rule compatibility, but the kind decides how the
     * dashboard labels the split — calling a surcharge "off-peak" would
     * invert the advice it gives.
     */
    kind?: WindowKind
  }
}

export interface ResolvedPrice {
  perMillion: NormalizedTokens
  /** Always the book's `storageCurrency`; see `PriceBookOptions`. */
  currency: Currency
  ruleId: string
  /**
   * True when `at` predates every rule in the matched group and the earliest
   * rule was used as an estimate. Normal in-range matches are false.
   */
  historical: boolean
  /**
   * True when the matched rule's special window applied to `at`. Kept for
   * callers that only need "a window applied"; {@link windowKind} says which.
   */
  offPeak: boolean
  /** Set when a window applied: `peak` for a surcharge, `discount` otherwise. */
  windowKind?: WindowKind
  /**
   * Where the rates came from: a user/deployment rule, or the bundled
   * catalogue. The panel surfaces this so an estimate from the catalogue is
   * distinguishable from a rate the user actually configured.
   */
  origin?: 'rule' | 'catalog'
  /**
   * Set when a tiered rate applied because the request's context reached that
   * tier's size. Long-context pricing is a real surcharge; surfacing it keeps a
   * larger-than-usual step explainable.
   */
  tierSize?: number
}

export interface PriceBookOptions {
  /**
   * Currency every resolved price is expressed in. Defaults to the first
   * rule's currency, which keeps homogeneous books (the common case) exact
   * without any conversion.
   *
   * Prices in another currency are converted at construction time. A rule in
   * a foreign currency is treated as **unpriced** unless `fx` supplies a rate
   * for it: guessing a rate would silently misscale real money.
   */
  storageCurrency?: Currency
  /**
   * Foreign-currency units per **one storage-currency unit**, e.g.
   * `{ CNY: 7.1 }` with USD storage means 7.1 CNY = 1 USD (the same direction
   * as the UI display rate). A missing or non-positive value leaves rules in
   * that currency unpriced.
   */
  fx?: Partial<Record<Currency, number>>
  /**
   * Fallback prices for models no rule covers, keyed by model id.
   *
   * Rules stay the first word — a user who configures a rate must never be
   * overruled by a shipped snapshot. The catalogue answers the much more common
   * case: a model the user never configured, which would otherwise be counted
   * as zero money. It is consulted only after every rule matcher misses.
   */
  catalog?: CatalogLookup
}

/** The slice of the price catalogue the book needs; see `catalog.ts`. */
export interface CatalogLookup {
  resolve(model: string): {
    id: string
    rates: { input: number; output: number; cacheRead: number; cacheWrite: number }
    tiers: readonly { size: number; rates: { input: number; output: number; cacheRead: number; cacheWrite: number } }[]
  } | undefined
}

export interface PriceBook {
  /** Currency every `resolve` price is expressed in. */
  readonly storageCurrency: Currency
  /**
   * Price one call.
   *
   * @param provider - the route that served it.
   * @param model - the model id as recorded.
   * @param at - the instant, for dated rules and off-peak windows.
   * @param contextTokens - prompt-side tokens (input + cache read + cache
   *   write). Long-context tiers are graded on this, so a call that crossed a
   *   tier's threshold is billed at the higher rate. Omitted means "no tier
   *   applies", which is what a caller with no token data should pass.
   */
  resolve(provider: string, model: string, at: number, contextTokens?: number): ResolvedPrice | undefined
}

interface ProviderSemantics {
  /**
   * Whether `inputTokens` already excludes cache reads.
   *
   * Documentation only: this flag exists to explain the wire convention and
   * must NEVER be used to subtract cache reads again. The provider adapter
   * already emitted disjoint counts; subtracting here would double-count and
   * can produce negative input.
   */
  inputExcludesCacheRead: boolean
  /** Whether cache writes are billed at all. */
  cacheWriteBillable: boolean
}

const SEMANTICS: Readonly<Record<string, ProviderSemantics>> = {
  'deepseek-official': { inputExcludesCacheRead: true, cacheWriteBillable: false },
  // Alias for older or self-configured routes; same wire accounting as above.
  deepseek: { inputExcludesCacheRead: true, cacheWriteBillable: false },
  'pi-ai': { inputExcludesCacheRead: false, cacheWriteBillable: true },
}

const DEFAULT_SEMANTICS: ProviderSemantics = {
  inputExcludesCacheRead: false,
  cacheWriteBillable: true,
}

const TOKENS_PER_MILLION = 1_000_000
const DAY_MS = 86_400_000
const WEEKDAYS: readonly string[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/**
 * Map harness usage counts onto price buckets without changing their meaning.
 * Missing optional buckets default to zero; reasoning tokens stay inside
 * `output` because every provider folds them there.
 */
export function normalizeTokens(provider: string, usage: TokenUsageLike): NormalizedTokens {
  const semantics = SEMANTICS[provider] ?? DEFAULT_SEMANTICS
  return {
    input: usage.inputTokens ?? 0,
    output: usage.outputTokens ?? 0,
    cacheRead: usage.cacheReadTokens ?? 0,
    cacheWrite: semantics.cacheWriteBillable ? usage.cacheWriteTokens ?? 0 : 0,
  }
}

/** Cost for the given buckets at a per-million-token price, unrounded. */
export function costOf(tokens: NormalizedTokens, price: ResolvedPrice): number {
  const rate = price.perMillion
  return (tokens.input * rate.input
    + tokens.output * rate.output
    + tokens.cacheRead * rate.cacheRead
    + tokens.cacheWrite * rate.cacheWrite) / TOKENS_PER_MILLION
}

interface CompiledRule {
  rule: PriceRule
  /** Declaration order, used to break ties between equal `effectiveFrom`. */
  order: number
  from: number
  to: number
}

/**
 * Match a model id against a pattern that may carry a leading and/or trailing
 * `*` (`deepseek*`, `*deepseek*`, `*flash`). DeepSeek ids reach the ledger in
 * several shapes — official names, dated variants, and routing-group ids like
 * `group/deepseek-v4.1-flash-1017` — so a family rule has to survive a prefix
 * or a namespace in front of the name.
 */
function modelMatches(pattern: string, model: string): boolean {
  if (!pattern.includes('*')) return pattern === model
  const lead = pattern.startsWith('*')
  const trail = pattern.endsWith('*')
  const core = pattern.replace(/^\*/, '').replace(/\*$/, '')
  if (core === '') return true
  if (lead && trail) return model.includes(core)
  if (lead) return model.endsWith(core)
  if (trail) return model.startsWith(core)
  return pattern === model
}

const MATCHERS: readonly ((rule: PriceRule, provider: string, model: string) => boolean)[] = [
  (rule, provider, model) => rule.provider === provider && rule.model === model,
  (rule, provider) => rule.provider === provider && rule.model === '*',
  (rule, _provider, model) => rule.provider === '*' && rule.model === model,
  // Prefix patterns such as `deepseek*` — a family whose exact ids (routing
  // groups, dated variants) are not known in advance.
  (rule, _provider, model) => rule.provider === '*' && modelMatches(rule.model, model),
  (rule) => rule.provider === '*' && rule.model === '*',
]

function ruleKey(provider: string, model: string): string {
  return JSON.stringify([provider, model])
}

/**
 * Build a price book. Resolution order is exact provider+model,
 * provider+`*`, `*`+model, then `*`+`*`; within the first matching group the
 * rule with the latest `effectiveFrom` that covers `at` wins (later
 * declarations break ties). If `at` predates every rule in the group, the
 * group's earliest rule is used and the result is flagged `historical` so
 * callers can tell an estimate from an exact dated match.
 *
 * Rules are converted to `opts.storageCurrency` (default: the first rule's
 * currency) at construction time, so every `ResolvedPrice` is quoted in one
 * currency and amounts from different rules can be summed. A foreign-currency
 * rule without an `fx` rate is skipped entirely: it resolves like a route with
 * no rule, which callers count as unpriced instead of adding mismatched money.
 *
 * Unparseable dates throw instead of producing `NaN` bounds: `NaN` comparisons
 * are all false, which would otherwise let a broken rule match every instant.
 */
export function createPriceBook(
  rules: readonly PriceRule[],
  opts: PriceBookOptions = {},
): PriceBook {
  const storageCurrency = opts.storageCurrency ?? rules[0]?.currency ?? 'CNY'

  const compiled: CompiledRule[] = []
  rules.forEach((rule, order) => {
    const factor = conversionFactor(rule.currency, storageCurrency, opts.fx)
    // No rate for a foreign currency: the rule cannot be quoted in the
    // storage currency, so it must not match (and must not be guessed).
    // Deliberately before the date parse: a rule that can never match is
    // inert, so its dates are not validated.
    if (factor === undefined) return
    const from = Date.parse(rule.effectiveFrom)
    const to = rule.effectiveTo === undefined ? Number.POSITIVE_INFINITY : Date.parse(rule.effectiveTo)
    if (Number.isNaN(from) || Number.isNaN(to)) {
      throw new Error(`price rule has an unparseable effective date: ${JSON.stringify(rule)}`)
    }
    compiled.push({ rule: quoteIn(rule, storageCurrency, factor), order, from, to: to + DAY_MS - 1 })
  })

  const counts = new Map<string, number>()
  for (const { rule } of compiled) {
    const key = ruleKey(rule.provider, rule.model)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  return {
    storageCurrency,
    resolve(provider, model, at, contextTokens) {
      for (const matches of MATCHERS) {
        let best: CompiledRule | undefined
        let earliest: CompiledRule | undefined
        for (const candidate of compiled) {
          if (!matches(candidate.rule, provider, model)) continue
          if (earliest === undefined
            || candidate.from < earliest.from
            || (candidate.from === earliest.from && candidate.order < earliest.order)) {
            earliest = candidate
          }
          if (at < candidate.from || at > candidate.to) continue
          if (best === undefined
            || candidate.from > best.from
            || (candidate.from === best.from && candidate.order > best.order)) {
            best = candidate
          }
        }
        if (best !== undefined) return priceAt(best.rule, at, false, counts)
        if (earliest !== undefined && at < earliest.from) return priceAt(earliest.rule, at, true, counts)
      }
      // No rule matched. The catalogue is the fallback, never an override: a
      // rate the user configured always wins, even when the snapshot disagrees.
      return catalogPrice(opts.catalog, model, storageCurrency, contextTokens)
    },
  }
}

/**
 * Price a model from the bundled catalogue.
 *
 * The catalogue is quoted in USD; the book may store CNY. A book that stores a
 * currency the catalogue cannot be converted into yields `undefined`, exactly
 * like an unknown rule, rather than a silently misscaled amount.
 *
 * @param catalog - the catalogue, when one was supplied.
 * @param model - the model id as recorded.
 * @param storageCurrency - the book's currency.
 */
function catalogPrice(
  catalog: CatalogLookup | undefined,
  model: string,
  storageCurrency: Currency,
  contextTokens: number | undefined,
): ResolvedPrice | undefined {
  if (catalog === undefined) return undefined
  const entry = catalog.resolve(model)
  if (entry === undefined) return undefined
  // The catalogue is USD per million. A CNY book would need an fx rate the
  // catalogue does not carry, so it stays unpriced instead of guessing.
  if (storageCurrency !== 'USD') return undefined

  // Long-context pricing: the highest tier whose threshold the prompt reached
  // wins. Tiers are ascending, so the last match is the right one. A caller
  // that passes no token count gets the flat rate — pricing a call at a
  // surcharge it may not have earned would overstate spend.
  let rates = entry.rates
  let tierSize: number | undefined
  if (contextTokens !== undefined && contextTokens > 0) {
    for (const tier of entry.tiers) {
      if (contextTokens < tier.size) break
      rates = tier.rates
      tierSize = tier.size
    }
  }

  return {
    perMillion: { ...rates },
    currency: storageCurrency,
    ruleId: `catalog/${entry.id}`,
    historical: false,
    offPeak: false,
    origin: 'catalog',
    ...(tierSize === undefined ? {} : { tierSize }),
  }
}

/**
 * Storage-currency units per one unit of `from`.
 * `fx` is quoted the way people say it: `{ CNY: 7.1 }` with USD storage is
 * 7.1 CNY per USD, so one CNY is 1/7.1 USD. `undefined` means "no usable rate".
 */
function conversionFactor(
  from: Currency,
  to: Currency,
  fx: PriceBookOptions['fx'],
): number | undefined {
  if (from === to) return 1
  const rate = fx?.[from]
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return undefined
  return 1 / rate
}

/** The same rule with its per-million rates converted into `currency`. */
function quoteIn(rule: PriceRule, currency: Currency, factor: number): PriceRule {
  // Compare currencies, not the factor: a foreign rule with an fx rate of
  // exactly 1 still needs its label rewritten to the storage currency, or the
  // UI would pick the wrong symbol for a correctly priced amount.
  if (rule.currency === currency) return rule
  return {
    ...rule,
    currency,
    perMillion: {
      input: rule.perMillion.input * factor,
      output: rule.perMillion.output * factor,
      cacheRead: rule.perMillion.cacheRead * factor,
      cacheWrite: rule.perMillion.cacheWrite * factor,
    },
  }
}

function priceAt(
  rule: PriceRule,
  at: number,
  historical: boolean,
  counts: ReadonlyMap<string, number>,
): ResolvedPrice {
  const perMillion: NormalizedTokens = { ...rule.perMillion }
  const offPeak = rule.offPeak
  const offPeakApplied = offPeak !== undefined && isOffPeak(offPeak, at)
  if (offPeak !== undefined && offPeakApplied) {
    const multiplier = offPeak.multipliers
    if (multiplier.input !== undefined) perMillion.input *= multiplier.input
    if (multiplier.output !== undefined) perMillion.output *= multiplier.output
    if (multiplier.cacheRead !== undefined) perMillion.cacheRead *= multiplier.cacheRead
    if (multiplier.cacheWrite !== undefined) perMillion.cacheWrite *= multiplier.cacheWrite
  }
  // A lone rule keeps the short id (the contract pins `p/*`); once a
  // provider/model carries several dated rules, the date is needed to tell
  // them apart.
  const base = `${rule.provider}/${rule.model}`
  const ruleId = (counts.get(ruleKey(rule.provider, rule.model)) ?? 0) > 1
    ? `${base}@${rule.effectiveFrom}`
    : base
  return {
    perMillion,
    currency: rule.currency,
    ruleId,
    historical,
    offPeak: offPeakApplied,
    ...(offPeakApplied ? { windowKind: offPeak?.kind ?? 'discount' } : {}),
  }
}

function isOffPeak(offPeak: NonNullable<PriceRule['offPeak']>, at: number): boolean {
  if (offPeak.weekdays !== undefined && !offPeak.weekdays.includes(localWeekday(at, offPeak.timezone))) {
    return false
  }
  const clock = localClock(at, offPeak.timezone)
  return offPeak.windows.some((candidate) => inWindow(clock, candidate))
}

const clockFormats = new Map<string, Intl.DateTimeFormat>()
const weekdayFormats = new Map<string, Intl.DateTimeFormat>()

/**
 * Local wall-clock `HH:mm` for an instant. Formatting in the target zone is
 * used instead of hand-rolled UTC offsets so DST and zone databases stay
 * authoritative.
 */
function localClock(at: number, timeZone: string): string {
  let format = clockFormats.get(timeZone)
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    })
    clockFormats.set(timeZone, format)
  }
  return format.format(new Date(at))
}

/** ISO weekday (1 = Monday … 7 = Sunday) in the target zone. */
function localWeekday(at: number, timeZone: string): number {
  let format = weekdayFormats.get(timeZone)
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short' })
    weekdayFormats.set(timeZone, format)
  }
  return WEEKDAYS.indexOf(format.format(new Date(at))) + 1
}

/** `start` is inclusive and `end` exclusive; windows may wrap past midnight. */
function inWindow(clock: string, span: string): boolean {
  const separator = span.indexOf('-')
  if (separator === -1) return false
  const start = span.slice(0, separator)
  const end = span.slice(separator + 1)
  return start <= end
    ? clock >= start && clock < end
    : clock >= start || clock < end
}
