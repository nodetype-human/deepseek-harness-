/**
 * Evolution types: one evolve request, its outcome, and the recorded
 * auxiliary request. Types only — no runtime code.
 * @module @deepseek-ai/dsh-prompt-optimizer/types
 */

import type { SignatureId, PromptDef } from '@deepseek-ai/dsh-prompt-signature'
import type { Message } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'

/** The mutation operator: incremental wording or structural recomposition. */
export type EvolveMode = 'rewrite' | 'restructure'

/** One request to evolve a signature's variant. */
export interface EvolveRequest {
  /** Signature whose variant evolves. */
  readonly signature: SignatureId | string
  /** Failure-grounded feedback the mutation must address; non-empty. */
  readonly feedback: string
  /** Mutation operator; incremental rewrite by default. */
  readonly mode?: EvolveMode
  /** Exact parent variant; the catalogue's latest registration by default. */
  readonly version?: string
  /** Caller cancellation; the call settles promptly after abort. */
  readonly signal?: AbortSignal
  /** Session recording the auxiliary model request, when supplied. */
  readonly session?: Session
}

/** One evolve outcome: the registered child against its parent. */
export interface EvolveResult {
  /** The registered child variant. */
  readonly child: PromptDef
  /** The variant the child derives from. */
  readonly parent: PromptDef
  /** The one-line rationale the rewriter supplied. */
  readonly rationale: string
}

/** Exact model-visible request recorded before one optimizer dispatch. */
export interface PromptOptimizerRequestEventData {
  /** Exact auxiliary LLM route. */
  readonly route: { readonly provider: string; readonly model: string }
  /** Signature being evolved. */
  readonly signature: string
  /** Mutation operator applied. */
  readonly mode: EvolveMode
  /** The parent variant's version. */
  readonly parentVersion: string
  /** Exact auxiliary message list. */
  readonly messages: Message[]
  /** Exact auxiliary output-token cap. */
  readonly maxTokens: number
}

/** The inputs one rewriter-reward fold is computed from. */
export interface RewriterRewardRequest {
  /** Signature of the meta prompt that authored the child. */
  readonly metaSignature: SignatureId | string
  /** The exact meta variant that authored the child. */
  readonly metaVersion: string
  /** The evolved child variant. */
  readonly child: PromptDef
  /** The parent's measured prior at comparison time. */
  readonly parentPrior: number
  /** The child's matured prior at comparison time. */
  readonly childPrior: number
}
