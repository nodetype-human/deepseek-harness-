/**
 * ui-prompt-improve browser half on a real SlotRegistry: the plugin occupies the
 * conversation-declared `conversation.input.right` list seat with the improve
 * chip; the injected face rewrites the draft through the promptImprove Remote
 * and folds transport failures into a business error; teardown empties the seat
 * (HMR safety).
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { ImprovePromptButton } from '../src/client/ImprovePromptButton.tsx'
import type { ImprovePromptInjected } from '../src/client/index.ts'
import { apply, inject } from '../src/client/index.ts'
import { apply as nodeApply } from '../src/index.ts'

const SID = 's-improve' as SessionId

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: { 'conversation.input.right': { kind: 'list', scope: 'session' } },
  } as never, () => null)
  const improve = vi.fn((_request: { text: string }) => Promise.resolve({
    ok: true,
    value: { ok: true, improved: '<task>x</task>', provider: 'p', model: 'm' },
  }))
  const promptImproveRemote = { improve }
  ctx.provide('remote', { promptImprove: promptImproveRemote })
  ctx.provide('remote.promptImprove', promptImproveRemote)
  ctx.provide('locale', new LocaleRuntime(ctx))
  return { ctx, slots, improve }
}

describe('ui-prompt-improve browser apply', () => {
  it('declares every service it binds', () => {
    expect(inject).toEqual(['slots', 'remote', 'remote.promptImprove', 'locale'])
  })

  it('node-half apply is an intentional no-op', () => {
    expect(() => { nodeApply() }).not.toThrow()
  })

  it('waits until conversation declares the input.right seat', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    ctx.provide('remote', { promptImprove: {} })
    ctx.provide('remote.promptImprove', {})
    ctx.provide('locale', new LocaleRuntime(ctx))
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(ctx.slots.entries('conversation.input.right')).toHaveLength(0)
    ctx.slots.register({
      name: 'root',
      children: { 'conversation.input.right': { kind: 'list', scope: 'session' } },
    } as never, () => null)
    await Promise.resolve()
    expect(ctx.slots.entries('conversation.input.right')).toHaveLength(1)
  })

  it('registers the chip, rewrites through the Remote, and unregisters on teardown', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    const entry = b.slots.entries('conversation.input.right')[0]!
    expect(entry.component).toBe(ImprovePromptButton)
    const injected = (entry.inject as unknown as (id: SessionId) => ImprovePromptInjected)(SID)

    await expect(injected.improve('raw ask')).resolves
      .toEqual({ ok: true, improved: '<task>x</task>', provider: 'p', model: 'm' })
    expect(b.improve).toHaveBeenLastCalledWith({ text: 'raw ask' })

    // A transport/business failure folds into the business error branch.
    b.improve.mockResolvedValueOnce({
      ok: false,
      error: { code: 'boom', message: 'gone', details: {} },
    } as never)
    await expect(injected.improve('raw ask')).resolves
      .toEqual({ ok: false, error: 'boom: gone' })

    await fiber.dispose()
    expect(b.slots.entries('conversation.input.right')).toHaveLength(0)
  })
})
