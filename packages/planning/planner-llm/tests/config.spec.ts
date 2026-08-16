import { describe, expect, it } from 'vitest'
import { DEFAULT_PLANNER_SIGNATURE, resolvePlannerLlmConfig } from '@deepseek-ai/dsh-planner-llm'

const VALID = { provider: 'planner-route', model: 'planner-model' } as const

describe('resolvePlannerLlmConfig', () => {
  it('applies library defaults for omitted optional fields', () => {
    const resolved = resolvePlannerLlmConfig({ ...VALID })
    expect(resolved).toEqual({
      provider: 'planner-route',
      model: 'planner-model',
      timeoutMs: 60000,
      maxOutputTokens: 4096,
      signature: DEFAULT_PLANNER_SIGNATURE,
    })
    expect(Object.isFrozen(resolved)).toBe(true)
  })

  it('carries explicit optional fields through', () => {
    const resolved = resolvePlannerLlmConfig({
      ...VALID,
      timeoutMs: 1234,
      maxOutputTokens: 512,
      signature: 'agent.planner',
      version: '2',
      reasoningEffort: 'high',
    })
    expect(resolved.timeoutMs).toBe(1234)
    expect(resolved.maxOutputTokens).toBe(512)
    expect(resolved.version).toBe('2')
    expect(resolved.reasoningEffort).toBe('high')
  })

  it('rejects a missing or non-object configuration', () => {
    expect(() => resolvePlannerLlmConfig(undefined as never)).toThrow('configuration is required')
    expect(() => resolvePlannerLlmConfig(null as never)).toThrow('configuration is required')
  })

  it('rejects unknown config keys', () => {
    expect(() => resolvePlannerLlmConfig({ ...VALID, bogus: 1 } as never)).toThrow('unknown config key "bogus"')
  })

  it('rejects an empty provider or model', () => {
    expect(() => resolvePlannerLlmConfig({ ...VALID, provider: '' })).toThrow('provider must be a non-empty string')
    expect(() => resolvePlannerLlmConfig({ ...VALID, model: '' })).toThrow('model must be a non-empty string')
  })

  it('rejects non-positive or oversized limits', () => {
    expect(() => resolvePlannerLlmConfig({ ...VALID, timeoutMs: 0 })).toThrow('timeoutMs must be a positive integer')
    expect(() => resolvePlannerLlmConfig({ ...VALID, timeoutMs: 1.5 })).toThrow('timeoutMs must be a positive integer')
    expect(() => resolvePlannerLlmConfig({ ...VALID, maxOutputTokens: 0 })).toThrow('maxOutputTokens must be a positive integer')
    expect(() => resolvePlannerLlmConfig({ ...VALID, timeoutMs: Number.MAX_SAFE_INTEGER }))
      .toThrow(/timeoutMs must not exceed/)
  })
})
