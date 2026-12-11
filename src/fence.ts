/**
 * Request fence: the Host/Origin check for the plugin's own routes.
 *
 * ## Why a private fence
 *
 * The harness `/api` trust check is a DNS-rebinding and cross-site defense, not
 * authentication, and a third-party plugin route does not inherit it. This
 * module re-implements the same two checks for `/dsh-costacean/api/*`:
 *
 * - **Host** (rebinding): the browser fills Host from the URL it believes it
 *   is talking to, so a rebound page carries the attacker's domain even though
 *   the socket lands here. Loopback names and IPs are always ours; a
 *   non-loopback authority is only ourselves when the deployment declared it
 *   in `trustedHosts`.
 * - **Origin** (cross-site): when a browser attaches an Origin it must be the
 *   same authority as Host. The literal `null` (sandboxed iframes, `file:`
 *   pages) is an opaque origin and is refused.
 *
 * Writes are stricter: a write always requires a loopback Host, whatever
 * `trustedHosts` says. Trusted hosts are a DNS-rebinding fence, not an
 * identity, so a LAN browser must never be able to change prices or budgets.
 *
 * ## Fail-closed async verdicts
 *
 * Newer hosts expose `ctx.connection.admit(req)`, whose verdict can be a plain
 * object (`{ rejection }`) or, accidentally, a promise. A promise cannot be
 * awaited at a synchronous route boundary without turning the fence into a
 * race, so {@link admitAsync} refuses every thenable. Any shape it does not
 * positively understand is also a rejection: a route that cannot prove the
 * request is allowed must not serve it.
 */

/** The request facts the fence reads; Node and Fetch headers both fit. */
export interface FenceRequest {
  headers: Record<string, string | string[] | undefined>
}

export type AdmissionMode = 'read' | 'write'

const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set([
  '127.0.0.1',
  'localhost',
  '[::1]',
  '::1',
])

/** Normalized URL of a `host[:port]` authority, or undefined when unparsable. */
function parseAuthority(authority: string): URL | undefined {
  try {
    // `http:` is a WHATWG special scheme: the result has a non-empty hostname
    // or parsing throws, so the caller never sees a half-valid authority.
    return new URL(`http://${authority}`)
  } catch {
    return undefined
  }
}

/**
 * Whether the raw value was exactly a bare authority. WHATWG parsing happily
 * rewrites `user@host`, `host/path`, `host?x`, and surrounds whitespace; none
 * of those are authority values on the wire, so accepting their parsed
 * hostname would silently widen a grant or a fence.
 */
function isBareAuthority(raw: string, url: URL): boolean {
  return raw === raw.trim()
    && url.username === ''
    && url.password === ''
    && url.pathname === '/'
    && url.search === ''
    && url.hash === ''
}

/** Lowercase header lookup that also accepts Node's `string[]` values. */
function header(headers: FenceRequest['headers'], name: string): string | undefined {
  const direct = headers[name]
  const value = direct !== undefined ? direct : headerFold(headers, name)
  if (Array.isArray(value)) return value[0]
  return value
}

function headerFold(headers: FenceRequest['headers'], name: string): string | string[] | undefined {
  const wanted = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) return headers[key]
  }
  return undefined
}

/**
 * Canonical form of a parsed authority: `hostname` when no port was written,
 * else `hostname:port`. The port is judged from URL parses under both special
 * schemes (their default ports differ, so `:80` and `:443` still count as
 * explicit), never from the raw string, where WHATWG trimming would misread
 * shapes like `host:port ` as port-less.
 */
function canonicalAuthority(entry: string, entryUrl: URL): string {
  const port = entryUrl.port !== '' ? entryUrl.port : new URL(`https://${entry}`).port
  return port === '' ? entryUrl.hostname : `${entryUrl.hostname}:${port}`
}

/**
 * Whether a request authority matches a `trustedHosts` entry. An entry with an
 * explicit port matches that exact authority; a port-less entry matches the
 * hostname on any port (the shape the CLI derives for IP-literal LAN serving,
 * where the bound port may be OS-assigned).
 */
function isTrustedAuthority(hostUrl: URL, trustedHosts: readonly string[]): boolean {
  return trustedHosts.some((entry) => {
    const entryUrl = parseAuthority(entry)
    if (entryUrl === undefined || !isBareAuthority(entry, entryUrl)) return false
    return canonicalAuthority(entry, entryUrl) === entryUrl.hostname
      ? entryUrl.hostname === hostUrl.hostname
      : entryUrl.host === hostUrl.host
  })
}

/** Whether a normalized hostname names the local loopback authority. */
function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase())
}

/**
 * Whether a raw Host header names the local loopback authority.
 * @param hostHeader - the `host` header (`127.0.0.1:3080`, `[::1]:3080`, …).
 * @returns true for a loopback hostname; false for LAN names, malformed
 *   authorities, and a missing header.
 */
export function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (hostHeader === undefined || hostHeader.trim() === '') return false
  // Host headers for IPv6 are bracketed on the wire; accept the bare form too
  // because it is a natural spelling and cannot be a valid host:port otherwise.
  if (hostHeader.trim() === '::1') return true
  const authority = parseAuthority(hostHeader.trim())
  return authority !== undefined && isLoopbackHostname(authority.hostname)
}

/**
 * Decide whether one request may reach a plugin route.
 * @param req - request headers (Host is mandatory).
 * @param mode - `write` requires loopback; `read` also accepts a declared
 *   trusted authority.
 * @param trustedHosts - non-loopback authorities this deployment serves:
 *   exact `host:port`, or port-less `host` matching any port.
 * @returns true only when the Host is ours and any attached Origin is the
 *   same authority.
 */
export function admit(req: FenceRequest, mode: AdmissionMode, trustedHosts: readonly string[]): boolean {
  const host = header(req.headers, 'host')
  if (host === undefined || host.trim() === '') return false
  const trimmedHost = host.trim()
  const hostUrl = parseAuthority(trimmedHost)
  if (hostUrl === undefined || !isBareAuthority(trimmedHost, hostUrl)) return false

  const loopback = isLoopbackHostname(hostUrl.hostname)
  // Writes never leave this machine, even on a trusted-host deployment.
  if (mode === 'write') {
    if (!loopback) return false
  } else if (!loopback && !isTrustedAuthority(hostUrl, trustedHosts)) {
    return false
  }

  // Cross-site marker: modern browsers label the initiator relationship on
  // every fetch; an explicit cross-site marker is refused regardless of Origin.
  if (header(req.headers, 'sec-fetch-site') === 'cross-site') return false

  // Origin fence: when a browser attaches an Origin it must be exactly this
  // authority (compared through the same normalization as the Host). Absent
  // Origin is fine — the Host fence above already bound the request.
  const origin = header(req.headers, 'origin')
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

/**
 * Whether a host verdict is a thenable (an object or function with `then`).
 * A getter that throws is treated as a thenable: it cannot be proven
 * synchronous, so callers must fail closed.
 */
export function isThenable(value: unknown): boolean {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return false
  try {
    return typeof (value as { then?: unknown }).then === 'function'
  } catch {
    return true
  }
}

/**
 * Interpret a host admission verdict synchronously.
 *
 * Accepted shapes are a boolean, or a plain object where the presence of a
 * `rejection` property means "refused". Everything else — a promise, a
 * thrower, `null`, an array — is `false`.
 * @param verdict - the value returned by `ctx.connection.admit(req)`.
 * @returns whether the request is admitted.
 */
export function admitAsync(verdict: unknown): boolean {
  if (isThenable(verdict)) return false
  if (typeof verdict === 'boolean') return verdict
  if (verdict !== null && typeof verdict === 'object' && !Array.isArray(verdict)) {
    return !('rejection' in verdict)
  }
  return false
}
