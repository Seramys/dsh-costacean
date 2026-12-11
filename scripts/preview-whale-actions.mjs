// Manual preview: every whale action, live, for browsing.
//
// Run from the repo root (or this package):
//   node dsh-costacean/scripts/preview-whale-actions.mjs
// Node 22.18+ imports the TypeScript sources natively; older 22.x releases can
// add `--experimental-strip-types`. Writes dsh-costacean/.preview/whale-actions.html
// (git-ignored); open it in a browser. The page is fully self-contained and
// works offline.
//
// Frames are imported from src/client/whale/frames.ts and the whole-body
// motion curves are read from WhaleDock.module.css, so the gallery cannot
// drift from what the dock actually renders.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const {
  ACTION_SPECS,
  BUDGET_STATES,
  WHALE_ACTIONS,
  frameFor,
} = await import(pathToFileURL(resolve(root, 'src/client/whale/frames.ts')).href)

const { SHAPE_HEIGHT, SHAPE_WIDTH } = await import(
  pathToFileURL(resolve(root, 'src/client/whale/shape.ts')).href
)

const previewSource = readFileSync(resolve(root, 'scripts/preview-whale.mjs'), 'utf8')
const FISH_PATH = previewSource.match(/const FISH_PATH = '([^']+)'/)?.[1]
if (!FISH_PATH) throw new Error('FISH_PATH not found in scripts/preview-whale.mjs')

const VIEW_WIDTH = 23.16
const VIEW_HEIGHT = 17.04
const cssSource = readFileSync(resolve(root, 'src/client/whale/WhaleDock.module.css'), 'utf8')

// --- copy for the catalogue -------------------------------------------------

const ACTION_META = {
  // Reference Prism vocabulary.
  blink: ['眨眼', '眼睛轻轻一闭，再睁开'],
  swim: ['游动', '尾鳍左右摆动，慢慢向前游'],
  spray: ['喷水', '头顶溅起一小片水花'],
  spout: ['喷潮', '从呼吸孔喷起高高的水柱'],
  wave: ['挥手', '举起胸鳍跟你打招呼'],
  happy: ['开心', '原地蹦一下，爱心冒出来'],
  pet: ['被摸', '被摸头时轻轻弹跳'],
  peek: ['探头', '悄悄从水面探出脑袋'],
  loaf: ['趴窝', '闭着眼趴在水面上放空'],
  sleep: ['睡觉', '跟着呼吸慢摇，飘出 zzz'],
  wow: ['惊叹', '眼睛一亮，星星四散'],
  tilt: ['歪头', '疑惑地歪一歪脑袋'],
  heart: ['爱心', '一大串爱心向上飘'],
  note: ['音符', '哼着歌，音符绕着头顶转'],
  cheer: ['欢呼', '跳起来撒彩纸'],
  groom: ['理毛', '低头整理自己的鳍'],
  balance: ['顶球', '稳稳顶住一颗金色小球'],
  worry: ['担心', '缩起身子，冒出一滴冷汗'],
  salute: ['敬礼', '抬鳍敬个礼'],
  carry: ['搬运', '头顶金色小箱子'],
  chase: ['追逐', '追着光点左右跑'],
  eatFish: ['吃鱼', '追到小鱼，一口吃掉'],
  nightSip: ['夜饮', '深夜捧杯喝一口'],
  coffee: ['咖啡', '捧着热咖啡，水汽袅袅'],
  donut: ['甜甜圈', '啃一个有草莓糖霜的甜甜圈'],
  yawn: ['打哈欠', '眯起眼睛伸个大懒腰'],
  // This plugin's exclusive set.
  sing: ['唱歌', '放声高歌，音符四处飘'],
  dance: ['跳舞', '扭动尾鳍，左右摇摆'],
  spinHop: ['转圈跳', '原地转一圈再蹦起来'],
  flip: ['后空翻', '跃起，在空中翻转一圈'],
  dive: ['潜水', '一头扎进水里，冒起泡泡'],
  bubble: ['泡泡', '吐出一串大小不一的泡泡'],
  sonar: ['声呐', '向四周发出声呐波纹'],
  star: ['星光', '浑身闪闪发光'],
  stretch: ['伸懒腰', '把身体拉长再弹回'],
  wink: ['抛媚眼', '单眼一眨，爱心飞出'],
  party: ['派对', '彩纸漫天，热闹一下'],
  tailFlip: ['摆尾', '用力把尾鳍甩向一边'],
  shy: ['害羞', '脸红了，别过头去'],
  look: ['张望', '左右看看，找点新鲜事'],
}

const MOTION_ZH = {
  bob: '浮沉',
  bounce: '轻弹',
  hop: '跳跃',
  sway: '摇曳',
  swaySlow: '慢摇',
  swayFast: '快摇',
  spin: '旋转',
  flip: '翻转',
  dive: '下潜',
  peek: '探头',
  stretch: '伸展',
  squash: '挤压',
  tilt: '倾斜',
  lean: '前倾',
  look: '张望',
}

const BUDGET_META = {
  idle: {
    zh: '待机',
    desc: '预算正常时的默认状态：呼吸起伏，眨眼和动作巡演都发生在这个底子上。',
    chips: [['state', '常驻'], ['anim', '呼吸']],
  },
  warn: {
    zh: '预算预警',
    desc: '花费达到预算的 80% 时，身体换成琥珀色；动作环让位给警告，不再卖萌。',
    chips: [['trigger', '≥ 80%'], ['tone', 'amber']],
  },
  over: {
    zh: '预算超支',
    desc: '花费触达预算上限（100%）时，身体换成警示色。轮廓不变，只换颜色。',
    chips: [['trigger', '≥ 100%'], ['tone', 'danger']],
  },
}

const GROUP_INFO = {
  classic: {
    kicker: '01 — CLASSIC',
    title: '经典鲸鱼词汇',
    note: '从参考的 Prism 鲸鱼动作词汇表移植，日常出现频率最高的一组。',
  },
  exclusive: {
    kicker: '02 — EXCLUSIVE',
    title: '本插件原创动作',
    note: '这只插件自己长出来的小动作：旋转、潜水、声呐、派对……',
  },
  budget: {
    kicker: '03 — BUDGET',
    title: '预算状态',
    note: '花费驱动的是外观，不是动作：预算越线时，宠物安静地换一种颜色。',
  },
}

const ICONS = {
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="3" width="2.6" height="10" rx="1.3" fill="currentColor"/><rect x="9.4" y="3" width="2.6" height="10" rx="1.3" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 3.1v9.8L13 8z" fill="currentColor"/></svg>',
  prev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3.5 6 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.8 3.5v9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5 10 8l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.2 3.5v9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  replay: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12.8 8A4.8 4.8 0 1 1 11.4 4.6M12.8 2.6v3.2H9.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  search: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m10.2 10.2 3 3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  sun: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.4v1.4M8 13.2v1.4M1.4 8h1.4M13.2 8h1.4M3.3 3.3l1 1M11.7 11.7l1 1M12.7 3.3l-1 1M4.3 11.7l-1 1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  moon: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.1 9.6A5.6 5.6 0 0 1 6.4 2.9a5.6 5.6 0 1 0 6.7 6.7Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
}

const icon = (name) => ICONS[name] ?? ''

// --- source-derived data ----------------------------------------------------

const exclusiveStart = WHALE_ACTIONS.indexOf('sing')
const classicActions = WHALE_ACTIONS.slice(0, exclusiveStart)
const exclusiveActions = WHALE_ACTIONS.slice(exclusiveStart)

const REST_FRAME = frameFor('idle', 0)
const ACTION_FRAMES = new Map(
  WHALE_ACTIONS.map((action) => [
    action,
    Array.from({ length: ACTION_SPECS[action].frames }, (_, index) => frameFor(action, index)),
  ]),
)

const actionData = WHALE_ACTIONS.map((action) => {
  const spec = ACTION_SPECS[action]
  const category = classicActions.includes(action) ? 'classic' : 'exclusive'
  return {
    id: action,
    zh: ACTION_META[action][0],
    desc: ACTION_META[action][1],
    ms: spec.ms,
    frames: spec.frames,
    motion: spec.motion ?? null,
    motionZh: spec.motion ? MOTION_ZH[spec.motion] ?? spec.motion : null,
    category,
  }
})

const totalFrames = actionData.reduce((sum, item) => sum + item.frames, 0)
const motionCount = new Set(
  WHALE_ACTIONS.map((action) => ACTION_SPECS[action].motion).filter(Boolean),
).size

// --- markup helpers ---------------------------------------------------------

const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const chip = (key, value, className = '') =>
  `<span class="chip ${className}"><span class="chip-k">${esc(key)}</span>${esc(value)}</span>`

/** Group cells by tint, merge horizontal runs, and return one path per tint. */
function framePathsMarkup(frame) {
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

function frameGroups(frames, withRest = false) {
  const groups = frames.map(
    (frame, index) => `<g data-frame="${index}">${framePathsMarkup(frame)}</g>`,
  )
  if (withRest) groups.push(`<g data-frame="rest">${framePathsMarkup(REST_FRAME)}</g>`)
  return groups.join('')
}

function whaleSvg({ id, state, frames, withRest, ms, className = 'whale-svg', breathe = false }) {
  const style = ms ? ` style="--whale-action-ms:${ms}ms"` : ''
  const msAttr = ms ? ` data-ms="${ms}"` : ''
  const idAttr = id ? ` id="${id}"` : ''
  return `<svg${idAttr} class="${className}${breathe ? ' breathe' : ''}" viewBox="0 0 ${SHAPE_WIDTH} ${SHAPE_HEIGHT}" width="42" height="26" shape-rendering="crispEdges" aria-hidden="true" data-state="${state}" data-frame="0"${msAttr}${style}>${frameGroups(frames, withRest)}</svg>`
}

const brandWhale = `<svg class="brand-whale" viewBox="0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}" aria-hidden="true"><path d="${FISH_PATH}" fill="currentColor"/></svg>`

function actionCard(item, index) {
  const categoryLabel = item.category === 'classic' ? '经典' : '原创'
  const motionChip = item.motion
    ? chip('motion', `${item.motion} · ${MOTION_ZH[item.motion] ?? item.motion}`, 'chip-motion')
    : ''
  const searchText = [
    item.id,
    item.zh,
    item.desc,
    item.motion ?? '',
    item.motionZh ?? '',
    categoryLabel,
    item.category,
  ]
    .join(' ')
    .toLowerCase()

  return `<article class="card" data-state="${item.id}" data-kind="action" data-category="${item.category}" data-frames="${item.frames}" data-ms="${item.ms}" data-anim="${item.motion ?? ''}" data-search="${esc(searchText)}" style="--i:${index}">
  <div class="card-top">
    <span class="index">${String(index + 1).padStart(2, '0')}</span>
    <span class="card-cat">${categoryLabel}</span>
    <button type="button" class="replay" data-replay="${item.id}" aria-label="重播：${esc(item.zh)}" title="重播 ${esc(item.zh)}">${icon('replay')}</button>
  </div>
  <div class="stage" aria-hidden="true">
    <div class="pet-scale">${whaleSvg({ state: item.id, frames: ACTION_FRAMES.get(item.id), withRest: true, ms: item.ms })}</div>
  </div>
  <div class="card-title"><h3>${esc(item.zh)}</h3><code>${item.id}</code></div>
  <p class="desc">${esc(item.desc)}</p>
  <div class="meta">${motionChip}${chip('frames', item.frames)}${chip('dur', `${item.ms}ms`)}</div>
  <div class="frames-strip" data-frames="${item.frames}" aria-hidden="true"></div>
</article>`
}

function budgetCard(state, index) {
  const meta = BUDGET_META[state]
  const frames = state === 'idle' ? [frameFor('idle', 0)] : [frameFor(state, 0)]
  const searchText = [state, meta.zh, meta.desc, '预算 budget'].join(' ').toLowerCase()
  const chips = meta.chips.map(([key, value]) => chip(key, value)).join('')

  return `<article class="card" data-state="${state}" data-kind="budget" data-category="budget" data-frames="1" data-search="${esc(searchText)}" style="--i:${index}">
  <div class="card-top">
    <span class="index">B${index + 1}</span>
    <span class="card-cat">预算</span>
  </div>
  <div class="stage" aria-hidden="true">
    <div class="pet-scale">${whaleSvg({ state, frames, withRest: false, breathe: state === 'idle' })}</div>
  </div>
  <div class="card-title"><h3>${esc(meta.zh)}</h3><code>${state}</code></div>
  <p class="desc">${esc(meta.desc)}</p>
  <div class="meta">${chips}</div>
  <div class="frames-strip" data-frames="1" aria-hidden="true"></div>
</article>`
}

function group(key, cards) {
  const info = GROUP_INFO[key]
  const [a, b] = info.kicker.split(' — ')
  return `<section class="group" data-group="${key}">
  <div class="group-head">
    <div>
      <p class="group-kicker"><span>${a}</span> — ${b}</p>
      <h2>${info.title}</h2>
      <p class="group-note">${info.note}</p>
    </div>
    <span class="group-count">${cards.count} 个</span>
  </div>
  <div class="grid">${cards.html}</div>
</section>`
}

const classicCards = classicActions.map((action, index) => actionCard(actionData.find((item) => item.id === action), index)).join('')
const exclusiveCards = exclusiveActions
  .map((action, index) => actionCard(actionData.find((item) => item.id === action), classicActions.length + index))
  .join('')
const budgetCards = BUDGET_STATES.map((state, index) => budgetCard(state, index)).join('')

const groupsMarkup = [
  group('classic', { count: classicActions.length, html: classicCards }),
  group('exclusive', { count: exclusiveActions.length, html: exclusiveCards }),
  group('budget', { count: BUDGET_STATES.length, html: budgetCards }),
].join('\n')

const initialAction = 'swim'
const initialItem = actionData.find((item) => item.id === initialAction)
const heroSelectOptions = [
  `<optgroup label="经典鲸鱼词汇">${classicActions
    .map((action) => {
      const item = actionData.find((entry) => entry.id === action)
      return `<option value="${action}"${action === initialAction ? ' selected' : ''}>${item.zh} · ${action}</option>`
    })
    .join('')}</optgroup>`,
  `<optgroup label="本插件原创动作">${exclusiveActions
    .map((action) => {
      const item = actionData.find((entry) => entry.id === action)
      return `<option value="${action}">${item.zh} · ${action}</option>`
    })
    .join('')}</optgroup>`,
].join('')

const heroInitialSvg = whaleSvg({
  id: 'heroSvg',
  state: initialAction,
  frames: ACTION_FRAMES.get(initialAction),
  withRest: true,
  ms: initialItem.ms,
  className: 'whale-svg hero-svg',
})

// --- CSS pulled from the dock -------------------------------------------------

const motionSection = cssSource.slice(
  cssSource.indexOf('/* Whole-body action motion') >= 0
    ? cssSource.indexOf('/* Whole-body action motion')
    : cssSource.indexOf('.svg[data-motion]'),
  cssSource.indexOf('/* Hover bubble'),
)

const motionCss = [...motionSection.matchAll(/\.svg\[data-motion[^{]*\{[^}]*\}/g)]
  .map((match) => match[0].replaceAll('.svg[', '.whale-svg['))
  .join('\n')

const motionKeyframes = [...motionSection.matchAll(/@keyframes\s+whale-[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g)]
  .map((match) => match[0])
  .join('\n')

const breatheRule = cssSource.match(/\.breathe\s*\{[^}]*\}/)?.[0] ?? ''
const breatheKeyframes = cssSource.match(/@keyframes\s+whale-breathe\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/)?.[0] ?? ''

const TINTS = ['ink', 'warn', 'danger', 'water', 'heart', 'note', 'star', 'soft', 'blush', 'gold']
const tintCss = TINTS.map((tint) => {
  const rule = cssSource.match(new RegExp(`\\.${tint}\\s*\\{[^}]*\\}`))?.[0]
  return rule ? rule.replace(`.${tint}`, `.tint-${tint}`) : ''
})
  .filter(Boolean)
  .join('\n')

const generatedAt = new Date().toISOString().slice(0, 10)

// --- browser runtime (serialized into the page) -------------------------------
// Everything the page needs at runtime is passed in `config`; this function is
// stringified and inlined, so it must stay self-contained.

function browserMain(config) {
  const { ICONS, heroData } = config
  const docEl = document.documentElement
  const GAP = 900
  const reduceQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false }

  const state = {
    paused: false,
    hidden: false,
    speed: 1,
    time: 0,
    last: performance.now(),
  }

  // --- card players ---------------------------------------------------------

  const cards = Array.from(document.querySelectorAll('.card'))
  const players = cards
    .filter((card) => card.dataset.kind === 'action')
    .map((card) => {
      const svg = card.querySelector('.whale-svg')
      const frames = Number(card.dataset.frames) || 1
      const ms = Number(card.dataset.ms) || 1000
      return {
        card,
        svg,
        frames,
        ms,
        motion: card.dataset.anim || '',
        cycle: ms + GAP,
        // Start every card at the top of its clip: the CSS motion is attached
        // at the same moment, so shape frames and body motion stay in phase.
        offset: 0,
        lastFrame: null,
        lastMotion: null,
      }
    })

  const playerByState = new Map(players.map((player) => [player.card.dataset.state, player]))

  function setCardFrame(player, frame, motion) {
    if (player.lastFrame !== frame) {
      player.svg.dataset.frame = String(frame)
      player.lastFrame = frame
    }
    const nextMotion = motion || ''
    if (player.lastMotion !== nextMotion) {
      if (nextMotion) player.svg.dataset.motion = nextMotion
      else player.svg.removeAttribute('data-motion')
      player.lastMotion = nextMotion
    }
  }

  function updateCards() {
    for (const player of players) {
      const phase = (state.time + player.offset) % player.cycle
      if (phase < player.ms) {
        setCardFrame(player, Math.floor(phase / 100) % player.frames, player.motion)
      } else {
        setCardFrame(player, 'rest', '')
      }
    }
  }

  // --- hero player ----------------------------------------------------------

  const heroSvg = document.getElementById('heroSvg')
  const hero = {
    zh: document.getElementById('heroZh'),
    id: document.getElementById('heroId'),
    desc: document.getElementById('heroDesc'),
    motion: document.getElementById('heroMotion'),
    frames: document.getElementById('heroFrames'),
    dur: document.getElementById('heroDur'),
    pos: document.getElementById('heroPos'),
    mode: document.getElementById('heroMode'),
    progress: document.getElementById('heroProgress'),
    select: document.getElementById('heroSelect'),
    note: document.getElementById('motionNote'),
  }

  const startIndex = Math.max(0, heroData.findIndex((item) => item.id === 'swim'))
  let heroIndex = startIndex
  let heroElapsed = 0
  let heroFrame = null
  let heroMotion = null

  const currentHero = () => heroData[heroIndex]

  function setHeroVisual(frame, motion) {
    if (heroFrame !== frame) {
      heroSvg.dataset.frame = String(frame)
      heroFrame = frame
    }
    const nextMotion = motion || ''
    if (heroMotion !== nextMotion) {
      if (nextMotion) heroSvg.dataset.motion = nextMotion
      else heroSvg.removeAttribute('data-motion')
      heroMotion = nextMotion
    }
  }

  function activateHero(index) {
    heroIndex = (index + heroData.length) % heroData.length
    const item = currentHero()
    const source = document.querySelector(`.card[data-state="${item.id}"] .whale-svg`)
    if (source) heroSvg.innerHTML = source.innerHTML
    heroSvg.dataset.state = item.id
    heroSvg.dataset.ms = String(item.ms)
    heroSvg.style.setProperty('--whale-action-ms', `${item.ms / state.speed}ms`)
    heroSvg.removeAttribute('data-motion')
    heroSvg.dataset.frame = '0'
    heroFrame = 0
    heroMotion = ''
    heroElapsed = 0
    // Restart the CSS animation even when two neighbouring actions share one.
    void heroSvg.getBoundingClientRect()
    if (item.motion) {
      heroSvg.dataset.motion = item.motion
      heroMotion = item.motion
    }

    hero.zh.textContent = item.zh
    hero.id.textContent = item.id
    hero.desc.textContent = item.desc
    hero.motion.textContent = item.motion ? `${item.motion} · ${item.motionZh}` : '无全身运动'
    hero.frames.textContent = `${item.frames} 帧`
    hero.dur.textContent = `${item.ms}ms`
    hero.pos.textContent = `${String(heroIndex + 1).padStart(2, '0')} / ${String(heroData.length).padStart(2, '0')}`
    hero.select.value = item.id
    hero.progress.style.width = '0%'
    hero.mode.textContent = state.paused ? '已暂停' : '自动巡演'
  }

  function updateHero(dt) {
    const item = currentHero()
    const actionPart = Math.max(item.ms, 1200)
    const dwell = actionPart + 520
    heroElapsed += dt

    if (heroElapsed >= dwell) {
      activateHero(heroIndex + 1)
      return
    }

    if (heroElapsed < actionPart) {
      setHeroVisual(Math.floor(heroElapsed / 100) % item.frames, item.motion)
    } else {
      setHeroVisual('rest', '')
    }
    hero.progress.style.width = `${Math.min(100, (heroElapsed / dwell) * 100).toFixed(2)}%`
  }

  // --- pause / speed / theme ------------------------------------------------

  const pauseButtons = Array.from(document.querySelectorAll('[data-pause-toggle]'))

  function renderPauseButtons() {
    for (const button of pauseButtons) {
      const label = state.paused ? button.dataset.playLabel : button.dataset.pauseLabel
      button.innerHTML = `${ICONS[state.paused ? 'play' : 'pause']}<span>${label}</span>`
      button.setAttribute('aria-pressed', String(state.paused))
      button.setAttribute('aria-label', label)
    }
  }

  function setPaused(paused) {
    state.paused = paused
    docEl.classList.toggle('is-paused', paused)
    renderPauseButtons()
    hero.mode.textContent = paused ? '已暂停' : '自动巡演'
    if (!paused) {
      state.last = performance.now()
      hero.note.hidden = true
    }
  }

  pauseButtons.forEach((button) => {
    button.addEventListener('click', () => setPaused(!state.paused))
  })

  const speedButtons = Array.from(document.querySelectorAll('[data-speed]'))

  function setSpeed(speed) {
    state.speed = speed
    for (const button of speedButtons) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === speed))
    }
    for (const svg of document.querySelectorAll('.whale-svg[data-ms]')) {
      const ms = Number(svg.dataset.ms)
      if (ms > 0) svg.style.setProperty('--whale-action-ms', `${ms / speed}ms`)
    }
  }

  speedButtons.forEach((button) => {
    button.addEventListener('click', () => setSpeed(Number(button.dataset.speed)))
  })

  const themeButton = document.getElementById('themeToggle')

  function renderThemeButton() {
    const dark = docEl.dataset.theme === 'dark'
    themeButton.innerHTML = `${ICONS[dark ? 'sun' : 'moon']}<span>${dark ? '浅色' : '深色'}</span>`
    themeButton.setAttribute('aria-label', dark ? '切换到浅色主题' : '切换到深色主题')
  }

  themeButton.addEventListener('click', () => {
    const next = docEl.dataset.theme === 'dark' ? 'light' : 'dark'
    docEl.dataset.theme = next
    try {
      localStorage.setItem('whale-actions-theme', next)
    } catch {
      /* file:// localStorage can be unavailable; the theme still switches. */
    }
    renderThemeButton()
  })

  // --- hero controls --------------------------------------------------------

  document.getElementById('heroPrev').addEventListener('click', () => activateHero(heroIndex - 1))
  document.getElementById('heroNext').addEventListener('click', () => activateHero(heroIndex + 1))
  hero.select.addEventListener('change', () => {
    const index = heroData.findIndex((item) => item.id === hero.select.value)
    if (index >= 0) activateHero(index)
  })

  // --- replay ---------------------------------------------------------------

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-replay]')
    if (!button) return
    const player = playerByState.get(button.dataset.replay)
    if (!player) return
    if (state.paused) setPaused(false)
    player.offset = ((-state.time % player.cycle) + player.cycle) % player.cycle
    player.svg.removeAttribute('data-motion')
    player.lastFrame = null
    player.lastMotion = ''
    void player.svg.getBoundingClientRect()
    setCardFrame(player, 0, player.motion)
  })

  // --- filters & search -----------------------------------------------------

  const searchInput = document.getElementById('searchInput')
  const filterButtons = Array.from(document.querySelectorAll('[data-filter]'))
  const groupSections = Array.from(document.querySelectorAll('.group'))
  const resultCount = document.getElementById('resultCount')
  const emptyState = document.getElementById('emptyState')
  let activeFilter = 'all'

  function applyFilter() {
    const query = searchInput.value.trim().toLowerCase()
    let shown = 0
    for (const card of cards) {
      const inCategory = activeFilter === 'all' || card.dataset.category === activeFilter
      const matches = query === '' || card.dataset.search.includes(query)
      card.hidden = !(inCategory && matches)
      if (!card.hidden) shown += 1
    }
    for (const section of groupSections) {
      section.hidden = !Array.from(section.querySelectorAll('.card')).some((card) => !card.hidden)
    }
    resultCount.textContent = `${shown} / ${cards.length}`
    emptyState.hidden = shown !== 0
  }

  filterButtons.forEach((button) => {
    button.addEventListener('click', () => {
      activeFilter = button.dataset.filter
      for (const other of filterButtons) {
        other.setAttribute('aria-pressed', String(other === button))
      }
      applyFilter()
    })
  })

  searchInput.addEventListener('input', applyFilter)
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      searchInput.value = ''
      applyFilter()
    }
  })

  // --- frame strips ---------------------------------------------------------

  const framesButton = document.getElementById('showFrames')
  let stripsBuilt = false

  function buildStrips() {
    if (stripsBuilt) return
    stripsBuilt = true
    for (const card of cards) {
      const strip = card.querySelector('.frames-strip')
      const svg = card.querySelector('.whale-svg')
      const count = Number(card.dataset.frames) || 1
      if (!strip || !svg) continue
      for (let index = 0; index < count; index += 1) {
        const group = svg.querySelector(`g[data-frame="${index}"]`)
        if (!group) continue
        const figure = document.createElement('figure')
        figure.className = 'strip-frame'
        const thumb = document.createElement('svg')
        thumb.setAttribute('viewBox', '-24 -40 176 160')
        thumb.setAttribute('shape-rendering', 'crispEdges')
        thumb.setAttribute('aria-hidden', 'true')
        thumb.innerHTML = group.innerHTML
        const caption = document.createElement('figcaption')
        caption.textContent = String(index)
        figure.append(thumb, caption)
        strip.append(figure)
      }
    }
  }

  framesButton.addEventListener('click', () => {
    const on = !docEl.classList.contains('show-frames')
    docEl.classList.toggle('show-frames', on)
    framesButton.setAttribute('aria-pressed', String(on))
    if (on) buildStrips()
  })

  // --- visibility & main loop ----------------------------------------------

  document.addEventListener('visibilitychange', () => {
    state.hidden = document.visibilityState === 'hidden'
    docEl.classList.toggle('is-hidden', state.hidden)
    if (!state.hidden) state.last = performance.now()
  })

  function loop(now) {
    const real = Math.min(now - state.last, 120)
    state.last = now
    if (!state.paused && !state.hidden) {
      const dt = real * state.speed
      state.time += dt
      updateCards()
      updateHero(dt)
    }
    requestAnimationFrame(loop)
  }

  // --- init -----------------------------------------------------------------

  renderPauseButtons()
  renderThemeButton()
  applyFilter()
  activateHero(startIndex)
  updateCards()
  setSpeed(1)

  state.hidden = document.visibilityState === 'hidden'
  docEl.classList.toggle('is-hidden', state.hidden)

  if (reduceQuery.matches) {
    setPaused(true)
    hero.note.hidden = false
  }

  requestAnimationFrame(loop)
}

// --- page --------------------------------------------------------------------

const configJson = JSON.stringify({
  ICONS,
  heroData: actionData,
}).replaceAll('<', '\\u003c')

const html = `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>鲸鱼像素宠 · 全部动作 | dsh-costacean</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}"><rect width="${VIEW_WIDTH}" height="${VIEW_HEIGHT}" fill="#14151b"/><path d="${FISH_PATH}" fill="#c9c8ff"/></svg>`,
)}">
<style>
  :root {
    color-scheme: light;
    --bg: #f3f1ea;
    --card: #fffefa;
    --ink: #1a1b20;
    --ink-2: #4d505b;
    --muted: #7c7f8a;
    --faint: #a6a8a2;
    --line: #e6e2d8;
    --line-strong: #d5d0c4;
    --accent: #4f46e5;
    --accent-bright: #6c63ff;
    --accent-soft: rgba(79, 70, 229, 0.08);
    --accent-softer: rgba(79, 70, 229, 0.04);
    --chip-bg: #f4f2ec;
    --grid-line: rgba(26, 27, 32, 0.045);
    --hero-bg: #14151b;
    --hero-ink: #f6f4ee;
    --hero-muted: #a7a8b3;
    --hero-line: rgba(255, 255, 255, 0.12);
    --hero-whale: #c9c8ff;
    --bg-blur: rgba(243, 241, 234, 0.86);
    --dc-warn: oklch(0.62 0.14 82);
    --dc-danger: oklch(0.55 0.18 24);
    --dc-ink-muted: #98a2b3;
    --shadow: 0 18px 40px -28px rgba(26, 27, 32, 0.35);
    --font: "Inter", "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
    --mono: "JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, monospace;
  }

  [data-theme="dark"] {
    color-scheme: dark;
    --bg: #0f1014;
    --card: #181a20;
    --ink: #f1f0ea;
    --ink-2: #c3c3cc;
    --muted: #9093a0;
    --faint: #6b6e78;
    --line: #282a32;
    --line-strong: #353842;
    --accent: #a7a1ff;
    --accent-bright: #b8b3ff;
    --accent-soft: rgba(167, 161, 255, 0.12);
    --accent-softer: rgba(167, 161, 255, 0.06);
    --chip-bg: #21232b;
    --grid-line: rgba(255, 255, 255, 0.045);
    --hero-bg: #17181f;
    --hero-muted: #9fa1ad;
    --hero-line: rgba(255, 255, 255, 0.13);
    --bg-blur: rgba(15, 16, 20, 0.86);
    --shadow: 0 18px 40px -28px rgba(0, 0, 0, 0.7);
  }

  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    min-height: 100vh;
    background:
      radial-gradient(1100px 520px at 86% -10%, var(--accent-softer), transparent 70%),
      var(--bg);
    color: var(--ink);
    font-family: var(--font);
    font-size: 15px;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  ::selection { background: var(--accent); color: #fff; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  button, input, select { font: inherit; }
  button { cursor: pointer; }

  .shell { max-width: 1240px; margin: 0 auto; padding: 0 28px 76px; }

  .masthead { padding-top: 36px; }
  .masthead-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .brand { display: flex; align-items: center; gap: 9px; flex: none; white-space: nowrap; font: 600 11px var(--mono); letter-spacing: 0.18em; color: var(--ink); }
  .brand-whale { width: 30px; height: 22px; color: var(--accent); fill: currentColor; overflow: visible; }
  .brand .brand-dim { color: var(--faint); }
  .page-actions { display: flex; align-items: center; gap: 8px; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 7px;
    height: 36px; padding: 0 13px;
    border: 1px solid var(--line); border-radius: 9px;
    background: var(--card); color: var(--ink-2);
    font: 500 12px var(--font); white-space: nowrap;
    transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
  }
  .btn:hover { border-color: var(--line-strong); color: var(--ink); }
  .btn svg { width: 15px; height: 15px; }
  .btn[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--bg); }
  .btn .btn-key { font: 10px var(--mono); color: var(--faint); margin-left: 2px; }

  .masthead-main { margin-top: 54px; }
  .kicker { margin: 0 0 14px; font: 500 10.5px var(--mono); letter-spacing: 0.18em; text-transform: uppercase; color: var(--accent); }
  h1 {
    margin: 0;
    max-width: 900px;
    font-size: clamp(38px, 6.2vw, 68px);
    line-height: 1.04;
    letter-spacing: -0.045em;
    font-weight: 650;
  }
  h1 span { color: var(--accent); }
  .lede { max-width: 720px; margin: 20px 0 0; color: var(--ink-2); font-size: 15px; line-height: 1.8; }
  .lede code { font: 0.9em var(--mono); color: var(--ink); background: var(--chip-bg); padding: 2px 5px; border-radius: 4px; }

  .stats {
    display: flex; flex-wrap: wrap; gap: 0;
    margin: 32px 0 0; padding: 0; list-style: none;
    border-top: 1px solid var(--line);
  }
  .stats li { flex: 1 1 0; min-width: 130px; padding: 15px 20px 0 0; border-right: 1px solid var(--line); }
  .stats li:last-child { border-right: 0; }
  .stats strong { display: block; font: 600 27px/1.1 var(--mono); letter-spacing: -0.05em; color: var(--ink); }
  .stats span { display: block; margin-top: 5px; font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); }

  .hero {
    display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
    gap: 28px;
    margin-top: 40px; padding: 30px;
    border-radius: 24px;
    background: var(--hero-bg);
    color: var(--hero-ink);
    box-shadow: 0 30px 70px -42px rgba(20, 21, 27, 0.6);
    position: relative; overflow: hidden;
  }
  .hero::before {
    content: ""; position: absolute; inset: 0; pointer-events: none;
    background-image:
      linear-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255, 255, 255, 0.045) 1px, transparent 1px);
    background-size: 30px 30px;
    mask-image: radial-gradient(ellipse at 32% 50%, #000 12%, transparent 68%);
    -webkit-mask-image: radial-gradient(ellipse at 32% 50%, #000 12%, transparent 68%);
  }
  .hero::after {
    content: ""; position: absolute; width: 520px; height: 520px; left: -120px; top: 50%;
    transform: translateY(-50%);
    background: radial-gradient(circle, rgba(129, 120, 255, 0.22), transparent 62%);
    filter: blur(16px); pointer-events: none;
  }
  .hero-stage {
    position: relative; z-index: 1;
    display: flex; align-items: center; justify-content: center;
    min-height: 336px; padding: 42px;
    border: 1px solid var(--hero-line);
    border-radius: 17px;
    background:
      radial-gradient(ellipse at 50% 58%, rgba(129, 120, 255, 0.16), transparent 64%),
      rgba(255, 255, 255, 0.018);
    overflow: hidden;
    --accent: #b9b5ff;
    --dc-ink-muted: #a7a8b3;
  }
  .hero-floor {
    position: absolute; left: 50%; bottom: 54px; width: 270px; height: 26px;
    transform: translateX(-50%);
    background: radial-gradient(ellipse, rgba(201, 200, 255, 0.18), transparent 70%);
    filter: blur(7px); pointer-events: none;
  }
  .hero-pet { width: 42px; height: 26px; transform: scale(var(--hero-scale, 6)); transform-origin: center; will-change: transform; }
  .hero-svg { color: var(--hero-whale); display: block; }
  .hero-copy { position: relative; z-index: 1; display: flex; flex-direction: column; justify-content: center; padding: 10px 6px 10px 0; }
  .hero-mode { display: flex; align-items: center; gap: 8px; font: 500 10.5px var(--mono); letter-spacing: 0.13em; text-transform: uppercase; color: var(--hero-muted); }
  .hero-pos { margin-left: auto; letter-spacing: 0.04em; color: var(--hero-muted); }
  .pulse {
    width: 6px; height: 6px; border-radius: 50%; background: #79e2a3;
    box-shadow: 0 0 0 0 rgba(121, 226, 163, 0.45);
    animation: pulse 2.4s ease-out infinite;
  }
  html.is-paused .pulse, html.is-hidden .pulse { animation-play-state: paused; opacity: 0.5; }
  @keyframes pulse {
    0% { box-shadow: 0 0 0 0 rgba(121, 226, 163, 0.45); }
    70% { box-shadow: 0 0 0 7px rgba(121, 226, 163, 0); }
    100% { box-shadow: 0 0 0 0 rgba(121, 226, 163, 0); }
  }
  .hero h2 { display: flex; align-items: baseline; flex-wrap: wrap; gap: 12px; margin: 16px 0 0; font-size: clamp(30px, 4vw, 45px); line-height: 1.1; letter-spacing: -0.04em; font-weight: 650; }
  .hero h2 code { font: 500 11.5px var(--mono); letter-spacing: 0.02em; color: var(--hero-muted); }
  .hero-desc { max-width: 34ch; margin: 12px 0 0; color: var(--hero-muted); font-size: 13.5px; line-height: 1.7; }
  .hero-meta { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 20px; }
  .hero-meta span {
    padding: 4px 8px; border: 1px solid var(--hero-line); border-radius: 6px;
    font: 10.5px var(--mono); color: var(--hero-muted); background: rgba(255, 255, 255, 0.03);
  }
  .hero-note { margin: 14px 0 0; padding-left: 10px; border-left: 2px solid var(--accent-bright); color: var(--hero-muted); font-size: 11.5px; line-height: 1.6; }
  .hero-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 24px; }
  .hero-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 7px;
    height: 38px; padding: 0 12px;
    border: 1px solid var(--hero-line); border-radius: 9px;
    background: rgba(255, 255, 255, 0.04); color: var(--hero-ink);
    font-size: 12px; transition: background-color 140ms ease, border-color 140ms ease;
  }
  .hero-btn:hover { background: rgba(255, 255, 255, 0.09); border-color: rgba(255, 255, 255, 0.24); }
  .hero-btn svg { width: 15px; height: 15px; }
  .hero-btn[aria-pressed="true"] { background: rgba(255, 255, 255, 0.12); }
  .hero-btn.icon-only { width: 38px; padding: 0; }
  .hero-select { position: relative; flex: 1 1 150px; min-width: 140px; }
  .hero-select select {
    width: 100%; height: 38px; padding: 0 30px 0 11px;
    border: 1px solid var(--hero-line); border-radius: 9px;
    background: rgba(255, 255, 255, 0.04);
    color: var(--hero-ink); font-size: 12px;
    color-scheme: dark; appearance: none; cursor: pointer;
  }
  .hero-select::after {
    content: ""; position: absolute; right: 12px; top: 50%; width: 6px; height: 6px;
    border-right: 1.5px solid var(--hero-muted); border-bottom: 1.5px solid var(--hero-muted);
    transform: translateY(-65%) rotate(45deg); pointer-events: none;
  }
  .hero-progress { height: 3px; margin-top: 18px; border-radius: 2px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  .hero-progress span { display: block; width: 0; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #8f88ff, #8be0ff); transition: width 100ms linear; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

  .toolbar {
    position: sticky; top: 0; z-index: 20;
    display: flex; flex-wrap: wrap; align-items: center; gap: 9px;
    margin: 42px -8px 0; padding: 13px 8px;
    background: var(--bg-blur);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border-bottom: 1px solid var(--line);
  }
  .segmented { display: flex; align-items: center; gap: 2px; max-width: 100%; padding: 3px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); overflow-x: auto; scrollbar-width: none; }
  .segmented::-webkit-scrollbar { display: none; }
  .segmented button {
    display: inline-flex; align-items: center; gap: 6px;
    height: 29px; padding: 0 9px;
    border: 0; border-radius: 7px;
    background: transparent; color: var(--muted);
    font-size: 11.5px; font-weight: 500; white-space: nowrap;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .segmented button:hover { color: var(--ink); }
  .segmented button[aria-pressed="true"] { background: var(--accent); color: var(--card); }
  .segmented .n { font: 9.5px var(--mono); opacity: 0.62; }
  .seg-label { padding: 0 5px 0 7px; font: 9.5px var(--mono); letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); }
  .tool-toggle[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--bg); }
  .search { position: relative; margin-left: auto; }
  .search svg { position: absolute; left: 10px; top: 50%; width: 14px; height: 14px; transform: translateY(-50%); color: var(--faint); pointer-events: none; }
  .search input {
    width: 216px; height: 36px; padding: 0 12px 0 32px;
    border: 1px solid var(--line); border-radius: 9px;
    background: var(--card); color: var(--ink);
    font-size: 12.5px; outline: none;
    transition: border-color 140ms ease, box-shadow 140ms ease;
  }
  .search input::placeholder { color: var(--faint); }
  .search input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .result-count { font: 10px var(--mono); letter-spacing: 0.06em; color: var(--faint); white-space: nowrap; }

  .group { margin-top: 34px; }
  .group + .group { margin-top: 58px; }
  .group-head {
    display: flex; align-items: flex-end; justify-content: space-between; gap: 20px;
    padding-bottom: 15px; margin-bottom: 20px;
    border-bottom: 1px solid var(--line);
  }
  .group-kicker { margin: 0 0 7px; font: 500 10px var(--mono); letter-spacing: 0.16em; color: var(--muted); }
  .group-kicker span { color: var(--accent); }
  .group-head h2 { margin: 0; font-size: 22px; line-height: 1.2; letter-spacing: -0.025em; font-weight: 650; }
  .group-note { margin: 7px 0 0; max-width: 62ch; color: var(--muted); font-size: 12.5px; line-height: 1.6; }
  .group-count { flex: none; padding-bottom: 4px; font: 11px var(--mono); letter-spacing: 0.06em; color: var(--muted); }

  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(232px, 1fr)); gap: 14px; }

  .card {
    display: flex; flex-direction: column; gap: 11px;
    padding: 15px;
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 16px;
    box-shadow: 0 1px 0 rgba(255, 255, 255, 0.5) inset;
    transition: transform 180ms ease, border-color 180ms ease, box-shadow 180ms ease;
    animation: card-in 460ms ease both;
    animation-delay: calc(var(--i, 0) * 16ms);
  }
  .card:hover { transform: translateY(-2px); border-color: var(--line-strong); box-shadow: var(--shadow); }
  @keyframes card-in { from { opacity: 0; } to { opacity: 1; } }

  .card-top { display: flex; align-items: center; gap: 8px; min-height: 28px; }
  .index { font: 10px var(--mono); letter-spacing: 0.08em; color: var(--faint); }
  .card-cat { font: 9px var(--mono); letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }
  .replay {
    display: inline-flex; align-items: center; justify-content: center;
    width: 28px; height: 28px; margin-left: auto; padding: 0;
    border: 1px solid transparent; border-radius: 50%;
    background: transparent; color: var(--muted);
    opacity: 0.45;
    transition: opacity 140ms ease, background-color 140ms ease, border-color 140ms ease, transform 140ms ease;
  }
  .replay svg { width: 14px; height: 14px; }
  .card:hover .replay, .replay:focus-visible { opacity: 1; }
  .replay:hover { background: var(--accent-soft); border-color: var(--accent-soft); color: var(--accent); transform: rotate(-25deg); }
  @media (hover: none) { .replay { opacity: 0.8; } }

  .stage {
    position: relative;
    display: flex; align-items: center; justify-content: center;
    height: 158px; margin: -2px -2px 0;
    border-radius: 12px;
    background:
      radial-gradient(ellipse at 50% 58%, var(--stage-tint, var(--accent-soft)), transparent 68%),
      linear-gradient(var(--grid-line) 1px, transparent 1px),
      linear-gradient(90deg, var(--grid-line) 1px, transparent 1px);
    background-size: auto, 21px 21px, 21px 21px;
    background-position: 0 0, -1px -1px, -1px -1px;
  }
  .card[data-state="warn"] .stage { --stage-tint: rgba(202, 138, 4, 0.14); }
  .card[data-state="over"] .stage { --stage-tint: rgba(220, 63, 43, 0.13); }
  .pet-scale { width: 42px; height: 26px; flex: none; transform: scale(3.5); transform-origin: center; }
  .whale-svg { display: block; width: 42px; height: 26px; overflow: visible; color: var(--accent); fill: currentColor; }
  .whale-svg > g[data-frame] { display: none; }
  .whale-svg[data-frame="0"] > g[data-frame="0"],
  .whale-svg[data-frame="1"] > g[data-frame="1"],
  .whale-svg[data-frame="2"] > g[data-frame="2"],
  .whale-svg[data-frame="3"] > g[data-frame="3"],
  .whale-svg[data-frame="rest"] > g[data-frame="rest"] { display: inline; }
  .hero-svg { color: var(--hero-whale); }

  ${breatheRule}
  ${breatheKeyframes}
  ${motionCss}
  ${motionKeyframes}

  /* The dock plays spin/flip once per clip; a catalogue wants to keep them
   * going so a visitor can study the turn. */
  .whale-svg[data-motion="spin"], .whale-svg[data-motion="flip"] { animation-iteration-count: infinite; }

  ${tintCss}

  html.is-paused .whale-svg[data-motion],
  html.is-paused .whale-svg.breathe,
  html.is-hidden .whale-svg[data-motion],
  html.is-hidden .whale-svg.breathe { animation-play-state: paused; }

  .card-title { display: flex; align-items: baseline; gap: 8px; padding: 0 2px; }
  .card-title h3 { margin: 0; font-size: 17px; line-height: 1.25; letter-spacing: -0.02em; font-weight: 650; }
  .card-title code { font: 10.5px var(--mono); color: var(--muted); }
  .desc { margin: 0; padding: 0 2px; min-height: 41px; color: var(--ink-2); font-size: 12.5px; line-height: 1.65; }
  .meta { display: flex; flex-wrap: wrap; gap: 5px; padding: 0 2px; margin-top: auto; }
  .chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 7px; border-radius: 6px; background: var(--chip-bg); font: 10px var(--mono); color: var(--muted); white-space: nowrap; }
  .chip-k { font-size: 8.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--faint); }
  .chip-motion { background: var(--accent-soft); color: var(--accent); }
  .chip-motion .chip-k { color: var(--accent); opacity: 0.65; }

  .frames-strip { display: none; gap: 7px; padding: 4px 2px 0; flex-wrap: wrap; }
  html.show-frames .frames-strip { display: flex; }
  .strip-frame { display: flex; flex-direction: column; align-items: center; gap: 3px; margin: 0; padding: 5px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); }
  .strip-frame svg { width: 42px; height: 36.75px; color: var(--accent); fill: currentColor; overflow: visible; }
  .strip-frame figcaption { font: 8.5px var(--mono); color: var(--faint); }

  .empty { margin: 64px 0 0; text-align: center; color: var(--muted); font-size: 13px; }
  .noscript { margin: 24px 0; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--ink-2); font-size: 13px; }

  .footer {
    display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 10px;
    margin-top: 76px; padding-top: 20px;
    border-top: 1px solid var(--line);
    color: var(--muted); font-size: 11.5px; line-height: 1.7;
  }
  .footer p { margin: 0; }
  .footer code { font: 10.5px var(--mono); color: var(--ink-2); }
  .footer .dot { margin: 0 7px; color: var(--faint); }

  @media (max-width: 960px) {
    .hero { grid-template-columns: 1fr; }
    .hero-copy { order: 1; padding: 4px; }
    .hero-stage { order: 2; min-height: 290px; padding: 30px; }
    .stats li { flex: 1 1 40%; }
  }

  @media (max-width: 680px) {
    .shell { padding: 0 18px 56px; }
    .masthead-top { gap: 10px; }
    .page-actions { gap: 6px; }
    .page-actions .btn { width: 36px; padding: 0; }
    .page-actions .btn span { display: none; }
    .masthead-main { margin-top: 38px; }
    h1 { font-size: clamp(34px, 10vw, 46px); }
    .lede { font-size: 14px; }
    .stats li { flex: 1 1 50%; min-width: 0; padding: 12px 12px 12px 0; }
    .stats strong { font-size: 22px; }
    .hero { padding: 18px; border-radius: 19px; gap: 18px; }
    .hero-stage { min-height: 240px; padding: 22px; --hero-scale: 4.6; }
    .hero h2 { font-size: 32px; }
    .toolbar { margin-top: 28px; }
    .toolbar .segmented { flex: 1 1 auto; }
    .search { flex: 1 1 100%; margin-left: 0; }
    .search input { width: 100%; }
    .result-count { display: none; }
    .group-head { align-items: flex-start; }
    .group-count { padding-top: 6px; }
    .grid { grid-template-columns: repeat(auto-fill, minmax(154px, 1fr)); gap: 9px; }
    .card { padding: 11px; border-radius: 13px; gap: 9px; }
    .stage { height: 138px; }
    .pet-scale { transform: scale(2.8); }
    .card-title h3 { font-size: 16px; }
    .desc { font-size: 12px; min-height: 38px; }
    .chip { padding: 2px 6px; }
    .footer { margin-top: 54px; }
  }

  @media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto; }
    .card { animation: none; }
    .pulse { animation: none; }
  }
</style>
<script>
  (() => {
    try {
      const saved = localStorage.getItem('whale-actions-theme')
      const dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    } catch {
      document.documentElement.dataset.theme = 'light'
    }
  })()
</script>
</head>
<body>
<!-- Generated by scripts/preview-whale-actions.mjs from frames.ts + WhaleDock.module.css. Do not edit by hand. -->
<div class="shell">
  <header class="masthead">
    <div class="masthead-top">
      <div class="brand">${brandWhale}<span>DSH-COST</span><span class="brand-dim">/</span><span>WHALE</span></div>
      <div class="page-actions">
        <button type="button" class="btn" id="pauseAll" data-pause-toggle data-pause-label="暂停全部" data-play-label="继续播放" aria-pressed="false" aria-label="暂停全部">${icon('pause')}<span>暂停全部</span></button>
        <button type="button" class="btn" id="themeToggle" aria-label="切换到深色主题">${icon('moon')}<span>深色</span></button>
      </div>
    </div>

    <div class="masthead-main">
      <p class="kicker">Pixel whale · action catalogue</p>
      <h1>鲸鱼像素宠 <span>动作图鉴</span></h1>
      <p class="lede">${WHALE_ACTIONS.length} 个动作、${totalFrames} 个造型帧，加上 ${BUDGET_STATES.length} 种由花费驱动的预算状态。鲸鱼现在使用 128×96 的高保真 mask；每一个姿势、道具和运动曲线都直接读自插件源码——在这里可以把它们一次看全。</p>
      <ul class="stats">
        <li><strong>${WHALE_ACTIONS.length}</strong><span>个动作</span></li>
        <li><strong>${totalFrames}</strong><span>个造型帧</span></li>
        <li><strong>${motionCount}</strong><span>种全身运动</span></li>
        <li><strong>${BUDGET_STATES.length}</strong><span>种预算状态</span></li>
      </ul>
    </div>
  </header>

  <main>
    <section class="hero" aria-labelledby="heroTitle">
      <div class="hero-stage" aria-hidden="true">
        <div class="hero-floor"></div>
        <div class="hero-pet">${heroInitialSvg}</div>
      </div>
      <div class="hero-copy">
        <div class="hero-mode"><span class="pulse"></span><span id="heroMode">自动巡演</span><span class="hero-pos" id="heroPos">02 / ${String(WHALE_ACTIONS.length).padStart(2, '0')}</span></div>
        <h2 id="heroTitle"><span id="heroZh">游动</span><code id="heroId">swim</code></h2>
        <p class="hero-desc" id="heroDesc">尾鳍左右摆动，慢慢向前游</p>
        <div class="hero-meta">
          <span id="heroMotion">无全身运动</span>
          <span id="heroFrames">2 帧</span>
          <span id="heroDur">1800ms</span>
        </div>
        <p class="hero-note" id="motionNote" hidden>检测到系统开启了“减少动态效果”，已默认暂停。点击“播放”即可观看。</p>
        <div class="hero-controls">
          <button type="button" class="hero-btn icon-only" id="heroPrev" aria-label="上一个动作" title="上一个动作">${icon('prev')}</button>
          <button type="button" class="hero-btn" id="heroPause" data-pause-toggle data-pause-label="暂停" data-play-label="播放" aria-pressed="false">${icon('pause')}<span>暂停</span></button>
          <button type="button" class="hero-btn icon-only" id="heroNext" aria-label="下一个动作" title="下一个动作">${icon('next')}</button>
          <label class="hero-select">
            <span class="sr-only">选择动作</span>
            <select id="heroSelect">${heroSelectOptions}</select>
          </label>
        </div>
        <div class="hero-progress" aria-hidden="true"><span id="heroProgress"></span></div>
      </div>
    </section>

    <noscript><p class="noscript">这个页面用 JavaScript 驱动动作帧和巡演；开启后即可播放全部动画。</p></noscript>

    <section class="catalogue" aria-label="动作目录">
      <div class="toolbar">
        <div class="segmented" role="group" aria-label="筛选动作">
          <button type="button" data-filter="all" aria-pressed="true">全部 <span class="n">${WHALE_ACTIONS.length + BUDGET_STATES.length}</span></button>
          <button type="button" data-filter="classic" aria-pressed="false">经典词汇 <span class="n">${classicActions.length}</span></button>
          <button type="button" data-filter="exclusive" aria-pressed="false">原创动作 <span class="n">${exclusiveActions.length}</span></button>
          <button type="button" data-filter="budget" aria-pressed="false">预算状态 <span class="n">${BUDGET_STATES.length}</span></button>
        </div>
        <div class="segmented" role="group" aria-label="播放速度">
          <span class="seg-label">速度</span>
          <button type="button" data-speed="0.5" aria-pressed="false">0.5×</button>
          <button type="button" data-speed="1" aria-pressed="true">1×</button>
          <button type="button" data-speed="2" aria-pressed="false">2×</button>
        </div>
        <button type="button" class="btn tool-toggle" id="showFrames" aria-pressed="false">显示帧序列</button>
        <label class="search">${icon('search')}<span class="sr-only">搜索动作</span><input type="search" id="searchInput" placeholder="搜索动作 / action…" autocomplete="off" spellcheck="false"></label>
        <span class="result-count" id="resultCount">${WHALE_ACTIONS.length + BUDGET_STATES.length} / ${WHALE_ACTIONS.length + BUDGET_STATES.length}</span>
      </div>

      ${groupsMarkup}

      <p class="empty" id="emptyState" hidden>没有匹配的动作。试试 <code>blink</code>、<code>爱心</code> 或 <code>dance</code>。</p>
    </section>
  </main>

  <footer class="footer">
    <p>形态 <code>src/client/whale/shape.ts</code><span class="dot">·</span>帧与时序 <code>frames.ts</code><span class="dot">·</span>运动曲线 <code>WhaleDock.module.css</code><span class="dot">·</span>生成脚本 <code>scripts/preview-whale-actions.mjs</code></p>
    <p>生成于 ${generatedAt}<span class="dot">·</span>完全离线，可直接分享这个 HTML</p>
  </footer>
</div>

<script>(${browserMain.toString()})(${configJson})</script>
</body>
</html>`

const out = resolve(root, '.preview/whale-actions.html')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, html)
console.log(`wrote ${out}`)
console.log(`${WHALE_ACTIONS.length} actions + ${BUDGET_STATES.length} budget states, ${totalFrames} shape frames, ${motionCount} motions, ${(html.length / 1024).toFixed(0)} KB`)
