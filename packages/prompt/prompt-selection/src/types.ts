/**
 * Selection types: the evidence one variant accumulates and the decision the
 * bandit returns. Types only — no runtime code.
 * @module @deepseek-ai/dsh-prompt-selection/types
 */

import type { SignatureId, PromptDef } from '@deepseek-ai/dsh-prompt-signature'
import type { TaskId } from '@deepseek-ai/dsh-prompt-example'

/** One scored sample attributed to the variant that was served for the task. */
export interface EvidenceSample {
  /** Signature the sample belongs to. */
  readonly signature: SignatureId
  /** The exact served variant the score is attributed to. */
  readonly version: string
  /** Task identity pairing this sample across variants. */
  readonly taskId: TaskId
  /** The metric score in [0, 1]. */
  readonly score: number
}

/** Why the bandit serves the chosen variant. */
export type SelectionReason =
  /** The shipped default: no promotable challenger earned the margin. */
  | 'baseline'
  /** The highest matured prior cleared the margin over the baseline. */
  | 'exploit'
  /** The challenger won matched-task duels against the incumbent. */
  | 'duel'
  /** A lagging matured variant's optimistic bound cleared the leader's mean. */
  | 're-explore'

/** One selection outcome: the served variant against its baseline. */
export interface SelectionDecision {
  /** The variant to serve. */
  readonly served: PromptDef
  /** The shipped default the challenger displaced, or the served variant itself. */
  readonly baseline: PromptDef
  /** Why the served variant won. */
  readonly reason: SelectionReason
}

/** One variant's evidence as the selection service reports it. */
export interface VariantEvidence {
  /** The variant's version. */
  readonly version: string
  /** Samples folded into the prior. */
  readonly count: number
  /** Samples held back from the prior. */
  readonly heldOutCount: number
  /** The mean of folded scores; absent without samples. */
  readonly prior?: number
}
