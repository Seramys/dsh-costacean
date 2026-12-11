/**
 * Ledger fold: session events → one usage record per settled step.
 *
 * ## Why the fold is shaped this way
 *
 * - The log is the only source of truth. Usage arrives twice — as `usage`
 *   stream chunks and as the assembled `assistant/message` sample — and a
 *   failed attempt can report more than the successful retry that follows it.
 *   Tokens are the per-bucket maximum of the two, and `estimated` records when
 *   the chunk sum was the larger side (the provider billed work the final
 *   sample does not mention).
 * - A fork seeds the child log with the parent's events. `header.seedLength`
 *   counts them, so they are filtered out *before* folding; no step context
 *   leaks across the seed boundary.
 * - Records are emitted when a step closes (`step/end`, the next `step/start`,
 *   or the end of the event window), not when the assistant message lands: a
 *   tool-using step emits `tool/call` and `tool/result` after the message, and
 *   those tool facts belong on the same record.
 * - `cursor` is `max(seq) + 1` so a later fold with `fromSeq: cursor` neither
 *   re-emits the last event nor moves the cursor backwards.
 *
 * The module is a pure function: no I/O, no clocks, no dependency on the
 * harness runtime types (only structural shapes).
 */

export type UsageSource = 'message' | 'compaction'

/** Price buckets as the rest of the package consumes them. */
export interface TokenBuckets {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export interface UsageRecord {
  sessionId: string
  turn: number
  step: number
  /** `step/start` wall time (Unix epoch ms), never `NaN`. */
  startedAt: number
  /** `assistant/message` wall time (Unix epoch ms). */
  settledAt: number
  provider: string
  model: string
  source: UsageSource
  preset?: string
  cwd: string
  subagentDepth: number
  parentSessionId?: string
  toolCalls: string[]
  tokens: TokenBuckets
  /** True when the chunk sum exceeded the message sample in any bucket. */
  estimated: boolean
  /**
   * Per-tool result text length for this step, keyed by tool name. Task 4
   * weights the next step's input delta by these lengths; absent when the
   * step produced no matched tool results.
   */
  resultLengths?: Record<string, number>
}

/** Structural copy of the session header fields this fold needs. */
export interface SessionHeaderLike {
  id: string
  cwd?: string
  agentPreset?: string
  delegationDepth?: number
  parentSession?: string
  seedLength?: number
}

/** Structural copy of session log events; only the envelope is trusted. */
export interface SessionEventLike {
  type: string
  seq: number
  time: number
  // A structural fold over a merge-extensible event map: the per-type payload
  // is narrowed by `type` at each use site.
  data: any
}

export interface FoldInput {
  header: SessionHeaderLike
  events: readonly SessionEventLike[]
  /** First seq to process. Defaults to `header.seedLength ?? 0`. */
  fromSeq?: number
}

export interface FoldResult {
  records: UsageRecord[]
  /** `max(processed seq) + 1`, for the next incremental fold's `fromSeq`. */
  cursor: number
}

interface SettledStep {
  provider: string
  model: string
  startedAt: number
  settledAt: number
  tokens: TokenBuckets
  estimated: boolean
}

interface OpenStep {
  turn: number
  step: number
  /** `step/start` time; undefined when the window opened mid-step. */
  startedAt: number | undefined
  chunkSum: TokenBuckets
  toolCalls: string[]
  /** Internal Map so a tool named `__proto__` cannot poison the table. */
  resultLengths: Map<string, number>
  callNames: Map<string, string>
  settled: SettledStep | undefined
}

const ZERO_TOKENS: TokenBuckets = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/**
 * Fold session events into usage records.
 * @param input - session header, events and optional resume cursor.
 * @returns records in log order plus the next cursor.
 */
export function foldSession(input: FoldInput): FoldResult {
  const { header } = input
  const fromSeq = input.fromSeq ?? header.seedLength ?? 0
  const records: UsageRecord[] = []
  let maxSeq = Number.NEGATIVE_INFINITY
  /** Latest `step/start` position; compaction summaries are placed relative to it. */
  let position: { turn: number; step: number } | undefined
  let open: OpenStep | undefined

  /** Emit the open step if its assistant message settled, then forget it. */
  const close = (): void => {
    const current = open
    open = undefined
    if (current === undefined || current.settled === undefined) return
    records.push(buildRecord(header, current, current.settled))
  }

  /**
   * The open step for `(turn, step)`, closing a different one first. An
   * implicit step (window opened mid-step) carries no start time; the message
   * event supplies the fallback time.
   */
  const stepFor = (turn: number, step: number): OpenStep => {
    const current = open
    if (current !== undefined && current.turn === turn && current.step === step) return current
    close()
    const created: OpenStep = {
      turn,
      step,
      startedAt: undefined,
      chunkSum: { ...ZERO_TOKENS },
      toolCalls: [],
      resultLengths: new Map(),
      callNames: new Map(),
      settled: undefined,
    }
    open = created
    return created
  }

  for (const event of input.events) {
    if (Number.isFinite(event.seq)) maxSeq = Math.max(maxSeq, event.seq)
    // Seed history is filtered before any fold state is touched: a forked
    // child must not re-bill the parent's steps.
    if (!(event.seq >= fromSeq)) continue
    const data = asRecord(event.data)
    const eventTime = finiteNumber(event.time)
    const turn = numberOr(data.turn, position?.turn ?? 0)
    const step = numberOr(data.step, position?.step ?? 0)

    switch (event.type) {
      case 'step/start': {
        close()
        position = { turn, step }
        open = {
          turn,
          step,
          startedAt: eventTime,
          chunkSum: { ...ZERO_TOKENS },
          toolCalls: [],
          resultLengths: new Map(),
          callNames: new Map(),
          settled: undefined,
        }
        break
      }
      case 'step/end': {
        close()
        break
      }
      case 'assistant/chunk': {
        const chunk = asRecord(data.chunk)
        if (chunk.type !== 'usage') break
        const current = stepFor(turn, step)
        addTokens(current.chunkSum, tokensOf(chunk.usage))
        break
      }
      case 'assistant/message': {
        const message = asRecord(data.message)
        const source = asRecord(message.source)
        if (typeof source.provider !== 'string' || typeof source.model !== 'string') break
        const hasSample = data.usage !== undefined && data.usage !== null
        const current = stepFor(turn, step)
        if (!hasSample && isZero(current.chunkSum)) break
        const startedAt = current.startedAt ?? eventTime
        // Task 5 resolves the price at `startedAt`; a NaN or missing bound
        // would silently fail open, so a step with no usable time is dropped.
        if (startedAt === undefined) break
        const sample = tokensOf(data.usage)
        const settled: SettledStep = {
          provider: source.provider,
          model: source.model,
          startedAt,
          settledAt: eventTime ?? startedAt,
          tokens: maxBuckets(current.chunkSum, sample),
          estimated: exceeds(current.chunkSum, sample),
        }
        current.settled = current.settled === undefined ? settled : mergeSettled(current.settled, settled)
        break
      }
      case 'tool/call': {
        if (typeof data.name !== 'string') break
        const current = stepFor(turn, step)
        current.toolCalls.push(data.name)
        if (typeof data.callId === 'string') current.callNames.set(data.callId, data.name)
        break
      }
      case 'tool/result': {
        const message = asRecord(data.message)
        const callId = typeof data.callId === 'string'
          ? data.callId
          : asString(asRecord(message.source).callId)
        const current = stepFor(turn, step)
        const name = callId === undefined ? undefined : current.callNames.get(callId)
        if (name === undefined) break
        // The harness nests result blocks under `message.content`; flattened
        // fixtures carry `content` directly. JSON length is a fine proxy.
        const content = data.content !== undefined ? data.content : message.content
        current.resultLengths.set(name, (current.resultLengths.get(name) ?? 0) + readableLength(content))
        break
      }
      case 'compaction/summary': {
        if (data.usage === undefined || data.usage === null) break
        if (typeof data.provider !== 'string' || typeof data.model !== 'string') break
        // The summary is a standalone model call; without its own time it
        // cannot be dated, so it is skipped rather than dated by guesswork.
        if (eventTime === undefined) break
        records.push(buildCompactionRecord(header, {
          turn: position?.turn ?? 0,
          step: position?.step ?? 0,
          startedAt: eventTime,
          provider: data.provider,
          model: data.model,
          tokens: tokensOf(data.usage),
        }))
        break
      }
      default:
        break
    }
  }
  close()

  const cursor = maxSeq === Number.NEGATIVE_INFINITY ? fromSeq : Math.max(fromSeq, maxSeq + 1)
  return { records, cursor }
}

function buildRecord(header: SessionHeaderLike, step: OpenStep, settled: SettledStep): UsageRecord {
  const record: UsageRecord = {
    sessionId: header.id,
    turn: step.turn,
    step: step.step,
    startedAt: settled.startedAt,
    settledAt: settled.settledAt,
    provider: settled.provider,
    model: settled.model,
    source: 'message',
    cwd: header.cwd ?? '',
    subagentDepth: finiteNumber(header.delegationDepth) ?? 0,
    toolCalls: [...step.toolCalls],
    tokens: settled.tokens,
    estimated: settled.estimated,
  }
  if (header.agentPreset !== undefined) record.preset = header.agentPreset
  if (header.parentSession !== undefined) record.parentSessionId = header.parentSession
  if (step.resultLengths.size > 0) record.resultLengths = Object.fromEntries(step.resultLengths)
  return record
}

function buildCompactionRecord(
  header: SessionHeaderLike,
  input: {
    turn: number
    step: number
    startedAt: number
    provider: string
    model: string
    tokens: TokenBuckets
  },
): UsageRecord {
  const record: UsageRecord = {
    sessionId: header.id,
    turn: input.turn,
    step: input.step,
    startedAt: input.startedAt,
    settledAt: input.startedAt,
    provider: input.provider,
    model: input.model,
    source: 'compaction',
    cwd: header.cwd ?? '',
    subagentDepth: finiteNumber(header.delegationDepth) ?? 0,
    toolCalls: [],
    tokens: input.tokens,
    estimated: false,
  }
  if (header.agentPreset !== undefined) record.preset = header.agentPreset
  if (header.parentSession !== undefined) record.parentSessionId = header.parentSession
  return record
}

/** Two messages for one step cannot happen in a healthy log; merge defensively. */
function mergeSettled(previous: SettledStep, next: SettledStep): SettledStep {
  return {
    provider: next.provider,
    model: next.model,
    startedAt: previous.startedAt,
    settledAt: next.settledAt,
    tokens: maxBuckets(previous.tokens, next.tokens),
    estimated: previous.estimated || next.estimated,
  }
}

function tokensOf(usage: unknown): TokenBuckets {
  const record = asRecord(usage)
  return {
    input: count(record.inputTokens),
    output: count(record.outputTokens),
    cacheRead: count(record.cacheReadTokens),
    cacheWrite: count(record.cacheWriteTokens),
  }
}

function addTokens(target: TokenBuckets, addend: TokenBuckets): void {
  target.input += addend.input
  target.output += addend.output
  target.cacheRead += addend.cacheRead
  target.cacheWrite += addend.cacheWrite
}

function maxBuckets(left: TokenBuckets, right: TokenBuckets): TokenBuckets {
  return {
    input: Math.max(left.input, right.input),
    output: Math.max(left.output, right.output),
    cacheRead: Math.max(left.cacheRead, right.cacheRead),
    cacheWrite: Math.max(left.cacheWrite, right.cacheWrite),
  }
}

/** Whether any chunk bucket out-reported the message sample. */
function exceeds(chunkSum: TokenBuckets, sample: TokenBuckets): boolean {
  return chunkSum.input > sample.input
    || chunkSum.output > sample.output
    || chunkSum.cacheRead > sample.cacheRead
    || chunkSum.cacheWrite > sample.cacheWrite
}

function isZero(tokens: TokenBuckets): boolean {
  return tokens.input === 0 && tokens.output === 0 && tokens.cacheRead === 0 && tokens.cacheWrite === 0
}

/** Readable length used only as a per-tool weight, not as an exact figure. */
function readableLength(value: unknown): number {
  if (typeof value === 'string') return value.length
  if (value === undefined || value === null) return 0
  try {
    return JSON.stringify(value)?.length ?? 0
  } catch {
    return 0
  }
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function numberOr(value: unknown, fallback: number): number {
  return finiteNumber(value) ?? fallback
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}
