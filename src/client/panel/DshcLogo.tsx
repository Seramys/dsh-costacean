/**
 * The DSHC product mark.
 *
 * This renders the brand artwork itself — the violet ring with the whale cut
 * into its opening — not a redrawn approximation. The bitmap ships inline as
 * a data URI (see `logo.ts`) because the client bundle is a single module the
 * shell loads through its module table: there is no static-asset route behind
 * `dsh-app://`, so an `<img src="./logo.webp">` would not resolve.
 *
 * One component for every surface (sidebar entry, panel header badge), so the
 * mark cannot drift between places.
 */
import type { CSSProperties } from 'react'
import { DSHC_LOGO_DATA_URI } from './logo.ts'

export interface DshcLogoProps {
  size?: number
  className?: string | undefined
  /** Extra inline style, e.g. the sidebar's active/inactive opacity. */
  style?: CSSProperties | undefined
}

/**
 * Render the mark at a square size.
 * @param props - pixel size, an optional class name, and extra inline style.
 */
export function DshcLogo({ size = 24, className, style }: DshcLogoProps) {
  return (
    <img
      src={DSHC_LOGO_DATA_URI}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={className}
      style={{ display: 'block', width: size, height: size, objectFit: 'contain', ...style }}
    />
  )
}
