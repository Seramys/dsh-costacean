/**
 * The cost surface: a thin themable shell around the six-page dashboard.
 *
 * `main` mounts the resident dashboard; hosts without a native panel mount it
 * with `elevated` from {@link CostOverlay}, which turns the shell into a fixed,
 * dismissible overlay. The old single-page summary lives on as the Overview
 * page plus the Analysis / Sessions / Tools / Budget / Prices pages.
 */
import { useEffect, useState } from 'react'
import { useLocale } from '../hooks.ts'
import { t } from '../locale.ts'
import { Dashboard } from './dashboard/Dashboard.tsx'
import type { CurrentSessionSource } from './dashboard/Dashboard.tsx'
import './panel.css'

/**
 * The host marks a dark theme with `body[data-ds-dark-theme]`; the scope
 * element carries the resolved answer so the panel's own tokens can flip
 * without relying on a second theme service.
 */
function useHostTheme(): 'dark' | 'light' {
  const read = (): 'dark' | 'light' =>
    (typeof document !== 'undefined' && document.body?.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light')
  const [theme, setTheme] = useState<'dark' | 'light'>(read)
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => { setTheme(read()) })
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
    return () => { observer.disconnect() }
  }, [])
  return theme
}

/** Props the panel accepts; none are required by the slot contract. */
export interface CostPanelProps {
  /** CNY units per USD, when the host wants to pin a rate for this instance. */
  displayRate?: number
  /** Where the host mounted this instance; the overlay marks itself. */
  surface?: 'main' | 'settings'
  /** Draw the floating (fixed, dismissible) form. */
  elevated?: boolean
  /** Called by the overlay's close button / Escape handler. */
  onClose?: () => void
  /** The host session list's retained main session, when the bridge is live. */
  currentSession?: CurrentSessionSource | undefined
}

/**
 * The cost summary panel.
 * @param props - display-rate override, overlay state and the session bridge.
 */
export function CostPanel({
  displayRate,
  surface = 'main',
  elevated = false,
  onClose,
  currentSession,
}: CostPanelProps) {
  useLocale()
  const theme = useHostTheme()
  return (
    <section
      className="dshCostScope dshCostPanel"
      data-theme={theme}
      data-dsh-costacean-panel={elevated ? 'overlay' : surface}
      data-dsh-costacean-elevated={elevated ? 'true' : 'false'}
      aria-label={t('panelTitle')}
    >
      <Dashboard
        {...(displayRate === undefined ? {} : { displayRate })}
        elevated={elevated}
        {...(onClose === undefined ? {} : { onClose })}
        currentSession={currentSession}
      />
    </section>
  )
}
