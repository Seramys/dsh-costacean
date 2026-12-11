/**
 * The bundled model-price catalogue.
 *
 * ## Why a catalogue at all
 *
 * A ledger records whatever route the host registered (`deepseek-official`,
 * `magpie`, `astudio`, …). Only a handful of models can be priced from a
 * hand-written table, so every other route used to land in "unpriced": tokens
 * counted, money zero. This catalogue is the general answer — a snapshot of
 * models.dev covering ~2.2k model ids, keyed by model name rather than by
 * provider, because provider ids never intersect between the two systems.
 *
 * ## Shape
 *
 * `models` maps a normalized model id to `[input, output, cacheRead,
 * cacheWrite, tiers?]`, rates per million tokens in USD. `aliases` maps other
 * spellings (`deepseek-ai/DeepSeek-V4-Flash`, `deepseek/deepseek-v4-flash`)
 * onto the key they normalize to.
 *
 * ## Loading
 *
 * The payload ships as a string and is parsed on the first pricing request: a
 * host that never opens the cost panel never pays for it. Parsing the 244 KB
 * measures at ~3.5 ms, against ~13 ms to inline the same data as a JS literal
 * (which V8 parses at module load) and ~420 ms for the full 6.6 MB payload.
 *
 * The module is pure apart from that one parse; tests pass a snapshot directly.
 */
import { CATALOG_JSON } from './prices/catalog-data.ts'

/** One tier: rates apply once the context reaches `size` tokens. */
export interface CatalogTier {
  size: number
  rates: CatalogRates
}

/** Four per-million rates, in the price book's storage currency (USD). */
export interface CatalogRates {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/** A resolved catalogue entry. */
export interface CatalogEntry {
  /** The key the entry was found under, for diagnostics. */
  id: string
  rates: CatalogRates
  /** Ascending by `size`; empty when the model has flat pricing. */
  tiers: readonly CatalogTier[]
}

/** The on-disk payload. */
interface CatalogPayload {
  v: number
  source: string
  fetchedAt: string
  sourceHash: string
  models: Record<string, number[] | Array<number | number[][]>>
  aliases: Record<string, string>
}

/** The layout this build understands; a newer file is refused, not guessed at. */
const SUPPORTED_VERSION = 1

/**
 * Normalize a model id the way the catalogue is keyed.
 *
 * Ledger ids carry route decoration the catalogue has never heard of:
 * `group/deepseek-v4.1-flash-1017` (a routing group), `TEE/…`, `:thinking`
 * tags, `@eu` regions. What identifies the model is the last path segment with
 * those suffixes removed. The same rule runs in `scripts/build-catalog.mjs`,
 * so the keys and the lookups cannot drift.
 *
 * @param raw - the model id exactly as the ledger recorded it.
 * @returns the catalogue key, or an empty string for a blank id.
 */
export function normalizeModelId(raw: string): string {
  let id = String(raw).trim().toLowerCase()
  id = id.replace(/:[a-z0-9_.-]+$/, '').replace(/@[a-z0-9-]+$/, '')
  const slash = id.lastIndexOf('/')
  if (slash !== -1) id = id.slice(slash + 1)
  return id
}

/**
 * Service-tier suffixes a vendor appends to a model's name.
 *
 * DSH does not model "fast mode" as a request flag — it exposes the faster
 * deployment as its own model id (`qoder-cn/fast`, `codearts/speed`,
 * `kimi-k2.6-fast`). The catalogue lists many of those directly; for the ones
 * it does not, the base model's rate is a far better answer than "unpriced",
 * because a faster tier is the same model on faster hardware. Ordered longest
 * first so `-ultra-fast` is stripped before `-fast`.
 */
const TIER_SUFFIXES: readonly string[] = [
  '-ultra-fast', '-ultrafast', '-highspeed', '-high-speed', '-speed', '-fast', '-flex', '-spot', '-economy',
]

/**
 * Strip a service-tier suffix, if the id carries one.
 * @param id - a normalized model id.
 * @returns the base id, or undefined when there was no suffix to strip.
 */
export function stripTierSuffix(id: string): string | undefined {
  for (const suffix of TIER_SUFFIXES) {
    if (id.length <= suffix.length || !id.endsWith(suffix)) continue
    return id.slice(0, -suffix.length)
  }
  return undefined
}

/**
 * Levenshtein distance, bounded: rows are trimmed to a band around the
 * diagonal, so comparing a short id against thousands of candidates stays
 * cheap. The distance is exact for the band it explores, which is all the
 * threshold below needs.
 */
function editDistance(left: string, right: string, ceiling: number): number {
  if (left === right) return 0
  if (Math.abs(left.length - right.length) > ceiling) return ceiling + 1
  const width = right.length + 1
  let previous = new Array<number>(width)
  let current = new Array<number>(width)
  for (let index = 0; index < width; index += 1) previous[index] = index
  for (let row = 1; row <= left.length; row += 1) {
    current[0] = row
    let rowBest = current[0]!
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1
      const value = Math.min(
        previous[column]! + 1,
        current[column - 1]! + 1,
        previous[column - 1]! + cost,
      )
      current[column] = value
      if (value < rowBest) rowBest = value
    }
    // Every remaining row can only add to this best, so an already-failing
    // candidate is abandoned early.
    if (rowBest > ceiling) return ceiling + 1
    const swap = previous
    previous = current
    current = swap
  }
  return previous[right.length]!
}

/** How close a candidate must be, as a fraction of the longer id's length. */
const SUGGESTION_THRESHOLD = 0.45

/**
 * Shortest normalized id worth suggesting against. Below this the id is a
 * generic word rather than a model name, and every "match" is a coincidence.
 */
const MIN_SUGGESTIBLE_LENGTH = 5

/**
 * Whether two ids start with the same recognizable stem.
 *
 * Guards the case where the query normalizes down to a single generic word
 * (`qoder-cn/fast` → `fast`): without this, every `*-fast` model in the
 * catalogue scores equally well and the user is offered `fastgpt`.
 */
function sharesPrefix(query: string, candidate: string): boolean {
  const stem = Math.min(4, query.length)
  if (stem < 3) return false
  return candidate.startsWith(query.slice(0, stem))
}

/**
 * Score how similar two model ids are, in `0…1`.
 *
 * Exact suffix matches score highest because that is the common real case: a
 * route prefixes a model it proxies (`deepseek/deepseek-v4-flash`), or a
 * vendor adds a build tag (`deepseek-v4-flash-0731`).
 */
function similarity(query: string, candidate: string): number {
  if (candidate === query) return 1
  if (candidate.includes(query) || query.includes(candidate)) {
    const shorter = Math.min(query.length, candidate.length)
    const longer = Math.max(query.length, candidate.length)
    return 0.7 + 0.25 * (shorter / longer)
  }
  const ceiling = Math.ceil(Math.max(query.length, candidate.length) * SUGGESTION_THRESHOLD)
  const distance = editDistance(query, candidate, ceiling)
  if (distance > ceiling) return 0
  return Math.max(0, 1 - distance / Math.max(query.length, candidate.length))
}

/** Split a row into its flat rates and optional tier list. */
function entryOf(id: string, row: readonly unknown[]): CatalogEntry | undefined {
  const [input, output, cacheRead, cacheWrite] = row
  if (typeof input !== 'number' || typeof output !== 'number') return undefined
  const rates: CatalogRates = {
    input,
    output,
    cacheRead: typeof cacheRead === 'number' ? cacheRead : 0,
    cacheWrite: typeof cacheWrite === 'number' ? cacheWrite : 0,
  }
  const rawTiers = row[4]
  const tiers: CatalogTier[] = []
  if (Array.isArray(rawTiers)) {
    for (const tier of rawTiers) {
      if (!Array.isArray(tier)) continue
      const [tInput, tOutput, tRead, tWrite, size] = tier
      if (typeof tInput !== 'number' || typeof tOutput !== 'number' || typeof size !== 'number') continue
      tiers.push({
        size,
        rates: {
          input: tInput,
          output: tOutput,
          cacheRead: typeof tRead === 'number' ? tRead : 0,
          cacheWrite: typeof tWrite === 'number' ? tWrite : 0,
        },
      })
    }
    tiers.sort((left, right) => left.size - right.size)
  }
  return { id, rates, tiers }
}

/** A model the catalogue does not know, with the nearest ids it does. */
export interface CatalogSuggestion {
  /** The model id the catalogue would price. */
  id: string
  /** Its input rate per million, for the UI to show before the user accepts. */
  inputRate: number
  /** All four rates, so accepting the suggestion writes a complete rule. */
  rates: CatalogRates
  /**
   * Similarity score in `0…1`; higher is closer. Only suggestions above the
   * threshold are returned, so an unrelated id gets an empty list rather than
   * a misleading near-miss.
   */
  score: number
}

/** A loaded, queryable catalogue. */
export interface PriceCatalog {
  /** Upstream snapshot date, for the caliber page. */
  readonly fetchedAt: string
  /** How many model ids the snapshot carries. */
  readonly size: number
  /**
   * Look a model up.
   * @param model - the model id as recorded (any spelling).
   * @returns the entry, or undefined when the catalogue does not know it.
   */
  resolve(model: string): CatalogEntry | undefined
  /**
   * Nearest catalogue ids for a model the catalogue does not know.
   *
   * This is what turns "unpriced" into something actionable: a route the
   * snapshot has never heard of (`qoder-cn/fast`) usually names a model that
   * *is* in it, and the user can accept the match with one click instead of
   * typing rates by hand.
   *
   * @param model - the model id as recorded.
   * @param limit - how many candidates to return.
   * @returns suggestions, closest first; empty when nothing is close enough.
   */
  suggest(model: string, limit?: number): CatalogSuggestion[]
}

/**
 * Build a catalogue over an already-parsed payload.
 * @param payload - the JSON as shipped (or a test fixture).
 */
export function createCatalog(payload: CatalogPayload): PriceCatalog {
  if (payload.v !== SUPPORTED_VERSION) {
    throw new Error(`dsh-costacean: price catalog version ${String(payload.v)} is not supported (expected ${SUPPORTED_VERSION})`)
  }
  const entries = new Map<string, CatalogEntry>()
  for (const [key, row] of Object.entries(payload.models)) {
    const entry = entryOf(key, row as readonly unknown[])
    if (entry !== undefined) entries.set(key, entry)
  }
  const aliases = payload.aliases

  const lookup = (model: string): CatalogEntry | undefined => {
    const key = normalizeModelId(model)
    if (key === '') return undefined
    const direct = entries.get(key)
    if (direct !== undefined) return direct
    // Aliases are keyed by the *raw* lowercased spelling and by the normalized
    // one; either can point at a canonical id.
    const rawKey = String(model).trim().toLowerCase()
    for (const candidate of [rawKey, key]) {
      const target = aliases[candidate]
      if (target === undefined) continue
      const aliased = entries.get(target)
      if (aliased !== undefined) return aliased
    }
    // A service-tier variant the catalogue does not list by name still has a
    // base model it is a faster deployment of.
    const base = stripTierSuffix(key)
    if (base === undefined) return undefined
    const baseEntry = entries.get(base)
    if (baseEntry !== undefined) return { ...baseEntry, id: `${baseEntry.id} (${key})` }
    const baseAlias = aliases[base]
    if (baseAlias === undefined) return undefined
    const aliasedBase = entries.get(baseAlias)
    return aliasedBase === undefined ? undefined : { ...aliasedBase, id: `${aliasedBase.id} (${key})` }
  }

  const suggest = (model: string, limit = 3): CatalogSuggestion[] => {
    const raw = String(model).trim().toLowerCase()
    const key = normalizeModelId(model)
    // A query this short carries no identity of its own (`fast`, `speed`), so
    // any match would be coincidence. Staying silent is more honest than
    // offering `fastgpt` for a route called `qoder-cn/fast`.
    if (key.length < MIN_SUGGESTIBLE_LENGTH) return []

    // Search both spellings. The normalized id is usually the better query,
    // but a bare tier word (`qoder-cn/fast` → `fast`) is too generic to match
    // anything; the full route then still contributes its vendor segment.
    const queries = raw === key ? [key] : [key, raw]
    const best = new Map<string, number>()
    for (const query of queries) {
      for (const id of entries.keys()) {
        const score = similarity(query, id)
        if (score < SUGGESTION_THRESHOLD) continue
        const previous = best.get(id)
        if (previous === undefined || score > previous) best.set(id, score)
      }
    }

    // A one-word query like `fast` matches dozens of unrelated ids equally
    // well. Those are noise, not a hint: drop anything that does not also
    // share a meaningful prefix with the query.
    const scored: CatalogSuggestion[] = []
    for (const [id, score] of best) {
      const entry = entries.get(id)
      if (entry === undefined) continue
      if (key.length < 6 && !sharesPrefix(key, id)) continue
      scored.push({ id, inputRate: entry.rates.input, rates: entry.rates, score })
    }
    scored.sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    return scored.slice(0, limit)
  }

  return {
    fetchedAt: payload.fetchedAt,
    size: entries.size,
    resolve: lookup,
    suggest,
  }
}

let cached: PriceCatalog | undefined

/**
 * The catalogue bundled with this build. Parsed on first use and kept for the
 * lifetime of the process.
 */
export function bundledCatalog(): PriceCatalog {
  if (cached === undefined) {
    cached = createCatalog(JSON.parse(CATALOG_JSON) as CatalogPayload)
  }
  return cached
}

/** Drop the memoized catalogue (tests only). */
export function resetBundledCatalog(): void {
  cached = undefined
}
