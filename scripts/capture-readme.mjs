/**
 * Capture the README screenshots from the local preview harness.
 *
 * Usage:
 *   1. npx vite .preview/harness --port 4188   (the dashboard-harness entry in
 *      the repository-root .claude/launch.json)
 *   2. node scripts/capture-readme.mjs
 *
 * Requires Google Chrome (set CHROME_PATH to override) and Node 22+ for the
 * global WebSocket. Writes 2x PNGs into assets/readme/.
 *
 * The harness is a local-only page: it stubs window.fetch with fixture data so
 * the panel can be shot without a DSH host. Nothing here is part of the
 * published package.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9334
const BASE = process.env.DSHC_HARNESS ?? 'http://127.0.0.1:4188'
const OUT = join(process.cwd(), 'assets', 'readme')
const VIEWPORT = { width: 1280, height: 900 }
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

/** Click a dashboard nav tab by its visible label. */
const clickTab = (label) => `(() => {
  const tab = [...document.querySelectorAll('[role="tab"]')].find((node) => node.textContent.includes(${JSON.stringify(label)}));
  tab?.click();
  return tab?.textContent ?? 'missing';
})()`

/** Scroll the dashboard body so a given page starts at the top of the frame. */
const scrollTop = `(() => {
  const body = document.querySelector('.dcDashBody');
  if (body) body.scrollTop = 0;
  window.scrollTo(0, 0);
  return true;
})()`

const shots = [
  { name: 'panel-overview', page: '概览' },
  { name: 'panel-analysis', page: '分析' },
  { name: 'panel-sessions', page: '会话' },
  { name: 'panel-tools', page: '工具' },
  { name: 'panel-budget', page: '预算' },
  { name: 'panel-prices', page: '价格·口径' },
  { name: 'panel-settings', page: '设置' },
]

mkdirSync(OUT, { recursive: true })
const profileDir = mkdtempSync(join(tmpdir(), 'dshc-readme-'))
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)

async function waitForDevtools() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`)
      if (res.ok) return res.json()
    } catch {
      // Chrome is still starting.
    }
    await sleep(250)
  }
  throw new Error('Chrome DevTools endpoint did not start')
}

function connect(url) {
  const ws = new WebSocket(url)
  let nextId = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  })
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++nextId
    pending.set(id, resolve)
    ws.send(JSON.stringify({ id, method, params }))
  })
  const opened = new Promise((resolve) => { ws.addEventListener('open', resolve, { once: true }) })
  return { ws, send, opened }
}

try {
  const targets = await waitForDevtools()
  const page = targets.find((target) => target.type === 'page')
  if (!page) throw new Error('No page target found')
  const { ws, send, opened } = connect(page.webSocketDebuggerUrl)
  await opened
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: 2,
    mobile: false,
  })
  // The whale and the card transitions should be still in every shot.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('dshCostacean.reducedMotion', '1') } catch {}`,
  })

  await send('Page.navigate', { url: BASE })
  await sleep(2600)

  for (const shot of shots) {
    process.stdout.write(`capture ${shot.name} ... `)
    await send('Runtime.evaluate', { expression: clickTab(shot.page), awaitPromise: false })
    await sleep(900)
    await send('Runtime.evaluate', { expression: scrollTop, awaitPromise: false })
    await sleep(250)
    const { result } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    writeFileSync(join(OUT, `${shot.name}.png`), Buffer.from(result.data, 'base64'))
    console.log('ok')
  }
  ws.close()
} finally {
  chrome.kill()
  await sleep(500)
  try {
    rmSync(profileDir, { recursive: true, force: true })
  } catch {
    // Chrome may still hold the folder; harmless.
  }
}
