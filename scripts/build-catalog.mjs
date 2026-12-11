// Build the bundled model-price catalogue from models.dev.
//
// ## Why this shape
//
// The catalogue is keyed by *model id*, not by provider/model. A DSH ledger
// records the route the host registered (`deepseek-official`, `magpie`, …);
// models.dev keys its 329 providers by its own names (`openrouter`, `vercel`,
// …). The two never intersect, so a provider-keyed lookup would miss on every
// real record while paying ~500 KB for the index. Model ids, by contrast, are
// recognisable across routes — `group/deepseek-v4.1-flash-1017` still names
// `deepseek-v4.1-flash-1017` once the routing prefix is stripped.
//
// ## What is kept
//
// Only what pricing needs: the four per-million rates, tiered rates for long
// contexts, and the alias table that maps vendor-prefixed spellings onto a
// canonical id. `description`, `modalities`, `reasoning_options`, `limit`,
// `release_date` and the rest are ~89% of the payload and none of it is read
// when computing cost.
//
// ## Usage
//
//   node scripts/build-catalog.mjs [--source <api.json>] [--out <file>]
//
// Without `--source` it downloads https://models.dev/api.json. The committed
// output is what ships; regenerate when prices move.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const args = process.argv.slice(2)
const argOf = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}

const sourcePath = argOf('--source')
const outPath = resolve(root, argOf('--out') ?? 'src/prices/catalog.json')

/** Normalize an id the same way the runtime will. */
export function normalizeModelId(raw) {
  let id = String(raw).trim().toLowerCase()
  // Strip a `:tag` suffix (`:thinking`, `:free`, `:tee`) and any `@region`.
  id = id.replace(/:[a-z0-9_.-]+$/, '').replace(/@[a-z0-9-]+$/, '')
  // Strip vendor namespaces (`deepseek-ai/`, `accounts/fireworks/models/`).
  const slash = id.lastIndexOf('/')
  if (slash !== -1) id = id.slice(slash + 1)
  return id
}

/**
 * Which listing wins when several providers carry the same model id.
 *
 * 64 providers list `deepseek-v4-flash` — from the vendor's own $0.15 to a
 * reseller's $0.0625 and one plan that reports 0. "First seen" would pick
 * whichever happened to come first in the JSON, which is arbitrary and
 * usually a discount reseller. The vendor's own listing is the honest default:
 * it is what the model costs when you buy it from the source, and it matches
 * the built-in DeepSeek table exactly, so the two can never disagree.
 *
 * Ranking, best first:
 *   1. the provider whose id *is* the model's vendor namespace
 *      (`deepseek` for `deepseek/deepseek-v4-flash`);
 *   2. a provider flagged as first-party in the payload;
 *   3. everything else.
 */
function providerRank(provider, model, canonical) {
  const namespace = typeof canonical === 'string' && canonical.includes('/')
    ? canonical.slice(0, canonical.indexOf('/')).toLowerCase()
    : undefined
  if (namespace !== undefined && provider.toLowerCase() === namespace) return 0
  if (model?.provider?.firstParty === true) return 1
  return 2
}

/** Four rates plus tiers, or undefined when the entry carries no usable price. */
function ratesOf(model) {
  const cost = model?.cost
  if (cost === undefined || typeof cost.input !== 'number' || typeof cost.output !== 'number') return undefined
  const rates = [
    cost.input,
    cost.output,
    typeof cost.cache_read === 'number' ? cost.cache_read : 0,
    typeof cost.cache_write === 'number' ? cost.cache_write : 0,
  ]
  // `[input, output, cacheRead, cacheWrite, contextSize]` per tier, ascending.
  const tiers = Array.isArray(cost.tiers)
    ? cost.tiers
      .filter(tier => typeof tier.input === 'number' && typeof tier.output === 'number')
      .map(tier => [
        tier.input,
        tier.output,
        typeof tier.cache_read === 'number' ? tier.cache_read : 0,
        typeof tier.cache_write === 'number' ? tier.cache_write : 0,
        typeof tier.tier?.size === 'number' ? tier.tier.size : 0,
      ])
      .sort((left, right) => left[4] - right[4])
    : undefined
  return tiers === undefined ? rates : [...rates, tiers]
}

const raw = sourcePath === undefined
  ? await (await fetch('https://models.dev/api.json')).text()
  : readFileSync(sourcePath, 'utf8')
const sourceHash = createHash('sha256').update(raw).digest('hex').slice(0, 16)
const api = JSON.parse(raw)

const aliases = {}
/** key → every listing for that id, so the winner can be chosen after the sweep. */
const candidates = new Map()
let pairs = 0
let priced = 0

for (const [provider, entry] of Object.entries(api)) {
  for (const [id, model] of Object.entries(entry.models ?? {})) {
    pairs += 1
    const rates = ratesOf(model)
    if (rates === undefined) continue
    priced += 1

    const key = normalizeModelId(id)
    const canonical = model.canonical_model_id
    const list = candidates.get(key)
    const candidate = { rates, rank: providerRank(provider, model, canonical), provider }
    if (list === undefined) candidates.set(key, [candidate])
    else list.push(candidate)

    if (typeof canonical === 'string') {
      const canonicalKey = normalizeModelId(canonical)
      if (canonicalKey !== key && aliases[key] === undefined) aliases[key] = canonicalKey
    }
    // The provider-qualified spelling is a real alias too: `deepseek-ai/X`
    // normalizes to `x`, but the raw form is what a ledger may record.
    const rawKey = String(id).toLowerCase()
    if (rawKey !== key && aliases[rawKey] === undefined) aliases[rawKey] = key
  }
}

/**
 * Pick one listing per model id.
 *
 * A vendor's own listing always wins. When no vendor lists the id — the common
 * case for reseller-only names like `deepseek-v4.1-flash-1017` — the *most
 * common* price is used rather than the first or the cheapest. 31 of 89
 * providers agree on $0.30 for that model; the $0.14 that happened to appear
 * first is one reseller's discount, and picking it would understate every
 * session. The mode is the closest thing to a list price the catalogue has.
 */
function pickWinner(list) {
  const firstParty = list.filter(candidate => candidate.rank === 0)
  if (firstParty.length > 0) return firstParty[0]
  const counts = new Map()
  for (const candidate of list) {
    const signature = JSON.stringify(candidate.rates)
    const bucket = counts.get(signature)
    if (bucket === undefined) counts.set(signature, { candidate, count: 1 })
    else bucket.count += 1
  }
  let best
  for (const bucket of counts.values()) {
    if (best === undefined || bucket.count > best.count) best = bucket
  }
  return best.candidate
}

const models = {}
for (const [key, list] of candidates) models[key] = pickWinner(list).rates

const payload = {
  // Bump when the row layout changes; the loader refuses an unknown version.
  v: 1,
  // Provenance: which upstream snapshot this file was cut from.
  source: 'models.dev',
  fetchedAt: new Date().toISOString().slice(0, 10),
  sourceHash,
  // modelId -> [input, output, cacheRead, cacheWrite, tiers?]
  models,
  // spelling -> canonical modelId
  aliases,
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, `${JSON.stringify(payload)}\n`)

const bytes = statSync(outPath).size
console.log(
  `catalog: ${Object.keys(models).length} models, ${Object.keys(aliases).length} aliases `
  + `from ${priced}/${pairs} priced pairs → ${outPath} (${(bytes / 1024).toFixed(0)} KB)`,
)
