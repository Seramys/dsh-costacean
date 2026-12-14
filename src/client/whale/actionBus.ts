/**
 * Action broadcast: the card asks every whale surface to play a clip.
 *
 * The card and the pond are separate subtrees (the pond lives in the hero
 * frame, the card is portalled from the composer dock), so a prop chain would
 * have to thread through the host's layout. A tiny module-level bus keeps the
 * two decoupled: the card publishes, every mounted surface subscribes.
 *
 * Scope:
 * - `'all'` plays on every pet.
 * - a pet id plays on that pet only.
 *
 * Listeners are synchronous and must not throw; a failing surface must not stop
 * the others from animating.
 */
import type { WhaleAction } from './frames.ts'

/** Who an action plays on. */
export type ActionTarget = 'all' | (string & {})

type Listener = (action: WhaleAction, target: ActionTarget) => void

const listeners = new Set<Listener>()

/** The dock's pet button is hidden on the home, so the pond asks for the card
 *  through this channel instead of a prop chain across the host's layout. */
export const PET_CARD_EVENT = 'dsh-costacean:petcard'

/** Ask the dock to open its pet card. */
export function requestPetCard(): void {
  if (typeof window === 'undefined' || typeof window.Event !== 'function') return
  window.dispatchEvent(new window.Event(PET_CARD_EVENT))
}

/**
 * Play an action everywhere (or on one pet).
 * @param action - the clip to play.
 * @param target - `'all'` or a pet id.
 */
export function broadcastAction(action: WhaleAction, target: ActionTarget = 'all'): void {
  for (const listener of listeners) {
    try {
      listener(action, target)
    } catch {
      // One broken surface must not silence the rest.
    }
  }
}

/**
 * Subscribe to broadcasts.
 * @param listener - called for every broadcast.
 * @returns the unsubscribe function.
 */
export function subscribeAction(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
