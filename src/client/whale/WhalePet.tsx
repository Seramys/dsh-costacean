/**
 * One pixel whale, drawn from a frame.
 *
 * This is the single renderer for every whale surface — the input dock, the
 * home pond, the pet card's previews — so a skin, a budget tint or an action
 * looks identical wherever it appears. It is pure: the caller owns state,
 * timing and tick.
 *
 * The body is the 128×96 mask from `shape.ts`. Cells are grouped by tint and
 * horizontal runs are merged, so a full body is a handful of `<path>`s rather
 * than thousands of rects.
 */
import type { CSSProperties } from 'react'
import type { WhaleFrame, WhaleState, WhaleTint } from './frames.ts'
import { frameFor } from './frames.ts'
import { WHALE_SKIN_COLORS } from './settings.ts'
import type { WhaleSkin } from './settings.ts'
import { SHAPE_HEIGHT, SHAPE_WIDTH } from './shape.ts'
import styles from './WhalePet.module.css'

export interface WhalePetProps {
  /** The state to draw: a budget tint or an action. */
  state: WhaleState
  skin: WhaleSkin
  /** Frame index; the caller advances it while an action animates. */
  tick?: number
  /** Duration of the action in ms, for the whole-body CSS motion. */
  actionMs?: number
  /** Rendered width in CSS pixels; the height follows the 4:3 body. */
  size?: number
  /** Extra class on the `<svg>`. */
  className?: string | undefined
  /** Accessible name; omitted means decorative. */
  label?: string | undefined
  /** CSS animation for a resting body (the dock's breathing). */
  breathe?: boolean
}

/** The tint class for one painted cell group. */
function tintClass(tint: WhaleTint): string {
  return styles[tint]!
}

interface PathGroup {
  tint: WhaleTint
  d: string
}

/**
 * Group painted cells by tint and merge horizontal runs into one path per
 * tint. A 128×96 body has thousands of cells; one `<path>` per colour keeps
 * the DOM small while shape frames tick at 10 fps.
 */
export function framePathGroups(frame: WhaleFrame): PathGroup[] {
  const groups = new Map<WhaleTint, WhaleFrame['cells']>()
  for (const cell of frame.cells) {
    const tint = cell.tint ?? frame.tint
    const list = groups.get(tint)
    if (list === undefined) groups.set(tint, [cell])
    else list.push(cell)
  }

  const result: PathGroup[] = []
  for (const [tint, cells] of groups) {
    cells.sort((a, b) => a.y - b.y || a.x - b.x || (a.size ?? 1) - (b.size ?? 1))
    const commands: string[] = []
    let index = 0
    while (index < cells.length) {
      const cell = cells[index]!
      const size = cell.size ?? 1
      let runEnd = cell.x + size
      let next = index + 1
      while (next < cells.length) {
        const candidate = cells[next]!
        if (candidate.y !== cell.y || (candidate.size ?? 1) !== size || candidate.x !== runEnd) break
        runEnd += size
        next += 1
      }
      const length = runEnd - cell.x
      commands.push(`M${cell.x} ${cell.y}h${length}v${size}h-${length}z`)
      index = next
    }
    result.push({ tint, d: commands.join('') })
  }
  return result
}

/**
 * Draw one whale.
 * @param props - the state, skin, frame index and sizing.
 */
export function WhalePet({
  state, skin, tick = 0, actionMs, size = 48, className, label, breathe = false,
}: WhalePetProps) {
  const frame = frameFor(state, tick)
  const height = Math.round((size * SHAPE_HEIGHT) / SHAPE_WIDTH)
  const style = {
    width: size,
    height,
    '--whale-skin': WHALE_SKIN_COLORS[skin],
    ...(actionMs === undefined ? {} : { '--whale-action-ms': `${actionMs}ms` }),
  } as CSSProperties
  return (
    <svg
      className={[styles.svg, breathe ? styles.breathe : undefined, className].filter(Boolean).join(' ')}
      data-whale-pet="true"
      data-state={state}
      data-motion={frame.motion}
      style={style}
      viewBox={`0 0 ${SHAPE_WIDTH} ${SHAPE_HEIGHT}`}
      role={label === undefined ? 'presentation' : 'img'}
      {...(label === undefined ? { 'aria-hidden': 'true' } : { 'aria-label': label })}
      shapeRendering="geometricPrecision"
    >
      {framePathGroups(frame).map(group => (
        <path key={group.tint} d={group.d} className={tintClass(group.tint)} />
      ))}
    </svg>
  )
}
