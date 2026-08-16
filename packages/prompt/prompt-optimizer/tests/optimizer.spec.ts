import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import { CallId, LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import PromptCatalog from '@deepseek-ai/dsh-prompt-catalog'
import PromptSelection from '@deepseek-ai/dsh-prompt-selection'
import { SignatureId, textField } from '@deepseek-ai/dsh-prompt-signature'
import type { PromptDef } from '@deepseek-ai/dsh-prompt-signature'
import { TaskId } from '@deepseek-ai/dsh-prompt-example'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import PromptOptimizer, {
  DEFAULT_META_RESTRUCTURE,
  DEFAULT_META_REWRITE,
  buildEvolvePrompt,
  nextVersion,
  parseRewrite,
  resolvePromptOptimizerConfig,
} from '@deepseek-ai/dsh-prompt-optimizer'
import type { PromptOptimizerConfig } from '@deepseek-ai/dsh-prompt-optimizer'

const CONFIG = { provider: 'optimizer-route', model: 'optimizer-model', timeoutMs: 5000, maxOutputTokens: 1024 }

/** A scripted rewriter: serves canned responses in call order. */
class ScriptedRewriter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []

  constructor(private readonly responses: (string | Error)[]) {
    super()
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const next = this.responses.shift()
    if (next === undefined) throw new Error('scripted rewriter exhausted')
    if (next instanceof Error) throw next
    yield { type: 'text-delta', index: 0, text: next }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** A chunk-sequence rewriter for finish-reason control. */
class ChunkedRewriter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []

  constructor(private readonly sequences: StreamChunk[][]) {
    super()
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const sequence = this.sequences.shift()
    if (sequence === undefined) throw new Error('chunked rewriter exhausted')
    for (const chunk of sequence) yield chunk
  }
}

function def(name: string, version: string, text: string, parentVersion?: string): PromptDef {
  return {
    name: SignatureId(name),
    version,
    ...(parentVersion === undefined ? {} : { parentVersion }),
    inputFields: [textField('objective')],
    outputFields: [textField('answer')],
    text,
  }
}

const REWRITE_REPLY = 'IMPROVED PROMPT TEXT\nRATIONALE: tightened the weakest rule'

let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
})

async function mountOptimizer(
  adapter: LlmAdapter,
  opts: { withSelection?: boolean; config?: Partial<PromptOptimizerConfig> } = {},
): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  ctx.llm.registerAdapter(['optimizer-route'], adapter)
  await ctx.plugin(PromptCatalog)
  if (opts.withSelection === true) await ctx.plugin(PromptSelection)
  await ctx.plugin(PromptOptimizer, { ...CONFIG, ...opts.config })
  context = ctx
  return ctx
}

describe('resolvePromptOptimizerConfig', () => {
  it('applies the defaults', () => {
    expect(resolvePromptOptimizerConfig({ provider: 'p', model: 'm' })).toMatchObject({
      timeoutMs: 60000,
      maxOutputTokens: 4096,
      rewriteSignature: 'meta.rewrite',
      restructureSignature: 'meta.restructure',
      frontierCap: 4,
      rewardClamp: 0.5,
    })
  })

  it('rejects malformed configuration', () => {
    expect(() => resolvePromptOptimizerConfig(null as never)).toThrow('configuration is required')
    expect(() => resolvePromptOptimizerConfig({ provider: '', model: 'm' })).toThrow('provider')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: ' ' })).toThrow('model')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: 'm', bonus: 1 } as never)).toThrow('unknown config key')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: 'm', timeoutMs: 0 })).toThrow('timeoutMs')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: 'm', maxOutputTokens: 0 })).toThrow('maxOutputTokens')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: 'm', frontierCap: 0 })).toThrow('frontierCap')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: 'm', rewardClamp: 0 })).toThrow('rewardClamp')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: 'm', rewardClamp: 2 })).toThrow('rewardClamp')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: 'm', rewriteSignature: ' ' })).toThrow('meta signatures')
    expect(() => resolvePromptOptimizerConfig({ provider: 'p', model: 'm', timeoutMs: MAX_TIMER_DELAY_MS + 1 }))
      .toThrow('timeoutMs must not exceed')
  })
})

describe('parseRewrite', () => {
  it('splits the child text from the rationale line', () => {
    expect(parseRewrite('new prompt\nRATIONALE: fixed the gap'))
      .toEqual({ childText: 'new prompt', rationale: 'fixed the gap' })
  })

  it('accepts a case-insensitive marker and strips one wrapping fence', () => {
    expect(parseRewrite('```markdown\nnew prompt\nRationale: why\n```'))
      .toEqual({ childText: 'new prompt', rationale: 'why' })
  })

  it('defaults the rationale and tolerates a missing marker', () => {
    expect(parseRewrite('new prompt only')).toEqual({ childText: 'new prompt only', rationale: 'unspecified' })
    expect(parseRewrite('new prompt\nRATIONALE:   ')).toEqual({ childText: 'new prompt', rationale: 'unspecified' })
    expect(parseRewrite('``````')).toEqual({ childText: '', rationale: 'unspecified' })
  })
})

describe('buildEvolvePrompt', () => {
  it('carries the meta guidance, parent text, reward, and feedback', () => {
    const parent = def('agent.planner', '1', 'PARENT TEXT')
    const prompt = buildEvolvePrompt('META GUIDANCE', parent, '0.500', 'criteria were dropped')
    expect(prompt).toContain('META GUIDANCE')
    expect(prompt).toContain('<parent_prompt>\nPARENT TEXT\n</parent_prompt>')
    expect(prompt).toContain('Measured reward: 0.500')
    expect(prompt).toContain('criteria were dropped')
    expect(prompt).toContain('RATIONALE:')
  })
})

describe('nextVersion', () => {
  it('returns the successor of the highest registered version', () => {
    expect(nextVersion([def('s', '1', 'a'), def('s', '2', 'b', '1')])).toBe('3')
    expect(nextVersion([def('s', '2', 'b'), def('s', '1', 'a')])).toBe('3')
  })

  it('rejects a non-positive-integer registered version', () => {
    expect(() => nextVersion([def('s', '1a', 'a')])).toThrow('not a positive integer')
  })
})

describe('PromptOptimizer.evolve', () => {
  it('registers a lineage-tracked child parsed from the rewriter reply', async () => {
    const adapter = new ScriptedRewriter([REWRITE_REPLY])
    const ctx = await mountOptimizer(adapter)
    ctx.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))

    const result = await ctx.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'criteria dropped' })

    expect(result.parent.version).toBe('1')
    expect(result.child.version).toBe('2')
    expect(result.child.parentVersion).toBe('1')
    expect(result.child.text).toBe('IMPROVED PROMPT TEXT')
    expect(result.rationale).toBe('tightened the weakest rule')
    expect(ctx.promptCatalog.resolve('agent.planner')?.version).toBe('2')
    expect(ctx.promptCatalog.ancestry('agent.planner', '2').map(ancestor => ancestor.version)).toEqual(['2', '1'])
  })

  it('steers the mutation with the catalogued meta text and falls back when uncatalogued', async () => {
    const withMeta = new ScriptedRewriter([REWRITE_REPLY])
    const ctxWith = await mountOptimizer(withMeta)
    ctxWith.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    ctxWith.promptCatalog.register(def('meta.rewrite', '1', 'CATALOGUED META MARKER'))
    await ctxWith.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak' })
    const withMetaText = withMeta.requests[0]?.messages[0]?.content[0]
    expect(withMetaText?.type === 'text' && withMetaText.text).toContain('CATALOGUED META MARKER')
    await ctxWith.fiber.dispose()

    const bare = new ScriptedRewriter([REWRITE_REPLY])
    const ctxBare = await mountOptimizer(bare)
    ctxBare.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    await ctxBare.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak' })
    const bareText = bare.requests[0]?.messages[0]?.content[0]
    expect(bareText?.type === 'text' && bareText.text).toContain(DEFAULT_META_REWRITE)
  })

  it('uses the restructure guidance in restructure mode', async () => {
    const adapter = new ScriptedRewriter([REWRITE_REPLY])
    const ctx = await mountOptimizer(adapter)
    ctx.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    await ctx.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'plateaued', mode: 'restructure' })
    const promptText = adapter.requests[0]?.messages[0]?.content[0]
    expect(promptText?.type === 'text' && promptText.text).toContain(DEFAULT_META_RESTRUCTURE)
  })

  it('renders the parent prior from selection evidence as the measured reward', async () => {
    const adapter = new ScriptedRewriter([REWRITE_REPLY])
    const ctx = await mountOptimizer(adapter, { withSelection: true })
    ctx.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    for (const taskId of ['00000001', '00000002', '00000003']) {
      ctx.promptSelection.record({ signature: SignatureId('agent.planner'), version: '1', taskId: TaskId(taskId), score: 1 })
    }
    await ctx.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak' })
    const promptText = adapter.requests[0]?.messages[0]?.content[0]
    expect(promptText?.type === 'text' && promptText.text).toContain('Measured reward: 1.000')
  })

  it('records the auxiliary request on the session', async () => {
    const adapter = new ScriptedRewriter([REWRITE_REPLY])
    const ctx = await mountOptimizer(adapter)
    ctx.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    const appended: Array<{ type: string; data: unknown }> = []
    const session = {
      id: SessionId('optimizer-session'),
      append: (type: string, data: unknown) => { appended.push({ type, data }) },
    } as unknown as Session

    await ctx.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak', session })

    expect(appended).toHaveLength(1)
    expect(appended[0]?.type).toBe('prompt-optimizer/request')
    expect(adapter.requests[0]?.sessionId).toBe('optimizer-session')
  })

  it('refuses to evolve an unknown signature, blank feedback, or a full frontier', async () => {
    const adapter = new ScriptedRewriter([REWRITE_REPLY, REWRITE_REPLY, REWRITE_REPLY])
    const ctx = await mountOptimizer(adapter, { config: { frontierCap: 1 } })
    await expect(ctx.promptOptimizer.evolve({ signature: 'unknown.signature', feedback: 'weak' }))
      .rejects.toThrow('catalogue has no prompt for "unknown.signature"')
    await expect(ctx.promptOptimizer.evolve({ signature: 'unknown.signature', version: '9', feedback: 'weak' }))
      .rejects.toThrow('catalogue has no prompt for "unknown.signature v9"')
    ctx.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    await expect(ctx.promptOptimizer.evolve({ signature: 'agent.planner', feedback: '   ' }))
      .rejects.toThrow('feedback must be non-empty')
    ctx.promptCatalog.register(def('agent.planner', '2', 'CHALLENGER', '1'))
    await expect(ctx.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak' }))
      .rejects.toThrow('at capacity')
  })

  it('fails closed on a provider error, an empty reply, and a tool-call finish', async () => {
    const erroring = new ScriptedRewriter([new Error('provider exploded')])
    const ctxError = await mountOptimizer(erroring)
    ctxError.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    await expect(ctxError.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak' }))
      .rejects.toThrow('provider exploded')
    await ctxError.fiber.dispose()

    const empty = new ScriptedRewriter(['RATIONALE: nothing else'])
    const ctxEmpty = await mountOptimizer(empty)
    ctxEmpty.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    await expect(ctxEmpty.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak' }))
      .rejects.toThrow('returned no prompt text')
    await ctxEmpty.fiber.dispose()

    const tooling = new ChunkedRewriter([[
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: CallId('c1'), name: 'nope', arguments: '{}' } },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]])
    const ctxTool = await mountOptimizer(tooling)
    ctxTool.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    await expect(ctxTool.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak' }))
      .rejects.toThrow('must contain text only')
    await ctxTool.fiber.dispose()

    const mystery = new ChunkedRewriter([[{ type: 'finish', reason: { kind: 'mystery' } as never }]])
    const ctxMystery = await mountOptimizer(mystery)
    ctxMystery.promptCatalog.register(def('agent.planner', '1', 'PARENT TEXT'))
    await expect(ctxMystery.promptOptimizer.evolve({ signature: 'agent.planner', feedback: 'weak' }))
      .rejects.toThrow('unsupported finish reason')
    await ctxMystery.fiber.dispose()
    context = undefined
  })
})

describe('PromptOptimizer.foldRewriterReward', () => {
  it('folds the clamped improvement into the meta variant evidence', async () => {
    const adapter = new ScriptedRewriter([])
    const ctx = await mountOptimizer(adapter, { withSelection: true })
    ctx.promptCatalog.register(def('meta.rewrite', '1', 'META TEXT'))
    const child = def('agent.planner', '2', 'CHILD', '1')

    const improved = ctx.promptOptimizer.foldRewriterReward({
      metaSignature: 'meta.rewrite',
      metaVersion: '1',
      child,
      parentPrior: 0.2,
      childPrior: 1,
    })
    expect(improved).toEqual({ delta: 0.5, score: 1 })

    const regressed = ctx.promptOptimizer.foldRewriterReward({
      metaSignature: 'meta.rewrite',
      metaVersion: '1',
      child: def('agent.planner', '3', 'CHILD', '1'),
      parentPrior: 0.8,
      childPrior: 0.1,
    })
    expect(regressed).toEqual({ delta: -0.5, score: 0 })

    const evidence = ctx.promptSelection.evidenceFor('meta.rewrite')
    expect(evidence?.[0]?.count).toBe(2)
    expect(evidence?.[0]?.prior).toBe(0.5)
  })

  it('returns undefined without a selection service', async () => {
    const adapter = new ScriptedRewriter([])
    const ctx = await mountOptimizer(adapter)
    expect(ctx.promptOptimizer.foldRewriterReward({
      metaSignature: 'meta.rewrite',
      metaVersion: '1',
      child: def('agent.planner', '2', 'CHILD', '1'),
      parentPrior: 0.2,
      childPrior: 0.6,
    })).toBeUndefined()
  })
})

describe('prompt-optimizer Loader composition', () => {
  let root: string | undefined
  let loaderContext: Context | undefined

  afterEach(async () => {
    await loaderContext?.fiber.dispose()
    loaderContext = undefined
    if (root !== undefined) await rm(root, { recursive: true, force: true })
    root = undefined
  })

  it('mounts the optimizer through a real cordis.yml', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-prompt-optimizer-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      '- name: \'@deepseek-ai/dsh-prompt-catalog\'',
      '- name: \'@deepseek-ai/dsh-llm\'',
      '- name: \'@deepseek-ai/dsh-prompt-optimizer\'',
      '  config:',
      '    provider: optimizer-route',
      '    model: optimizer-model',
      '',
    ].join('\n'))

    loaderContext = new Context()
    loaderContext.baseUrl = pathToFileURL(root).href + '/'
    await loaderContext.plugin(Loader)
    loaderContext.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-prompt-catalog', PromptCatalog],
      ['@deepseek-ai/dsh-llm', await import('@deepseek-ai/dsh-llm')],
      ['@deepseek-ai/dsh-prompt-optimizer', await import('@deepseek-ai/dsh-prompt-optimizer')],
    ])
    loaderContext.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof loaderContext.loader.internal>
    await loaderContext.loader.create({
      name: 'cordis:include',
      config: { path: pathToFileURL(configPath).href },
    })
    await loaderContext.loader.await()

    expect(loaderContext.promptOptimizer.config.provider).toBe('optimizer-route')
    expect(loaderContext.promptOptimizer.config.frontierCap).toBe(4)
  })
})
