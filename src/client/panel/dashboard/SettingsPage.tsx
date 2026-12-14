/**
 * The panel's own settings page.
 *
 * This is the **only** settings surface for the plugin: the host's Settings
 * dialog no longer carries a cost section. Everything here is drawn with the
 * panel's own controls — segmented pills, a pill switch and a styled field —
 * so the page never falls back to native browser widgets.
 *
 * Budget rules and price rules are **not** edited here: they have their own
 * pages (预算 / 价格·口径) where the rows being edited are visible next to the
 * spend they affect. This page only holds display and data preferences.
 */
import { useEffect, useRef, useState } from 'react'
import { clearRecords } from '../../api.ts'
import { useLocale } from '../../hooks.ts'
import { t } from '../../locale.ts'
import {
  getDefaultDimension,
  getDisplayRate,
  getThemeMode,
  setDefaultDimension,
  setDisplayRate,
  setThemeMode,
  subscribeThemeMode,
} from '../../prefs.ts'
import type { Dimension, ThemeMode } from '../../prefs.ts'
import { setLocale } from '../../locale.ts'
import type { LocaleId } from '../../locale.ts'
import { setWhaleEnabled, setWhaleMotion, subscribeWhalePrefs, whalePrefs } from '../../whale/settings.ts'
import type { MotionLevel } from '../../whale/settings.ts'

const THEMES: ReadonlyArray<{ id: ThemeMode; label: string; hint: string }> = [
  { id: 'light', label: 'dashThemeLight', hint: 'dashThemeLightHint' },
  { id: 'dark', label: 'dashThemeDark', hint: 'dashThemeDarkHint' },
]

const MOTIONS: ReadonlyArray<{ id: MotionLevel; label: string }> = [
  { id: 'full', label: 'motionFull' },
  { id: 'subtle', label: 'motionSubtle' },
  { id: 'off', label: 'motionOff' },
]

const LOCALES: ReadonlyArray<{ id: LocaleId; label: string }> = [
  { id: 'zh', label: '中文' },
  { id: 'en', label: 'English' },
]

const DIMENSIONS: ReadonlyArray<{ id: Dimension; label: string }> = [
  { id: 'workspace', label: 'dimWorkspace' },
  { id: 'preset', label: 'dimPreset' },
  { id: 'model', label: 'dimModel' },
  { id: 'tool', label: 'dimTool' },
  { id: 'source', label: 'dimSource' },
  { id: 'session', label: 'dimSession' },
]

/** A row of segmented pills, the panel's standard choice control. */
function Pills<T extends string>({
  label, value, options, onChange,
}: {
  label: string
  value: T
  options: ReadonlyArray<{ id: T; label: string }>
  onChange: (value: T) => void
}) {
  return (
    <div className="dcSetRow">
      <span className="dcSetLabel">{label}</span>
      <div className="dcRangePills" role="group" aria-label={label}>
        {options.map(option => (
          <button
            key={option.id}
            type="button"
            data-active={option.id === value ? 'true' : undefined}
            aria-pressed={option.id === value}
            onClick={() => { onChange(option.id) }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A pill switch for one on/off preference. */
function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <div className="dcSetRow">
      <span className="dcSetLabel">{label}</span>
      <button
        type="button"
        role="switch"
        className="dcSetSwitch"
        aria-checked={checked}
        data-on={checked ? 'true' : undefined}
        aria-label={label}
        onClick={() => { onChange(!checked) }}
      >
        <span className="dcSetSwitchTrack" aria-hidden="true"><span className="dcSetSwitchKnob" /></span>
      </button>
    </div>
  )
}

/** The page. */
export function SettingsPage() {
  // Re-render on a locale switch: every label below goes through `t()`.
  const locale = useLocale()
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode)
  const [motion, setMotionState] = useState<MotionLevel>(whalePrefs.motion)
  const [whale, setWhaleState] = useState(whalePrefs.enabled)
  const [dimension, setDimensionState] = useState<Dimension>(getDefaultDimension)
  const [rateText, setRateText] = useState(() => {
    const rate = getDisplayRate()
    return rate === undefined ? '' : String(rate)
  })
  const [rateError, setRateError] = useState<string | undefined>(undefined)
  const [clearArmed, setClearArmed] = useState(false)
  const [clearBusy, setClearBusy] = useState(false)
  const [cleared, setCleared] = useState<number | undefined>(undefined)
  const [clearError, setClearError] = useState<string | undefined>(undefined)
  const mounted = useRef(true)

  useEffect(() => () => { mounted.current = false }, [])
  useEffect(() => subscribeThemeMode(setTheme), [])
  useEffect(() => subscribeWhalePrefs((prefs) => {
    setWhaleState(prefs.enabled)
    setMotionState(prefs.motion)
  }), [])

  const changeRate = (text: string): void => {
    setRateText(text)
    const trimmed = text.trim()
    if (trimmed === '') {
      setRateError(undefined)
      setDisplayRate(undefined)
      return
    }
    const value = Number(trimmed)
    if (!Number.isFinite(value) || value <= 0) {
      // Keep what the user typed, but never leave a rejected value in effect.
      setRateError(t('errorRateValue'))
      setDisplayRate(undefined)
      return
    }
    setRateError(undefined)
    setDisplayRate(value)
  }

  const runClear = async (): Promise<void> => {
    if (!clearArmed) {
      setClearArmed(true)
      setCleared(undefined)
      setClearError(undefined)
      return
    }
    setClearArmed(false)
    setClearBusy(true)
    setClearError(undefined)
    try {
      const result = await clearRecords()
      if (!mounted.current) return
      setCleared(result.cleared)
    } catch (error) {
      if (mounted.current) setClearError(error instanceof Error ? error.message : String(error))
    } finally {
      if (mounted.current) setClearBusy(false)
    }
  }

  return (
    <div className="dcSettings">
      <section className="dcDashCard" aria-label={t('dashAppearance')}>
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

      <section className="dcDashCard" aria-label={t('settingsPreferences')}>
        <div className="dcDashCardHead">
          <div><span className="dcDashOverline">{t('settingsPreferences')}</span><h3>{t('settingsPreferencesTitle')}</h3></div>
        </div>
        <div className="dcSetList">
          <Switch
            label={t('whaleToggle')}
            checked={whale}
            onChange={(next) => { setWhaleEnabled(next); setWhaleState(next) }}
          />
          <Pills label={t('motion')} value={motion} options={MOTIONS.map(o => ({ id: o.id, label: t(o.label) }))}
            onChange={(next) => { setWhaleMotion(next); setMotionState(next) }} />
          <Pills label={t('language')} value={locale} options={LOCALES}
            onChange={(next) => { setLocale(next) }} />
          <Pills label={t('defaultDimension')} value={dimension}
            options={DIMENSIONS.map(o => ({ id: o.id, label: t(o.label) }))}
            onChange={(next) => { setDefaultDimension(next); setDimensionState(next) }} />
        </div>
        <div className="dcSetRow">
          <span className="dcSetLabel">{t('displayRate')}</span>
          <span className="dcSetField">
            <span className="dcSetPrefix">1 USD =</span>
            <input
              className="dcSetInput"
              inputMode="decimal"
              value={rateText}
              placeholder="7.1"
              aria-label={t('displayRate')}
              onChange={(event) => { changeRate(event.target.value) }}
            />
            <span className="dcSetSuffix">CNY</span>
          </span>
        </div>
        <p className="dcDashHint">{t('displayRateHint')}</p>
        <p className="dcDashHint">{t('estimateNote')}</p>
        {rateError === undefined ? null : <p className="dcDashErrorText" role="alert">{rateError}</p>}
      </section>

      <section className="dcDashCard" aria-label={t('recordsSection')}>
        <div className="dcDashCardHead">
          <div><span className="dcDashOverline">{t('settingsData')}</span><h3>{t('recordsSection')}</h3></div>
          <button
            type="button"
            className="dcDashBtn"
            data-dsh-costacean-clear="true"
            disabled={clearBusy}
            onClick={() => { void runClear() }}
            onBlur={() => { setClearArmed(false) }}
          >
            {clearBusy ? t('dashSaving') : clearArmed ? t('recordsClearConfirm') : t('recordsClear')}
          </button>
        </div>
        <p className="dcDashHint">{t('recordsClearHint')}</p>
        {cleared === undefined ? null : <p className="dcDashSaved" role="status">{t('recordsCleared', { count: cleared })}</p>}
        {clearError === undefined ? null : <p className="dcDashErrorText" role="alert">{clearError}</p>}
      </section>
    </div>
  )
}