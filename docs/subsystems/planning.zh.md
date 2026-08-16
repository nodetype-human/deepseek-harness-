# 规划

[English](planning.md) | 中文

规划器接缝：一个分解引擎把目标映射为构造即正确的工作图。[`packages/planning/planning`](../../packages/planning/planning) 声明服务并拥有纯图核心；[LLM 提供方](../../packages/planning/planner-llm/README.md) 是模型驱动的规划器；[工具消费者](../../packages/planning/tool-planner/README.md) 把它暴露给模型。本页记录跨包类型与生成的服务 API。

源：[`packages/planning/planning/src/index.ts`](../../packages/planning/planning/src/index.ts)。

## 目标摄取与工作图

`normalizeObjective()` 修剪结果并去重判据；空结果会被拒绝。`WorkGraph` 在构造时校验——单元非空、id 唯一、依赖不悬空也不自引用、无环——因此 `topologicalOrder()`（Kahn 算法，按声明顺序打破平局）与 `groupIntoPhases()`（按依赖深度分阶段）可直接应用。`planConformance()` 是规划器签名的结构化判据检查；`singleUnitGraph()` 是保守回退：一个覆盖整个目标的单元。

引擎约定是失败即保守收敛：`proposePlan()` 总返回有效的非空图，退化的分解以 `fellBack: true` 上报，引擎失败会拒绝而不是伪造计划。携带会话的请求允许提供方记录其辅助模型请求。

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
