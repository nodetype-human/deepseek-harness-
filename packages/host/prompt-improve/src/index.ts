/**
 * Remote service that rewrites a natural-language composer draft into an
 * optimized, structured XML prompt by applying Claude prompting best
 * practices through one auxiliary LLM call.
 *
 * @module @deepseek-ai/dsh-host-prompt-improve
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-llm'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, Message } from '@deepseek-ai/dsh-llm'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
// Typert-generated ./typert and ./remote artifacts import Zod at runtime.
import type {} from 'zod'
import type { PromptImproveRequest, PromptImproveResult } from './types.ts'

export type * from './types.ts'

/** Maximum accepted draft length in characters. */
const MAX_DRAFT_CHARS = 32000
/** Output token ceiling for one rewrite. */
const MAX_OUTPUT_TOKENS = 4096

/**
 * Meta-prompt distilled from Claude prompting best practices. It instructs the
 * rewrite model on the principles to apply and the structured XML skeleton to
 * emit, and pins the reply to the XML prompt alone.
 */
const SYSTEM_PROMPT = [
  'You are an expert prompt engineer. Rewrite the raw user request into an optimized, structured XML prompt by applying Claude prompting best practices.',
  '',
  'Apply these principles:',
  '1. Be clear and direct: make the task, desired output, format, and constraints explicit and specific; use numbered steps when order or completeness matters.',
  '2. Add context: include the motivation and background the request implies so the goal is unambiguous.',
  '3. Give a role: open with a concise expert role suited to the task.',
  '4. Structure with XML tags: wrap each kind of content in its own descriptive tag; use consistent, descriptive tag names; nest tags when content has a natural hierarchy.',
  '5. Order for long content: place long reference data near the top and the question or command at the end.',
  '6. Phrase instructions positively: state what to do rather than what to avoid.',
  '7. Specify the output format explicitly; an XML format indicator can pin the response shape.',
  '8. For multi-step or agentic tasks: use explicit action language, direct parallel execution of independent tool calls, and ask for incremental progress and state tracking where relevant.',
  '9. For complex reasoning, invite the model to think step by step before answering.',
  "10. Preserve the user's intent, specifics, and language. Make reasonable implicit defaults explicit; never invent requirements that change the meaning.",
  '',
  'Produce one structured XML prompt using this skeleton, omitting any section that has no content, and adding task-specific tags where helpful:',
  '<role>the expert role for this task</role>',
  '<context>background and motivation</context>',
  '<task>one clear task statement</task>',
  '<instructions>ordered, specific steps or directives</instructions>',
  '<constraints>hard limits and rules</constraints>',
  '<output_format>exact expected output shape</output_format>',
  '<examples>only when examples genuinely help</examples>',
  '',
  'Reply rules:',
  '- Output ONLY the XML prompt: no preamble, no explanation, no markdown code fences.',
  '- Keep the same language as the original request.',
  '- Never answer the request itself; only rewrite it.',
].join('\n')

/** Strip a single wrapping markdown code fence if the model added one despite instructions. */
function stripFence(text: string): string {
  const inner = /^```[a-zA-Z0-9]*[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/.exec(text)?.[1]
  return inner === undefined ? text : inner.trim()
}

/** Remote-only service exposing one auxiliary prompt rewrite over the default model. */
export class PromptImproveGateway extends TypertRemoteService {
  static inject = ['llm', 'agentDefaultModel']

  constructor(ctx: Context) {
    super(ctx, 'promptImprove')
  }

  /**
   * Rewrite one draft into a structured XML prompt using the default model
   * selection. The call is a single auxiliary `ctx.llm.stream()`; failures and
   * empty output settle as a business failure branch rather than throwing.
   * @param request - the draft to rewrite.
   * @returns the improved prompt, or a failure carrying the reason.
   */
  @Remote('improve')
  async improve(request: PromptImproveRequest): Promise<PromptImproveResult> {
    const text = request.text
    if (text.trim() === '') return { ok: false, error: 'The draft is empty — type a request first.' }
    if (text.length > MAX_DRAFT_CHARS) {
      return { ok: false, error: `The draft is too long (maximum ${MAX_DRAFT_CHARS} characters).` }
    }
    const selection = this.ctx.agentDefaultModel.currentSelection()
    const userContent
      = 'Rewrite the following raw request into an optimized structured XML prompt.\n\n<raw_request>\n'
        + `${text}\n</raw_request>`
    const messages: Message[] = [createUserMessage({
      content: [{ type: 'text', text: userContent }],
      source: { kind: 'plugin', plugin: 'dsh-host-prompt-improve' },
    })]
    const options: GenerateOptions = {
      provider: selection.provider,
      model: selection.model,
      messages,
      system: SYSTEM_PROMPT,
      temperature: 0.2,
      maxTokens: MAX_OUTPUT_TOKENS,
    }

    let improved = ''
    let finish = 'stop'
    let failure: string | undefined
    try {
      for await (const chunk of this.ctx.llm.stream(options)) {
        if (chunk.type === 'text-delta') improved += chunk.text
        else if (chunk.type === 'finish') {
          finish = typeof chunk.reason.kind === 'string' ? chunk.reason.kind : 'stop'
          if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
            failure = typeof chunk.reason.failure.message === 'string'
              ? chunk.reason.failure.message
              : 'the model call failed'
          }
        }
      }
    } catch (error: unknown) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    if (failure !== undefined) return { ok: false, error: failure }
    if (finish === 'max-tokens') {
      return { ok: false, error: 'The improved prompt exceeded the output limit; try a shorter draft.' }
    }
    const result = stripFence(improved.trim())
    if (result === '') return { ok: false, error: 'The model returned no text.' }
    return { ok: true, improved: result, provider: selection.provider, model: selection.model }
  }
}

export default PromptImproveGateway
