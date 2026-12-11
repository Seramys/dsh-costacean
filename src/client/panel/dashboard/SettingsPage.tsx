/**
 * Settings: the panel's own preferences, starting with the theme.
 *
 * The theme is not a panel-local skin: switching to dark publishes
 * `body[data-ds-dark-theme]`, the attribute the host's own palette keys off,
 * so the whole shell — top bar, sidebar, menus — flips with the dashboard.
 */
import { useEffect, useState } from 'react'
import { t } from '../../locale.ts'
import { getThemeMode, setThemeMode, subscribeThemeMode } from '../../prefs.ts'
import type { ThemeMode } from '../../prefs.ts'

const THEMES: ReadonlyArray<{ id: ThemeMode; label: string; hint: string }> = [
  { id: 'light', label: 'dashThemeLight', hint: 'dashThemeLightHint' },
  { id: 'dark', label: 'dashThemeDark', hint: 'dashThemeDarkHint' },
]

/** The page. */
export function SettingsPage() {
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode)
  useEffect(() => subscribeThemeMode(setTheme), [])

  return (
    <div className="dcSettings">
      <section className="dcDashCard">
        <div className="dcDashCardHead">
          <div><span className="dcDashOverline">{t('dashAppearance')}</span><h3>{t('dashTheme')}</h3></div>
        </div>
        <p className="dcDashHint">{t('dashThemeHint')}</p>
        <div className="dcThemeGrid" role="radiogroup" aria-label={t('dashTheme')}>
          {THEMES.map(option => (
            <button
              key={option.id}
              type="button"
              className="dcThemeCard"
              role="radio"
              aria-checked={theme === option.id}
              data-active={theme === option.id ? 'true' : undefined}
              onClick={() => { setThemeMode(option.id) }}
            >
              <span className="dcThemePreview" data-theme-preview={option.id} aria-hidden="true">
                <i className="dcThemePreviewBar" />
                <i className="dcThemePreviewCard" />
                <i className="dcThemePreviewCard" />
              </span>
              <span className="dcThemeLabel">{t(option.label)}</span>
              <span className="dcThemeHint">{t(option.hint)}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
