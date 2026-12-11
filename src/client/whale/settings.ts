/**
 * Whale preferences: a module-level object plus a minimal subscription.
 *
 * The settings page writes through {@link setWhaleEnabled}; the dock subscribes
 * with {@link subscribeWhalePrefs} so an already-mounted pet appears or
 * disappears the moment the switch flips. No state library, no host service —
 * the plugin must also work on hosts that expose neither. Preferences persist
 * in `localStorage` as one small JSON object (`dsh-costacean.whale`).
 */
import { readStoredJson, writeStored } from '../storage.ts'

const PREFS_KEY = 'dsh-costacean.whale'
export interface WhalePrefs {
  /** Whether the input-dock pet renders at all. Default on. */
  enabled: boolean
  /**
   * Motion strength. `full` runs every reaction, `subtle` keeps only the CSS
   * breathing (no frame loop, no spray/blink/swim), `off` behaves exactly like
   * `prefers-reduced-motion: reduce`.
   */
  motion: MotionLevel
}

/** Motion strengths the appearance settings offer. */
export type MotionLevel = 'full' | 'subtle' | 'off'

/** Read the stored prefs; each field is validated independently. */
function readPrefs(): WhalePrefs {
  const raw = readStoredJson(PREFS_KEY)
  const record = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {}
  const motion = record.motion
  return {
    enabled: record.enabled !== false,
    motion: motion === 'subtle' || motion === 'off' ? motion : 'full',
  }
}

export const whalePrefs: WhalePrefs = readPrefs()

const listeners = new Set<(prefs: WhalePrefs) => void>()

/** Mirror the live object after every change. */
function persist(): void {
  writeStored(PREFS_KEY, JSON.stringify(whalePrefs))
}

/**
 * Turn the dock on or off and notify every subscriber.
 * @param enabled - the new preference.
 */
export function setWhaleEnabled(enabled: boolean): void {
  if (whalePrefs.enabled === enabled) return
  whalePrefs.enabled = enabled
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Set the motion strength and notify every subscriber.
 * @param motion - `full`, `subtle` or `off`; unknown values are ignored.
 */
export function setWhaleMotion(motion: MotionLevel): void {
  if (motion !== 'full' && motion !== 'subtle' && motion !== 'off') return
  if (whalePrefs.motion === motion) return
  whalePrefs.motion = motion
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Subscribe to preference changes.
 * @param listener - called with the live prefs object after every change.
 * @returns the unsubscribe function.
 */
export function subscribeWhalePrefs(listener: (prefs: WhalePrefs) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
