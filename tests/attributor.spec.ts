import { describe, expect, it } from 'vitest'
import { attribute, workspaceOf } from '../src/attributor.ts'
import type { UsageRecord } from '../src/ledger.ts'

// `resultLengths` is part of `UsageRecord` since Task 3, so it can be passed
// through the factory directly — no cast needed to exercise the weighting path.
const rec = (over: Partial<UsageRecord>): UsageRecord => ({
  sessionId: 's', turn: 0, step: 0, startedAt: 0, settledAt: 0,
  provider: 'deepseek', model: 'deepseek-chat', source: 'message',
  cwd: '/repo/a', subagentDepth: 0, toolCalls: [], estimated: false,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  ...over,
})

describe('attribute', () => {
  it('charges the next step input delta to the previous step tools', () => {
    const records = [
      rec({ step: 0, toolCalls: ['grep'], tokens: { input: 100, output: 10, cacheRead: 0, cacheWrite: 0 } }),
      rec({ step: 1, toolCalls: [], tokens: { input: 900, output: 10, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    expect(out[0]!.toolShares).toEqual([{ tool: 'grep', tokens: 800 }])
    expect(out[1]!.toolShares).toEqual([])
  })

  it('splits by tool result length when a step calls several tools', () => {
    const records = [
      rec({ step: 0, toolCalls: ['read', 'grep'], resultLengths: { read: 300, grep: 100 } }),
      rec({ step: 1, tokens: { input: 400, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    expect(out[0]!.toolShares).toEqual([{ tool: 'read', tokens: 300 }, { tool: 'grep', tokens: 100 }])
  })

  it('normalizes result lengths as weights rather than treating them as tokens', () => {
    const records = [
      rec({ step: 0, toolCalls: ['read', 'grep'], resultLengths: { read: 300, grep: 100 } }),
      rec({ step: 1, tokens: { input: 200, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    // 3:1 split of 200 tokens, not the raw lengths 300/100.
    expect(out[0]!.toolShares).toEqual([{ tool: 'read', tokens: 150 }, { tool: 'grep', tokens: 50 }])
  })

  it('splits evenly and gives the rounding remainder to the first tool', () => {
    const records = [
      rec({ step: 0, toolCalls: ['read', 'grep', 'bash'] }),
      rec({ step: 1, tokens: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    // 100 / 3 → 34 + 33 + 33
    expect(out[0]!.toolShares).toEqual([
      { tool: 'read', tokens: 34 },
      { tool: 'grep', tokens: 33 },
      { tool: 'bash', tokens: 33 },
    ])
  })

  it('leaves the last step tool-free when no later step exists', () => {
    const out = attribute([rec({ step: 0, toolCalls: ['bash'] })])
    expect(out[0]!.toolShares).toEqual([])
  })

  it('orders a turn by step even when records arrive out of order', () => {
    const records = [
      rec({ step: 1, tokens: { input: 500, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ step: 0, toolCalls: ['grep'], tokens: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    expect(out[0]!.toolShares).toEqual([])
    expect(out[1]!.toolShares).toEqual([{ tool: 'grep', tokens: 400 }])
  })

  it('links to the next distinct step, not to a duplicate of the current one', () => {
    const records = [
      rec({ step: 0, toolCalls: ['grep'], tokens: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ step: 0, toolCalls: ['read'], tokens: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ step: 1, tokens: { input: 500, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    // Both step-0 records look past their duplicate to step 1. Using the
    // immediate successor would clamp the first record's delta to 0.
    expect(out[0]!.toolShares).toEqual([{ tool: 'grep', tokens: 400 }])
    expect(out[1]!.toolShares).toEqual([{ tool: 'read', tokens: 400 }])
    expect(out[2]!.toolShares).toEqual([])
  })

  it('collapses a tool called twice in one step into one share', () => {
    const records = [
      rec({ step: 0, toolCalls: ['grep', 'grep'] }),
      rec({ step: 1, tokens: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    expect(out[0]!.toolShares).toEqual([{ tool: 'grep', tokens: 100 }])
  })

  // Missing and all-zero result lengths are both "no weights" on purpose: a
  // tool that returned empty text still ran, so it keeps an equal share
  // instead of being dropped from the split.
  it('falls back to an even split when every result length is zero', () => {
    const records = [
      rec({ step: 0, toolCalls: ['read', 'grep'], resultLengths: { read: 0, grep: 0 } }),
      rec({ step: 1, tokens: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    expect(out[0]!.toolShares).toEqual([{ tool: 'read', tokens: 50 }, { tool: 'grep', tokens: 50 }])
  })

  it('leaves a step tool-free when the next step adds no input tokens', () => {
    const records = [
      rec({ step: 0, toolCalls: ['grep'], tokens: { input: 500, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ step: 1, tokens: { input: 400, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    expect(out[0]!.toolShares).toEqual([])
  })

  it('keeps compaction records out of tool attribution and out of the next-step delta', () => {
    const records = [
      rec({ step: 0, toolCalls: ['grep'], tokens: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ step: 1, source: 'compaction', tokens: { input: 5000, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ step: 1, tokens: { input: 900, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    // The compaction call's 5000 input tokens must not be charged to `grep`.
    expect(out[0]!.toolShares).toEqual([{ tool: 'grep', tokens: 800 }])
    expect(out[1]!.toolShares).toEqual([])
    expect(out[2]!.toolShares).toEqual([])
  })

  it('groups by session and turn so unrelated steps never cross-charge', () => {
    const records = [
      rec({ sessionId: 's1', turn: 0, step: 0, toolCalls: ['grep'], tokens: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ sessionId: 's2', turn: 0, step: 0, toolCalls: ['read'], tokens: { input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ sessionId: 's1', turn: 1, step: 0, toolCalls: ['bash'], tokens: { input: 50, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ sessionId: 's1', turn: 0, step: 1, tokens: { input: 300, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      rec({ sessionId: 's1', turn: 1, step: 1, tokens: { input: 150, output: 0, cacheRead: 0, cacheWrite: 0 } }),
      // Deliberately differs from s1's step-1 input (300): if grouping ever
      // collapses to turn only, s2's step 0 would take s1's step 1 as "next"
      // and clamp the delta to 0 instead of charging `read` 800.
      rec({ sessionId: 's2', turn: 0, step: 1, tokens: { input: 1800, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    ]
    const out = attribute(records)
    expect(out[0]!.toolShares).toEqual([{ tool: 'grep', tokens: 200 }])
    expect(out[1]!.toolShares).toEqual([{ tool: 'read', tokens: 800 }])
    expect(out[2]!.toolShares).toEqual([{ tool: 'bash', tokens: 100 }])
    expect(out[3]!.toolShares).toEqual([])
    expect(out[4]!.toolShares).toEqual([])
    expect(out[5]!.toolShares).toEqual([])
  })
})

describe('workspaceOf', () => {
  it('returns the basename for display', () => {
    expect(workspaceOf('/repo/a')).toBe('a')
    expect(workspaceOf('/repo/a/')).toBe('a')
    expect(workspaceOf('D:\\repo\\a\\')).toBe('a')
  })

  it('falls back to a placeholder for an empty cwd', () => {
    expect(workspaceOf('')).toBe('(unknown)')
    expect(workspaceOf('/')).toBe('(unknown)')
    expect(workspaceOf('///')).toBe('(unknown)')
    expect(workspaceOf('C:\\')).toBe('(unknown)')
  })
})
