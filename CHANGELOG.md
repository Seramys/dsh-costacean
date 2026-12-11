# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] — 2026-12-11

First public release. A local cost meter for DeepSeek Harness: per-model
pricing, six spend cuts, cache and peak/off-peak ledgers, and soft budgets.

### Added

- **Six-view panel** (Overview / Analysis / Sessions / Tools / Budget / Prices)
  with drill-down from any ranking row into a session or a tool ledger.
- **Six spend cuts**: workspace, preset, model, tool, source, session.
- **Three pricing layers**: bundled DeepSeek rules → bundled models.dev
  catalogue (2224 model ids, long-context tiers, alias table) → unpriced
  (tokens counted, money zero, model named in the panel).
- **Peak/off-peak and cache ledgers**: a rule declares its window as a
  `peak` surcharge or a `discount`, and the analysis page buckets and labels by
  the real direction; cache hits and misses are priced separately.
- **Budgets**: `global` / `workspace` / `preset` / `session` scopes × day or
  month, amber at 80% and red at 100%, one evaluator shared by the panel, the
  budget page and the whale.
- **Pixel whale** above the composer: 40+ actions, budget-driven tint,
  `prefers-reduced-motion` aware, with a configurable motion strength.
- **Settings section**: price table, budget rules, appearance, display rate,
  language, and a two-step record clear that reports the count.
- **Persistence**: prices and budgets in an atomically written host state file;
  display rate, default dimension, whale prefs, language and theme in
  `localStorage`.
- **Local HTTP API** with a Host/Origin fence on reads, a loopback requirement
  on writes, a 64 KiB body cap and audit lines.
- **zh/en locales**, starting from the browser language.

### Notes

- Chinese public holidays are not modelled; a holiday inside a peak window
  bills at the peak rate.
- Usage older than the earliest dated rule is priced with that rule and
  flagged as an estimate.
- Analysis ranges are capped at 400 days, keeping the most recent window so
  KPIs and charts agree.

[0.1.0]: https://github.com/Seramys/dsh-costacean/releases/tag/v0.1.0
