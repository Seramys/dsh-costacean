<div align="center">

<img src="assets/readme/hero.png" alt="dsh-costacean — the DSH cost meter: see where every cent goes" width="100%" />

# dsh-costacean

**The cost meter for DeepSeek Harness** · per-model pricing · six cuts · cache and peak ledgers · budgets that change colour

[![CI](https://github.com/Seramys/dsh-costacean/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Seramys/dsh-costacean/actions/workflows/ci.yml) [![Release](https://github.com/Seramys/dsh-costacean/actions/workflows/release.yml/badge.svg)](https://github.com/Seramys/dsh-costacean/actions/workflows/release.yml) [![npm](https://img.shields.io/npm/v/dsh-costacean?color=2557D6&label=npm)](https://www.npmjs.com/package/dsh-costacean) [![License: MIT](https://img.shields.io/badge/License-MIT-2557D6?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/Node-%E2%89%A520-2F6F4F?style=flat-square)](package.json) [![DSH](https://img.shields.io/badge/DSH-%E2%89%A50.2.0--rc.1-4F46E5?style=flat-square)](#compatibility) [![Local only](https://img.shields.io/badge/network-zero-B0740F?style=flat-square)](#privacy)

> "Models charge by the token. A plugin should tell you what those tokens cost."

**Turns DSH session usage into money you can explain.** Priced per model, cut by workspace / preset / model / tool / source / session, with cache hits and peak windows booked separately. The budget bar turns amber at 80% and red at 100%. Everything is computed locally — not one network request.

[See it](#see-it) · [Quick start](#quickstart) · [Six views](#views) · [Pricing](#pricing) · [Budgets](#budget) · [Settings](#settings) · [HTTP API](#api) · [Development](#dev) · [中文](README.md)

</div>

---

## Why it exists

Every step in DSH burns tokens, but you usually only see the total on a bill later. Three questions stay unanswered:

- **How much did this month cost, and in which workspace?**
- **How much did the cache actually save, and did I hit the peak surcharge?**
- **Which tool is the expensive one, and what would another model save?**

dsh-costacean puts those answers in one panel and hangs it in two places: the full-page sidebar panel and the pixel whale above the composer. The panel's own **Settings** tab holds appearance, language and data; the host's Settings dialog deliberately has no cost section. The whale follows the budget colour, so you know the money is running out without opening anything.

The blank home is a **pond**: hold a whale to drag it anywhere, add more with `+`, copy and paste with Ctrl+C / Ctrl+V to build a badge wall, and give each one its own skin.

> **Scope**: this works on the **draft and ledger layer** (local session events), not a gateway. It never intercepts or rewrites a model request, and it makes no claim about egress-side cost protection. A gateway-style plugin can be installed **alongside** it — different layers, no conflict.

---

## What it is / is not

| It is | It is not |
| --- | --- |
| A local ledger that prices session usage | A cloud billing reconciliation tool |
| A spend panel across six cuts | Yet another general APM |
| Deterministic peak/cache maths, offline | Gateway-side interception or rewriting |
| A DSH bundle that works without the network | A SaaS that fetches prices online |

---

<a id="see-it"></a>

## See it

<table>
  <tr>
    <td width="50%"><img src="assets/readme/panel-overview.png" alt="Overview: monthly total, budget ring, trend, six-cut ranking" /></td>
    <td width="50%"><img src="assets/readme/panel-analysis.png" alt="Analysis: range, daily heat, peak split, cache ledger" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Overview — monthly total, budget ring, trend and ranking; tool rows drill down</sub></td>
    <td align="center"><sub>Analysis — custom range, daily heat, peak/off-peak split, cache savings</sub></td>
  </tr>
  <tr>
    <td><img src="assets/readme/panel-sessions.png" alt="Sessions: sorted by spend, drill into each step" /></td>
    <td><img src="assets/readme/panel-prices.png" alt="Prices: rules in force, bundled catalogue, one-click fixes for unpriced models" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Sessions — who costs most; per-step model, source, four token buckets, tool attribution</sub></td>
    <td align="center"><sub>Prices — rules in force, unpriced models with suggestions, display rate</sub></td>
  </tr>
</table>

<img src="assets/readme/six-views.png" alt="Six views, six questions" width="100%" />

> Screenshots come from the in-repo preview harness (`.preview/harness`, fixed fixtures), not live data.

---

<a id="quickstart"></a>

## Quick start

### 1. Install

In the DSH desktop app: **Plugins → Add plugin**, then the package name:

```text
dsh-costacean
```

Or from the CLI:

```bash
dsh plugin --profile desktop add dsh-costacean
```

> The package ships its own `dsh.bundle` manifest, so installing it appends the bundle to the profile's `dsh.profile.bundles`; no hand-editing `cordis.patch.yml`.

**From a tarball** (local development or an offline machine):

```bash
npm install --legacy-peer-deps
npm run build && npm run build:types
npm pack
dsh plugin --profile desktop add ./dsh-costacean-0.1.2.tgz
```

Or do both steps and verify the result:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install.ps1
# a different profile / a global CLI:
powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Profile web -Dsh dsh
```

### 2. Restart DSH

The plugin mounts when the profile boots. Restart DSH (or run `dsh web`); the whale icon appears in the sidebar rail.

### 3. Open the panel

Click the whale in the sidebar, or the little whale above the composer. You get:

- This month's total, the budget ring and the trend
- Workspace / preset / model / tool / source / session rankings
- A tool row drills into the tool ledger; a session row into the session ledger

> No entry after installing? Check that `dsh.profile.bundles` in the profile's `package.json` lists `dsh-costacean`, then restart. See [troubleshooting](#faq).

Uninstall:

```bash
dsh plugin --profile desktop remove dsh-costacean
```

---

<a id="views"></a>

## Six views, six questions

| Page | Answers | Contains |
| --- | --- | --- |
| **Overview** | How much this month? | Monthly total, budget ring, trend, six-cut ranking, notices (unpriced, timezone fallback, estimates) |
| **Analysis** | Which days and models? | Today/week/month/custom range, daily heat, peak split, cache ledger, subagent share, model and workspace rankings |
| **Sessions** | Which session is the expensive one? | Sort by cost/time/steps; per-step model, source, four token buckets, tool attribution, long-context tier |
| **Tools** | Which tool burns the most tokens? | Tool share ranking, daily trend, per-call ledger (contributed input, result chars) |
| **Budget** | How far from the limit? | Four scopes × day/month, progress bar, remaining, create and two-step delete |
| **Prices** | How was this price computed? | Rules in force, bundled catalogue, unpriced models with one-click fixes, display rate, data contract |

Drill-down keeps the previous filter: Overview → Sessions/Tools → detail; a tool chip in a session jumps to the tool page, and a session id in the tool page jumps back.

---

<a id="pricing"></a>

## Pricing

<img src="assets/readme/pricing-layers.png" alt="Three pricing layers: rules, models.dev catalogue, unpriced" width="100%" />

### Three layers, first match wins

1. **Rules** — four bundled DeepSeek rules (`src/prices/deepseek.json`) plus whatever you configure. A rule you set always wins.
2. **Bundled catalogue** — `src/prices/catalog.json`, an offline models.dev snapshot covering 2224 model ids, with long-context tiers and an alias table. Matched by **model name**, not provider: DSH route ids (`deepseek-official`, `magpie`, `group/...`) never intersect models.dev provider ids.
3. **Unpriced** — a route nothing matches still counts its tokens and usage at zero money; the panel names the missing models and offers a one-click rule from the catalogue's suggestion.

### The money rules (load-bearing)

- Currency: **USD per 1,000,000 tokens**; amounts accumulate as integer cents, so no sub-cent drift.
- `input` is the **cache-miss** price; `cacheRead` is the **cache-hit** price; `cacheWrite` is 0 (DeepSeek never bills cache writes).
- **Peak windows**: bundled DeepSeek rules use the off-peak price as the base and multiply by 2 inside the busy windows (01:00–04:00 and 06:00–10:00 UTC, Monday–Friday). A rule declares `offPeak.kind` as a **surcharge** or a **discount**, and the analysis page buckets and labels by the real direction — a 2× peak charge is never described as an "off-peak discount".
- **Long-context tiers**: once the prompt side (input + cacheRead + cacheWrite) reaches a tier's threshold, the whole call bills at that tier, and the session ledger shows which tier fired.
- **Historical estimates**: usage older than the earliest dated rule is priced with that rule and flagged `estimated` — the session ledger marks the amount with `*` and a tooltip.
- **Tool shares**: a tool's share is the extra input it contributed to the **next** call, split by result length with the remainder distributed; it is never added to the total a second time.

### Change the price table

Two paths, neither needs a rebuild:

1. **In the UI** — open **Prices & caliber**, add a model, or accept a suggested rate; custom rules have a remove button. The host replaces the live rule set **atomically**.
2. **In profile config** — add a `prices` array to the `dsh-costacean` row in `~/.dsh/profiles/<profile>/cordis.patch.yml`; rules there are appended after the built-in table.

A rule looks like this:

```jsonc
{
  "provider": "*",              // "*" is a provider wildcard
  "model": "deepseek-v4-flash",
  "currency": "USD",
  "perMillion": { "input": 0.15, "output": 0.6, "cacheRead": 0.003, "cacheWrite": 0 },
  "effectiveFrom": "2026-12-08",
  "offPeak": {
    "kind": "peak",             // peak = surcharge window; discount = discount window
    "timezone": "UTC",
    "windows": ["01:00-04:00", "06:00-10:00"],
    "weekdays": [1, 2, 3, 4, 5],
    "multipliers": { "input": 2, "output": 2, "cacheRead": 2 }
  }
}
```

> Provenance and snapshot dates live in [`src/prices/README.md`](src/prices/README.md). Regenerate the catalogue with `node scripts/build-catalog.mjs` (it is committed, so builds stay offline).

---

<a id="budget"></a>

## Budgets

Four scopes, two periods:

| Scope | Matches | Typical use |
| --- | --- | --- |
| `global` | All spend | "Keep this month under $40" |
| `workspace` | A workspace cwd (**exact match**) | "$7/day for this repo" |
| `preset` | An agent preset name | "$3/day for the research preset" |
| `session` | One session id | "$1.50 for this long-running session" |

- Precedence `session > workspace > preset > global`; within a scope the **smallest limit** wins (the tightest one). A same-scope, same-amount tie goes to the **day** rule (a day window is the tighter of the two) and never depends on array order.
- **Amber at 80%, red at 100%**, decided by integer cross-multiplication so the boundary never jitters on a float.
- The panel, the budgets page and the whale call **one evaluation function**, so they cannot disagree. The whale uses its session's cwd and id as focus, so workspace and session rules apply there too.
- Budgets persist exactly like the price table (next section), so a restart does not lose them.

---

<a id="settings"></a>

## Settings and persistence

**Panel → Settings** is the only settings surface (the host's Settings dialog has no cost section):

- **Appearance** — theme (light / dark).
- **Preferences** — whale switch, motion strength (full / subtle / off), default panel dimension.
- **Language** — 中文 / English (defaults to the browser language); switching repaints the whole page in place.
- **Display rate** — CNY per 1 USD, used only for the parenthesised estimate.
- **Clear records** — two-step confirmation that reports how many records it removed.

Price rules live on **Prices & caliber**, budget rules on **Budget** — next to the numbers they affect, not in Settings.

### What survives a restart

| Item | Stored in | After restart |
| --- | --- | --- |
| Price rules, budget rules | Host-side state file (atomic write) | Kept |
| Display rate, default dimension, whale switch/motion, language, theme | Browser `localStorage` | Kept |
| Usage records | Host memory (rebuilt from session logs) | Re-folded from the session logs |

The host-side state file, in priority order:

```text
$DSH_COSTACEAN_STATE          # explicit
$DSH_HOME/dsh-costacean.json  # DSH's own home
~/.dsh/dsh-costacean.json     # fallback
```

The profile config can also set `stateFile` to a path, or `false` to disable persistence. Writes are **atomic** (temp file + rename); a corrupt file never fails the host boot — it logs a warning and falls back to the built-in table.

### Display rate

The ledger, budgets and price table are always kept in **USD**, and the UI leads with USD. CNY is only a **reference estimate** in parentheses beside it:

- The rate under Panel → Settings is **CNY per 1 USD**, default `7.1`; at `7.1`, `$10.00` shows `(≈¥71.00)` next to it.
- Empty → USD only, with no CNY estimate.
- A zero, negative or non-numeric value is rejected and cleared; nothing wrong is ever shown.
- The estimate is not a bill; the provider's invoice is the source of truth.

---

<a id="api"></a>

## HTTP API

The panel and the whale read through local HTTP routes. Every read passes a Host/Origin check; every write additionally requires a **loopback** peer, so a LAN client forging `Host: 127.0.0.1` still cannot write. Write bodies are capped at 64 KiB, and each write emits an audit line before and after.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/dsh-costacean/api/summary?period=day\|month\|all` | Today / this month / all retained history |
| `GET` | `/dsh-costacean/api/analysis?from=&to=` | Range analysis (400 days max; longer ranges keep the most recent 400) |
| `GET` | `/dsh-costacean/api/sessions` | Session ledger list |
| `GET` | `/dsh-costacean/api/sessions/:id` | One session's step ledger |
| `GET` | `/dsh-costacean/api/tools` | Tool attribution ranking |
| `GET` | `/dsh-costacean/api/tools/:name` | One tool's daily trend and call ledger |
| `GET` | `/dsh-costacean/api/meta` | Timezone, caps, record counts, unpriced routes |
| `GET` | `/dsh-costacean/api/prices` | Active price rules |
| `PUT` | `/dsh-costacean/api/prices` | Replace price rules (atomic) |
| `GET` | `/dsh-costacean/api/budgets` | Active budget rules |
| `PUT` | `/dsh-costacean/api/budgets` | Replace budget rules (atomic) |

A malformed URL escape returns 404 instead of hanging the request.

---

<a id="compatibility"></a>

## Compatibility

- **DSH** `>=0.2.0-rc.1` (`engines.dsh`) with **no upper bound**: every stable and prerelease from 0.2.0-rc.1 on installs, including 0.3.x and later. The floor is 0.2.0-rc.1.
- **Node** `>=20` for the host half.
- **React** 18 as a peer dependency (supplied by the shell module table, not bundled).
- Hosts with a native sidebar panel (0.2.x and later): sidebar rail icon plus the full-page panel.
- Hosts without one: degrades to a **footer button plus a floating overlay**; the whale and the panel's settings page still appear.

Apart from React, the client bundle imports nothing from the host module table: the `@deepseek-ai/*` API is consumed **structurally** through the injected `slots` service, so no host UI package is imported at runtime.

---

<a id="privacy"></a>

## Privacy and security

- **Zero network requests** — the panel reads local routes only; the bundled catalogue is a snapshot, not a fetch.
- **Nothing is uploaded** — usage, prices and budgets stay in local memory and local files.
- **Writes are loopback-only** — a LAN client cannot write rules even by forging `Host`.
- **Atomic state writes** — a failed write leaves the old file, never half a rule set.
- **No third-party runtime dependencies** — just this package plus React as a peer.

---

<a id="dev"></a>

## Development

```bash
npm install --legacy-peer-deps
npm run build          # tsdown → lib/index.js + lib/client.js
npm run build:types    # tsc → lib/types
npm test               # vitest: 22 files / 308 tests
npm run typecheck      # tsc --noEmit
```

### Preview the panel without DSH

```bash
npx vite .preview/harness --port 4188
```

Mounts the real `CostPanel` against fixed fixtures — the fastest way to check a style change.

### Regenerate the README screenshots

```bash
npx vite .preview/harness --port 4188      # in another terminal
node scripts/capture-readme.mjs            # needs Chrome
```

### Repository layout

```text
dsh-costacean/
├── src/
│   ├── index.ts              Host entry: fold events, price, mount routes, persist
│   ├── ledger.ts             Session events → per-step usage
│   ├── attributor.ts         Attribute the next call's input delta to tools
│   ├── pricebook.ts          Rule matching, dates, peak windows, context tiers
│   ├── catalog.ts            models.dev offline catalogue and suggestions
│   ├── rollup.ts             Pricing rollup and the six cuts
│   ├── insights.ts           Range analysis / session / tool ledgers
│   ├── budget.ts             The one budget evaluator
│   ├── routes.ts             Local HTTP routes and loopback fence
│   ├── state.ts              Atomic persistence for prices and budgets
│   ├── prices/               Built-in rules, catalogue snapshot, provenance
│   └── client/               Browser half: panel, whale, settings, theme
├── tests/                    22 files / 308 tests
├── assets/readme/            README source art and screenshots
├── scripts/                  Build, package, capture and install scripts
└── .github/workflows/        CI and release
```

---

## Roadmap

- **v0.1.x** — six-view panel, three pricing layers, peak and cache ledgers, four-scope budgets, persisted prices/budgets, whale pet card, record clearing, zh/en.
- **v0.2** — more host sources for the whale's session figure; a slimmer timeline endpoint; cached catalogue suggestions.
- **Later** — a holiday calendar (not modelled today), a cross-session total cap, report export.

---

<a id="faq"></a>

## Troubleshooting

<details>
<summary><b>No sidebar icon after installing</b></summary>

Check that `dsh.profile.bundles` in `~/.dsh/profiles/<profile>/package.json` lists `dsh-costacean`, then **restart** DSH. This plugin requires DSH `>=0.2.0-rc.1`; older hosts are not supported.

</details>

<details>
<summary><b>Amounts are zero or too low</b></summary>

The model probably matched no price. Open **Prices**, look at "models with no price", and click a suggested chip to add a rule at the catalogue's rate — or add one on the **Prices & caliber** page.

</details>

<details>
<summary><b>Prices or budgets vanished after a restart</b></summary>

Check that the state file is writable: `$DSH_COSTACEAN_STATE`, `$DSH_HOME/dsh-costacean.json` or `~/.dsh/dsh-costacean.json`. The host log carries either `dsh-costacean: ignoring saved state` or `could not save state` when the path is unwritable or the file is corrupt.

</details>

<details>
<summary><b>Why didn't peak hours double the price?</b></summary>

The bundled DeepSeek peak windows are 01:00–04:00 and 06:00–10:00 UTC on **weekdays**. Chinese public holidays are not modelled: a holiday inside a window bills at the peak rate. Only rules that carry an `offPeak` window apply a multiplier at all.

</details>

<details>
<summary><b>Does it conflict with a gateway cost plugin?</b></summary>

No. This plugin works on the draft and local ledger and never intercepts a request; a gateway plugin works on the request layer. With both installed each counts its own layer.

</details>

---

## Contributing

Three kinds of contributions are welcome:

1. **Price rules** — when a model is added or repriced, include the official price-page link and the capture date, and update `src/prices/README.md`.
2. **Catalogue snapshots** — regenerate `src/prices/catalog.json` with `node scripts/build-catalog.mjs` and say the snapshot date in the commit.
3. **Panel and docs** — visuals, interaction, translations, README screenshots.

Before submitting:

```bash
npm run build && npm run build:types
npm run typecheck
npm test
```

---

## License

MIT — use it, change it, build on it. See [LICENSE](LICENSE); third-party provenance is in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

---

<div align="center">

**Models charge by the token.<br />dsh-costacean makes every cent explainable.**

<sub>MIT License © dsh-costacean contributors</sub>

</div>

---

## 中文

**dsh-costacean** 是 DeepSeek Harness（DSH）的成本表：按模型计价，六种切分，缓存与峰谷单独记账，预算到 80% 变琥珀、100% 变红，全部本地计算、零网络请求。完整说明见 [中文 README](README.md)。
