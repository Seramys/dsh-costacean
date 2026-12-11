/**
 * Sidebar icon: the DSHC mark (whale through a ring).
 *
 * The sidebar entry, the panel header badge and any other surface all render
 * {@link DshcLogo}, so the product mark has exactly one definition.
 *
 * ## Active state
 *
 * The host passes `active` to every `sidebar.panellist` icon, true for the
 * panel currently open. A resting entry sits dimmed and the open one comes up
 * to full strength — the same treatment the shell's own entries use, so the
 * plugin's row reads as one of them rather than as a foreign glyph that is
 * always at full contrast.
 */
import { DshcLogo } from './DshcLogo.tsx'

/** Props the sidebar may pass to a panellist icon. */
export interface CostIconProps {
  size?: number
  className?: string | undefined
  /** True when this panel is the one the sidebar has open. */
  active?: boolean | undefined
}

/** Resting opacity: dim enough to recede, bright enough to stay legible. */
const RESTING_OPACITY = 0.55

/**
 * Render the sidebar mark.
 * @param props - pixel size, optional class name, and the host's active flag.
 */
export function CostIcon({ size = 24, className, active }: CostIconProps) {
  return (
    <DshcLogo
      size={size}
      className={className}
      style={{
        opacity: active === true ? 1 : RESTING_OPACITY,
        transition: 'opacity 180ms ease, filter 180ms ease',
      }}
    />
  )
}
