/**
 * The frame-wide overlay seat for hosts without a native panel.
 *
 * `sidebar.footer.action` is registered unconditionally (see `index.ts`), so on
 * a host with neither `sidebar.panellist` nor `main` it is the only way into the
 * plugin. This component is what that button opens: it registers into
 * `shell.overlay` (a root-scoped list slot that exists wherever the layout frame
 * does), listens for `dsh-costacean:open`, and mounts the panel's floating form.
 *
 * Keeping the listener here rather than inside `CostPanel` matters: the panel's
 * `main` seat does not exist on those hosts, so a listener owned by it would
 * never be attached and the footer would dispatch into the void.
 *
 * ## Why it stands down when a native panel exists
 *
 * A host may declare `sidebar.panellist`, `main` **and** `shell.overlay`. There
 * the native panel is the real surface and the footer merely opens it (the host
 * handles that); a second floating copy would be a duplicate. So the overlay
 * only subscribes to `dsh-costacean:open` while no native panel is registered, and
 * renders nothing otherwise. The flag is observed rather than sampled once: a
 * panellist declared after activation must retire the overlay immediately.
 */
import { useEffect, useState } from 'react'
import { useNativePanel } from '../hooks.ts'
import { detachedNativePanel } from '../native.ts'
import type { NativePanelState } from '../native.ts'
import { CostPanel } from './CostPanel.tsx'

/** DOM event the footer shortcut dispatches (declared in `../index.ts`). */
export const OPEN_EVENT = 'dsh-costacean:open'

/** Props the overlay seat receives from the registration. */
export interface CostOverlayProps {
  /** The registration's native-panel flag; absent when rendered standalone. */
  nativePanel?: NativePanelState
}

/** The overlay entry: closed until the footer opens it, absent under a native panel. */
export function CostOverlay({ nativePanel = detachedNativePanel }: CostOverlayProps = {}) {
  const [open, setOpen] = useState(false)
  const native = useNativePanel(nativePanel)

  useEffect(() => {
    if (native) return undefined
    const show = (): void => { setOpen(true) }
    window.addEventListener(OPEN_EVENT, show)
    return () => { window.removeEventListener(OPEN_EVENT, show) }
  }, [native])

  useEffect(() => {
    if (!open) return undefined
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => { window.removeEventListener('keydown', closeOnEscape) }
  }, [open])

  if (native || !open) return null
  return <CostPanel surface="main" elevated onClose={() => { setOpen(false) }} />
}
