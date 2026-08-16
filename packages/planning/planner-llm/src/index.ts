/**
 * LLM-backed planner engine — the planner agent. It asks the configured model
 * route to decompose the objective, parses the response into a
 * correct-by-birth work graph, self-heals one format and one criteria
 * violation, and stays fail-closed throughout: a provider error propagates,
 * and a persistently unparseable or invalid response collapses to the
 * conservative single unit with `fellBack` set.
 * @module @deepseek-ai/dsh-planner-llm
 */

import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { createUserMessage, BlockAssembler, deepFreeze } from '@deepseek-ai/dsh-llm'
import type { FinishReason, GenerateOptions, Message, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { PlannerEngine, WorkGraph, planConformance, singleUnitGraph } from '@deepseek-ai/dsh-planning'
import type {
  DecompositionPlan,
  ObjectiveSpec,
  PlanProposalRequest,
  PlanProposalResult,
} from '@deepseek-ai/dsh-planning'
import { deadline, MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { example, taskIdOf } from '@deepseek-ai/dsh-prompt-example'
import { conformanceMetric } from '@deepseek-ai/dsh-prompt-metric'
import { signatureOf } from '@deepseek-ai/dsh-prompt-signature'
import type { PromptDef } from '@deepseek-ai/dsh-prompt-signature'
import type { Session } from '@deepseek-ai/dsh-session'
// Type-only: makes the optional catalogue service available to `ctx.get()`.
import type {} from '@deepseek-ai/dsh-prompt-catalog'
// Type-only: makes the optional selection service available to `ctx.get()`.
import type {} from '@deepseek-ai/dsh-prompt-selection'
import {
  DEFAULT_PLANNER_INSTRUCTION,
  buildPlanPrompt,
  formatCriteriaDemand,
  formatReminder,
} from './prompt.ts'
import { parsePlanUnits } from './parse.ts'

export {
  DEFAULT_PLANNER_INSTRUCTION,
  buildPlanPrompt,
  formatCriteriaDemand,
  formatReminder,
} from './prompt.ts'
export { parseCriteriaList, parseList, parsePlanUnits, slug, stripUnitPrefix } from './parse.ts'

/** Capability-owned timeout reason code for auxiliary planner requests. */
export const PLANNER_TIMEOUT_CODE = 'PLANNER_TIMEOUT'

/** Default catalogue signature whose guidance steers the decomposition. */
export const DEFAULT_PLANNER_SIGNATURE = 'agent.planner'

/** Required deployment policy for the LLM planner. */
export interface PlannerLlmConfig {
  /** Registered provider route for the decomposition call. */
  readonly provider: string
  /** Model id for the decomposition call. */
  readonly model: string
  /** End-to-end auxiliary request deadline in milliseconds. */
  readonly timeoutMs?: number
  /** Auxiliary generation output-token cap. */
  readonly maxOutputTokens?: number
  /** Catalogue signature supplying the decomposition guidance. */
  readonly signature?: string
  /** Exact guidance variant; absent serves the catalogue's latest. */
  readonly version?: string
  /** Adapter-owned reasoning effort for the decomposition call. */
  readonly reasoningEffort?: string
}

/** Validated immutable planner policy. */
export interface ResolvedPlannerLlmConfig {
  /** Registered provider route for the decomposition call. */
  readonly provider: string
  /** Model id for the decomposition call. */
  readonly model: string
  /** End-to-end auxiliary request deadline in milliseconds. */
  readonly timeoutMs: number
  /** Auxiliary generation output-token cap. */
  readonly maxOutputTokens: number
  /** Catalogue signature supplying the decomposition guidance. */
  readonly signature: string
  /** Exact guidance variant; absent serves the catalogue's latest. */
  readonly version?: string
  /** Adapter-owned reasoning effort for the decomposition call. */
  readonly reasoningEffort?: string
}

/** Complete configuration key set for direct construction validation. */
const CONFIG_KEYS: ReadonlySet<string> = new Set([
  'provider',
  'model',
  'timeoutMs',
  'maxOutputTokens',
  'signature',
  'version',
  'reasoningEffort',
])

/** Validate one positive integer limit. */
function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`planner-llm: ${name} must be a positive integer`)
  }
}

/**
 * Validate and detach required planner configuration.
 * @param config - untrusted plugin configuration.
 * @returns immutable policy with library defaults applied.
 */
export function resolvePlannerLlmConfig(config: PlannerLlmConfig): ResolvedPlannerLlmConfig {
  const candidate: unknown = config
  if (candidate === null || typeof candidate !== 'object') {
    throw new Error('planner-llm: configuration is required')
  }
  const value = candidate as PlannerLlmConfig
  for (const key of Object.keys(value)) {
    if (!CONFIG_KEYS.has(key)) throw new Error(`planner-llm: unknown config key "${key}"`)
  }
  if (typeof value.provider !== 'string' || value.provider.length === 0) {
    throw new Error('planner-llm: provider must be a non-empty string')
  }
  if (typeof value.model !== 'string' || value.model.length === 0) {
    throw new Error('planner-llm: model must be a non-empty string')
  }
  const timeoutMs = value.timeoutMs ?? 60000
  const maxOutputTokens = value.maxOutputTokens ?? 4096
  assertPositiveInteger('timeoutMs', timeoutMs)
  assertPositiveInteger('maxOutputTokens', maxOutputTokens)
  if (timeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`planner-llm: timeoutMs must not exceed ${MAX_TIMER_DELAY_MS}`)
  }
  return deepFreeze({
    provider: value.provider,
    model: value.model,
    timeoutMs,
    maxOutputTokens,
    signature: value.signature ?? DEFAULT_PLANNER_SIGNATURE,
    ...(value.version === undefined ? {} : { version: value.version }),
    ...(value.reasoningEffort === undefined ? {} : { reasoningEffort: value.reasoningEffort }),
  })
}

/** Exact model-visible request recorded before one auxiliary planner dispatch. */
export interface PlannerLlmRequestEventData {
  /** Exact auxiliary LLM route. */
  readonly route: { readonly provider: string; readonly model: string }
  /** Catalogue signature the guidance resolved from, when any. */
  readonly signature: string | undefined
  /** Exact auxiliary message list. */
  readonly messages: Message[]
  /** Exact auxiliary output-token cap. */
  readonly maxTokens: number
}

/** One evidence sample recorded for a served planner variant. */
export interface PlannerEvidenceEventData {
  /** Catalogue signature the guidance resolved from. */
  readonly signature: string
  /** The exact served variant the score is attributed to. */
  readonly version: string
  /** Task identity pairing this sample across variants. */
  readonly taskId: string
  /** The conformance score in [0, 1]. */
  readonly score: number
  /** The structural verdict the score maps. */
  readonly verdict: 'pass' | 'fail'
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Log-only pre-dispatch record of one planner model request. */
    'planner/request': PlannerLlmRequestEventData
    /** Log-only evidence sample scored for the served planner variant. */
    'prompt-evidence/sample': PlannerEvidenceEventData
  }
}

/** The conformance grader every planner evidence sample is scored with. */
const GRADE = conformanceMetric()

/** Translate terminal finish reasons into an auxiliary-call failure. */
function finishError(finish: FinishReason): Error | undefined {
  switch (finish.kind) {
    case 'stop':
    case 'max-tokens':
      // A truncated plan parses to whatever UNIT lines arrived; a parse
      // failure falls back to the single unit, so truncation is not fatal.
      return undefined
    case 'error':
    case 'aborted': {
      const error = new Error(finish.failure.message) as Error & { code?: string }
      error.code = finish.failure.code
      return error
    }
    case 'tool-calls':
      return new Error('planner-llm: planner output must contain text only')
    default:
      return new Error(`planner-llm: unsupported finish reason "${String((finish as { kind?: unknown }).kind)}"`)
  }
}

/** One decomposition round's outcome. */
interface DecomposeResult {
  /** The accepted graph. */
  readonly graph: WorkGraph
  /** Whether the round collapsed to the conservative single unit. */
  readonly fellBack: boolean
}

/**
 * The LLM-backed planner engine. Decomposition guidance resolves from the
 * prompt catalogue when one is composed (the configured signature and
 * variant), and falls back to the built-in instruction otherwise.
 */
export class LlmPlannerEngine extends PlannerEngine {
  /** Services required before the planner can propose. */
  static inject = ['llm']

  /** Loader schema for the engine's deployment policy. */
  static Config: z<PlannerLlmConfig> = z.object({
    provider: z.string().required(),
    model: z.string().required(),
    timeoutMs: z.number().step(1).min(1).max(MAX_TIMER_DELAY_MS).default(60000),
    maxOutputTokens: z.number().step(1).min(1).default(4096),
    signature: z.string().default(DEFAULT_PLANNER_SIGNATURE),
    version: z.string(),
    reasoningEffort: z.string(),
  })

  /** Resolved and validated planner policy. */
  readonly config: ResolvedPlannerLlmConfig

  /**
   * Build the engine over the injected LLM service.
   * @param ctx - Cordis context carrying the LLM service.
   * @param config - untrusted route, timeout, token, and guidance policy.
   */
  constructor(ctx: Context, config: PlannerLlmConfig = { provider: '', model: '' }) {
    super(ctx)
    this.config = resolvePlannerLlmConfig(config)
  }

  /**
   * Propose a decomposition for one objective through the configured model
   * route, self-healing one format and one criteria violation before falling
   * back to the conservative single unit.
   * @param request - the objective, optional cancellation, and optional session.
   * @returns the accepted plan and whether it fell back to one unit.
   */
  async proposePlan(request: PlanProposalRequest): Promise<PlanProposalResult> {
    const spec = request.objective
    const guidance = this.resolveGuidance(request.session)
    const instruction = guidance.instruction
    let { graph, fellBack } = await this.decompose(spec, instruction, request)
    // Parse-failure self-heal: a weaker model often ignores the line format on
    // the first try, so nothing parses and the plan silently collapses to one
    // unit. Re-prompt once with a concrete example; keep the retry only if it
    // actually decomposes.
    if (fellBack) {
      let retried: DecomposeResult | undefined
      try {
        retried = await this.decompose(spec, formatReminder(instruction), request)
      }
      catch {
        // Swallows the retry's provider or timeout failure: the first round's
        // single-unit fallback is already a valid plan, so the retry is
        // best-effort by construction.
      }
      if (retried !== undefined && !retried.fellBack && retried.graph.units().length > 1) {
        graph = retried.graph
        fellBack = false
      }
    }
    // Typed-conformance self-heal: the planner signature declares per-unit
    // criteria as a required output. If a decomposed plan omits them,
    // re-prompt once with an explicit demand and keep the result only if it
    // now conforms. A single-unit fallback is left alone.
    if (!fellBack && planConformance(graph) === 'fail') {
      let healed: DecomposeResult | undefined
      try {
        healed = await this.decompose(spec, formatCriteriaDemand(instruction), request)
      }
      catch {
        // Swallows the retry's provider or timeout failure: the criteria-less
        // decomposition stays usable and its conformance verdict is reported
        // by planConformance to the caller.
      }
      if (healed !== undefined && !healed.fellBack && planConformance(healed.graph) !== 'fail') {
        graph = healed.graph
      }
    }
    const plan: DecompositionPlan = Object.freeze({
      planId: `plan-${randomUUID()}`,
      objective: spec,
      workGraph: graph,
    })
    this.recordEvidence(guidance.def, spec, graph, request.session)
    return Object.freeze({ plan, fellBack })
  }

  /**
   * Resolve the decomposition guidance. A configured `version` pins that
   * catalogue variant; without one, the selection service resolves the
   * variant the evidence promotes when it is composed, and the catalogue's
   * latest registration resolves otherwise. An uncatalogued signature falls
   * back to the built-in instruction exactly as before the selection seam
   * existed.
   * @param session - session receiving served-variant flip records, if any.
   * @returns the guidance text and the catalogue definition it came from.
   */
  private resolveGuidance(session?: Session): { instruction: string; def: PromptDef | undefined } {
    const fallback = { instruction: DEFAULT_PLANNER_INSTRUCTION, def: undefined }
    const catalog = this.ctx.get('promptCatalog')
    if (catalog === undefined) return fallback
    if (this.config.version !== undefined) {
      const def = catalog.resolve(this.config.signature, this.config.version)
      return def === undefined ? fallback : { instruction: def.text, def }
    }
    const decision = this.ctx.get('promptSelection')?.select(this.config.signature, session)
    if (decision !== undefined) return { instruction: decision.served.text, def: decision.served }
    const def = catalog.resolve(this.config.signature)
    return def === undefined ? fallback : { instruction: def.text, def }
  }

  /**
   * Score the accepted graph against the served variant's signature and fold
   * the sample into the selection service's evidence, logging it on the
   * session. Skipped when the guidance fell back to the built-in instruction
   * (nothing attributable) or no session records the run.
   * @param def - the catalogue variant that steered the decomposition.
   * @param spec - the objective the plan decomposed.
   * @param graph - the accepted work graph.
   * @param session - session receiving the evidence record, if any.
   */
  private recordEvidence(
    def: PromptDef | undefined,
    spec: ObjectiveSpec,
    graph: WorkGraph,
    session: Session | undefined,
  ): void {
    if (def === undefined || session === undefined) return
    const inputs = { objective: spec.desiredOutcome }
    const taskId = taskIdOf(inputs)
    const verdict = planConformance(graph)
    const fields: Record<string, string> = { answer: spec.desiredOutcome }
    if (verdict === 'pass') {
      fields.criteria = graph.units().flatMap(unit => unit.completionCriteria).join('; ')
    }
    const graded = GRADE({
      signature: signatureOf(def),
      example: example({ signature: def.name, inputs }),
      prediction: { fields },
    })
    session.append('prompt-evidence/sample', {
      signature: String(def.name),
      version: def.version,
      taskId: String(taskId),
      score: graded.score,
      verdict,
    })
    this.ctx.get('promptSelection')?.record({ signature: def.name, version: def.version, taskId, score: graded.score })
  }

  /**
   * One decomposition round: generate against one guidance text, parse, and
   * validate. A provider error fails closed (propagates); an unparseable or
   * structurally invalid response collapses to the conservative single unit.
   */
  private async decompose(
    spec: ObjectiveSpec,
    instruction: string,
    request: PlanProposalRequest,
  ): Promise<DecomposeResult> {
    const content = await this.generate(buildPlanPrompt(instruction, spec), request)
    const units = parsePlanUnits(content)
    if (units !== undefined) {
      try {
        return { graph: new WorkGraph(units), fellBack: false }
      }
      catch {
        // A cyclic, dangling, or duplicate graph is a structural failure:
        // collapse rather than corrupt the plan.
      }
    }
    return { graph: singleUnitGraph(slugOf(spec.desiredOutcome), spec), fellBack: true }
  }

  /** One auxiliary model call returning the assembled text. */
  private async generate(prompt: string, request: PlanProposalRequest): Promise<string> {
    const messages: Message[] = [createUserMessage({
      content: [{ type: 'text', text: prompt }],
      source: { kind: 'plugin', plugin: 'dsh-planner-llm' },
    })]
    using callDeadline = deadline(request.signal, this.config.timeoutMs, PLANNER_TIMEOUT_CODE)
    const options: GenerateOptions = deepFreeze({
      provider: this.config.provider,
      model: this.config.model,
      messages,
      maxTokens: this.config.maxOutputTokens,
      ...(this.config.reasoningEffort === undefined
        ? {}
        : { reasoningEffort: this.config.reasoningEffort as ReasoningEffortId }),
      ...(request.session === undefined ? {} : { sessionId: request.session.id }),
      signal: callDeadline.signal,
    })
    request.session?.append('planner/request', {
      route: { provider: this.config.provider, model: this.config.model },
      signature: this.config.signature,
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

/** A deterministic plan-surface slug seeded from the objective outcome. */
function slugOf(outcome: string): string {
  const slug = outcome.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)
  return slug.length === 0 ? 'objective' : slug
}

export default LlmPlannerEngine
