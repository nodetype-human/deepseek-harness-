/**
 * Planning Service Definition (`ctx.planner`): one decomposition engine maps
 * an objective to a correct-by-birth {@link DecompositionPlan}. The pure
 * graph core — objective intake, validated {@link WorkGraph}, deterministic
 * topological order, dependency-depth phases, and criteria conformance — is
 * exported beside the service so providers and consumers share it.
 * @module @deepseek-ai/dsh-planning
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type { PlanProposalRequest, PlanProposalResult } from './types.ts'

export { WorkUnitId } from './brand.ts'
export {
  WorkGraph,
  groupIntoPhases,
  normalizeObjective,
  planConformance,
  singleUnitGraph,
} from './graph.ts'
export type { ObjectiveSpec, Phase, WorkUnit } from './graph.ts'
export type { DecompositionPlan, PlanProposalRequest, PlanProposalResult } from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    planner: PlannerEngine
  }
}

/**
 * Abstract planner engine. Implementations decompose an objective into a
 * correct-by-birth work graph — never an empty or half-built plan: a
 * degraded or unparseable decomposition collapses to the conservative single
 * unit and reports the fallback, and an engine failure rejects.
 */
export abstract class PlannerEngine extends Service {
  constructor(ctx: Context) {
    super(ctx, 'planner')
  }

  /**
   * Propose a decomposition for one objective.
   * @param request - the objective, optional cancellation, and optional
   *   session recording the provider's auxiliary model requests.
   * @returns the accepted plan and whether it fell back to one unit.
   */
  abstract proposePlan(request: PlanProposalRequest): Promise<PlanProposalResult>
}

export default PlannerEngine
