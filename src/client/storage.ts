/**
 * Tiny, failure-proof localStorage helpers for the plugin's own preferences.
 *
 * Storage can throw (Safari private mode, a disabled-storage policy, a test
 * environment with a stub), and a preference is never worth breaking a render
 * over. Every read falls back to `undefined` and every write is best-effort;
 * the in-memory value stays authoritative for the session either way.
 */

/** Read one string key, or undefined when storage is absent/throwing. */
export function readStored(key: string): string | undefined {
  if (typeof localStorage === 'undefined') return undefined
  try {
    return localStorage.getItem(key) ?? undefined
  } catch {
    return undefined
  }
}

/** Write one string key. A full/blocked store is silently ignored. */
export function writeStored(key: string, value: string): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(key, value)
  } catch {
    // The in-memory preference still applies until the tab reloads.
  }
}

/** Remove one key, when the store supports it. */
export function clearStored(key: string): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(key)
  } catch {
    // Nothing persisted to remove.
  }
}

/** Read and JSON-parse one key; any parse failure is a miss. */
export function readStoredJson(key: string): unknown {
  const raw = readStored(key)
  if (raw === undefined) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}
