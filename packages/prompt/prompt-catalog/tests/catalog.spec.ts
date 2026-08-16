import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import PromptCatalog from '@deepseek-ai/dsh-prompt-catalog'
import { SignatureId, textField } from '@deepseek-ai/dsh-prompt-signature'
import type { PromptDef, PromptFamily } from '@deepseek-ai/dsh-prompt-signature'

const OBJECTIVE = textField('objective', 'the task to accomplish')
const ANSWER = textField('answer', 'a summary of what was done')

function def(name: string, version: string, text: string, parentVersion?: string): PromptDef {
  return {
    name: SignatureId(name),
    version,
    ...(parentVersion === undefined ? {} : { parentVersion }),
    inputFields: [OBJECTIVE],
    outputFields: [ANSWER],
    text,
  }
}

const FAMILY: PromptFamily = {
  name: 'agent',
  prompts: [
    def('agent.default', '1', 'baseline text'),
    def('agent.tools', '1', 'tools v1'),
    def('agent.tools', '2', 'tools v2', '1'),
  ],
}

describe('PromptCatalog', () => {
  it('registers a family and resolves lookups in registration order', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptCatalog)
    ctx.promptCatalog.registerFamily(FAMILY)

    expect(ctx.promptCatalog.catalog().map(d => `${d.name}@${d.version}`)).toEqual([
      'agent.default@1',
      'agent.tools@1',
      'agent.tools@2',
    ])
    expect(ctx.promptCatalog.families().map(f => f.name)).toEqual(['agent'])
    expect(ctx.promptCatalog.byName('agent.tools')?.version).toBe('1')
    expect(ctx.promptCatalog.variants('agent.tools')).toHaveLength(2)
    expect(ctx.promptCatalog.variant('agent.tools', '2')?.text).toBe('tools v2')
    expect(ctx.promptCatalog.resolve('agent.tools')?.version).toBe('2')
    expect(ctx.promptCatalog.resolve('agent.tools', '1')?.version).toBe('1')
    expect(ctx.promptCatalog.resolve('unknown')).toBeUndefined()
  })

  it('walks the parentVersion chain up to the baseline', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptCatalog)
    ctx.promptCatalog.registerFamily(FAMILY)

    const chain = ctx.promptCatalog.ancestry('agent.tools', '2').map(d => d.version)
    expect(chain).toEqual(['2', '1'])
    expect(ctx.promptCatalog.ancestry('agent.default', '1')).toHaveLength(1)
    expect(ctx.promptCatalog.ancestry('agent.tools', '9')).toEqual([])
  })

  it('registers standalone defs and withdraws them with the registering fiber', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptCatalog)
    const fiber = await ctx.plugin({
      name: 'test-registrant',
      inject: ['promptCatalog'],
      apply(pluginCtx: Context) {
        pluginCtx.promptCatalog.register(def('standalone.prompt', '1', 'standalone'))
      },
    })

    expect(ctx.promptCatalog.byName('standalone.prompt')).toBeDefined()
    expect(ctx.promptCatalog.families()).toEqual([])
    await fiber.dispose()
    expect(ctx.promptCatalog.byName('standalone.prompt')).toBeUndefined()
  })

  it('emits prompt-catalog/change on registration and disposal', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptCatalog)
    let changes = 0
    ctx.on('prompt-catalog/change', () => { changes++ })

    const dispose = ctx.promptCatalog.register(def('changing.prompt', '1', 'text'))
    expect(changes).toBe(1)
    dispose()
    expect(changes).toBe(2)
  })

  it('rejects duplicate variants, duplicate families, and malformed defs', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptCatalog)
    ctx.promptCatalog.registerFamily(FAMILY)

    expect(() => ctx.promptCatalog.register(def('agent.default', '1', 'dup')))
      .toThrow('already registered')
    expect(() => ctx.promptCatalog.registerFamily(FAMILY))
      .toThrow('family "agent" is already registered')
    expect(() => ctx.promptCatalog.register({ ...def('bad.version', '', 'text') }))
      .toThrow('non-empty version')
    expect(() => ctx.promptCatalog.register({ ...def('bad.text', '1', '   ') }))
      .toThrow('non-empty text')
    expect(() => ctx.promptCatalog.register({ ...def('bad.fields', '1', 'text'), inputFields: [] }))
      .toThrow('at least one input and one output field')
    expect(() => ctx.promptCatalog.registerFamily({ name: '  ', prompts: [] }))
      .toThrow('family name')
  })

  it('registers nothing when one family member is malformed', async () => {
    const ctx = new Context()
    await ctx.plugin(PromptCatalog)
    expect(() => ctx.promptCatalog.registerFamily({
      name: 'broken',
      prompts: [def('broken.ok', '1', 'fine'), { ...def('broken.bad', '', 'no version') }],
    })).toThrow('non-empty version')
    expect(ctx.promptCatalog.byName('broken.ok')).toBeUndefined()
  })
})
