/**
 * Loader-composed boot of the LLM planner engine over a mock adapter route.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import LlmRuntime, { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import PromptCatalog from '@deepseek-ai/dsh-prompt-catalog'
import * as builtinCatalog from '@deepseek-ai/dsh-prompt-catalog-builtin'
import LlmPlannerEngine from '@deepseek-ai/dsh-planner-llm'
import { normalizeObjective } from '@deepseek-ai/dsh-planning'

let root: string | undefined
let context: Context | undefined

class LoaderPlannerAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    yield {
      type: 'text-delta',
      index: 0,
      text: 'UNIT shell :: build the page shell :: needs=- :: writes=index.html :: criteria=index renders',
    }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

describe('planner-llm Loader composition', () => {
  it('boots the engine from a real cordis.yml and proposes through the mock route', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-planner-loader-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@deepseek-ai/dsh-llm'",
      "- name: '@deepseek-ai/dsh-prompt-catalog'",
      "- name: '@deepseek-ai/dsh-prompt-catalog-builtin'",
      "- name: '@deepseek-ai/dsh-planner-llm'",
      '  config:',
      "    provider: 'planner-route'",
      "    model: 'planner-model'",
      '    timeoutMs: 5000',
      '    maxOutputTokens: 512',
      '',
    ].join('\n'))

    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-llm', LlmRuntime],
      ['@deepseek-ai/dsh-prompt-catalog', PromptCatalog],
      ['@deepseek-ai/dsh-prompt-catalog-builtin', builtinCatalog],
      ['@deepseek-ai/dsh-planner-llm', LlmPlannerEngine],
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

    // Register the mock route the composition's provider/model pair names.
    const adapter = new LoaderPlannerAdapter()
    context.llm.registerAdapter(['planner-route'], adapter)

    const result = await context.planner.proposePlan({
      objective: normalizeObjective('build a landing page', ['renders']),
    })
    expect(result.fellBack).toBe(false)
    expect(result.plan.workGraph.units()).toHaveLength(1)
    expect(result.plan.workGraph.units()[0]?.id).toBe('shell')
    // The built-in catalogue guidance rode the request.
    const text = adapter.requests[0]?.messages[0]?.content[0]
    expect(text?.type === 'text' && text.text).toContain('PLANNER')
    expect(text?.type === 'text' && text.text).toContain('UNIT <id>')
  })
})
