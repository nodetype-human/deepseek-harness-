import { describe, expect, it } from 'vitest'
import { SignatureId, signatureField, textField } from '@deepseek-ai/dsh-prompt-signature'
import type { PromptSignature } from '@deepseek-ai/dsh-prompt-signature'
import {
  ExampleId,
  TaskId,
  checkCanonicalInputs,
  dataset,
  example,
  taskIdOf,
} from '@deepseek-ai/dsh-prompt-example'

const SIGNATURE: PromptSignature = {
  id: SignatureId('agent.planner'),
  name: 'agent.planner',
  version: '1',
  inputFields: [textField('objective', 'the task to accomplish'), signatureField('context', 'optional background', false, 'text')],
  outputFields: [textField('answer', 'a summary of what was done')],
}

describe('brands', () => {
  it('brands non-empty identities and rejects blank ones', () => {
    expect(ExampleId('agent.planner@00000000')).toBe('agent.planner@00000000')
    expect(TaskId('00000000')).toBe('00000000')
    expect(() => ExampleId('')).toThrow('non-empty')
    expect(() => ExampleId('   ')).toThrow('non-empty')
    expect(() => TaskId('')).toThrow('non-empty')
    expect(() => TaskId(' ')).toThrow('non-empty')
  })
})

describe('taskIdOf', () => {
  it('is deterministic and insensitive to field order', () => {
    const forward = taskIdOf({ objective: 'build a page', context: 'fresh workspace' })
    const backward = taskIdOf({ context: 'fresh workspace', objective: 'build a page' })
    expect(forward).toBe(backward)
    expect(forward).toMatch(/^[0-9a-f]{8}$/)
  })

  it('changes when any value changes', () => {
    const base = taskIdOf({ objective: 'build a page' })
    expect(taskIdOf({ objective: 'build a page ' })).not.toBe(base)
    expect(taskIdOf({ objective: 'build a site' })).not.toBe(base)
    expect(taskIdOf({})).not.toBe(base)
  })
})

describe('example', () => {
  it('derives identity from signature and task, defaulting the source', () => {
    const sample = example({ signature: SignatureId('agent.planner'), inputs: { objective: 'build a page' } })
    expect(sample.id).toBe(`agent.planner@${sample.taskId}`)
    expect(sample.source).toBe('authored')
    expect(sample.expectedOutputs).toBeUndefined()
  })

  it('copies expected outputs and an explicit source', () => {
    const sample = example({
      signature: SignatureId('agent.planner'),
      inputs: { objective: 'build a page' },
      expectedOutputs: { answer: 'created index.html' },
      source: 'observed',
    })
    expect(sample.expectedOutputs).toEqual({ answer: 'created index.html' })
    expect(sample.source).toBe('observed')
  })
})

describe('checkCanonicalInputs', () => {
  const sample = example({ signature: SignatureId('agent.planner'), inputs: { objective: 'build a page' } })

  it('passes when every required input is covered and optional inputs may be absent', () => {
    expect(checkCanonicalInputs(sample, SIGNATURE)).toEqual({ ok: true })
  })

  it('rejects a sample missing a required input', () => {
    const bare = example({ signature: SignatureId('agent.planner'), inputs: { context: 'background only' } })
    expect(checkCanonicalInputs(bare, SIGNATURE)).toEqual({ ok: false, missing: ['objective'] })
  })

  it('rejects blank values as missing', () => {
    const blank = example({ signature: SignatureId('agent.planner'), inputs: { objective: '   ' } })
    expect(checkCanonicalInputs(blank, SIGNATURE).ok).toBe(false)
  })
})

describe('dataset', () => {
  const trainSample = example({ signature: SignatureId('agent.planner'), inputs: { objective: 'task one' } })
  const devSample = example({ signature: SignatureId('agent.planner'), inputs: { objective: 'task two' } })

  it('builds named disjoint splits', () => {
    const set = dataset('planner-eval', [trainSample], [devSample])
    expect(set.name).toBe('planner-eval')
    expect(set.train).toEqual([trainSample])
    expect(set.dev).toEqual([devSample])
    expect(dataset('planner-eval', [trainSample]).dev).toEqual([])
  })

  it('rejects a blank name', () => {
    expect(() => dataset('  ', [])).toThrow('non-empty')
  })

  it('rejects duplicate identities within one split', () => {
    expect(() => dataset('planner-eval', [trainSample, trainSample])).toThrow('duplicate example')
    expect(() => dataset('planner-eval', [], [devSample, devSample])).toThrow('duplicate example')
  })

  it('rejects an example present in both splits', () => {
    expect(() => dataset('planner-eval', [trainSample], [trainSample])).toThrow('appears in both splits')
  })
})
