/**
 * Per-delegation preset selection for continuable children: an explicit
 * `agentPreset` composes the child from the roster's standing mount of that
 * preset rather than its parent's live composition, is recorded in the durable
 * descriptor (version 3), and is recomposed on cold resume — a parent whose
 * composition differs cannot silently move a child delegated to another
 * preset. Providers that seed parent history reject the selection outright
 * (the continuable counterpart of the one-shot `agentPreset` capability).
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import AgentPresets from '@deepseek-ai/dsh-agent-presets'
import { SessionId } from '@deepseek-ai/dsh-session'
import JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import * as SubagentFork from '@deepseek-ai/dsh-subagent-fork-in-process'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import SubagentRuntime from '../src/index.ts'

type Script = ConstructorParameters<typeof MockAdapter>[0]

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '../../subagent-in-process-driver/tests/fixtures')
const ROOTS = [{ path: join(FIXTURES, 'presets'), trust: 'system' as const }]

const roots: string[] = []
const contexts: Context[] = []
afterEach(async () => {
  for (const ctx of contexts.splice(0).reverse()) await ctx.fiber.dispose()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Boot the continuable stack with persistence plus the fixture preset roster. */
async function setup(script: Script) {
  const ctx = new Context()
  contexts.push(ctx)
  ctx.baseUrl = pathToFileURL(FIXTURES).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  await mountAgentLoopTestDependencies(ctx)
  const root = mkdtempSync(join(tmpdir(), 'dsh-continuation-preset-'))
  roots.push(root)
  await ctx.plugin(JsonlSessionPersistence, { root })
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(AgentPresets, { default: 'coding', roots: ROOTS, includeUserRoot: false })
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin(SubagentFork, { providerName: 'fork' })
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  const parentHandle = await ctx.agents.create({
    sessionId: SessionId('parent'),
    agentOptions: { provider: 'mock', model: 'mock' },
    setup: async (agentCtx: Context) => void await ctx.agentPresets.mount(agentCtx, 'coding'),
  })
  return { ctx, adapter, parent: parentHandle.agent }
}

function startSpec(parent: Agent, provider = 'spawn', agentPreset?: string) {
  return {
    provider,
    label: 'child task',
    request: {
      prompt: [{ type: 'text' as const, text: 'child task' }],
      parent,
      ...agentPreset !== undefined ? { agentPreset } : {},
    },
    signal: new AbortController().signal,
  }
}

/** Wait until a child's Activation is gone, i.e. its handle finished disposal. */
async function waitNoActivation(ctx: Context, childId: SessionId): Promise<void> {
  await vi.waitFor(() => {
    expect(ctx.agents.get(childId)).toBeUndefined()
  }, { timeout: 15_000 })
}

/**
 * Tool names of the most recent request carrying `snippet`: the parent's
 * settlement-turn requests interleave with child turns on the shared mock
 * adapter, so address requests by their prompt text rather than by position.
 */
function requestToolNames(adapter: MockAdapter, snippet: string): string[] {
  const request = adapter.requests.findLast(req =>
    req.messages.some(message => JSON.stringify(message.content).includes(snippet)))
  return request?.tools?.map(tool => tool.name) ?? []
}

describe('continuable per-delegation preset selection', () => {
  it('composes the explicit preset on create and re-mounts it on cold resume', { timeout: 30_000 }, async () => {
    const { ctx, adapter, parent } = await setup([textResponse('first turn'), textResponse('resumed turn')])

    const started = await ctx.subagents.startContinuable(startSpec(parent, 'spawn', 'reviewing'))
    await vi.waitFor(() => { expect(requestToolNames(adapter, 'child task').length).toBeGreaterThan(0) }, { timeout: 15_000 })
    // Create: the child runs on the requested preset, not the parent's 'coding'.
    expect(requestToolNames(adapter, 'child task')).toEqual(['reviewing_only'])
    expect((await ctx.sessionPersistence.load(started.childId)).meta.agentPreset).toBe('reviewing')

    await waitNoActivation(ctx, started.childId)

    await ctx.subagents.followup(
      parent,
      started.childId,
      [{ type: 'text', text: 'resume task' }],
      { source: { kind: 'plugin', plugin: 'continuation-preset-spec' }, signal: new AbortController().signal },
    )
    await vi.waitFor(() => { expect(requestToolNames(adapter, 'resume task').length).toBeGreaterThan(0) }, { timeout: 15_000 })
    // Cold resume: the descriptor's recorded preset is the composition
    // authority — joining the parent's live chain would serve 'preset_only'.
    expect(requestToolNames(adapter, 'resume task')).toEqual(['reviewing_only'])
  })

  it('a child without an explicit preset still joins its parent\'s composition', { timeout: 20_000 }, async () => {
    const { ctx, adapter, parent } = await setup([textResponse('child done')])

    const started = await ctx.subagents.startContinuable(startSpec(parent))
    await vi.waitFor(() => { expect(requestToolNames(adapter, 'child task').length).toBeGreaterThan(0) }, { timeout: 15_000 })

    // Inheritance status quo: the child runs on the parent's 'coding' tools.
    expect(requestToolNames(adapter, 'child task')).toEqual(['preset_only'])
    expect((await ctx.sessionPersistence.load(started.childId)).meta.agentPreset).toBe('coding')
  })

  it('fork under an explicit preset rejects before materializing (seeded history rule)', { timeout: 20_000 }, async () => {
    const { ctx, parent } = await setup([])

    await expect(ctx.subagents.startContinuable(startSpec(parent, 'fork', 'coding')))
      .rejects.toThrow('seeds children with parent history')
  })
})
