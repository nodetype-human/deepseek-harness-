import { describe, expect, it } from 'vitest'
import { assembleStreamText, CallId } from '@deepseek-ai/dsh-llm'
import type { FinishReason, StreamChunk } from '@deepseek-ai/dsh-llm'

async function* stream(...chunks: StreamChunk[]): AsyncIterable<StreamChunk> {
  for (const chunk of chunks) yield chunk
}

const acceptFinish = (): Error | undefined => undefined

describe('assembleStreamText', () => {
  it('joins text blocks and drops non-text blocks', async () => {
    const text = await assembleStreamText(
      stream(
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'text-delta', index: 0, text: 'first' },
        { type: 'block-end', index: 0, block: { type: 'text', text: 'first' } },
        { type: 'block-start', index: 1, blockType: 'tool-call' },
        { type: 'tool-call-delta', index: 1, id: CallId('c1'), name: 'nope', argumentsDelta: '{}' },
        { type: 'block-start', index: 2, blockType: 'text' },
        { type: 'text-delta', index: 2, text: 'second' },
        { type: 'block-end', index: 2, block: { type: 'text', text: 'second' } },
        { type: 'finish', reason: { kind: 'stop' } },
      ),
      AbortSignal.timeout(5000),
      acceptFinish,
    )
    expect(text).toBe('first\nsecond')
  })

  it('throws the validator error for a rejected finish', async () => {
    const reject = (finish: FinishReason): Error | undefined =>
      finish.kind === 'error' ? new Error(finish.failure.message) : undefined
    await expect(assembleStreamText(
      stream(
        { type: 'text-delta', index: 0, text: 'partial' },
        { type: 'finish', reason: { kind: 'error', failure: { message: 'provider exploded', code: 'BOOM' } } },
      ),
      AbortSignal.timeout(5000),
      reject,
    )).rejects.toThrow('provider exploded')
  })

  it('rejects a pre-aborted signal before consuming the stream', async () => {
    let consumed = false
    async function* watched(): AsyncIterable<StreamChunk> {
      consumed = true
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
    const aborted = new AbortController()
    aborted.abort()
    await expect(assembleStreamText(watched(), aborted.signal, acceptFinish)).rejects.toThrow()
    expect(consumed).toBe(false)
  })

  it('rejects when the signal aborts mid-stream', async () => {
    const controller = new AbortController()
    async function* interrupting(): AsyncIterable<StreamChunk> {
      yield { type: 'text-delta', index: 0, text: 'before' }
      controller.abort()
      yield { type: 'text-delta', index: 0, text: 'after' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
    await expect(assembleStreamText(interrupting(), controller.signal, acceptFinish)).rejects.toThrow()
  })
})
