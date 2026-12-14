// @vitest-environment jsdom
import { act } from 'react'
import type { ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import {
  CostSettings,
  amountToCents,
  budgetDraftError,
  priceDraftError,
} from '../src/client/settings/CostSettings.tsx'
import type { BudgetDraft, PriceDraftInput } from '../src/client/settings/CostSettings.tsx'
import { setLocale } from '../src/client/locale.ts'
import { getDefaultDimension, getDisplayRate, setDefaultDimension, setDisplayRate } from '../src/client/prefs.ts'
import { setWhaleEnabled, setWhaleMotion, whalePrefs } from '../src/client/whale/settings.ts'

const PRICES = [
  {
    provider: 'deepseek-official',
    model: 'deepseek-v4-flash',
    currency: 'USD',
    perMillion: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 },
    effectiveFrom: '2026-12-08',
  },
]

const BUDGETS = [{ scope: 'global', period: 'month', amountCents: 1000 }]

function stubFetch(
  prices: unknown[] = PRICES,
  budgets: unknown[] = BUDGETS,
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      return new Response(JSON.stringify({ ok: true, count: 1 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    const body = url.includes('/prices') ? prices : budgets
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

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(button => button.textContent === text)
}

function putCalls(fetchMock: ReturnType<typeof vi.fn>): number {
  return fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT').length
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setLocale('zh')
  setWhaleEnabled(true)
  setWhaleMotion('full')
  setDisplayRate(undefined)
  setDefaultDimension('workspace')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  setLocale('zh')
  document.body.replaceChildren()
})

describe('validation helpers', () => {
  const base: PriceDraftInput = {
    provider: 'p',
    model: 'm',
    currency: 'USD',
    input: '1',
    output: '2',
    cacheRead: '0.1',
    cacheWrite: '0',
    effectiveFrom: '2026-12-08',
    effectiveTo: '',
    offPeak: undefined,
  }

  it('accepts a complete price row', () => {
    expect(priceDraftError(base)).toBeUndefined()
  })

  it('rejects an empty provider or model', () => {
    expect(priceDraftError({ ...base, provider: ' ' })).toBe('errorProviderModel')
    expect(priceDraftError({ ...base, model: '' })).toBe('errorProviderModel')
  })

  it('rejects a non-numeric or negative rate', () => {
    expect(priceDraftError({ ...base, input: '' })).toBe('errorRate')
    expect(priceDraftError({ ...base, output: 'abc' })).toBe('errorRate')
    expect(priceDraftError({ ...base, cacheRead: '-1' })).toBe('errorRate')
  })

  it('rejects a malformed date', () => {
    expect(priceDraftError({ ...base, effectiveFrom: '12/08/2026' })).toBe('errorDate')
    expect(priceDraftError({ ...base, effectiveTo: '2026-13-01' })).toBe('errorDate')
  })

  const budget: BudgetDraft = { scope: 'workspace', target: '/repo', period: 'day', amount: '10' }

  it('accepts a scoped budget with a target and a positive amount', () => {
    expect(budgetDraftError(budget)).toBeUndefined()
  })

  it('rejects a non-positive amount', () => {
    expect(budgetDraftError({ ...budget, amount: '0' })).toBe('errorAmount')
    expect(budgetDraftError({ ...budget, amount: '-5' })).toBe('errorAmount')
    expect(budgetDraftError({ ...budget, amount: 'x' })).toBe('errorAmount')
  })

  it('requires a target for every non-global scope', () => {
    expect(budgetDraftError({ ...budget, target: '  ' })).toBe('errorTarget')
    expect(budgetDraftError({ ...budget, scope: 'global', target: '' })).toBeUndefined()
  })

  it('converts a decimal amount to integer cents', () => {
    expect(amountToCents('10')).toBe(1000)
    expect(amountToCents('7.1')).toBe(710)
    expect(amountToCents('0.005')).toBe(1)
  })

  it('rejects an amount beyond the safe cent range', () => {
    // 1e12 cents is the cap; anything above would be refused by the host (or
    // lose precision), so it must be an inline error, not a request.
    expect(amountToCents('10000000000')).toBe(1e12)
    expect(amountToCents('10000000001')).toBe(0)
    expect(amountToCents('1e20')).toBe(0)
  })
})

describe('CostSettings', () => {
  it('loads prices and budgets into editable rows', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    expect(view.container.querySelector('[data-dsh-costacean-settings="true"]')).not.toBeNull()
    expect(view.container.querySelectorAll('[data-dsh-costacean-price-row]')).toHaveLength(1)
    expect(view.container.querySelectorAll('[data-dsh-costacean-budget-row]')).toHaveLength(1)
    expect(view.container.textContent).toContain('deepseek-v4-flash')
    expect(view.container.textContent).toContain('10.00')
    view.unmount()
  })

  it('offers only CNY and USD for a price row', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    const row = view.container.querySelector('[data-dsh-costacean-price-row]')!
    const currency = row.querySelector('select[data-field="currency"]') as HTMLSelectElement
    expect([...currency.options].map(option => option.value)).toEqual(['USD', 'CNY'])
    view.unmount()
  })

  it('blocks a zero budget amount before sending any request', async () => {
    const fetchMock = stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    const row = view.container.querySelector('[data-dsh-costacean-budget-row]')!
    const amount = row.querySelector('input[data-field="amount"]') as HTMLInputElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(amount, '0')
      amount.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const save = buttonByText(view.container, '保存')!
    await act(async () => { save.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    await view.flush()

    expect(row.textContent).toContain('金额必须大于 0')
    expect(putCalls(fetchMock)).toBe(0)
    view.unmount()
  })

  it('blocks a scoped budget without a target before sending any request', async () => {
    const fetchMock = stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    const row = view.container.querySelector('[data-dsh-costacean-budget-row]')!
    const target = row.querySelector('input[data-field="target"]') as HTMLInputElement
    const scope = row.querySelector('select[data-field="scope"]') as HTMLSelectElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(target, '')
      target.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      setter.call(scope, 'workspace')
      scope.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {
      buttonByText(view.container, '保存')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await view.flush()

    expect(row.textContent).toContain('非全局预算必须填写目标')
    expect(putCalls(fetchMock)).toBe(0)
    view.unmount()
  })

  it('shows a failed save under the section and keeps the rows', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        return new Response(JSON.stringify({ error: 'invalid rules' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        })
      }
      const body = url.includes('/prices') ? PRICES : BUDGETS
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const view = mount(<CostSettings />)
    await view.flush()

    await act(async () => {
      buttonByText(view.container, '保存')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await view.flush()

    expect(view.container.textContent).toContain('invalid rules')
    expect(view.container.querySelectorAll('[data-dsh-costacean-price-row]')).toHaveLength(1)
    view.unmount()
  })

  it('sends both rule sets with the edited values on a clean save', async () => {
    const fetchMock = stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    await act(async () => {
      buttonByText(view.container, '保存')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await view.flush()

    const puts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    expect(puts).toHaveLength(2)
    const pricePut = puts.find(([url]) => String(url).includes('/prices'))!
    const budgetPut = puts.find(([url]) => String(url).includes('/budgets'))!
    expect(JSON.parse((pricePut[1] as RequestInit).body as string)).toEqual([{
      provider: 'deepseek-official',
      model: 'deepseek-v4-flash',
      currency: 'USD',
      perMillion: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 },
      effectiveFrom: '2026-12-08',
    }])
    // The amount is edited in currency units and stored as integer cents.
    expect(JSON.parse((budgetPut[1] as RequestInit).body as string)).toEqual([
      { scope: 'global', period: 'month', amountCents: 1000 },
    ])
    view.unmount()
  })

  it('rolls the prices back to the loaded table when the budget write fails', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        if (String(url).includes('/budgets')) {
          return new Response(JSON.stringify({ error: 'invalid rules' }), {
            status: 400,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({ ok: true, count: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      const body = String(url).includes('/prices') ? PRICES : BUDGETS
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const view = mount(<CostSettings />)
    await view.flush()

    // Edit the loaded row before saving: input 0.15 → 0.20. The rollback must
    // put the *loaded* 0.15 back, not merely repeat the edited 0.20.
    const row = view.container.querySelector('[data-dsh-costacean-price-row]')!
    const input = row.querySelector('input[data-field="input"]') as HTMLInputElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, '0.20')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })

    await act(async () => {
      buttonByText(view.container, '保存')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await view.flush()

    const pricePuts = fetchMock.mock.calls.filter(([url, init]) =>
      (init as RequestInit | undefined)?.method === 'PUT' && String(url).includes('/prices'))
    // The edited table landed, then the original was written back.
    expect(pricePuts).toHaveLength(2)
    const first = JSON.parse((pricePuts[0]![1] as RequestInit).body as string)
    const rollback = JSON.parse((pricePuts[1]![1] as RequestInit).body as string)
    expect(first[0].perMillion.input).toBe(0.2)
    expect(rollback).toEqual(PRICES)
    expect(rollback[0].perMillion.input).toBe(0.15)
    expect(view.container.textContent).toContain('已回滚')
    view.unmount()
  })

  it('adds the two appearance controls and persists their preferences', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    const motion = view.container.querySelector('select[data-field="motion"]') as HTMLSelectElement
    expect([...motion.options].map(option => option.value)).toEqual(['full', 'subtle', 'off'])
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      setter.call(motion, 'subtle')
      motion.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(whalePrefs.motion).toBe('subtle')

    const dimension = view.container.querySelector('select[data-field="defaultDimension"]') as HTMLSelectElement
    expect([...dimension.options].map(option => option.value)).toEqual(['workspace', 'preset', 'model', 'tool', 'source', 'session'])
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      setter.call(dimension, 'model')
      dimension.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(getDefaultDimension()).toBe('model')
    view.unmount()
  })

  it('rejects a non-positive display rate inline without applying it', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    const rate = view.container.querySelector('input[data-field="displayRate"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(rate, '-3')
      rate.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(view.container.textContent).toContain('汇率必须是大于 0 的数字')
    expect(view.container.textContent).not.toContain('单价必须是不小于 0 的数字')
    expect(getDisplayRate()).toBeUndefined()
    view.unmount()
  })

  it('shows 已保存 for two seconds after a successful save', async () => {
    vi.useFakeTimers()
    stubFetch()
    const view = mount(<CostSettings />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    await act(async () => {
      buttonByText(view.container, '保存')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(view.container.textContent).toContain('已保存')

    await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
    expect(view.container.textContent).not.toContain('已保存')
    view.unmount()
  })

  it('restores the built-in price table after confirmation', async () => {
    stubFetch()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const view = mount(<CostSettings />)
    await view.flush()

    await act(async () => {
      buttonByText(view.container, '恢复内置')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    // The shipped table has four rules — the four official DeepSeek models.
    // The old `*deepseek*` family wildcard is gone: the bundled catalogue now
    // prices every other DeepSeek spelling, and more accurately.
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(view.container.querySelectorAll('[data-dsh-costacean-price-row]')).toHaveLength(4)
    confirm.mockRestore()
    view.unmount()
  })

  it('leaves the rows untouched when the restore is cancelled', async () => {
    stubFetch()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const view = mount(<CostSettings />)
    await view.flush()

    await act(async () => {
      buttonByText(view.container, '恢复内置')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(view.container.querySelectorAll('[data-dsh-costacean-price-row]')).toHaveLength(1)
    confirm.mockRestore()
    view.unmount()
  })

  it('adds and removes a budget row', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    await act(async () => {
      buttonByText(view.container, '新增预算')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(view.container.querySelectorAll('[data-dsh-costacean-budget-row]')).toHaveLength(2)

    const remove = view.container.querySelectorAll('[data-dsh-costacean-budget-row]')[1]!
      .querySelector('button') as HTMLButtonElement
    await act(async () => { remove.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(view.container.querySelectorAll('[data-dsh-costacean-budget-row]')).toHaveLength(1)
    view.unmount()
  })

  it('toggles the whale through the shared preference', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    const toggle = view.container.querySelector('input[data-field="whale"]') as HTMLInputElement
    await act(async () => { toggle.click() })
    expect(whalePrefs.enabled).toBe(false)
    await act(async () => { toggle.click() })
    expect(whalePrefs.enabled).toBe(true)
    view.unmount()
  })

  it('clears records in two steps and reports the count', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/records/clear')) {
        expect(init?.method).toBe('POST')
        return new Response(JSON.stringify({ ok: true, cleared: 12 }), {
          status: 200, headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(JSON.stringify(String(url).includes('/prices') ? PRICES : BUDGETS), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const view = mount(<CostSettings />)
    await view.flush()

    const button = view.container.querySelector('[data-dsh-costacean-clear]') as HTMLButtonElement
    expect(button).not.toBeNull()
    await act(async () => { button.click() })
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/records/clear'))).toBe(false)
    expect(button.textContent).toContain('确认')

    await act(async () => { button.click() })
    await view.flush()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/records/clear'))).toBe(true)
    expect(view.container.textContent).toContain('已清除 12 条')
    view.unmount()
  })

  it('puts the display rate under the advanced section', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    const section = view.container.querySelector('section[aria-label="高级"]')
    expect(section).not.toBeNull()
    expect(section!.querySelector('input[data-field="displayRate"]')).not.toBeNull()
    expect(view.container.textContent).toContain('估算用，不是账单')
    view.unmount()
  })

  it('applies a display rate and clears it when emptied', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()

    const rate = view.container.querySelector('input[data-field="displayRate"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(rate, '7.1')
      rate.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(getDisplayRate()).toBe(7.1)

    await act(async () => {
      setter.call(rate, '')
      rate.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(getDisplayRate()).toBeUndefined()
    view.unmount()
  })

  it('re-renders its copy when the locale switches', async () => {
    stubFetch()
    const view = mount(<CostSettings />)
    await view.flush()
    expect(view.container.textContent).toContain('价格表')

    await act(async () => { setLocale('en') })
    expect(view.container.textContent).toContain('Price rules')
    expect(view.container.textContent).toContain('Appearance')
    view.unmount()
  })

  it('is a real React element', () => {
    expect(React.isValidElement(<CostSettings />)).toBe(true)
  })
})
