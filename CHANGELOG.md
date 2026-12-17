# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.6] — 2026-12-17

### Fixed

- **Every route answered 403 inside the DSH desktop app.** The host's
  `connection.admit` was consulted as a second admission opinion, and DSH 0.3
  moved authentication into a provider plugin — for a desktop-forwarded
  request `admit` returns "no decision", which the plugin read as a rejection.
  The panel then showed its host-half-missing notice for every page.

  The route fence is now only the plugin's own `admit()` (Host/Origin, plus a
  loopback peer for writes). Reaching the handler already proves the host
  admitted the request, so a second opinion cannot add safety — only this
  failure mode.

## [0.1.5] — 2026-12-16

### Changed

- **`engines.dsh` lowered to `>=0.2.0-rc.1`** and left open-ended: every DSH
  release from 0.2.0-rc.1 onward installs, including 0.3.x and later. 0.1.4
  used `>=0.2.2-rc.3 || >=0.3.0-0`; this simply moves the floor down to the
  oldest host that loads the plugin.

  Measured with dshq `doctor --real` against **0.2.0-rc.2, 0.2.2-rc.5 and
  0.3.0-rc.2**: all three `loaded: true`, `incompatible: false`.

  Note on how the range is enforced: npm and pnpm treat `engines` as advisory
  and never block an install; the gate is DSH itself, which evaluates the range
  with `includePrerelease: true`, so `>=0.2.0-rc.1` admits every prerelease
  from that point on. The earlier two-clause form existed to work around a
  npm-side restriction that turned out not to apply to installation.

## [0.1.4] — 2026-12-16

### Changed

- **`engines.dsh` no longer has an upper bound.** The old range
  `>=0.2.2-rc.3 <0.3.0` rejected DSH 0.3.x entirely, so anyone on the current
  release could not install the plugin. The range is now
  `>=0.2.2-rc.3 || >=0.3.0-0`, which admits every stable and prerelease from
  0.2.2-rc.3 onward with no ceiling. The floor stays 0.2.2-rc.3: that is the
  oldest host this build is tested against.

  The second clause exists because npm and pnpm evaluate `>=0.2.2-rc.3` with
  `includePrerelease: false`, which excludes `0.3.0-rc.*`; DSH itself evaluates
  with `includePrerelease: true`, so both installers and the host agree on this
  range.

### Verified

- dshq `doctor --real` against DSH 0.3.0-rc.2: loaded, 97 / clean, no
  compatibility findings.

## [0.1.3] — 2026-12-15

### Changed

- **One settings surface.** The host Settings dialog no longer registers a
  cost section; everything this plugin owns lives in the panel's own 设置 tab
  (`外观` / `偏好` / `语言` / `显示汇率` / `清除记录`). Price rules stay on
  **价格·口径** and budget rules on **预算**, next to the numbers they affect.
- The panel settings page uses the panel's own controls — segmented pills for
  language / motion / default dimension, a pill switch for the whale, and a
  bordered capsule for the display rate — instead of native `<select>` and
  `<input type="checkbox">` widgets.
- Switching language now repaints the whole page in place and persists.

### Added

- Custom price rules can be removed from the **价格·口径** page.

## [0.1.2] — 2026-12-14

### Fixed

- A `session/event` listener that receives an unusable payload (no session, no
  event, no `header.id`, or no numeric `seq`) now ignores it instead of
  throwing. A throw inside the host's emit loop would skip every other
  plugin's handler for the same event, and a generic probe that emits events
  with an empty payload was tripping this.

## [0.1.1] — 2026-12-14

Follow-up release: the promises v0.1.0 made now hold, and the whale becomes a
pond you can fill.

### Added

- **Home pond**: the blank area above the composer is a pond. Every pet can be
  dragged anywhere inside it (hold 300 ms, then move), and its position is
  stored as a fraction of the pond so it survives reloads and window resizes.
  Pets stay inside the conversation column, never behind the sidebar or on top
  of the input box.
- **Multiple pets**: the card's preview strip shows one whale per pet with an
  add button; no upper limit. Each pet has its own skin and position. `×`
  removes a pet (the pond always keeps one).
- **Ctrl+C / Ctrl+V**: copy the hovered pet and paste duplicates. Each paste
  steps left and up, so repeated pastes build a diagonal badge wall. Copy and
  paste inside inputs or the composer are never intercepted.
- **Single-pet actions**: the card's action row has an `All / One` scope. `All`
  plays a clip on every pet; `One` plays only on the selected pet. A single
  click on a pet opens the card, a double click plays a random clip, and a
  long press drags it.
- **Whale pet card**: clicking the whale opens a card with a larger preview,
  today / this month / budget figures, six skins and the full action catalogue,
  plus a footer button that opens the resident panel.
- **Skins**: ink, tide, coral, mint, amber, violet. Budget states (`warn`,
  `over`) always paint over the chosen skin.
- **Native panel opening**: the card calls the host layout service
  (`selectPanel`), so the resident panel opens on 0.2.x hosts; hosts without it
  fall back to the `dsh-costacean:open` event and the overlay.
- **Clear records**: a two-step confirm in Settings; the host stores a
  `clearedBefore` watermark, so cleared usage stays gone across restarts while
  new usage still counts.
- **CNY estimate**: USD stays the primary figure; a `≈¥` estimate in
  parentheses can be enabled under Settings → Advanced (default 7.1).

### Changed

- The dock's pet is hidden on the blank home: the pond owns it there, and the
  card opens from a click on a pond pet.
- `state.json` is version 2; a version 1 file migrates with `clearedBefore: 0`.
- Whale prefs gain `pets` and `actionScope`; an install from before the pond
  migrates its single whale to the composer's top-right corner.
- The display rate no longer rewrites amounts; it only feeds the estimate.
- The Chinese UI no longer leaks English outside model names, units and
  currency codes; a test enforces it.

### Fixed

- The whale click now has a destination on hosts that register a native panel.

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
