import { describe, expect, it } from 'vitest'
import { checkConformanceFields, signatureOf } from '@deepseek-ai/dsh-prompt-signature'
import { BUILTIN_FAMILIES } from '@deepseek-ai/dsh-prompt-catalog-builtin'

const catalog = BUILTIN_FAMILIES.flatMap(family => [...family.prompts])

function byName(name: string): typeof catalog[number] {
  const def = catalog.find(candidate => candidate.name === name)
  if (def === undefined) throw new Error(`missing catalogue prompt ${name}`)
  return def
}

function variants(name: string): typeof catalog {
  return catalog.filter(candidate => candidate.name === name)
}

describe('the built-in catalogue', () => {
  it('links each prompt to a well-formed typed signature', () => {
    expect(catalog.length).toBeGreaterThan(0)
    for (const def of catalog) {
      const signature = signatureOf(def)
      expect(signature.id).toBe(def.name)
      expect(signature.inputFields.length, `${def.name} declares its inputs`).toBeGreaterThan(0)
      expect(signature.outputFields.length, `${def.name} declares its outputs`).toBeGreaterThan(0)
      expect(def.text.trim().length, `${def.name} has prompt text`).toBeGreaterThan(0)
      for (const field of [...signature.inputFields, ...signature.outputFields]) {
        expect(field.name.length, `${def.name} has a named field`).toBeGreaterThan(0)
      }
    }
  })

  it('carries four agent.real_tools variants in one parent chain', () => {
    expect(variants('agent.real_tools')).toHaveLength(4)
    expect(byName('agent.real_tools').parentVersion).toBeUndefined()
    expect(variants('agent.real_tools')[3]?.parentVersion).toBe('3')
  })

  it('isolates exactly one change in the batching variant', () => {
    const [v3, v4] = variants('agent.real_tools').slice(2)
    if (v3 === undefined || v4 === undefined) throw new Error('missing real_tools v3/v4')
    expect(v4.text).toContain('<batching>')
    expect(v3.text).not.toContain('<batching>')
    const start = v4.text.indexOf('<batching>')
    const end = v4.text.indexOf('</batching>') + '</batching>\n'.length
    expect(v4.text.slice(0, start) + v4.text.slice(end)).toBe(v3.text)
  })

  it('models per-unit planner criteria as a required list output', () => {
    const planner = byName('agent.planner')
    expect(planner.text).toContain('2 to 4')
    expect(planner.text).toContain('SEQUENTIAL phases')
    const signature = signatureOf(planner)
    const criteria = signature.outputFields.find(field => field.name === 'criteria')
    expect(criteria).toBeDefined()
    expect(criteria?.required).toBe(true)
    expect(criteria?.fieldType).toBe('list')
    // A criteria-less plan fails the signature structurally.
    expect(checkConformanceFields(signature, ['answer'])).toBe('fail')
    expect(checkConformanceFields(signature, ['answer', 'criteria'])).toBe('pass')
    expect(variants('agent.planner')).toHaveLength(2)
  })

  it('keeps the structural meta guidance distinct from incremental rewriting', () => {
    const restructure = byName('meta.restructure')
    const rewrite = byName('meta.rewrite')
    expect(restructure.text).not.toBe(rewrite.text)
    const text = restructure.text.toLowerCase()
    expect(text).toContain('structure')
    expect(text).toContain('preserve')
  })

  it('keeps the query refiner prose baseline and XML challenger', () => {
    const [v1, v2] = variants('query.refine')
    if (v1 === undefined || v2 === undefined) throw new Error('missing query.refine variants')
    expect(variants('query.refine')).toHaveLength(2)
    expect(v1.parentVersion).toBeUndefined()
    expect(v1.text).not.toContain('<task>')
    expect(v2.parentVersion).toBe('1')
    expect(v2.text).toContain('<task>')
    expect(v2.text).toContain('<constraints>')
    expect(v2.text).toContain('<output_format>')
  })

  it('registers every family in catalogue order', () => {
    expect(BUILTIN_FAMILIES.map(family => family.name)).toEqual([
      'agent',
      'critic',
      'meta',
      'experience',
      'query',
    ])
  })
})
