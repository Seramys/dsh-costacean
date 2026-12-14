/**
 * The home pond: every pet, freely placed in the blank area above the composer.
 *
 * ## Geometry
 *
 * The pond is the rectangle from the top of the viewport down to the composer
 * card's top edge, inset 12px. Positions are stored as fractions of that
 * rectangle, so a window resize keeps each pet's relative spot. The rect is
 * re-measured on resize and whenever the composer moves (the hero centres it
 * and settles over the first frames).
 *
 * ## Gestures
 *
 * - Press and hold 300 ms → drag. The pet lifts (scale + shadow), follows the
 *   pointer, and drops on release.
 * - Quick press with little movement → the pet plays a random action.
 * - Double click → open the pet card.
 *
 * A drag never also counts as a tap: once the hold timer fires, the pointerup
 * that ends the drag is consumed by the drag path.
 *
 * ## Phase
 *
 * The layer renders only on the blank home. `HeroFrame` owns that decision and
 * mounts this component only while `hero` is true, so no phase logic lives
 * here.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { t } from '../locale.ts'
import type { WhaleAction, WhaleState } from './frames.ts'
import { ACTION_SPECS, AUTONOMOUS_ACTIONS } from './frames.ts'
import { DEFAULT_PET_X, DEFAULT_PET_Y, duplicatePet, movePet, subscribeWhalePrefs, whalePrefs } from './settings.ts'
import { requestPetCard, subscribeAction } from './actionBus.ts'
import type { PondPet } from './settings.ts'
import { WhalePet } from './WhalePet.tsx'
import styles from './PondLayer.module.css'

export interface PondLayerProps {
  /** Open the pet card; the dock supplies this from the layout bridge. */
  onOpenPanel?: (() => void) | undefined
  /** True when the preview must stay still (reduced motion / motion off). */
  reduced?: boolean
}

/** Hold time before a press becomes a drag. */
export const HOLD_MS = 300

/** Movement below this (px) is still a tap, not a drag. */
const TAP_SLOP = 6

/** The pond's inset from the viewport edges, in px. */
const INSET = 12

/** Half a pet's rendered height; keeps a pet clear of the composer. */
const PET_HALF_HEIGHT = 21

interface PondRect {
  left: number
  top: number
  width: number
  height: number
}

interface DragState {
  id: string
  pointerId: number
  /** Offset from the pet's centre to the pointer, in px. */
  offsetX: number
  offsetY: number
  startX: number
  startY: number
  moved: boolean
}

/**
 * The rectangle pets may occupy.
 *
 * Horizontally it follows the composer card, which the host keeps inside the
 * conversation column — the sidebar is not a place a pet can be dragged to,
 * because a pet behind it would be unreachable. Vertically it runs from the
 * viewport top to the card's top edge. Without a composer (a host mid-boot)
 * it falls back to the inset viewport.
 */
function measurePond(): PondRect {
  const card = typeof document === 'undefined' ? null : document.querySelector('[data-composer-card]')
  const cardRect = card === null ? undefined : card.getBoundingClientRect()
  const left = cardRect === undefined ? INSET : Math.max(INSET, Math.round(cardRect.left))
  const right = cardRect === undefined
    ? window.innerWidth - INSET
    : Math.min(window.innerWidth - INSET, Math.round(cardRect.right))
  const bottom = cardRect === undefined ? window.innerHeight * 0.55 : cardRect.top
  // A pet is centred on its point, so the usable area stops half a pet short
  // of the composer: otherwise the default corner pet overlaps the input box.
  return {
    left,
    top: INSET,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - INSET - PET_HALF_HEIGHT),
  }
}

/**
 * The pond.
 * @param props - the open-card bridge and the reduced-motion flag.
 */
export function PondLayer({ onOpenPanel, reduced = false }: PondLayerProps) {
  const [pets, setPets] = useState<readonly PondPet[]>(whalePrefs.pets)
  const [rect, setRect] = useState<PondRect | undefined>(undefined)
  const [drag, setDrag] = useState<DragState | undefined>(undefined)
  /** Live pointer position while dragging, in viewport px. */
  const [pointer, setPointer] = useState<{ x: number; y: number } | undefined>(undefined)
  /** Which pets are playing which action, and when it started. */
  const [reactions, setReactions] = useState<Record<string, { action: WhaleAction; at: number }>>({})
  const [tick, setTick] = useState(0)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** The pet copied with Ctrl+C, and the one last interacted with. */
  const clipboard = useRef<string | undefined>(undefined)
  const lastTouched = useRef<string | undefined>(undefined)
  const dragRef = useRef<DragState | undefined>(undefined)
  dragRef.current = drag

  // Follow the stored pet list.
  useEffect(() => subscribeWhalePrefs((prefs) => { setPets([...prefs.pets]) }), [])

  // Track the pond rectangle; the hero composer settles after mount.
  useEffect(() => {
    const measure = (): void => { setRect(measurePond()) }
    measure()
    const settle = window.setTimeout(measure, 400)
    const settleLate = window.setTimeout(measure, 1200)
    window.addEventListener('resize', measure)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    const card = document.querySelector('[data-composer-card]')
    if (card !== null) observer?.observe(card)
    return () => {
      window.clearTimeout(settle)
      window.clearTimeout(settleLate)
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [])

  // Retire each reaction after its own clip length. A flat timeout would cut
  // long clips short (or leave short ones running past their frames).
  useEffect(() => {
    const ids = Object.keys(reactions)
    if (ids.length === 0) return undefined
    const timers = ids.map((id) => {
      const entry = reactions[id]!
      const remaining = Math.max(0, entry.at + ACTION_SPECS[entry.action].ms - Date.now())
      return setTimeout(() => {
        setReactions((current) => {
          if (current[id]?.at !== entry.at) return current
          const next = { ...current }
          delete next[id]
          return next
        })
      }, remaining)
    })
    return () => { for (const timer of timers) clearTimeout(timer) }
  }, [reactions])

  // One frame loop for every animating pet, not one per pet.
  const animating = !reduced && Object.keys(reactions).length > 0
  useEffect(() => {
    if (!animating) {
      setTick(0)
      return undefined
    }
    let raf = 0
    let last = performance.now()
    const step = (now: number): void => {
      if (now - last >= 100) {
        last = now
        setTick(current => current + 1)
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(raf) }
  }, [animating])

  const play = useCallback((id: string, action: WhaleAction) => {
    setReactions(current => ({ ...current, [id]: { action, at: Date.now() } }))
  }, [])

  // The card broadcasts; every pet in scope plays the clip.
  useEffect(() => subscribeAction((action, target) => {
    setReactions((current) => {
      const next = { ...current }
      const at = Date.now()
      for (const pet of whalePrefs.pets) {
        if (target === 'all' || target === pet.id) next[pet.id] = { action, at }
      }
      return next
    })
  }), [])

  const playRandom = useCallback((id: string) => {
    const action = AUTONOMOUS_ACTIONS[Math.floor(Math.random() * AUTONOMOUS_ACTIONS.length)]!
    play(id, action)
  }, [play])

  const toFraction = useCallback((clientX: number, clientY: number, offsetX: number, offsetY: number) => {
    const box = rect ?? measurePond()
    const x = (clientX - offsetX - box.left) / box.width
    const y = (clientY - offsetY - box.top) / box.height
    return { x, y }
  }, [rect])

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, pet: PondPet): void => {
    if (event.button !== 0) return
    const target = event.currentTarget
    lastTouched.current = pet.id
    const box = target.getBoundingClientRect()
    const next: DragState = {
      id: pet.id,
      pointerId: event.pointerId,
      offsetX: event.clientX - (box.left + box.width / 2),
      offsetY: event.clientY - (box.top + box.height / 2),
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    }
    holdTimer.current = setTimeout(() => {
      // Only a still pointer after the hold becomes a drag.
      const current = dragRef.current
      if (current === undefined || current.id !== pet.id) return
      target.setPointerCapture?.(event.pointerId)
      setPointer({ x: event.clientX, y: event.clientY })
      setDrag({ ...current, moved: true })
    }, HOLD_MS)
    setDrag(next)
    setPointer(undefined)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const current = dragRef.current
    if (current === undefined || current.pointerId !== event.pointerId) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (!current.moved) {
      if (Math.abs(dx) <= TAP_SLOP && Math.abs(dy) <= TAP_SLOP) return
      // Moved before the hold: this is a scroll or a swipe, not a drag.
      if (holdTimer.current !== undefined) clearTimeout(holdTimer.current)
      holdTimer.current = undefined
      setDrag(undefined)
      return
    }
    setPointer({ x: event.clientX, y: event.clientY })
  }

  const finish = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const current = dragRef.current
    if (holdTimer.current !== undefined) {
      clearTimeout(holdTimer.current)
      holdTimer.current = undefined
    }
    if (current === undefined) return
    const wasDrag = current.moved
    setDrag(undefined)
    setPointer(undefined)
    if (wasDrag) {
      const next = toFraction(event.clientX, event.clientY, current.offsetX, current.offsetY)
      movePet(current.id, next.x, next.y)
      return
    }
    // A tap opens the pet card. The pond is the only entry on the home, since
    // the dock's own button is hidden there.
    requestPetCard()
  }

  const onPointerCancel = (): void => {
    if (holdTimer.current !== undefined) clearTimeout(holdTimer.current)
    holdTimer.current = undefined
    setDrag(undefined)
    setPointer(undefined)
  }

  // Single click opens the card; a double click plays a clip instead, so the
  // pond stays playful without a second navigation. `dragRef` is already
  // cleared by the second pointerup, so the pet id comes from the target.
  const onDoubleClick = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    const id = event.currentTarget.getAttribute('data-pond-pet')
    if (id !== null) playRandom(id)
  }

  // Ctrl+C copies the hovered/focused pet, Ctrl+V pastes a duplicate. The pond
  // owns this rather than the card so a pet can be duplicated without opening
  // anything.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'c' && key !== 'v') return
      // `event.target` may be `window` or a text node; only elements can
      // carry the pond attributes.
      const target = event.target instanceof Element ? event.target : null
      // Never steal a copy/paste from an input or the composer.
      if (target?.closest('input, textarea, [contenteditable="true"]') != null) return
      const hovered = target?.closest('[data-pond-pet]') as HTMLElement | null
      const id = hovered?.getAttribute('data-pond-pet') ?? lastTouched.current
      if (id === undefined || id === null) return
      event.preventDefault()
      if (key === 'c') {
        clipboard.current = id
        return
      }
      if (clipboard.current === undefined) return
      const copy = duplicatePet(clipboard.current)
      if (copy === undefined) return
      // Each paste cascades from the copy just made, so repeated Ctrl+V builds
      // a wall instead of stacking every copy on one point.
      clipboard.current = copy.id
      lastTouched.current = copy.id
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [])

  const layout = useMemo(() => {
    if (rect === undefined) return []
    return pets.map((pet) => {
      const dragging = drag?.id === pet.id && drag.moved && pointer !== undefined
      const cx = dragging
        ? pointer.x - drag.offsetX
        : rect.left + pet.x * rect.width
      const cy = dragging
        ? pointer.y - drag.offsetY
        : rect.top + pet.y * rect.height
      return { pet, left: cx, top: cy, dragging }
    })
  }, [pets, rect, drag, pointer])

  if (rect === undefined) return null

  return (
    <div className={styles.pond} data-dsh-costacean-pond="true" aria-label={t('pondLabel')}>
      {layout.map(({ pet, left, top, dragging }) => {
        const reaction = reactions[pet.id]
        const state: WhaleState = reaction === undefined ? 'idle' : reaction.action
        const actionMs = reaction === undefined ? undefined : ACTION_SPECS[reaction.action].ms
        return (
          <button
            key={pet.id}
            type="button"
            className={styles.pet}
            data-pond-pet={pet.id}
            data-dragging={dragging ? 'true' : undefined}
            data-state={state}
            style={{ left, top }}
            aria-label={t('pondPetAria')}
            onPointerDown={(event) => { onPointerDown(event, pet) }}
            onPointerMove={onPointerMove}
            onPointerUp={finish}
            onPointerCancel={onPointerCancel}
            onDoubleClick={onDoubleClick}
            onContextMenu={(event) => { event.preventDefault() }}
          >
            <WhalePet
              state={state}
              skin={pet.skin}
              tick={animating ? tick : 0}
              {...(actionMs === undefined ? {} : { actionMs })}
              size={56}
              breathe={state === 'idle' && !reduced}
            />
          </button>
        )
      })}
    </div>
  )
}
