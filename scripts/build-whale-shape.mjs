// Regenerate the whale's pixel mask from the official FishLogo path.
//
//   node dsh-costacean/scripts/build-whale-shape.mjs
//
// The target grid is 128×96. Each cell is sampled at 16×16 sub-samples with
// the path's nonzero winding rule and kept at ≥50% coverage. The result keeps
// the eye ring/pupil, the white belly cutout, and the tail/fin detail that a
// 24×18 mask cannot represent. The script also finds the eye-ring cells used
// to close the eye for blink/loaf/sleep/peek/yawn, then writes
// src/client/whale/shape.ts.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const previewSource = readFileSync(resolve(root, 'scripts/preview-whale.mjs'), 'utf8')
const FISH_PATH = previewSource.match(/const FISH_PATH = '([^']+)'/)?.[1]
if (!FISH_PATH) throw new Error('FISH_PATH not found in scripts/preview-whale.mjs')

const WIDTH = 128
const HEIGHT = 96
const VIEW_WIDTH = 23.16
const VIEW_HEIGHT = 17.04
const SUBS = 16
const HR_WIDTH = WIDTH * SUBS
const HR_HEIGHT = HEIGHT * SUBS
const EYE_AT = { x: 68.5, y: 46.8 }

// --- path parsing -----------------------------------------------------------

const tokens = FISH_PATH.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g)
if (!tokens) throw new Error('empty path')

let tokenIndex = 0
let command = ''
let current = null
let start = null
let cursor = [0, 0]
const subpaths = []

const isCommand = (token) => /^[a-zA-Z]$/.test(token)
const num = () => Number(tokens[tokenIndex++])

function finishSubpath() {
  if (current && current.length > 1) {
    current.push([start[0], start[1]])
    subpaths.push(current)
  }
  current = null
}

while (tokenIndex < tokens.length) {
  const token = tokens[tokenIndex]
  if (isCommand(token)) {
    command = token
    tokenIndex += 1
    if (command === 'Z' || command === 'z') {
      finishSubpath()
      continue
    }
    if (command === 'M' || command === 'm') {
      finishSubpath()
      const x = num()
      const y = num()
      current = [[x, y]]
      start = [x, y]
      cursor = [x, y]
      command = command === 'm' ? 'l' : 'L'
      continue
    }
  }

  if (command === 'L' || command === 'l') {
    const relative = command === 'l'
    const x = num()
    const y = num()
    cursor = [relative ? cursor[0] + x : x, relative ? cursor[1] + y : y]
    if (current) current.push([cursor[0], cursor[1]])
  } else if (command === 'C' || command === 'c') {
    const relative = command === 'c'
    const x1 = num()
    const y1 = num()
    const x2 = num()
    const y2 = num()
    const x = num()
    const y = num()
    const p0 = cursor
    const p1 = [relative ? p0[0] + x1 : x1, relative ? p0[1] + y1 : y1]
    const p2 = [relative ? p0[0] + x2 : x2, relative ? p0[1] + y2 : y2]
    const p3 = [relative ? p0[0] + x : x, relative ? p0[1] + y : y]
    const steps = 32
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps
      const mt = 1 - t
      const bx = mt ** 3 * p0[0] + 3 * mt ** 2 * t * p1[0] + 3 * mt * t ** 2 * p2[0] + t ** 3 * p3[0]
      const by = mt ** 3 * p0[1] + 3 * mt ** 2 * t * p1[1] + 3 * mt * t ** 2 * p2[1] + t ** 3 * p3[1]
      if (current) current.push([bx, by])
    }
    cursor = p3
  } else {
    throw new Error(`unsupported path command: ${command}`)
  }
}
finishSubpath()
if (subpaths.length !== 4) throw new Error(`expected 4 subpaths, got ${subpaths.length}`)

console.log(`subpaths: ${subpaths.map((points) => points.length).join(', ')}`)

// --- scanline rasterization (nonzero winding) -------------------------------

const edges = []
for (const points of subpaths) {
  for (let index = 0; index < points.length - 1; index += 1) {
    const [x1, y1] = points[index]
    const [x2, y2] = points[index + 1]
    if (y1 === y2) continue
    edges.push({
      x1: x1 * (HR_WIDTH / VIEW_WIDTH),
      y1: y1 * (HR_HEIGHT / VIEW_HEIGHT),
      x2: x2 * (HR_WIDTH / VIEW_WIDTH),
      y2: y2 * (HR_HEIGHT / VIEW_HEIGHT),
      dir: y1 < y2 ? 1 : -1,
    })
  }
}

const bitmap = new Uint8Array(HR_WIDTH * HR_HEIGHT)
for (let y = 0; y < HR_HEIGHT; y += 1) {
  const sy = y + 0.5
  const hits = []
  for (const edge of edges) {
    const yMin = Math.min(edge.y1, edge.y2)
    const yMax = Math.max(edge.y1, edge.y2)
    if (sy < yMin || sy >= yMax) continue
    const t = (sy - edge.y1) / (edge.y2 - edge.y1)
    hits.push({ x: edge.x1 + t * (edge.x2 - edge.x1), dir: edge.dir })
  }
  if (hits.length < 2) continue
  hits.sort((a, b) => a.x - b.x || a.dir - b.dir)
  let winding = 0
  let spanStart = 0
  for (const hit of hits) {
    const before = winding
    winding += hit.dir
    if (before === 0 && winding !== 0) {
      spanStart = hit.x
    } else if (before !== 0 && winding === 0) {
      const from = Math.max(0, Math.ceil(spanStart - 0.5))
      const to = Math.min(HR_WIDTH - 1, Math.ceil(hit.x - 0.5) - 1)
      for (let x = from; x <= to; x += 1) bitmap[y * HR_WIDTH + x] = 1
    }
  }
}

const grid = []
let filled = 0
for (let y = 0; y < HEIGHT; y += 1) {
  let row = ''
  for (let x = 0; x < WIDTH; x += 1) {
    let covered = 0
    for (let sy = 0; sy < SUBS; sy += 1) {
      const offset = (y * SUBS + sy) * HR_WIDTH + x * SUBS
      for (let sx = 0; sx < SUBS; sx += 1) covered += bitmap[offset + sx]
    }
    const on = covered * 2 >= SUBS * SUBS
    row += on ? '#' : '.'
    if (on) filled += 1
  }
  grid.push(row)
}

console.log(`filled: ${filled} / ${WIDTH * HEIGHT} (${((filled / (WIDTH * HEIGHT)) * 100).toFixed(1)}%)`)
mkdirSync(resolve(root, '.preview'), { recursive: true })
writeFileSync(resolve(root, '.preview/whale-mask-128x96.txt'), grid.join('\n'))

// --- components and the eye ring --------------------------------------------

function components(predicate) {
  const seen = new Uint8Array(WIDTH * HEIGHT)
  const found = []
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const index = y * WIDTH + x
      if (seen[index] || !predicate(x, y)) continue
      const queue = [[x, y]]
      seen[index] = 1
      const cells = []
      while (queue.length > 0) {
        const [cx, cy] = queue.pop()
        cells.push([cx, cy])
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || ny < 0 || nx >= WIDTH || ny >= HEIGHT) continue
          const next = ny * WIDTH + nx
          if (seen[next] || !predicate(nx, ny)) continue
          seen[next] = 1
          queue.push([nx, ny])
        }
      }
      found.push(cells)
    }
  }
  return found
}

const filledComponents = components((x, y) => grid[y][x] === '#')
const emptyComponents = components((x, y) => grid[y][x] === '.')

const sizes = (list) => list.map((cells) => cells.length).sort((a, b) => b - a)
console.log('filled components:', sizes(filledComponents).slice(0, 8).join(', '))
console.log('empty components:', sizes(emptyComponents).slice(0, 8).join(', '))

const distance = (cells) => {
  const cx = cells.reduce((sum, cell) => sum + cell[0], 0) / cells.length
  const cy = cells.reduce((sum, cell) => sum + cell[1], 0) / cells.length
  return { cx, cy, d: Math.hypot(cx - EYE_AT.x, cy - EYE_AT.y) }
}

const emptyInfo = emptyComponents
  .map((cells) => {
    const info = distance(cells)
    const xs = cells.map((cell) => cell[0])
    const ys = cells.map((cell) => cell[1])
    return {
      cells,
      size: cells.length,
      cx: info.cx,
      cy: info.cy,
      d: info.d,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      border: cells.some(([x, y]) => x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1),
    }
  })
  .sort((a, b) => a.d - b.d)
console.log(
  'empty components by eye distance:',
  emptyInfo.slice(0, 8).map((info) => `${info.size}@(${info.cx.toFixed(1)},${info.cy.toFixed(1)})d${info.d.toFixed(1)} box${info.box.join(',')}${info.border ? ' border' : ''}`).join(' | '),
)

// The eye ring is the small empty component nearest the logo's eye centre.
// (The pupil itself is connected to the body at this resolution; closing the
// white ring around it gives the closed-eye pose.)
const eyeRing = emptyInfo.find((info) => !info.border && info.size < 800 && info.d < 25)
if (!eyeRing) throw new Error('eye ring not found')
console.log(`eye ring: ${eyeRing.size} cells at (${eyeRing.cx.toFixed(1)}, ${eyeRing.cy.toFixed(1)})`)

const eyeCells = [...eyeRing.cells].sort((a, b) => a[1] - b[1] || a[0] - b[0])
const eyeCenter = { x: Math.round(eyeRing.cx), y: Math.round(eyeRing.cy) }

// --- write shape.ts ----------------------------------------------------------

const maskRows = grid.map((row) => `  '${row}',`).join('\n')
const eyeRows = eyeCells.map(([x, y]) => `  [${x}, ${y}],`).join('\n')

const output = `/**
 * The whale's high-fidelity pixel mask — the single source of truth for every
 * whale shape in this plugin (the input-dock pet and the sidebar mark).
 *
 * ## Provenance
 *
 * The outline is sampled from the official DeepSeek fish logo path
 * (\`packages/client/ui-primitives/src/FishLogo.tsx\`, MIT, exact Figma
 * extraction, 23.16×17.04 viewBox). \`scripts/build-whale-shape.mjs\` flattens
 * the cubic segments, samples the path's nonzero winding number over a
 * ${WIDTH}×${HEIGHT} grid at ${SUBS}×${SUBS} sub-samples per cell, and keeps cells at
 * ≥50% coverage. The higher resolution (and lower threshold) preserves the
 * eye ring and pupil, the white belly cutout, and the tail/fin detail that
 * the old 24×18, 90%-coverage mask collapsed.
 *
 * ## Contract
 *
 * ${HEIGHT} rows × ${WIDTH} columns; \`'#'\` is whale, \`'.'\` is transparent.
 * ${filled} cells are filled (≈${Math.round((filled / (WIDTH * HEIGHT)) * 100)}% of the ${WIDTH * HEIGHT}-cell grid).
 * \`EYE_CLOSE_CELLS\` is the white ring around the pupil; filling those cells
 * (the pupil is already part of the body) gives the closed-eye pose used by
 * blink, peek, loaf, sleep and yawn.
 */
export const SHAPE_WIDTH = ${WIDTH}

/** Mask height in cells; the dock renders a ${WIDTH}×${HEIGHT} viewBox. */
export const SHAPE_HEIGHT = ${HEIGHT}

/** Centre of the eye ring, in cell coordinates. */
export const EYE_CENTER = { x: ${eyeCenter.x}, y: ${eyeCenter.y} } as const

/** White ring cells; adding them to the body closes the eye. */
export const EYE_CLOSE_CELLS: ReadonlyArray<readonly [number, number]> = [
${eyeRows}
]

/** Row-major ${WIDTH}×${HEIGHT} mask; see the module comment for how it was derived. */
export const SHAPE: readonly string[] = [
${maskRows}
]
`

mkdirSync(resolve(root, '.preview'), { recursive: true })
writeFileSync(resolve(root, '.preview/whale-mask-128x96.txt'), grid.join('\n'))
writeFileSync(resolve(root, 'src/client/whale/shape.ts'), output)
console.log(`eye centre: ${eyeCenter.x}, ${eyeCenter.y}; wrote src/client/whale/shape.ts`)
