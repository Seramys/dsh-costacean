/**
 * Pointer-reactive mist for the home scene.
 *
 * ## The effect
 *
 * The scene is three radial gradients (see `hero.css`). This hook makes each
 * one drift toward the pointer at its own rate, so the mist reads as a volume
 * being dragged rather than a flat image sliding: the nearest blob moves most,
 * the farthest barely at all. The lag between them is what produces the
 * "ripple" — no keyframes involved, the motion is entirely the pointer's.
 *
 * ## Why not just CSS
 *
 * `:hover` can move a layer as a whole, but it cannot give three blobs
 * different displacements, and it cannot ease. Writing CSS custom properties
 * from a rAF loop gives both, at the cost of one small listener.
 *
 * ## Cost
 *
 * One `pointermove` listener on the document (the scene itself is
 * `pointer-events: none`, so it can never be the target) and one rAF loop that
 * only runs while the pointer is inside the scene's band. Nothing is computed
 * at rest: when the pointer leaves, the blobs ease back to their base and the
 * loop stops.
 *
 * ## Opt-outs
 *
 * `prefers-reduced-motion: reduce` disables the whole effect, and a coarse
 * pointer (touch) never starts it — there is no cursor to follow, and a
 * touch-scroll would only produce jitter.
 */
import { useEffect, useRef } from 'react'

/** Per-blob pull factors. Larger = the blob chases the pointer harder. */
const PULL = [0.055, 0.1, 0.16] as const

/** How far a blob may travel from its base, in px, per axis. */
const MAX_OFFSET = [26, 40, 58] as const

/** Fraction of the remaining distance covered per frame — the easing. */
const EASING = 0.11

/** Stop the loop once every blob is this close to its target, in px. */
const SETTLE_EPSILON = 0.12

interface Offset {
  x: number
  y: number
}

/**
 * Drive the scene's `--dc-haze-*` custom properties from the pointer.
 * @param sceneRef - the scene element to write onto.
 * @param enabled - false on the home-less phases and when the scene is off.
 */
export function useSceneParallax(
  sceneRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
): void {
  // Mirrors the loop reads without re-subscribing the listener on every render.
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
    if (!enabled) return undefined
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true) return undefined
    // A coarse pointer has no hover state to track.
    if (window.matchMedia?.('(pointer: coarse)').matches === true) return undefined

    const scene = sceneRef.current
    if (scene === null) return undefined

    /** Where the pointer is now, in the scene's own coordinates. */
    const target: Offset = { x: 0, y: 0 }
    /** Where each blob currently sits. */
    const current: Offset[] = PULL.map(() => ({ x: 0, y: 0 }))
    let inside = false
    let frame = 0
    let bound: DOMRect | undefined

    const measure = (): void => { bound = scene.getBoundingClientRect() }

    const onMove = (event: PointerEvent): void => {
      if (bound === undefined) measure()
      if (bound === undefined || bound.width === 0) return
      const x = event.clientX - bound.left
      const y = event.clientY - bound.top
      // Outside the scene's box the blobs rest; keeping the last offset would
      // leave the mist permanently displaced after a casual pass.
      inside = x >= 0 && y >= 0 && x <= bound.width && y <= bound.height
      if (!inside) return
      // Offset from the centre, so a pointer dead centre leaves the mist alone.
      target.x = (x - bound.width / 2) / (bound.width / 2)
      target.y = (y - bound.height / 2) / (bound.height / 2)
    }

    const onLeave = (): void => {
      inside = false
      target.x = 0
      target.y = 0
    }

    const step = (): void => {
      let moving = false
      for (let index = 0; index < current.length; index += 1) {
        const blob = current[index]!
        const pull = PULL[index]!
        const limit = MAX_OFFSET[index]!
        const wantX = inside ? target.x * pull * limit * 4 : 0
        const wantY = inside ? target.y * pull * limit * 4 : 0
        const nextX = blob.x + (wantX - blob.x) * EASING
        const nextY = blob.y + (wantY - blob.y) * EASING
        blob.x = nextX
        blob.y = nextY
        scene.style.setProperty(`--dc-haze-x${index + 1}`, `${nextX.toFixed(2)}px`)
        scene.style.setProperty(`--dc-haze-y${index + 1}`, `${nextY.toFixed(2)}px`)
        if (Math.abs(wantX - nextX) > SETTLE_EPSILON || Math.abs(wantY - nextY) > SETTLE_EPSILON) {
          moving = true
        }
      }
      frame = moving ? window.requestAnimationFrame(step) : 0
    }

    const wake = (): void => {
      if (frame === 0) frame = window.requestAnimationFrame(step)
    }

    const onPointerMove = (event: PointerEvent): void => {
      onMove(event)
      wake()
    }

    const onScroll = (): void => { bound = undefined }

    measure()
    document.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('pointerleave', onLeave, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('resize', onScroll, { passive: true })

    return () => {
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('scroll', onScroll, { capture: true })
      window.removeEventListener('resize', onScroll)
      if (frame !== 0) window.cancelAnimationFrame(frame)
      for (let index = 1; index <= PULL.length; index += 1) {
        scene.style.removeProperty(`--dc-haze-x${index}`)
        scene.style.removeProperty(`--dc-haze-y${index}`)
      }
    }
  }, [enabled, sceneRef])
}
