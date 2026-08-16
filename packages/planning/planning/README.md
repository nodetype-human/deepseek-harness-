# @deepseek-ai/dsh-planning

Planning Service Definition (`ctx.planner`) and the pure work-graph core. One decomposition engine maps an objective to a correct-by-birth {@link DecompositionPlan}; providers implement {@link PlannerEngine}, consumers call `proposePlan()`.

## Pure core

- `normalizeObjective(outcome, criteria)` — trim, deduplicate; an empty outcome rejects.
- `WorkGraph` — construction validates non-empty units, unique ids, no dangling or self dependencies, and acyclicity; `topologicalOrder()` is Kahn's algorithm with declaration-order tie-breaks.
- `groupIntoPhases(graph)` — dependency-depth phases, declaration order inside a phase.
- `planConformance(graph)` — the planner signature's structural criteria check: `fail` when any unit carries no non-blank criterion, `pass` when every unit does, `not-applicable` for an empty graph.
- `singleUnitGraph(slug, spec)` — the conservative no-bet graph: one unit covering the whole objective.

## Service contract

`PlannerEngine.proposePlan(request)` returns `{ plan, fellBack }`. The contract is fail-closed: a plan is always a valid non-empty graph; a degraded decomposition collapses to the single unit with `fellBack: true`; an engine failure rejects rather than fabricating a plan. `request.session` lets a provider log its auxiliary model requests to the calling session.

## Design notes

- Plans are typed values, not bags of strings: the graph is correct-by-birth, so scheduling applies directly.
- The engine owns generation; criteria enrichment, unit execution, and replan policy are consumers.

## Model Experience

None, as the definition and pure core register no prompt or schema; the loaded planner provider and the planner tool own any model-visible text.

#### KV Cache effect

None, as the package issues no model requests and invalidates no prefix any consumer already holds.

## Known Limitations and Deferred Work

- **No replan policy** — the legacy governed-replan objective-change function has no consumer in this harness yet; it lands with the first durable plan state that would need it.
