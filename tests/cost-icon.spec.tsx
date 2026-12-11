// @vitest-environment jsdom
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import React from 'react'
import { CostIcon } from '../src/client/panel/CostIcon.tsx'
import { DshcLogo } from '../src/client/panel/DshcLogo.tsx'
import { DSHC_LOGO_DATA_URI } from '../src/client/panel/logo.ts'

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  document.body.replaceChildren()
})

function mount(component: React.ReactElement): { container: HTMLElement; root: ReturnType<typeof createRoot> } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(component) })
  return { container, root }
}

describe('DshcLogo', () => {
  it('renders the supplied brand artwork, not a redrawn shape', () => {
    const { container, root } = mount(<DshcLogo size={24} />)
    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    // The artwork itself, inlined: same bytes the designer handed over.
    expect(img?.getAttribute('src')).toBe(DSHC_LOGO_DATA_URI)
    expect(img?.getAttribute('width')).toBe('24')
    expect(img?.getAttribute('height')).toBe('24')
    // Decorative: the accessible name lives on the surrounding control.
    expect(img?.getAttribute('alt')).toBe('')
    root.unmount()
  })

  it('is a WEBP data URI so the bundle needs no asset route', () => {
    expect(DSHC_LOGO_DATA_URI.startsWith('data:image/webp;base64,')).toBe(true)
    // Non-trivial payload: a placeholder or an empty string would still pass a
    // prefix check, so assert the artwork actually carries bytes.
    expect(DSHC_LOGO_DATA_URI.length).toBeGreaterThan(2000)
  })
})

describe('CostIcon', () => {
  it('renders the product mark, so the sidebar and header cannot drift apart', () => {
    const { container, root } = mount(<CostIcon size={24} />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe(DSHC_LOGO_DATA_URI)
    root.unmount()
  })

  it('honours the requested size', () => {
    const { container, root } = mount(<CostIcon size={18} />)
    const img = container.querySelector('img')
    expect(img?.getAttribute('width')).toBe('18')
    expect(img?.getAttribute('height')).toBe('18')
    root.unmount()
  })
})
