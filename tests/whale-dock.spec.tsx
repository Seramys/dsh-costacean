// @vitest-environment jsdom
import { act } from 'react'
import type { ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import type { Summary } from '../src/rollup.ts'
import { WhaleDock } from '../src/client/whale/WhaleDock.tsx'
import { SHAPE_HEIGHT, SHAPE_WIDTH } from '../src/client/whale/shape.ts'
import { selectPetSkin, setWhaleAuto, setWhaleEnabled, setWhaleMotion, setWhaleSkin, subscribeWhalePrefs, whalePrefs } from '../src/client/whale/settings.ts'
import { setLocale } from '../src/client/locale.ts'
import { setDisplayRate } from '../src/client/prefs.ts'

function summary(overrides: Partial<Summary> = {}): Summary {
  return {
    totalCents: 0,
    currency: 'USD',
    byWorkspace: [],
    byPreset: [],
    byModel: [],
    byTool: [],
    bySource: [],
    byDay: [],
    unpriced: 0,
    estimated: false,
    ...overrides,
  }
}

/** Fetch stub: day and month windows answer with the given totals. */
function stubFetch(
  dayCents: number,
  monthCents: number,
  budgets: readonly unknown[] = [],
  /** Per-window workspace buckets; the day and month summaries differ. */
  workspaces: { day?: Array<{ key: string; cents: number; tokens: number }>; month?: typeof workspaces['day'] } = {},
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (url: string) => {
    const path = String(url)
    const body = path.includes('/budgets')
      ? budgets
      : path.includes('period=day')
        ? summary({
            totalCents: dayCents,
            byDay: [{ key: '2026-12-09', cents: dayCents, tokens: 1_200 }],
            byWorkspace: workspaces.day ?? [],
          })
        : summary({
            totalCents: monthCents,
            byDay: [{ key: '2026-12-09', cents: monthCents, tokens: 9_000 }],
            byWorkspace: workspaces.month ?? [],
          })
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function mount(ui: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(ui) })
  return {
    container,
    async flush() {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    },
    unmount() {
      act(() => { root.unmount() })
      container.remove()
    },
  }
}

/** Resolve the pending visibilitychange handlers after changing the state. */
async function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  // Let the visibility-triggered fetch settle (fake or real timers alike).
  await act(async () => {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
    else await new Promise(resolve => setTimeout(resolve, 0))
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  whalePrefs.enabled = true
  setWhaleMotion('full')
  setWhaleSkin('ink')
  setWhaleAuto(true)
  // The card's add/remove tests mutate the list; every test starts from one
  // default pet.
  whalePrefs.pets = [{ id: 'pet-default', skin: 'ink', x: 0.92, y: 0.5 }]
  setLocale('zh')
  setDisplayRate(undefined)
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  // jsdom has no matchMedia; the dock must treat its absence as "motion allowed".
  vi.stubGlobal('matchMedia', undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  setWhaleMotion('full')
  setWhaleAuto(true)
  whalePrefs.pets = [{ id: 'pet-default', skin: 'ink', x: 0.92, y: 0.5 }]
  setLocale('zh')
  setDisplayRate(undefined)
  document.body.replaceChildren()
})

describe('WhaleDock pet card', () => {
  it('recolours only the selected pet', async () => {
    stubFetch(7, 100)
    whalePrefs.pets = [
      { id: 'a', skin: 'ink', x: 0.3, y: 0.3 },
      { id: 'b', skin: 'ink', x: 0.5, y: 0.5 },
    ]
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const card = document.querySelector('[data-dsh-costacean-pet-card]')!
    await act(async () => { (card.querySelector('[data-pet-preview="b"]') as HTMLElement).click() })
    await act(async () => { (card.querySelector('[data-dsh-costacean-skin="coral"]') as HTMLButtonElement).click() })
    expect(whalePrefs.pets[0]!.skin).toBe('ink')
    expect(whalePrefs.pets[1]!.skin).toBe('coral')
    view.unmount()
  })

  it('offers all-pets and selected-pet action scopes', async () => {
    stubFetch(7, 100)
    whalePrefs.pets = [
      { id: 'a', skin: 'ink', x: 0.3, y: 0.3 },
      { id: 'b', skin: 'ink', x: 0.5, y: 0.5 },
    ]
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const card = document.querySelector('[data-dsh-costacean-pet-card]')!
    const scope = card.querySelector('[data-action-scope]') as HTMLButtonElement
    expect(scope).not.toBeNull()
    expect(whalePrefs.actionScope).toBe('all')
    await act(async () => { scope.click() })
    expect(whalePrefs.actionScope).toBe('selected')
    view.unmount()
  })

  it('shows one preview per pet, adds with +, and removes with x', async () => {
    stubFetch(7, 100)
    whalePrefs.pets = [
      { id: 'a', skin: 'ink', x: 0.3, y: 0.3 },
      { id: 'b', skin: 'coral', x: 0.5, y: 0.5 },
      { id: 'c', skin: 'mint', x: 0.7, y: 0.7 },
    ]
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const card = document.querySelector('[data-dsh-costacean-pet-card]')!
    expect(card.querySelectorAll('[data-pet-preview]')).toHaveLength(3)

    await act(async () => { (card.querySelector('[data-pet-add]') as HTMLButtonElement).click() })
    expect(card.querySelectorAll('[data-pet-preview]')).toHaveLength(4)

    const remove = card.querySelector('[data-pet-remove]') as HTMLButtonElement
    await act(async () => { remove.click() })
    expect(card.querySelectorAll('[data-pet-preview]')).toHaveLength(3)
    view.unmount()
  })

  it('leaves the pet to the pond on the home page', async () => {
    stubFetch(7, 100)
    document.body.setAttribute('data-dsh-costacean-hero', 'true')
    try {
      const view = mount(<WhaleDock />)
      await view.flush()
      const dock = view.container.querySelector('[data-dsh-costacean-whale="dock"]')
      expect(dock).not.toBeNull()
      // The dock stays mounted for the card and the bubble, but the pet that
      // sits on the composer is gone: the pond owns it on the home.
      expect(dock?.querySelector('[data-whale-pet]')).toBeNull()
      view.unmount()
    } finally {
      document.body.removeAttribute('data-dsh-costacean-hero')
    }
  })

  it('opens the pet card on click and closes on Escape', async () => {
    stubFetch(7, 100)
    const view = mount(<WhaleDock onOpenPanel={() => {}} />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    expect(document.querySelector('[data-dsh-costacean-pet-card]')).not.toBeNull()
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(document.querySelector('[data-dsh-costacean-pet-card]')).toBeNull()
    view.unmount()
  })

  it('shows today and month figures and six skin swatches', async () => {
    stubFetch(7, 100)
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const card = document.querySelector('[data-dsh-costacean-pet-card]')!
    expect(card.textContent).toContain('$0.07')
    expect(card.textContent).toContain('$1.00')
    expect(card.querySelectorAll('[data-dsh-costacean-skin]')).toHaveLength(6)
    view.unmount()
  })

  it('calls onOpenPanel from the footer button', async () => {
    stubFetch(7, 100)
    const open = vi.fn()
    const view = mount(<WhaleDock onOpenPanel={open} />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    await act(async () => {
      document.querySelector('[data-dsh-costacean-open-panel]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(open).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('plays a chip in the card preview, not only in the dock behind it', async () => {
    stubFetch(7, 100)
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const card = () => document.querySelector('[data-dsh-costacean-pet-card]')!
    expect(card().getAttribute('data-preview-state')).toBe('idle')
    await act(async () => {
      (document.querySelector('[data-dsh-costacean-action="party"]') as HTMLButtonElement).click()
    })
    expect(card().getAttribute('data-preview-state')).toBe('party')
    view.unmount()
  })

  it('paints the card preview and the dock with the same skin colour', async () => {
    stubFetch(7, 100)
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const dockStyle = view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('style') ?? ''
    const cardStyle = document.querySelector('[data-dsh-costacean-pet-card] svg')?.getAttribute('style') ?? ''
    expect(dockStyle).toContain('#17181c')
    expect(cardStyle).toContain('#17181c')
    view.unmount()
  })

  it('renders auto-play as a switch, not a native checkbox', async () => {
    stubFetch(7, 100)
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const card = document.querySelector('[data-dsh-costacean-pet-card]')!
    expect(card.querySelector('input[type="checkbox"]')).toBeNull()
    const toggle = card.querySelector('[role="switch"]')!
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await act(async () => { (toggle as HTMLButtonElement).click() })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(whalePrefs.auto).toBe(false)
    view.unmount()
  })

  it('returns focus to the pet button when the card closes', async () => {
    stubFetch(7, 100)
    const view = mount(<WhaleDock />)
    await view.flush()
    const pet = view.container.querySelector('button[aria-label]') as HTMLButtonElement
    await act(async () => { pet.click() })
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(document.activeElement).toBe(pet)
    view.unmount()
  })

  it('labels the close button as closing the card', async () => {
    stubFetch(7, 100)
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const close = document.querySelector('[data-dsh-costacean-pet-card] button[aria-label]')!
    expect(close.getAttribute('aria-label')).toBe('关闭鲸鱼卡片')
    view.unmount()
  })

  it('stays above and scrolls when the card is taller than the room but the top is usable', async () => {
    stubFetch(7, 100)
    const rect = (top: number, bottom: number, height: number) => ({
      top, bottom, height, left: 0, right: 320, width: 320, x: 0, y: top, toJSON: () => ({}),
    })
    const original = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      return this.hasAttribute('data-dsh-costacean-pet-card') ? rect(0, 450, 450) : rect(430, 460, 30)
    }
    try {
      const view = mount(<WhaleDock />)
      await view.flush()
      await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
      const card = document.querySelector('[data-dsh-costacean-pet-card]')
      expect(card?.getAttribute('data-placement')).toBe('above')
      // Capped to the room above the pet so the composer is never covered.
      expect((card as HTMLElement).style.maxHeight).toBe('418px')
      view.unmount()
    } finally {
      Element.prototype.getBoundingClientRect = original
    }
  })

  it('centres itself when neither side of the composer has room', async () => {
    stubFetch(7, 100)
    const rect = (top: number, bottom: number, height: number) => ({
      top, bottom, height, left: 0, right: 320, width: 320, x: 0, y: top, toJSON: () => ({}),
    })
    const original = Element.prototype.getBoundingClientRect
    // A 460px-tall window with the composer in the middle: ~180px above and
    // ~180px below, neither enough for the card's fixed parts.
    Element.prototype.getBoundingClientRect = function () {
      return this.hasAttribute('data-dsh-costacean-pet-card') ? rect(0, 300, 300) : rect(200, 240, 40)
    }
    const originalHeight = window.innerHeight
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 460 })
    try {
      const view = mount(<WhaleDock />)
      await view.flush()
      await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
      const card = document.querySelector('[data-dsh-costacean-pet-card]')
      expect(card?.getAttribute('data-placement')).toBe('center')
      view.unmount()
    } finally {
      Element.prototype.getBoundingClientRect = original
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight })
    }
  })

  it('flips below the pet when there is no room above', async () => {
    stubFetch(7, 100)
    // jsdom reports a zero-height layout; make the dock sit near the top so
    // the card must open downwards instead of clipping off-screen.
    const rect = (top: number, bottom: number, height: number) => ({
      top, bottom, height, left: 0, right: 320, width: 320, x: 0, y: top, toJSON: () => ({}),
    })
    const original = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      return this.hasAttribute('data-dsh-costacean-pet-card')
        ? rect(0, 300, 300)
        : rect(10, 40, 30)
    }
    try {
      const view = mount(<WhaleDock />)
      await view.flush()
      await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
      const card = document.querySelector('[data-dsh-costacean-pet-card]')
      expect(card?.getAttribute('data-placement')).toBe('below')
      view.unmount()
    } finally {
      Element.prototype.getBoundingClientRect = original
    }
  })

  it('plays an action when its chip is clicked', async () => {
    stubFetch(7, 100)
    const view = mount(<WhaleDock />)
    await view.flush()
    await act(async () => { (view.container.querySelector('button[aria-label]') as HTMLButtonElement).click() })
    const chip = document.querySelector('[data-dsh-costacean-action="heart"]') as HTMLButtonElement
    await act(async () => { chip.click() })
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state')).toBe('heart')
    view.unmount()
  })
})

describe('WhaleDock skin', () => {
  it('applies the stored skin and repaints on a change', async () => {
    stubFetch(0, 0)
    const view = mount(<WhaleDock />)
    await view.flush()
    const dock = () => view.container.querySelector('[data-dsh-costacean-whale="dock"]')
    expect(dock()?.getAttribute('data-skin')).toBe('ink')
    // Every skin, `ink` included, writes an explicit colour: the dock sits on
    // the accent-tinted composer, so an implicit ink would paint it blue.
    expect(dock()?.getAttribute('style')).toContain('#17181c')

    // The pet's colour lives on the pond pet now; the dock paints the first one.
    await act(async () => { selectPetSkin('pet-default', 'coral') })
    expect(dock()?.getAttribute('data-skin')).toBe('coral')
    expect(dock()?.getAttribute('style')).toContain('#d9645a')
    expect(whalePrefs.pets[0]!.skin).toBe('coral')
    view.unmount()
  })

  it('keeps the budget tint over the skin', async () => {
    stubFetch(0, 0)
    setWhaleSkin('mint')
    const view = mount(<WhaleDock sessionCents={1000} limitCents={1000} />)
    await view.flush()
    const dock = view.container.querySelector('[data-dsh-costacean-whale="dock"]')
    expect(dock?.getAttribute('data-state')).toBe('over')
    // The body paints with the budget state's tint class, not the skin's ink
    // class; the stylesheet's `.warn`/`.danger` rules come after `.ink`, so the
    // skin variable cannot win the cascade.
    const overTint = view.container.querySelector('path')?.getAttribute('class')
    expect(overTint).toBeTruthy()
    view.unmount()

    const idle = mount(<WhaleDock />)
    await idle.flush()
    expect(idle.container.querySelector('path')?.getAttribute('class')).not.toBe(overTint)
    idle.unmount()
  })
})

describe('WhaleDock', () => {
  it('renders a 128x96 svg with one path per tint from the mask', async () => {
    stubFetch(0, 0)
    const view = mount(<WhaleDock />)
    await view.flush()

    const dock = view.container.querySelector('[data-dsh-costacean-whale="dock"]')
    expect(dock).not.toBeNull()
    const svg = view.container.querySelector('svg')
    expect(svg?.getAttribute('viewBox')).toBe(`0 0 ${SHAPE_WIDTH} ${SHAPE_HEIGHT}`)
    // The idle frame is one ink path; runs are merged into one `d` string.
    const paths = [...view.container.querySelectorAll('path')]
    expect(paths.length).toBe(1)
    expect(paths[0]!.getAttribute('d')!.length).toBeGreaterThan(1_000)
    view.unmount()
  })

  it('starts no animation frame while idle', async () => {
    stubFetch(0, 0)
    const raf = vi.fn(() => 0)
    vi.stubGlobal('requestAnimationFrame', raf)
    const view = mount(<WhaleDock />)
    await view.flush()
    expect(raf).not.toHaveBeenCalled()
    view.unmount()
  })

  it('animates a swim reaction and then goes still again', async () => {
    vi.useFakeTimers()
    stubFetch(0, 0)
    const raf = vi.fn(() => 0)
    vi.stubGlobal('requestAnimationFrame', raf)
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    // Idle is static: the CSS keyframe carries the breathing, not rAF.
    expect(raf).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(7_000) })
    expect(view.container.querySelector('[data-state="swim"]')).not.toBeNull()
    expect(raf).toHaveBeenCalled()

    // The reaction retires and the loop stops with it.
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
    expect(view.container.querySelector('[data-state="idle"]')).not.toBeNull()
    const callsAtRest = raf.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(raf.mock.calls.length).toBe(callsAtRest)
    view.unmount()
  })

  it('stays still (0 fps) while warn or over', async () => {
    stubFetch(0, 0)
    const raf = vi.fn(() => 0)
    vi.stubGlobal('requestAnimationFrame', raf)
    const view = mount(<WhaleDock sessionCents={900} limitCents={1000} />)
    await view.flush()
    expect(raf).not.toHaveBeenCalled()
    expect(view.container.querySelector('[data-state="warn"]')).not.toBeNull()
    view.unmount()
  })

  it('reads the global day budget rule and tints warn then danger', async () => {
    // The seat passes no props in production; the limit must come from the
    // rule set, or warn/over could never appear on a real host.
    stubFetch(900, 900, [{ scope: 'global', period: 'day', amountCents: 1000 }])
    const warn = mount(<WhaleDock />)
    await warn.flush()
    expect(warn.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('warn')
    warn.unmount()

    stubFetch(1000, 1000, [{ scope: 'global', period: 'day', amountCents: 1000 }])
    const over = mount(<WhaleDock />)
    await over.flush()
    expect(over.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('over')
    over.unmount()
  })

  it('grades a workspace rule against that workspace bucket, not the global total', async () => {
    // Global spend is 900 (warn against 1000) but this workspace only spent
    // 100. A workspace rule must read its own bucket — the same counter
    // budget.ts grades — or the pet would contradict the panel's budget bar.
    stubFetch(
      900,
      900,
      [{ scope: 'workspace', period: 'day', target: '/repo', amountCents: 1000 }],
      { day: [{ key: '/repo', cents: 100, tokens: 200 }] },
    )
    const view = mount(<WhaleDock cwd="/repo" />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('idle')
    view.unmount()
  })

  it('turns warn from the workspace bucket when that bucket reaches 80%', async () => {
    stubFetch(
      900,
      900,
      [{ scope: 'workspace', period: 'day', target: '/repo', amountCents: 1000 }],
      { day: [{ key: '/repo', cents: 850, tokens: 200 }] },
    )
    const view = mount(<WhaleDock cwd="/repo" />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('warn')
    view.unmount()
  })

  it('prefers a workspace rule over a global one, as budget.ts does', async () => {
    // Global day 5,000/10,000 is idle; the workspace 900/1,000 is warn.
    stubFetch(
      5_000,
      5_000,
      [
        { scope: 'global', period: 'day', amountCents: 10_000 },
        { scope: 'workspace', period: 'day', target: '/repo', amountCents: 1_000 },
      ],
      { day: [{ key: '/repo', cents: 900, tokens: 200 }] },
    )
    const view = mount(<WhaleDock cwd="/repo" />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('warn')
    view.unmount()
  })

  it('grades a month-scoped workspace rule against the month bucket', async () => {
    stubFetch(
      900,
      900,
      [{ scope: 'workspace', period: 'month', target: '/repo', amountCents: 1000 }],
      { month: [{ key: '/repo', cents: 950, tokens: 2_000 }] },
    )
    const view = mount(<WhaleDock cwd="/repo" />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('warn')
    view.unmount()
  })

  it('prefers the day counter over the month counter within one scope', async () => {
    // Month 100/1,000 is idle; day 900/1,000 is warn.
    stubFetch(
      900,
      100,
      [
        { scope: 'global', period: 'month', amountCents: 1_000 },
        { scope: 'global', period: 'day', amountCents: 1_000 },
      ],
    )
    const view = mount(<WhaleDock />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('warn')
    view.unmount()
  })

  it('retries the budget read after a failed fetch', async () => {
    vi.useFakeTimers()
    let budgetCalls = 0
    const fetchMock = vi.fn(async (url: string) => {
      const path = String(url)
      if (path.includes('/budgets')) {
        budgetCalls += 1
        if (budgetCalls === 1) throw new TypeError('offline')
        return new Response(JSON.stringify([{ scope: 'global', period: 'day', amountCents: 1000 }]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      const body = summary({ totalCents: 900, byDay: [{ key: '2026-12-09', cents: 900, tokens: 1 }] })
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    // The first budget read failed: the pet has no limit yet.
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('idle')

    // The next interval tick retries and picks the rule up.
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(budgetCalls).toBe(2)
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('warn')
    view.unmount()
  })

  it('lets the limitCents prop override the fetched rule', async () => {
    // A 10,000 limit would be idle; the prop's 1,000 must win.
    stubFetch(900, 900, [{ scope: 'global', period: 'day', amountCents: 10_000 }])
    const view = mount(<WhaleDock limitCents={1000} />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')?.getAttribute('data-state'))
      .toBe('warn')
    view.unmount()
  })

  it('recolours to danger at the limit without changing the shape', async () => {
    stubFetch(0, 0)
    const view = mount(<WhaleDock sessionCents={1000} limitCents={1000} />)
    await view.flush()
    const over = view.container.querySelector('[data-dsh-costacean-whale="dock"]')
    expect(over?.getAttribute('data-state')).toBe('over')
    expect(over?.getAttribute('data-level')).toBe('over')
    expect(view.container.querySelectorAll('path').length).toBe(1)
    view.unmount()
  })

  it('shows the three bubble figures on hover', async () => {
    stubFetch(123, 456)
    const view = mount(<WhaleDock sessionCents={78} />)
    await view.flush()

    expect(view.container.querySelector('[role="tooltip"]')).toBeNull()
    const button = view.container.querySelector('button')!
    await act(async () => {
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })

    const bubble = view.container.querySelector('[role="tooltip"]')
    expect(bubble).not.toBeNull()
    expect(bubble?.textContent).toContain('本会话')
    expect(bubble?.textContent).toContain('$0.78')
    expect(bubble?.textContent).toContain('今日')
    expect(bubble?.textContent).toContain('$1.23')
    expect(bubble?.textContent).toContain('本月')
    expect(bubble?.textContent).toContain('$4.56')
    view.unmount()
  })

  it('translates the bubble and keeps the ledger currency as the primary figure', async () => {
    stubFetch(123, 456)
    setLocale('en')
    // A display rate no longer rewrites the amount: USD is the fact, the CNY
    // figure is a labelled estimate on the panel, not in this bubble.
    setDisplayRate(7.1)
    const view = mount(<WhaleDock sessionCents={78} />)
    await view.flush()
    await act(async () => {
      view.container.querySelector('button')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })

    const bubble = view.container.querySelector('[role="tooltip"]')
    expect(bubble?.textContent).toContain('This session')
    expect(bubble?.textContent).toContain('$0.78')
    expect(bubble?.textContent).toContain('Today')
    expect(bubble?.textContent).toContain('This month')
    expect(bubble?.textContent).not.toContain('本会话')
    view.unmount()
  })

  it('says the session figure is unavailable when the host has no session cut', async () => {
    stubFetch(10, 20)
    const view = mount(<WhaleDock />)
    await view.flush()
    const button = view.container.querySelector('button')!
    await act(async () => {
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    expect(view.container.querySelector('[data-dsh-costacean-whale-session]')?.textContent)
      .toBe('需要会话上下文')
    view.unmount()
  })

  it('opens the pet card on click, and its footer dispatches the legacy event without onOpenPanel', async () => {
    stubFetch(0, 0)
    const view = mount(<WhaleDock />)
    await view.flush()

    const opened = vi.fn()
    window.addEventListener('dsh-costacean:open', opened)
    await act(async () => {
      view.container.querySelector('button[aria-label]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    // The click itself is a glance, not navigation: no event yet.
    expect(opened).not.toHaveBeenCalled()
    expect(document.querySelector('[data-dsh-costacean-pet-card]')).not.toBeNull()

    await act(async () => {
      document.querySelector('[data-dsh-costacean-open-panel]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(opened).toHaveBeenCalledTimes(1)
    window.removeEventListener('dsh-costacean:open', opened)
    view.unmount()
  })

  it('polls the day window every 30 seconds', async () => {
    vi.useFakeTimers()
    const fetchMock = stubFetch(5, 50)
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    const dayCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('period=day')).length
    expect(dayCalls()).toBe(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(dayCalls()).toBe(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(dayCalls()).toBe(3)

    view.unmount()
  })

  it('pauses the poll while the page is hidden and resumes when visible', async () => {
    vi.useFakeTimers()
    const fetchMock = stubFetch(5, 50)
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    const dayCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('period=day')).length
    expect(dayCalls()).toBe(1)

    await setVisibility('hidden')
    const hiddenAt = fetchMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(90_000) })
    expect(fetchMock.mock.calls.length).toBe(hiddenAt)

    await setVisibility('visible')
    // Re-arming fetches immediately, then resumes the interval.
    expect(dayCalls()).toBe(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(dayCalls()).toBe(3)

    view.unmount()
  })

  it('clears its timers on unmount', async () => {
    vi.useFakeTimers()
    const fetchMock = stubFetch(5, 50)
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const before = fetchMock.mock.calls.length

    view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(fetchMock.mock.calls.length).toBe(before)
  })

  it('keeps the last figure when a poll fails', async () => {
    let calls = 0
    const fetchMock = vi.fn(async (url: string) => {
      calls += 1
      if (calls > 2) throw new Error('offline')
      const body = url.includes('period=day') ? summary({ totalCents: 250 }) : summary({ totalCents: 500 })
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers()
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })

    const button = view.container.querySelector('button')!
    await act(async () => {
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    expect(view.container.querySelector('[data-dsh-costacean-whale-day]')?.textContent).toBe('$2.50')
    view.unmount()
  })

  it('renders nothing when the whale is switched off', async () => {
    stubFetch(0, 0)
    whalePrefs.enabled = false
    const view = mount(<WhaleDock />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')).toBeNull()
    view.unmount()
  })

  it('appears and disappears when the preference flips while mounted', async () => {
    stubFetch(0, 0)
    const view = mount(<WhaleDock />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')).not.toBeNull()

    await act(async () => { setWhaleEnabled(false) })
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')).toBeNull()

    await act(async () => { setWhaleEnabled(true) })
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-whale="dock"]')).not.toBeNull()
    view.unmount()
  })

  it('keeps only the CSS breathing at the subtle motion level', async () => {
    vi.useFakeTimers()
    stubFetch(0, 0)
    setWhaleMotion('subtle')
    const raf = vi.fn(() => 0)
    vi.stubGlobal('requestAnimationFrame', raf)
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    // The alternating blink/swim reaction never starts.
    await act(async () => { await vi.advanceTimersByTimeAsync(7_000) })
    expect(view.container.querySelector('[data-state="swim"]')).toBeNull()
    expect(view.container.querySelector('[data-state="idle"]')).not.toBeNull()
    expect(raf).not.toHaveBeenCalled()
    view.unmount()
  })

  it('stays static at the off motion level, exactly like reduced motion', async () => {
    vi.useFakeTimers()
    let day = 100
    const fetchMock = vi.fn(async (url: string) => {
      const path = String(url)
      const body = path.includes('/budgets')
        ? []
        : path.includes('period=day')
          ? summary({ totalCents: day, byDay: [{ key: '2026-12-09', cents: day, tokens: 10 }] })
          : summary({ totalCents: 200 })
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    setWhaleMotion('off')
    const raf = vi.fn(() => 0)
    vi.stubGlobal('requestAnimationFrame', raf)
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    day = 250
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    // A rising total would spray; `off` suppresses it and the frame loop.
    expect(view.container.querySelector('[data-state="spray"]')).toBeNull()
    expect(view.container.querySelector('[data-state="idle"]')).not.toBeNull()
    expect(raf).not.toHaveBeenCalled()
    view.unmount()
  })

  it('stops notifying a listener after it unsubscribes', () => {
    const listener = vi.fn()
    const off = subscribeWhalePrefs(listener)
    setWhaleEnabled(false)
    expect(listener).toHaveBeenCalledTimes(1)
    off()
    setWhaleEnabled(true)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('pins frame 0 when reduced motion is requested', async () => {
    stubFetch(0, 0)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const raf = vi.fn(() => 0)
    vi.stubGlobal('requestAnimationFrame', raf)
    const view = mount(<WhaleDock sessionCents={900} limitCents={1000} />)
    await view.flush()
    // No animation loop at all under reduced motion, even while warn.
    expect(raf).not.toHaveBeenCalled()
    const dock = view.container.querySelector('[data-dsh-costacean-whale="dock"]')
    expect(dock?.getAttribute('data-state')).toBe('warn')
    view.unmount()
  })

  it('suppresses the spray reaction under reduced motion', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    // A rising day total would normally set the spray reaction.
    let day = 100
    const fetchMock = vi.fn(async (url: string) => {
      const path = String(url)
      const body = path.includes('/budgets')
        ? []
        : path.includes('period=day')
          ? summary({ totalCents: day, byDay: [{ key: '2026-12-09', cents: day, tokens: 10 }] })
          : summary({ totalCents: 200 })
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const view = mount(<WhaleDock />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(view.container.querySelector('[data-state="idle"]')).not.toBeNull()

    day = 250
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    // Spend rose, but reduced motion must keep the pet on the idle frame.
    expect(view.container.querySelector('[data-state="spray"]')).toBeNull()
    expect(view.container.querySelector('[data-state="idle"]')).not.toBeNull()
    view.unmount()
  })

  it('is a real React element', () => {
    expect(React.isValidElement(<WhaleDock />)).toBe(true)
  })
})
