// @vitest-environment jsdom
import { act } from 'react'
import type { ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { CostOverlay } from '../src/client/panel/CostOverlay.tsx'
import { setLocale } from '../src/client/locale.ts'
import type { Summary } from '../src/rollup.ts'

const EMPTY = (): Summary => ({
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
})

function stubFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (url: string) => new Response(
    JSON.stringify(String(url).includes('/budgets') ? [] : EMPTY()),
    { status: 200, headers: { 'content-type': 'application/json' } },
  ))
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

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // Pin the copy the aria-labels assert; the plugin starts in the browser's
  // language, which in jsdom is not Chinese.
  setLocale('zh')
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('CostOverlay', () => {
  it('renders nothing until the footer dispatches dsh-costacean:open', async () => {
    stubFetch()
    const view = mount(<CostOverlay />)
    await view.flush()
    expect(view.container.querySelector('[data-dsh-costacean-panel]')).toBeNull()

    await act(async () => { window.dispatchEvent(new Event('dsh-costacean:open')) })
    await view.flush()

    expect(view.container.querySelector('[data-dsh-costacean-panel="overlay"]')).not.toBeNull()
    expect(view.container.querySelector('[data-dsh-costacean-elevated="true"]')).not.toBeNull()
    view.unmount()
  })

  it('closes on Escape and on the close button', async () => {
    stubFetch()
    const view = mount(<CostOverlay />)
    await act(async () => { window.dispatchEvent(new Event('dsh-costacean:open')) })
    await view.flush()

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(view.container.querySelector('[data-dsh-costacean-panel]')).toBeNull()

    await act(async () => { window.dispatchEvent(new Event('dsh-costacean:open')) })
    await view.flush()
    const close = view.container.querySelector('[aria-label="关闭 DSHC 面板"]') as HTMLButtonElement
    await act(async () => { close.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(view.container.querySelector('[data-dsh-costacean-panel]')).toBeNull()
    view.unmount()
  })

  it('stops listening for the open event after unmount', async () => {
    stubFetch()
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const view = mount(<CostOverlay />)
    await view.flush()

    const entry = add.mock.calls.find(([type]) => type === 'dsh-costacean:open')
    expect(entry).toBeDefined()

    view.unmount()

    expect(remove).toHaveBeenCalledWith('dsh-costacean:open', entry?.[1])
    expect(() => { window.dispatchEvent(new Event('dsh-costacean:open')) }).not.toThrow()
    add.mockRestore()
    remove.mockRestore()
  })

  it('is a real React element', () => {
    expect(React.isValidElement(<CostOverlay />)).toBe(true)
  })
})
