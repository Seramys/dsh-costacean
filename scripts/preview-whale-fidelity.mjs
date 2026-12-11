// Manual preview: the official whale path beside several pixel-grid
// resolutions, to choose a fidelity level before touching the plugin.
//
// Run from the repo root:
//   node dsh-costacean/scripts/preview-whale-fidelity.mjs
// Writes dsh-costacean/.preview/whale-fidelity.html (git-ignored). The page is
// self-contained and works offline.
//
// Everything is drawn at runtime from the official FishLogo path (the same
// path the 24×18 mask was sampled from) and the current source mask; the
// plugin itself is not modified.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const { SHAPE } = await import(pathToFileURL(resolve(root, 'src/client/whale/shape.ts')).href)

const previewSource = readFileSync(resolve(root, 'scripts/preview-whale.mjs'), 'utf8')
const fishPath = previewSource.match(/const FISH_PATH = '([^']+)'/)?.[1]
if (!fishPath) throw new Error('FISH_PATH not found in scripts/preview-whale.mjs')

const BLUE = '#4d6bfe'
const VIEW_WIDTH = 23.16
const VIEW_HEIGHT = 17.04

const maskRects = SHAPE.flatMap((row, y) =>
  [...row].flatMap((cell, x) =>
    cell === '#' ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : [],
  ),
).join('')

const officialSvg = `<svg class="art" viewBox="0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}" role="img" aria-label="官方矢量鲸鱼"><path d="${fishPath}" fill="${BLUE}"/></svg>`
const currentMaskSvg = `<svg class="art" viewBox="0 0 24 18" shape-rendering="crispEdges" role="img" aria-label="当前 24×18 mask"><g fill="${BLUE}">${maskRects}</g></svg>`

const GRIDS = [
  { w: 24, h: 18 },
  { w: 32, h: 24 },
  { w: 48, h: 36 },
  { w: 64, h: 48 },
  { w: 96, h: 72 },
  { w: 128, h: 96 },
]

const cellAt240 = (w) => `${+(240 / w).toFixed(3)}px`

function canvasPlate(grid, className = 'art') {
  return `<canvas class="${className}" data-grid="${grid.w}x${grid.h}" width="${grid.w}" height="${grid.h}" aria-label="官方路径像素化 ${grid.w}×${grid.h}"></canvas>`
}

const variants = [
  {
    id: 'official',
    kind: 'vector',
    title: '官方矢量',
    sub: `FishLogo path · ${VIEW_WIDTH}×${VIEW_HEIGHT}`,
    badge: '100% 基准',
    note: '完全一致，但不是像素画；现有格子动画要重做。',
    art: officialSvg,
  },
  {
    id: 'current',
    kind: 'mask',
    title: '当前源码 mask',
    sub: '24×18 · ≥90% 覆盖率 · 164 格',
    badge: '现状',
    note: '动作和道具坐标现成；眼睛、腹部、尾部细节被采样削掉。',
    art: currentMaskSvg,
  },
  {
    id: '24',
    kind: 'canvas',
    grid: GRIDS[0],
    title: '官方 path 直接像素化',
    sub: `24×18 · 每格 ${cellAt240(24)}`,
    note: '同样是 24×18，直接 50% 阈值采样已经比源码 mask 更接近官方。',
    art: canvasPlate(GRIDS[0]),
  },
  ...GRIDS.slice(1).map((grid) => ({
    id: `${grid.w}`,
    kind: 'canvas',
    grid,
    title: `${grid.w}×${grid.h}`,
    sub: `每格 ${cellAt240(grid.w)} · 大图 240px`,
    badge: grid.w === 96 ? '备选' : grid.w === 128 ? '推荐' : '',
    note:
      grid.w === 96
        ? '2.5px 一格：轮廓已经贴上官方图，仍能看出一点像素网格；作为保留像素感的备选。'
        : grid.w === 128
          ? '1.875px 一格：正常观看距离基本看不出格子，已经接近栅格图；按“基本一模一样”的目标选它。'
          : '更细的网格，但仍能明显看出方块；所有动作道具都要重排。',
    art: canvasPlate(grid),
  })),
]

const heroChoices = [
  { variant: variants[0], label: '官方矢量', sub: '100% 一致' },
  { variant: variants.find((item) => item.id === '96'), label: '96×72', sub: '备选 · 保留一点像素感' },
  { variant: variants.find((item) => item.id === '128'), label: '128×96', sub: '采用 · 基本一模一样' },
]

const variantCards = variants
  .map(
    (item) => `<article class="variant${item.badge ? ' has-badge' : ''}">
  <div class="variant-plate">${item.art}</div>
  <div class="variant-head">
    <div>
      <h3>${item.title}</h3>
      <p>${item.sub}</p>
    </div>
    ${item.badge ? `<span class="badge${item.badge === '推荐' ? ' badge-blue' : ''}">${item.badge}</span>` : ''}
  </div>
  <p class="variant-note">${item.note}</p>
</article>`,
  )
  .join('')

const heroCards = heroChoices
  .map(
    (choice) => `<figure class="hero-plate">
  <div class="plate-art">${choice.variant.art}</div>
  <figcaption><strong>${choice.label}</strong><span>${choice.sub}</span></figcaption>
</figure>`,
  )
  .join('')

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>鲸鱼像素 · 保真度对照 | dsh-costacean</title>
<style>
  :root {
    color-scheme: light;
    --bg: #f1f4fa;
    --card: #ffffff;
    --ink: #17181c;
    --ink-2: #4b505d;
    --muted: #7d8495;
    --faint: #a8afbd;
    --line: #e3e8f2;
    --blue: ${BLUE};
    --blue-soft: rgba(77, 107, 254, 0.08);
    --font: "Inter", "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
    --mono: "JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, monospace;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    background:
      radial-gradient(900px 420px at 12% -10%, rgba(77, 107, 254, 0.10), transparent 70%),
      var(--bg);
    color: var(--ink);
    font-family: var(--font);
    font-size: 15px;
    -webkit-font-smoothing: antialiased;
  }
  ::selection { background: var(--blue); color: #fff; }
  :focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
  .shell { max-width: 1180px; margin: 0 auto; padding: 42px 28px 72px; }
  .kicker { margin: 0 0 12px; font: 500 10.5px var(--mono); letter-spacing: 0.18em; text-transform: uppercase; color: var(--blue); }
  h1 { margin: 0; font-size: clamp(32px, 4.6vw, 52px); line-height: 1.08; letter-spacing: -0.04em; font-weight: 650; }
  .lede { max-width: 760px; margin: 18px 0 0; color: var(--ink-2); font-size: 14px; line-height: 1.8; }
  .lede strong { color: var(--ink); }
  .warning {
    display: flex; gap: 10px; align-items: flex-start;
    margin: 24px 0 0; padding: 12px 14px;
    border: 1px solid rgba(77, 107, 254, 0.16); border-radius: 10px;
    background: var(--blue-soft); color: var(--ink-2); font-size: 12.5px; line-height: 1.65;
  }
  .warning b { color: var(--ink); }
  .hero-compare {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px;
    margin-top: 28px;
  }
  .hero-plate {
    margin: 0; padding: 16px;
    background: var(--card); border: 1px solid var(--line); border-radius: 16px;
    box-shadow: 0 16px 40px -32px rgba(23, 24, 28, 0.36);
  }
  .hero-plate .plate-art { display: flex; align-items: center; justify-content: center; height: 220px; padding: 10px; background: #fff; border-radius: 10px; }
  .hero-plate figcaption { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-top: 12px; }
  .hero-plate strong { font-size: 14px; }
  .hero-plate span { color: var(--muted); font: 10.5px var(--mono); }
  .hero-compare .hero-plate:nth-child(3) { border-color: rgba(77, 107, 254, 0.38); box-shadow: 0 0 0 3px var(--blue-soft); }
  .hero-compare .hero-plate:nth-child(3) figcaption strong { color: var(--blue); }

  .section { margin-top: 48px; }
  .section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; padding-bottom: 14px; border-bottom: 1px solid var(--line); margin-bottom: 18px; }
  .section-head h2 { margin: 0; font-size: 22px; letter-spacing: -0.03em; }
  .section-head p { margin: 6px 0 0; color: var(--muted); font-size: 12.5px; }
  .section-count { color: var(--muted); font: 11px var(--mono); white-space: nowrap; }

  .variants { display: grid; grid-template-columns: repeat(auto-fill, minmax(252px, 1fr)); gap: 14px; }
  .variant {
    display: flex; flex-direction: column; gap: 11px;
    padding: 14px; background: var(--card); border: 1px solid var(--line); border-radius: 15px;
  }
  .variant.has-badge { border-color: rgba(77, 107, 254, 0.22); }
  .variant-plate { display: flex; align-items: center; justify-content: center; width: 100%; aspect-ratio: 4 / 3; padding: 10px; background: #fff; border-radius: 9px; }
  .variant-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .variant-head h3 { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -0.02em; }
  .variant-head p { margin: 4px 0 0; color: var(--muted); font: 10px var(--mono); line-height: 1.5; }
  .badge { flex: none; padding: 3px 7px; border-radius: 5px; background: #f1f3f8; color: var(--muted); font: 9px var(--mono); white-space: nowrap; }
  .badge-blue { background: var(--blue); color: #fff; }
  .variant-note { margin: 0; min-height: 34px; color: var(--ink-2); font-size: 11.5px; line-height: 1.6; }

  .art { display: block; width: 100%; height: 100%; overflow: visible; }
  canvas.art { image-rendering: pixelated; }
  .variant-plate .art { max-width: 220px; max-height: 165px; }
  .hero-plate .art { max-width: 250px; max-height: 190px; }

  .tradeoffs { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-top: 18px; }
  .tradeoff { padding: 15px 16px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; }
  .tradeoff h3 { margin: 0 0 6px; font-size: 12.5px; font-weight: 650; }
  .tradeoff p { margin: 0; color: var(--ink-2); font-size: 11.5px; line-height: 1.7; }
  .tradeoff code { font: 10.5px var(--mono); }
  .verdict { margin: 26px 0 0; padding: 20px 22px; border: 1px solid rgba(77, 107, 254, 0.2); border-radius: 14px; background: var(--blue-soft); }
  .verdict h2 { margin: 0 0 8px; font-size: 17px; }
  .verdict p { margin: 0; color: var(--ink-2); font-size: 12.5px; line-height: 1.8; }
  .verdict b { color: var(--blue); }

  .native { display: flex; flex-wrap: wrap; gap: 26px; align-items: flex-end; margin-top: 16px; padding: 15px 16px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; }
  .native-item { display: flex; flex-direction: column; align-items: center; gap: 7px; }
  .native-plate { display: flex; align-items: center; justify-content: center; width: 42px; height: 26px; }
  .native-plate .art, .native-plate canvas { width: 42px; height: 26px; }
  .native-plate canvas { image-rendering: auto; }
  .native-item span { color: var(--muted); font: 9px var(--mono); white-space: nowrap; }
  .native-copy { max-width: 480px; color: var(--ink-2); font-size: 11.5px; line-height: 1.7; }
  .native-copy b { color: var(--ink); }

  .footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-top: 56px; padding-top: 18px; border-top: 1px solid var(--line); color: var(--muted); font-size: 10.5px; line-height: 1.7; }
  .footer code { font: 10px var(--mono); color: var(--ink-2); }

  @media (max-width: 820px) {
    .hero-compare { grid-template-columns: 1fr; }
    .hero-plate { display: grid; grid-template-columns: 1fr 1fr; align-items: center; }
    .hero-plate .plate-art { height: 180px; }
    .hero-plate figcaption { display: block; padding-left: 10px; }
    .hero-plate figcaption span { display: block; margin-top: 5px; }
  }
  @media (max-width: 680px) {
    .shell { padding: 30px 18px 54px; }
    h1 { font-size: 36px; }
    .hero-plate { display: block; }
    .hero-plate .plate-art { height: 190px; }
    .hero-plate figcaption { display: flex; margin-top: 10px; padding-left: 0; }
    .variants { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .variant { padding: 11px; }
    .variant-note { display: none; }
    .variant-plate .art { max-width: 150px; max-height: 112px; }
    .tradeoffs { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<div class="shell">
  <header>
    <p class="kicker">Pixel fidelity · same fish, different grids</p>
    <h1>鲸鱼像素保真度对照</h1>
    <p class="lede">同一只官方 <strong>FishLogo</strong>，被压到 24×18、32×24、48×36、64×48、96×72、128×96 的网格上。所有版本都用官方蓝、白底，只比较形状。严格来说只有<strong>官方矢量</strong>能 100% 一致；像素方案里，<strong>96×72</strong> 开始很难一眼看出格子，<strong>128×96</strong> 则基本是原图。</p>
    <div class="warning"><span>⚠</span><div><b>先看静态形状，暂未迁移动作。</b> 高分辨率版本还需要把水花、爱心、星星、鱼、杯子等所有动作道具，以及眨眼/摆尾/趴窝/探头的格子逻辑一起重排；这一步只是让你先看清不同分辨率的差距。对照统一用白底；图鉴 hero 目前是深色舞台，白肚子/眼白会变成深色洞，采用高分辨率后也要把 hero 换成浅色/白色背板。</div></div>
  </header>

  <section class="hero-compare" aria-label="推荐方案对比">
    ${heroCards}
  </section>

  <section class="section" aria-labelledby="allVariants">
    <div class="section-head">
      <div>
        <h2 id="allVariants">全部对照</h2>
        <p>官方矢量 → 当前源码 → 官方 path 直接像素化 → 更高网格</p>
      </div>
      <span class="section-count">${variants.length} 个版本</span>
    </div>
    <div class="variants">${variantCards}</div>
  </section>

  <section class="section" aria-labelledby="tradeoffTitle">
    <div class="section-head">
      <div>
        <h2 id="tradeoffTitle">代价对照</h2>
        <p>越接近原图，动作道具和 dock 原生尺寸的迁移成本越高。</p>
      </div>
    </div>
    <div class="tradeoffs">
      <div class="tradeoff">
        <h3>当前 24×18 · 现成</h3>
        <p>动作和道具坐标全部就绪；但眼睛/腹部/尾部细节保不住，和官方图差距最大。图鉴放大后尤其明显。</p>
      </div>
      <div class="tradeoff">
        <h3>32×24 / 48×36 / 64×48 · 中等重构</h3>
        <p>轮廓明显更接近，但仍能看出方块；需要重采 mask，并把所有动作道具、尾部判定和眼睛逻辑按新网格重排。</p>
      </div>
      <div class="tradeoff">
        <h3>96×72 / 128×96 · 大图基本一致</h3>
        <p>图鉴大尺寸下几乎看不出像素；但 dock 原生只有 42×26，每格不到半个像素，像素颗粒会消失。动作道具全部要重画，属于大改。</p>
      </div>
      <div class="tradeoff">
        <h3>官方矢量 · 100%</h3>
        <p>形状完全一致；但现有基于格子的眨眼、摆尾、趴窝、探头等 body frames 要改成矢量/遮罩动画，等于重做宠物骨架。</p>
      </div>
    </div>
  </section>

  <section class="section" aria-labelledby="nativeTitle">
    <div class="section-head">
      <div>
        <h2 id="nativeTitle">dock 原生 42×26 下</h2>
        <p>这是宠物实际出现在输入框上方时的尺寸。</p>
      </div>
    </div>
    <div class="native">
      <div class="native-item">
        <div class="native-plate">${currentMaskSvg}</div>
        <span>当前 24×18</span>
      </div>
      <div class="native-item">
        <div class="native-plate">${canvasPlate(GRIDS[4])}</div>
        <span>官方 path 96×72</span>
      </div>
      <div class="native-item">
        <div class="native-plate">${officialSvg}</div>
        <span>官方矢量</span>
      </div>
      <p class="native-copy"><b>结论：</b>24×18 在这个尺寸下才保有清楚的“像素颗粒”；96×72 和矢量会缩成一个平滑的小图标。如果 dock 必须保持 42×26，又想“像素且一模一样”，这两个目标本身冲突——只能放大 dock，或接受矢量。</p>
    </div>
  </section>

  <div class="verdict">
    <h2>选型建议</h2>
    <p>按“<strong>基本一模一样</strong>”这个目标，采用 <b>128×96</b>；<b>96×72</b> 作为保留像素颗粒的备选。要注意：128×96 在 dock 原生 42×26 下已经低于一个像素一格，实际观感会接近平滑小图——这是为了“像原图”必须接受的代价。下一步按 128×96 的网格迁移动作帧和道具坐标。</p>
  </div>

  <footer class="footer">
    <p>官方 path 来自 <code>scripts/preview-whale.mjs</code>（与 <code>shape.ts</code> 采样同源）；当前 mask 来自 <code>src/client/whale/shape.ts</code>。</p>
    <p>生成脚本 <code>scripts/preview-whale-fidelity.mjs</code> · 页面完全离线</p>
  </footer>
</div>

<script>
(() => {
  const PATH = ${JSON.stringify(fishPath)};
  const path = new Path2D(PATH);
  const BLUE = '${BLUE}';
  for (const canvas of document.querySelectorAll('canvas[data-grid]')) {
    const [w, h] = canvas.dataset.grid.split('x').map(Number);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.scale(w / ${VIEW_WIDTH}, h / ${VIEW_HEIGHT});
    ctx.fillStyle = BLUE;
    ctx.fill(path);
    ctx.restore();
    const image = ctx.getImageData(0, 0, w, h);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] >= 128) {
        data[i] = 77;
        data[i + 1] = 107;
        data[i + 2] = 254;
        data[i + 3] = 255;
      } else {
        data[i + 3] = 0;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
})()
</script>
</body>
</html>`

const out = resolve(root, '.preview/whale-fidelity.html')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, html)
console.log(`wrote ${out}`)
console.log(`${variants.length} variants, ${(html.length / 1024).toFixed(0)} KB`)
