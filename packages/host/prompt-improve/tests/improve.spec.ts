import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import PromptImproveGateway from '../src/index.ts'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

/** One scripted `ctx.llm.stream()` outcome under test control. */
interface StreamScript {
  /** Chunks yielded before the stream settles. */
  chunks?: unknown[]
  /** Throw synchronously when stream() is invoked. */
  syncThrow?: unknown
  /** Throw from the iterator after the last chunk. */
  throwAfter?: unknown
}

/** Text delta chunk helper. */
const text = (value: string) => ({ type: 'text-delta', index: 0, text: value })

/** Build a Context mounting the gateway over scripted llm / default-model fakes. */
async function mount(
  script: StreamScript,
  selection: { provider: string; model: string } = { provider: 'prov', model: 'modl' },
) {
  const calls: Array<Record<string, unknown>> = []
  const llm = {
    stream(options: Record<string, unknown>) {
      calls.push(options)
      if (script.syncThrow !== undefined) throw script.syncThrow
      const chunks = script.chunks ?? []
      return {
        async *[Symbol.asyncIterator]() {
          for (const chunk of chunks) yield chunk
          if (script.throwAfter !== undefined) throw script.throwAfter
        },
      }
    },
  }
  const agentDefaultModel = { currentSelection: () => selection }
  const ctx = new Context()
  contexts.push(ctx)
  ctx.provide('llm', llm)
  ctx.provide('agentDefaultModel', agentDefaultModel)
  await ctx.plugin(PromptImproveGateway)
  const gateway = ctx.get('promptImprove') as PromptImproveGateway
  return { gateway, calls }
}

describe('PromptImproveGateway', () => {
  it('publishes one direct improve method under the promptImprove namespace', async () => {
    const { gateway } = await mount({})
    expect(gateway.typertRemote).toMatchObject({
      serviceKey: 'promptImprove',
      namespace: 'promptImprove',
    })
    expect(remoteMethods(gateway)).toEqual([
      { method: 'improve', invocation: { kind: 'direct' } },
    ])
  })

  it('rejects an empty or whitespace-only draft before any model call', async () => {
    const { gateway, calls } = await mount({})
    await expect(gateway.improve({ text: '' })).resolves
      .toMatchObject({ ok: false, error: expect.stringContaining('empty') })
    await expect(gateway.improve({ text: '   \n\t ' })).resolves
      .toMatchObject({ ok: false })
    expect(calls).toHaveLength(0)
  })

  it('rejects a draft longer than the input bound before any model call', async () => {
    const { gateway, calls } = await mount({})
    const result = await gateway.improve({ text: 'x'.repeat(32001) })
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('too long') })
    expect(calls).toHaveLength(0)
  })

  it('returns the rewritten prompt with the model route on success', async () => {
    const { gateway, calls } = await mount({
      chunks: [text('<task>do the thing</task>')],
    })
    const result = await gateway.improve({ text: 'do the thing' })
    expect(result).toEqual({
      ok: true,
      improved: '<task>do the thing</task>',
      provider: 'prov',
      model: 'modl',
    })
    expect(calls).toHaveLength(1)
    const options = calls[0]!
    expect(options.provider).toBe('prov')
    expect(options.model).toBe('modl')
    expect(options.system).toContain('structured XML')
    expect(options.maxTokens).toBe(4096)
  })

  it('strips a single wrapping markdown code fence from the reply', async () => {
    const { gateway } = await mount({
      chunks: [text('```xml\n<task>x</task>\n```')],
    })
    await expect(gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: true, improved: '<task>x</task>' })
  })

  it('assembles text across multiple deltas', async () => {
    const { gateway } = await mount({
      chunks: [text('<task>'), text('hello'), text('</task>')],
    })
    await expect(gateway.improve({ text: 'hello' })).resolves
      .toMatchObject({ ok: true, improved: '<task>hello</task>' })
  })

  it('fails when the model produces no text', async () => {
    const { gateway } = await mount({ chunks: [] })
    await expect(gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: false, error: expect.stringContaining('no text') })
  })

  it('fails when the reply reaches the output cap', async () => {
    const { gateway } = await mount({
      chunks: [text('<task>partial'), { type: 'finish', reason: { kind: 'max-tokens' } }],
    })
    await expect(gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: false, error: expect.stringContaining('output limit') })
  })

  it('surfaces an error finish with the provider failure message', async () => {
    const { gateway } = await mount({
      chunks: [{
        type: 'finish',
        reason: { kind: 'error', failure: { message: 'provider exploded' } },
      }],
    })
    await expect(gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: false, error: 'provider exploded' })
  })

  it('surfaces an aborted finish', async () => {
    const { gateway } = await mount({
      chunks: [{
        type: 'finish',
        reason: { kind: 'aborted', failure: { message: 'cancelled' } },
      }],
    })
    await expect(gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: false, error: 'cancelled' })
  })

  it('settles a thrown stream as a failure, whether sync or mid-iteration', async () => {
    const sync = await mount({ syncThrow: new Error('no adapter') })
    await expect(sync.gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: false, error: 'no adapter' })
    const mid = await mount({ chunks: [text('a')], throwAfter: new Error('socket cut') })
    await expect(mid.gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: false, error: 'socket cut' })
  })

  it('stringifies a non-Error rejection reason', async () => {
    const { gateway } = await mount({ chunks: [text('a')], throwAfter: 'socket closed' })
    await expect(gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: false, error: 'socket closed' })
  })

  it('ignores unrecognized chunk types and keeps accumulating text', async () => {
    const { gateway } = await mount({
      chunks: [{ type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }, text('<task>y</task>')],
    })
    await expect(gateway.improve({ text: 'y' })).resolves
      .toMatchObject({ ok: true, improved: '<task>y</task>' })
  })

  it('treats a finish whose reason kind is not a string as a normal stop', async () => {
    const { gateway } = await mount({
      chunks: [text('<task>z</task>'), { type: 'finish', reason: { kind: 42 } }],
    })
    await expect(gateway.improve({ text: 'z' })).resolves
      .toMatchObject({ ok: true, improved: '<task>z</task>' })
  })

  it('falls back to a generic message when an error finish carries a non-string message', async () => {
    const { gateway } = await mount({
      chunks: [{ type: 'finish', reason: { kind: 'error', failure: { message: 500 } } }],
    })
    await expect(gateway.improve({ text: 'x' })).resolves
      .toMatchObject({ ok: false, error: 'the model call failed' })
  })
})
