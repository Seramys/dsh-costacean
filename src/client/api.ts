/**
 * Typed client for the host's `/dsh-costacean/api/*` routes.
 *
 * Every call sends `credentials: 'same-origin'` (the routes fence writes to
 * loopback and require a same-origin `Origin`) and never caches (the routes
 * send `cache-control: no-store`; the request mirror keeps intermediaries from
 * serving a stale account of spend). A non-2xx response becomes a
 * {@link CostApiError} carrying the HTTP status, so callers can distinguish
 * a forbidden/fenced write from malformed input without parsing prose.
 */
import type { BudgetRule } from '../budget.ts'
import type {
  Analysis,
  InsightMeta,
  SessionDetail,
  SessionRow,
  ToolDetail,
  ToolRow,
} from '../insights.ts'
import type { PriceRule } from '../pricebook.ts'
import type { Summary } from '../rollup.ts'

const API_BASE = '/dsh-costacean/api'

/** A failed request; `status` is 0 when the request never reached the host. */
export class CostApiError extends Error {
  /** HTTP status, or 0 for a transport failure. */
  readonly status: number

  /**
   * @param status - HTTP status, or 0 for a transport failure.
   * @param message - server-provided error text when available.
   */
  constructor(status: number, message: string) {
    super(message)
    this.name = 'CostApiError'
    this.status = status
  }
}

/** The successful write acknowledgement shared by both rule endpoints. */
export interface RuleWriteResult {
  ok: true
  count: number
}

/** Read the route's `{ error }` body; absent or malformed means no detail. */
async function errorDetail(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json()
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
      return body.error
    }
  } catch {
    // Non-JSON error bodies are possible (a proxy, an empty response).
  }
  return undefined
}

/**
 * One JSON request against the plugin's API.
 * @param path - path suffix below `/dsh-costacean/api`.
 * @param init - optional method and already-serialized body.
 * @returns the parsed JSON response.
 * @throws CostApiError on transport failure or any non-2xx response.
 */
async function request<T>(path: string, init?: { method: 'PUT' | 'POST'; body?: string }): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (init?.body !== undefined) headers['content-type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...(init === undefined ? {} : { method: init.method, body: init.body }),
      headers,
    })
  } catch (error) {
    throw new CostApiError(
      0,
      `dsh-costacean request failed: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  if (!response.ok) {
    const detail = await errorDetail(response)
    throw new CostApiError(response.status, detail ?? `dsh-costacean request failed with ${response.status}`)
  }
  try {
    return await response.json() as T
  } catch (error) {
    // A 2xx with a truncated/non-JSON body is still a protocol failure; keep
    // callers on the CostApiError contract instead of leaking a SyntaxError.
    throw new CostApiError(
      response.status,
      `dsh-costacean response was not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

/**
 * Read one aggregate window.
 * @param period - `day` for today, `all` for the full retained history (the
 * heatmap folds it into its own week/month/year buckets), `month` (the route
 * default) for this month.
 * @returns the summary for that window.
 */
export async function fetchSummary(period?: 'day' | 'month' | 'all'): Promise<Summary> {
  const query = period === undefined ? '' : `?period=${period}`
  return await request<Summary>(`/summary${query}`)
}

/** Read the active price-rule set. */
export async function fetchPrices(): Promise<PriceRule[]> {
  return await request<PriceRule[]>('/prices')
}

/** Replace the price-rule set. */
export async function putPrices(rules: readonly PriceRule[]): Promise<RuleWriteResult> {
  return await request<RuleWriteResult>('/prices', { method: 'PUT', body: JSON.stringify(rules) })
}

/** Read the active budget-rule set. */
export async function fetchBudgets(): Promise<BudgetRule[]> {
  return await request<BudgetRule[]>('/budgets')
}

/** Fold the retained timeline into one analysis window. */
export async function fetchAnalysis(from: string, to: string): Promise<Analysis> {
  return await request<Analysis>(`/analysis?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
}

/** The session ledger list, biggest spend first. */
export async function fetchSessions(): Promise<SessionRow[]> {
  return await request<SessionRow[]>('/sessions')
}

/** One session's step ledger. */
export async function fetchSession(id: string): Promise<SessionDetail> {
  return await request<SessionDetail>(`/sessions/${encodeURIComponent(id)}`)
}

/** Tool attribution ranking. */
export async function fetchTools(): Promise<ToolRow[]> {
  return await request<ToolRow[]>('/tools')
}

/** One tool's daily trend and call ledger. */
export async function fetchTool(name: string): Promise<ToolDetail> {
  return await request<ToolDetail>(`/tools/${encodeURIComponent(name)}`)
}

/** Prices/caliber facts for the last page. */
export async function fetchMeta(): Promise<InsightMeta> {
  return await request<InsightMeta>('/meta')
}

/** Replace the budget-rule set. */
export async function putBudgets(rules: readonly BudgetRule[]): Promise<RuleWriteResult> {
  return await request<RuleWriteResult>('/budgets', { method: 'PUT', body: JSON.stringify(rules) })
}

/** The clear route's acknowledgement: how many retained records it hid. */
export interface ClearResult {
  ok: true
  cleared: number
}

/** Hide every retained record that started before now. */
export async function clearRecords(): Promise<ClearResult> {
  return await request<ClearResult>('/records/clear', { method: 'POST' })
}
