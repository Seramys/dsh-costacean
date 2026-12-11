/**
 * Render the README hero image from assets/readme/hero.html.
 *
 * Usage:
 *   1. Start any static server that serves the repository root (the HTML uses
 *      a relative mark.png), e.g. `npx http-server . -p 4190 -s`.
 *   2. node scripts/capture-hero.mjs
 *
 * Requires Google Chrome (set CHROME_PATH to override) and Node 22+ for the
 * global WebSocket. Writes assets/readme/hero.png at 2x.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 9335
const BASE = process.env.DSHC_STATIC ?? 'http://127.0.0.1:4190'
const OUT = join(process.cwd(), 'assets', 'readme', 'hero.png')
const VIEWPORT = { width: 1440, height: 560 }
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

const profileDir = mkdtempSync(join(tmpdir(), 'dshc-hero-'))
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`,
  `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
  `--user-data-dir=${profileDir}`,
  'about:blank',
], { stdio: 'ignore' })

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
  await send('Page.navigate', { url: `${BASE}/assets/readme/hero.html` })
  await sleep(1600)
  const { result } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(OUT, Buffer.from(result.data, 'base64'))
  console.log(`wrote ${OUT}`)
  ws.close()
} finally {
  chrome.kill()
  await sleep(400)
  try {
    rmSync(profileDir, { recursive: true, force: true })
  } catch {
    // Chrome may still hold the folder; harmless.
  }
}
