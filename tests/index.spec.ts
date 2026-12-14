import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, inject } from '../src/index.ts'
import type { HostContextLike } from '../src/index.ts'
import type { PriceRule } from '../src/pricebook.ts'
import type { WebRequestLike, WebResponseLike, WebServerLike } from '../src/routes.ts'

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

/**
 * A request whose body/end land on the microtask queue, so `readBody` (which
 * attaches its listeners synchronously inside the handler) observes them. A
 * macro-task would need real timers, which the date-rollover test fakes.
 */
function fakeRequest(method: string, url: string, body = ''): WebRequestLike {
  const listeners: Record<string, ((...args: any[]) => void)[]> = {}
  const request: WebRequestLike = {
    method,
    url,
    headers: { host: '127.0.0.1:3080' },
    readableEnded: false,
    on(event, listener) {
      ;(listeners[event] ??= []).push(listener)
      return request
    },
  }
  queueMicrotask(() => {
    if (body !== '') for (const data of listeners.data ?? []) data(Buffer.from(body))
    request.readableEnded = true
    for (const end of listeners.end ?? []) end()
  })
  return request
}

interface Harness {
  ctx: HostContextLike
  routes: Map<string, (req: WebRequestLike, res: WebResponseLike) => Promise<void>>
  listeners: ((session: any, event: any) => void)[]
  sessions: any[]
  logs: string[]
  services: Record<string, unknown>
}

function harness(): Harness {
  const routes = new Map<string, (req: WebRequestLike, res: WebResponseLike) => Promise<void>>()
  const listeners: ((session: any, event: any) => void)[] = []
  const sessions: any[] = []
  const logs: string[] = []
  const services: Record<string, unknown> = {}
  const webServer: WebServerLike = {
    register(route) {
      routes.set(route.path, route.handler as never)
      return () => { routes.delete(route.path) }
    },
  }
  const ctx: HostContextLike = {
    logger: { info: (message) => { logs.push(message) }, warn: (message) => { logs.push(message) } },
    effect(execute) {
      const dispose = execute()
      return dispose
    },
    on(_event, listener) {
      listeners.push(listener)
      return () => true
    },
    sessions: {
      get: (id) => sessions.find(session => session.header.id === id),
      list: () => [...sessions],
    },
    webServer,
    get: (name) => services[name],
    inject(deps, callback) {
      if (deps.every(dep => services[dep] !== undefined)) callback(ctx)
    },
  }
  return { ctx, routes, listeners, sessions, logs, services }
}

interface FakeEvent {
  type: string
  seq: number
  time: number
  data: Record<string, unknown>
}

interface FakeSession {
  header: { id: string, cwd: string, agentPreset: string, seedLength: number }
  events: FakeEvent[]
}

function session(id = 's1', cwd = '/repo/a'): FakeSession {
  return { header: { id, cwd, agentPreset: 'standard', seedLength: 0 }, events: [] }
}

/** One step: a message with `input` prompt tokens; optional tool call/result. */
function stepEvents(
  seq: number,
  time: number,
  turn: number,
  step: number,
  input: number,
  tool?: { name: string, result: string },
): FakeEvent[] {
  const events: FakeEvent[] = [
    { type: 'step/start', seq, time, data: { turn, step } },
    {
      type: 'assistant/message',
      seq: seq + 1,
      time: time + 1,
      data: {
        turn,
        step,
        message: { role: 'assistant', content: [], source: { kind: 'model', provider: 'test', model: 'm' } },
        usage: { inputTokens: input, outputTokens: 0 },
      },
    },
  ]
  if (tool !== undefined) {
    events.push(
      { type: 'tool/call', seq: seq + 2, time: time + 2, data: { turn, step, name: tool.name, callId: 'c1' } },
      { type: 'tool/result', seq: seq + 3, time: time + 3, data: { turn, step, callId: 'c1', content: tool.result } },
      { type: 'step/end', seq: seq + 4, time: time + 4, data: { turn, step } },
    )
  } else {
    events.push({ type: 'step/end', seq: seq + 2, time: time + 2, data: { turn, step } })
  }
  return events
}

const PRICE: PriceRule[] = [{
  provider: 'test', model: 'm', currency: 'USD',
  perMillion: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 },
  effectiveFrom: '2026-01-01',
}]

async function summary(
  routes: Harness['routes'],
  period: 'day' | 'month' | 'all' = 'month',
): Promise<any> {
  const { res, state } = fakeResponse()
  await routes.get('/dsh-costacean/api/summary')!(
    fakeRequest('GET', `/dsh-costacean/api/summary?period=${period}`),
    res,
  )
  return JSON.parse(state.body)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('plugin dependencies', () => {
  it('hard-injects only services the target host actually publishes', () => {
    // rc.5 never provides `connection`, and persistence is optional. A hard
    // inject on either leaves the fiber PENDING: installed and silent.
    expect(inject).toEqual(['webServer', 'sessions'])
  })
})

describe('host folding', () => {
  it('produces the same summary and byTool whether events arrive once or one at a time', async () => {
    const time = Date.now()
    const events = [
      ...stepEvents(0, time, 0, 0, 100, { name: 'grep', result: 'x'.repeat(300) }),
      ...stepEvents(5, time + 5, 0, 1, 1_000_000),
    ]

    // One-shot: the session exists before apply, so the boot fold sees the log.
    const oneShot = harness()
    const existing = session()
    existing.events.push(...events)
    oneShot.sessions.push(existing)
    apply(oneShot.ctx, { prices: PRICE, timezone: 'UTC' })
    const once = await summary(oneShot.routes)

    // Incremental: apply first, then deliver the same log event by event.
    const incremental = harness()
    apply(incremental.ctx, { prices: PRICE, timezone: 'UTC' })
    const live = session()
    incremental.sessions.push(live)
    for (const event of events) {
      live.events.push(event)
      incremental.listeners[0]!(live, event)
    }
    const stepwise = await summary(incremental.routes)

    expect(stepwise).toEqual(once)
    expect(stepwise.byTool).toEqual([{ key: 'grep', cents: 100, tokens: 999_900 }])
    expect(stepwise.totalCents).toBe(100)
  })

  it('drops the oldest whole turn when a session exceeds the record cap', async () => {
    const time = Date.now()
    const h = harness()
    const live = session()
    live.events.push(
      ...stepEvents(0, time, 0, 0, 1_000_000),
      ...stepEvents(3, time + 10, 1, 0, 1_000_000),
      ...stepEvents(6, time + 20, 2, 0, 1_000_000),
    )
    h.sessions.push(live)
    apply(h.ctx, { prices: PRICE, timezone: 'UTC', maxRecordsPerSession: 2 })
    const result = await summary(h.routes)
    // Turn 0 was evicted; the two newest turns remain (100 cents each).
    expect(result.totalCents).toBe(200)
  })

  it('recomputes the day window after midnight instead of reusing yesterday', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))
    const h = harness()
    const live = session()
    live.events.push(...stepEvents(0, Date.now(), 0, 0, 1_000_000))
    h.sessions.push(live)
    apply(h.ctx, { prices: PRICE, timezone: 'UTC' })

    expect((await summary(h.routes, 'day')).totalCents).toBe(100)
    vi.setSystemTime(new Date('2026-06-02T00:05:00Z'))
    expect((await summary(h.routes, 'day')).totalCents).toBe(0)
    expect((await summary(h.routes, 'month')).totalCents).toBe(100)
    // The all-history window keeps the day timeline the heatmap folds its
    // week/month/year views from.
    const all = await summary(h.routes, 'all')
    expect(all.byDay.map((day: { key: string }) => day.key)).toEqual(['2026-06-01'])
    expect(all.byDay[0].cents).toBe(100)
  })

  it('ignores an unusable session event instead of throwing into the emitter', async () => {
    const h = harness()
    apply(h.ctx, { prices: PRICE, timezone: 'UTC', stateFile: false })
    const listener = h.listeners[0]!
    // A probe may emit `session/event` with no payload; the listener must not
    // throw, or every other plugin's handler in the same emit loop is skipped.
    expect(() => listener({ header: { id: 's1', cwd: '/r', agentPreset: 'standard', seedLength: 0 } }, undefined)).not.toThrow()
    expect(() => listener(undefined, { seq: 0 })).not.toThrow()
    expect(() => listener({}, {})).not.toThrow()
    expect((await summary(h.routes)).totalCents).toBe(0)
  })

  it('drops records older than the cleared watermark', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))
    const h = harness()
    const live = session()
    live.events.push(...stepEvents(0, Date.now() - 60_000, 0, 0, 1_000_000))
    h.sessions.push(live)
    apply(h.ctx, { prices: PRICE, timezone: 'UTC', stateFile: false })
    expect((await summary(h.routes)).totalCents).toBe(100)

    const { res, state } = fakeResponse()
    await h.routes.get('/dsh-costacean/api/records/clear')!(fakeRequest('POST', '/dsh-costacean/api/records/clear'), res)
    expect(state.status).toBe(200)
    expect(JSON.parse(state.body).cleared).toBe(1)
    expect((await summary(h.routes)).totalCents).toBe(0)

    vi.setSystemTime(new Date('2026-06-01T12:05:00Z'))
    for (const event of stepEvents(5, Date.now(), 1, 0, 1_000_000)) {
      live.events.push(event)
      h.listeners[0]!(live, event)
    }
    expect((await summary(h.routes)).totalCents).toBe(100)
  })
})

describe('cold backfill', () => {
  it('keeps the good session when one artifact fails and warns for it', async () => {
    const time = Date.now()
    const h = harness()
    const good = session('good')
    h.services.sessionPersistence = {
      list: async () => [
        { id: 'good', cwd: '/repo/good', agentPreset: 'standard', seedLength: 0 },
        { id: 'bad', cwd: '/repo/bad', agentPreset: 'standard', seedLength: 0 },
        { id: 'missing', cwd: '/repo/missing', agentPreset: 'standard', seedLength: 0 },
      ],
      inspect: async (id: string) => {
        if (id === 'bad') throw new Error('corrupt artifact')
        if (id === 'missing') return undefined
        return { meta: good.header, events: stepEvents(0, time, 0, 0, 1_000_000) }
      },
    }
    apply(h.ctx, { prices: PRICE, timezone: 'UTC' })
    await new Promise(resolve => setTimeout(resolve, 20))

    expect((await summary(h.routes)).totalCents).toBe(100)
    expect(h.logs.some(line => line.includes('could not backfill session "bad"'))).toBe(true)
  })

  it('loads without a persistence service and reports live sessions only', async () => {
    const time = Date.now()
    const h = harness()
    const live = session()
    live.events.push(...stepEvents(0, time, 0, 0, 1_000_000))
    h.sessions.push(live)
    expect(() => apply(h.ctx, { prices: PRICE, timezone: 'UTC' })).not.toThrow()
    expect((await summary(h.routes)).totalCents).toBe(100)
  })

  // rc.5's service has no `inspect`/`load`: it lists `{ header }` snapshots and
  // reads a log through `open(id, 'read')`. Without this path every restart
  // would show only live sessions — the reported "history is gone" symptom.
  it('backfills through rc.5 snapshots and read handles', async () => {
    const time = Date.now()
    const h = harness()
    const closed: string[] = []
    h.services.sessionPersistence = {
      list: async () => [
        { header: { id: 'cold', cwd: '/repo/cold', agentPreset: 'standard', seedLength: 0 }, revision: 1 },
      ],
      open: async (id: string, access: string) => {
        expect(access).toBe('read')
        return {
          read: async () => ({ events: stepEvents(0, time, 0, 0, 1_000_000), eventState: 'owned' }),
          close: async () => { closed.push(id) },
        }
      },
    }
    apply(h.ctx, { prices: PRICE, timezone: 'UTC' })
    await new Promise(resolve => setTimeout(resolve, 20))

    expect((await summary(h.routes)).totalCents).toBe(100)
    expect(closed).toEqual(['cold'])
  })

  it('skips a stored session that is already live', async () => {
    const time = Date.now()
    const h = harness()
    const live = session('live')
    live.events.push(...stepEvents(0, time, 0, 0, 1_000_000))
    h.sessions.push(live)
    const opened: string[] = []
    h.services.sessionPersistence = {
      list: async () => [{ header: live.header }],
      open: async (id: string) => {
        opened.push(id)
        return { read: async () => ({ events: [] }), close: async () => {} }
      },
    }
    apply(h.ctx, { prices: PRICE, timezone: 'UTC' })
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(opened).toEqual([])
    expect((await summary(h.routes)).totalCents).toBe(100)
  })
})
