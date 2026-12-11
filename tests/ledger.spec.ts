import { describe, expect, it } from 'vitest'
import { foldSession } from '../src/ledger.ts'
import { loadFixture } from './fixtures/load.ts'

describe('foldSession', () => {
  it('emits one record per settled step with the message source route', () => {
    const { header, events } = loadFixture('session-basic')
    const { records } = foldSession({ header, events })
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      sessionId: 'sess-basic', turn: 0, step: 0,
      provider: 'deepseek-official', model: 'deepseek-v4-flash', source: 'message',
      preset: 'standard', cwd: '/repo/a', subagentDepth: 0,
    })
    expect(records[0]!.tokens).toEqual({ input: 100, output: 50, cacheRead: 20, cacheWrite: 0 })
    expect(records[0]!.estimated).toBe(false)
  })

  it('skips the inherited seed prefix', () => {
    const { header, events } = loadFixture('session-fork')
    const { records } = foldSession({ header, events })
    // 夹具里 seedLength = 4，前 4 条是父会话历史，只有其后的新 step 计入
    expect(records).toHaveLength(1)
    expect(records[0]!.step).toBe(2)
    expect(records[0]!.tokens.output).toBe(11)
  })

  it('keeps the larger of chunk sum and message sample', () => {
    const { header, events } = loadFixture('session-retry')
    const { records } = foldSession({ header, events })
    expect(records).toHaveLength(1)
    // 失败尝试上报 300 输出，成功样本只报 40；钱已经花了，取 300
    expect(records[0]!.tokens.output).toBe(300)
    expect(records[0]!.estimated).toBe(true)
  })

  it('records compaction usage as its own source', () => {
    const { header, events } = loadFixture('session-compaction')
    const { records } = foldSession({ header, events })
    const compaction = records.filter(r => r.source === 'compaction')
    expect(compaction).toHaveLength(1)
    expect(compaction[0]!.tokens.input).toBe(5000)
    expect(compaction[0]!.provider).toBe('deepseek-official')
    expect(compaction[0]!.model).toBe('deepseek-v4-flash')
    expect(compaction[0]!.toolCalls).toEqual([])
    expect(compaction[0]!.estimated).toBe(false)
  })

  it('resumes from the returned cursor without re-emitting older records', () => {
    const { header, events } = loadFixture('session-basic')
    const first = foldSession({ header, events })
    const second = foldSession({ header, events, fromSeq: first.cursor })
    expect(second.records).toHaveLength(0)
    expect(second.cursor).toBe(first.cursor)
  })

  it('ignores assistant messages without usage', () => {
    const { header, events } = loadFixture('session-basic')
    const interrupted = { type: 'assistant/message', seq: 99, time: 99, data: { turn: 1, step: 0, message: { role: 'assistant', content: [], source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-v4-flash' } }, interrupted: true } }
    const { records } = foldSession({ header, events: [...events, interrupted] })
    expect(records).toHaveLength(1)
  })

  it('records tool result lengths for per-tool attribution', () => {
    const { header, events } = loadFixture('session-fork')
    const { records } = foldSession({ header, events })
    expect(records[0]!.toolCalls).toEqual(['grep'])
    expect(records[0]!.resultLengths).toEqual({ grep: 11 })
  })

  // session-samples step 0: no usage chunk at all, only the message sample.
  it('uses the message sample when no usage chunk was streamed', () => {
    const { header, events } = loadFixture('session-samples')
    const { records } = foldSession({ header, events })
    const sampleOnly = records.find(r => r.step === 0)!
    expect(sampleOnly.tokens.output).toBe(40)
    expect(sampleOnly.estimated).toBe(false)
  })

  // session-samples step 1: chunk reports 10, the message sample reports 40.
  it('keeps the message sample when it exceeds the chunk sum', () => {
    const { header, events } = loadFixture('session-samples')
    const { records } = foldSession({ header, events })
    const largerSample = records.find(r => r.step === 1)!
    expect(largerSample.tokens.output).toBe(40)
    expect(largerSample.estimated).toBe(false)
  })

  // session-samples step 2: the harness nests callId and content under `message`.
  it('reads the harness nested tool result shape', () => {
    const { header, events } = loadFixture('session-samples')
    const { records } = foldSession({ header, events })
    const toolStep = records.find(r => r.step === 2)!
    const nested = events.find(e => e.type === 'tool/result')!
    const content = (nested.data as { message: { content: unknown } }).message.content
    expect(toolStep.toolCalls).toEqual(['read'])
    expect(toolStep.resultLengths).toEqual({ read: JSON.stringify(content).length })
  })

  it('drops a step whose step/start and message times are unusable', () => {
    const { header, events } = loadFixture('session-bad-time')
    const { records } = foldSession({ header, events })
    expect(records).toHaveLength(0)
  })
})
