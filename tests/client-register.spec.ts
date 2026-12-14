// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { setLocale } from '../src/client/locale.ts'
import { registerCostUi } from '../src/client/index.ts'
import { CostIcon } from '../src/client/panel/CostIcon.tsx'
import { CostOverlay } from '../src/client/panel/CostOverlay.tsx'
import { CostPanel } from '../src/client/panel/CostPanel.tsx'
import { CostSettings } from '../src/client/settings/CostSettings.tsx'

function fakeSlots(declared: string[]) {
  const registered: Array<{ name: string; id?: string; key?: string; options: any; component: any }> = []
  // 按槽位名记录 inject 返回的 disposer，模拟宿主声明撤销（0.1.x 与测试都可触发）。
  const disposers = new Map<string, () => void>()
  // 未声明槽位的回调：宿主稍后声明时由 `declare` 触发，模拟激活后才出现的槽位。
  const pending = new Map<string, () => () => void>()
  const slots = {
    registered,
    disposers,
    inject(name: string, cb: () => () => void) {
      if (!declared.includes(name)) {
        pending.set(name, cb)   // 未声明：静默等待，模拟真实行为
        return () => { pending.delete(name) }
      }
      const dispose = cb()
      disposers.set(name, dispose)
      return dispose
    },
    register(opts: any, component: any) {
      registered.push({ name: opts.name, id: opts.id, key: opts.key, options: opts, component })
      return () => {}
    },
    /** 宿主稍后声明一个槽位：运行等待中的回调。 */
    declare(name: string) {
      const cb = pending.get(name)
      if (cb === undefined) throw new Error(`no pending inject for ${name}`)
      pending.delete(name)
      const dispose = cb()
      disposers.set(name, dispose)
      return dispose
    },
  }
  return slots
}

describe('registerCostUi', () => {
  // The plugin now starts in the browser's language; pin the copy this suite
  // asserts instead of inheriting whatever the test runner's navigator says.
  beforeEach(() => { setLocale('zh') })

  it('registers the native panel when panellist exists', () => {
    const slots = fakeSlots(['sidebar.panellist', 'main', 'conversation.input.dock', 'settings.section', 'sidebar.footer.action'])
    const r = registerCostUi(slots as never)
    expect(r.nativePanel).toBe(true)
    expect(slots.registered.some(e => e.name === 'sidebar.panellist' && e.id === 'dsh-costacean')).toBe(true)
    expect(slots.registered.some(e => e.name === 'main' && e.key === 'dsh-costacean')).toBe(true)
  })

  it('falls back to the sidebar footer action', () => {
    const slots = fakeSlots(['sidebar.footer.action', 'conversation.input.dock', 'settings.section'])
    const r = registerCostUi(slots as never)
    expect(r.nativePanel).toBe(false)
    expect(slots.registered.some(e => e.name === 'sidebar.footer.action')).toBe(true)
  })

  it('registers the whale dock and the settings section', () => {
    const slots = fakeSlots(['sidebar.panellist', 'main', 'conversation.input.dock', 'settings.section'])
    registerCostUi(slots as never)
    expect(slots.registered.some(e => e.name === 'conversation.input.dock' && e.id === 'dsh-costacean-whale')).toBe(true)
    expect(slots.registered.some(e => e.name === 'settings.section' && e.id === 'dsh-costacean')).toBe(true)
  })

  it('registers in the documented order', () => {
    const slots = fakeSlots([
      'sidebar.panellist', 'main', 'conversation.hero.frame', 'conversation.input.dock',
      'sidebar.footer.action', 'conversation.input.overlay', 'settings.section', 'shell.overlay',
    ])
    registerCostUi(slots as never)
    expect(slots.registered.map(e => e.name)).toEqual([
      'sidebar.panellist',
      'main',
      'conversation.hero.frame',
      'sidebar.footer.action',
      'conversation.input.dock',
      'settings.section',
      'shell.overlay',
    ])
  })

  it('opens the native panel from the pet card when the layout service exists', async () => {
    const selectPanel = vi.fn()
    const slots = fakeSlots(['sidebar.panellist', 'main', 'conversation.input.dock', 'settings.section'])
    registerCostUi(slots as never, undefined, { selectPanel } as never)
    const dock = slots.registered.find(e => e.name === 'conversation.input.dock')!
    const summary = {
      totalCents: 0, currency: 'USD', byWorkspace: [], byPreset: [], byModel: [],
      byTool: [], bySource: [], byDay: [], unpriced: 0, estimated: false,
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(
      JSON.stringify(String(url).includes('/budgets') ? [] : summary),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )))
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(async () => { root.render(createElement(dock.component, {})) })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      await act(async () => {
        (container.querySelector('button[aria-label]') as HTMLButtonElement).click()
      })
      await act(async () => {
        document.querySelector('[data-dsh-costacean-open-panel]')!
          .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      expect(selectPanel).toHaveBeenCalledWith('dsh-costacean')
    } finally {
      await act(async () => { root.unmount() })
      container.remove()
    }
  })

  it('falls back to the legacy open event when selectPanel throws', async () => {
    const opened = vi.fn()
    window.addEventListener('dsh-costacean:open', opened)
    const slots = fakeSlots(['sidebar.panellist', 'main', 'conversation.input.dock', 'settings.section'])
    registerCostUi(slots as never, undefined, { selectPanel() { throw new Error('no layout') } } as never)
    const dock = slots.registered.find(e => e.name === 'conversation.input.dock')!
    const summary = {
      totalCents: 0, currency: 'USD', byWorkspace: [], byPreset: [], byModel: [],
      byTool: [], bySource: [], byDay: [], unpriced: 0, estimated: false,
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(
      JSON.stringify(String(url).includes('/budgets') ? [] : summary),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )))
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(async () => { root.render(createElement(dock.component, {})) })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      await act(async () => {
        (container.querySelector('button[aria-label]') as HTMLButtonElement).click()
      })
      await act(async () => {
        document.querySelector('[data-dsh-costacean-open-panel]')!
          .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      expect(opened).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('dsh-costacean:open', opened)
      await act(async () => { root.unmount() })
      container.remove()
    }
  })

  it('mounts the overlay on a 0.1.x host and the footer opens a real panel', async () => {
    // The old-host shape: neither `main` nor `sidebar.panellist` exists, so the
    // panel's resident seat never mounts and the footer is the only way in.
    const slots = fakeSlots(['sidebar.footer.action', 'shell.overlay'])
    registerCostUi(slots as never)

    const overlay = slots.registered.find(e => e.name === 'shell.overlay')
    expect(overlay).toBeDefined()
    // A wrapper hands the registration's observable to the seat; rendering it
    // yields the seat with that state.
    expect(overlay!.component({}).type).toBe(CostOverlay)

    // Render the registered component and click the footer button it serves.
    const fetchMock = vi.fn(async (url: string) => new Response(
      JSON.stringify(String(url).includes('/budgets') ? [] : {
        totalCents: 0,
        currency: 'USD',
        byWorkspace: [],
        byPreset: [],
        byModel: [],
        byTool: [],
        bySource: [],
        byDay: [],
        unpriced: 0,
        estimated: false,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(createElement(overlay!.component))
      })
      expect(container.querySelector('[data-dsh-costacean-panel]')).toBeNull()

      const footer = slots.registered.find(e => e.name === 'sidebar.footer.action')!
      await act(async () => {
        footer.component({ wide: true }).props.onClick()
      })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

      // The dispatched event reached the overlay's listener and the panel rendered.
      expect(container.querySelector('[data-dsh-costacean-panel="overlay"]')).not.toBeNull()
      expect(fetchMock.mock.calls.length).toBeGreaterThan(0)
    } finally {
      await act(async () => { root.unmount() })
      container.remove()
      vi.unstubAllGlobals()
    }
  })

  it('does not open a second panel when the host declares both a panellist and main', async () => {
    // The modern host shape: the native panel is the real surface, and the
    // footer merely asks the host to show it. `shell.overlay` exists too, so an
    // unconditional listener here would mount a duplicate floating copy.
    const slots = fakeSlots(['sidebar.panellist', 'main', 'sidebar.footer.action', 'shell.overlay'])
    registerCostUi(slots as never)

    const add = vi.spyOn(window, 'addEventListener')
    const fetchMock = vi.fn(async (url: string) => new Response(
      JSON.stringify(String(url).includes('/budgets') ? [] : {
        totalCents: 0,
        currency: 'USD',
        byWorkspace: [],
        byPreset: [],
        byModel: [],
        byTool: [],
        bySource: [],
        byDay: [],
        unpriced: 0,
        estimated: false,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      const overlay = slots.registered.find(e => e.name === 'shell.overlay')!
      await act(async () => { root.render(createElement(overlay.component)) })
      await act(async () => { window.dispatchEvent(new Event('dsh-costacean:open')) })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

      // It does not even subscribe: no listener for the open event, no fetch.
      expect(add.mock.calls.some(([type]) => type === 'dsh-costacean:open')).toBe(false)
      expect(container.querySelector('[data-dsh-costacean-panel="overlay"]')).toBeNull()
      expect(container.querySelector('[data-dsh-costacean-panel]')).toBeNull()
      expect(fetchMock.mock.calls.length).toBe(0)
    } finally {
      add.mockRestore()
      await act(async () => { root.unmount() })
      container.remove()
      vi.unstubAllGlobals()
    }
  })

  it('retires the overlay when a panellist is declared after activation', async () => {
    // Activation order is not guaranteed: the overlay mounts first, then the
    // host declares `sidebar.panellist`. The already-mounted overlay must stop
    // listening (no second panel) without being remounted.
    const slots = fakeSlots(['sidebar.footer.action', 'shell.overlay'])
    registerCostUi(slots as never)

    const fetchMock = vi.fn(async (url: string) => new Response(
      JSON.stringify(String(url).includes('/budgets') ? [] : {
        totalCents: 0,
        currency: 'USD',
        byWorkspace: [],
        byPreset: [],
        byModel: [],
        byTool: [],
        bySource: [],
        byDay: [],
        unpriced: 0,
        estimated: false,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      const overlay = slots.registered.find(e => e.name === 'shell.overlay')!
      await act(async () => { root.render(createElement(overlay.component)) })

      // Fallback host: the footer opens the overlay.
      await act(async () => { window.dispatchEvent(new Event('dsh-costacean:open')) })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(container.querySelector('[data-dsh-costacean-panel="overlay"]')).not.toBeNull()

      // The host then declares the native panel on the same registration; the
      // mounted overlay observes the change and disappears.
      await act(async () => { slots.declare('sidebar.panellist') })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

      expect(container.querySelector('[data-dsh-costacean-panel="overlay"]')).toBeNull()
    } finally {
      await act(async () => { root.unmount() })
      container.remove()
      vi.unstubAllGlobals()
    }
  })

  it('resets the native-panel state when the panellist declaration collapses', () => {
    const slots = fakeSlots(['sidebar.panellist', 'main', 'conversation.input.dock', 'settings.section', 'sidebar.footer.action'])
    const r = registerCostUi(slots as never)
    expect(r.nativePanel).toBe(true)

    const footer = slots.registered.find(e => e.name === 'sidebar.footer.action')!
    // With a native panel the host already lists the entry, so the footer row
    // stands down rather than duplicating the destination.
    expect(footer.options.label()).toBe('DSHC 面板')
    expect(footer.component({ wide: true })).toBeNull()

    slots.disposers.get('sidebar.panellist')!()

    // The declaration collapsed: the footer is the only way in again.
    expect(footer.options.label()).toBe('DSHC')
    expect(footer.component({ wide: true }).props.title).toBe('DSHC')
    expect(footer.component({ wide: true }).props.children).toBe('DSHC')
  })

  it('renders only the icon when the sidebar is collapsed to the rail', () => {
    // No panellist: this is the old-host shape where the footer is the entry.
    const slots = fakeSlots(['conversation.input.dock', 'settings.section', 'sidebar.footer.action'])
    registerCostUi(slots as never)

    const footer = slots.registered.find(e => e.name === 'sidebar.footer.action')!
    const narrow = footer.component({ wide: false })

    // `wide === false` is the 56px rail: text would not fit, so the icon stands in
    // while title/aria-label keep the affordance discoverable.
    expect(narrow.props.children.type).toBe(CostIcon)
    expect(narrow.props.children.props.size).toBe(18)
    expect(narrow.props.title).toBe('DSHC')
    expect(narrow.props['aria-label']).toBe('DSHC')
  })

  it('tells the panel which surface mounted it, and gives settings its own page', () => {
    const slots = fakeSlots(['sidebar.panellist', 'main', 'conversation.input.dock', 'settings.section', 'sidebar.footer.action'])
    registerCostUi(slots as never)

    const main = slots.registered.find(e => e.name === 'main')!
    const settings = slots.registered.find(e => e.name === 'settings.section')!

    expect(main.component({}).type).toBe(CostPanel)
    expect(main.component({}).props.surface).toBe('main')
    // Settings is the rules editor, not a second copy of the spend summary.
    expect(settings.component({}).type).toBe(CostSettings)
  })

  it('disposes every registration', () => {
    let disposed = 0
    const slots = {
      inject(_n: string, cb: () => () => void) { return cb() },
      register(_o: any, _c: any) { return () => { disposed += 1 } },
    }
    const r = registerCostUi(slots as never)
    r.dispose()
    // panellist + main + hero + footer + whale (carrying the glow) + settings
    // + overlay = 7 registrations.
    expect(disposed).toBe(7)
  })

  it('is idempotent across repeated dispose calls', () => {
    let disposed = 0
    const slots = {
      inject(_n: string, cb: () => () => void) { return cb() },
      register(_o: any, _c: any) { return () => { disposed += 1 } },
    }
    const r = registerCostUi(slots as never)
    r.dispose()
    r.dispose()
    expect(disposed).toBe(7)
  })

  it('drives the shell theme through the host service when one exists', async () => {
    const { apply } = await import('../src/client/index.ts')
    const { setHostThemeService, setThemeMode } = await import('../src/client/prefs.ts')
    const calls: string[] = []
    const slots = {
      inject(_n: string, cb: () => () => void) { return cb() },
      register(_o: any, _c: any) { return () => {} },
    }
    const ctx = {
      slots,
      effect: (setup: () => () => void) => setup(),
      get: (name: string) => (name === 'theme'
        ? { setTheme: (theme: string) => { calls.push(theme) } }
        : undefined),
    }
    apply(ctx as never)
    setThemeMode('dark')
    // The service owns palette + color-scheme + theme-color together, so the
    // plugin must call it rather than toggling the body attribute itself.
    expect(calls).toContain('dark')
    setThemeMode('light')
    expect(calls).toContain('light')
    setHostThemeService(undefined)
  })
})
