// QA sheet: every action frame at a large, static size, so prop placement and
// body-frame alignment can be checked side by side.
//
//   node dsh-costacean/scripts/preview-whale-qa.mjs
// Writes dsh-costacean/.preview/whale-props-qa.html (git-ignored).
//
// The page renders the live frameFor() output with the same path builder as
// the gallery. It is a development aid, not the product preview page.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const { ACTION_SPECS, WHALE_ACTIONS, frameFor } = await import(
  pathToFileURL(resolve(root, 'src/client/whale/frames.ts')).href
)
const { SHAPE_HEIGHT, SHAPE_WIDTH } = await import(
  pathToFileURL(resolve(root, 'src/client/whale/shape.ts')).href
)
const cssSource = readFileSync(resolve(root, 'src/client/whale/WhaleDock.module.css'), 'utf8')

const TINTS = ['ink', 'warn', 'danger', 'water', 'heart', 'note', 'star', 'soft', 'blush', 'gold']
const tintCss = TINTS.map((tint) => {
  const rule = cssSource.match(new RegExp(`\\.${tint}\\s*\\{[^}]*\\}`))?.[0]
  return rule ? rule.replace(`.${tint}`, `.tint-${tint}`) : ''
})
  .filter(Boolean)
  .join('\n')

function pathsFor(frame) {
  const groups = new Map()
  for (const cell of frame.cells) {
    const tint = cell.tint ?? frame.tint
    const list = groups.get(tint)
    if (list === undefined) groups.set(tint, [cell])
    else list.push(cell)
  }
  const paths = []
  for (const [tint, cells] of groups) {
    cells.sort((a, b) => a.y - b.y || a.x - b.x || (a.size ?? 1) - (b.size ?? 1))
    let d = ''
    let index = 0
    while (index < cells.length) {
      const cell = cells[index]
      const size = cell.size ?? 1
      let end = cell.x + size
      let next = index + 1
      while (next < cells.length) {
        const candidate = cells[next]
        if (candidate.y !== cell.y || (candidate.size ?? 1) !== size || candidate.x !== end) break
        end += size
        next += 1
      }
      const length = end - cell.x
      d += `M${cell.x} ${cell.y}h${length}v${size}h-${length}z`
      index = next
    }
    paths.push(`<path class="tint-${tint}" d="${d}"/>`)
  }
  return paths.join('')
}

const cards = WHALE_ACTIONS.flatMap((action) => {
  const spec = ACTION_SPECS[action]
  return Array.from({ length: spec.frames }, (_unused, frameIndex) => {
    const frame = frameFor(action, frameIndex)
    return `<article class="qa-card">
  <div class="qa-stage">${`<svg viewBox="0 0 ${SHAPE_WIDTH} ${SHAPE_HEIGHT}" shape-rendering="crispEdges" aria-hidden="true">${pathsFor(frame)}</svg>`}</div>
  <div class="qa-meta"><strong>${action}</strong><span>frame ${frameIndex} / ${spec.frames} · ${spec.ms}ms${spec.motion ? ` · ${spec.motion}` : ''}</span></div>
</article>`
  })
}).join('')

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>鲸鱼动作 · 道具 QA 对照</title>
<style>
  :root { color-scheme: light; --bg:#f2f3f0; --card:#fff; --ink:#17181c; --muted:#7d8490; --line:#e2e4df; --accent:#4f46e5; --font:"Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif; --mono:"JetBrains Mono","Cascadia Code",Consolas,monospace; }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px; background:var(--bg); color:var(--ink); font-family:var(--font); }
  h1 { margin:0 0 4px; font-size:20px; letter-spacing:-.02em; }
  .lede { margin:0 0 20px; color:var(--muted); font-size:12px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(238px,1fr)); gap:12px; }
  .qa-card { padding:10px; background:var(--card); border:1px solid var(--line); border-radius:12px; }
  .qa-stage { display:flex; align-items:center; justify-content:center; height:270px; padding:8px; background:#fff; border-radius:8px; }
  .qa-stage svg { width:218px; height:164px; overflow:visible; color:var(--accent); fill:currentColor; }
  .qa-meta { display:flex; align-items:baseline; justify-content:space-between; gap:8px; margin-top:9px; }
  .qa-meta strong { font-size:12px; font-weight:650; }
  .qa-meta span { color:var(--muted); font:9px var(--mono); text-align:right; }
  ${tintCss}
</style>
</head>
<body>
  <h1>鲸鱼动作 · 道具 QA 对照</h1>
  <p class="lede">${WHALE_ACTIONS.length} 个动作的全部造型帧，静态、等大、白底；用于检查道具位置、身体位移和遮挡。完整图鉴见 whale-actions.html。</p>
  <div class="grid">${cards}</div>
</body>
</html>`

const out = resolve(root, '.preview/whale-props-qa.html')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, html)
console.log(`wrote ${out}`)
console.log(`${WHALE_ACTIONS.length} actions, ${cards.length ? cards.split('qa-card').length - 1 : 0} frames, ${(html.length / 1024).toFixed(0)} KB`)
