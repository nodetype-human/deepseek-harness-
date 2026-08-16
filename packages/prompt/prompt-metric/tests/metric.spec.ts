import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SignatureId, textField, listField } from '@deepseek-ai/dsh-prompt-signature'
import { example } from '@deepseek-ai/dsh-prompt-example'
import PromptMetricRegistry, {
  MetricName,
  conformanceMetric,
  deterministicCheckMetric,
} from '@deepseek-ai/dsh-prompt-metric'
import type { MetricSample } from '@deepseek-ai/dsh-prompt-metric'

const SIGNATURE = {
  id: SignatureId('agent.planner'),
  name: 'agent.planner',
  version: '1',
  inputFields: [textField('objective', 'the task')],
  outputFields: [textField('answer', 'the summary'), listField('criteria', 'completion criteria')],
}

const SAMPLE = example({ signature: SignatureId('agent.planner'), inputs: { objective: 'build a page' } })

function sampleOf(prediction: MetricSample['prediction']): MetricSample {
  return { signature: SIGNATURE, example: SAMPLE, prediction }
}

describe('MetricName', () => {
  it('brands non-empty names and rejects blank ones', () => {
    expect(MetricName('conformance')).toBe('conformance')
    expect(() => MetricName('')).toThrow('non-empty')
    expect(() => MetricName(' ')).toThrow('non-empty')
  })
})

describe('PromptMetricRegistry', () => {
  it('registers, resolves, and lists metrics in registration order', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptMetricRegistry)
    ctx.promptMetrics.register({ name: MetricName('conformance'), metric: conformanceMetric() })
    ctx.promptMetrics.register({
      name: MetricName('checks'),
      metric: deterministicCheckMetric([{ field: 'answer', op: 'equals', value: 'done' }]),
    })

    expect(ctx.promptMetrics.metrics().map(spec => spec.name)).toEqual(['conformance', 'checks'])
    expect(ctx.promptMetrics.resolve('conformance')).toBeDefined()
    expect(ctx.promptMetrics.resolve('unknown')).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('rejects duplicate names and blank names', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptMetricRegistry)
    ctx.promptMetrics.register({ name: MetricName('conformance'), metric: conformanceMetric() })
    expect(() => ctx.promptMetrics.register({ name: MetricName('conformance'), metric: conformanceMetric() }))
      .toThrow('already registered')
    expect(() => ctx.promptMetrics.register({ name: MetricName('  '), metric: conformanceMetric() }))
      .toThrow('non-empty')
    await ctx.fiber.dispose()
  })

  it('withdraws the registration with the registering fiber', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptMetricRegistry)
    const fiber = await ctx.plugin({
      name: 'test-registrant',
      inject: ['promptMetrics'],
      apply(pluginCtx: Context) {
        pluginCtx.promptMetrics.register({ name: MetricName('scoped'), metric: conformanceMetric() })
      },
    })
    expect(ctx.promptMetrics.resolve('scoped')).toBeDefined()
    await fiber.dispose()
    expect(ctx.promptMetrics.resolve('scoped')).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('emits prompt-metric/change on registration and disposal', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptMetricRegistry)
    let changes = 0
    ctx.on('prompt-metric/change', () => { changes += 1 })

    const dispose = ctx.promptMetrics.register({ name: MetricName('changing'), metric: conformanceMetric() })
    expect(changes).toBe(1)
    dispose()
    expect(changes).toBe(2)
    await ctx.fiber.dispose()
  })
})

describe('conformanceMetric', () => {
  const metric = conformanceMetric()

  it('scores field-valued predictions by the produced field names', () => {
    const full = metric(sampleOf({ fields: { answer: 'summary', criteria: 'a; b' } }))
    expect(full).toEqual({ score: 1, feedback: 'conformance: pass' })
    const missing = metric(sampleOf({ fields: { answer: 'summary' } }))
    expect(missing).toEqual({ score: 0, feedback: 'conformance: fail' })
    const extra = metric(sampleOf({ fields: { answer: 's', criteria: 'c', bonus: 'x' } }))
    expect(extra).toEqual({ score: 0.5, feedback: 'conformance: warning' })
  })

  it('scores free-text predictions against the declared output types', () => {
    const warning = metric(sampleOf({ text: 'a plan' }))
    expect(warning).toEqual({ score: 0.5, feedback: 'conformance: warning' })
    const fail = metric(sampleOf({ text: '' }))
    expect(fail).toEqual({ score: 0, feedback: 'conformance: fail' })
    const absent = metric(sampleOf({}))
    expect(absent).toEqual({ score: 0, feedback: 'conformance: fail' })
  })

  it('passes a signature declaring no outputs', () => {
    const noOutputs = metric({
      signature: { ...SIGNATURE, outputFields: [] },
      example: SAMPLE,
      prediction: { text: 'anything' },
    })
    expect(noOutputs).toEqual({ score: 1, feedback: 'conformance: not-applicable' })
  })
})

describe('deterministicCheckMetric', () => {
  it('scores the passing fraction and names failing checks', () => {
    const metric = deterministicCheckMetric([
      { field: 'answer', op: 'equals', value: 'done' },
      { field: 'answer', op: 'contains', value: 'on' },
      { field: 'notes', op: 'not-contains', value: 'todo' },
    ])
    const good = metric(sampleOf({ fields: { answer: 'done' } }))
    expect(good.score).toBe(1)
    expect(good.feedback).toBeUndefined()
    const partial = metric(sampleOf({ fields: { answer: 'halfway' } }))
    expect(partial.score).toBeCloseTo(1 / 3)
    expect(partial.feedback).toBe('failed checks: answer:equals, answer:contains')
  })

  it('falls back to free text for a field-less prediction', () => {
    const metric = deterministicCheckMetric([{ field: 'answer', op: 'contains', value: 'plan' }])
    expect((metric(sampleOf({ text: 'the plan' }))).score).toBe(1)
    expect((metric(sampleOf({}))).score).toBe(0)
  })

  it('passes not-contains on an absent value and fails equals and contains', () => {
    const metric = deterministicCheckMetric([
      { field: 'answer', op: 'not-contains', value: 'x' },
      { field: 'answer', op: 'equals', value: 'x' },
      { field: 'answer', op: 'contains', value: 'x' },
    ])
    expect((metric(sampleOf({}))).score).toBeCloseTo(1 / 3)
  })

  it('evaluates not-contains against present values', () => {
    const metric = deterministicCheckMetric([{ field: 'answer', op: 'not-contains', value: 'x' }])
    expect((metric(sampleOf({ fields: { answer: 'clean' } }))).score).toBe(1)
    expect((metric(sampleOf({ fields: { answer: 'has x inside' } }))).score).toBe(0)
  })

  it('rejects an empty check list and malformed checks', () => {
    expect(() => deterministicCheckMetric([])).toThrow('at least one check')
    expect(() => deterministicCheckMetric([{ field: '  ', op: 'equals', value: 'x' }])).toThrow('non-empty')
    expect(() => deterministicCheckMetric([{ field: 'a', op: 'matches' as never, value: 'x' }])).toThrow('unknown check op')
  })
})

describe('prompt-metric Loader composition', () => {
  let root: string | undefined
  let context: Context | undefined

  afterEach(async () => {
    await context?.fiber.dispose()
    context = undefined
    if (root !== undefined) await rm(root, { recursive: true, force: true })
    root = undefined
  })

  it('mounts the metric registry through a real cordis.yml', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-prompt-metric-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, "- name: '@deepseek-ai/dsh-prompt-metric'\n")

    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-prompt-metric', await import('@deepseek-ai/dsh-prompt-metric')],
    ])
    context.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof context.loader.internal>
    await context.loader.create({
      name: 'cordis:include',
      config: { path: pathToFileURL(configPath).href },
    })
    await context.loader.await()

    const dispose = context.promptMetrics.register({ name: MetricName('conformance'), metric: conformanceMetric() })
    expect(context.promptMetrics.resolve('conformance')).toBeDefined()
    dispose()
    expect(context.promptMetrics.resolve('conformance')).toBeUndefined()
  })
})
