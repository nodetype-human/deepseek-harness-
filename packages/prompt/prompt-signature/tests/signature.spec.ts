import { describe, expect, it } from 'vitest'
import {
  SignatureId,
  checkConformance,
  checkConformanceFields,
  listField,
  signatureField,
  signatureOf,
  textField,
} from '@deepseek-ai/dsh-prompt-signature'
import type { PromptDef, PromptSignature } from '@deepseek-ai/dsh-prompt-signature'

const OBJECTIVE = textField('objective', 'the task to accomplish')
const ANSWER = textField('answer', 'a summary of what was done')
const CRITERIA = listField('criteria', 'per-unit completion criteria')

function plannerDef(): PromptDef {
  return {
    name: SignatureId('agent.planner'),
    version: '1',
    inputFields: [OBJECTIVE],
    outputFields: [ANSWER, CRITERIA],
    text: 'You are a PLANNER.',
  }
}

describe('signature identities and fields', () => {
  it('brands a non-empty signature id and rejects empty ones', () => {
    expect(SignatureId('agent.planner')).toBe('agent.planner')
    expect(() => SignatureId('')).toThrow('non-empty')
    expect(() => SignatureId('   ')).toThrow('non-empty')
  })

  it('builds typed fields and rejects empty field names', () => {
    expect(signatureField('plan', 'a JSON plan', true, 'json')).toEqual({
      name: 'plan',
      description: 'a JSON plan',
      required: true,
      fieldType: 'json',
    })
    expect(textField('answer')).toEqual({ name: 'answer', description: '', required: true, fieldType: 'text' })
    expect(listField('criteria').fieldType).toBe('list')
    expect(() => signatureField(' ', 'd', true, 'text')).toThrow('non-empty')
  })

  it('lifts a prompt definition into its signature', () => {
    const signature = signatureOf(plannerDef())
    expect(signature.id).toBe('agent.planner')
    expect(signature.name).toBe('agent.planner')
    expect(signature.version).toBe('1')
    expect(signature.inputFields).toHaveLength(1)
    expect(signature.outputFields).toHaveLength(2)
  })
})

describe('free-text conformance', () => {
  const signature = signatureOf(plannerDef())

  it('passes non-empty text when every required output is text-typed', () => {
    const textOnly: PromptSignature = { ...signature, outputFields: [ANSWER] }
    expect(checkConformance(textOnly, 'done.')).toBe('pass')
  })

  it('fails an empty output when a required output was expected', () => {
    expect(checkConformance(signature, '   ')).toBe('fail')
  })

  it('warns when a required structured output cannot be confirmed from free text', () => {
    expect(checkConformance(signature, 'anything')).toBe('warning')
  })

  it('is not applicable when the signature declares no outputs', () => {
    const noOutputs: PromptSignature = { ...signature, outputFields: [] }
    expect(checkConformance(noOutputs, '')).toBe('not-applicable')
  })
})

describe('structural field conformance', () => {
  const signature: PromptSignature = {
    id: SignatureId('s'),
    name: 's',
    version: '1',
    inputFields: [OBJECTIVE],
    outputFields: [ANSWER, { ...CRITERIA, required: false }],
  }

  it('passes an exact cover of the required fields', () => {
    expect(checkConformanceFields(signature, ['answer'])).toBe('pass')
  })

  it('passes when a known optional field also appears', () => {
    expect(checkConformanceFields(signature, ['answer', 'criteria'])).toBe('pass')
  })

  it('fails a missing required field', () => {
    expect(checkConformanceFields(signature, ['criteria'])).toBe('fail')
  })

  it('warns on an unknown extra field', () => {
    expect(checkConformanceFields(signature, ['answer', 'surprise'])).toBe('warning')
  })

  it('is not applicable without declared outputs', () => {
    expect(checkConformanceFields({ ...signature, outputFields: [] }, ['answer'])).toBe('not-applicable')
  })
})
