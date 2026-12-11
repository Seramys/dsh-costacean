/**
 * Translation for the plugin's own copy.
 *
 * The two dictionaries are flat JSON files (`locale/zh.json`, `locale/en.json`)
 * with identical key sets, checked by `tests/locale.spec.ts`. Lookup order is
 * the active locale, then English, then the key itself: a missing translation
 * must never blank a label or print `undefined`.
 *
 * No host locale service is consumed: the plugin is installed as a standalone
 * bundle and must render on hosts that do not expose one. The active locale is
 * therefore module state with a tiny subscription, so a settings control can
 * switch it and already-mounted components re-render. The choice persists in
 * `localStorage`; with no stored choice the browser's language picks the
 * starting dictionary (`zh*` → Chinese, everything else → English).
 */
import en from '../../locale/en.json'
import zh from '../../locale/zh.json'
import { readStored, writeStored } from './storage.ts'

export type LocaleId = 'zh' | 'en'

export type Dict = Readonly<Record<string, string>>

const DICTS: Readonly<Record<LocaleId, Dict>> = { zh, en }
const LOCALE_KEY = 'dsh-costacean.locale'

/** The stored choice, or the browser language, or Chinese. */
function initialLocale(): LocaleId {
  const stored = readStored(LOCALE_KEY)
  if (stored === 'zh' || stored === 'en') return stored
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  }
  return 'zh'
}

let active: LocaleId = initialLocale()
const listeners = new Set<(locale: LocaleId) => void>()

/** The active locale id. */
export function getLocale(): LocaleId {
  return active
}

/**
 * Switch the active locale and notify subscribers.
 * @param locale - the locale to activate; unknown values are ignored.
 */
export function setLocale(locale: LocaleId): void {
  if (locale !== 'zh' && locale !== 'en') return
  if (locale === active) return
  active = locale
  writeStored(LOCALE_KEY, locale)
  for (const listener of listeners) listener(active)
}

/**
 * Subscribe to locale changes.
 * @param listener - called with the new locale after every switch.
 * @returns the unsubscribe function.
 */
export function subscribeLocale(listener: (locale: LocaleId) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Values substituted into `{name}` placeholders. */
export type Vars = Readonly<Record<string, string | number>>

/**
 * Fill `{name}` placeholders. An unknown name is left verbatim so a typo is
 * visible instead of silently disappearing.
 */
function interpolate(template: string, vars: Vars | undefined): string {
  if (vars === undefined) return template
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = vars[name]
    return value === undefined ? whole : String(value)
  })
}

/**
 * Build a translator over one dictionary pair. Exposed so a test can pin the
 * fallback chain without touching module state.
 * @param primary - the active locale's dictionary.
 * @param fallback - the English dictionary consulted second.
 */
export function createT(primary: Dict, fallback: Dict): (key: string, vars?: Vars) => string {
  return (key, vars) => {
    const template = primary[key] ?? fallback[key]
    return template === undefined ? key : interpolate(template, vars)
  }
}

/** Translate `key` in the active locale, falling back to en, then the key. */
export function t(key: string, vars?: Vars): string {
  return createT(DICTS[active], DICTS.en)(key, vars)
}
