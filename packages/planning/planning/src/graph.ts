/**
 * The pure planning core: objective intake, the correct-by-birth work graph,
 * deterministic topological order, dependency-depth phase grouping, and the
 * planner's typed criteria conformance. No IO, no clock, no model calls.
 * @module @deepseek-ai/dsh-planning/graph
 */

import { WorkUnitId } from './brand.ts'
import type { WorkUnitId as WorkUnitIdType } from './brand.ts'

/** The canonicalized objective intake a plan is built from. */
export interface ObjectiveSpec {
  /** The desired outcome, trimmed. */
  readonly desiredOutcome: string
  /** Deduplicated, trimmed success criteria. */
  readonly successCriteria: readonly string[]
}

/**
 * One schedulable unit of a decomposition. The graph the units form is
 * validated by {@link WorkGraph}: unique ids, no dangling dependencies, no
 * cycles.
 */
export interface WorkUnit {
  /** The unit's identity, unique within its graph. */
  readonly id: WorkUnitIdType
  /** What this unit contributes to the objective. */
  readonly objectiveContribution: string
  /** Unit ids this unit builds on; it runs after all of them. */
  readonly dependencySet: readonly WorkUnitIdType[]
  /** File paths this unit writes. */
  readonly writeSurface: readonly string[]
  /** The observable completion checks this unit must satisfy. */
  readonly completionCriteria: readonly string[]
}

/** One dependency-depth phase of a work graph. */
export interface Phase {
  /** Zero-based dependency depth. */
  readonly depth: number
  /** The unit ids schedulable at this depth, in graph declaration order. */
  readonly unitIds: readonly WorkUnitIdType[]
}

/**
 * Canonicalize one objective intake: trim the outcome, trim and deduplicate
 * the success criteria in first-seen order.
 * @param desiredOutcome - the raw outcome text.
 * @param successCriteria - the raw criteria.
 * @returns the normalized intake.
 * @throws when the outcome is empty after trimming.
 */
export function normalizeObjective(
  desiredOutcome: string,
  successCriteria: readonly string[],
): ObjectiveSpec {
  const outcome = desiredOutcome.trim()
  if (outcome.length === 0) {
    throw new Error('planning: objective desiredOutcome must be a non-empty string')
  }
  const seen = new Set<string>()
  const criteria: string[] = []
  for (const raw of successCriteria) {
    const criterion = raw.trim()
    if (criterion.length === 0 || seen.has(criterion)) continue
    seen.add(criterion)
    criteria.push(criterion)
  }
  return Object.freeze({ desiredOutcome: outcome, successCriteria: Object.freeze(criteria) })
}

/**
 * A correct-by-birth work graph: construction validates unique ids, no
 * dangling or self dependencies, and acyclicity, so topological order and
 * phase grouping apply directly.
 */
export class WorkGraph {
  private readonly unitList: readonly WorkUnit[]

  /**
   * Build one validated graph over the supplied units.
   * @param units - the graph's units in declaration order; empty rejects.
   * @throws when ids duplicate, dependencies dangle or self-reference, or the graph is cyclic.
   */
  constructor(units: readonly WorkUnit[]) {
    if (units.length === 0) {
      throw new Error('planning: a work graph requires at least one unit')
    }
    const byId = new Set<WorkUnitIdType>()
    for (const unit of units) {
      if (byId.has(unit.id)) {
        throw new Error(`planning: duplicate work unit id "${unit.id}"`)
      }
      byId.add(unit.id)
    }
    for (const unit of units) {
      for (const dependency of unit.dependencySet) {
        if (dependency === unit.id) {
          throw new Error(`planning: work unit "${unit.id}" depends on itself`)
        }
        if (!byId.has(dependency)) {
          throw new Error(`planning: work unit "${unit.id}" depends on unknown unit "${dependency}"`)
        }
      }
    }
    this.unitList = Object.freeze([...units])
    // Acyclicity is proven by the topological walk covering every unit.
    if (this.topologicalOrder().length !== units.length) {
      throw new Error('planning: work graph contains a dependency cycle')
    }
  }

  /**
   * The graph's units, in declaration order.
   * @returns the frozen unit list.
   */
  units(): readonly WorkUnit[] {
    return this.unitList
  }

  /**
   * Deterministic topological order: Kahn's algorithm breaking ties by graph
   * declaration order.
   * @returns every unit id, dependencies first.
   */
  topologicalOrder(): readonly WorkUnitIdType[] {
    const indegree = new Map<WorkUnitIdType, number>()
    for (const unit of this.unitList) indegree.set(unit.id, unit.dependencySet.length)
    const ready = this.unitList.filter(unit => indegree.get(unit.id) === 0).map(unit => unit.id)
    const order: WorkUnitIdType[] = []
    while (ready.length > 0) {
      const id = ready.shift() as WorkUnitIdType
      order.push(id)
      for (const unit of this.unitList) {
        if (!unit.dependencySet.includes(id)) continue
        const remaining = (indegree.get(unit.id) as number) - 1
        indegree.set(unit.id, remaining)
        if (remaining === 0) ready.push(unit.id)
      }
    }
    return order
  }
}

/**
 * Group one graph's units into dependency-depth phases: phase zero holds the
 * dependency-free units, each later phase holds the units whose dependencies
 * all sit in earlier phases. Units keep graph declaration order inside a
 * phase.
 * @param graph - the correct-by-birth graph to phase.
 * @returns the phases in ascending depth; empty only for an empty unit list.
 */
export function groupIntoPhases(graph: WorkGraph): Phase[] {
  const depth = new Map<WorkUnitIdType, number>()
  for (const id of graph.topologicalOrder()) {
    const unit = graph.units().find(candidate => candidate.id === id) as WorkUnit
    let unitDepth = 0
    for (const dependency of unit.dependencySet) {
      unitDepth = Math.max(unitDepth, (depth.get(dependency) as number) + 1)
    }
    depth.set(id, unitDepth)
  }
  const phases: Phase[] = []
  for (const unit of graph.units()) {
    const unitDepth = depth.get(unit.id) as number
    let phase = phases.find(candidate => candidate.depth === unitDepth)
    if (phase === undefined) {
      phase = { depth: unitDepth, unitIds: [] }
      phases.push(phase)
    }
    ;(phase.unitIds as WorkUnitIdType[]).push(unit.id)
  }
  phases.sort((a, b) => a.depth - b.depth)
  return phases
}

/**
 * The planner's typed criteria conformance over a decomposed plan: the
 * signature declares per-unit `criteria` as a required output, so this checks
 * it structurally. `fail` if any unit carries no non-blank criterion; `pass`
 * if every unit does.
 * @param graph - the plan's work graph.
 * @returns the structural verdict.
 */
export function planConformance(graph: WorkGraph): 'pass' | 'fail' {
  const missing = graph.units()
    .some(unit => unit.completionCriteria.every(criterion => criterion.trim().length === 0))
  return missing ? 'fail' : 'pass'
}

/**
 * Build the conservative no-bet graph: exactly one unit covering the whole
 * objective, no dependencies, no declared write surface. The unit id derives
 * deterministically from the slug.
 * @param slug - stable identity seed for the single unit.
 * @param spec - the normalized objective the unit covers.
 * @returns the single-unit graph.
 */
export function singleUnitGraph(slug: string, spec: ObjectiveSpec): WorkGraph {
  const unit: WorkUnit = Object.freeze({
    id: WorkUnitId(`${slug}-wu-0`),
    objectiveContribution: spec.desiredOutcome,
    dependencySet: [],
    writeSurface: [],
    completionCriteria: [...spec.successCriteria],
  })
  return new WorkGraph([unit])
}
