/**
 * Durable state for the two rule sets the panel can edit.
 *
 * The host process is the source of truth: without this file a restart (or a
 * page refresh that reconnects to a new process) silently forgets every price
 * override and budget the user entered. The file stores the **effective** rule
 * arrays, so a loaded state replaces both the built-in table and
 * `config.prices` / `config.budgets`; `config` is the seed for a fresh install,
 * not a layer on top of saved edits.
 *
 * ## Load-bearing rules
 *
 * - Reads never create the file. A missing file is `undefined` (use the
 *   configured defaults); a malformed or invalid one throws so the caller can
 *   warn and fall back to those defaults instead of booting an empty book.
 * - Writes are atomic: the full JSON goes to a sibling temp file, is flushed
 *   and renamed over the target. A crash either leaves the old file or the new
 *   one, never a half-written rule set.
 * - State contains no session data, only the two rule arrays. Usage remains in
 *   the host's session store and is rebuilt on ingest.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { BudgetRule } from './budget.ts'
import type { PriceRule } from './pricebook.ts'
import { validateBudgetRules, validatePriceRules } from './routes.ts'

export const STATE_VERSION = 2

export interface PersistedState {
  version: typeof STATE_VERSION
  prices: PriceRule[]
  budgets: BudgetRule[]
  /**
   * Epoch milliseconds; records that started before this instant are hidden.
   * `0` means nothing has been cleared. The ledger itself is never deleted —
   * usage stays in the host's session store — so this watermark is the only
   * durable trace of a clear.
   */
  clearedBefore: number
}

/** A write that failed after validation; routes report this as a server error. */
export class StateWriteError extends Error {
  readonly stateWrite = true

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'StateWriteError'
  }
}

/**
 * Where the state lives when the deployment does not choose a path.
 *
 * `DSH_COSTACEAN_STATE` wins, then `DSH_HOME` (the harness's own home), then
 * `~/.dsh`. Tests disable persistence by default (`VITEST`), and a deployment
 * can pass `false` for the same effect.
 */
export function defaultStateFile(): string {
  const explicit = process.env.DSH_COSTACEAN_STATE?.trim()
  if (explicit !== undefined && explicit !== '') return resolve(explicit)
  const home = process.env.DSH_HOME?.trim()
  return join(home !== undefined && home !== '' ? home : join(homedir(), '.dsh'), 'dsh-costacean.json')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Read and validate a state file.
 * @param file - absolute path chosen by the caller.
 * @returns the saved rules, or `undefined` when the file does not exist.
 * @throws when the file exists but is unreadable, malformed or invalid.
 */
export function readStateFile(file: string): PersistedState | undefined {
  if (!existsSync(file)) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
  } catch (error) {
    throw new Error(`could not read "${file}": ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  if (!isRecord(parsed) || (parsed.version !== 1 && parsed.version !== STATE_VERSION)) {
    throw new Error(`"${file}" is not dsh-costacean state version ${STATE_VERSION}`)
  }
  if (!Array.isArray(parsed.prices) || !validatePriceRules(parsed.prices)) {
    throw new Error(`"${file}" contains invalid price rules`)
  }
  if (!Array.isArray(parsed.budgets) || !validateBudgetRules(parsed.budgets)) {
    throw new Error(`"${file}" contains invalid budget rules`)
  }
  // Version 1 predates the clear watermark; an absent watermark is "nothing
  // was cleared", which is also the honest reading of an upgrade.
  const clearedBefore = parsed.version === 1 ? 0 : parsed.clearedBefore
  if (typeof clearedBefore !== 'number' || !Number.isFinite(clearedBefore) || clearedBefore < 0) {
    throw new Error(`"${file}" contains an invalid clearedBefore`)
  }
  return {
    version: STATE_VERSION,
    prices: structuredClone(parsed.prices) as PriceRule[],
    budgets: structuredClone(parsed.budgets) as BudgetRule[],
    clearedBefore,
  }
}

/**
 * Atomically replace the state file, creating its directory if needed.
 * @throws {StateWriteError} when the file cannot be written.
 */
export function writeStateFile(file: string, state: Omit<PersistedState, 'version'>): void {
  const payload: PersistedState = {
    version: STATE_VERSION,
    prices: structuredClone(state.prices),
    budgets: structuredClone(state.budgets),
    clearedBefore: state.clearedBefore,
  }
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(temp, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    renameSync(temp, file)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch {
      // The temp file may not exist; the original write error is the useful one.
    }
    throw new StateWriteError(`could not write "${file}": ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}
