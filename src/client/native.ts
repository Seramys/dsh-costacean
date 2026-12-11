/**
 * Whether the host exposes a native panel surface (`sidebar.panellist`).
 *
 * The flag is written by the registration in `index.ts` when that declaration
 * appears or collapses, and read at render time by two consumers: the footer
 * copy and the overlay seat. It is an observable object rather than a bare
 * boolean because the declaration can change while the plugin is loaded, and a
 * mounted component must not keep a stale answer. One object per registration
 * keeps two loaded instances (or two tests) from reading each other's state.
 */

/** A small observable boolean shared by the footer entry and the overlay. */
export interface NativePanelState {
  /** The current answer, valid at render time. */
  isPresent(): boolean
  /** Record a new answer; subscribers are notified only on a change. */
  setPresent(present: boolean): void
  /** Observe changes; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void
}

/** Create an independent native-panel state, initially absent. */
export function createNativePanelState(): NativePanelState {
  let present = false
  const listeners = new Set<() => void>()
  return {
    isPresent: () => present,
    setPresent(next: boolean): void {
      if (present === next) return
      present = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

/**
 * The state a standalone `CostOverlay` reads when its registration passes none
 * (tests render it directly). The real registration always supplies its own.
 */
export const detachedNativePanel: NativePanelState = createNativePanelState()
