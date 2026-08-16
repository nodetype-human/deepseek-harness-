/**
 * Loader-composed registration and execution of the consult_planner tool over
 * the LLM planner engine and a mock adapter route.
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
import LlmPlannerEngine from '@deepseek-ai/dsh-planner-llm'
import * as toolPlanner from '@deepseek-ai/dsh-tool-planner'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'

let root: string | undefined
let context: Context | undefined

class LoaderPlannerAdapter extends LlmAdapter {
  override async * stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    yield {
      type: 'text-delta',
      index: 0,
      text: [
        'UNIT structure :: build the page shell :: needs=- :: writes=index.html :: criteria=index renders',
        'UNIT styling :: apply design tokens :: needs=structure :: writes=styles.css :: criteria=tokens applied',
      ].join('\n'),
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

describe('tool-planner Loader composition', () => {
  it('registers consult_planner and executes it through the planner engine', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-tool-planner-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@deepseek-ai/dsh-llm'",
      "- name: '@deepseek-ai/dsh-system-prompt'",
      "- name: '@deepseek-ai/dsh-tools'",
      "- name: '@deepseek-ai/dsh-planner-llm'",
      '  config:',
      "    provider: 'planner-route'",
      "    model: 'planner-model'",
      '    timeoutMs: 5000',
      '    maxOutputTokens: 512',
      "- name: '@deepseek-ai/dsh-tool-planner'",
      '',
    ].join('\n'))

    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const { default: ToolsRegistry } = await import('@deepseek-ai/dsh-tools')
    const { default: SystemPrompt } = await import('@deepseek-ai/dsh-system-prompt')
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-llm', LlmRuntime],
      ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
      ['@deepseek-ai/dsh-tools', ToolsRegistry],
      ['@deepseek-ai/dsh-planner-llm', LlmPlannerEngine],
      ['@deepseek-ai/dsh-tool-planner', toolPlanner],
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

    context.llm.registerAdapter(['planner-route'], new LoaderPlannerAdapter())

    const definition = context.tools.get('consult_planner')
    expect(definition).toBeDefined()
    expect(definition?.description).toContain('planner agent')

    // The tool reads only exec.agent; a minimal stub exercises the non-agent path.
    const exec = { agent: undefined } as unknown as ToolRunContext
    const result = await definition?.execute({
      objective: 'build a themed landing page',
      successCriteria: ['renders', 'themed'],
    }, exec) as { plan: string; unitCount: number; fellBack: boolean }
    expect(result.unitCount).toBe(2)
    expect(result.fellBack).toBe(false)
    expect(result.plan).toContain('PLAN — 2 unit(s)')
    expect(result.plan).toContain('- structure — build the page shell')
    expect(result.plan).toContain('[writes: index.html]')
    expect(result.plan).toContain('[needs: structure]')
    expect(result.plan).toContain('criteria: index renders')
  })
})
