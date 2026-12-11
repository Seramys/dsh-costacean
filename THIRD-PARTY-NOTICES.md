# Third-party notices

## DeepSeek Harness

The whale silhouette is sampled from DeepSeek Harness's official `FishLogo`
(`packages/client/ui-primitives/src/FishLogo.tsx`, MIT) and rasterised to a
128×96 mask at 50% coverage; see `src/client/whale/shape.ts` and
`scripts/build-whale-shape.mjs` for the derivation.

The panel's slot, locale and theme integration follows the public client
contracts of the `@deepseek-ai/dsh-client-ui-*` packages. Those packages are
peer dependencies, consumed structurally at runtime; no host source is copied
into this bundle.

## models.dev

`src/prices/catalog.json` is a derived snapshot of the open model catalogue at
[models.dev](https://models.dev) (MIT-licensed data, sourced from provider
price pages). Only per-million token rates, tiered rates and the model-alias
table are retained; descriptions, capability flags and other metadata are
dropped. `scripts/build-catalog.mjs` regenerates the file, and the payload
records the upstream snapshot date and a hash of the bytes it was cut from.

## DeepSeek price page

`src/prices/deepseek.json` encodes the published DeepSeek API price table
(<https://api-docs.deepseek.com/quick_start/pricing>) as of 2026-12-08. The
rates are factual pricing data, not licensed source; see `src/prices/README.md`
for the capture details and the peak-window encoding.

## Typefaces

The panel names system fonts only (`Segoe UI`, `PingFang SC`, `Microsoft YaHei`,
`Cascadia Code`, `Consolas`) and ships no font files.

## Licence

Everything in this repository is MIT-licensed; see [LICENSE](LICENSE).
