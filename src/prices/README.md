# Bundled prices

`deepseek.json` is pure data (JSON cannot carry comments); this file records
where the numbers came from and how they are encoded.

## Provenance

- Source: <https://api-docs.deepseek.com/quick_start/pricing> ("Models & Pricing").
- Fetched: **2026-12-08** (English page as served on that date).
- Currency: **USD**, per 1,000,000 tokens.

Official table at capture time:

| Model | Cache hit (off-peak / peak) | Cache miss (off-peak / peak) | Output (off-peak / peak) |
| --- | --- | --- | --- |
| `deepseek-flash` | $0.003 / $0.006 | $0.15 / $0.3 | $0.6 / $1.2 |
| `deepseek-v4-pro` | $0.022 / $0.044 | $0.66 / $1.32 | $1.98 / $3.96 |

The page states off-peak rates are **half** of peak rates. Peak hours are
**01:00–04:00 and 06:00–10:00 UTC, Monday through Friday**, excluding Chinese
public holidays; all other hours are off-peak.

## Provider and model ids

- The built-in rules use `provider: "*"` and match on the **model id alone**:
  a DeepSeek model costs the same whichever route serves it, and the host's
  route ids (`deepseek-official`, `magpie`, …) are not stable across versions.
  A specific provider in a user rule still wins over the wildcard.
- The model ids the harness catalog exposes are `deepseek-v4-flash`,
  `deepseek-v4-pro` and `deepseek-v4-flash-vision-exp`
  (`packages/llm/llm-deepseek/src/index.ts`, `DEFAULT_MODELS`), so the main
  rules use exactly those ids.
- The official page at capture time recommends `deepseek-flash` as a model
  name and says `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` are
  still accepted and billed at the Flash price. The JSON therefore keeps a
  `deepseek-flash` alias rule at the same price, plus a `deepseek/*` wildcard
  for retired names such as `deepseek-chat`/`deepseek-reasoner` (Flash price;
  re-verify before relying on this for invoices).

## Encoding

- The rules store the **off-peak** price as the base and apply a **2×**
  multiplier inside the UTC peak windows. That makes off-peak exactly half of
  peak, matching the official statement.
- `input` is the cache-*miss* price. The harness DeepSeek adapter already
  subtracts cache hits from `inputTokens`
  (`packages/llm/llm-deepseek/src/translate.ts`, `mapUsage`), so `cacheRead`
  maps to the cache-hit price and the buckets must not be mixed.
- `cacheWrite` is `0`: DeepSeek never reports cache writes and does not bill
  them.
- The `weekdays: [1,2,3,4,5]` filter encodes Monday–Friday. The rule engine has
  no holiday calendar, so **Chinese public holidays are not modelled**: a
  holiday falling inside a peak window is priced at the 2× peak rate. Add
  explicit dated rules or extend the engine if exact holiday billing matters.
- `effectiveFrom` is the capture date (`2026-12-08`) because the official page
  does not publish when this schedule took effect. For timestamps before the
  earliest rule in a provider/model group, `resolve` falls back to that
  earliest rule and returns `historical: true`, so the panel shows an estimated
  price instead of zero. Treat such values as estimates and add dated rules
  when historical accuracy matters.
- `ruleId` is `provider/model` while a provider/model has one rule; once it has
  several dated rules, the effective date is appended
  (`*/deepseek-v4-flash@2026-12-08`) so the matches are distinguishable.

Prices change without notice — re-fetch the official page and update this file
and the capture date whenever the table moves.

## The bundled catalogue (`catalog.json`)

`catalog.json` is a trimmed [models.dev](https://models.dev) snapshot that
prices every model the rules above do not cover. It is generated, never edited:

```
node scripts/build-catalog.mjs            # downloads https://models.dev/api.json
node scripts/build-catalog.mjs --source <file>   # or cut from a local copy
```

Shape (version 1):

```jsonc
{
  "v": 1,
  "source": "models.dev",
  "fetchedAt": "2026-12-10",
  "sourceHash": "…",              // sha256 of the upstream bytes, first 16 chars
  "models": {                    // model id -> [input, output, cacheRead, cacheWrite, tiers?]
    "deepseek-v4-flash": [0.15, 0.6, 0.003, 0],
    "tiered-model": [1, 2, 0.1, 0, [[2, 4, 0.2, 0, 200000]]]
  },
  "aliases": {                   // alternate spelling -> canonical model id
    "deepseek-ai/deepseek-v4-flash": "deepseek-v4-flash"
  }
}
```

**Why keyed by model, not provider.** A DSH ledger records the route the host
registered (`deepseek-official`, `magpie`, `astudio`); models.dev keys its 329
providers by its own names (`openrouter`, `vercel`, …). None of our route ids
exist there, so a provider-keyed lookup would miss on every real record. Model
ids survive the trip: `group/deepseek-v4.1-flash-1017` normalizes to
`deepseek-v4.1-flash-1017`, which the catalogue knows.

**What was cut.** The upstream payload is 6.6 MB; ~89% of it is `description`,
`modalities`, `reasoning_options`, `limit`, `release_date`, `canonical_model_id`
and capability flags — none of which pricing reads. The generated file keeps
the four rates, the tiered rates, and the alias table, and is ~244 KB.

**Which listing wins.** 64 providers list `deepseek-v4-flash` at prices from
$0.0625 to $0.5. The vendor's own listing (`deepseek` for
`deepseek/deepseek-v4-flash`) always wins, which is why the catalogue agrees
with the hand-written table exactly. When only resellers list a model, the most
common price is used rather than the cheapest — one reseller's discount must
not understate every session.

**Tiered rates are applied.** When a record's prompt side (input + cache read
+ cache write) reaches a tier's `size`, that tier's rates replace the flat ones
for the whole call, and `ResolvedPrice.tierSize` records which tier fired. A
caller with no token count gets the flat rate rather than a guessed surcharge.

**Service-tier variants.** DSH exposes faster deployments as their own model
ids (`qoder-cn/fast`, `codearts/speed`, `kimi-k2.6-fast`). The catalogue lists
81 of them directly; for the rest, a trailing `-fast` / `-speed` /
`-highspeed` / `-ultrafast` / `-flex` / `-spot` / `-economy` is stripped and
the base model's rate is used, because a faster tier is the same model on
faster hardware. The resolved id keeps both names so the panel can explain it.

**Known gap.** `experimental.modes.*.cost` (179 models) is not carried. Those
are provider-side declarations that a model *can* run in a cheaper or pricier
mode; DSH records no mode on a usage record, so there is nothing to match
against. When a vendor exposes the mode as its own model id, the row above
already covers it.
