/**
 * The input-dock whale: a 128×96 pixel pet above the composer.
 *
 * ## Data and refresh
 *
 * One `fetchSummary('day')` on mount, then one every {@link REFRESH_MS}. The
 * interval is cleared while `document.visibilityState` is `hidden` and
 * re-armed (with an immediate fetch) when the page becomes visible again, so
 * a background tab neither polls nor drifts. The month figure is fetched once
 * per mount; the budget rules once per mount and whenever the current cwd
 * changes (a failed read is retried on the next arm or interval tick). Every
 * effect tears down on unmount, including the animation frame and timers.
 *
 * ## Motion and the action ring
 *
 * The pet is a set of SVG `<path>`s, one per tint — no canvas, no WebGL, no
 * library. The 128×96 mask is sampled from the official FishLogo; prop anchors
 * stay on the old 24×18 layer (scaled 16/3), but the props themselves are
 * stamped as 1×1 sprite cells, so they keep their placement and read at the
 * higher resolution. While the budget is quiet an action ring plays
 * one clip every
 * {@link BLINK_MS}: the reference Prism whale vocabulary (spout, wave, fish,
 * yawn, peek, loaf, sleep, cheer, note, heart, coffee, donut…) plus this
 * plugin's exclusives (spin-hop, flip, dive, bubble, sonar, dance, party,
 * star, tail flip, shy, look…). Each clip has its own shape frames and an
 * optional compositor-driven whole-body motion (`data-motion` on the SVG).
 * A `requestAnimationFrame` loop runs only while a clip has multi-frame
 * shapes; a resting whale repaints nothing, so the dock costs 0 fps at rest.
 * `prefers-reduced-motion: reduce` pins frame 0, stops the ring and the loop,
 * and disables the spend-spout and hover greeting.
 *
 * ## State
 *
 * The budget state (`stateFor`) always wins: `warn` / `over` recolour the
 * idle shape and block the action ring, hover greeting and spend spout. The
 * limit and the spend it grades come from `evaluateBudget` — the very call the
 * dashboard hero makes, with this session's cwd as the workspace focus — so
 * the pet and the panel can never disagree about which rule is active or
 * which counter it grades. `limitCents` overrides it for a pinned host.
 * While the budget is quiet, a rise in today's spend
 * plays the big `spout` (money went out), the first hover of a burst plays
 * `wave`, and the ring keeps the pet alive. A click dispatches the shared
 * `dsh-costacean:open` event the overlay seat listens for.
 *
 * ## What "this session" can honestly say
 *
 * `/dsh-costacean/api/summary` has no session dimension (the rollup is day/month
 * only), but `/dsh-costacean/api/sessions` carries one row per session with its own
 * day, month and all-time totals. The dock polls that list alongside the
 * summaries, so "this session" is the row for the seat's `sessionId`; a
 * host-supplied `sessionCents` still wins, and with neither the bubble says
 * the figure is unavailable rather than inventing one.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { BudgetFocus, BudgetRule, PeriodTotals, Totals } from '../../budget.ts'
import { evaluateBudget } from '../../budget.ts'
import type { SessionRow } from '../../insights.ts'
import type { Summary } from '../../rollup.ts'
import { fetchBudgets, fetchSessions, fetchSummary } from '../api.ts'
import { useDisplayRate, useLocale, useWhaleMotion } from '../hooks.ts'
import { t } from '../locale.ts'
import { formatMoney, formatTokens } from '../panel/format.ts'
import type { BudgetState, WhaleAction, WhaleState } from './frames.ts'
import './composer-decor.css'
import { ACTION_SPECS, AUTONOMOUS_ACTIONS, stateFor } from './frames.ts'
import { WHALE_SKIN_COLORS, addPet, removePet, selectPetSkin, setActionScope, setWhaleAuto, subscribeWhalePrefs, whalePrefs } from './settings.ts'
import type { ActionScope, PondPet } from './settings.ts'
import { PetCard } from './PetCard.tsx'
import { PET_CARD_EVENT } from './actionBus.ts'
import { WhalePet } from './WhalePet.tsx'
import type { WhaleSkin } from './settings.ts'
import styles from './WhaleDock.module.css'

/** DOM event the panel listens for (declared in ../panel/CostPanel.tsx). */
const OPEN_EVENT = 'dsh-costacean:open'

/** How often the dock re-reads today's summary while visible. */
export const REFRESH_MS = 30_000

/**
 * Gap between autonomous actions while the budget is quiet, in ms. The name is
 * kept for tests and for the settings docs; the pet now plays a whole action
 * ring here, not only a blink.
 */
export const BLINK_MS = 7_000

/** The slice of the session list the seat reads for the workspace fallback. */
export interface SessionsLike {
  byId: Record<string, { cwd?: string } | undefined>
}

/** A selector hook over {@link SessionsLike}; matches the slot kit's shape. */
export type UseSessions = <T>(selector: (state: SessionsLike) => T) => T

/** Props the input-dock slot may hand down; all optional. */
export interface WhaleDockProps {
  /**
   * Spend for the current session, in the price book's currency cents. The
   * summary API has no session cut yet, so this stays undefined on the real
   * host and the bubble says so instead of printing a fabricated number.
   */
  sessionCents?: number
  /**
   * Open the full panel. The client entry wires this to the host layout
   * service (`selectPanel`); when it is absent the card falls back to the
   * legacy `dsh-costacean:open` event.
   */
  onOpenPanel?: (() => void) | undefined
  /**
   * Explicit budget limit in cents. When `> 0` it overrides the rule the dock
   * reads from `/dsh-costacean/api/budgets`, so a host can pin a limit.
   */
  limitCents?: number
  /**
   * The current session's working directory, used to match a
   * `workspace`-scoped budget rule when no global rule exists. The seat
   * resolves it from the session list; absent means only global rules apply.
   */
  cwd?: string | undefined
  /**
   * The session the main view is showing. When present, the dock reads that
   * session's own figures from `/sessions`, so the bubble's "this session"
   * line and a `session`-scoped budget rule both have a real counter.
   */
  sessionId?: string | undefined
}

/** The facts the pet needs from the two summary windows. */
interface Snapshot {
  dayCents: number
  monthCents: number
  dayTokens: number
  currency: Summary['currency']
  /**
   * Per-workspace spend for each window. The `day` summary's buckets are
   * day-window buckets and the `month` summary's are month-window ones, which
   * is exactly the split `budget.ts` grades a workspace rule against.
   */
  dayByWorkspace: ReadonlyMap<string, number>
  monthByWorkspace: ReadonlyMap<string, number>
}

/** Index a summary's workspace buckets by cwd. */
function workspaceCents(summary: Summary): ReadonlyMap<string, number> {
  return new Map(summary.byWorkspace.map(bucket => [bucket.key, bucket.cents]))
}

/** Sum a summary's token column from its daily cut (the panel's rule). */
function tokensOf(summary: Summary): number {
  let total = 0
  for (const day of summary.byDay) total += day.tokens
  return total
}

/** A motion preference that is safe to read during render and in tests. */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** The whale on/off switch, subscribed so a mounted dock reacts immediately. */
function useWhaleEnabled(): boolean {
  const [enabled, setEnabled] = useState(whalePrefs.enabled)
  useEffect(() => subscribeWhalePrefs((prefs) => { setEnabled(prefs.enabled) }), [])
  return enabled
}

/**
 * Whether the blank home is showing. `HeroFrame` marks it on <body>, and the
 * home may appear or disappear without the dock remounting, so this observes
 * the attribute rather than sampling it once.
 */
function useHomePhase(): boolean {
  const [home, setHome] = useState(() => typeof document !== 'undefined'
    && document.body?.hasAttribute('data-dsh-costacean-hero') === true)
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined
    const read = (): void => { setHome(document.body.hasAttribute('data-dsh-costacean-hero')) }
    read()
    const observer = new MutationObserver(read)
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-dsh-costacean-hero'] })
    return () => { observer.disconnect() }
  }, [])
  return home
}

/** Whether an action plays on every pet or the selected one. */
function useActionScope(): ActionScope {
  const [scope, setScope] = useState<ActionScope>(whalePrefs.actionScope)
  useEffect(() => subscribeWhalePrefs((prefs) => { setScope(prefs.actionScope) }), [])
  return scope
}

/** Every pond pet, subscribed so the card's previews follow add/remove/skin. */
function usePondPets(): readonly PondPet[] {
  const [pets, setPets] = useState<readonly PondPet[]>(whalePrefs.pets)
  useEffect(() => subscribeWhalePrefs((prefs) => { setPets([...prefs.pets]) }), [])
  return pets
}

/** The pet's body colour, subscribed so a settings change repaints it. */
function useWhaleSkin(): WhaleSkin {
  const [skin, setSkin] = useState(whalePrefs.pets[0]?.skin ?? whalePrefs.skin)
  useEffect(() => subscribeWhalePrefs((prefs) => { setSkin(prefs.pets[0]?.skin ?? prefs.skin) }), [])
  return skin
}

/** Whether the idle action ring runs, persisted with the other whale prefs. */
function useWhaleAuto(): boolean {
  const [auto, setAuto] = useState(whalePrefs.auto)
  useEffect(() => subscribeWhalePrefs((prefs) => { setAuto(prefs.auto) }), [])
  return auto
}

/** Subscribe to the reduced-motion preference so a change re-renders the pet. */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (): void => { setReduced(query.matches) }
    if (typeof query.addEventListener === 'function') query.addEventListener('change', onChange)
    else if (typeof query.addListener === 'function') query.addListener(onChange)
    return () => {
      if (typeof query.removeEventListener === 'function') query.removeEventListener('change', onChange)
      else if (typeof query.removeListener === 'function') query.removeListener(onChange)
    }
  }, [])
  return reduced
}

/** Dispatch the shared open event on the window, when there is one. */
function requestOpen(): void {
  if (typeof window === 'undefined' || typeof window.Event !== 'function') return
  window.dispatchEvent(new window.Event(OPEN_EVENT))
}

/** Empty totals, shared because `evaluateBudget` never mutates its input. */
const NO_TOTALS: Totals = { globalDayCents: 0, globalMonthCents: 0, bySession: {}, byWorkspace: {}, byPreset: {} }

/**
 * Build the same `Totals` shape the dashboard feeds `evaluateBudget` from one
 * dock snapshot. Session and preset cuts are not in the summary windows; a
 * rule scoped there simply finds no focus key and does not match, exactly as
 * it would in the panel with an unknown focus.
 */
function totalsOf(snapshot: Snapshot | null, sessions: readonly SessionRow[]): Totals {
  if (snapshot === null) return NO_TOTALS
  const byWorkspace: Record<string, PeriodTotals> = {}
  for (const [key, day] of snapshot.dayByWorkspace) {
    ;(byWorkspace[key] ??= { day: 0, month: 0 }).day = day
  }
  for (const [key, month] of snapshot.monthByWorkspace) {
    ;(byWorkspace[key] ??= { day: 0, month: 0 }).month = month
  }
  // Session rows carry the period counters the session list route already
  // computes; `preset` is not a column there, so preset rules stay unmatched
  // rather than silently grading the workspace bucket.
  const bySession: Record<string, PeriodTotals> = {}
  for (const row of sessions) bySession[row.id] = { day: row.dayCents, month: row.monthCents }
  return {
    globalDayCents: snapshot.dayCents,
    globalMonthCents: snapshot.monthCents,
    bySession,
    byWorkspace,
    byPreset: {},
  }
}

/**
 * The pixel pet. Renders nothing when the whale is switched off; the switch is
 * a shared preference subscribed here, so flipping it in settings removes an
 * already-mounted pet without a reload.
 * @param props - optional session spend, limit override and workspace cwd.
 */
export function WhaleDock({ sessionCents, limitCents, cwd, sessionId, onOpenPanel }: WhaleDockProps) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [budgetRules, setBudgetRules] = useState<readonly BudgetRule[]>([])
  const [sessionRows, setSessionRows] = useState<readonly SessionRow[]>([])
  const [tick, setTick] = useState(0)
  const [reaction, setReaction] = useState<WhaleAction | null>(null)
  const [hovered, setHovered] = useState(false)
  const [cardOpen, setCardOpen] = useState(false)
  // The idle ring is on by default; the card's switch can silence it.
  const auto = useWhaleAuto()
  const bubbleId = useId()
  useLocale()
  const displayRate = useDisplayRate()
  const enabled = useWhaleEnabled()
  const skin = useWhaleSkin()
  // On the home the pond owns the pets; the dock keeps only the card seat.
  const home = useHomePhase()

  // The pond's double click asks for this card; the pet button is hidden on
  // the home, so without this listener there would be no way to open it.
  useEffect(() => {
    const open = (): void => { setCardOpen(true) }
    window.addEventListener(PET_CARD_EVENT, open)
    return () => { window.removeEventListener(PET_CARD_EVENT, open) }
  }, [])
  const pets = usePondPets()
  const actionScope = useActionScope()
  const systemReduced = useReducedMotion()
  const motion = useWhaleMotion()
  // `off` is exactly reduced motion; `subtle` keeps only the CSS breathing.
  const reduced = systemReduced || motion === 'off'
  const subtle = motion === 'subtle' && !reduced
  // A mirror the poll can read without re-subscribing when the preference
  // flips; the line below keeps it current on every render.
  const reducedRef = useRef(reduced)
  reducedRef.current = reduced
  const subtleRef = useRef(subtle)
  subtleRef.current = subtle
  // The last day figure we saw, to detect "money went out" between polls.
  const lastDayCents = useRef<number | null>(null)
  // Mirrors for the long-lived scheduler: it must see the current budget and
  // the last greeting without re-arming every render.
  const budgetStateRef = useRef<BudgetState>('idle')
  const greetedAt = useRef(0)

  // The pet grades the same rule and counter the panel does: one call to
  // `evaluateBudget`, with the current cwd as the workspace focus. The session
  // figure is display-only — grading it against a workspace/global limit would
  // compare two different things.
  const totals = useMemo(() => totalsOf(snapshot, sessionRows), [snapshot, sessionRows])
  const focus = useMemo<BudgetFocus>(() => ({
    ...(sessionId === undefined ? {} : { session: sessionId }),
    ...(cwd === undefined || cwd === '' ? {} : { workspace: cwd }),
  }), [sessionId, cwd])
  const verdict = useMemo(
    () => evaluateBudget(budgetRules, totals, Date.now(), focus),
    [budgetRules, totals, focus],
  )
  // A host-pinned limit is paired with the session figure the host also
  // supplies; a rule from `evaluateBudget` is graded against its own counter.
  const activeLimit = limitCents !== undefined && limitCents > 0
    ? { limitCents, spentCents: sessionCents ?? snapshot?.dayCents ?? 0 }
    : verdict
  const spent = activeLimit.spentCents
  // "This session" is that session's own all-time total, read from the list
  // row for `sessionId`; a host-supplied `sessionCents` still wins.
  const sessionSpend = sessionCents ?? (sessionId === undefined
    ? undefined
    : sessionRows.find(row => row.id === sessionId)?.cents)
  const budgetState: BudgetState = stateFor(spent, activeLimit.limitCents)
  budgetStateRef.current = budgetState
  // The budget state always wins: a colour change must never wait on a reaction.
  const state: WhaleState = budgetState === 'idle' && reaction !== null ? reaction : budgetState
  const spec = reaction === null ? undefined : ACTION_SPECS[reaction]

  /** Apply one day summary without discarding a month figure already fetched. */
  const applyDay = useCallback((day: Summary) => {
    setSnapshot((current) => {
      const next: Snapshot = {
        dayCents: day.totalCents,
        monthCents: current?.monthCents ?? 0,
        dayTokens: tokensOf(day),
        currency: day.currency,
        dayByWorkspace: workspaceCents(day),
        monthByWorkspace: current?.monthByWorkspace ?? new Map(),
      }
      return next
    })
    const previous = lastDayCents.current
    lastDayCents.current = day.totalCents
    // A rising day total means tokens were just billed: a full spout. Reduced
    // motion suppresses the reaction; the figure still updates.
    if (previous !== null && day.totalCents > previous && !reducedRef.current && !subtleRef.current) setReaction('spout')
  }, [])

  /** Apply one month summary, keeping the day figures. */
  const applyMonth = useCallback((month: Summary) => {
    setSnapshot((current) => ({
      dayCents: current?.dayCents ?? 0,
      monthCents: month.totalCents,
      dayTokens: current?.dayTokens ?? 0,
      currency: current?.currency ?? month.currency,
      dayByWorkspace: current?.dayByWorkspace ?? new Map(),
      monthByWorkspace: workspaceCents(month),
    }))
  }, [])

  // Today's summary: fetch now, then every REFRESH_MS while the page is visible.
  // Budget rules ride the same arm/disarm cycle: they change rarely, so only
  // the first fetch after each (re)arm refreshes them.
  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const load = (): void => {
      void fetchSummary('day').then(
        (day) => { if (!cancelled) applyDay(day) },
        () => { /* a failed poll keeps the last good figure */ },
      )
    }
    // Budget rules only refresh on the first arm and on the cwd changing; a
    // 30-second poll would be noise for rules that change by hand. A failed
    // fetch clears the flag so the next visible re-arm (or the next interval
    // tick) tries again instead of the pet silently staying idle forever.
    let budgetLoaded = false
    const loadBudget = (): void => {
      budgetLoaded = true
      void fetchBudgets().then(
        (rules) => {
          if (cancelled) return
          setBudgetRules(Array.isArray(rules) ? rules : [])
        },
        () => {
          // Keep the previous limit; the next arm retries.
          budgetLoaded = false
        },
      )
    }
    // The session list supplies the per-session counters a `session`-scoped
    // rule needs and the bubble's "this session" figure. It is cheap next to
    // the summaries and already period-cut, so it rides the same poll.
    const loadSessions = (): void => {
      void fetchSessions().then(
        (rows) => { if (!cancelled) setSessionRows(Array.isArray(rows) ? rows : []) },
        () => { /* keep the previous rows; the bubble falls back to "—" */ },
      )
    }
    const start = (): void => {
      if (timer !== undefined) return
      load()
      loadSessions()
      if (!budgetLoaded) loadBudget()
      timer = setInterval(() => {
        load()
        loadSessions()
        if (!budgetLoaded) loadBudget()
      }, REFRESH_MS)
    }
    const stop = (): void => {
      if (timer === undefined) return
      clearInterval(timer)
      timer = undefined
    }
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') stop()
      else start()
    }

    if (document.visibilityState !== 'hidden') start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, applyDay, cwd])

  // The month window feeds the bubble only; one fetch per mount is enough.
  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    void fetchSummary('month').then(
      (month) => { if (!cancelled) applyMonth(month) },
      () => { /* the bubble shows the day figure without the month one */ },
    )
    return () => { cancelled = true }
  }, [enabled, applyMonth])

  // The autonomous action ring: one action every BLINK_MS while the budget is
  // quiet. The first is a swim, so the pet visibly moves soon after mounting;
  // afterwards the ring walks the whole vocabulary. Reduced motion stops the
  // ring, and `subtle` keeps only the CSS breathing.
  useEffect(() => {
    if (!enabled || reduced || subtle || !auto) return undefined
    let index = 0
    const id = setInterval(() => {
      if (budgetStateRef.current !== 'idle') return
      setReaction((current) => {
        if (current !== null) return current
        const picked = AUTONOMOUS_ACTIONS[index % AUTONOMOUS_ACTIONS.length]!
        index += 1
        return picked
      })
    }, BLINK_MS)
    return () => { clearInterval(id) }
  }, [enabled, reduced, subtle, auto])

  // Retire an action after its own duration. Keyed on the action value so a
  // fresh spout restarts its own timer.
  useEffect(() => {
    if (reaction === null) return undefined
    const id = setTimeout(() => { setReaction(null) }, ACTION_SPECS[reaction].ms)
    return () => { clearTimeout(id) }
  }, [reaction])

  // Shape frames tick at 10 fps while the action has more than one pose;
  // whole-body motion (hop/spin/…) is a CSS animation on the SVG.
  const animating = reaction !== null && budgetState === 'idle' && !reduced
    && spec !== undefined && (spec.frames > 1 || spec.motion !== undefined)
  useEffect(() => {
    if (!enabled || !animating) {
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
  }, [enabled, animating])

  // Idle breathing rides a CSS keyframe (compositor-driven, no JS frame loop),
  // so the resting pet is alive without spending a requestAnimationFrame.
  // `subtle` keeps exactly this: the CSS breathing, no frame loop or actions.
  const breathe = state === 'idle' && !reduced

  const money = useCallback(
    (cents: number): string => formatMoney(cents, snapshot?.currency ?? 'USD'),
    [snapshot?.currency],
  )

  if (!enabled) return null

  const limit = activeLimit.limitCents

  return (
    <div
      className={styles.dock}
      data-dsh-costacean-whale="dock"
      data-state={state}
      data-level={budgetState}
      data-skin={skin}
      style={{ '--whale-skin': WHALE_SKIN_COLORS[skin] } as CSSProperties}
    >
      {home ? null : (
      <button
        type="button"
        className={styles.pet}
        aria-label={t('whaleAria')}
        aria-describedby={hovered && !cardOpen ? bubbleId : undefined}
        aria-expanded={cardOpen}
        onClick={() => { setCardOpen(open => !open) }}
        onMouseEnter={() => {
          if (cardOpen) return
          setHovered(true)
          // A greeting on the first hover of a burst; budget states stay put.
          if (budgetStateRef.current !== 'idle' || reducedRef.current || subtleRef.current) return
          const now = Date.now()
          if (now - greetedAt.current < 5_000) return
          greetedAt.current = now
          setReaction(current => (current === null ? 'wave' : current))
        }}
        onMouseLeave={() => { setHovered(false) }}
        onFocus={() => { setHovered(true) }}
        onBlur={() => { setHovered(false) }}
      >
        <WhalePet
          state={state}
          skin={skin}
          tick={animating ? tick : 0}
          {...(spec === undefined ? {} : { actionMs: spec.ms })}
          size={48}
          className={breathe ? styles.breathe : undefined}
          label={t('whaleShapeAria')}
        />
      </button>
      )}
      <PetCard
        open={cardOpen}
        onClose={() => { setCardOpen(false) }}
        {...(onOpenPanel === undefined ? {} : { onOpenPanel })}
        budgetState={budgetState}
        figures={{
          currency: snapshot?.currency ?? 'USD',
          ...(displayRate === undefined ? {} : { displayRate }),
          ...(snapshot === null ? {} : { dayCents: snapshot.dayCents, monthCents: snapshot.monthCents }),
          ...(sessionSpend === undefined ? {} : { sessionCents: sessionSpend }),
          spentCents: spent,
          limitCents: activeLimit.limitCents,
        }}
        pets={pets}
        onSkin={(petId, next) => { selectPetSkin(petId, next) }}
        onAddPet={addPet}
        onRemovePet={removePet}
        onAction={(action) => { setReaction(action) }}
        auto={auto}
        onAutoChange={(next) => { setWhaleAuto(next) }}
        actionScope={actionScope}
        onActionScope={(next) => { setActionScope(next) }}
        reduced={reduced}
      />
      {hovered && !cardOpen
        ? (
          <div className={styles.bubble} id={bubbleId} role="tooltip">
            <span className={styles.bubbleRow}>
              <span className={styles.bubbleLabel}>{t('session')}</span>
              <span className={styles.bubbleValue} data-dsh-costacean-whale-session="true">
                {sessionSpend === undefined ? t('needSessionContext') : money(sessionSpend)}
              </span>
            </span>
            <span className={styles.bubbleRow}>
              <span className={styles.bubbleLabel}>{t('today')}</span>
              <span className={styles.bubbleValue} data-dsh-costacean-whale-day="true">
                {snapshot === null ? '—' : money(snapshot.dayCents)}
              </span>
            </span>
            <span className={styles.bubbleRow}>
              <span className={styles.bubbleLabel}>{t('month')}</span>
              <span className={styles.bubbleValue} data-dsh-costacean-whale-month="true">
                {snapshot === null ? '—' : money(snapshot.monthCents)}
              </span>
            </span>
            {limit > 0
              ? (
                <span className={styles.bubbleRow} data-tone={budgetState}>
                  <span className={styles.bubbleLabel}>{t('budget')}</span>
                  <span className={styles.bubbleValue}>{money(spent)} / {money(limit)}</span>
                </span>
              )
              : null}
            {snapshot === null
              ? null
              : (
                <span className={styles.bubbleHint}>
                  {t('tokensToday', { tokens: formatTokens(snapshot.dayTokens) })}
                </span>
              )}
          </div>
        )
        : null}
    </div>
  )
}
