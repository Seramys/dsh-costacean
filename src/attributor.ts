/**
 * Attribution: charge tool cost and label the workspace.
 *
 * ## Why the delta rule looks at the *next* step
 *
 * A step's own `tokens.input` is what the model had in context when it was
 * called; it is not the cost of what it did. The tool results a step produced
 * only become input on the following step, so the extra input tokens `next -
 * this` are the share attributable to this step's tools. The split among
 * several tools is weighted by the text length each tool returned
 * (`resultLengths`), which the ledger folds from `tool/result` events.
 *
 * - `max(0, …)` absorbs caching: a later step can report fewer input tokens
 *   than an earlier one, and a negative delta has no cost to hand out.
 * - The last step of a turn has no successor, so its tools stay uncharged.
 * - Only `source === 'message'` records take part. A `compaction` record is a
 *   standalone model call whose input reflects the compacted transcript, not
 *   the previous step's tool output; letting it act as "next" would charge the
 *   compaction bill to whatever tool ran before it.
 * - Groups are `(sessionId, turn)`: steps of another session or turn never
 *   supply a "next" and never receive shares from this one.
 *
 * The module is a pure function over its input; no I/O and no runtime deps.
 */

import type { UsageRecord } from './ledger.ts'

export interface ToolShare {
  tool: string
  /** Extra input tokens this tool's results contributed to the next step. */
  tokens: number
}

export interface AttributedRecord extends UsageRecord {
  /** Empty when the step has no successor or no tools to charge. */
  toolShares: ToolShare[]
}

interface Positioned {
  index: number
  step: number
}

/**
 * Attach per-tool shares to every record.
 * @param records - usage records in any order; output keeps the input order.
 * @returns new records with `toolShares` added (inputs are not mutated).
 */
export function attribute(records: readonly UsageRecord[]): AttributedRecord[] {
  const shares = new Map<number, ToolShare[]>()
  // sessionId → turn → that turn's message records, by step.
  const groups = new Map<string, Map<number, Positioned[]>>()

  records.forEach((record, index) => {
    if (record.source !== 'message') return
    let byTurn = groups.get(record.sessionId)
    if (byTurn === undefined) {
      byTurn = new Map()
      groups.set(record.sessionId, byTurn)
    }
    let entries = byTurn.get(record.turn)
    if (entries === undefined) {
      entries = []
      byTurn.set(record.turn, entries)
    }
    entries.push({ index, step: record.step })
  })

  for (const byTurn of groups.values()) {
    for (const entries of byTurn.values()) {
      entries.sort((left, right) => left.step - right.step || left.index - right.index)
      for (let position = 0; position < entries.length; position += 1) {
        const current = entries[position]!
        const next = nextStep(entries, position)
        shares.set(
          current.index,
          next === undefined
            ? []
            : sharesFor(records[current.index]!, records[next.index]!),
        )
      }
    }
  }

  return records.map((record, index) => ({ ...record, toolShares: shares.get(index) ?? [] }))
}

/** First entry after `position` with a strictly greater step (skips duplicates). */
function nextStep(entries: readonly Positioned[], position: number): Positioned | undefined {
  const current = entries[position]!
  for (let candidate = position + 1; candidate < entries.length; candidate += 1) {
    const entry = entries[candidate]!
    if (entry.step > current.step) return entry
  }
  return undefined
}

/** The next step's added input tokens, split across this step's distinct tools. */
function sharesFor(record: UsageRecord, next: UsageRecord): ToolShare[] {
  const delta = Math.max(0, next.tokens.input - record.tokens.input)
  const tools = distinctTools(record.toolCalls)
  // Nothing to charge: no extra input, no tools, or fewer input tokens later.
  if (delta === 0 || tools.length === 0) return []
  return distribute(delta, tools, record.resultLengths)
}

/** One share per tool name, in first-call order (a tool called twice is one bucket). */
function distinctTools(toolCalls: readonly string[]): string[] {
  return [...new Set(toolCalls)]
}

/**
 * Split `delta` by result length; equal split when the step recorded no
 * lengths **or only zero lengths**. An all-zero table is treated as "no
 * weights" on purpose: a tool that returned empty text still ran, so it is
 * not dropped from the split. Floor every share and hand the remainder to the
 * first tool so the shares sum to exactly `delta`.
 */
function distribute(
  delta: number,
  tools: readonly string[],
  lengths: Record<string, number> | undefined,
): ToolShare[] {
  const weights = tools.map((tool) => {
    const length = lengths?.[tool]
    return typeof length === 'number' && Number.isFinite(length) && length > 0 ? length : 0
  })
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  const exact = totalWeight > 0
    ? weights.map((weight) => (delta * weight) / totalWeight)
    : tools.map(() => delta / tools.length)

  const assigned = exact.map((tokens) => Math.floor(tokens))
  const remainder = delta - assigned.reduce((sum, tokens) => sum + tokens, 0)
  if (remainder > 0) assigned[0] = (assigned[0] ?? 0) + remainder

  return tools.map((tool, index) => ({ tool, tokens: assigned[index] ?? 0 }))
}

/**
 * Display name for a workspace: the last path segment.
 * @param cwd - session working directory (`/repo/a`, `D:\repo\a\`, …).
 * @returns the basename, or `'(unknown)'` when nothing is left.
 */
export function workspaceOf(cwd: string): string {
  const trimmed = cwd.replace(/[\\/]+$/, '')
  // Empty and bare drive roots (`C:\`) have no directory name to show; a
  // "C:" label would read as a workspace that does not exist.
  if (trimmed === '' || /^[A-Za-z]:$/.test(trimmed)) return '(unknown)'
  const segments = trimmed.split(/[\\/]/)
  const name = segments[segments.length - 1]
  return name === undefined || name === '' ? '(unknown)' : name
}
