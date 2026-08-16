/**
 * Loader-composed registration of a catalogue-resolved prompt section.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import SystemPrompt, { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import PromptCatalog from '@deepseek-ai/dsh-prompt-catalog'
import * as sectionPlugin from '@deepseek-ai/dsh-prompt-catalog-section'
import * as builtinPlugin from '@deepseek-ai/dsh-prompt-catalog-builtin'
import { BUILTIN_FAMILIES } from '@deepseek-ai/dsh-prompt-catalog-builtin'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function loadComposition(config: string): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-catalog-section-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, config)

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-prompt-catalog', PromptCatalog],
    ['@deepseek-ai/dsh-prompt-catalog-section', sectionPlugin],
    ['@deepseek-ai/dsh-prompt-catalog-builtin', builtinPlugin],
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
  return context
}

describe('prompt-catalog-section Loader composition', () => {
  it('serves the configured signature text as a prompt section', async () => {
    const ctx = await loadComposition([
      "- name: '@deepseek-ai/dsh-system-prompt'",
      '  config:',
      '    includeHarnessIdentity: false',
      "- name: '@deepseek-ai/dsh-prompt-catalog'",
      "- name: '@deepseek-ai/dsh-prompt-catalog-builtin'",
      "- name: '@deepseek-ai/dsh-prompt-catalog-section'",
      '  config:',
      '    signature: agent.default',
      '',
    ].join('\n'))
    const expected = BUILTIN_FAMILIES
      .flatMap(family => [...family.prompts])
      .find(def => def.name === 'agent.default')?.text
    expect(expected).toBeDefined()
    const assembly = await ctx.systemPrompt.assemble()
    expect(renderPrompt(assembly)).toContain(expected as string)
    expect(assembly.sections.some(section => section.name === 'catalog:agent.default')).toBe(true)
  })

  it('fails assembly for an unknown signature', async () => {
    const ctx = await loadComposition([
      "- name: '@deepseek-ai/dsh-system-prompt'",
      '  config:',
      '    includeHarnessIdentity: false',
      "- name: '@deepseek-ai/dsh-prompt-catalog'",
      "- name: '@deepseek-ai/dsh-prompt-catalog-section'",
      '  config:',
      '    signature: missing.prompt',
      '',
    ].join('\n'))
    await expect(ctx.systemPrompt.assemble()).rejects.toThrow('catalogue has no prompt')
  })
})
