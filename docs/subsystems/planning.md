# Planning

English | [中文](planning.zh.md)

The planner seam: one decomposition engine maps an objective to a correct-by-birth work graph. [`packages/planning/planning`](../../packages/planning/planning) declares the service and owns the pure graph core; [the LLM provider](../../packages/planning/planner-llm/README.md) is the model-backed planner agent; [the tool consumer](../../packages/planning/tool-planner/README.md) exposes it to the model. This page records the cross-package types and the generated service API.

Source: [`packages/planning/planning/src/index.ts`](../../packages/planning/planning/src/index.ts).

## Objective intake and work graphs

`normalizeObjective()` trims the outcome and deduplicates criteria; an empty outcome rejects. A `WorkGraph` validates at construction — non-empty units, unique ids, no dangling or self dependencies, acyclic — so `topologicalOrder()` (Kahn's algorithm with declaration-order tie-breaks) and `groupIntoPhases()` (dependency-depth phases) apply directly. `planConformance()` is the planner signature's structural criteria check; `singleUnitGraph()` is the conservative fallback: one unit covering the whole objective.

The engine contract is fail-closed: `proposePlan()` always returns a valid non-empty graph, a degraded decomposition reports `fellBack: true`, and an engine failure rejects rather than fabricating a plan. A request carrying a session lets the provider log its auxiliary model requests.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — this section is byte-identical in both language sides of the page. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxplanner--plannerengine-abstract-seam"></a>

### `ctx.planner` — `PlannerEngine` (abstract seam)

Abstract planner engine. Implementations decompose an objective into a correct-by-birth work graph — never an empty or half-built plan: a degraded or unparseable decomposition collapses to the conservative single unit and reports the fallback, and an engine failure rejects.

```ts cordis-catalog
/**
 * Propose a decomposition for one objective.
 * @param request - the objective, optional cancellation, and optional
 *   session recording the provider's auxiliary model requests.
 * @returns the accepted plan and whether it fell back to one unit.
 */
abstract proposePlan(request: PlanProposalRequest): Promise<PlanProposalResult>
```

Source: [`packages/planning/planning/src/index.ts:36`](../../packages/planning/planning/src/index.ts)
<!-- END GENERATED cordis-surface -->
