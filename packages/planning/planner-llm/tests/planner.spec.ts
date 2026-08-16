import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import { CallId, LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmResolvedModelInfo, ReasoningEffortId, StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import PromptCatalog from '@deepseek-ai/dsh-prompt-catalog'
import PromptSelection from '@deepseek-ai/dsh-prompt-selection'
import { TaskId } from '@deepseek-ai/dsh-prompt-example'
import { SignatureId, listField, textField } from '@deepseek-ai/dsh-prompt-signature'
import { normalizeObjective, planConformance } from '@deepseek-ai/dsh-planning'
import LlmPlannerEngine from '@deepseek-ai/dsh-planner-llm'
import type { PlannerLlmConfig } from '@deepseek-ai/dsh-planner-llm'

const CONFIG = { provider: 'planner-route', model: 'planner-model', timeoutMs: 5000, maxOutputTokens: 1024 }

/** A scripted planner provider: serves canned responses in call order. */
class ScriptedPlanner extends LlmAdapter {
  readonly requests: GenerateOptions[] = []

  constructor(private readonly responses: (string | Error)[]) {
    super()
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const next = this.responses.shift()
    if (next === undefined) throw new Error('scripted planner exhausted')
    if (next instanceof Error) throw next
    yield { type: 'text-delta', index: 0, text: next }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

const CLEAN_PLAN = [
  'UNIT structure :: build the shell :: needs=- :: writes=shell.html :: criteria=nav renders',
  'UNIT content :: add page two :: needs=structure :: writes=page2.html :: criteria=page2 renders',
].join('\n')

let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
})

async function mountPlanner(
  adapter: LlmAdapter,
  withCatalog = false,
  config: Partial<PlannerLlmConfig> = {},
): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  ctx.llm.registerAdapter(['planner-route'], adapter)
  if (withCatalog) await ctx.plugin(PromptCatalog)
  await ctx.plugin(LlmPlannerEngine, { ...CONFIG, ...config })
  context = ctx
  return ctx
}

/** Emits one canned chunk sequence per call, in order. */
class ChunkedPlanner extends LlmAdapter {
  readonly requests: GenerateOptions[] = []

  constructor(private readonly sequences: StreamChunk[][]) {
    super()
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({
      provider,
      id: model,
      name: model,
      reasoning: { efforts: [{ id: 'high' as ReasoningEffortId, name: 'High' }] },
    })
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const sequence = this.sequences.shift()
    if (sequence === undefined) throw new Error('chunked planner exhausted')
    for (const chunk of sequence) yield chunk
  }
}

const PLAN_CHUNKS: StreamChunk[] = [
  { type: 'text-delta', index: 0, text: CLEAN_PLAN },
  { type: 'finish', reason: { kind: 'stop' } },
]

describe('LlmPlannerEngine', () => {
  it('parses a model plan into a correct-by-birth multi-unit graph', async () => {
    const adapter = new ScriptedPlanner([CLEAN_PLAN])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({
      objective: normalizeObjective('build a two page site', ['renders']),
    })
    expect(result.fellBack).toBe(false)
    expect(result.plan.workGraph.units()).toHaveLength(2)
    expect(result.plan.workGraph.topologicalOrder()).toEqual(['structure', 'content'])
    expect(adapter.requests).toHaveLength(1)
    expect(adapter.requests[0]?.provider).toBe('planner-route')
    expect(adapter.requests[0]?.tools).toBeUndefined()
  })

  it('falls back to one unit for a persistently unparseable response', async () => {
    const adapter = new ScriptedPlanner(['I refuse to use that format.', 'still prose'])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({
      objective: normalizeObjective('build it', []),
    })
    expect(result.fellBack).toBe(true)
    expect(result.plan.workGraph.units()).toHaveLength(1)
    expect(result.plan.workGraph.units()[0]?.objectiveContribution).toBe('build it')
    expect(adapter.requests).toHaveLength(2)
    // The retry carried the few-shot reminder.
    expect(String(adapter.requests[1]?.messages[0]?.content[0]?.type === 'text'
      && adapter.requests[1]?.messages[0]?.content[0]?.text)).toContain('DID NOT PARSE')
  })

  it('keeps the retried decomposition when the reminder heals the format', async () => {
    const adapter = new ScriptedPlanner(['{"not": "units"}', CLEAN_PLAN])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({
      objective: normalizeObjective('build a two page site', []),
    })
    expect(result.fellBack).toBe(false)
    expect(result.plan.workGraph.units()).toHaveLength(2)
  })

  it('self-heals a criteria-less plan by re-prompting with the criteria demand', async () => {
    const noCriteria = [
      'UNIT structure :: build the shell :: needs=- :: writes=shell.html :: criteria=-',
      'UNIT content :: add page two :: needs=structure :: writes=page2.html :: criteria=-',
    ].join('\n')
    const adapter = new ScriptedPlanner([noCriteria, CLEAN_PLAN])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({
      objective: normalizeObjective('build a two page site', []),
    })
    expect(result.fellBack).toBe(false)
    expect(planConformance(result.plan.workGraph)).toBe('pass')
    expect(adapter.requests).toHaveLength(2)
    const retryText = adapter.requests[1]?.messages[0]?.content[0]
    expect(retryText?.type === 'text' && retryText.text).toContain('NON-EMPTY criteria')
  })

  it('keeps a criteria-less decomposition when the healing retry also fails it', async () => {
    const noCriteria = 'UNIT solo :: do it :: needs=- :: writes=a.html :: criteria=-'
    const adapter = new ScriptedPlanner([noCriteria, noCriteria])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({
      objective: normalizeObjective('build it', []),
    })
    expect(result.fellBack).toBe(false)
    expect(planConformance(result.plan.workGraph)).toBe('fail')
  })

  it('fails closed on a provider error instead of fabricating a plan', async () => {
    const adapter = new ScriptedPlanner([new Error('provider exploded')])
    const ctx = await mountPlanner(adapter)
    await expect(ctx.planner.proposePlan({
      objective: normalizeObjective('build it', []),
    })).rejects.toThrow('provider exploded')
  })

  it('keeps the single-unit fallback when the parse-failure retry errors', async () => {
    const adapter = new ScriptedPlanner(['prose, not units', new Error('retry exploded')])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({
      objective: normalizeObjective('build it', []),
    })
    expect(result.fellBack).toBe(true)
    expect(result.plan.workGraph.units()).toHaveLength(1)
  })

  it('collapses a structurally invalid graph to the single unit', async () => {
    const cyclic = [
      'UNIT a :: first :: needs=b :: writes=- :: criteria=ok',
      'UNIT b :: second :: needs=a :: writes=- :: criteria=ok',
    ].join('\n')
    const adapter = new ScriptedPlanner([cyclic, cyclic])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({
      objective: normalizeObjective('build it', []),
    })
    expect(result.fellBack).toBe(true)
    expect(result.plan.workGraph.units()).toHaveLength(1)
  })

  it('injects the catalogue guidance variant into the planner prompt', async () => {
    const adapter = new ScriptedPlanner([CLEAN_PLAN])
    const ctx = await mountPlanner(adapter, true)
    ctx.promptCatalog.register({
      name: SignatureId('agent.planner'),
      version: '9',
      inputFields: [textField('objective')],
      outputFields: [textField('answer')],
      text: 'OPTIMIZER-SELECTED GUIDANCE MARKER',
    })
    await ctx.planner.proposePlan({ objective: normalizeObjective('build it', []) })
    const promptText = adapter.requests[0]?.messages[0]?.content[0]
    expect(promptText?.type === 'text' && promptText.text).toContain('OPTIMIZER-SELECTED GUIDANCE MARKER')
  })

  it('pins the configured guidance variant and falls back when it is absent', async () => {
    const pinnedAdapter = new ScriptedPlanner([CLEAN_PLAN])
    const pinned = await mountPlanner(pinnedAdapter, true, { version: '7' })
    pinned.promptCatalog.register({
      name: SignatureId('agent.planner'),
      version: '7',
      inputFields: [textField('objective')],
      outputFields: [textField('answer')],
      text: 'PINNED GUIDANCE MARKER',
    })
    await pinned.planner.proposePlan({ objective: normalizeObjective('build it', []) })
    const pinnedText = pinnedAdapter.requests[0]?.messages[0]?.content[0]
    expect(pinnedText?.type === 'text' && pinnedText.text).toContain('PINNED GUIDANCE MARKER')
    await pinned.fiber.dispose()

    const missingAdapter = new ScriptedPlanner([CLEAN_PLAN])
    const missing = await mountPlanner(missingAdapter, true, { version: '404' })
    await missing.planner.proposePlan({ objective: normalizeObjective('build it', []) })
    const missingText = missingAdapter.requests[0]?.messages[0]?.content[0]
    expect(missingText?.type === 'text' && missingText.text).toContain('You are a PLANNER')
  })

  it('uses the built-in guidance when no catalogue is composed', async () => {
    const adapter = new ScriptedPlanner([CLEAN_PLAN])
    const ctx = await mountPlanner(adapter)
    await ctx.planner.proposePlan({ objective: normalizeObjective('build it', []) })
    const promptText = adapter.requests[0]?.messages[0]?.content[0]
    expect(promptText?.type === 'text' && promptText.text).toContain('You are a PLANNER')
  })

  it('uses the built-in guidance when the catalogue has no matching signature', async () => {
    const adapter = new ScriptedPlanner([CLEAN_PLAN])
    const ctx = await mountPlanner(adapter, true)
    await ctx.planner.proposePlan({ objective: normalizeObjective('build it', []) })
    const promptText = adapter.requests[0]?.messages[0]?.content[0]
    expect(promptText?.type === 'text' && promptText.text).toContain('You are a PLANNER')
  })

  it('keeps the single-unit fallback when the parse-failure retry yields only one unit', async () => {
    const adapter = new ScriptedPlanner([
      'prose, not units',
      'UNIT only :: one unit alone :: needs=- :: writes=a.html :: criteria=renders',
    ])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({ objective: normalizeObjective('build it', []) })
    expect(result.fellBack).toBe(true)
    expect(result.plan.workGraph.units()).toHaveLength(1)
    expect(result.plan.workGraph.units()[0]?.id).toBe('build-it-wu-0')
  })

  it('seeds the fallback unit id with `objective` when the outcome has no alphanumerics', async () => {
    const adapter = new ScriptedPlanner(['prose', 'still prose'])
    const ctx = await mountPlanner(adapter)
    const result = await ctx.planner.proposePlan({ objective: normalizeObjective('???', []) })
    expect(result.fellBack).toBe(true)
    expect(result.plan.workGraph.units()[0]?.id).toBe('objective-wu-0')
  })

  it('fails closed on an error finish and on a tool-call finish', async () => {
    const errorFinish = new ChunkedPlanner([
      [{ type: 'finish', reason: { kind: 'error', failure: { message: 'provider exploded', code: 'BOOM' } } }],
    ])
    const errorCtx = await mountPlanner(errorFinish)
    await expect(errorCtx.planner.proposePlan({ objective: normalizeObjective('build it', []) }))
      .rejects.toThrow('provider exploded')
    await errorCtx.fiber.dispose()

    const toolFinish = new ChunkedPlanner([[
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: CallId('c1'), name: 'nope', arguments: '{}' } },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]])
    const toolCtx = await mountPlanner(toolFinish)
    await expect(toolCtx.planner.proposePlan({ objective: normalizeObjective('build it', []) }))
      .rejects.toThrow('must contain text only')
    await toolCtx.fiber.dispose()

    const weirdFinish = new ChunkedPlanner([
      [{ type: 'finish', reason: { kind: 'mystery' } as never }],
    ])
    const weirdCtx = await mountPlanner(weirdFinish)
    await expect(weirdCtx.planner.proposePlan({ objective: normalizeObjective('build it', []) }))
      .rejects.toThrow('unsupported finish reason')
    await weirdCtx.fiber.dispose()
    context = undefined
  })

  it('carries reasoning effort into the request and logs planner/request on the session', async () => {
    const adapter = new ChunkedPlanner([[...PLAN_CHUNKS]])
    const ctx = await mountPlanner(adapter, false, { reasoningEffort: 'high' })
    const appended: { type: string; data: unknown }[] = []
    const session = {
      id: SessionId('plan-session'),
      append: (type: string, data: unknown) => { appended.push({ type, data }) },
    } as unknown as Session
    await ctx.planner.proposePlan({ objective: normalizeObjective('build it', []), session })
    expect(adapter.requests[0]?.reasoningEffort).toBe('high')
    expect(adapter.requests[0]?.sessionId).toBe('plan-session')
    expect(appended).toHaveLength(1)
    expect(appended[0]?.type).toBe('planner/request')
  })
})

describe('LlmPlannerEngine evidence and selection', () => {
  let context: Context | undefined

  afterEach(async () => {
    await context?.fiber.dispose()
    context = undefined
  })

  function plannerDef(version: string, text: string, parentVersion?: string) {
    return {
      name: SignatureId('agent.planner'),
      version,
      ...(parentVersion === undefined ? {} : { parentVersion }),
      inputFields: [textField('objective')],
      outputFields: [textField('answer'), listField('criteria')],
      text,
    }
  }

  async function mountWithSelection(adapter: LlmAdapter): Promise<Context> {
    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    ctx.llm.registerAdapter(['planner-route'], adapter)
    await ctx.plugin(PromptCatalog)
    await ctx.plugin(PromptSelection)
    await ctx.plugin(LlmPlannerEngine, CONFIG)
    context = ctx
    return ctx
  }

  interface RecordedEvent {
    readonly type: string
    readonly data: {
      readonly signature?: string
      readonly version?: string
      readonly taskId?: string
      readonly score?: number
      readonly verdict?: string
      readonly from?: string
      readonly to?: string
    }
  }

  function sessionRecording(): { session: Session; appended: RecordedEvent[] } {
    const appended: RecordedEvent[] = []
    const session = {
      id: SessionId('evidence-session'),
      append: (type: string, data: unknown) => { appended.push({ type, data: data as RecordedEvent['data'] }) },
    } as unknown as Session
    return { session, appended }
  }

  it('logs a prompt-evidence/sample event scored for the served variant', async () => {
    const adapter = new ScriptedPlanner([CLEAN_PLAN])
    const ctx = await mountWithSelection(adapter)
    ctx.promptCatalog.register(plannerDef('1', 'SELECTION GUIDANCE V1'))
    const { session, appended } = sessionRecording()

    await ctx.planner.proposePlan({ objective: normalizeObjective('build it', []), session })

    const evidence = appended.filter(entry => entry.type === 'prompt-evidence/sample')
    expect(evidence).toHaveLength(1)
    const first = evidence[0]
    expect(first?.data.signature).toBe('agent.planner')
    expect(first?.data.version).toBe('1')
    expect(first?.data.score).toBe(1)
    expect(first?.data.verdict).toBe('pass')
    expect(first?.data.taskId).toMatch(/^[0-9a-f]{8}$/)
    expect(ctx.promptSelection.evidenceFor('agent.planner'))
      .toEqual([{ version: '1', count: 1, heldOutCount: 0, prior: 1 }])
  })

  it('serves the variant the evidence promotes and records the flip', async () => {
    const noCriteria = 'UNIT solo :: do it :: needs=- :: writes=a.html :: criteria=-'
    const adapter = new ScriptedPlanner([noCriteria, noCriteria, CLEAN_PLAN])
    const ctx = await mountWithSelection(adapter)
    ctx.promptCatalog.register(plannerDef('1', 'SELECTION GUIDANCE V1'))
    ctx.promptCatalog.register(plannerDef('2', 'SELECTION GUIDANCE V2', '1'))
    const { session, appended } = sessionRecording()

    // The baseline serves a criteria-less plan first, so its evidence scores 0.
    await ctx.planner.proposePlan({ objective: normalizeObjective('build it', []), session })
    const firstPrompt = adapter.requests[0]?.messages[0]?.content[0]
    expect(firstPrompt?.type === 'text' && firstPrompt.text).toContain('SELECTION GUIDANCE V1')
    expect(appended.some(entry => entry.type === 'prompt-evidence/sample' && entry.data.score === 0)).toBe(true)

    // Three folded samples promote the challenger above the margin.
    for (const taskId of ['00000001', '00000002', '00000003']) {
      ctx.promptSelection.record({ signature: SignatureId('agent.planner'), version: '2', taskId: TaskId(taskId), score: 1 })
    }

    await ctx.planner.proposePlan({ objective: normalizeObjective('build it', []), session })
    const secondPrompt = adapter.requests[2]?.messages[0]?.content[0]
    expect(secondPrompt?.type === 'text' && secondPrompt.text).toContain('SELECTION GUIDANCE V2')
    expect(appended.some(entry => entry.type === 'prompt-selection/flip'
      && entry.data.from === '1' && entry.data.to === '2')).toBe(true)
  })
})
