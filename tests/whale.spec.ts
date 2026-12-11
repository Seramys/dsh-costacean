import { describe, expect, it } from 'vitest'
import { EYE_CENTER, EYE_CLOSE_CELLS, SHAPE, SHAPE_HEIGHT, SHAPE_WIDTH } from '../src/client/whale/shape.ts'
import {
  ACTION_SPECS,
  AUTONOMOUS_ACTIONS,
  frameFor,
  stateFor,
  WHALE_ACTIONS,
  WHALE_STATES,
} from '../src/client/whale/frames.ts'

function componentSizes(cells: ReadonlyArray<{ x: number; y: number }>): number[] {
  const filled = new Set(cells.map(cell => `${cell.x},${cell.y}`))
  const seen = new Set<string>()
  const sizes: number[] = []
  for (const key of filled) {
    if (seen.has(key)) continue
    let size = 0
    const stack = [key]
    seen.add(key)
    while (stack.length > 0) {
      const current = stack.pop()!
      const [x, y] = current.split(',').map(Number) as [number, number]
      size += 1
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          if (dx === 0 && dy === 0) continue
          const next = `${x + dx},${y + dy}`
          if (filled.has(next) && !seen.has(next)) {
            seen.add(next)
            stack.push(next)
          }
        }
      }
    }
    sizes.push(size)
  }
  return sizes.sort((a, b) => b - a)
}

describe('SHAPE', () => {
  it('is a 96x128 mask of # and .', () => {
    expect(SHAPE).toHaveLength(SHAPE_HEIGHT)
    expect(SHAPE_HEIGHT).toBe(96)
    expect(SHAPE_WIDTH).toBe(128)
    for (const row of SHAPE) {
      expect(row).toHaveLength(SHAPE_WIDTH)
      expect(/^[#.]+$/.test(row)).toBe(true)
    }
  })

  it('keeps the eye ring, pupil, belly cutout and tail detail', () => {
    const cells = SHAPE.flatMap((row, y) =>
      [...row].flatMap((cell, x) => (cell === '#' ? [{ x, y }] : [])),
    )
    const filled = new Set(cells.map(cell => `${cell.x},${cell.y}`))

    // The high-resolution mask fills about half the grid, not the old 38%.
    expect(cells.length).toBe(6153)

    // The eight-cell eye ring is a white hole; the pupil/body is filled.
    for (const [x, y] of EYE_CLOSE_CELLS) expect(filled.has(`${x},${y}`)).toBe(false)
    expect(filled.has(`${EYE_CENTER.x},${EYE_CENTER.y}`)).toBe(false)
    expect(EYE_CLOSE_CELLS.length).toBe(8)

    // The white belly cutout and the upper-right tail are both present.
    expect(SHAPE[59]![35]).toBe('.')
    let tailFilled = 0
    for (let y = 0; y <= 32; y += 1) {
      for (let x = 90; x < SHAPE_WIDTH; x += 1) {
        if (SHAPE[y]![x] === '#') tailFilled += 1
      }
    }
    expect(tailFilled).toBeGreaterThan(100)

    // The body is one connected mask; the old 24×18 version had two masses.
    expect(componentSizes(cells)).toHaveLength(1)
  })
})

describe('frameFor', () => {
  it('returns a stable frame for each state', () => {
    for (const s of WHALE_STATES) {
      const f = frameFor(s, 0)
      expect(f.cells.length).toBeGreaterThan(1_000)
      expect(['ink', 'warn', 'danger']).toContain(f.tint)
    }
  })
  it('animates idle over two frames', () => {
    expect(frameFor('idle', 0).cells).not.toEqual(frameFor('idle', 1).cells)
    expect(frameFor('idle', 2).cells).toEqual(frameFor('idle', 0).cells)
  })
  it('tints warn and over', () => {
    expect(frameFor('warn', 0).tint).toBe('warn')
    expect(frameFor('over', 0).tint).toBe('danger')
  })
  it('covers the reference whale vocabulary plus this plugin’s exclusives', () => {
    const states = new Set<string>(WHALE_STATES)
    // Reference Prism vocabulary.
    for (const name of [
      'spout', 'wave', 'happy', 'peek', 'loaf', 'sleep', 'wow', 'tilt', 'heart',
      'note', 'cheer', 'groom', 'balance', 'worry', 'salute', 'carry', 'chase',
      'eatFish', 'nightSip', 'coffee', 'donut', 'yawn', 'pet',
    ]) {
      expect(states.has(name), name).toBe(true)
    }
    // Exclusive to this plugin.
    for (const name of [
      'dance', 'spinHop', 'flip', 'dive', 'bubble', 'sonar', 'star', 'party',
      'tailFlip', 'shy', 'look', 'sing', 'stretch', 'wink',
    ]) {
      expect(states.has(name), name).toBe(true)
    }
    expect(WHALE_STATES.length).toBeGreaterThan(30)
  })

  it('gives every action a positive spec and keeps the ring led by a visible swim', () => {
    for (const action of WHALE_ACTIONS) {
      const spec = ACTION_SPECS[action]
      expect(spec.ms, action).toBeGreaterThan(0)
      expect(spec.frames, action).toBeGreaterThanOrEqual(1)
    }
    expect(AUTONOMOUS_ACTIONS[0]).toBe('swim')
    expect(new Set(AUTONOMOUS_ACTIONS).size).toBeGreaterThan(20)
  })

  it('paints high-resolution coloured props', () => {
    const heart = frameFor('heart', 0).cells.filter(cell => cell.tint === 'heart')
    expect(heart.length).toBeGreaterThan(50)
    expect(heart.every(cell => cell.size === undefined)).toBe(true)
    expect(frameFor('note', 0).cells.some(cell => cell.tint === 'note')).toBe(true)
    expect(frameFor('spout', 0).cells.some(cell => cell.tint === 'water')).toBe(true)
    expect(frameFor('star', 0).cells.some(cell => cell.tint === 'star')).toBe(true)
    expect(frameFor('party', 0).cells.some(cell => cell.tint === 'heart')).toBe(true)
  })
  it('closes the eight-cell eye ring for blink', () => {
    const idle = new Set(frameFor('idle', 0).cells.map(cell => `${cell.x},${cell.y}`))
    const blink = new Set(frameFor('blink', 0).cells.map(cell => `${cell.x},${cell.y}`))
    for (const [x, y] of EYE_CLOSE_CELLS) {
      expect(idle.has(`${x},${y}`)).toBe(false)
      expect(blink.has(`${x},${y}`)).toBe(true)
    }
    expect(blink).not.toEqual(idle)
  })
  it('moves the tail over two swim frames', () => {
    expect(frameFor('swim', 0).cells).not.toEqual(frameFor('swim', 1).cells)
    expect(frameFor('swim', 2).cells).toEqual(frameFor('swim', 0).cells)
  })
  it('keeps the base mask connected and the tail swing free of specks', () => {
    expect(componentSizes(frameFor('idle', 0).cells)).toHaveLength(1)
    for (const tick of [0, 1]) {
      const sizes = componentSizes(frameFor('swim', tick).cells)
      expect(sizes.length, `swim frame ${tick}`).toBeLessThanOrEqual(2)
      expect(sizes[0], `swim frame ${tick}`).toBeGreaterThan(5_000)
      if (sizes[1] !== undefined) {
        // The tail may separate at the seam, but it must stay a real mass.
        expect(sizes[1], `swim frame ${tick}`).toBeGreaterThan(100)
      }
    }
  })
  it('sprays water above the head', () => {
    const idle = new Set(frameFor('idle', 0).cells.map(c => `${c.x},${c.y}`))
    for (const tick of [0, 1]) {
      const added = frameFor('spray', tick).cells.filter(c => !idle.has(`${c.x},${c.y}`))
      expect(added.length).toBeGreaterThanOrEqual(3)
      expect(added.every(c => c.tint === 'water')).toBe(true)
      expect(added.every(c => c.y <= 8)).toBe(true)
    }
  })
  it('keeps warn and over the same shape as idle', () => {
    expect(frameFor('warn', 0).cells).toEqual(frameFor('idle', 0).cells)
    expect(frameFor('over', 0).cells).toEqual(frameFor('idle', 0).cells)
  })
  it('wraps ticks in both directions', () => {
    expect(frameFor('idle', 4).cells).toEqual(frameFor('idle', 0).cells)
    expect(frameFor('idle', -1).cells).toEqual(frameFor('idle', 1).cells)
  })
  it('hands out copies so a caller cannot corrupt the frame', () => {
    const first = frameFor('idle', 0)
    first.cells[0]!.x = 99
    expect(frameFor('idle', 0).cells[0]!.x).not.toBe(99)
  })
})

describe('stateFor', () => {
  it('is idle without a limit', () => {
    expect(stateFor(100, 0)).toBe('idle')
  })
  it('warns at 80 percent and is over at 100', () => {
    expect(stateFor(800, 1000)).toBe('warn')
    expect(stateFor(1000, 1000)).toBe('over')
  })
  it('is idle below 80 percent', () => {
    expect(stateFor(799, 1000)).toBe('idle')
    expect(stateFor(0, 1000)).toBe('idle')
  })
  it('is over beyond the limit', () => {
    expect(stateFor(1001, 1000)).toBe('over')
  })
  it('treats a non-positive or non-finite limit as unbounded', () => {
    expect(stateFor(9999, -1)).toBe('idle')
    expect(stateFor(9999, Number.NaN)).toBe('idle')
  })
  it('ignores negative spend', () => {
    expect(stateFor(-50, 1000)).toBe('idle')
  })
})
