/**
 * Client entry: register the cost panel, the sidebar affordance, the input-dock
 * whale and the settings section.
 *
 * ## Why the footer action is unconditional
 *
 * `sidebar.panellist` and `main` only exist on newer hosts. `slots.inject`
 * silently waits forever for an undeclared slot — it never reports the miss —
 * so registering only the native panel would make the plugin look installed
 * but invisible on 0.1.x. The `sidebar.footer.action` entry is therefore
 * registered on every host: without a native panel it is the only way in,
 * and with one it is a shortcut. Its label is a thunk and the component reads
 * the registration's observable native-panel flag at render time, so neither a
 * later declaration nor a collapsed one can leave stale copy behind.
 *
 * ## Dependencies
 *
 * The host API is consumed structurally: `@deepseek-ai/*` stays a peer
 * dependency with no runtime import. React is the only runtime import; the
 * shell's module table supplies it, so the bundle keeps `react` and
 * `react/jsx-runtime` external (peer + devDep) and `dsh.client.external` is
 * empty — nothing else is requested from the table.
 */
import { createElement } from 'react'
import { t } from './locale.ts'
import { applyThemeToDocument, getAccentTone, getHeroScene, getThemeMode, setHostThemeService, subscribeAccentTone, subscribeHeroScene, subscribeThemeMode } from './prefs.ts'
import type { HostThemeService } from './prefs.ts'
import { createNativePanelState } from './native.ts'
import { CostIcon } from './panel/CostIcon.tsx'
import { CostOverlay } from './panel/CostOverlay.tsx'
import type { CostOverlayProps } from './panel/CostOverlay.tsx'
import type { CostPanelProps } from './panel/CostPanel.tsx'
import { CostPanel } from './panel/CostPanel.tsx'
import { CostSettings } from './settings/CostSettings.tsx'
import { WhaleDock } from './whale/WhaleDock.tsx'
import { ComposerGlow } from './hero/ComposerGlow.tsx'
import { HeroFrame } from './hero/HeroFrame.tsx'
import type { CurrentSessionSource } from './panel/dashboard/Dashboard.tsx'

/**
 * The slice of the host's client `sessions` service the dashboard needs: the
 * session list's snapshot and a subscription. It is read soft — hosts without
 * the service keep the "current session" card unavailable instead of failing.
 */
export interface SessionsServiceLike {
  list?: {
    getSnapshot(): { byId: Record<string, { id?: string; retainedBy?: { mainView?: number } }> }
    subscribe?(listener: () => void): () => void
  }
}

/** The session the main view is retaining, read through the client service. */
function currentSessionSource(service: SessionsServiceLike | undefined): CurrentSessionSource {
  const list = service?.list
  const get = (): string | undefined => {
    if (list === undefined) return undefined
    try {
      const rows = Object.values(list.getSnapshot().byId)
      return rows.find(row => (row.retainedBy?.mainView ?? 0) > 0)?.id
    } catch {
      return undefined
    }
  }
  return {
    get,
    subscribe: (listener) => list?.subscribe?.(listener) ?? (() => {}),
  }
}

/**
 * The session-list slice the whale seat reads. Declared structurally like
 * {@link SlotsLike}: the host injects `useSessions`, and only `cwd` matters.
 */
interface WhaleSessionsState {
  byId: Record<string, { cwd?: string } | undefined>
}

/** The standard-kit props the conversation slots hand every session entry. */
interface WhaleSeatProps {
  sessionId?: string
  useSessions?: <T>(selector: (state: WhaleSessionsState) => T) => T
  /** Open the resident panel; supplied by the client entry's layout bridge. */
  onOpenPanel?: (() => void) | undefined
}

/**
 * The host layout service slice that can select a registered main panel. It is
 * read softly: a host without `layout` keeps the overlay/legacy-event path.
 */
interface LayoutServiceLike {
  selectPanel?(id: string): void
}

/**
 * Build the "open the full panel" action.
 *
 * The sidebar's own rows call `ctx.layout.selectPanel(id)`; doing the same
 * from the pet card is the only way to open the resident panel on a host that
 * has one (the overlay stands down there, so the legacy event has no listener).
 * A missing service or a throwing call falls back to that event, which the
 * overlay owns on hosts without a native panel.
 */
function openPanelAction(layout: LayoutServiceLike | undefined): () => void {
  return () => {
    try {
      if (typeof layout?.selectPanel === 'function') {
        layout.selectPanel(PANEL_ID)
        return
      }
    } catch {
      // Fall through to the event: an incompatible layout must not eat the click.
    }
    requestOpen()
  }
}

/** A selector that reads nothing, for hosts that supply no session list. */
function noSessions<T>(_selector: (state: WhaleSessionsState) => T): T {
  return undefined as T
}

/**
 * Resolve the current workspace, then hand the dock its budget context.
 *
 * The selector hook is called unconditionally (with a no-op fallback when the
 * host supplies none), so hook order is stable across renders and hosts; the
 * dock's own tests mount it without a kit.
 *
 * The seat also carries the composer's edge light: the dock slot renders each
 * contribution as its own flex item, so registering the glow separately would
 * add a second empty row (and a second stack gap) above the composer. One seat
 * = one flex item = one gap, and the glow's containing block is the full
 * seat width, so its line can align with the card's edges exactly.
 */
function WhaleDockSeat({ sessionId, useSessions, onOpenPanel }: WhaleSeatProps) {
  const readSessions = useSessions ?? noSessions
  const cwd = readSessions((state) => (sessionId === undefined ? undefined : state.byId[sessionId]?.cwd))
  return createElement('div', { className: 'dshCostWhaleSeat' },
    createElement(WhaleDock, { cwd, sessionId, ...(onOpenPanel === undefined ? {} : { onOpenPanel }) }),
    createElement(ComposerGlow))
}

/** Slot services this client plugin cannot work without. */
export const inject = ['slots']

/** Sidebar/panel identity; also the keyed `main` key. */
const PANEL_ID = 'dsh-costacean'

/** Display copy for the panel and its entries, resolved at render time. */
const navLabel = (): string => t('nav')

/** Footer copy: the shortcut form names the panel it opens. */
const footerLabel = (nativePanel: boolean): string => (nativePanel ? t('footerPanel') : t('nav'))

/** DOM event the footer shortcut dispatches; Task 9/13 wires the listener. */
const OPEN_EVENT = 'dsh-costacean:open'

/** A disposer returned by `slots.register` / `slots.inject`. */
export type Disposer = () => void

/**
 * The slice of the host `slots` service this plugin uses. Declared
 * structurally so the package needs no `@deepseek-ai/*` runtime import.
 */
export interface SlotsLike {
  /**
   * Run `callback` while `name` is declared; the host retries the callback for
   * every declaration lifetime. Undeclared slots simply never fire.
   */
  inject(name: string, callback: () => Disposer | Iterable<Disposer>): Disposer
  /** Contribute a component; returns its disposal handle. */
  register(options: any, component: any): Disposer
}

/** The registration result the client entry hands back to `apply`. */
export interface CostUiHandle {
  /**
   * Snapshot taken when `registerCostUi` returns: true when this host declared
   * `sidebar.panellist` and the native panel registered by then. A host that
   * declares the slot only after plugin activation never flips this value;
   * the live state is reflected by the footer entry's label and button copy
   * (which read the flag at render time), not by this field.
   */
  nativePanel: boolean
  /** Reverse-order disposal of every wait and registration. Idempotent. */
  dispose: () => void
}

/** Dispatch on `window` when available (Node suites have no event target). */
function requestOpen(): void {
  const scope = globalThis as {
    dispatchEvent?: (event: Event) => boolean
    Event?: typeof Event
  }
  if (typeof scope.dispatchEvent !== 'function' || typeof scope.Event !== 'function') return
  scope.dispatchEvent(new scope.Event(OPEN_EVENT))
}

/**
 * Register the whole client surface against a slots service.
 * @param slots - the host slots service (or a structural stand-in in tests).
 * @returns the native-panel capability flag and one disposal handle.
 */
export function registerCostUi(
  slots: SlotsLike,
  sessions?: SessionsServiceLike,
  layout?: LayoutServiceLike,
): CostUiHandle {
  const disposers: Disposer[] = []
  const keep = (dispose: Disposer): void => { disposers.push(dispose) }
  // Render-time flag: the footer copy flips between fallback and shortcut when
  // the native panel is declared after this plugin loaded, and the overlay seat
  // stands down so the host never shows a duplicate panel.
  const state = createNativePanelState()
  // The same "open the full panel" action for the card footer and the pond.
  const onOpenPanel = openPanelAction(layout)
  const currentSession = currentSessionSource(sessions)

  // `main` keeps the spend dashboard; `settings.section` is the settings page
  // (price rules, budgets, appearance), which is a different surface from the
  // dashboard and must not repeat it.
  const mainProps: CostPanelProps = { surface: 'main', currentSession }
  const MainPanel = () => createElement(CostPanel, mainProps)
  const SettingsPanel = () => createElement(CostSettings)
  const OverlayPanel = () => createElement<CostOverlayProps>(CostOverlay, { nativePanel: state })

  keep(slots.inject('sidebar.panellist', () => {
    state.setPresent(true)
    const dispose = slots.register(
      { name: 'sidebar.panellist', id: PANEL_ID, order: 30, label: navLabel },
      CostIcon,
    )
    // The declaration can collapse and later reappear; the footer must stop
    // claiming a native panel the moment this registration is torn down.
    return () => {
      state.setPresent(false)
      dispose()
    }
  }))

  keep(slots.inject('main', () => slots.register(
    { name: 'main', key: PANEL_ID },
    MainPanel,
  )))

  // The home page's activity strip plus its light scene. The layer contributes
  // no layout box — the scene is absolutely positioned inside the host's
  // conversation root and the strip is fixed — so the host's layout cannot be
  // affected.
  // The home frame hosts the pond; it needs the same "open the panel" action
  // the card's footer uses.
  const HeroSeat = (props: Record<string, unknown>) => createElement(HeroFrame, { ...props, onOpenPanel })
  keep(slots.inject('conversation.hero.frame', () => slots.register(
    { name: 'conversation.hero.frame', id: 'dsh-costacean-hero', order: 10 },
    HeroSeat,
  )))

  // The composer's accent hairline rides inside the seat registered below (see
  // WhaleDockSeat): the dock slot renders every contribution as its own row,
  // and a second empty row would widen the stack's gap above the composer.

  // Unconditional fallback; see the module comment. The sidebar hands every
  // footer action the column state: at the 56px rail only the icon fits.
  const FooterAction = ({ wide }: { wide?: boolean } = {}) => {
    // A host with a native panel already lists the entry in the sidebar; a
    // second "成本面板" row at the foot would be the same destination twice.
    // The registration stays unconditional so 0.1.x hosts keep the entry, and
    // the flag is read at render time (no hook: the host re-renders this row
    // when its own chrome changes, and a panellist that appears later is the
    // overlay's concern, not this row's).
    if (state.isPresent()) return null
    const label = footerLabel(false)
    return createElement(
      'button',
      {
        type: 'button',
        className: 'dsh-costacean-footer-action',
        title: label,
        'aria-label': label,
        onClick: requestOpen,
      },
      wide === false ? createElement(CostIcon, { size: 18 }) : label,
    )
  }
  keep(slots.inject('sidebar.footer.action', () => slots.register(
    {
      name: 'sidebar.footer.action',
      id: PANEL_ID,
      order: 30,
      label: () => footerLabel(state.isPresent()),
    },
    FooterAction,
  )))

  // The dock row above the composer: the seat is zero-height, so the pet sits
  // just above the input box's top-right corner without moving any layout.
  const WhaleSeat = (props: WhaleSeatProps) => WhaleDockSeat({ ...props, onOpenPanel })
  keep(slots.inject('conversation.input.dock', () => slots.register(
    { name: 'conversation.input.dock', id: 'dsh-costacean-whale', order: 30 },
    WhaleSeat,
  )))

  keep(slots.inject('settings.section', () => slots.register(
    { name: 'settings.section', id: PANEL_ID, order: 100, label: () => t('settingsNav') },
    SettingsPanel,
  )))

  // The frame-wide overlay is the fallback's receiver. `shell.overlay` is a
  // root-scoped list slot that exists wherever the layout frame does, so the
  // footer's `dsh-costacean:open` reaches a listener on hosts that declare neither
  // `sidebar.panellist` nor `main` (0.1.x) — where a panel-owned listener
  // would never mount. It reads `state` and stands down when a native panel is
  // present, so a host declaring both does not get two panels.
  keep(slots.inject('shell.overlay', () => slots.register(
    { name: 'shell.overlay', id: PANEL_ID, order: 100, label: () => t('nav') },
    OverlayPanel,
  )))

  // Publish the appearance preferences onto <body>: `data-dsh-costacean-accent`
  // drives the --dc-accent token every plugin surface (and the home whale)
  // reads, and `data-dsh-costacean-scene` selects the headline haze. The host's
  // own surfaces are never recoloured globally.
  const paintAppearance = (): void => {
    if (typeof document === 'undefined') return
    const body = document.body
    if (body === null) return
    body.setAttribute('data-dsh-costacean-accent', getAccentTone())
    body.setAttribute('data-dsh-costacean-scene', getHeroScene())
  }
  paintAppearance()
  const offAccent = subscribeAccentTone(paintAppearance)
  const offScene = subscribeHeroScene(paintAppearance)
  // The theme applies at load, so a stored dark preference survives a reload;
  // the subscription keeps a settings change live without remounting. The
  // shell's own state is captured first so an unload leaves the host exactly
  // as it was before the plugin painted over it.
  const hostWasDark = typeof document !== 'undefined' && document.body !== null
    && document.body.hasAttribute('data-ds-dark-theme')
  applyThemeToDocument(getThemeMode())
  const offTheme = subscribeThemeMode(applyThemeToDocument)

  let disposed = false
  return {
    nativePanel: state.isPresent(),
    dispose(): void {
      offAccent()
      offScene()
      offTheme()
      if (typeof document !== 'undefined') {
        document.body?.removeAttribute('data-dsh-costacean-accent')
        document.body?.removeAttribute('data-dsh-costacean-scene')
        document.body?.toggleAttribute('data-ds-dark-theme', hostWasDark)
      }
      if (disposed) return
      // One failing handle must not strand the rest. A failed pass leaves the
      // handle retryable (host disposers are idempotent); the first error is
      // rethrown after every handle has been attempted.
      let failed = false
      let firstError: unknown
      for (let index = disposers.length - 1; index >= 0; index -= 1) {
        try {
          disposers[index]!()
        } catch (error) {
          if (!failed) firstError = error
          failed = true
        }
      }
      if (failed) throw firstError
      disposed = true
    },
  }
}

/** The client context slice the plugin needs; the Cordis context is compatible. */
export interface ClientContextLike {
  slots: SlotsLike
  effect(setup: () => Disposer, label?: string): unknown
  /** Soft service lookup (Cordis), used to read the retained main session. */
  get?(name: string): unknown
  /** Services may also be exposed as properties on some host versions. */
  sessions?: SessionsServiceLike
}

/**
 * Client plugin entry. Registration runs inside one `ctx.effect`, so plugin
 * unload disposes every wait and contribution.
 * @param ctx - the host client context.
 */
export function apply(ctx: ClientContextLike): void {
  const sessions = (ctx.get?.('sessions') ?? ctx.sessions) as SessionsServiceLike | undefined
  // The shell's theme service (ui-theme). Read softly: a host without it keeps
  // the document-attribute fallback inside `applyThemeToDocument`.
  const layout = ctx.get?.('layout') as LayoutServiceLike | undefined
  const theme = ctx.get?.('theme') as HostThemeService | undefined
  setHostThemeService(
    theme !== undefined && typeof theme.setTheme === 'function' ? theme : undefined,
  )
  ctx.effect(() => registerCostUi(ctx.slots, sessions, layout).dispose, 'dsh-costacean: client registration')
}
