// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import React from 'react'
import { WhalePet } from '../src/client/whale/WhalePet.tsx'
import { SHAPE_HEIGHT, SHAPE_WIDTH } from '../src/client/whale/shape.ts'

function mount(ui: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(ui) })
  return { container, unmount: () => { act(() => { root.unmount() }); container.remove() } }
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  document.body.replaceChildren()
})

describe('WhalePet', () => {
  it('draws the 128×96 body at the requested size', () => {
    const view = mount(<WhalePet state="idle" skin="ink" size={64} />)
    const svg = view.container.querySelector('svg')!
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${SHAPE_WIDTH} ${SHAPE_HEIGHT}`)
    expect(svg.getAttribute('data-whale-pet')).toBe('true')
    expect((svg as unknown as HTMLElement).style.width).toBe('64px')
    expect(view.container.querySelectorAll('path').length).toBe(1)
    view.unmount()
  })

  it('exposes the state it draws', () => {
    const view = mount(<WhalePet state="party" skin="coral" />)
    expect(view.container.querySelector('svg')?.getAttribute('data-state')).toBe('party')
    view.unmount()
  })

  it('paints from the skin variable, not the surrounding text colour', () => {
    const view = mount(<WhalePet state="idle" skin="violet" />)
    const svg = view.container.querySelector('svg') as unknown as HTMLElement
    expect(svg.style.getPropertyValue('--whale-skin')).toBe('#7c5cf5')
    view.unmount()
  })

  it('is decorative unless given a label', () => {
    const plain = mount(<WhalePet state="idle" skin="ink" />)
    expect(plain.container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    plain.unmount()

    const labelled = mount(<WhalePet state="idle" skin="ink" label="鲸鱼 1" />)
    expect(labelled.container.querySelector('svg')?.getAttribute('aria-label')).toBe('鲸鱼 1')
    expect(labelled.container.querySelector('svg')?.getAttribute('role')).toBe('img')
    labelled.unmount()
  })
})
