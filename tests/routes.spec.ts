import { describe, expect, it } from 'vitest'
import { evaluateBudget } from '../src/budget.ts'
import { MAX_BODY_BYTES, handleRoute, registerRoutes, totalsFromSummaries } from '../src/routes.ts'
import type { RouteHost, WebRequestLike, WebResponseLike, WebServerLike } from '../src/routes.ts'
import type { Summary } from '../src/rollup.ts'

const base = {
  getSummary: () => ({ totalCents: 1, currency: 'CNY', byWorkspace: [], byPreset: [], byModel: [], byTool: [], bySource: [], byDay: [], unpriced: 0 }),
  getPrices: () => [], setPrices: () => {},
  getBudgets: () => [], setBudgets: () => {},
}

describe('handleRoute', () => {
  it('serves the summary as JSON', async () => {
    const res = await handleRoute('GET', '/dsh-costacean/api/summary', '', base, '127.0.0.1:3080', [])
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body).totalCents).toBe(1)
  })

  it('serves drill-down details for both collections', async () => {
    const drillDeps = {
      ...base,
      listSessions: () => [{ id: 's-1' }],
      getSession: (id: string) => ({ session: { id }, steps: [] }),
      listTools: () => [{ tool: 'Read' }],
      getTool: (tool: string) => ({ tool: { tool }, calls: [] }),
    }
    const session = await handleRoute('GET', '/dsh-costacean/api/sessions/s-1', '', drillDeps, '127.0.0.1:3080', [])
    expect(session.status).toBe(200)
    expect(JSON.parse(session.body).session.id).toBe('s-1')

    const tool = await handleRoute('GET', '/dsh-costacean/api/tools/Read', '', drillDeps, '127.0.0.1:3080', [])
    expect(tool.status).toBe(200)
    expect(JSON.parse(tool.body).tool.tool).toBe('Read')
  })

  it('does not treat a look-alike path as a drill-down', async () => {
    const res = await handleRoute('GET', '/dsh-costacean/api/sessionsfoo', '', base, '127.0.0.1:3080', [])
    expect(res.status).toBe(404)
  })
  it('rejects a write from a LAN host with 403', async () => {
    const res = await handleRoute('PUT', '/dsh-costacean/api/prices', '[]', base, '192.168.1.10:3080', ['192.168.1.10'])
    expect(res.status).toBe(403)
  })
  it('rejects a body over the cap with 413', async () => {
    const res = await handleRoute('PUT', '/dsh-costacean/api/prices', 'x'.repeat(MAX_BODY_BYTES + 1), base, '127.0.0.1:3080', [])
    expect(res.status).toBe(413)
  })
  it('rejects malformed JSON with 400', async () => {
    const res = await handleRoute('PUT', '/dsh-costacean/api/prices', '{', base, '127.0.0.1:3080', [])
    expect(res.status).toBe(400)
  })
  it('returns 404 for unknown paths', async () => {
    const res = await handleRoute('GET', '/dsh-costacean/api/nope', '', base, '127.0.0.1:3080', [])
    expect(res.status).toBe(404)
  })
})

describe('handleRoute clear', () => {
  it('clears records over POST and reports the count', async () => {
    const clearDeps = { ...base, clearRecords: () => 7 }
    const res = await handleRoute('POST', '/dsh-costacean/api/records/clear', '', clearDeps, '127.0.0.1:3080', [])
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ ok: true, cleared: 7 })
  })
  it('refuses GET on the clear path', async () => {
    const res = await handleRoute('GET', '/dsh-costacean/api/records/clear', '', { ...base, clearRecords: () => 0 }, '127.0.0.1:3080', [])
    expect(res.status).toBe(405)
  })
  it('refuses a LAN clear', async () => {
    const res = await handleRoute('POST', '/dsh-costacean/api/records/clear', '', { ...base, clearRecords: () => 0 }, '192.168.1.9:3080', ['192.168.1.9'])
    expect(res.status).toBe(403)
  })
  it('reports not available when the host has no clear handler', async () => {
    const res = await handleRoute('POST', '/dsh-costacean/api/records/clear', '', base, '127.0.0.1:3080', [])
    expect(res.status).toBe(404)
  })
})

describe('handleRoute failures', () => {
  it('answers a throwing handler with a JSON 500, not a bare status', async () => {
    const throwing = {
      ...base,
      getSummary: () => { throw new Error('boom') },
    }
    const res = await handleRoute('GET', '/dsh-costacean/api/summary', '', throwing, '127.0.0.1:3080', [])
    expect(res.status).toBe(500)
    expect(JSON.parse(res.body)).toEqual({ error: 'internal error' })
  })

  it('logs the cause of a handler failure', async () => {
    const lines: string[] = []
    const throwing = {
      ...base,
      getSummary: () => { throw new Error('boom') },
      logger: { info() {}, warn: (m: string) => { lines.push(m) } },
    }
    await handleRoute('GET', '/dsh-costacean/api/summary', '', throwing, '127.0.0.1:3080', [])
    expect(lines.some(line => line.includes('boom'))).toBe(true)
  })
})

describe('handleRoute writes', () => {
  const validPrice = {
    provider: 'p', model: 'm', currency: 'USD',
    perMillion: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
    effectiveFrom: '2026-01-01',
  }
  it('applies a loopback price write and reports the count', async () => {
    let saved: unknown
    const writeDeps = { ...base, setPrices: (rules: unknown[]) => { saved = rules } }
    const body = JSON.stringify([validPrice])
    const res = await handleRoute('PUT', '/dsh-costacean/api/prices', body, writeDeps, '127.0.0.1:3080', [])
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ ok: true, count: 1 })
    expect(saved).toEqual([validPrice])
  })
  it('rejects a scoped budget rule without a target', async () => {
    const res = await handleRoute(
      'PUT', '/dsh-costacean/api/budgets',
      JSON.stringify([{ scope: 'workspace', period: 'day', amountCents: 100 }]),
      base, '127.0.0.1:3080', [],
    )
    expect(res.status).toBe(400)
  })
  it('rejects a zero limit or a blank scoped target instead of storing an inert rule', async () => {
    const res = await handleRoute(
      'PUT', '/dsh-costacean/api/budgets',
      JSON.stringify([{ scope: 'workspace', target: '', period: 'day', amountCents: 0 }]),
      base, '127.0.0.1:3080', [],
    )
    expect(res.status).toBe(400)
  })
  it('rejects a price rule whose perMillion bucket is missing', async () => {
    const res = await handleRoute(
      'PUT', '/dsh-costacean/api/prices',
      JSON.stringify([{ provider: 'p', model: 'm', currency: 'USD', effectiveFrom: '2026-01-01' }]),
      base, '127.0.0.1:3080', [],
    )
    expect(res.status).toBe(400)
  })
  it('applies a loopback budget write', async () => {
    let saved: unknown
    const writeDeps = { ...base, setBudgets: (rules: unknown[]) => { saved = rules } }
    const body = JSON.stringify([{ scope: 'global', period: 'day', amountCents: 100 }])
    const res = await handleRoute('PUT', '/dsh-costacean/api/budgets', body, writeDeps, '127.0.0.1:3080', [])
    expect(res.status).toBe(200)
    expect(saved).toEqual([{ scope: 'global', period: 'day', amountCents: 100 }])
  })
  it('writes one audit line before and one after the mutation', async () => {
    const lines: string[] = []
    const writeDeps = {
      ...base,
      logger: { info: (message: string) => { lines.push(message) } },
    }
    const res = await handleRoute('PUT', '/dsh-costacean/api/budgets', '[]', writeDeps, '127.0.0.1:3080', [])
    expect(res.status).toBe(200)
    const records = lines.map(line => JSON.parse(line.slice('dsh-costacean audit '.length)))
    expect(records.map(record => record.action)).toEqual(['budgets:update:begin', 'budgets:update:commit'])
    expect(records.every(record => record.count === 0)).toBe(true)
    expect(records.every(record => typeof record.time === 'number')).toBe(true)
  })
  it('rejects a non-array body with 400', async () => {
    const res = await handleRoute('PUT', '/dsh-costacean/api/prices', '{}', base, '127.0.0.1:3080', [])
    expect(res.status).toBe(400)
  })
  it('maps a rejected rule set to a generic 400 without echoing the setter error', async () => {
    const warnings: string[] = []
    const throwing = {
      ...base,
      setPrices: () => { throw new Error('rule {"secret":"payload"}') },
      logger: { info: () => {}, warn: (message: string) => { warnings.push(message) } },
    }
    const res = await handleRoute('PUT', '/dsh-costacean/api/prices', '[]', throwing, '127.0.0.1:3080', [])
    expect(res.status).toBe(400)
    expect(JSON.parse(res.body)).toEqual({ error: 'invalid rules' })
    expect(res.body).not.toContain('secret')
    expect(warnings[0]).toContain('secret')
  })
  it('refuses a non-GET/PUT method with 405', async () => {
    const res = await handleRoute('POST', '/dsh-costacean/api/prices', '[]', base, '127.0.0.1:3080', [])
    expect(res.status).toBe(405)
  })
  it('ignores a query string when matching the path', async () => {
    const res = await handleRoute('GET', '/dsh-costacean/api/summary?period=day', '', base, '127.0.0.1:3080', [])
    expect(res.status).toBe(200)
  })
  it('selects day, all-history or the month window from the period query', async () => {
    const calls: (string | undefined)[] = []
    const periodDeps = {
      ...base,
      getSummary: (period?: 'day' | 'month' | 'all') => { calls.push(period); return {} },
    }
    await handleRoute('GET', '/dsh-costacean/api/summary?period=day', '', periodDeps, '127.0.0.1:3080', [])
    await handleRoute('GET', '/dsh-costacean/api/summary', '', periodDeps, '127.0.0.1:3080', [])
    await handleRoute('GET', '/dsh-costacean/api/summary?period=all', '', periodDeps, '127.0.0.1:3080', [])
    await handleRoute('GET', '/dsh-costacean/api/summary?period=year', '', periodDeps, '127.0.0.1:3080', [])
    expect(calls).toEqual(['day', 'month', 'all', 'month'])
  })
})

const summary = (over: Partial<Summary>): Summary => ({
  totalCents: 0,
  currency: 'CNY',
  byWorkspace: [],
  byPreset: [],
  byModel: [],
  byTool: [],
  bySource: [],
  byDay: [],
  unpriced: 0,
  ...over,
})

describe('totalsFromSummaries', () => {
  it('merges day and month buckets and passes sessions through', () => {
    const day = summary({ byWorkspace: [{ key: '/repo/a', cents: 10, tokens: 1 }] })
    const month = summary({
      totalCents: 40,
      byWorkspace: [{ key: '/repo/a', cents: 40, tokens: 4 }, { key: '/repo/b', cents: 5, tokens: 1 }],
      byPreset: [{ key: 'standard', cents: 40, tokens: 4 }],
    })
    const totals = totalsFromSummaries(day, month, { s1: { day: 10, month: 40 } })
    expect(totals.globalDayCents).toBe(0)
    expect(totals.globalMonthCents).toBe(40)
    expect(totals.byWorkspace).toEqual({
      '/repo/a': { day: 10, month: 40 },
      '/repo/b': { day: 0, month: 5 },
    })
    expect(totals.byPreset).toEqual({ standard: { day: 0, month: 40 } })
    expect(totals.bySession).toEqual({ s1: { day: 10, month: 40 } })
  })

  it('keeps a literal __proto__ cwd as an ordinary key', () => {
    const day = summary({ byWorkspace: [{ key: '__proto__', cents: 1, tokens: 1 }] })
    const month = summary({ byWorkspace: [{ key: '__proto__', cents: 2, tokens: 1 }] })
    const totals = totalsFromSummaries(day, month)
    expect(Object.getPrototypeOf(totals.byWorkspace)).toBe(null)
    expect(totals.byWorkspace['__proto__']).toEqual({ day: 1, month: 2 })
  })

  it('keeps a cwd key verbatim so a trailing slash never matches a bare target', () => {
    // The session header stores `/repo/a/`; a rule written for `/repo/a` must
    // NOT match it. Normalizing the key here would silently fire the rule.
    const day = summary({ totalCents: 100, byWorkspace: [{ key: '/repo/a/', cents: 100, tokens: 1 }] })
    const month = summary({ totalCents: 100, byWorkspace: [{ key: '/repo/a/', cents: 100, tokens: 1 }] })
    const totals = totalsFromSummaries(day, month)
    expect(totals.byWorkspace).toEqual({ '/repo/a/': { day: 100, month: 100 } })
    expect(totals.byWorkspace['/repo/a']).toBeUndefined()

    const rule = { scope: 'workspace' as const, target: '/repo/a', period: 'day' as const, amountCents: 10 }
    expect(evaluateBudget([rule], totals, 0, { workspace: '/repo/a' }).level).toBe('ok')

    const exact = { ...rule, target: '/repo/a/' }
    expect(evaluateBudget([exact], totals, 0, { workspace: '/repo/a/' }).level).toBe('critical')
  })
})

// --- host adapter -----------------------------------------------------------

interface FakeResponseState {
  status: number
  headers: Record<string, string>
  body: string
}

function fakeResponse(): { res: WebResponseLike, state: FakeResponseState } {
  const state: FakeResponseState = { status: 0, headers: {}, body: '' }
  const res: WebResponseLike = {
    writeHead(status, headers) {
      state.status = status
      state.headers = headers ?? {}
      return res
    },
    end(body) {
      state.body = body ?? ''
      return res
    },
  }
  return { res, state }
}

interface FakeRequestOptions {
  method: string
  url: string
  body?: string | Buffer | Buffer[]
  host?: string
  origin?: string
  remoteAddress?: string
  closeWithoutEnd?: boolean
}

function fakeRequest(options: FakeRequestOptions): WebRequestLike {
  const listeners: Record<string, ((...args: any[]) => void)[]> = {}
  const request: WebRequestLike = {
    method: options.method,
    url: options.url,
    headers: {
      host: options.host ?? '127.0.0.1:3080',
      ...(options.origin === undefined ? {} : { origin: options.origin }),
    },
    readableEnded: false,
    ...(options.remoteAddress === undefined ? {} : { socket: { remoteAddress: options.remoteAddress } }),
    on(event, listener) {
      ;(listeners[event] ??= []).push(listener)
      return request
    },
  }
  setTimeout(() => {
    if (options.closeWithoutEnd === true) {
      for (const close of listeners.close ?? []) close()
      return
    }
    const chunks = options.body === undefined
      ? []
      : Array.isArray(options.body)
        ? options.body
        : [Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body)]
    for (const chunk of chunks) for (const data of listeners.data ?? []) data(chunk)
    request.readableEnded = true
    for (const end of listeners.end ?? []) end()
  }, 0)
  return request
}

function makeHost(overrides: Partial<RouteHost> = {}): { host: RouteHost, routes: Map<string, any>, disposers: (() => void)[] } {
  // Keyed by kind + path: the real host keeps exact and prefix routes in two
  // separate tables, so the list route and its drill-down prefix legitimately
  // share one path.
  const routes = new Map<string, (req: WebRequestLike, res: WebResponseLike) => Promise<void>>()
  const disposers: (() => void)[] = []
  const keyOf = (route: { kind: string; path: string }): string => `${route.kind}:${route.path}`
  const webServer: WebServerLike = {
    register(route) {
      routes.set(keyOf(route), route.handler as never)
      const dispose = (): void => { routes.delete(keyOf(route)) }
      return dispose
    },
  }
  const host: RouteHost = {
    webServer,
    effect(execute) {
      const dispose = execute()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    ...base,
    logger: { info: () => {}, warn: () => {} },
    ...overrides,
  }
  registerRoutes(host, { trustedHosts: [] })
  return { host, routes, disposers }
}

async function invoke(
  routes: Map<string, any>,
  path: string,
  request: WebRequestLike,
  kind: 'exact' | 'prefix' = 'exact',
): Promise<FakeResponseState> {
  const { res, state } = fakeResponse()
  await routes.get(`${kind}:${path}`)!(request, res)
  return state
}

const PRICES_PATH = '/dsh-costacean/api/prices'
const BUDGETS_PATH = '/dsh-costacean/api/budgets'
const SUMMARY_PATH = '/dsh-costacean/api/summary'

describe('registerRoutes', () => {
  it('registers the reads, the clear write and the two drill-down prefixes, and every effect disposer unmounts its route', () => {
    const { routes, disposers } = makeHost()
    expect([...routes.keys()].sort()).toEqual([
      'exact:/dsh-costacean/api/analysis',
      'exact:/dsh-costacean/api/budgets',
      'exact:/dsh-costacean/api/meta',
      'exact:/dsh-costacean/api/prices',
      'exact:/dsh-costacean/api/records/clear',
      'exact:/dsh-costacean/api/sessions',
      'exact:/dsh-costacean/api/summary',
      'exact:/dsh-costacean/api/tools',
      // The drill-down prefixes carry no trailing slash; see routes.ts.
      'prefix:/dsh-costacean/api/sessions',
      'prefix:/dsh-costacean/api/tools',
    ].sort())
    for (const dispose of [...disposers].reverse()) dispose()
    expect(routes.size).toBe(0)
  })

  it('serves a loopback read when the host publishes no connection service', async () => {
    const { routes } = makeHost()
    const state = await invoke(routes, SUMMARY_PATH, fakeRequest({ method: 'GET', url: SUMMARY_PATH }))
    expect(state.status).toBe(200)
    expect(JSON.parse(state.body).totalCents).toBe(1)
    expect(state.headers['cache-control']).toBe('no-store')
  })

  it('rejects a write whose peer is not loopback even when Host is forged', async () => {
    const { routes } = makeHost()
    const state = await invoke(routes, PRICES_PATH, fakeRequest({
      method: 'PUT',
      url: PRICES_PATH,
      body: '[]',
      host: '127.0.0.1:3080',
      remoteAddress: '192.168.1.10',
    }))
    expect(state.status).toBe(403)
  })

  it('accepts a write from an IPv4-mapped loopback peer', async () => {
    const { routes } = makeHost()
    const state = await invoke(routes, PRICES_PATH, fakeRequest({
      method: 'PUT',
      url: PRICES_PATH,
      body: '[]',
      remoteAddress: '::ffff:127.0.0.1',
    }))
    expect(state.status).toBe(200)
  })

  it('rejects a cross-origin read at the adapter', async () => {
    const { routes } = makeHost()
    const state = await invoke(routes, SUMMARY_PATH, fakeRequest({
      method: 'GET',
      url: SUMMARY_PATH,
      origin: 'https://evil.example',
    }))
    expect(state.status).toBe(403)
  })

  it('rejects an oversized chunked body with 413', async () => {
    const { routes } = makeHost()
    const state = await invoke(routes, PRICES_PATH, fakeRequest({
      method: 'PUT',
      url: PRICES_PATH,
      body: [Buffer.alloc(MAX_BODY_BYTES), Buffer.from('x')],
    }))
    expect(state.status).toBe(413)
  })

  // DSH 0.3 moved authentication into a provider plugin: `connection.admit`
  // answers "no decision" for a desktop-forwarded request. Treating that as a
  // rejection made every route answer 403 there, so the host verdict no longer
  // gates a route — reaching the handler already proves the host admitted it.
  // The fence that does gate it is `admit()` (Host/Origin/loopback), covered by
  // the tests above and in fence.spec.ts.
  it('serves a route when the host connection gives no verdict', async () => {
    const { routes } = makeHost({ connection: { admit: () => Promise.resolve({}) } })
    const state = await invoke(routes, SUMMARY_PATH, fakeRequest({ method: 'GET', url: SUMMARY_PATH }))
    expect(state.status).toBe(200)
  })

  it('serves a route even when the host connection reports a rejection', async () => {
    const { routes } = makeHost({ connection: { admit: () => ({ rejection: 'nope' }) } })
    const state = await invoke(routes, SUMMARY_PATH, fakeRequest({ method: 'GET', url: SUMMARY_PATH }))
    expect(state.status).toBe(200)
  })

  it('decodes a UTF-8 character split across chunks instead of corrupting it', async () => {
    let saved: any[] = []
    const { routes } = makeHost({ setBudgets: (rules) => { saved = rules } })
    const body = JSON.stringify([{
      scope: 'workspace', target: '/仓库/项目', period: 'day', amountCents: 100,
    }])
    const bytes = Buffer.from(body, 'utf8')
    const split = bytes.indexOf(Buffer.from('仓', 'utf8')) + 1
    expect(split).toBeGreaterThan(0)
    const state = await invoke(routes, BUDGETS_PATH, fakeRequest({
      method: 'PUT',
      url: BUDGETS_PATH,
      body: [bytes.subarray(0, split), bytes.subarray(split)],
    }))
    expect(state.status).toBe(200)
    expect(saved[0].target).toBe('/仓库/项目')
  })

  it('settles when the client disconnects without ending the body', async () => {
    const { routes } = makeHost()
    const outcome = await Promise.race([
      invoke(routes, PRICES_PATH, fakeRequest({
        method: 'PUT',
        url: PRICES_PATH,
        body: '{',
        closeWithoutEnd: true,
      })),
      new Promise(resolve => setTimeout(() => resolve('timeout'), 1000)),
    ])
    expect(outcome).not.toBe('timeout')
    expect((outcome as FakeResponseState).status).toBe(400)
  })
})
