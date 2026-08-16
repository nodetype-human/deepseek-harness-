/**
 * Prompt Optimizer Service Definition (`ctx.promptOptimizer`): the evolution
 * seam. One auxiliary model call through the staged meta prompts mutates a
 * signature's variant into a lineage-tracked catalogue child; the contending
 * frontier is bounded, and the rewriter's own evidence folds back through the
 * selection service. Optimizer output enters service only as catalogue rows —
 * never as loadable artifacts.
 * @module @deepseek-ai/dsh-prompt-optimizer
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { createUserMessage, BlockAssembler, deepFreeze } from '@deepseek-ai/dsh-llm'
import type { FinishReason, GenerateOptions, Message } from '@deepseek-ai/dsh-llm'
import { SignatureId } from '@deepseek-ai/dsh-prompt-signature'
import type { PromptDef } from '@deepseek-ai/dsh-prompt-signature'
import { taskIdOf } from '@deepseek-ai/dsh-prompt-example'
import { deadline, MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
// Type-only: makes the catalogue service's declarations available.
import type {} from '@deepseek-ai/dsh-prompt-catalog'
// Type-only: makes the optional selection service available to `ctx.get()`.
import type {} from '@deepseek-ai/dsh-prompt-selection'
import type {
  EvolveMode,
  EvolveRequest,
  EvolveResult,
  PromptOptimizerRequestEventData,
  RewriterRewardRequest,
} from './types.ts'

export type {
  EvolveMode,
  EvolveRequest,
  EvolveResult,
  PromptOptimizerRequestEventData,
  RewriterRewardRequest,
} from './types.ts'

/** Capability-owned timeout reason code for auxiliary optimizer requests. */
export const OPTIMIZER_TIMEOUT_CODE = 'PROMPT_OPTIMIZER_TIMEOUT'

/** Default catalogue signature whose text steers incremental mutation. */
export const DEFAULT_REWRITE_SIGNATURE = 'meta.rewrite'
/** Default catalogue signature whose text steers structural mutation. */
export const DEFAULT_RESTRUCTURE_SIGNATURE = 'meta.restructure'

/**
 * Fallback mutation guidance used when the catalogue holds no rewrite
 * signature. Raises the weakest measured dimension without touching role or
 * tools.
 */
export const DEFAULT_META_REWRITE
  = 'You are a prompt optimizer improving an agent\'s system prompt. Raise its '
    + 'WEAKEST measured dimensions WITHOUT changing the agent\'s role or its '
    + 'available tools.'

/**
 * Fallback structural-mutation guidance used when the catalogue holds no
 * restructure signature. Changes the form, never the capabilities.
 */
export const DEFAULT_META_RESTRUCTURE
  = 'You are a prompt optimizer. This prompt has PLATEAUED on incremental '
    + 'edits, so try a fundamentally DIFFERENT STRUCTURE: reorganize into '
    + 'titled sections, pair each rule with its WHY, or invert prose into a '
    + 'tight checklist. PRESERVE the agent\'s role, its available tools, and '
    + 'its intent EXACTLY — change the FORM, never the capabilities.'

/** Deployment policy for the prompt optimizer. */
export interface PromptOptimizerConfig {
  /** Registered provider route for the mutation call. */
  readonly provider: string
  /** Model id for the mutation call. */
  readonly model: string
  /** End-to-end auxiliary request deadline in milliseconds. */
  readonly timeoutMs?: number
  /** Auxiliary generation output-token cap. */
  readonly maxOutputTokens?: number
  /** Catalogue signature supplying incremental mutation guidance. */
  readonly rewriteSignature?: string
  /** Catalogue signature supplying structural mutation guidance. */
  readonly restructureSignature?: string
  /** Most contending variants one signature's frontier holds at once. */
  readonly frontierCap?: number
  /** Absolute bound applied to a child-vs-parent prior delta before folding. */
  readonly rewardClamp?: number
}

/** Validated immutable optimizer policy. */
export interface ResolvedPromptOptimizerConfig {
  /** Registered provider route for the mutation call. */
  readonly provider: string
  /** Model id for the mutation call. */
  readonly model: string
  /** End-to-end auxiliary request deadline in milliseconds. */
  readonly timeoutMs: number
  /** Auxiliary generation output-token cap. */
  readonly maxOutputTokens: number
  /** Catalogue signature supplying incremental mutation guidance. */
  readonly rewriteSignature: string
  /** Catalogue signature supplying structural mutation guidance. */
  readonly restructureSignature: string
  /** Most contending variants one signature's frontier holds at once. */
  readonly frontierCap: number
  /** Absolute bound applied to a child-vs-parent prior delta before folding. */
  readonly rewardClamp: number
}

/** Complete configuration key set for direct construction validation. */
const CONFIG_KEYS: ReadonlySet<string> = new Set([
  'provider',
  'model',
  'timeoutMs',
  'maxOutputTokens',
  'rewriteSignature',
  'restructureSignature',
  'frontierCap',
  'rewardClamp',
])

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`prompt-optimizer: ${name} must be a positive integer`)
  }
}

/**
 * Validate and detach optimizer configuration: unknown keys, blank routes or
 * signatures, non-positive integers, an over-long deadline, a non-positive
 * output cap, and a non-positive clamp all throw.
 * @param config - untrusted deployment policy.
 * @returns immutable policy with defaults applied.
 */
export function resolvePromptOptimizerConfig(config: PromptOptimizerConfig): ResolvedPromptOptimizerConfig {
  const candidate: unknown = config
  if (candidate === null || typeof candidate !== 'object') {
    throw new Error('prompt-optimizer: configuration is required')
  }
  const value = candidate as PromptOptimizerConfig
  for (const key of Object.keys(value)) {
    if (!CONFIG_KEYS.has(key)) throw new Error(`prompt-optimizer: unknown config key "${key}"`)
  }
  if (typeof value.provider !== 'string' || value.provider.trim().length === 0) {
    throw new Error('prompt-optimizer: provider must be a non-empty string')
  }
  if (typeof value.model !== 'string' || value.model.trim().length === 0) {
    throw new Error('prompt-optimizer: model must be a non-empty string')
  }
  const timeoutMs = value.timeoutMs ?? 60000
  const maxOutputTokens = value.maxOutputTokens ?? 4096
  const frontierCap = value.frontierCap ?? 4
  const rewardClamp = value.rewardClamp ?? 0.5
  const rewriteSignature = value.rewriteSignature ?? DEFAULT_REWRITE_SIGNATURE
  const restructureSignature = value.restructureSignature ?? DEFAULT_RESTRUCTURE_SIGNATURE
  assertPositiveInteger('timeoutMs', timeoutMs)
  assertPositiveInteger('maxOutputTokens', maxOutputTokens)
  assertPositiveInteger('frontierCap', frontierCap)
  if (timeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`prompt-optimizer: timeoutMs must not exceed ${MAX_TIMER_DELAY_MS}`)
  }
  if (!(typeof rewardClamp === 'number' && rewardClamp > 0 && rewardClamp <= 1)) {
    throw new Error('prompt-optimizer: rewardClamp must lie in (0, 1]')
  }
  if (rewriteSignature.trim().length === 0 || restructureSignature.trim().length === 0) {
    throw new Error('prompt-optimizer: meta signatures must be non-empty strings')
  }
  return deepFreeze({
    provider: value.provider,
    model: value.model,
    timeoutMs,
    maxOutputTokens,
    rewriteSignature,
    restructureSignature,
    frontierCap,
    rewardClamp,
  })
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Log-only pre-dispatch record of one optimizer model request. */
    'prompt-optimizer/request': PromptOptimizerRequestEventData
  }
}

/** Translate terminal finish reasons into an auxiliary-call failure. */
function finishError(finish: FinishReason): Error | undefined {
  switch (finish.kind) {
    case 'stop':
    case 'max-tokens':
      // A truncated rewrite parses to whatever text arrived; an empty or
      // unparseable result fails loudly in evolve(), so truncation is not
      // fatal here.
      return undefined
    case 'error':
    case 'aborted':
      return new Error(finish.failure.message)
    case 'tool-calls':
      return new Error('prompt-optimizer: rewriter output must contain text only')
    default:
      return new Error(`prompt-optimizer: unsupported finish reason "${(finish as { kind: string }).kind}"`)
  }
}

/** Strip a single wrapping markdown code fence if the model added one. */
function stripFence(text: string): string {
  const fence = /^```[a-zA-Z0-9]*[ \t]*(?:\r?\n([\s\S]*?)\r?\n)?```[ \t]*$/.exec(text)
  return fence === null ? text : (fence[1] ?? '').trim()
}

/**
 * Split one rewriter reply into the child prompt and its rationale: the
 * rationale is the final `RATIONALE:` line; everything before it is the
 * child text.
 * @param text - the assembled rewriter reply.
 * @returns child text and rationale; the rationale defaults to `unspecified`.
 */
export function parseRewrite(text: string): { childText: string; rationale: string } {
  const stripped = stripFence(text).trim()
  const match = /^RATIONALE:\s*(.*)$/im.exec(stripped)
  const rationale = (match?.[1] ?? '').trim()
  const childText = (match !== null ? stripped.slice(0, match.index) : stripped).trim()
  return { childText, rationale: rationale.length === 0 ? 'unspecified' : rationale }
}

/**
 * Assemble the mutation prompt: the meta guidance, the parent text with its
 * measured reward, and the failure feedback the mutation must address.
 * @param metaText - the mutation guidance text.
 * @param parent - the variant being mutated.
 * @param measuredReward - the parent's rendered prior, or `unmeasured`.
 * @param feedback - the failure-grounded feedback.
 * @returns the auxiliary user-message text.
 */
export function buildEvolvePrompt(
  metaText: string,
  parent: PromptDef,
  measuredReward: string,
  feedback: string,
): string {
  return [
    metaText,
    '',
    'The current prompt plus its measured reward:',
    '',
    '<parent_prompt>',
    parent.text,
    '</parent_prompt>',
    '',
    `Measured reward: ${measuredReward}`,
    'Failure feedback to address:',
    feedback,
    '',
    'Reply with the rewritten prompt alone, then a final line beginning '
    + '"RATIONALE:" that names the change in one line.',
  ].join('\n')
}

/**
 * The next integer version after a signature's catalogue variants.
 * @param variants - the signature's variants, any order.
 * @returns the successor version as a string.
 * @throws when any registered version is not a positive integer.
 */
export function nextVersion(variants: readonly PromptDef[]): string {
  let max = 0
  for (const variant of variants) {
    const parsed = Number.parseInt(variant.version, 10)
    if (!Number.isInteger(parsed) || parsed <= 0 || String(parsed) !== variant.version) {
      throw new Error(`prompt-optimizer: variant version "${variant.version}" is not a positive integer`)
    }
    if (parsed > max) max = parsed
  }
  return String(max + 1)
}

/**
 * The optimizer engine. Evolution is one auxiliary model call per child:
 * guidance resolves from the staged meta signatures (built-in fallback when
 * uncatalogued), the child registers as a new catalogue version with a
 * `parentVersion` edge, and the contending frontier refuses to grow past its
 * cap.
 */
export class PromptOptimizer extends Service {
  /** Services required before the optimizer can evolve variants. */
  static inject = ['llm', 'promptCatalog']

  /** Loader schema for the optimizer's deployment policy. */
  static Config: z<PromptOptimizerConfig> = z.object({
    provider: z.string().required(),
    model: z.string().required(),
    timeoutMs: z.number().step(1).min(1).max(MAX_TIMER_DELAY_MS).default(60000),
    maxOutputTokens: z.number().step(1).min(1).default(4096),
    rewriteSignature: z.string().default(DEFAULT_REWRITE_SIGNATURE),
    restructureSignature: z.string().default(DEFAULT_RESTRUCTURE_SIGNATURE),
    frontierCap: z.number().step(1).min(1).default(4),
    rewardClamp: z.number().default(0.5),
  })

  /** Validated immutable optimizer policy. */
  readonly config: ResolvedPromptOptimizerConfig

  /**
   * Build the optimizer over the injected LLM and catalogue services.
   * @param ctx - Cordis context carrying the LLM and catalogue services.
   * @param config - untrusted route, budget, and frontier policy.
   */
  constructor(ctx: Context, config: PromptOptimizerConfig = { provider: '', model: '' }) {
    super(ctx, 'promptOptimizer')
    this.config = resolvePromptOptimizerConfig(config)
  }

  /**
   * Evolve one signature's variant into a registered catalogue child. The
   * parent resolves from the catalogue (the configured version or the latest
   * registration), the mutation call streams through the configured route,
   * and the parsed child registers with a `parentVersion` edge. Provider
   * errors propagate; an empty child text fails loudly; a frontier at
   * capacity refuses to grow.
   * @param request - signature, failure feedback, and optional mode/version.
   * @returns the registered child, its parent, and the rewriter's rationale.
   */
  async evolve(request: EvolveRequest): Promise<EvolveResult> {
    if (request.feedback.trim().length === 0) {
      throw new Error('prompt-optimizer: feedback must be non-empty')
    }
    const catalog = this.ctx.promptCatalog
    const parent = catalog.resolve(request.signature, request.version)
    if (parent === undefined) {
      const versioned = request.version === undefined
        ? String(request.signature)
        : `${String(request.signature)} v${request.version}`
      throw new Error(`prompt-optimizer: catalogue has no prompt for "${versioned}"`)
    }
    const variants = catalog.variants(request.signature)
    if (variants.length - 1 >= this.config.frontierCap) {
      throw new Error(
        `prompt-optimizer: frontier for "${String(request.signature)}" is at capacity `
        + `(${this.config.frontierCap} contending variant(s))`,
      )
    }
    const mode: EvolveMode = request.mode ?? 'rewrite'
    const metaSignature = mode === 'restructure' ? this.config.restructureSignature : this.config.rewriteSignature
    const metaText = catalog.resolve(metaSignature)?.text
      ?? (mode === 'restructure' ? DEFAULT_META_RESTRUCTURE : DEFAULT_META_REWRITE)
    const prior = this.ctx.get('promptSelection')
      ?.evidenceFor(request.signature)
      ?.find(summary => summary.version === parent.version)
      ?.prior
    const content = await this.generate(
      buildEvolvePrompt(metaText, parent, prior === undefined ? 'unmeasured' : prior.toFixed(3), request.feedback),
      mode,
      parent,
      request,
    )
    const { childText, rationale } = parseRewrite(content)
    if (childText.length === 0) {
      throw new Error('prompt-optimizer: rewriter returned no prompt text')
    }
    const child: PromptDef = deepFreeze({
      name: parent.name,
      version: nextVersion(variants),
      parentVersion: parent.version,
      inputFields: parent.inputFields,
      outputFields: parent.outputFields,
      text: childText,
    })
    catalog.register(child)
    return Object.freeze({ child, parent, rationale })
  }

  /**
   * Fold one measured child-vs-parent improvement back into the meta
   * variant's evidence — the self-referential reward: the rewriter is scored
   * by how much its rewrite improved the prompt. The delta clamps to
   * `±rewardClamp` and maps onto [0, 1]; the task identity pairs the meta
   * variant with the child it authored.
   * @param request - meta signature and version, child, and both priors.
   * @returns the clamped delta and folded score, or `undefined` when no
   * selection service is composed to receive the fold.
   */
  foldRewriterReward(request: RewriterRewardRequest): { delta: number; score: number } | undefined {
    const selection = this.ctx.get('promptSelection')
    if (selection === undefined) return undefined
    const raw = request.childPrior - request.parentPrior
    const delta = Math.max(-this.config.rewardClamp, Math.min(this.config.rewardClamp, raw))
    const score = (delta + this.config.rewardClamp) / (2 * this.config.rewardClamp)
    const meta = SignatureId(String(request.metaSignature))
    selection.record({
      signature: meta,
      version: request.metaVersion,
      taskId: taskIdOf({
        rewriter: `${String(meta)}@${request.metaVersion}`,
        child: `${String(request.child.name)}@${request.child.version}`,
      }),
      score,
    })
    return { delta, score }
  }

  /** One auxiliary model call returning the assembled text. */
  private async generate(
    prompt: string,
    mode: EvolveMode,
    parent: PromptDef,
    request: EvolveRequest,
  ): Promise<string> {
    const messages: Message[] = [createUserMessage({
      content: [{ type: 'text', text: prompt }],
      source: { kind: 'plugin', plugin: 'dsh-prompt-optimizer' },
    })]
    using callDeadline = deadline(request.signal, this.config.timeoutMs, OPTIMIZER_TIMEOUT_CODE)
    const options: GenerateOptions = deepFreeze({
      provider: this.config.provider,
      model: this.config.model,
      messages,
      maxTokens: this.config.maxOutputTokens,
      ...(request.session === undefined ? {} : { sessionId: request.session.id }),
      signal: callDeadline.signal,
    })
    request.session?.append('prompt-optimizer/request', {
      route: { provider: this.config.provider, model: this.config.model },
      signature: String(request.signature),
      mode,
      parentVersion: parent.version,
      messages,
      maxTokens: this.config.maxOutputTokens,
    })
    callDeadline.signal.throwIfAborted()
    const assembler = new BlockAssembler()
    for await (const chunk of this.ctx.llm.stream(options)) {
      callDeadline.signal.throwIfAborted()
      assembler.push(chunk)
    }
    callDeadline.signal.throwIfAborted()
    const terminalError = finishError(assembler.finish)
    if (terminalError !== undefined) throw terminalError
    const blocks = assembler.blocks()
    return blocks
      .filter((block): block is Extract<(typeof blocks)[number], { type: 'text' }> => block.type === 'text')
      .map(block => block.text)
      .join('\n')
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    promptOptimizer: PromptOptimizer
  }
}

export default PromptOptimizer
