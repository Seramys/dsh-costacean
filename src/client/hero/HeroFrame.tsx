/**
 * The home page's optical frame.
 *
 * `conversation.hero.frame` is an HOC slot that wraps the conversation scroll
 * body in every phase, so this component is mounted on both the blank home and
 * an active session: it paints the scene only when `hero` is true and stays a
 * pass-through otherwise.
 *
 * The scene answers to the plugin's own settings — `scene` picks the optical
 * treatment (`aurora`, `grid`, `none`) and `accent` picks the tone — so the
 * settings page repaints the home immediately (`useHeroScene` /
 * `useAccentTone`).
 *
 * The light layer is absolutely positioned inside the Conversation root at
 * `z-index: -2`, below the host's home-whale canvas (`z-index: -1`, restyled
 * by `hero.css`) and every interactive element. It is deliberately not a
 * global background: a vertical mask fades the aurora/grid haze out below the
 * headline, so only the "探索未至之境" area receives it and the rest of the
 * app keeps the host's own surface colours. A fragment is still the outermost
 * shape, so the host's own layout cannot be affected.
 */
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { ActivityHeatmap } from './ActivityHeatmap.tsx'
import { PondLayer } from '../whale/PondLayer.tsx'
import { useAccentTone, useHeroScene } from '../hooks.ts'
import { useSceneParallax } from './useSceneParallax.ts'
import './hero.css'

/**
 * Props of one hoc layer (see the host renderer's `HocLayerProps`): the owner
 * share arrives as `owner`, and the wrapped content as `children`.
 */
export interface HeroFrameProps {
  /** The slot's owner share: whether the body is the blank home. */
  owner?: { hero?: boolean }
  /** Some renderers pass the owner share inline instead of under `owner`. */
  hero?: boolean
  /** The host's scroll body; always rendered untouched. */
  children?: ReactNode
}

/** Paint the home scene around the host's content. */
export function HeroFrame({ owner, hero: heroProp, children, onOpenPanel }: HeroFrameProps & { onOpenPanel?: () => void }) {
  // Accept both shapes: the 0.2.2 renderer passes `{ owner, children }`, while
  // an earlier contract passed the owner fields inline.
  const hero = owner?.hero === true || heroProp === true
  const scene = useHeroScene()
  const accent = useAccentTone()
  // The mist follows the pointer; see useSceneParallax for the opt-outs.
  const sceneRef = useRef<HTMLDivElement | null>(null)
  useSceneParallax(sceneRef, hero && scene !== 'none')

  // A fragment, deliberately: this layer contributes no layout node of its
  // own. The scene is absolutely positioned inside the host's conversation
  // root and the activity card is a fixed element, both entirely outside the
  // conversation's flow.
  useEffect(() => {
    if (typeof document === 'undefined' || !hero) return undefined
    document.body.setAttribute('data-dsh-costacean-hero', 'true')
    return () => { document.body.removeAttribute('data-dsh-costacean-hero') }
  }, [hero])

  // The host's dot-matrix whale only paints after a click on blank home space,
  // so a user who just lands on the home never sees it. Drive the host's own
  // trigger: a synthetic click on its canvas bubbles to the layer whose onClick
  // classifies it as a blank click and starts one playback. The first runs
  // shortly after the home mounts, then a slower idle cadence keeps it alive.
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined' || !hero) return undefined
    let cancelled = false
    let timer: number | undefined
    const play = (): void => {
      if (!cancelled) {
        const canvas = document.querySelector('[data-home-whale]')
        if (canvas !== null) {
          canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, cancelable: true }))
        }
      }
      schedule()
    }
    const schedule = (): void => {
      if (cancelled) return
      // 7–15s: the host playback itself lasts ~5.7s, so this reads as a living
      // decoration rather than a loop.
      timer = window.setTimeout(play, 7_000 + Math.random() * 8_000)
    }
    const first = window.setTimeout(play, 1_400)
    schedule()
    return () => {
      cancelled = true
      window.clearTimeout(first)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [hero])

  return (
    <>
      {hero && scene !== 'none'
        ? (
            <div ref={sceneRef} className="dshCostScene" data-scene={scene} data-accent={accent} aria-hidden="true">
              {/* The second mist blob: the pseudo-elements carry the first and
                * third, this element carries the middle one so all three can be
                * displaced independently. */}
              <span className="dcSceneBlob" />
            </div>
          )
        : null}
      {hero ? <ActivityHeatmap /> : null}
      {/* The pond is home-only: on a session the conversation owns the area,
          and the dock's pet sits above the composer as before. */}
      {hero ? <PondLayer onOpenPanel={onOpenPanel} /> : null}
      {children}
    </>
  )
}
