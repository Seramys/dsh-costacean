import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The `header` block of a captured session fixture. */
export interface FixtureHeader {
  id: string
  cwd?: string
  agentPreset?: string
  seedLength?: number
  parentSession?: string
  delegationDepth?: number
}

/** One event of a captured session fixture, shaped like a real session log entry. */
export interface FixtureEvent {
  type: string
  seq: number
  time: number
  data: Record<string, unknown>
}

/** A captured session log: its header and the events that followed it. */
export interface Fixture {
  header: FixtureHeader
  events: FixtureEvent[]
}

const FIXTURES_DIR = new URL('./', import.meta.url)

/**
 * Read a captured session log from this directory.
 * @param name - fixture file stem, without the `.json` extension.
 * @returns the fixture's header and events.
 */
export function loadFixture(name: string): Fixture {
  const path = fileURLToPath(new URL(`${name}.json`, FIXTURES_DIR))
  return JSON.parse(readFileSync(path, 'utf8')) as Fixture
}
