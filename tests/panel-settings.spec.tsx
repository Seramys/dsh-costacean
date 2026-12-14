// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { SettingsPage } from '../src/client/panel/dashboard/SettingsPage.tsx'
import { getLocale, setLocale } from '../src/client/locale.ts'
import { getDefaultDimension, getDisplayRate, setDefaultDimension, setDisplayRate, setThemeMode } from '../src/client/prefs.ts'
import { setWhaleEnabled, setWhaleMotion } from '../src/client/whale/settings.ts'

function mount(ui: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(ui) })
  return {
    container,
    async flush() {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    },
    unmount: () => { act(() => { root.unmount() }); container.remove() },
  }
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setLocale('zh')
  setThemeMode('light')
  setDisplayRate(undefined)
  setDefaultDimension('workspace')
  setWhaleEnabled(true)
  setWhaleMotion('full')
})

afterEach(() => {
  vi.unstubAllGlobals()
  setLocale('zh')
  document.body.replaceChildren()
})

describe('panel settings', () => {
  it('switches the whole page to English in place', async () => {
    const view = mount(<SettingsPage />)
    expect(view.container.textContent).toContain('显示与语言')
    expect(view.container.textContent).toContain('动画强度')

    await act(async () => {
      const english = [...view.container.querySelectorAll('button')]
        .find(button => button.textContent === 'English')!
      english.click()
    })
    expect(getLocale()).toBe('en')
    expect(view.container.textContent).toContain('Display and language')
    expect(view.container.textContent).toContain('Motion')
    expect(view.container.textContent).not.toContain('动画强度')
    view.unmount()
  })

  it('applies the default dimension from the pills', async () => {
    const view = mount(<SettingsPage />)
    await act(async () => {
      const model = [...view.container.querySelectorAll('button')].find(button => button.textContent === '模型')!
      model.click()
    })
    expect(getDefaultDimension()).toBe('model')
    view.unmount()
  })

  it('applies the whale switch and motion pills', async () => {
    const view = mount(<SettingsPage />)
    const toggle = view.container.querySelector('[role="switch"]') as HTMLButtonElement
    await act(async () => { toggle.click() })
    // The switch flips the shared preference.
    const { whalePrefs } = await import('../src/client/whale/settings.ts')
    expect(whalePrefs.enabled).toBe(false)

    await act(async () => {
      const subtle = [...view.container.querySelectorAll('button')].find(button => button.textContent === '轻量')!
      subtle.click()
    })
    expect(whalePrefs.motion).toBe('subtle')
    view.unmount()
  })

  it('saves a display rate and rejects a bad one', async () => {
    const view = mount(<SettingsPage />)
    const input = view.container.querySelector('input[aria-label="显示汇率"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(input, '7.3')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(getDisplayRate()).toBe(7.3)

    await act(async () => {
      setter.call(input, '-1')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(view.container.textContent).toContain('汇率必须是大于 0 的数字')
    expect(getDisplayRate()).toBeUndefined()
    view.unmount()
  })

  it('clears records in two steps and reports the count', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, cleared: 12 }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const view = mount(<SettingsPage />)
    const button = view.container.querySelector('[data-dsh-costacean-clear]') as HTMLButtonElement
    await act(async () => { button.click() })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(button.textContent).toContain('确认清除')
    await act(async () => { button.click() })
    await view.flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(view.container.textContent).toContain('已清除 12 条')
    view.unmount()
  })
})