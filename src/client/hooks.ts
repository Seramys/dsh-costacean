/**
 * React bindings for the module-level preferences.
 *
 * These live apart from `locale.ts` / `prefs.ts` so the preference modules stay
 * pure (no React import) and a host-side consumer can read them without a
 * renderer. Each hook subscribes on mount and unsubscribes on unmount.
 */
import { useEffect, useState } from 'react'
import { getLocale, subscribeLocale } from './locale.ts'
import type { LocaleId } from './locale.ts'
import { detachedNativePanel } from './native.ts'
import type { NativePanelState } from './native.ts'
import {
  getAccentTone,
  getDefaultDimension,
  getDisplayRate,
  getHeroScene,
  subscribeAccentTone,
  subscribeDefaultDimension,
  subscribeDisplayRate,
  subscribeHeroScene,
} from './prefs.ts'
import type { AccentTone, Dimension, HeroScene } from './prefs.ts'
import { subscribeWhalePrefs, whalePrefs } from './whale/settings.ts'
import type { MotionLevel } from './whale/settings.ts'

/** The active locale; a change re-renders the caller so `t()` is fresh. */
export function useLocale(): LocaleId {
  const [locale, setLocale] = useState<LocaleId>(getLocale)
  useEffect(() => subscribeLocale(setLocale), [])
  return locale
}

/**
 * The effective display rate: an explicit prop wins over the stored
 * preference, so a host can pin a rate for a single panel instance.
 * @param override - a rate passed as a prop, when the host has one.
 */
export function useDisplayRate(override?: number): number | undefined {
  const [stored, setStored] = useState<number | undefined>(getDisplayRate)
  useEffect(() => subscribeDisplayRate(setStored), [])
  return override ?? stored
}

/** The stored default dimension; a settings change re-renders the caller. */
export function useDefaultDimension(): Dimension {
  const [dimension, setDimension] = useState<Dimension>(getDefaultDimension)
  useEffect(() => subscribeDefaultDimension(setDimension), [])
  return dimension
}

/** The stored motion strength; the dock reads it to gate its animations. */
export function useWhaleMotion(): MotionLevel {
  const [motion, setMotion] = useState<MotionLevel>(whalePrefs.motion)
  useEffect(() => subscribeWhalePrefs((prefs) => { setMotion(prefs.motion) }), [])
  return motion
}

/**
 * Whether a native panel exists; a late declaration re-renders the caller.
 * @param state - the registration's observable, or the detached default.
 */
export function useNativePanel(state: NativePanelState = detachedNativePanel): boolean {
  const [present, setPresent] = useState(() => state.isPresent())
  useEffect(() => {
    // Re-read on subscribe: the flag may have moved between render and effect.
    setPresent(state.isPresent())
    return state.subscribe(() => { setPresent(state.isPresent()) })
  }, [state])
  return present
}

/** The home-page scene the hero frame paints. */
export function useHeroScene(): HeroScene {
  const [scene, setScene] = useState<HeroScene>(getHeroScene)
  useEffect(() => subscribeHeroScene(setScene), [])
  return scene
}

/** The accent tone every plugin surface tints with. */
export function useAccentTone(): AccentTone {
  const [accent, setAccent] = useState<AccentTone>(getAccentTone)
  useEffect(() => subscribeAccentTone(setAccent), [])
  return accent
}
