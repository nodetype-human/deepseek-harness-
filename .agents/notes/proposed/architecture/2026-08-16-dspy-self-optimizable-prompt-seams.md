# Agent Note: DSPy-style self-optimization seams for the prompt capability

Status: proposed

English | [中文](2026-08-16-dspy-self-optimizable-prompt-seams.zh.md)

## Problem

The signature capability shipped the declarative half of DSPy's "programming, not prompting" thesis — typed versioned signatures, catalogue variants with lineage, and composition roots that resolve prompts by signature — and deliberately stopped there: nothing in the converted packages rewards, ranks, or rewrites prompt text ([DSPy-style signature prompts and the planner agent as dsh plugins](../../implemented/architecture/2026-08-16-dspy-signature-planner-plugins.md)). The self-optimizable half of "Declarative Self-improving" is absent, and the tree shows the gap:

- The builtin catalogue carries competing variants staged explicitly for optimization — `agent.real_tools` v1–v4 with one-delta lineage, `agent.subagent`/`agent.planner` v1–v2, `query.refine` v1–v2 — yet `PromptCatalog.resolve()` serves the most recently registered variant, so registration order, not evidence, is the serving policy.
- `meta.rewrite`/`meta.restructure` and the whole `critic.*` family are registered with no consumer.
- No dataset type, no metric service, and no scored evidence exist: conformance verdicts grade output, but only `planner-llm` consumes them (self-heal), and DSH has no analogue of the legacy `RewardVector`.

The predecessor harness (`/home/arch/harness`) implemented exactly this half as a governed online loop — bandit variant selection, per-turn reward folds, model-authored child variants with lineage — and its research doc constrained the borrowable shape with four findings (P1–P4), of which P4 is already echoed in the 2026-08-16 alternatives: optimizer output may inform a catalogue version bump but never enters service as a loadable compiled artifact. The analysis behind this note is [the conversion analysis](../../../../research/converting-prompt-architecture-to-dspy-self-optimizable-conventions.md).

DSPy's self-optimizable convention is program + metric + dataset → optimizer → tuned parameters → persisted serving artifact. Following it here means building the missing seams under the capability-seam rules, with evidence in the session log and optimizer output as attributable catalogue rows.

## Proposal

Four consumer-side seams plus one generalization, staged so each stage ships independently. `prompt-signature` and `prompt-catalog` stay unchanged through Stage 2; per the prompt family README, selection and optimization policy belong to consumers.

Built so far: Stages 1–3 are implemented — `prompt-example`, `prompt-metric`, `prompt-selection`, and `prompt-optimizer` ship with full package suites. `planner-llm` resolves guidance through selection and folds a scored evidence sample per decomposition, logged as `prompt-evidence/sample`; the optimizer evolves variants through the staged meta prompts into lineage-tracked catalogue children with a bounded frontier and a self-referential rewriter fold, logging `prompt-optimizer/request`. Deferred to later rounds: durable evidence persistence, the curator loop that triggers evolution and rewriter folds, the critic-judge provider, file-inspecting checks, Stage 0 diagnostics, Stage 4, and the assertions generalization.

### Stage 0 — headroom pre-test

2026 evidence shows prompt optimization is a coin flip unless the task has exploitable output structure — a format the model can produce but does not default to. Each candidate signature gets a cheap headroom diagnostic before any optimizer investment. `agent.planner` is the first target: it already declares a required structured output (`criteria`), produces a conformance verdict, self-heals, and has staged v1/v2 variants.

### Stage 1 — evidence seams

New pure library `prompt-example` under `packages/prompt/`: branded `ExampleId`; an `Example` record pairing one signature id with canonical input fields and optional expected output fields; dataset containers with train/dev splits. Carried over from the legacy `PromptOptimizationPolicy`: a sample missing canonical inputs is rejected at fold time, fail-loud.

New capability seam `prompt-metric` — Service Definition plus providers plus consumers. A metric is `(example, prediction, trace?) → { score, feedback? }`; the `feedback` channel carries GEPA-style textual feedback, which conformance verdicts already convert into. First providers: a conformance metric (pure mapping of the structural verdicts) and a deterministic-check metric (`equals`/`contains`/`not-contains` checks over the prediction's output values, evaluated without a model call). Deferred providers: file-inspecting checks (need a filesystem owner) and an opt-in audited critic-judge metric consuming the dormant `critic.*` family under a fixed, logged verdict contract. Trace-aware scoring reads the session log under the model-visible ⟺ logged invariant; no new trace plumbing.

Evidence samples and scores append as session events. Persisting priors through the storage/session seam so they compound across sessions — the legacy mirror-and-hydrate pattern — is deferred; evidence is in-memory until that consumer exists.

### Stage 2 — selection seam

New consumer plugin `prompt-selection` implementing the explicit `resolve(signature, evidence): variant` step, porting the legacy selection discipline whose constants each encode a past failure:

- Maturity bar: a non-baseline variant needs at least 3 samples before it may be served; a single lucky sample never promotes.
- Deterministic UCB re-exploration (`c = 0.3`), a pure function of recorded counts with no RNG, re-samples a lagging variant once its optimistic bound clears the leader's mean — reproducible runs, no explore-then-commit dormancy, no wasted turns on clearly-worse variants.
- Selection margin 0.05: a prior keyed `signature@version` averages over whatever tasks the variant happened to draw, and task difficulty moves reward more than prompt tweaks do, so a bare argmax would spend noise as signal.
- Paired duels: one task run by both incumbent and challenger, trusted after 3 matched pairs — the only design that removes the difficulty confound rather than bounding it.
- Held-out slice: one task in four feeds only promotion confirmation, never selection priors; the gate binds once 2 held-out samples exist and stays silent below that, so evolution does not freeze before evidence accrues. This is the reward-hacking countermeasure: a variant promoted on the same stream that selected it is indistinguishable from one gaming it.
- Never serve an unproven non-baseline; an unknown signature fails closed.

Selection is session-sticky by default so a variant flip does not invalidate the system-prompt KV prefix mid-session; a flip is an explicit deployment choice, and every flip that changes served text emits a session event (model-visible ⟺ logged).

### Stage 3 — evolution seam

New capability seam `prompt-optimizer`: an explicit run spec — `compile(request)` naming the signature, metric, dataset, and evaluation-call budget. Budgets and bars are validated `Config` fields; no hardcoded tunables in the plugin. The first provider is reflective evolution: sample session traces, reflect on concrete failures, and propose child variants through the staged `meta.rewrite` (incremental) and `meta.restructure` (structural, plateau-only) prompts. Carried over from the legacy loop: one delta per child so reward stays attributable (the builtin v3→v4 batching variant is the exemplar); a child registers as a new catalogue version with a `parentVersion` edge; the rewriter is rewarded by the clamped child-vs-parent prior delta (the self-referential fold); a frontier cap bounds live contending variants per signature, counting the live frontier rather than lifetime births so a signature that spent its budget on failures can still evolve.

Optimizer output enters service only as catalogue rows: evidence for a version bump, never a loadable artifact. The P4 refusal recorded by the 2026-08-16 note stays intact, enforced by a gate test rejecting any foreign prompt source.

### Stage 4 — research lane

Bayesian instruction proposal (MIPROv2-style), a governed demonstration corpus (legacy P1; `PromptDef` grows an optional demos field only at this stage), and LM-judge default objectives. Each stays NOVEL-UNPROVEN until Stages 1–3 demonstrate stable gains.

### Assertions generalization

Lift the planner's conformance self-heal into a declarative per-signature retry policy — bounded attempts plus demand template declared on the definition — so any future call site gets assertion behavior without reimplementing it. Small; precedes the optimizer work.

## Alternatives considered

**Adopt DSPy proper (Python) behind the Python SDK.** Rejected for the same reason the 2026-08-16 note rejected it: compile→save→load artifacts bypass catalogue versioning and provenance — and a foreign runtime for what is four TypeScript seams buys nothing.

**Offline batch compiler first (MIPROv2/GEPA-style).** Rejected as the starting point: DSH's per-signature scored turns are a low-sample regime with no batch dataset yet, and offline optimizers are the wrong shape for it. Offline reflective runs return at Stage 3 as headless-profile evolution over accumulated traces.

**Selection inside `PromptCatalog`.** Rejected: the prompt family README assigns selection and optimization policy to consumers; the registry stays a pure effect-owned store, and selection policy evolves independently of catalogue mechanics — the capability-seam split rule.

**Score-only or abstract-critique loops (OPRO/Self-Refine style).** Rejected: 2026 evidence (MAGE) shows failure-grounded reflection is the ingredient that works; score-only and abstract-critique loops fail to improve prompts. The staged meta prompts are already failure-grounded.

**A learned or adaptive judge metric as the objective.** Rejected as the default: proxy-metric hazard — an optimized system is only as safe as the metric it optimizes. Judge prompts stay fixed, audited, and opt-in until a Stage 4 evidence base exists.

**Keep variants hand-A/B'd and ship nothing.** Rejected: the staged variants and dormant meta/critic prompts are dead weight without a loop, hand A/B cannot run matched-task duels at session scale, and the catalogue's lineage machinery was built for exactly this loop.

## Acceptance criteria

Per stage, observable state:

1. Stage 1: `prompt-metric` mounts in a REAL composition; planner conformance scores and evidence samples appear as session events; the canonical-inputs gate rejects a malformed sample with a typed error; no serving behavior changes.
2. Stage 2: `prompt-selection` resolves the `agent.planner` variant from evidence; tests prove an unproven non-baseline is never served, an unknown signature fails closed, held-out rewards never reach a selection prior, and every served-text flip emits a session event; keyless snapshots pin the served text.
3. Stage 3: evolved children carry `parentVersion`, pass a one-delta lineage test, and persist an evidence trail; promotion requires held-out confirmation while ≥2 held-out samples exist; the frontier cap binds; the rewriter's delta fold is tested.
4. All stages: unit, e2e, and snapshot coverage per testing policy; package invariants registered; README Model Experience sections complete; `PromptDef` schema unchanged before Stage 4; a gate test rejects loadable-artifact prompt sources.

## Risks

- Reward hacking and Goodhart drift: the held-out slice, paired duels, and promotion margin are the carried countermeasures; the residual proxy-metric hazard is accepted under fixed, audited metrics.
- Loop stability: coupled stochastic signals amplify variance; optimization runs report stability across seeds, not peak accuracy.
- Low data: below roughly 30 scored samples per signature a fixed scaffold beats an optimizer; Stage 2 precedes Stage 3 for this reason, and evolution budgets are bounded by Config.
- Evaluation cost: target-model calls are the scarce budget; per-run caps are validated Config fields.
- KV-cache churn: a variant flip invalidates the system-prompt prefix; session-sticky selection is the default.
- Provenance erosion: a variant without attribution (`parentVersion` plus evidence trail) stays unpromotable, fail-closed — attribution is load-bearing, not incidental.
- Reward source: DSH has no `RewardVector` analogue; the shipped loop folds the planner's structural conformance verdict as its first reward source, with critic verdicts and file-inspecting checks arriving alongside their consumers.
