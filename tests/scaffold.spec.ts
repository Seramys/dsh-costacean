import { describe, expect, it } from 'vitest'
import { name } from '../src/index.ts'
import { loadFixture } from './fixtures/load.ts'

describe('scaffold', () => {
  it('exports the plugin name', () => {
    expect(name).toBe('dsh-costacean')
  })
  it('loads a session fixture with header and events', () => {
    const { header, events } = loadFixture('session-basic')
    expect(header.id).toBe('sess-basic')
    expect(events.length).toBeGreaterThan(0)
    expect(events[0]!.seq).toBe(0)
  })
})
