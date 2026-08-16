/**
 * Work-graph and planning types: the correct-by-birth decomposition a planner
 * produces. Types only — no runtime code.
 * @module @deepseek-ai/dsh-planning/types
 */

import type { Session } from '@deepseek-ai/dsh-session'
import type { ObjectiveSpec, WorkGraph } from './graph.ts'

/** A proposed decomposition of an objective into a correct-by-birth work graph. */
export interface DecompositionPlan {
  /** Opaque plan identity. */
  readonly planId: string
  /** The normalized objective intake the plan was built from. */
  readonly objective: ObjectiveSpec
  /** The correct-by-birth work graph (the schedulable artifact). */
  readonly workGraph: WorkGraph
}

/** One planner proposal request. */
export interface PlanProposalRequest {
  /** The objective to decompose. */
  readonly objective: ObjectiveSpec
  /** Caller cancellation; implementations must settle promptly after abort. */
  readonly signal?: AbortSignal
  /** Session recording the provider's auxiliary model requests, when supplied. */
  readonly session?: Session
}

/** One planner proposal outcome. */
export interface PlanProposalResult {
  /** The accepted plan; always a valid, never-empty work graph. */
  readonly plan: DecompositionPlan
  /**
   * True when the model's response did not decompose cleanly and collapsed to
   * the conservative single unit covering the whole objective.
   */
  readonly fellBack: boolean
}
