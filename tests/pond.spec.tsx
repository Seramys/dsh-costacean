// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { PondLayer } from '../src/client/whale/PondLayer.tsx'
import { whalePrefs } from '../src/client/whale/settings.ts'
import { broadcastAction, PET_CARD_EVENT } from '../src/client/whale/actionBus.ts'

function mount(ui: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(ui) })
  return { container, unmount: () => { act(() => { root.unmount() }); container.remove() } }
}

/** The pond measures the composer card; give it a stable, tall viewport. */
function stubLayout(top = 600) {
  const original = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function () {
    const el = this as HTMLElement
    if (el.hasAttribute?.('data-composer-card') === true) {
      return { top, bottom: top + 120, height: 120, left: 100, right: 900, width: 800, x: 100, y: top, toJSON: () => ({}) }
    }
    // A pet button: its box is its 56×42 frame centred on the stored point.
    if (el.hasAttribute?.('data-pond-pet') === true) {
      const left = Number.parseFloat(el.style.left || '0')
      const topPx = Number.parseFloat(el.style.top || '0')
      return { top: topPx - 21, bottom: topPx + 21, height: 42, left: left - 28, right: left + 28, width: 56, x: left - 28, y: topPx - 21, toJSON: () => ({}) }
    }
    return { top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) }
  }
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 })
  return () => { Element.prototype.getBoundingClientRect = original }
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // Three pets for every test in this file.
  whalePrefs.pets = [
    { id: 'a', skin: 'ink', x: 0.2, y: 0.3 },
    { id: 'b', skin: 'coral', x: 0.5, y: 0.5 },
    { id: 'c', skin: 'mint', x: 0.8, y: 0.7 },
  ]
})

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('PondLayer', () => {
  it('renders one pet per stored pet', () => {
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    try {
      expect(view.container.querySelectorAll('[data-pond-pet]')).toHaveLength(3)
      expect(view.container.querySelector('[data-pond-pet="b"]')).not.toBeNull()
    } finally {
      restore()
      view.unmount()
    }
  })

  it('writes a dragged pet back into the preferences', async () => {
    vi.useFakeTimers()
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    try {
      const pet = view.container.querySelector('[data-pond-pet="a"]') as HTMLElement
      pet.setPointerCapture = () => {}
      pet.releasePointerCapture = () => {}
      await act(async () => {
        pet.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 240, pointerId: 1 }))
      })
      await act(async () => { await vi.advanceTimersByTimeAsync(400) })
      await act(async () => {
        pet.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 700, clientY: 400, pointerId: 1 }))
      })
      await act(async () => {
        pet.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 700, clientY: 400, pointerId: 1 }))
      })
      const moved = whalePrefs.pets.find(p => p.id === 'a')!
      expect(moved.x).toBeGreaterThan(0.5)
      expect(moved.y).toBeGreaterThan(0.4)
    } finally {
      restore()
      view.unmount()
    }
  })

  it('plays a broadcast action on every pet, or only the named one', async () => {
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    try {
      await act(async () => { broadcastAction('party', 'all') })
      const states = [...view.container.querySelectorAll('[data-pond-pet]')]
        .map(el => el.getAttribute('data-state'))
      expect(states).toEqual(['party', 'party', 'party'])
    } finally {
      restore()
      view.unmount()
    }
  })

  it('leaves the other pets still for a single-pet action', async () => {
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    try {
      await act(async () => { broadcastAction('heart', 'b') })
      const byId = (id: string) => view.container.querySelector(`[data-pond-pet="${id}"]`)?.getAttribute('data-state')
      expect(byId('a')).toBe('idle')
      expect(byId('b')).toBe('heart')
      expect(byId('c')).toBe('idle')
    } finally {
      restore()
      view.unmount()
    }
  })

  it('duplicates the hovered pet with Ctrl+C then Ctrl+V', async () => {
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    try {
      const pet = view.container.querySelector('[data-pond-pet="b"]') as HTMLElement
      await act(async () => {
        pet.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 240, pointerId: 1 }))
        pet.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 200, clientY: 240, pointerId: 1 }))
      })
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }))
      })
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true }))
      })
      expect(whalePrefs.pets).toHaveLength(4)
      expect(whalePrefs.pets[3]!.skin).toBe('coral')
    } finally {
      restore()
      view.unmount()
    }
  })

  it('never steals copy or paste from the composer', async () => {
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    const input = document.createElement('input')
    document.body.appendChild(input)
    try {
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }))
      })
      expect(whalePrefs.pets).toHaveLength(3)
    } finally {
      input.remove()
      restore()
      view.unmount()
    }
  })

  it('keeps every pet inside the conversation column, not behind the sidebar', async () => {
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    try {
      // The composer card starts at x=100, so no pet may sit further left.
      const boxes = [...view.container.querySelectorAll('[data-pond-pet]')].map(el => el.getBoundingClientRect())
      expect(boxes.every(box => box.left >= 100)).toBe(true)
    } finally {
      restore()
      view.unmount()
    }
  })

  it('runs a clip for its own length, not a fixed 60ms', async () => {
    vi.useFakeTimers()
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    try {
      const pet = view.container.querySelector('[data-pond-pet="a"]') as HTMLElement
      await act(async () => { broadcastAction('swim', 'a') })
      // Still playing well past 60ms; the clip is seconds long.
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      expect(pet.getAttribute('data-state')).toBe('swim')
      // And it retires on its own.
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(pet.getAttribute('data-state')).toBe('idle')
    } finally {
      restore()
      view.unmount()
    }
  })

  it('plays a clip on double click', async () => {
    const restore = stubLayout()
    const view = mount(<PondLayer />)
    try {
      const pet = view.container.querySelector('[data-pond-pet="a"]') as HTMLElement
      await act(async () => {
        pet.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      })
      expect(pet.getAttribute('data-state')).not.toBe('idle')
    } finally {
      restore()
      view.unmount()
    }
  })

  it('treats a quick tap as a request for the card, not a drag', async () => {
    vi.useFakeTimers()
    const restore = stubLayout()
    const asked = vi.fn()
    window.addEventListener(PET_CARD_EVENT, asked)
    const view = mount(<PondLayer />)
    try {
      const before = { ...whalePrefs.pets.find(p => p.id === 'a')! }
      const pet = view.container.querySelector('[data-pond-pet="a"]') as HTMLElement
      await act(async () => {
        pet.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 240, pointerId: 1 }))
      })
      await act(async () => { await vi.advanceTimersByTimeAsync(80) })
      await act(async () => {
        pet.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 200, clientY: 240, pointerId: 1 }))
      })
      const after = whalePrefs.pets.find(p => p.id === 'a')!
      expect(after.x).toBe(before.x)
      expect(after.y).toBe(before.y)
      expect(asked).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener(PET_CARD_EVENT, asked)
      restore()
      view.unmount()
    }
  })
})
