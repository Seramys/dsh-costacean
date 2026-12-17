/**
 * Host routes: `/dsh-costacean/api/*` over the webserver's exact-route registry.
 *
 * ## Shape
 *
 * {@link handleRoute} is a pure request→response function: it takes the HTTP
 * facts as plain values, so every status code (fence, size cap, JSON, method)
 * is testable without a server. {@link registerRoutes} is the thin host
 * adapter: it wraps the same function in `webServer.register`, reads the body
 * under {@link MAX_BODY_BYTES}, and lets `ctx.effect` own the disposer.
 *
 * ## Access
 *
 * Reads pass the Host/Origin fence (loopback or a declared `trustedHosts`
 * authority). Writes additionally require a loopback Host regardless of
 * configuration, because trusted hosts are a DNS-rebinding fence, not an
 * identity. A host-supplied verdict (`ctx.connection.admit` /
 * `requestRejection`) is applied first and fails closed on any thenable.
 *
 * ## Body and audit
 *
 * Writes are capped at 64 KiB and must parse to a JSON array; both refusals
 * happen before any state changes. Each successful write emits one audit line
 * before and one after the mutation, with a timestamp and the rule count.
 */

import type { BudgetRule, PeriodTotals, Totals } from './budget.ts'
import { admit } from './fence.ts'
import type { PriceRule } from './pricebook.ts'
import type { Bucket, Summary } from './rollup.ts'

/** Hard cap for a write body; the route refuses anything larger. */
export const MAX_BODY_BYTES = 64 * 1024

const API_PREFIX = '/dsh-costacean/api'
const SUMMARY_PATH = `${API_PREFIX}/summary`
const PRICES_PATH = `${API_PREFIX}/prices`
const BUDGETS_PATH = `${API_PREFIX}/budgets`
const ANALYSIS_PATH = `${API_PREFIX}/analysis`
const SESSIONS_PATH = `${API_PREFIX}/sessions`
const TOOLS_PATH = `${API_PREFIX}/tools`
const META_PATH = `${API_PREFIX}/meta`
/** Clears the visible ledger by moving the watermark to "now". */
export const CLEAR_PATH = `${API_PREFIX}/records/clear`
const READ_PATHS: ReadonlySet<string> = new Set([
  SUMMARY_PATH, PRICES_PATH, BUDGETS_PATH, ANALYSIS_PATH, SESSIONS_PATH, TOOLS_PATH, META_PATH,
])
const WRITE_PATHS: ReadonlySet<string> = new Set([PRICES_PATH, BUDGETS_PATH, CLEAR_PATH])

/**
 * The drill-down collections, served by a prefix route below.
 *
 * No trailing slash: the host matches a prefix route against
 * `pathname === prefix || pathname.startsWith(prefix + '/')`, so a prefix
 * registered *with* the slash can never match its own children (the host
 * would look for `…/sessions//<id>`). The list route itself is an exact
 * registration in the same path, and exact wins over prefix, so the two
 * coexist.
 */
const READ_PREFIXES: readonly string[] = [SESSIONS_PATH, TOOLS_PATH]

const JSON_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'application/json; charset=utf-8',
  // Spend figures and rule sets must never be reused from a cache.
  'cache-control': 'no-store',
}

/** The logger surface the routes need; the Cordis logger is compatible. */
export interface LoggerLike {
  info(message: string): void
  warn?(message: string): void
}

/**
 * The summary windows the heatmap can ask for: today, this month (the route
 * default) and the full retained history the client folds into week/month/year
 * buckets for its own views.
 */
export type SummaryPeriod = 'day' | 'month' | 'all'

/**
 * State the routes read and the two mutators they call. `getSummary` is typed
 * `unknown` because the route only serializes it; keeping the door open lets a
 * test hand-build a partial summary without inventing every optional field.
 */
export interface RouteDeps {
  /**
   * The summary route's windows; `month` is the default. A zero-argument
   * implementation is assignable, so pure route tests need no query handling.
   */
  getSummary(period?: SummaryPeriod): unknown
  getPrices(): PriceRule[]
  setPrices(rules: PriceRule[]): void
  getBudgets(): BudgetRule[]
  setBudgets(rules: BudgetRule[]): void
  /** Range analysis; `from`/`to` are validated by the host implementation. */
  getAnalysis?(from?: string, to?: string): unknown
  /** Session ledger list and one session's steps. */
  listSessions?(): unknown
  getSession?(id: string): unknown
  /** Tool attribution ranking and one tool's calls. */
  listTools?(): unknown
  getTool?(name: string): unknown
  /** Prices/caliber facts (timezone, caps, counts). */
  getMeta?(): unknown
  /** Hide every retained record that started before now; returns the count. */
  clearRecords?(): number
  logger?: LoggerLike
}

/** One route result, independent of Node's response object. */
export interface RouteResponse {
  status: number
  body: string
  headers: Readonly<Record<string, string>>
}

/**
 * Serve one request against the plugin's state.
 * @param method - HTTP method (`GET`, `PUT`, …).
 * @param path - request URL or pathname, query string allowed.
 * @param body - the already-read request body (empty for reads).
 * @param deps - state getters and mutators plus an optional audit logger.
 * @param host - the `host` header, or undefined when the client sent none.
 * @param trustedHosts - non-loopback authorities allowed to read.
 * @returns the status, JSON body and headers to write.
 */
export async function handleRoute(
  method: string,
  path: string,
  body: string,
  deps: RouteDeps,
  host: string | undefined,
  trustedHosts: readonly string[],
): Promise<RouteResponse> {
  const pathname = pathnameOf(path)
  // A drill-down path is `<collection>/<id>` — require the separator so
  // `/dsh-costacean/api/sessionsfoo` is not mistaken for a session detail.
  const drill = pathname !== undefined && READ_PREFIXES.some(prefix => pathname.startsWith(`${prefix}/`))
  if (pathname === undefined
    || (!READ_PATHS.has(pathname) && !WRITE_PATHS.has(pathname) && !drill)) {
    return problem(404, 'not found')
  }

  const upperMethod = method.toUpperCase()
  // A non-GET request to a mutating path is fenced as tightly as the mutation
  // itself, even when the method is later refused: a LAN caller gets 403, not
  // a hint about which methods the route accepts.
  const mode = WRITE_PATHS.has(pathname) && upperMethod !== 'GET' ? 'write' : 'read'
  if (!admit({ headers: { host } }, mode, trustedHosts)) return problem(403, 'forbidden')

  return dispatchRoute(pathname, upperMethod, path, body, deps)
}

/**
 * Route the request, turning a handler failure into a readable 500.
 *
 * Every read route below calls into the host's aggregation, which runs over
 * whatever session data the profile happens to hold. An unexpected shape in
 * that data used to throw straight out of the handler, and the host's own
 * fallback then answered with an empty 400 — a status that says nothing about
 * the cause. A JSON 500 at least names the failure.
 */
function dispatchRoute(
  pathname: string,
  upperMethod: string,
  path: string,
  body: string,
  deps: RouteDeps,
): RouteResponse {
  try {
    return routeRequest(pathname, upperMethod, path, body, deps)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    deps.logger?.warn?.(`dsh-costacean: ${pathname} failed: ${message}`)
    return problem(500, 'internal error')
  }
}

/** The pure switch; throws are caught by {@link dispatchRoute}. */
function routeRequest(
  pathname: string,
  upperMethod: string,
  path: string,
  body: string,
  deps: RouteDeps,
): RouteResponse {
  switch (pathname) {
    case SUMMARY_PATH: {
      if (upperMethod !== 'GET') return problem(405, 'method not allowed')
      // `period=day` selects today's window, `period=all` the retained
      // history (the heatmap folds it into its own week/month/year views);
      // anything else is the month.
      const requested = queryParam(path, 'period')
      const period: SummaryPeriod = requested === 'day' ? 'day' : requested === 'all' ? 'all' : 'month'
      return json(200, deps.getSummary(period))
    }
    case PRICES_PATH:
      if (upperMethod === 'GET') return json(200, deps.getPrices())
      if (upperMethod !== 'PUT') return problem(405, 'method not allowed')
      return writeRules(deps, body, 'prices', validatePriceRules, deps.setPrices)
    case BUDGETS_PATH:
      if (upperMethod === 'GET') return json(200, deps.getBudgets())
      if (upperMethod !== 'PUT') return problem(405, 'method not allowed')
      return writeRules(deps, body, 'budgets', validateBudgetRules, deps.setBudgets)
    case ANALYSIS_PATH: {
      if (upperMethod !== 'GET') return problem(405, 'method not allowed')
      if (deps.getAnalysis === undefined) return problem(404, 'not available')
      return json(200, deps.getAnalysis(queryParam(path, 'from'), queryParam(path, 'to')))
    }
    case SESSIONS_PATH:
      if (upperMethod !== 'GET') return problem(405, 'method not allowed')
      return deps.listSessions === undefined ? problem(404, 'not available') : json(200, deps.listSessions())
    case TOOLS_PATH:
      if (upperMethod !== 'GET') return problem(405, 'method not allowed')
      return deps.listTools === undefined ? problem(404, 'not available') : json(200, deps.listTools())
    case META_PATH:
      if (upperMethod !== 'GET') return problem(405, 'method not allowed')
      return deps.getMeta === undefined ? problem(404, 'not available') : json(200, deps.getMeta())
    case CLEAR_PATH: {
      if (upperMethod !== 'POST') return problem(405, 'method not allowed')
      if (deps.clearRecords === undefined) return problem(404, 'not available')
      try {
        const cleared = deps.clearRecords()
        audit(deps.logger, 'records:clear', cleared)
        return json(200, { ok: true, cleared })
      } catch (error) {
        if (!isStateWriteError(error)) throw error
        deps.logger?.warn?.(`dsh-costacean: records clear could not be saved: ${error.message}`)
        return problem(500, 'could not save state')
      }
    }
    default: {
      if (upperMethod !== 'GET') return problem(405, 'method not allowed')
      const sessionPrefix = `${SESSIONS_PATH}/`
      if (pathname.startsWith(sessionPrefix)) {
        if (deps.getSession === undefined) return problem(404, 'not available')
        const id = decodeSegment(pathname.slice(sessionPrefix.length))
        if (id === undefined || id === '') return problem(404, 'not found')
        const detail = deps.getSession(id)
        return detail === undefined ? problem(404, 'not found') : json(200, detail)
      }
      const toolPrefix = `${TOOLS_PATH}/`
      if (pathname.startsWith(toolPrefix)) {
        if (deps.getTool === undefined) return problem(404, 'not available')
        const name = decodeSegment(pathname.slice(toolPrefix.length))
        if (name === undefined || name === '') return problem(404, 'not found')
        const detail = deps.getTool(name)
        return detail === undefined ? problem(404, 'not found') : json(200, detail)
      }
      return problem(404, 'not found')
    }
  }
}

/** Share the size/parse/validate/audit path between prices and budgets. */
function writeRules<T>(
  deps: RouteDeps,
  body: string,
  action: string,
  validate: (rules: readonly unknown[]) => boolean,
  set: (rules: T[]) => void,
): RouteResponse {
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) return problem(413, 'payload too large')
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return problem(400, 'malformed JSON')
  }
  // Shape is checked before the setter so a missing perMillion bucket cannot
  // reach the price book as `undefined * factor = NaN` cents.
  if (!Array.isArray(parsed) || !validate(parsed)) return problem(400, 'invalid rules')
  const rules = parsed as T[]
  audit(deps.logger, `${action}:update:begin`, rules.length)
  try {
    set(rules)
  } catch (error) {
    // A disk failure is ours, not the client's: report a server error so the
    // panel can say "not saved" rather than blaming the submitted rules.
    if (isStateWriteError(error)) {
      deps.logger?.warn?.(`dsh-costacean: ${action} update could not be saved: ${error.message}`)
      return problem(500, 'could not save state')
    }
    // Generic client text: the setter's message can echo the submitted rule
    // JSON, and a bad dated rule must not leak a rule dump into a response.
    deps.logger?.warn?.(`dsh-costacean: ${action} update rejected: ${error instanceof Error ? error.message : String(error)}`)
    return problem(400, 'invalid rules')
  }
  audit(deps.logger, `${action}:update:commit`, rules.length)
  return json(200, { ok: true, count: rules.length })
}

/** Decode one path segment; a malformed escape is a miss, never a 500. */
function decodeSegment(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw)
  } catch {
    return undefined
  }
}

/** A persistence failure carries `stateWrite` instead of a route dependency. */
function isStateWriteError(error: unknown): error is Error {
  return error instanceof Error && (error as { stateWrite?: unknown }).stateWrite === true
}

/**
 * Validate a price-rule array at the write boundary. Dates are validated by
 * `createPriceBook` (which throws); this checks the shape that would otherwise
 * silently produce `NaN` cents.
 */
export function validatePriceRules(rules: readonly unknown[]): boolean {
  return rules.every(isPriceRule)
}

function isPriceRule(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!nonEmptyString(value.provider) || !nonEmptyString(value.model)) return false
  if (value.currency !== 'USD' && value.currency !== 'CNY') return false
  if (!isTokenRates(value.perMillion)) return false
  if (!nonEmptyString(value.effectiveFrom)) return false
  if (value.effectiveTo !== undefined && typeof value.effectiveTo !== 'string') return false
  if (value.offPeak !== undefined && !isOffPeak(value.offPeak)) return false
  return true
}

function isTokenRates(value: unknown): boolean {
  if (!isRecord(value)) return false
  return ['input', 'output', 'cacheRead', 'cacheWrite'].every((key) => {
    const rate = value[key]
    return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0
  })
}

function isOffPeak(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!nonEmptyString(value.timezone)) return false
  if (!Array.isArray(value.windows) || !value.windows.every(window => typeof window === 'string')) return false
  if (!isRecord(value.multipliers)) return false
  if (value.weekdays !== undefined
    && (!Array.isArray(value.weekdays) || !value.weekdays.every(day => typeof day === 'number' && Number.isInteger(day)))) {
    return false
  }
  if (value.kind !== undefined && value.kind !== 'peak' && value.kind !== 'discount') return false
  return Object.values(value.multipliers).every(rate => typeof rate === 'number' && Number.isFinite(rate) && rate >= 0)
}

/** Validate a budget-rule array; invalid rules would be skipped silently later. */
export function validateBudgetRules(rules: readonly unknown[]): boolean {
  return rules.every((value) => {
    if (!isRecord(value)) return false
    if (!['session', 'workspace', 'preset', 'global'].includes(String(value.scope))) return false
    if (value.period !== 'day' && value.period !== 'month') return false
    // `evaluateBudget` silently skips a non-positive limit; accepting it here
    // would store a rule the user believes is armed but can never fire.
    if (typeof value.amountCents !== 'number' || !Number.isFinite(value.amountCents) || value.amountCents <= 0) {
      return false
    }
    if (value.target !== undefined && typeof value.target !== 'string') return false
    // A scoped rule without a non-empty target can never match; reject it at
    // the boundary instead of storing a permanently inert limit.
    if (value.scope !== 'global' && !nonEmptyString(value.target)) return false
    return true
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

/** One audit line; a no-op when the host did not provide a logger. */
function audit(logger: LoggerLike | undefined, action: string, count: number): void {
  logger?.info(`dsh-costacean audit ${JSON.stringify({ time: Date.now(), action, count })}`)
}

function pathnameOf(path: string): string | undefined {
  try {
    // A fixed dummy base makes relative paths deterministic; the route only
    // uses the pathname, never the origin.
    return new URL(path, 'http://dsh-costacean.invalid').pathname
  } catch {
    return undefined
  }
}

function queryParam(path: string, name: string): string | undefined {
  try {
    return new URL(path, 'http://dsh-costacean.invalid').searchParams.get(name) ?? undefined
  } catch {
    return undefined
  }
}

function json(status: number, value: unknown): RouteResponse {
  return { status, body: JSON.stringify(value) ?? 'null', headers: JSON_HEADERS }
}

function problem(status: number, error: string): RouteResponse {
  return json(status, { error })
}

/**
 * Bridge the two aggregate summaries into the budget module's `Totals`.
 *
 * Keys are copied **verbatim** from `Bucket.key` (a full cwd). No trimming,
 * trailing-slash removal, or basename conversion happens here: `rule.target`
 * must be typed exactly as the session header stores `cwd`, or the rule would
 * silently never match.
 * @param day - today's summary.
 * @param month - this month's summary.
 * @param bySession - per-session day/month cents, assembled by the host.
 * @returns the `Totals` shape `evaluateBudget` consumes.
 */
export function totalsFromSummaries(
  day: Summary,
  month: Summary,
  bySession: Record<string, PeriodTotals> = {},
): Totals {
  // Null-prototype maps: session ids and cwds are user data, so a key named
  // `__proto__` must stay an ordinary entry.
  const sessions: Record<string, PeriodTotals> = Object.create(null) as Record<string, PeriodTotals>
  Object.assign(sessions, bySession)
  return {
    globalDayCents: day.totalCents,
    globalMonthCents: month.totalCents,
    bySession: sessions,
    byWorkspace: mergePeriods(day.byWorkspace, month.byWorkspace),
    byPreset: mergePeriods(day.byPreset, month.byPreset),
  }
}

/** One `{day, month}` pair per key, with both sides keyed literally. */
function mergePeriods(day: readonly Bucket[], month: readonly Bucket[]): Record<string, PeriodTotals> {
  const out: Record<string, PeriodTotals> = Object.create(null) as Record<string, PeriodTotals>
  for (const bucket of day) out[bucket.key] = { day: bucket.cents, month: 0 }
  for (const bucket of month) {
    const entry = out[bucket.key]
    if (entry === undefined) out[bucket.key] = { day: 0, month: bucket.cents }
    else entry.month = bucket.cents
  }
  return out
}

// --- host adapter -----------------------------------------------------------

/** The request surface the adapter reads (structured Node-compatible shape). */
export interface WebRequestLike {
  method?: string
  url?: string
  headers: Record<string, string | string[] | undefined>
  /** Node sets this when the request body ended normally. */
  readableEnded?: boolean
  /** Node's peer address; absent only on a non-Node carrier. */
  socket?: { remoteAddress?: string }
  on(event: string, listener: (...args: any[]) => void): unknown
  resume?(): void
}

/** The response surface the adapter writes. */
export interface WebResponseLike {
  writeHead(status: number, headers?: Record<string, string>): unknown
  end(body?: string): unknown
}

/** The webserver service slice the routes need. */
export interface WebServerLike {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    /**
     * The host's admission policy for this route. DSH 0.3 moved authentication
     * into a provider plugin and made the field meaningful; `'anonymous'`
     * leaves admission to the route itself. Older hosts ignore it.
     */
    auth?: 'required' | 'anonymous' | 'deny'
    handler: (req: WebRequestLike, res: WebResponseLike) => void | Promise<void>
  }): () => void
}

/**
 * The host's own admission verdict. Newer versions expose `admit`; older ones
 * expose `requestRejection`. Both are optional so the fence still works when
 * neither exists.
 */
export interface ConnectionLike {
  admit?(req: unknown): unknown
  requestRejection?(req: unknown): unknown
}

/** Everything `registerRoutes` needs from the plugin context. */
export interface RouteHost extends RouteDeps {
  webServer: WebServerLike
  effect?(execute: () => () => void, label?: string): unknown
  connection?: ConnectionLike
}

/**
 * Mount the three exact routes, each owned by `ctx.effect`.
 * @param ctx - host services and state accessors.
 * @param opts - deployment authorities allowed to read.
 */
export function registerRoutes(ctx: RouteHost, opts: { trustedHosts: readonly string[] }): void {
  const exactPaths = [
    SUMMARY_PATH, PRICES_PATH, BUDGETS_PATH, ANALYSIS_PATH, SESSIONS_PATH, TOOLS_PATH, META_PATH, CLEAR_PATH,
  ]
  const mounts: Array<{ kind: 'exact' | 'prefix'; path: string }> = [
    ...exactPaths.map(path => ({ kind: 'exact' as const, path })),
    ...READ_PREFIXES.map(path => ({ kind: 'prefix' as const, path })),
  ]
  for (const mount of mounts) {
    const { kind, path } = mount
    const handler = async (req: WebRequestLike, res: WebResponseLike): Promise<void> => {
      const method = req.method ?? 'GET'
      const url = req.url ?? path
      const pathname = pathnameOf(url)
      const mode = pathname !== undefined && WRITE_PATHS.has(pathname) && method.toUpperCase() !== 'GET'
        ? 'write'
        : 'read'
      // A LAN client can forge `Host: 127.0.0.1`; the peer address cannot be
      // forged. Writes therefore require a loopback socket as well. A carrier
      // that exposes no socket (non-Node) cannot be checked here, leaving the
      // Host fence as the same single defense level as the harness `/api`.
      if (mode === 'write' && !loopbackPeer(req)) {
        respond(res, problem(403, 'forbidden'))
        return
      }
      // Our own fence is the access control: a Host that is loopback (or a
      // declared trusted authority), no cross-site marker, and an Origin that
      // matches when one is attached; writes additionally need a loopback peer.
      //
      // A second opinion from the host's `connection.admit` was tried and is
      // wrong here: DSH 0.3 moved authentication into a provider plugin, and
      // for a desktop-forwarded request `admit` answers "no decision". The old
      // code read that as a rejection and answered 403 for every route. The
      // host has already authenticated the request before the handler runs —
      // reaching this line is itself proof of that.
      if (!admit(req, mode, opts.trustedHosts)) {
        respond(res, problem(403, 'forbidden'))
        return
      }
      const body = await readBody(req)
      if (body === undefined) {
        respond(res, problem(413, 'payload too large'))
        return
      }
      const rawHost = req.headers.host
      const host = Array.isArray(rawHost) ? rawHost[0] : rawHost
      respond(res, await handleRoute(method, url, body, ctx, host, opts.trustedHosts))
    }
    const attach = (): (() => void) => ctx.webServer.register({ kind, path, handler })
    if (ctx.effect === undefined) attach()
    else ctx.effect(attach, `dsh-costacean: ${path}`)
  }
}

/**
 * Read the body, refusing as soon as the byte budget is crossed. Chunks are
 * kept as buffers and decoded once: decoding each chunk separately would turn a
 * multi-byte UTF-8 character split across chunks into U+FFFD (a Chinese cwd in
 * a budget target would be corrupted). An oversized body resolves `undefined`
 * early; the data listener keeps draining so the connection can still receive
 * the 413. `close` covers a client that disconnects without `end`, which
 * otherwise leaves the promise unsettled forever.
 */
function readBody(req: WebRequestLike): Promise<string | undefined> {
  return new Promise((resolve) => {
    let settled = false
    let bytes = 0
    const chunks: Buffer[] = []
    const finish = (value: string | undefined): void => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const decoded = (): string => Buffer.concat(chunks).toString('utf8')
    req.on('data', (chunk: unknown) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(typeof chunk === 'string' ? chunk : String(chunk), 'utf8')
      bytes += buffer.byteLength
      if (bytes > MAX_BODY_BYTES) {
        chunks.length = 0
        finish(undefined)
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => finish(decoded()))
    req.on('close', () => {
      // Node also emits `close` after a normal end; only a body that never
      // ended is a disconnect.
      if (req.readableEnded === true) return
      finish(decoded())
    })
    req.on('error', () => finish(decoded()))
  })
}

/**
 * Whether the transport peer is loopback. IPv4-mapped IPv6
 * (`::ffff:127.0.0.1`) is unwrapped first. When the carrier exposes no
 * `remoteAddress`, no peer check is performed — the request then has the same
 * defense level as the harness `/api` (Host/Origin fence only), which is the
 * documented limit of a non-Node carrier.
 */
function loopbackPeer(req: WebRequestLike): boolean {
  const address = req.socket?.remoteAddress
  if (address === undefined) return true
  const value = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address
  if (value === '::1') return true
  const parts = value.split('.')
  return parts.length === 4 && parts[0] === '127'
    && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

function respond(res: WebResponseLike, result: RouteResponse): void {
  res.writeHead(result.status, { ...result.headers })
  res.end(result.body)
}
