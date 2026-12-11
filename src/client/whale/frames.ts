/**
 * Whale animation frames and the action catalogue.
 *
 * ## Grammar
 *
 * The body is the 128×96 mask from `shape.ts`. Actions are built from three
 * layers:
 *
 * 1. **Body frames** — cheap per-tick transformations of the mask (bob, tail
 *    swing, closed eye, a stronger tail flip, a sink for peeking/loafing).
 *    Body shifts are authored in the old 24×18 units and scaled by 16/3, so a
 *    1-cell bob is five body cells. Blinking fills the eight-cell eye ring
 *    from `EYE_CLOSE_CELLS`; the pupil is already part of the body.
 * 2. **High-resolution props** — water, hearts, notes, stars, bubbles, zzz,
 *    fish, cups, donuts, confetti, sweat, blush. Their anchors stay on the old
 *    24×18 authoring grid (scaled by 16/3), but each prop is stamped as a 1×1
 *    sprite on the 128×96 body, so it keeps its old placement with real
 *    high-resolution detail. Each prop cell carries its own tint.
 * 3. **Whole-body motion** — a CSS animation named by {@link WhaleMotion}
 *    (hop, spin, flip, dive, sway…). The dock sets it on the SVG as
 *    `data-motion`, so the transform runs on the compositor while the frame
 *    shapes tick at 10 fps.
 *
 * ## Catalogue
 *
 * The autonomous ring covers the reference Prism mascot's whale vocabulary —
 * spout, fish, wave, yawn, peek, loaf, sleep, wow, tilt, cheer, note, heart,
 * groom, balance, worry, salute, carry, chase, night sip, coffee and donut —
 * and adds this plugin's own set: spin-hop, flip, dive, bubble, sonar, dance,
 * party, star, stretch, wink, shy, tail flip, sing, chase-dot and more.
 *
 * Budget states (`idle`, `warn`, `over`) never change the silhouette; only the
 * tint changes, so a spend warning can never look like a different animal.
 */
import { EYE_CLOSE_CELLS, SHAPE, SHAPE_HEIGHT, SHAPE_WIDTH } from './shape.ts'

/** States chosen by spend. */
export const BUDGET_STATES = ['idle', 'warn', 'over'] as const

/** The spend-driven state. */
export type BudgetState = (typeof BUDGET_STATES)[number]

/** Every one-shot / autonomous action the pet can play. */
export const WHALE_ACTIONS = [
  // Prism vocabulary
  'blink', 'swim', 'spray', 'spout', 'wave', 'happy', 'pet', 'peek', 'loaf',
  'sleep', 'wow', 'tilt', 'heart', 'note', 'cheer', 'groom', 'balance', 'worry',
  'salute', 'carry', 'chase', 'eatFish', 'nightSip', 'coffee', 'donut', 'yawn',
  // This plugin's exclusive set
  'sing', 'dance', 'spinHop', 'flip', 'dive', 'bubble', 'sonar', 'star',
  'stretch', 'wink', 'party', 'tailFlip', 'shy', 'look',
] as const

/** One action name. */
export type WhaleAction = (typeof WHALE_ACTIONS)[number]

/** Any animated state: a budget tint or an action. */
export type WhaleState = BudgetState | WhaleAction

/** The complete state list (budget first), used by tests and docs. */
export const WHALE_STATES = [...BUDGET_STATES, ...WHALE_ACTIONS] as const

/** Colour family of a cell; the CSS module maps it to a token. */
export type WhaleTint =
  | 'ink'
  | 'warn'
  | 'danger'
  | 'water'
  | 'heart'
  | 'note'
  | 'star'
  | 'soft'
  | 'blush'
  | 'gold'

/** Whole-body CSS motion an action requests. */
export type WhaleMotion =
  | 'bob'
  | 'bounce'
  | 'hop'
  | 'sway'
  | 'swaySlow'
  | 'swayFast'
  | 'spin'
  | 'flip'
  | 'dive'
  | 'peek'
  | 'stretch'
  | 'squash'
  | 'tilt'
  | 'lean'
  | 'look'

/** One painted cell; an effect cell carries its own tint. */
export interface WhaleCell {
  x: number
  y: number
  tint?: WhaleTint
  /** Optional painted size; body and prop cells are 1×1 today. */
  size?: number
}

/**
 * Prop anchors and body shifts stay in the old 24×18 authoring units and are
 * scaled by 16/3 onto the 128×96 body. The prop sprites themselves are stamped
 * as 1×1 cells; body shifts round to whole body cells (1 old cell ≈ 5 cells).
 */
export const EFFECT_SCALE = SHAPE_WIDTH / 24
const TAIL_SWING = Math.round(EFFECT_SCALE)
const TAIL_FLIP = Math.round(EFFECT_SCALE * 2)
const TAIL_X = Math.round(16 * EFFECT_SCALE)
const TAIL_Y = Math.round(6 * EFFECT_SCALE)

/** One frame: the filled cells, the body tint and the requested motion. */
export interface WhaleFrame {
  cells: WhaleCell[]
  tint: WhaleTint
  motion?: WhaleMotion
}

/** Timing and motion of one action. */
export interface WhaleActionSpec {
  /** Distinct shape frames, cycled at 10 fps. */
  frames: number
  /** How long the action runs, in milliseconds. */
  ms: number
  /** Optional compositor-driven whole-body motion. */
  motion?: WhaleMotion
}

/** Every action's timing; `frameFor` cycles the first `frames` shapes. */
export const ACTION_SPECS: Record<WhaleAction, WhaleActionSpec> = {
  blink: { frames: 1, ms: 520 },
  swim: { frames: 2, ms: 1800 },
  spray: { frames: 2, ms: 1500 },
  spout: { frames: 3, ms: 2200, motion: 'bob' },
  wave: { frames: 2, ms: 1600, motion: 'sway' },
  happy: { frames: 2, ms: 1500, motion: 'hop' },
  pet: { frames: 2, ms: 1600, motion: 'bounce' },
  peek: { frames: 2, ms: 1400, motion: 'peek' },
  loaf: { frames: 1, ms: 2600 },
  sleep: { frames: 2, ms: 3200, motion: 'swaySlow' },
  wow: { frames: 2, ms: 1500, motion: 'hop' },
  tilt: { frames: 1, ms: 1200, motion: 'tilt' },
  heart: { frames: 2, ms: 1800, motion: 'bounce' },
  note: { frames: 2, ms: 1800, motion: 'sway' },
  cheer: { frames: 2, ms: 1800, motion: 'hop' },
  groom: { frames: 2, ms: 1600, motion: 'sway' },
  balance: { frames: 2, ms: 1800, motion: 'sway' },
  worry: { frames: 2, ms: 1800, motion: 'tilt' },
  salute: { frames: 2, ms: 1400, motion: 'bob' },
  carry: { frames: 1, ms: 1800 },
  chase: { frames: 2, ms: 1800, motion: 'lean' },
  eatFish: { frames: 3, ms: 2000, motion: 'squash' },
  nightSip: { frames: 2, ms: 2200, motion: 'sway' },
  coffee: { frames: 2, ms: 2200, motion: 'sway' },
  donut: { frames: 2, ms: 1800, motion: 'hop' },
  yawn: { frames: 2, ms: 1900, motion: 'stretch' },
  sing: { frames: 2, ms: 2200, motion: 'sway' },
  dance: { frames: 4, ms: 2400, motion: 'swayFast' },
  spinHop: { frames: 2, ms: 1600, motion: 'spin' },
  flip: { frames: 2, ms: 1400, motion: 'flip' },
  dive: { frames: 2, ms: 1800, motion: 'dive' },
  bubble: { frames: 3, ms: 2000, motion: 'bob' },
  sonar: { frames: 3, ms: 2000, motion: 'bob' },
  star: { frames: 2, ms: 1600, motion: 'bounce' },
  stretch: { frames: 2, ms: 1400, motion: 'stretch' },
  wink: { frames: 1, ms: 800, motion: 'hop' },
  party: { frames: 3, ms: 2400, motion: 'hop' },
  tailFlip: { frames: 3, ms: 1500, motion: 'swayFast' },
  shy: { frames: 2, ms: 1600, motion: 'sway' },
  look: { frames: 2, ms: 1800, motion: 'look' },
}

/**
 * The idle-time action ring: starts with one body action so the pet visibly
 * moves a few seconds after mounting, then walks a mixed programme of the
 * reference vocabulary and this plugin's exclusives.
 */
export const AUTONOMOUS_ACTIONS: readonly WhaleAction[] = [
  'swim', 'blink', 'look', 'bubble', 'note', 'happy', 'spout', 'swim', 'wave',
  'star', 'tailFlip', 'look', 'blink', 'dance', 'heart', 'swim', 'coffee',
  'donut', 'peek', 'spout', 'stretch', 'wink', 'bubble', 'note', 'cheer',
  'sonar', 'loaf', 'yawn', 'dive', 'sleep', 'party', 'flip', 'shy', 'salute',
  'wow', 'chase', 'eatFish', 'spinHop', 'groom', 'balance', 'sing', 'tilt',
]

/** The mask as cells, built once at module load. */
const BASE: ReadonlyArray<WhaleCell> = SHAPE.flatMap((row, y) =>
  [...row].flatMap((cell, x) => (cell === '#' ? [{ x, y }] : [])),
)

/**
 * The tail fin: the upper-right wedge that swings while swimming. The 24×18
 * authoring boundary (x=16, y=6) scales to the 128×96 body.
 */
function isTail(x: number, y: number): boolean {
  return y <= TAIL_Y && x >= TAIL_X
}

/** Drop out-of-grid coordinates and sort row-major for stable comparison. */
function normalize(cells: Iterable<WhaleCell>): WhaleCell[] {
  const seen = new Map<number, WhaleCell>()
  for (const cell of cells) {
    if (cell.x < 0 || cell.y < 0 || cell.x >= SHAPE_WIDTH || cell.y >= SHAPE_HEIGHT) continue
    seen.set(cell.y * SHAPE_WIDTH + cell.x, {
      x: cell.x,
      y: cell.y,
      ...(cell.tint === undefined ? {} : { tint: cell.tint }),
      ...(cell.size === undefined ? {} : { size: cell.size }),
    })
  }
  return [...seen.values()].sort((a, b) => a.y - b.y || a.x - b.x)
}

/** Props may float outside the body grid; drop only absurd coordinates. */
function clipEffects(cells: Iterable<WhaleCell>): WhaleCell[] {
  return [...cells].filter(
    cell => cell.x >= -32 && cell.x <= SHAPE_WIDTH + 32 && cell.y >= -48 && cell.y <= SHAPE_HEIGHT + 32,
  )
}

/** The base mask shifted down/right by a few old authoring cells. */
function shifted(dy: number, dx = 0): WhaleCell[] {
  const sx = Math.round(dx * EFFECT_SCALE)
  const sy = Math.round(dy * EFFECT_SCALE)
  return normalize(BASE.map(cell => ({ x: cell.x + sx, y: cell.y + sy })))
}

/** The base mask with the eye ring filled → a closed eye. */
function withClosedEye(dy = 0, dx = 0): WhaleCell[] {
  const sx = Math.round(dx * EFFECT_SCALE)
  const sy = Math.round(dy * EFFECT_SCALE)
  return normalize(
    [...BASE, ...EYE_CLOSE_CELLS.map(([x, y]) => ({ x, y }))].map(cell => ({
      x: cell.x + sx,
      y: cell.y + sy,
    })),
  )
}

// --- high-resolution props --------------------------------------------------
// Props keep the old 24×18 anchor coordinates for placement, but are stamped
// as 1×1 sprites on the 128×96 body. This preserves the action design while
// replacing the old 16/3-cell blocks with real, readable prop art.

type SpritePalette = Record<string, WhaleTint>

function stamp(rows: readonly string[], palette: SpritePalette, x: number, y: number): WhaleCell[] {
  const cells: WhaleCell[] = []
  for (let row = 0; row < rows.length; row += 1) {
    const line = rows[row]!
    for (let col = 0; col < line.length; col += 1) {
      const tint = palette[line[col]!]
      if (tint !== undefined) cells.push({ x: x + col, y: y + row, tint })
    }
  }
  return cells
}

/** Scale an old 24×18 anchor onto the 128×96 body. */
function atOld(x: number, y: number): { x: number; y: number } {
  return { x: Math.round(x * EFFECT_SCALE), y: Math.round(y * EFFECT_SCALE) }
}

const HEART_SPRITE = [
  '..###.....###..',
  '.#####...#####.',
  '###############',
  '###############',
  '.#############.',
  '..###########..',
  '...#########...',
  '....#######....',
  '.....#####.....',
  '......###......',
  '.......#.......',
] as const

const STAR_SPRITE = [
  '.......#.......',
  '......###......',
  '......###......',
  '.....#####.....',
  '###############',
  '.#############.',
  '..###########..',
  '...#########...',
  '....#######....',
  '...#########...',
  '...###...###...',
  '..###.....###..',
  '.###.......###.',
  '##...........##',
] as const

const NOTE_SPRITE = [
  '....##....',
  '....##....',
  '....##....',
  '....##....',
  '....##....',
  '....##....',
  '....##..##',
  '....##.###',
  '....######',
  '....######',
  '...##..###',
  '..###..###',
  '..###..###',
  '...##..##.',
] as const

const BUBBLE_SPRITE = [
  '..####..',
  '.######.',
  '########',
  '###..###',
  '##....##',
  '########',
  '.######.',
  '..####..',
] as const

const ZED_SPRITE = [
  '.sssssssssss..',
  '.sssssssssss..',
  '.........sss..',
  '........sss...',
  '.......sss....',
  '......sss.....',
  '.....sss......',
  '....sss.......',
  '...sss........',
  '..sss.........',
  '.sssssssssss..',
  '.sssssssssss..',
] as const

const FISH_SPRITE = [
  '.....#..............',
  '....###.....##......',
  '...#####...####.....',
  '..#######..#####....',
  '.##.######.#####....',
  '.#########..........',
  '.#########.#####....',
  '..#######..#####....',
  '...#####...####.....',
  '....###.....##......',
  '.....#..............',
] as const

const CUP_SPRITE = [
  '....w......w....',
  '.....w......w...',
  '......w......w..',
  '................',
  '...gggggggggg...',
  '...g........g...',
  '...g..ssss..g...',
  '...g..ssss..g.gg',
  '...g..ssss..g.g.',
  '...g........g.gg',
  '...g........g...',
  '....g......g....',
  '....gggggggg....',
  '.....gggggg.....',
] as const

const DONUT_SPRITE = [
  '.....gggggggg.....',
  '...ggghhhhhhggg...',
  '..gghhhhhhhhhhgg..',
  '.gghhhhhhhhhhhhgg.',
  '.gghhhh....hhhhgg.',
  '.gghhh......hhhgg.',
  '.gghhhh....hhhhgg.',
  '.gghhhhhhhhhhhhgg.',
  '..gghhhhhhhhhhgg..',
  '...ggghhhhhhggg...',
  '.....gggggggg.....',
] as const

const CONFETTI_SPRITE = [
  '.###.',
  '#####',
  '#####',
  '.###.',
] as const

const SWEAT_SPRITE = [
  '....#....',
  '...###...',
  '..#####..',
  '.#######.',
  '#########',
  '#########',
  '.#######.',
  '..#####..',
] as const

const BLUSH_SPRITE = [
  '..######..',
  '.########.',
  '##########',
  '##########',
  '.########.',
  '..######..',
] as const

const BALL_SPRITE = [
  '....gggggg....',
  '..gggggggggg..',
  '.ggg...gggggg.',
  'gggg....gggggg',
  'gggggggggggggg',
  'gggggggggggggg',
  'gggggggggggggg',
  'gggggggggggggg',
  'gggggggggggggg',
  '.gggggggggggg.',
  '..gggggggggg..',
  '....gggggg....',
] as const

const BOX_SPRITE = [
  '..gggggggggggggg..',
  '.gssssssssssssssg.',
  '.gggggggggggggggg.',
  '.gggggggggggggggg.',
  '.gssssssssssssssg.',
  '..gggggggggggggg..',
] as const

const FLIPPER_SPRITE = [
  '.....##....',
  '....####...',
  '...#####...',
  '..#####....',
  '.#####.....',
  '####.......',
  '###........',
  '##.........',
] as const

const DROP_SPRITE = [
  '..##..',
  '.####.',
  '######',
  '######',
  '.####.',
  '..##..',
] as const

const JET_SPRITE = [
  '..##..',
  '.####.',
  '######',
  '######',
  '######',
  '######',
  '######',
  '.####.',
  '..##..',
] as const

function hearts(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(HEART_SPRITE, { '#': 'heart' }, p.x, p.y)
}

function note(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(NOTE_SPRITE, { '#': 'note' }, p.x - 4, p.y)
}

function star(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(STAR_SPRITE, { '#': 'star' }, p.x, p.y)
}

function bubble(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(BUBBLE_SPRITE, { '#': 'water' }, p.x, p.y)
}

function zzz(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(ZED_SPRITE, { s: 'soft' }, p.x, p.y)
}

function fish(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(FISH_SPRITE, { '#': 'water' }, p.x - 2, p.y - 3)
}

function cup(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(CUP_SPRITE, { g: 'gold', s: 'soft', w: 'water' }, p.x - 1, p.y - 10)
}

function donut(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(DONUT_SPRITE, { g: 'gold', h: 'heart' }, p.x, p.y)
}

function confetti(seed: number): WhaleCell[] {
  const palette: WhaleTint[] = ['star', 'heart', 'water', 'blush', 'gold']
  const points = [
    [2, -3], [5, -5], [9, -4], [14, -5], [19, -3], [22, 0], [1, 3], [21, 6],
    [4, -1], [7, -2], [12, -1], [17, 1], [23, 4], [0, 8], [19, 10],
  ] as const
  return points.flatMap((point, index) => {
    const x = point[0] + (seed + index) % 3 - 1
    const y = point[1] + ((seed * 2 + index) % 3) - 1
    const p = atOld(x, y)
    const tint = palette[(index + seed) % palette.length]!
    return stamp(CONFETTI_SPRITE, { '#': tint }, p.x, p.y)
  })
}

function sweat(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(SWEAT_SPRITE, { '#': 'water' }, p.x - 4, p.y)
}

function blush(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(BLUSH_SPRITE, { '#': 'blush' }, p.x, p.y)
}

function ball(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(BALL_SPRITE, { g: 'gold' }, p.x - 4, p.y - 4)
}

function box(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(BOX_SPRITE, { g: 'gold', s: 'soft' }, p.x, p.y)
}

function flipper(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(FLIPPER_SPRITE, { '#': 'ink' }, p.x, p.y)
}

function drop(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(DROP_SPRITE, { '#': 'water' }, p.x, p.y)
}

function jet(x: number, y: number): WhaleCell[] {
  const p = atOld(x, y)
  return stamp(JET_SPRITE, { '#': 'water' }, p.x, p.y)
}

function sonar(radius: number): WhaleCell[] {
  const cx = 12 * EFFECT_SCALE + EFFECT_SCALE / 2
  const cy = 9 * EFFECT_SCALE + EFFECT_SCALE / 2
  const reach = Math.ceil(radius) + 2
  const cells: WhaleCell[] = []
  for (let y = Math.floor(cy) - reach; y <= Math.floor(cy) + reach; y += 1) {
    for (let x = Math.floor(cx) - reach; x <= Math.floor(cx) + reach; x += 1) {
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      if (Math.abs(distance - radius) <= 1) cells.push({ x, y, tint: 'water' })
    }
  }
  return cells
}

/** Water droplets above the head; the high-res version of the old spray. */
const SPRAY_FRAMES: ReadonlyArray<ReadonlyArray<WhaleCell>> = [
  [...drop(10, 0), ...drop(12, 0), ...drop(15, 0), ...drop(18, 0)],
  [...drop(9, 0), ...drop(11, 0), ...drop(13, 0), ...drop(16, 0), ...drop(19, 0)],
]

/** A three-frame fountain above the blowhole. */
const SPOUT_FRAMES: ReadonlyArray<ReadonlyArray<WhaleCell>> = [
  [...jet(10, -1), ...drop(13, 0)],
  [...jet(10, -2), ...drop(9, -1), ...drop(13, -1), ...drop(14, 0)],
  [...jet(10, -3), ...drop(8, -2), ...drop(9, -1), ...drop(11, -2), ...drop(13, -2), ...drop(14, -1), ...drop(15, -2)],
]

/** The body frame of an action (the mask + any body-level tweaks). */
function bodyFor(state: WhaleAction, frame: number): WhaleCell[] {
  switch (state) {
    case 'blink':
    case 'wink':
      return withClosedEye()
    case 'peek':
      return frame === 0 ? withClosedEye(3) : shifted(0)
    case 'loaf':
      return withClosedEye(1)
    case 'sleep':
      return withClosedEye(1)
    case 'yawn':
      return withClosedEye()
    case 'spinHop':
      return shifted(frame === 0 ? 2 : 0)
    case 'flip':
      return shifted(frame === 0 ? 2 : 0)
    case 'dive':
      return shifted(frame === 0 ? 2 : 1)
    case 'tailFlip': {
      const dx = frame === 0 ? -TAIL_FLIP : frame === 1 ? TAIL_FLIP : 0
      return normalize(BASE.map(cell => (isTail(cell.x, cell.y) ? { x: cell.x + dx, y: cell.y } : { ...cell })))
    }
    case 'dance': {
      const dx = frame % 2 === 0 ? -TAIL_SWING : TAIL_SWING
      return normalize(BASE.map(cell => (isTail(cell.x, cell.y) ? { x: cell.x + dx, y: cell.y } : { ...cell })))
    }
    case 'groom':
      return shifted(frame === 0 ? 1 : 0)
    case 'balance':
      return shifted(frame === 0 ? 1 : 0)
    case 'worry':
      return shifted(0, 1)
    case 'shy':
      return shifted(0, frame === 0 ? 1 : 0)
    default:
      return shifted(0)
  }
}

/** The effect props of an action, keyed by its shape frame. */
function effectsFor(state: WhaleAction, frame: number): WhaleCell[] {
  switch (state) {
    case 'spout':
      return [...SPOUT_FRAMES[Math.min(frame, SPOUT_FRAMES.length - 1)]!]
    case 'spray':
      return [...SPRAY_FRAMES[frame % 2]!]
    case 'wave':
      return [...flipper(frame === 0 ? 22 : 23, 0), ...star(22, -2)]
    case 'happy':
    case 'pet':
      return frame === 0 ? hearts(18, -2) : [...hearts(17, -3), ...star(22, 1)]
    case 'heart':
      return frame === 0 ? [...hearts(17, -3), ...hearts(21, 1)] : [...hearts(19, -4), ...hearts(15, 0)]
    case 'note':
    case 'sing':
      return frame === 0 ? [...note(20, -3), ...note(14, -4)] : [...note(21, -2), ...star(17, -1)]
    case 'dance':
      return [
        ...note(18 + (frame % 2), -2 - frame),
        ...star(22 - frame, 1),
        ...(frame % 2 === 0 ? bubble(4, 5) : bubble(6, 3)),
      ]
    case 'cheer':
      return [...confetti(frame), ...star(22, -1)]
    case 'star':
      return [...star(19, -3), ...star(22, 1), ...star(15, -1)]
    case 'party':
      return confetti(frame + 2)
    case 'spinHop':
      return frame === 0 ? [...bubble(3, 15), ...bubble(6, 16)] : [...star(21, -2)]
    case 'flip':
      return frame === 0 ? [...bubble(2, 16), ...bubble(5, 16)] : [...star(20, 0)]
    case 'dive':
      return frame === 0 ? [...bubble(4, 10), ...bubble(7, 8), ...bubble(2, 6)] : [...bubble(3, 4)]
    case 'bubble':
      return [
        ...bubble(4, 10 - frame * 4),
        ...bubble(8, 7 - frame * 3),
        ...bubble(12, 5 - frame * 2),
      ]
    case 'sonar':
      return sonar(14 + frame * 8)
    case 'eatFish':
      return frame === 0
        ? fish(20, 10)
        : frame === 1
          ? fish(16, 11)
          : [...hearts(15, 3), ...bubble(13, 7)]
    case 'nightSip':
    case 'coffee':
      return [...cup(18, 12), ...(frame === 0 ? drop(20, 10) : [])]
    case 'donut':
      return frame === 0 ? donut(18, 12) : [...donut(17, 13), ...star(22, 10)]
    case 'yawn':
      return [...zzz(19, -3), ...(frame === 1 ? star(23, 1) : [])]
    case 'sleep':
      return zzz(18, -4 + frame)
    case 'peek':
      return frame === 1 ? [...star(21, -1), ...bubble(7, 2)] : []
    case 'wow':
      return [...star(21, -2), ...star(2, -1), ...(frame === 1 ? bubble(8, 1) : [])]
    case 'tilt':
      return star(22, -1)
    case 'stretch':
      return [...star(21, -3), ...(frame === 1 ? bubble(1, 2) : [])]
    case 'wink':
      return [...hearts(19, -1), ...star(22, 1)]
    case 'shy':
      return [...blush(frame === 0 ? 15 : 14, 10), ...hearts(20, -1)]
    case 'salute':
      return [...flipper(22, 0), ...star(23, -1)]
    case 'worry':
      return [...sweat(15, -2), ...(frame === 1 ? sweat(17, -1) : [])]
    case 'groom':
      return frame === 0 ? [...star(20, 13), ...bubble(18, 11)] : [...star(22, 1)]
    case 'balance': {
      const lift = frame === 0 ? 1 : 0
      return [...ball(12, -1 + lift), ...star(14, -2 + lift)]
    }
    case 'carry':
      return box(15, -1)
    case 'chase':
      return frame === 0 ? [...star(20, 6), ...star(22, 8)] : [...star(3, 7), ...star(1, 9)]
    case 'look':
      return frame === 0 ? bubble(4, 6) : bubble(5, 7)
    default:
      return []
  }
}

/** Motion an action requests (from its spec). */
function motionOf(state: WhaleAction): WhaleMotion | undefined {
  return ACTION_SPECS[state].motion
}

/** Which shape frame a tick selects; each action's period is fixed. */
function frameIndex(state: WhaleState, tick: number): number {
  if (state === 'idle' || state === 'warn' || state === 'over') return tick % 2 === 0 ? 0 : 1
  const frames = ACTION_SPECS[state].frames
  const index = ((Math.floor(tick) % frames) + frames) % frames
  return index
}

/**
 * The frame to paint for any state at an animation tick.
 * @param state - a budget state or an action.
 * @param tick - a frame counter; negative values wrap like positive ones.
 * @returns the cells, base tint and requested motion for that tick.
 */
export function frameFor(state: WhaleState, tick: number): WhaleFrame {
  const index = frameIndex(state, tick)
  if (state === 'warn' || state === 'over') {
    return { cells: shifted(0), tint: state === 'warn' ? 'warn' : 'danger' }
  }
  if (state === 'idle') {
    return { cells: shifted(index), tint: 'ink' }
  }
  if (state === 'swim') {
    const dx = index === 0 ? -TAIL_SWING : TAIL_SWING
    const cells = BASE.map(cell => (isTail(cell.x, cell.y) ? { x: cell.x + dx, y: cell.y } : { ...cell }))
    return { cells: normalize(cells), tint: 'ink' }
  }
  const body = bodyFor(state, index)
  const effects = clipEffects(effectsFor(state, index))
  const motion = motionOf(state)
  return {
    cells: [...body, ...effects],
    tint: 'ink',
    ...(motion === undefined ? {} : { motion }),
  }
}

/**
 * Map spend against a limit to the pet's budget state.
 *
 * Mirrors the budget module's thresholds exactly: warn at 80% (inclusive),
 * over at 100% (inclusive). The comparison is cross-multiplied so integer
 * cents land on the intended side of the boundary.
 *
 * @param spentCents - spend charged against the limit, in cents.
 * @param limitCents - the limit in cents; `<= 0` (or non-finite) means no
 *   limit is configured, which is always `idle`.
 * @returns `idle`, `warn` or `over` — actions are chosen by the dock.
 */
export function stateFor(spentCents: number, limitCents: number): BudgetState {
  if (!Number.isFinite(limitCents) || limitCents <= 0) return 'idle'
  if (!Number.isFinite(spentCents) || spentCents <= 0) return 'idle'
  if (spentCents >= limitCents) return 'over'
  if (spentCents * 5 >= limitCents * 4) return 'warn'
  return 'idle'
}
