/**
 * The pet card: what a click on the whale opens.
 *
 * ## Why a card, not the full panel
 *
 * The whale sits on the composer, so a click is a glance — "what am I
 * spending, and how does the pet look today" — not navigation. The card keeps
 * that glance local: a bigger preview, today/month/budget, the six skins, and
 * the action catalogue, with one explicit footer button for the full panel.
 *
 * ## What it must never do
 *
 * - A budget state (`warn` / `over`) owns the tint. The preview always renders
 *   `budgetState` when it is not `idle`, so a skin can never hide a warning.
 * - `prefers-reduced-motion` and the `off` motion level stop the preview's
 *   frame loop; the card still opens and still shows the numbers.
 * - Closing returns focus to the pet button, and Escape closes the card.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CSSProperties } from 'react'
import type { BudgetState, WhaleAction, WhaleState } from './frames.ts'
import { ACTION_SPECS } from './frames.ts'
import { broadcastAction } from './actionBus.ts'
import { WHALE_SKINS, WHALE_SKIN_COLORS } from './settings.ts'
import type { ActionScope, PondPet, WhaleSkin } from './settings.ts'
import type { DisplayCurrency } from '../panel/format.ts'
import { formatEstimate, formatMoney } from '../panel/format.ts'
import { t } from '../locale.ts'
import styles from './PetCard.module.css'
import { WhalePet } from './WhalePet.tsx'

/** The figures the card shows, already formatted by the dock. */
export interface PetCardFigures {
  currency: DisplayCurrency
  displayRate?: number
  /** Today's spend in cents, or `undefined` while the first poll is in flight. */
  dayCents?: number
  monthCents?: number
  /** Session spend, when the host supplied one. */
  sessionCents?: number
  /** The chosen budget rule's counter and limit; `0` means no rule matched. */
  spentCents: number
  limitCents: number
}

export interface PetCardProps {
  /** Whether the card is open; the dock owns the state. */
  open: boolean
  onClose(): void
  /** Open the full panel; falls back to the legacy event when absent. */
  onOpenPanel?: (() => void) | undefined
  /** The budget verdict the pet is painted with. */
  budgetState: BudgetState
  figures: PetCardFigures
  /** Every pet in the pond, in order. */
  pets: readonly PondPet[]
  /** Recolour one pet. */
  onSkin(petId: string, skin: WhaleSkin): void
  /** Add a pet to the pond; returns the new pet. */
  onAddPet(): PondPet
  /** Remove one pet (the pond always keeps at least one). */
  onRemovePet(petId: string): void
  /** Play one action in the preview. */
  onAction(action: WhaleAction): void
  /** Whether the autonomous ring is running. */
  auto: boolean
  onAutoChange(auto: boolean): void
  /** Whether an action plays on every pet or only the selected one. */
  actionScope: ActionScope
  onActionScope(scope: ActionScope): void
  /** True when the preview must not animate (reduced motion / motion off). */
  reduced: boolean
}

/** Action groups, in display order; every label is a locale key. */
const ACTION_GROUPS: ReadonlyArray<{ label: string; actions: readonly WhaleAction[] }> = [
  {
    label: 'whaleGroupFeels',
    actions: ['happy', 'heart', 'cheer', 'wow', 'shy', 'worry', 'wink', 'tilt'],
  },
  {
    label: 'whaleGroupDaily',
    actions: ['blink', 'yawn', 'sleep', 'loaf', 'groom', 'coffee', 'donut', 'eatFish', 'nightSip', 'peek', 'stretch'],
  },
  {
    label: 'whaleGroupPlay',
    actions: ['swim', 'wave', 'spray', 'spout', 'pet', 'balance', 'salute', 'carry', 'chase'],
  },
  {
    label: 'whaleGroupEffects',
    actions: ['spinHop', 'flip', 'dive', 'bubble', 'sonar', 'star', 'party', 'tailFlip', 'sing', 'dance', 'note', 'look'],
  },
]

/**
 * The pet card.
 * @param props - open state, figures, skin and action handlers.
 */
export function PetCard({
  open, onClose, onOpenPanel, budgetState, figures, pets, onSkin, onAddPet, onRemovePet, onAction,
  auto, onAutoChange, actionScope, onActionScope, reduced,
}: PetCardProps) {
  const titleId = useId()
  const cardRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  // Above the pet by default; flipped below when the card would leave the
  // viewport (the composer sits high on the blank home). The height is capped
  // to the room actually available, so the action list scrolls inside it.
  const [placement, setPlacement] = useState<'above' | 'below' | 'center'>('above')
  const [maxHeight, setMaxHeight] = useState<number | undefined>(undefined)
  // Viewport coordinates of the dock, so the card can be portalled to <body>
  // and positioned with `position: fixed`. Staying inside the dock would trap
  // it in the dock's stacking context (z-index 6), under the home activity
  // card (z-index 20), no matter how high its own z-index is.
  const [anchor, setAnchor] = useState<{ top: number; bottom: number; right: number } | undefined>(undefined)
  // The preview plays a chip locally: the dock's own animation happens behind
  // this card, so forwarding the action alone would leave the preview still.
  const [reaction, setReaction] = useState<WhaleAction | null>(null)
  const [tick, setTick] = useState(0)
  // Which pet the skin swatches and the single-pet action scope apply to.
  const [selectedId, setSelectedId] = useState<string | undefined>(pets[0]?.id)
  const selected = pets.find(pet => pet.id === selectedId) ?? pets[0]
  const selectedKey = selected?.id

  // A pet added or removed elsewhere must not leave a dangling selection.
  useEffect(() => {
    if (selectedKey !== undefined && selectedKey !== selectedId) setSelectedId(selectedKey)
  }, [selectedKey, selectedId])

  useLayoutEffect(() => {
    if (!open) return
    const card = cardRef.current
    const dock = card?.parentElement
    if (card === null || dock === null || dock === undefined) return
    const dockRect = dock.getBoundingClientRect()
    const roomAbove = dockRect.top - 12
    const roomBelow = window.innerHeight - dockRect.bottom - 12
    // Decide by the room available, not by the card's own height: the card's
    // height depends on this decision, so measuring it here would be circular.
    // The card needs ~250px for its fixed parts (title, figures, skins, footer)
    // plus room for a few action chips. When neither side can give that — a
    // small window, or the desktop app's 1.5× scale — a popover cannot fit;
    // centre it in the viewport instead so nothing is clipped.
    const NEEDS = 250
    const next: 'above' | 'below' | 'center' = roomAbove >= NEEDS || roomBelow >= NEEDS
      ? (roomAbove >= NEEDS ? 'above' : 'below')
      : 'center'
    setPlacement(next)
    setAnchor({
      top: Math.round(dockRect.top),
      bottom: Math.round(dockRect.bottom),
      right: Math.round(window.innerWidth - dockRect.right),
    })
    setMaxHeight(next === 'center'
      ? Math.max(220, Math.floor(window.innerHeight - 24))
      : Math.max(200, Math.floor(next === 'above' ? roomAbove : roomBelow)))
  }, [open, figures.limitCents])

  // Escape closes; the listener only exists while the card is open.
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose() }
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [open, onClose])

  // A click outside the card closes it. The pet button is excluded so its own
  // click (which toggles) is not immediately undone by this handler.
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event: MouseEvent): void => {
      const target = event.target as Node | null
      if (target === null) return
      if (cardRef.current?.contains(target) === true) return
      if ((target as HTMLElement).closest?.('[data-dsh-costacean-whale="dock"]') !== null) return
      // A click on a pond pet is a request to open the card, not a dismissal:
      // closing here made the card flash and vanish on every tap.
      if ((target as HTMLElement).closest?.('[data-dsh-costacean-pond]') !== null) return
      onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('mousedown', onDown) }
  }, [open, onClose])

  // Focus lands on the close button when the card opens, so Escape and Tab
  // both start from inside it. Closing hands focus back to the pet button:
  // keyboard users must not be dropped onto <body>. Only a real open→closed
  // transition moves focus — the card also mounts closed, and stealing focus
  // then would hover the pet and pop its bubble on page load.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) {
      wasOpen.current = true
      closeRef.current?.focus()
      return
    }
    if (!wasOpen.current) return
    wasOpen.current = false
    const pet = document.querySelector<HTMLButtonElement>('[data-dsh-costacean-whale="dock"] button[aria-label]')
    pet?.focus()
  }, [open])

  // Retire the preview's reaction after its own duration.
  useEffect(() => {
    if (reaction === null) return undefined
    const id = setTimeout(() => { setReaction(null) }, ACTION_SPECS[reaction].ms)
    return () => { clearTimeout(id) }
  }, [reaction])

  // Frame ticks at 10 fps while the preview reaction has more than one pose.
  const previewAnimating = reaction !== null && budgetState === 'idle' && !reduced
    && (ACTION_SPECS[reaction].frames > 1 || ACTION_SPECS[reaction].motion !== undefined)
  useEffect(() => {
    if (!open || !previewAnimating) {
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
  }, [open, previewAnimating])

  const play = useCallback((action: WhaleAction) => {
    setReaction(action)
    onAction(action)
    // The pond is a separate subtree; the bus carries the clip to it. In
    // `selected` scope only the pet being previewed plays.
    broadcastAction(action, actionScope === 'selected' && selected !== undefined ? selected.id : 'all')
  }, [onAction, actionScope, selected])

  // A budget state owns the preview; otherwise the chip being played does.
  const previewState: WhaleState = budgetState !== 'idle'
    ? budgetState
    : reaction ?? 'idle'
  const currency = figures.currency
  const money = (cents: number): string => formatMoney(cents, currency)
  const estimate = (cents: number): string | undefined => formatEstimate(cents, currency, figures.displayRate)

  if (!open) return null

  const figureRow = (label: string, cents: number | undefined): JSX.Element => (
    <div className={styles.row}>
      <span className={styles.rowLabel}>{label}</span>
      <span className={styles.rowValue}>
        {cents === undefined ? '—' : money(cents)}
        {cents === undefined || estimate(cents) === undefined
          ? null
          : <em className={styles.rowEstimate}>{estimate(cents)}</em>}
      </span>
    </div>
  )

  // Portalled to <body>: a fixed-position child of the dock would still be
  // clipped and stacked by it. The anchor is the dock's viewport rect; `bottom`
  // is used above the pet so the card's own height never has to be known.
  const position: CSSProperties | undefined = placement === 'center' || anchor === undefined
    ? undefined
    : placement === 'above'
      ? { bottom: window.innerHeight - anchor.top + 8, right: anchor.right }
      : { top: anchor.bottom + 8, right: anchor.right }

  const card = (
    <div
      ref={cardRef}
      className={styles.card}
      data-dsh-costacean-pet-card="true"
      data-level={budgetState}
      data-placement={placement}
      data-preview-state={previewState}
      style={{ ...position, ...(maxHeight === undefined ? {} : { maxHeight }) }}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
    >
      <header className={styles.head}>
        <span className={styles.title} id={titleId}>{t('whaleCardTitle')}</span>
        <button ref={closeRef} type="button" className={styles.close} aria-label={t('whaleCardClose')} onClick={onClose}>×</button>
      </header>

      <div className={styles.preview} data-state={budgetState}>
        <div className={styles.previewStrip} role="listbox" aria-label={t('pondLabel')}>
          {pets.map((pet, index) => (
            <div
              key={pet.id}
              className={styles.previewItem}
              data-pet-preview={pet.id}
              data-active={pet.id === selectedKey ? 'true' : undefined}
              role="option"
              aria-selected={pet.id === selectedKey}
              tabIndex={0}
              onClick={() => { setSelectedId(pet.id) }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedId(pet.id) }
              }}
            >
              <WhalePet
                state={previewState}
                skin={pet.skin}
                tick={previewAnimating ? tick : 0}
                {...(reaction === null ? {} : { actionMs: ACTION_SPECS[reaction].ms })}
                size={56}
                label={t('whalePetIndex', { index: index + 1 })}
              />
              {pets.length > 1
                ? (
                    <button
                      type="button"
                      className={styles.previewRemove}
                      data-pet-remove={pet.id}
                      aria-label={t('pondRemovePet', { index: index + 1 })}
                      onClick={(event) => { event.stopPropagation(); onRemovePet(pet.id) }}
                    >
                      ×
                    </button>
                  )
                : null}
            </div>
          ))}
          <button
            type="button"
            className={styles.previewAdd}
            data-pet-add="true"
            aria-label={t('pondAddPet')}
            title={t('pondAddPet')}
            onClick={() => {
              const pet = onAddPet()
              setSelectedId(pet.id)
            }}
          >
            +
          </button>
        </div>
        {reduced ? <span className={styles.reduced}>{t('whaleReduced')}</span> : null}
      </div>

      <section className={styles.figures} aria-label={t('whaleCardFigures')}>
        {figureRow(t('today'), figures.dayCents)}
        {figureRow(t('month'), figures.monthCents)}
        {figures.limitCents > 0
          ? (
              <div className={styles.row} data-tone={budgetState}>
                <span className={styles.rowLabel}>{t('budget')}</span>
                <span className={styles.rowValue}>
                  {money(figures.spentCents)} / {money(figures.limitCents)}
                </span>
              </div>
            )
          : null}
        {figures.sessionCents === undefined
          ? null
          : figureRow(t('session'), figures.sessionCents)}
      </section>

      <section className={styles.section} aria-label={t('whaleSkin')}>
        <span className={styles.sectionLabel}>{t('whaleSkin')}</span>
        <div className={styles.skins}>
          {WHALE_SKINS.map(id => (
            <button
              key={id}
              type="button"
              className={styles.skin}
              data-dsh-costacean-skin={id}
              data-active={id === selected?.skin ? 'true' : undefined}
              aria-pressed={id === selected?.skin}
              aria-label={t(`whaleSkin_${id}`)}
              title={t(`whaleSkin_${id}`)}
              onClick={() => { if (selected !== undefined) onSkin(selected.id, id) }}
            >
              <span
                className={styles.skinDot}
                style={{ background: WHALE_SKIN_COLORS[id] ?? 'currentColor' }}
              />
            </button>
          ))}
        </div>
      </section>

      <section className={styles.actions} aria-label={t('whaleActions')}>
        <div className={styles.sectionHead}>
          <span className={styles.sectionLabel}>{t('whaleActions')}</span>
          <span className={styles.actionToggles}>
            <button
              type="button"
              className={styles.scope}
              data-action-scope="true"
              data-scope={actionScope}
              aria-label={t('whaleActionScope')}
              title={t('whaleActionScopeHint')}
              onClick={() => { onActionScope(actionScope === 'all' ? 'selected' : 'all') }}
            >
              {actionScope === 'all' ? t('whaleScopeAll') : t('whaleScopeSelected')}
            </button>
            <button
              type="button"
              role="switch"
              className={styles.auto}
              aria-checked={auto}
              data-on={auto ? 'true' : undefined}
              onClick={() => { onAutoChange(!auto) }}
            >
              <span className={styles.autoTrack} aria-hidden="true"><span className={styles.autoKnob} /></span>
              <span className={styles.autoLabel}>{t('whaleAuto')}</span>
            </button>
          </span>
        </div>
        <div className={styles.actionScroll}>
          {ACTION_GROUPS.map(group => (
            <div key={group.label} className={styles.actionGroup}>
              <span className={styles.actionGroupLabel}>{t(group.label)}</span>
              <div className={styles.chips}>
                {group.actions.map(action => (
                  <button
                    key={action}
                    type="button"
                    className={styles.chip}
                    data-dsh-costacean-action={action}
                    onClick={() => { play(action) }}
                  >
                    {t(`whaleAction_${action}`)}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <footer className={styles.foot}>
        <button
          type="button"
          className={styles.openPanel}
          data-dsh-costacean-open-panel="true"
          onClick={() => {
            onClose()
            if (onOpenPanel !== undefined) onOpenPanel()
            else if (typeof window !== 'undefined' && typeof window.Event === 'function') {
              window.dispatchEvent(new window.Event('dsh-costacean:open'))
            }
          }}
        >
          {t('whaleOpenPanel')} →
        </button>
        <span className={styles.footHint}>{t('whaleActionDuration', { ms: ACTION_SPECS.wave.ms })}</span>
      </footer>
    </div>
  )

  return typeof document === 'undefined' ? card : createPortal(card, document.body)
}
