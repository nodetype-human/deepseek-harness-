/**
 * Loader-composed registration of the built-in prompt families.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import PromptCatalog from '@deepseek-ai/dsh-prompt-catalog'
import * as builtinPlugin from '@deepseek-ai/dsh-prompt-catalog-builtin'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

describe('prompt-catalog-builtin Loader composition', () => {
  it('registers every built-in family through a real cordis.yml', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-catalog-builtin-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@deepseek-ai/dsh-prompt-catalog'",
      "- name: '@deepseek-ai/dsh-prompt-catalog-builtin'",
      '',
    ].join('\n'))

    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-prompt-catalog', PromptCatalog],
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

    expect(context.promptCatalog.families().map(family => family.name)).toEqual([
      'agent',
      'critic',
      'meta',
      'experience',
      'query',
    ])
    expect(context.promptCatalog.byName('agent.planner')).toBeDefined()
  })
})
