import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt, { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import PromptCatalog from '@deepseek-ai/dsh-prompt-catalog'
import * as CatalogSection from '@deepseek-ai/dsh-prompt-catalog-section'
import { SignatureId, textField } from '@deepseek-ai/dsh-prompt-signature'

async function boot(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt, { includeHarnessIdentity: false })
  await ctx.plugin(PromptCatalog)
  return ctx
}

function registerGreeting(ctx: Context): void {
  ctx.promptCatalog.register({
    name: SignatureId('greet'),
    version: '1',
    inputFields: [textField('objective')],
    outputFields: [textField('answer')],
    text: 'GREETING PROMPT TEXT',
  })
}

describe('catalog-section direct application', () => {
  it('defaults the section name, order, and completeness', async () => {
    const ctx = await boot()
    registerGreeting(ctx)
    CatalogSection.apply(ctx, { signature: 'greet' })
    const assembly = await ctx.systemPrompt.assemble()
    expect(renderPrompt(assembly)).toContain('GREETING PROMPT TEXT')
    expect(assembly.sections.some(section => section.name === 'catalog:greet')).toBe(true)
    await ctx.fiber.dispose()
  })

  it('rejects an empty signature at load', async () => {
    const ctx = await boot()
    expect(() => { CatalogSection.apply(ctx, { signature: '   ' }) }).toThrow('non-empty string')
    await ctx.fiber.dispose()
  })

  it('fails assembly naming the missing variant when a version was requested', async () => {
    const ctx = await boot()
    CatalogSection.apply(ctx, { signature: 'greet', version: '9' })
    await expect(ctx.systemPrompt.assemble()).rejects.toThrow('no prompt for "greet v9"')
    await ctx.fiber.dispose()
  })
})
