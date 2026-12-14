import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CostApiError,
  clearRecords,
  fetchBudgets,
  fetchPrices,
  fetchSummary,
  putBudgets,
  putPrices,
} from '../src/client/api.ts'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('client api', () => {
  it('reads the summary for the requested window with same-origin credentials', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse({ totalCents: 1, currency: 'USD' }))
    vi.stubGlobal('fetch', fetchMock)

    const summary = await fetchSummary('day')

    expect(summary).toMatchObject({ totalCents: 1, currency: 'USD' })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/dsh-costacean/api/summary?period=day')
    expect(init).toMatchObject({ credentials: 'same-origin', cache: 'no-store' })
  })

  it('reads prices and budgets as arrays', async () => {
    const fetchMock = vi.fn(async (url: string) => url.endsWith('/prices')
      ? jsonResponse([])
      : jsonResponse([{ id: 'b1' }]))
    vi.stubGlobal('fetch', fetchMock)

    expect(await fetchPrices()).toEqual([])
    expect(await fetchBudgets()).toEqual([{ id: 'b1' }])
  })

  it('puts rule arrays as JSON and returns the applied count', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse({ ok: true, count: 2 }))
    vi.stubGlobal('fetch', fetchMock)
    const rules = [{ provider: 'deepseek-official' }] as never

    await putPrices(rules)
    await putBudgets(rules)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toMatch(/\/dsh-costacean\/api\/(prices|budgets)$/)
      expect(init).toMatchObject({
        method: 'PUT',
        credentials: 'same-origin',
        body: JSON.stringify(rules),
        headers: expect.objectContaining({ 'content-type': 'application/json' }),
      })
    }
  })

  it('throws CostApiError carrying the status and the server error text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'forbidden' }, 403)))

    const failure = fetchSummary()
    await expect(failure).rejects.toBeInstanceOf(CostApiError)
    await expect(failure).rejects.toMatchObject({ status: 403, message: 'forbidden' })
  })

  it('falls back to the status text when the error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, _init?: RequestInit) => new Response('bad gateway', { status: 502 })))

    await expect(fetchPrices()).rejects.toMatchObject({
      status: 502,
      message: 'dsh-costacean request failed with 502',
    })
  })

  it('throws CostApiError when a successful response body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, _init?: RequestInit) => new Response('{oops', { status: 200 })))

    const failure = fetchBudgets()
    await expect(failure).rejects.toBeInstanceOf(CostApiError)
    await expect(failure).rejects.toMatchObject({ status: 200 })
  })

  it('clears records with a POST and returns the count', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse({ ok: true, cleared: 3 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(clearRecords()).resolves.toEqual({ ok: true, cleared: 3 })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/dsh-costacean/api/records/clear')
    expect(init).toMatchObject({ method: 'POST' })
  })

  it('wraps a network failure as CostApiError with status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))

    await expect(fetchBudgets()).rejects.toMatchObject({ status: 0 })
  })
})
