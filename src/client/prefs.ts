/**
 * Client display preferences that are not whale-specific.
 *
 * `displayRate` is the USD→CNY display rate: CNY units per one USD, the same
 * direction as the price book's `fx` and the settings hint. Unset (or a
 * non-positive/non-finite value) means "show amounts in the book's own
 * currency". The panel reads it through {@link subscribeDisplayRate} so a
 * settings change repaints every money surface at once.
 *
 * `defaultDimension` is the bucket tab the panel opens on; the settings page
 * writes it, the panel reads it as its initial selection.
 *
 * Every preference here is stored in `localStorage` (best-effort) so a reload
 * does not silently reset the panel to its factory look. See `storage.ts`.
 */
import { readStored, writeStored } from './storage.ts'

/** The bucket tabs the panel can be cut by. */
export type Dimension = 'workspace' | 'preset' | 'model' | 'tool' | 'source' | 'session'

const DIMENSIONS: readonly Dimension[] = ['workspace', 'preset', 'model', 'tool', 'source', 'session']

/**
 * The rate amounts are shown at until the user picks one. The price book is
 * USD; a Chinese-facing panel reads better in CNY, and 7.1 is the long-running
 * reference rate the plugin shipped as its placeholder. The user can replace
 * or clear it — clearing falls back here rather than to a bare `$`.
 */
export const DEFAULT_DISPLAY_RATE = 7.1

const RATE_KEY = 'dsh-costacean.displayRate'
const DIMENSION_KEY = 'dsh-costacean.dimension'
const SCENE_KEY = 'dsh-costacean.scene'
const ACCENT_KEY = 'dsh-costacean.accent'

/** Read the stored rate: absent means the shipped default, `''` means off. */
function readStoredRate(): number | undefined {
  const raw = readStored(RATE_KEY)
  if (raw === undefined) return DEFAULT_DISPLAY_RATE
  if (raw === '') return undefined
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : undefined
}

/** A stored value, only when it is one of `allowed`. */
function readChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const raw = readStored(key)
  return allowed.includes(raw as T) ? raw as T : fallback
}

let displayRate: number | undefined = readStoredRate()
let defaultDimension: Dimension = readChoice(DIMENSION_KEY, DIMENSIONS, 'workspace')
const listeners = new Set<(rate: number | undefined) => void>()
const dimensionListeners = new Set<(dimension: Dimension) => void>()

/** The configured display rate, or undefined when amounts stay as stored. */
export function getDisplayRate(): number | undefined {
  return displayRate
}

/**
 * Set the display rate. A zero, negative or non-finite value clears it.
 * @param rate - CNY units per USD, or undefined to clear.
 */
export function setDisplayRate(rate: number | undefined): void {
  const next = rate !== undefined && Number.isFinite(rate) && rate > 0 ? rate : undefined
  if (next === displayRate) return
  displayRate = next
  writeStored(RATE_KEY, next === undefined ? '' : String(next))
  for (const listener of listeners) listener(displayRate)
}

/**
 * Subscribe to display-rate changes.
 * @param listener - called with the new rate after every change.
 * @returns the unsubscribe function.
 */
export function subscribeDisplayRate(listener: (rate: number | undefined) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The dimension the panel opens on. */
export function getDefaultDimension(): Dimension {
  return defaultDimension
}

/**
 * Set the panel's default dimension. Unknown values are ignored.
 * @param dimension - the bucket tab to select on mount.
 */
export function setDefaultDimension(dimension: Dimension): void {
  if (!DIMENSIONS.includes(dimension)) return
  if (dimension === defaultDimension) return
  defaultDimension = dimension
  writeStored(DIMENSION_KEY, dimension)
  for (const listener of dimensionListeners) listener(defaultDimension)
}

/**
 * Subscribe to default-dimension changes.
 * @param listener - called with the new dimension after every change.
 * @returns the unsubscribe function.
 */
export function subscribeDefaultDimension(listener: (dimension: Dimension) => void): () => void {
  dimensionListeners.add(listener)
  return () => { dimensionListeners.delete(listener) }
}

/** The home-page optical scene; `none` keeps the host background. */
export type HeroScene = 'aurora' | 'grid' | 'none'

/** Accent tone for the plugin's own surfaces. */
export type AccentTone = 'cobalt' | 'iris' | 'amber' | 'mono'

const SCENES: readonly HeroScene[] = ['aurora', 'grid', 'none']
const ACCENTS: readonly AccentTone[] = ['cobalt', 'iris', 'amber', 'mono']

let heroScene: HeroScene = readChoice(SCENE_KEY, SCENES, 'aurora')
let accentTone: AccentTone = readChoice(ACCENT_KEY, ACCENTS, 'cobalt')
const sceneListeners = new Set<(scene: HeroScene) => void>()
const accentListeners = new Set<(accent: AccentTone) => void>()

/** The configured home scene. */
export function getHeroScene(): HeroScene {
  return heroScene
}

/**
 * Set the home scene. Unknown values are ignored.
 * @param scene - the optical scene the home page paints.
 */
export function setHeroScene(scene: HeroScene): void {
  if (!SCENES.includes(scene) || scene === heroScene) return
  heroScene = scene
  writeStored(SCENE_KEY, scene)
  for (const listener of sceneListeners) listener(heroScene)
}

/** Subscribe to scene changes. */
export function subscribeHeroScene(listener: (scene: HeroScene) => void): () => void {
  sceneListeners.add(listener)
  return () => { sceneListeners.delete(listener) }
}

/** The configured accent tone. */
export function getAccentTone(): AccentTone {
  return accentTone
}

/**
 * Set the accent tone. Unknown values are ignored.
 * @param accent - the tone every plugin surface tints with.
 */
export function setAccentTone(accent: AccentTone): void {
  if (!ACCENTS.includes(accent) || accent === accentTone) return
  accentTone = accent
  writeStored(ACCENT_KEY, accent)
  for (const listener of accentListeners) listener(accentTone)
}

/** Subscribe to accent changes. */
export function subscribeAccentTone(listener: (accent: AccentTone) => void): () => void {
  accentListeners.add(listener)
  return () => { accentListeners.delete(listener) }
}

/** The panel's own light/dark preference. */
export type ThemeMode = 'light' | 'dark'

/**
 * The host's own theme service, when the shell provides one.
 *
 * Writing `body[data-ds-dark-theme]` by hand looks like it works, but the host
 * also owns `documentElement.style.colorScheme` and a `theme-color` meta, and
 * it re-applies all three from its own preference on the next publish. That
 * mismatch is what made the screen flash black for a frame. Going through the
 * service applies every part in one pass and keeps the host's setting in sync.
 */
export interface HostThemeService {
  setTheme(theme: 'light' | 'dark' | 'system'): void
}

let hostTheme: HostThemeService | undefined

/**
 * Hand the plugin the host's theme service.
 * @param service - the `theme` service, or undefined when the host has none.
 */
export function setHostThemeService(service: HostThemeService | undefined): void {
  hostTheme = service
}

const THEME_KEY = 'dsh-costacean.theme'
const themeListeners = new Set<(theme: ThemeMode) => void>()

/** Read the stored theme; `light` is the default the panel ships with. */
function readStoredTheme(): ThemeMode {
  if (typeof localStorage === 'undefined') return 'light'
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

let themeMode: ThemeMode = readStoredTheme()

/** The active theme. */
export function getThemeMode(): ThemeMode {
  return themeMode
}

/**
 * Switch the theme and mirror it onto the host document, so the whole shell
 * (its top bar and sidebar included) flips with the panel. The host keys its
 * palette off `body[data-ds-dark-theme]`; writing the same attribute is how a
 * plugin participates in the shell's theme instead of painting only its own
 * box.
 *
 * @param theme - `light` or `dark`; unknown values are ignored.
 */
export function setThemeMode(theme: ThemeMode): void {
  if (theme !== 'light' && theme !== 'dark') return
  themeMode = theme
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Private mode / disabled storage: the in-memory value still applies.
    }
  }
  applyThemeToDocument(theme)
  for (const listener of themeListeners) listener(theme)
}

/**
 * Publish the theme. Prefers the host's service, which applies the palette,
 * `color-scheme` and the `theme-color` meta together; only when the host has
 * none does this write the document attribute itself.
 *
 * @param theme - the theme to publish.
 */
export function applyThemeToDocument(theme: ThemeMode): void {
  if (hostTheme !== undefined) {
    hostTheme.setTheme(theme)
    return
  }
  if (typeof document === 'undefined' || document.body === null) return
  document.body.toggleAttribute('data-ds-dark-theme', theme === 'dark')
  document.documentElement.style.colorScheme = theme
  document.documentElement.dataset.dsThemeSource = theme
}

/** Subscribe to theme changes. */
export function subscribeThemeMode(listener: (theme: ThemeMode) => void): () => void {
  themeListeners.add(listener)
  return () => { themeListeners.delete(listener) }
}
