import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import PromptCatalog from '@deepseek-ai/dsh-prompt-catalog'
import { SignatureId, textField } from '@deepseek-ai/dsh-prompt-signature'
import type { PromptDef } from '@deepseek-ai/dsh-prompt-signature'
import { TaskId, taskIdOf } from '@deepseek-ai/dsh-prompt-example'
import PromptSelection, {
  SignatureEvidence,
  resolveSelectionConfig,
  selectVariant,
  DEFAULT_SELECTION,
} from '@deepseek-ai/dsh-prompt-selection'
import type { EvidenceSample } from '@deepseek-ai/dsh-prompt-selection'

const OBJECTIVE = textField('objective', 'the task to accomplish')
const ANSWER = textField('answer', 'a summary of what was done')

function def(name: string, version: string, parentVersion?: string): PromptDef {
  return {
    name: SignatureId(name),
    version,
    ...(parentVersion === undefined ? {} : { parentVersion }),
    inputFields: [OBJECTIVE],
    outputFields: [ANSWER],
    text: `${name} v${version}`,
  }
}

function sample(version: string, taskId: string, score: number): EvidenceSample {
  return { signature: SignatureId('agent.planner'), version, taskId: TaskId(taskId), score }
}

/** Folded task ids: 1, 2, 3 mod 4 are never held out under the default divisor. */
const FOLDED = ['00000001', '00000002', '00000003'] as const
/** Held-out task id: 4 mod 4 is held out under the default divisor. */
const HELD = '00000004'

async function mountSelection(config: Record<string, unknown> = {}): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(PromptCatalog)
  ctx.promptCatalog.register({ ...def('agent.planner', '1'), text: 'baseline' })
  ctx.promptCatalog.register({ ...def('agent.planner', '2', '1'), text: 'challenger' })
  await ctx.plugin(PromptSelection, config)
  return ctx
}

describe('resolveSelectionConfig', () => {
  it('applies the carried defaults', () => {
    expect(resolveSelectionConfig({})).toEqual(DEFAULT_SELECTION)
  })

  it('applies validated overrides', () => {
    expect(resolveSelectionConfig({ minSamples: 5, explorationC: 0.5, selectionMargin: 0.1, minPairs: 4, heldOutDivisor: 3 }))
      .toEqual({ minSamples: 5, explorationC: 0.5, selectionMargin: 0.1, minPairs: 4, heldOutDivisor: 3 })
  })

  it('rejects unknown keys and malformed values', () => {
    expect(() => resolveSelectionConfig({ bonus: 1 } as never)).toThrow('unknown config key')
    expect(() => resolveSelectionConfig({ minSamples: 0 })).toThrow('minSamples')
    expect(() => resolveSelectionConfig({ minSamples: 1.5 })).toThrow('minSamples')
    expect(() => resolveSelectionConfig({ minPairs: 0 })).toThrow('minPairs')
    expect(() => resolveSelectionConfig({ heldOutDivisor: 1 })).toThrow('heldOutDivisor')
    expect(() => resolveSelectionConfig({ explorationC: 0 })).toThrow('explorationC')
    expect(() => resolveSelectionConfig({ selectionMargin: 0 })).toThrow('selectionMargin')
    expect(() => resolveSelectionConfig({ selectionMargin: 1 })).toThrow('selectionMargin')
    expect(() => resolveSelectionConfig(null as never)).toThrow('configuration is required')
  })
})

describe('SignatureEvidence', () => {
  it('assigns the held-out slice deterministically from the task identity', () => {
    const store = new SignatureEvidence(4)
    expect(store.heldOut(TaskId(HELD))).toBe(true)
    expect(store.heldOut(TaskId('00000008'))).toBe(true)
    for (const id of FOLDED) expect(store.heldOut(TaskId(id))).toBe(false)
    const derived = new SignatureEvidence(4)
    expect(derived.heldOut(taskIdOf({ objective: 'one task' })))
      .toBe(new SignatureEvidence(4).heldOut(taskIdOf({ objective: 'one task' })))
  })

  it('folds only non-held-out samples into the prior', () => {
    const store = new SignatureEvidence(4)
    expect(store.summary('2')).toEqual({ version: '2', count: 0, heldOutCount: 0 })
    store.record(sample('2', FOLDED[0], 1))
    store.record(sample('2', FOLDED[1], 0.5))
    store.record(sample('2', HELD, 0))
    expect(store.summary('2')).toEqual({ version: '2', count: 2, heldOutCount: 1, prior: 0.75 })
    expect(store.versions()).toEqual(['2'])
  })

  it('pairs matched tasks and splits them by held-out assignment', () => {
    const store = new SignatureEvidence(4)
    store.record(sample('1', FOLDED[0], 0.4))
    store.record(sample('1', FOLDED[1], 0.5))
    store.record(sample('1', HELD, 0.2))
    store.record(sample('2', FOLDED[0], 0.9))
    store.record(sample('2', HELD, 1))
    store.record(sample('2', '00000005', 1))
    expect(store.pairs('2', '1')).toEqual({ folded: [0.5], heldOut: [0.8] })
    expect(store.pairs('2', 'missing')).toEqual({ folded: [], heldOut: [] })
    expect(store.pairs('missing', '1')).toEqual({ folded: [], heldOut: [] })
  })
})

describe('selectVariant', () => {
  const spec = DEFAULT_SELECTION
  const baseline = def('agent.planner', '1')
  const challenger = def('agent.planner', '2', '1')

  function evidenceOf(...samples: EvidenceSample[]): SignatureEvidence {
    const store = new SignatureEvidence(spec.heldOutDivisor)
    for (const item of samples) store.record(item)
    return store
  }

  it('rejects an empty variant set and serves the baseline alone', () => {
    expect(() => selectVariant([], evidenceOf(), spec)).toThrow('at least one variant')
    expect(selectVariant([baseline], evidenceOf(), spec)).toEqual({ def: baseline, reason: 'baseline' })
  })

  it('never serves an unproven non-baseline', () => {
    const evidence = evidenceOf(sample('2', FOLDED[0], 1), sample('2', FOLDED[1], 1))
    expect(selectVariant([baseline, challenger], evidence, spec)).toEqual({ def: baseline, reason: 'baseline' })
  })

  it('serves a matured challenger that clears the margin', () => {
    // Disjoint tasks keep the paired-duel rule out of the margin test.
    const evidence = evidenceOf(
      sample('1', '00000005', 0.5), sample('1', '00000006', 0.5), sample('1', '00000007', 0.5),
      sample('2', FOLDED[0], 0.6), sample('2', FOLDED[1], 0.6), sample('2', FOLDED[2], 0.6),
    )
    expect(selectVariant([baseline, challenger], evidence, spec)).toEqual({ def: challenger, reason: 'exploit' })
  })

  it('keeps the baseline when the matured challenger misses the margin', () => {
    // The challenger leads nothing: its prior sits below the baseline prior,
    // within the margin, so only re-exploration can serve it.
    const evidence = evidenceOf(
      sample('1', '00000005', 0.6), sample('1', '00000006', 0.6), sample('1', '00000007', 0.6),
      sample('2', FOLDED[0], 0.58), sample('2', FOLDED[1], 0.58), sample('2', FOLDED[2], 0.58),
    )
    // A negligible exploration weight isolates the margin rule.
    const noExplore = { ...spec, explorationC: 0.0001 }
    expect(selectVariant([baseline, challenger], evidence, noExplore)).toEqual({ def: baseline, reason: 'baseline' })
    // Under the default policy the same challenger's optimistic bound clears
    // the leader's prior, so it is re-explored rather than promoted.
    expect(selectVariant([baseline, challenger], evidence, spec)).toEqual({ def: challenger, reason: 're-explore' })
  })

  it('measures the margin against the baseline prior', () => {
    const noExplore = { ...spec, explorationC: 0.0001 }
    const below = evidenceOf(
      sample('1', '00000005', 0.5),
      sample('2', FOLDED[0], 0.04), sample('2', FOLDED[1], 0.04), sample('2', FOLDED[2], 0.04),
    )
    expect(selectVariant([baseline, challenger], below, noExplore)).toEqual({ def: baseline, reason: 'baseline' })
    const above = evidenceOf(
      sample('1', '00000005', 0.5),
      sample('2', FOLDED[0], 0.56), sample('2', FOLDED[1], 0.56), sample('2', FOLDED[2], 0.56),
    )
    expect(selectVariant([baseline, challenger], above, noExplore)).toEqual({ def: challenger, reason: 'exploit' })
  })

  it('serves a challenger that wins matched-task duels below the prior margin', () => {
    // Three folded duels each +0.2, then two low samples pull the challenger
    // prior (0.36) below the baseline prior plus margin (0.45): only the
    // paired verdict can promote it.
    const evidence = evidenceOf(
      sample('1', FOLDED[0], 0.4), sample('1', FOLDED[1], 0.4), sample('1', FOLDED[2], 0.4),
      sample('2', FOLDED[0], 0.6), sample('2', FOLDED[1], 0.6), sample('2', FOLDED[2], 0.6),
      sample('2', '00000005', 0), sample('2', '00000006', 0),
    )
    expect(evidence.summary('2').prior).toBeCloseTo(0.36)
    expect(selectVariant([baseline, challenger], evidence, spec)).toEqual({ def: challenger, reason: 'duel' })
  })

  it('re-explores a lagging matured variant whose optimistic bound clears the leader', () => {
    const evidence = evidenceOf(
      sample('2', FOLDED[0], 0.9), sample('2', FOLDED[1], 0.9), sample('2', FOLDED[2], 0.9),
      sample('3', FOLDED[0], 0.85), sample('3', FOLDED[1], 0.85), sample('3', FOLDED[2], 0.85),
    )
    const third = def('agent.planner', '3', '2')
    expect(selectVariant([baseline, challenger, third], evidence, spec))
      .toEqual({ def: third, reason: 're-explore' })
  })

  it('skips re-exploration without folded evidence to compare', () => {
    const evidence = evidenceOf(sample('1', FOLDED[0], 0.5))
    expect(selectVariant([baseline, challenger], evidence, spec)).toEqual({ def: baseline, reason: 'baseline' })
  })
})

describe('PromptSelection', () => {
  let context: Context | undefined

  afterEach(async () => {
    await context?.fiber.dispose()
    context = undefined
  })

  it('folds recorded samples and reports the held-out assignment', async () => {
    context = await mountSelection()
    expect(context.promptSelection.record(sample('2', FOLDED[0], 1))).toEqual({ heldOut: false })
    expect(context.promptSelection.record(sample('2', HELD, 1))).toEqual({ heldOut: true })
    expect(context.promptSelection.evidenceFor('agent.planner'))
      .toEqual([{ version: '2', count: 1, heldOutCount: 1, prior: 1 }])
    expect(context.promptSelection.evidenceFor('unknown.signature')).toBeUndefined()
  })

  it('rejects malformed samples at fold time', async () => {
    const ctx = await mountSelection()
    context = ctx
    expect(() => ctx.promptSelection.record(sample('9', FOLDED[0], 1)))
      .toThrow('catalogue has no variant "agent.planner" v9')
    expect(() => ctx.promptSelection.record(sample('2', FOLDED[0], 1.5))).toThrow('[0, 1]')
    expect(() => ctx.promptSelection.record(sample('2', FOLDED[0], Number.NaN))).toThrow('[0, 1]')
    expect(() => ctx.promptSelection.record(sample('2', '  ', 1))).toThrow('non-empty')
  })

  it('fails closed for an uncatalogued signature', async () => {
    context = await mountSelection()
    expect(context.promptSelection.select('unknown.signature')).toBeUndefined()
  })

  it('serves the baseline until evidence promotes the challenger', async () => {
    context = await mountSelection()
    expect(context.promptSelection.select('agent.planner')?.served.version).toBe('1')
    for (const id of FOLDED) context.promptSelection.record(sample('2', id, 1))
    const decision = context.promptSelection.select('agent.planner')
    expect(decision?.served.version).toBe('2')
    expect(decision?.baseline.version).toBe('1')
    expect(decision?.reason).toBe('exploit')
  })

  it('records a flip event once per served-variant change per session', async () => {
    context = await mountSelection()
    const appends: Array<{ type: string; data: unknown }> = []
    const session = {
      id: SessionId('sess-1'),
      append: (type: string, data: unknown): SessionEvent<never> => {
        appends.push({ type, data })
        return {} as SessionEvent<never>
      },
    } as unknown as Session

    context.promptSelection.select('agent.planner', session)
    expect(appends).toEqual([])
    for (const id of FOLDED) context.promptSelection.record(sample('2', id, 1))
    context.promptSelection.select('agent.planner', session)
    expect(appends).toEqual([
      { type: 'prompt-selection/flip', data: { signature: 'agent.planner', from: '1', to: '2' } },
    ])
    context.promptSelection.select('agent.planner', session)
    expect(appends).toHaveLength(1)
  })
})

describe('prompt-selection Loader composition', () => {
  let root: string | undefined
  let context: Context | undefined

  afterEach(async () => {
    await context?.fiber.dispose()
    context = undefined
    if (root !== undefined) await rm(root, { recursive: true, force: true })
    root = undefined
  })

  it('mounts the selection service through a real cordis.yml', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-prompt-selection-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      '- name: \'@deepseek-ai/dsh-prompt-catalog\'',
      '- name: \'@deepseek-ai/dsh-prompt-selection\'',
      '',
    ].join('\n'))

    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const selectionPlugin = await import('@deepseek-ai/dsh-prompt-selection')
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-prompt-catalog', PromptCatalog],
      ['@deepseek-ai/dsh-prompt-selection', selectionPlugin],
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

    expect(context.promptSelection.spec).toEqual(DEFAULT_SELECTION)
    expect(context.promptSelection.select('unknown.signature')).toBeUndefined()
  })
})
