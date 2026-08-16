# System Prompt Assembly

English | [中文](system-prompt.zh.md)

The [system-prompt package](../../packages/core/system-prompt) owns the data exchanged between prompt contributors and one assembly call. The package [README](../../packages/core/system-prompt/README.md) documents registration, ordering, scoping, and rendering behavior; this page records the exact cross-package types that plugins implement or pass.

Source: [`packages/core/system-prompt/src/index.ts`](../../packages/core/system-prompt/src/index.ts).

## Assembly context

`AssembleContext` identifies the scope layer one assembly resolves and may carry the explicit control signal for that request. It is merge-extensible: `dsh-agent` adds the optional live `agent` field, and `assembleContextFor(agent, signal)` sets the explicit fields together. A bare assembly has neither scope nor signal.

```ts type-equiv
/** Merge-extensible context for one prompt assembly. */
interface AssembleContext {
  /**
   * Scope whose providers and waterfall listeners participate. When absent,
   * only global providers and subject-less listeners participate.
   */
  scope?: ScopeKey
  /** Explicit control signal for the turn that requested this assembly, when any. */
  signal?: AbortSignal
}
```

## Tool-provider result

`ToolProviderResult.schemas` is the model-visible set for the current assembly. `knownNames` is the provider's pre-restriction name universe used to distinguish a configured-name typo from a known tool that is deliberately hidden in this scope.

```ts type-equiv
/** Tool schemas visible in one assembly and their pre-restriction name set. */
interface ToolProviderResult {
  /** The schemas this provider contributes to THIS assembly. */
  readonly schemas: readonly ToolSchema[]
  /** The pre-restriction name universe for config validation (defaults to `schemas`' names). */
  readonly knownNames?: readonly string[]
}
```

## Prompt sections

`PromptSection` is a readonly same-process registration contract. Its text may be static or resolved from the current assembly context. One effective `complete` section becomes the sole prompt section after cooperative assembly.

```ts type-equiv
/** One contributed section of the system prompt (registry input). */
interface PromptSection {
  /** Unique name — a duplicate registration throws (see {@link SystemPrompt.section}). */
  readonly name: string
  /**
   * Sections are concatenated in ascending order. Convention: `-100` is the
   * harness identity, `0` the deployment persona, tool guidance uses 100–199;
   * other negative orders also render before the persona.
   */
  readonly order: number
  /**
   * Static text or a provider evaluated at each assembly with that assembly's
   * {@link AssembleContext}. The text may reference `{{variable}}`s — they are
   * interpolated later, by {@link renderPrompt}.
   */
  readonly text: string | ((context: AssembleContext) => string)
  /**
   * Treat this contribution as the complete system prompt. Assembly still
   * runs the cooperative waterfall so tools, contexts, and variables can be
   * resolved, then restores this exact section as the sole prompt section.
   * More than one effective complete section makes assembly fail.
   */
  readonly complete?: boolean
}
```

## Dynamic prompt context

`PromptContext` is the cache-safe counterpart to `PromptSection`. The assembly resolves and orders these contributions, while agent-loop logs their complete current snapshot after retained model history only when it changed or compaction removed it.

```ts type-equiv
/** Dynamic model context materialized as a durable user-role snapshot. */
interface PromptContext {
  /** Unique name — a duplicate registration throws (see {@link SystemPrompt.context}). */
  readonly name: string
  /** Contexts are joined in ascending order. */
  readonly order: number
  /** Static text or a provider evaluated for each assembly. Empty text contributes nothing. */
  readonly text: string | ((context: AssembleContext) => string)
}
```

## Prompt metrics

`PromptMetricRegistry` (`ctx.promptMetrics`) holds named scoring functions over signature-linked evidence samples; evaluation and optimization resolve their objective there so both name the same metric. A metric grades one `MetricSample` — signature, example, prediction — into a `MetricScore` whose optional feedback text a reflective optimizer consumes alongside the score.

```ts type-equiv
/** Opaque identity of one registered metric. */
type MetricName = Branded<'MetricName'>
```

```ts type-equiv
/** One named metric registration. */
interface MetricSpec {
  /** The metric's registry identity. */
  readonly name: MetricName
  /** The scoring function. */
  readonly metric: PromptMetric
}
```

```ts type-equiv
/**
 * A scoring function over one graded unit. Synchronous providers return the
 * score directly; model-backed judges may return a promise.
 */
type PromptMetric = (sample: MetricSample) => MetricScore | Promise<MetricScore>
```

```ts type-equiv
/** The graded unit: one example, one prediction, the contract both claim. */
interface MetricSample {
  /** The signature the sample and prediction belong to. */
  readonly signature: PromptSignature
  /** The scored task sample. */
  readonly example: Example
  /** The produced output under measurement. */
  readonly prediction: Prediction
}
```

```ts type-equiv
/**
 * One metric outcome: a score in [0, 1] plus optional textual feedback a
 * reflective optimizer consumes alongside the score.
 */
interface MetricScore {
  /** The outcome score, 0 (failed) to 1 (fully satisfied). */
  readonly score: number
  /** Optional textual feedback naming what the score reflects. */
  readonly feedback?: string
}
```

## Variant selection

`PromptSelection` (`ctx.promptSelection`) folds scored samples into per-variant evidence and serves the variant the evidence promotes. Samples carry a deterministic task identity so matched tasks pair across variants; held-out tasks never feed selection priors.

```ts type-equiv
/** One scored sample attributed to the variant that was served for the task. */
interface EvidenceSample {
  /** Signature the sample belongs to. */
  readonly signature: SignatureId
  /** The exact served variant the score is attributed to. */
  readonly version: string
  /** Task identity pairing this sample across variants. */
  readonly taskId: TaskId
  /** The metric score in [0, 1]. */
  readonly score: number
}
```

```ts type-equiv
/** Why the bandit serves the chosen variant. */
type SelectionReason =
  /** The shipped default: no promotable challenger earned the margin. */
  | 'baseline'
  /** The highest matured prior cleared the margin over the baseline. */
  | 'exploit'
  /** The challenger won matched-task duels against the incumbent. */
  | 'duel'
  /** A lagging matured variant's optimistic bound cleared the leader's mean. */
  | 're-explore'
```

```ts type-equiv
/** One selection outcome: the served variant against its baseline. */
interface SelectionDecision {
  /** The variant to serve. */
  readonly served: PromptDef
  /** The shipped default the challenger displaced, or the served variant itself. */
  readonly baseline: PromptDef
  /** Why the served variant won. */
  readonly reason: SelectionReason
}
```

```ts type-equiv
/** One variant's evidence as the selection service reports it. */
interface VariantEvidence {
  /** The variant's version. */
  readonly version: string
  /** Samples folded into the prior. */
  readonly count: number
  /** Samples held back from the prior. */
  readonly heldOutCount: number
  /** The mean of folded scores; absent without samples. */
  readonly prior?: number
}
```

## Prompt evolution

`PromptOptimizer` (`ctx.promptOptimizer`) mutates a signature's catalogue variant into a lineage-tracked child through one auxiliary model call steered by the staged meta prompts; optimizer output enters service only as catalogue rows. `foldRewriterReward` scores the rewriter by the improvement its child achieved.

```ts type-equiv
/** The mutation operator: incremental wording or structural recomposition. */
type EvolveMode = 'rewrite' | 'restructure'
```

```ts type-equiv
/** One request to evolve a signature's variant. */
interface EvolveRequest {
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
```

```ts type-equiv
/** One evolve outcome: the registered child against its parent. */
interface EvolveResult {
  /** The registered child variant. */
  readonly child: PromptDef
  /** The variant the child derives from. */
  readonly parent: PromptDef
  /** The one-line rationale the rewriter supplied. */
  readonly rationale: string
}
```

```ts type-equiv
/** The inputs one rewriter-reward fold is computed from. */
interface RewriterRewardRequest {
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
```

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — this section is byte-identical in both language sides of the page. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxpromptcatalog--promptcatalog"></a>

### `ctx.promptCatalog` — `PromptCatalog`

Registry of signature-linked prompts. Every contribution is a Cordis effect that unwinds with its registering fiber; duplicate name+version pairs and duplicate family names throw. Lookups read the composed catalogue in registration order: family prompts first in family order, then standalone defs.

```ts cordis-catalog
/**
 * Register one standalone prompt definition outside any family. A duplicate
 * name+version pair throws.
 * @param def - the signature-linked prompt to register.
 * @returns the exact Cordis effect disposer.
 */
register(def: PromptDef): () => void

/**
 * Register one prompt family; every prompt in the family is attributed to
 * it. A duplicate family name or any duplicate name+version pair throws
 * without registering the rest.
 * @param family - the named family to register.
 * @returns one disposer withdrawing the whole family.
 */
registerFamily(family: PromptFamily): () => void

/**
 * Every registered prompt, detached, in registration order.
 * @returns a fresh array over the registered definitions.
 */
catalog(): PromptDef[]

/**
 * Every registered family with its prompts, detached, in registration order.
 * Standalone defs are not part of any family.
 * @returns a fresh family list.
 */
families(): PromptFamily[]

/**
 * Resolve a prompt by name; when a signature has several variants this
 * returns the first registered (the baseline).
 * @param name - signature name to resolve.
 * @returns the baseline definition, or `undefined` when unknown.
 */
byName(name: SignatureId | string): PromptDef | undefined

/**
 * Every variant of one signature, in registration order — the candidate set
 * a prompt-optimization loop selects from.
 * @param name - signature name to collect.
 * @returns a fresh array of that signature's variants.
 */
variants(name: SignatureId | string): PromptDef[]

/**
 * Resolve one exact variant by name and version.
 * @param name - signature name to resolve.
 * @param version - exact version to resolve.
 * @returns the matching definition, or `undefined` when unknown.
 */
variant(name: SignatureId | string, version: string): PromptDef | undefined

/**
 * The parentage chain of one variant from itself up to its baseline (root
 * last), following `parentVersion` edges. A variant with no parent yields
 * just itself; an unknown start yields an empty chain.
 * @param name - signature name to walk.
 * @param version - variant version to start from.
 * @returns the chain, itself first.
 */
ancestry(name: SignatureId | string, version: string): PromptDef[]

/**
 * Resolve one signature's serving variant: the exact version when supplied,
 * otherwise the most recently registered variant.
 * @param name - signature name to resolve.
 * @param version - optional exact version.
 * @returns the resolved definition, or `undefined` when unknown.
 */
resolve(name: SignatureId | string, version?: string): PromptDef | undefined
```

Source: [`packages/prompt/prompt-catalog/src/index.ts:57`](../../packages/prompt/prompt-catalog/src/index.ts)

<a id="ctxpromptmetrics--promptmetricregistry"></a>

### `ctx.promptMetrics` — `PromptMetricRegistry`

Registry of named prompt metrics. Duplicate names throw; lookups resolve the live registrations in registration order.

```ts cordis-catalog
/**
 * Register one metric. A duplicate name throws.
 * @param spec - the named metric to register.
 * @returns the exact Cordis effect disposer.
 */
register(spec: MetricSpec): () => void

/**
 * Every registered metric, detached, in registration order.
 * @returns a fresh array over the registered specs.
 */
metrics(): MetricSpec[]

/**
 * Resolve one metric by name.
 * @param name - metric name to resolve.
 * @returns the matching spec, or `undefined` when unknown.
 */
resolve(name: MetricName | string): MetricSpec | undefined
```

Source: [`packages/prompt/prompt-metric/src/registry.ts:32`](../../packages/prompt/prompt-metric/src/registry.ts)

<a id="ctxpromptoptimizer--promptoptimizer"></a>

### `ctx.promptOptimizer` — `PromptOptimizer`

The optimizer engine. Evolution is one auxiliary model call per child: guidance resolves from the staged meta signatures (built-in fallback when uncatalogued), the child registers as a new catalogue version with a `parentVersion` edge, and the contending frontier refuses to grow past its cap.

```ts cordis-catalog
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
async evolve(request: EvolveRequest): Promise<EvolveResult>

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
foldRewriterReward(request: RewriterRewardRequest): { delta: number; score: number } | undefined
```

Source: [`packages/prompt/prompt-optimizer/src/index.ts:283`](../../packages/prompt/prompt-optimizer/src/index.ts)

<a id="ctxpromptselection--promptselection"></a>

### `ctx.promptSelection` — `PromptSelection`

The selection service. Evidence folds through PromptSelection.record, serving resolves through PromptSelection.select; both are pure functions of the recorded samples and the validated policy, so equal evidence always selects the equal variant.

```ts cordis-catalog
/**
 * Fold one scored sample into its variant's evidence. The variant must
 * exist in the catalogue, the score must lie in [0, 1], and the task
 * identity must be valid — a malformed sample throws rather than
 * corrupting the priors it would feed.
 * @param sample - the scored sample attributed to the served variant.
 * @returns whether the sample's task landed in the held-out slice.
 */
record(sample: EvidenceSample): { heldOut: boolean }

/**
 * Resolve the variant one signature serves under the recorded evidence.
 * The first-registered variant is the baseline; a challenger displaces it
 * only through the duel, margin, or re-exploration rules, and a signature
 * without catalogue variants yields `undefined` so the consumer fails
 * closed. When a session is supplied, a change of served variant appends a
 * `prompt-selection/flip` event before the new variant takes effect.
 * @param signature - signature to resolve.
 * @param session - optional session receiving flip records.
 * @returns the served variant, its baseline, and the reason; `undefined`
 * when the catalogue holds no variant for the signature.
 */
select(signature: SignatureId | string, session?: Session): SelectionDecision | undefined

/**
 * The recorded evidence of one signature's variants.
 * @param signature - signature to summarize.
 * @returns per-variant summaries in first-record order, or `undefined`
 * without recorded samples.
 */
evidenceFor(signature: SignatureId | string): VariantEvidence[] | undefined
```

Types: [Session](session.md)

Source: [`packages/prompt/prompt-selection/src/index.ts:53`](../../packages/prompt/prompt-selection/src/index.ts)

<a id="ctxsystemprompt--systemprompt"></a>

### `ctx.systemPrompt` — `SystemPrompt`

Registry service for the prompt inputs assembled before each model step.

```ts cordis-catalog
/**
 * Register an ordered prompt section in the calling context's scope. A scoped
 * section shadows a global section with the same name; duplicates within one
 * layer and non-finite orders throw. Registration and disposal emit
 * `system-prompt/change`.
 * @param section - the section to register.
 * @returns the exact Cordis effect disposer.
 */
section(section: PromptSection): () => void

/**
 * Register ordered dynamic context in the calling context's scope. Scoped
 * entries shadow global entries with the same name.
 * @param context - the context contribution to register.
 * @returns the exact Cordis effect disposer.
 */
context(context: PromptContext): () => void

/**
 * Suppress every dynamic runtime-context contribution in the calling
 * context's scope without changing the services that own or enforce those
 * facts. Multiple suppressors remain independently disposable.
 * @returns the exact Cordis effect disposer.
 */
suppressRuntimeContext(): () => void

/**
 * Register a tool-schema provider in the calling context's scope. Global and
 * matching scoped providers both contribute; returning the reserved
 * {@link TOOL_ORDER_REST} name makes assembly fail.
 * @param provider - evaluated for each assembly with its context.
 * @returns the exact Cordis effect disposer.
 */
tools(provider: (context: AssembleContext) => ToolProviderResult): () => void

/**
 * Register a prompt variable in the calling context's scope. Scoped values
 * shadow globals; invalid or duplicate names throw. A provider may return
 * `undefined`, but rendering a section that references that value then fails.
 * @param name - the `[a-z][a-z0-9_]*` reference name.
 * @param provider - evaluated for each assembly.
 * @returns the exact Cordis effect disposer.
 */
variable(name: string, provider: (context: AssembleContext) => string | undefined): () => void

/**
 * Assemble global and scoped providers, detach tool parameters, apply
 * canonical ordering, then run the assembly waterfall. Scoped sections and
 * variables shadow globals. The returned waterfall value is authoritative
 * except that an effective complete section is restored afterwards as the
 * sole prompt section.
 * @param context - the optional scope and plugin-defined assembly fields.
 * @returns the post-waterfall assembly with any complete prompt enforced.
 */
async assemble(context: AssembleContext = {}): Promise<PromptAssembly>
```

Source: [`packages/core/system-prompt/src/index.ts:338`](../../packages/core/system-prompt/src/index.ts)

<a id="prompt-catalog-events"></a>

### `prompt-catalog/*` events

<a id="prompt-catalogchange--emit"></a>

#### `prompt-catalog/change` — emit

Emitted when any catalogue registration is added or withdrawn.

```ts cordis-catalog
/**
 * Emitted when any catalogue registration is added or withdrawn.
 * @mode emit
 */
'prompt-catalog/change'(): void
```

Source: [`packages/prompt/prompt-catalog/src/index.ts:23`](../../packages/prompt/prompt-catalog/src/index.ts)

<a id="prompt-metric-events"></a>

### `prompt-metric/*` events

<a id="prompt-metricchange--emit"></a>

#### `prompt-metric/change` — emit

Emitted when any metric registration is added or withdrawn.

```ts cordis-catalog
/**
 * Emitted when any metric registration is added or withdrawn.
 * @mode emit
 */
'prompt-metric/change'(): void
```

Source: [`packages/prompt/prompt-metric/src/registry.ts:24`](../../packages/prompt/prompt-metric/src/registry.ts)

<a id="system-prompt-events"></a>

### `system-prompt/*` events

<a id="system-promptassemble--waterfall"></a>

#### `system-prompt/assemble` — waterfall

Expert waterfall over the assembled sections, contexts, tools, and variables. Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): scoped listeners receive only that scope's assemblies. The returned value is authoritative. A supplied signal controls only this explicit assembly request and must not be retained to control later turns. A registered complete section is restored after this waterfall, so listeners cannot add to or replace that scope's system prompt.

```ts cordis-catalog
/**
 * Expert waterfall over the assembled sections, contexts, tools, and variables.
 * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): scoped listeners
 * receive only that scope's assemblies. The returned value is authoritative.
 * A supplied signal controls only this explicit assembly request and must not
 * be retained to control later turns. A registered complete section is
 * restored after this waterfall, so listeners cannot add to or replace
 * that scope's system prompt.
 * @param assembly - the mutable assembly built from registered providers.
 * @param context - the caller's per-assembly context.
 * @mode waterfall
 */
'system-prompt/assemble'(this: Scoped<SystemPrompt>, assembly: PromptAssembly, context: AssembleContext, next: () => Promise<PromptAssembly>): Promise<PromptAssembly>
```

Types: [Scoped](scope.md)

Source: [`packages/core/system-prompt/src/index.ts:31`](../../packages/core/system-prompt/src/index.ts)

<a id="system-promptchange--emit"></a>

#### `system-prompt/change` — emit

Emitted when any prompt provider changes. This registry notification is unfiltered because a global change affects every scope.

```ts cordis-catalog
/**
 * Emitted when any prompt provider changes. This registry notification is
 * unfiltered because a global change affects every scope.
 * @mode emit
 */
'system-prompt/change'(): void
```

Source: [`packages/core/system-prompt/src/index.ts:37`](../../packages/core/system-prompt/src/index.ts)
<!-- END GENERATED cordis-surface -->
