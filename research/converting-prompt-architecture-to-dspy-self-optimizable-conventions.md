# Converting the DSH Prompt Architecture to DSPy Self-Optimizable Conventions — Analysis

Analysis only, August 2026; no code changed. Companion to [the research digest](declarative-self-optimizable-prompt-engineering.md). This analyzes what it would take for DeepSeek Harness (DSH) to follow DSPy's *self-optimizable* conventions, grounded in three records: the current `packages/prompt/` + `packages/planning/` source, the implemented Agent Note [DSPy-style signature prompts and the planner agent as dsh plugins](../.agents/notes/implemented/architecture/2026-08-16-dspy-signature-planner-plugins.md), and the predecessor harness's implemented optimization loop plus its research doc (`/home/arch/harness/RESEARCH-dspy-prompting-vs-harness-prompt-architecture.md`, `crates/harness-host/src/prompt_optimizer.rs`).

## 1. Short answer

DSH already follows DSPy's *declarative* conventions: typed, versioned signatures; prompts as catalogue data with variant lineage; composition roots that resolve prompts by signature instead of hardcoding text. What DSH deliberately does not have is the other half of "Declarative Self-improving": no metric, no dataset, no optimizer, no evidence-gated selection. The 2026-08-16 note records that deferral explicitly — the legacy prompt-optimization/curator loop (reward priors, duels, `meta` execution) was not converted, and "variant selection stays consumer policy: nothing in the converted packages rewards, ranks, or rewrites prompt text."

So "convert to DSPy self-optimizable conventions" means building four missing seams — Example/metric, optimizer, evidence-gated selection, and durable evidence — under DSH's capability-seam rules, while keeping the one refusal the conversion was founded on (legacy P4, echoed in the 2026-08-16 alternatives): optimizer output enters the serving surface only as attributable, versioned catalogue rows, never as loadable compiled artifacts.

The predecessor harness already implemented exactly this shape (an online, governed bandit-with-evolution loop, ~2,800 lines in `prompt_optimizer.rs`), so the conversion is primarily a re-implementation on Cordis seams with institutional knowledge carried over, not new research.

## 2. DSPy's self-optimizable conventions, enumerated

From the DSPy paper, dspy.ai docs, and the digest's sources:

| # | Convention | Content |
|---|---|---|
| C1 | Programmable call sites | Every LM call is a module over a signature; the program is the composition |
| C2 | Instructions are data | Instruction text lives as a rewritable parameter, not source prose |
| C3 | Adapter separation | Rendering signature+fields+demos into messages (and parsing back) is a separate, swappable layer |
| C4 | Metric | `(example, prediction, trace?) → score` (+ optional textual feedback in GEPA); required for both evaluation and optimization |
| C5 | Datasets | `Example` records with train/dev splits are first-class inputs |
| C6 | Swappable optimizers | BootstrapFewShot / MIPROv2 / GEPA / SIMBA take program + metric + data and tune instructions and/or demos |
| C7 | Compile once, save, reload | Optimized parameters persist as artifacts; serving is cheap and attributable |
| C8 | Assertions | Declarative constraints on outputs drive retry/self-refinement at run time |
| C9 | Documented heuristics | Demo tuning overfits, instruction tuning generalizes; the developer chooses the optimizer; no auto-selection |

## 3. Where DSH stands today

Evidence from the current source:

| Convention | DSH state | Grounding |
|---|---|---|
| C1 | Partial. Two consumers resolve from the catalogue: `planner-llm` (`agent.planner`, with built-in fallback) and `prompt-catalog-section` (any signature as a system-prompt section). No `cordis.yml` in the tree mounts the section plugin, and the agent loop's other model-facing text is not signature-driven | `packages/planning/planner-llm/src/index.ts` `resolveInstruction()`; `packages/prompt/prompt-catalog-section/src/index.ts` |
| C2 | Yes. `PromptDef.text` is versioned with `parentVersion` lineage; the builtin families carry competing variants staged for optimization (`agent.real_tools` v1–v4, `agent.subagent` v1–v2, `agent.planner` v1–v2, `query.refine` v1–v2), with comments naming them duel hypotheses | `packages/prompt/prompt-signature/src/types.ts`; `packages/prompt/prompt-catalog-builtin/src/families.ts` |
| C3 | Absent. There is no adapter seam; the fulfilling text is hand-written and signature fields are check-only — they grade produced output but are never rendered into the prompt | `prompt-signature/src/conformance.ts` (checks only); builtin `text` strings |
| C4 | Partial. Structural conformance verdicts (`pass`/`warning`/`fail`/`not-applicable`) exist and `planner-llm` self-heals on `fail`. No metric service, no trace-aware scoring, and the `critic.*` prompts are registered but unconsumed | `conformance.ts`; `planner-llm` criteria self-heal; no consumers of `critic.criterion` anywhere in `packages/` |
| C5 | Absent. No Example/dataset types | — |
| C6 | Absent. `meta.rewrite`/`meta.restructure` are registered prompts with no consumer; no code rewards, ranks, or rewrites | `families.ts`; 2026-08-16 note, Consequences |
| C7 | Partial. The catalogue is a versioned artifact store (`variants()`, `ancestry()`, `variant()`), but `resolve()` serves the most recently registered variant — registration order, not evidence, is the selection policy; no priors persist | `packages/prompt/prompt-catalog/src/index.ts` |
| C8 | Partial, one call site. The planner's typed-criteria self-heal is the Assertions analogue; it is local to `planner-llm`, not a declarative per-signature policy | `planner-llm/src/index.ts` |

Repo constraints that shape any conversion: capability seams are complete (Service Definition + providers + consumers); registrations are Cordis effects; model-visible ⟺ logged (every optimizer-influenced serving decision needs a session event); no hardcoded tunables in plugins (budgets and bars are validated `Config` fields); explicit `resolve(request): Spec` over hidden defaults; misconfiguration fails loud; branded ids cross boundaries.

## 4. Conversion design, seam by seam

Proposed topology, all under `packages/prompt/` except where noted, following the family README's deferral ("Selection and optimization policy belong to consumers, not to this family") — the signature and catalogue packages stay pure registries; everything new is consumer-side capability:

### 4.1 Examples and datasets (C5)

New pure library `prompt-example`: branded `ExampleId`, an `Example` record (signature id + canonical input fields + optional expected output fields + provenance), and dataset containers with train/dev splits. Carry over the legacy `PromptOptimizationPolicy` gate verbatim in spirit: **reject samples missing canonical inputs** — a reward fold fed by malformed samples corrupts every prior downstream.

### 4.2 Metrics (C4)

New capability seam `prompt-metric`: Service Definition `ctx.promptMetric` as a registry of named metrics; a metric is `(example, prediction, trace?) → { score, feedback? }`. The `feedback` channel is deliberate: GEPA-style reflective optimizers consume textual feedback per call site, and DSH's conformance machinery already produces structured verdicts that convert to it. First providers:

- **Conformance metric** — `checkConformanceFields` verdicts mapped to scores; pure, deterministic, free.
- **Critic-judge metric** — consumes the dormant `critic.criterion`/`critic.author`/`critic.negotiator` prompts; an LM-judge is the legacy doc's NOVEL-UNPROVEN territory, so it starts opt-in and audited (fixed judge prompt, logged verdicts), never the default objective.
- **Deterministic-check metric** — `critic.author`-style file checks (path + contains/not-contains) evaluated without a model call; the cheapest trustworthy signal.

Trace-awareness falls out of the harness rather than new plumbing: model-visible ⟺ logged means a metric can score intermediate calls from the session log, which is the GEPA/Trace insight applied to existing data.

### 4.3 Selection (C7, the bandit)

New plugin `prompt-selection`: the explicit `resolve(signature, evidence): variant` step that replaces "last registered wins." Port the legacy `PromptOptimizer::select` discipline, because each constant encodes a past failure:

- **Maturity bar** (`MIN_SAMPLES = 3`): a single lucky sample never promotes.
- **Deterministic UCB re-exploration** (`c = 0.3`, pure function of recorded counts, no RNG): fixes explore-then-commit dormancy while not wasting turns on clearly-worse variants; keeps runs reproducible.
- **Selection margin** (`0.05`): task difficulty moves reward more than prompt tweaks do; a bare argmax spends noise as signal. Only paired duels remove the confound — the margin bounds the damage until then.
- **Paired duels** (`MIN_PAIRS = 3`): one task run by both incumbent and challenger; the matched-task comparison the margin heuristic approximates.
- **Held-out slice** (1 task in 4 never feeds selection priors, only confirms promotion; gate binds at ≥2 held-out samples): the reward-hacking countermeasure — a variant promoted on the same stream that selected it is indistinguishable from one gaming it.
- **Never an unproven non-baseline; unknown signature fails closed.**

Selection stays consumer policy per the family README; the catalogue gains nothing but consumers.

### 4.4 Optimizer (C6, evolution first)

New capability seam `prompt-optimizer`: Service Definition with an explicit run spec (`compile(request): OptimizationRun` — signature, metric, dataset, budget); providers:

- **Reflective evolution** (first): consumes full session traces, reflects on failures, proposes child variants through the already-staged `meta.rewrite` (incremental) and `meta.restructure` (structural, plateau-only) prompts. Carry over: one-delta-per-child lineage (reward stays attributable — the builtin v3→v4 batching variant is the exemplar), child registered as a new catalogue version with `parentVersion`, rewriter rewarded by clamped child-vs-parent prior delta (self-referential, SePO-style), and a **frontier cap** on contending variants bounding runaway self-extension (cap the live frontier, not lifetime births, or a signature that spent its budget on failures can never evolve again).
- **Bayesian instruction proposal** (MIPROv2-style, later): NOVEL-UNPROVEN for this tree in the legacy framing; deferred until the online loop proves out.
- **Demo injection** (legacy P1, later): a governed demonstration corpus harvested from conformance-passing transcripts, persisted through the same admitted path as priors; `PromptDef` would grow an optional demos field only at this stage.

Every optimizer-authored text enters service the same way a human-authored one does: as a catalogue row with lineage. That is the P4 line held: optimizer output is *evidence for a version bump*, never a loadable artifact.

### 4.5 Durable evidence and logging

Priors, duel outcomes, and promotion decisions persist through the storage/session seam (the legacy mirror-onto-governed-Candidate + hydrate-next-session pattern), so priors compound across sessions instead of re-deriving. Two logging obligations: every selection that changes served text emits a session event (model-visible ⟺ logged), and optimizer runs log their metric budget consumption. Mid-session variant flips invalidate the system-prompt KV prefix — `prompt-catalog-section` resolves at every assembly, so flips are live; the selection plugin's Config should offer a session-sticky mode (resolve once per session) as the default, flips on demand.

### 4.6 Assertions generalization (C8)

Lift the planner's conformance self-heal into a declarative per-signature retry policy (optional field on `PromptDef`/signature: max self-heal attempts + demand template), so future call sites get assertion behavior without reimplementing it. This is small, precedes the optimizer work, and matches DSPy Assertions' compile-time + inference-time duality.

## 5. Concept mapping, DSPy → DSH

| DSPy concept | Proposed DSH realization |
|---|---|
| Signature | `PromptSignature` (exists, unchanged) |
| Module call site | catalogue-resolving consumers (planner-llm today; section plugin + future auxiliary-call sites) |
| Adapter | system-prompt assembly + `prompt-catalog-section`; field-rendering adapter deliberately deferred (fields stay check-only until a consumer needs generated field prose) |
| Metric | `prompt-metric` registry; conformance/critic/check providers |
| Example/devset | `prompt-example` with canonical-inputs gate |
| Optimizer | `prompt-optimizer` seam; reflective-evolution provider first |
| compile() → save() → load() | run spec → evidence-gated child variant registered in catalogue → served by selection policy (P4-compliant replacement) |
| Assertions | per-signature conformance self-heal policy |
| Teacher model | the same `ctx.llm` route under the optimizer's run spec, logged like planner requests |

## 6. Staged plan

- **Stage 0 — headroom pre-test.** 2026 literature ([Coin Flip](https://arxiv.org/abs/2604.14585)): optimization helps when the task has exploitable output structure; otherwise it is a coin flip. Run the 10-minute headroom diagnostic per signature before investing. `agent.planner` is the natural first target: it already has a required structured output (`criteria`), a conformance verdict, a self-heal, and staged v1/v2 variants.
- **Stage 1 — evidence seam.** `prompt-example` + `prompt-metric` + session-event fold. No serving behavior changes; this is measurement only.
- **Stage 2 — selection seam.** `prompt-selection` bandit over the already-staged variants (`real_tools` v1–v4 are one-delta lineage, built exactly for this). Still no model-authored text.
- **Stage 3 — evolution seam.** `prompt-optimizer` reflective provider; `meta.rewrite`/`meta.restructure` children; frontier cap; held-out promotion gate.
- **Stage 4 — research lane.** Bayesian instruction search, governed demo corpus (P1), LM-judge metrics. Each NOVEL-UNPROVEN until Stages 1–3 demonstrate stable gains.

Each stage is independently shippable and reversible; Stages 1–2 require no `PromptDef` schema change at all.

## 7. Risks

- **Reward hacking / Goodhart**: the proxy metric is only as safe as itself (legacy doc's metrics row). Mitigations carried from the legacy loop: held-out confirmation slice, paired duels, promotion margin, audited (non-learned) judge prompts.
- **Optimizer variance**: reflective loops amplify variance when signals couple ([MAGE](https://arxiv.org/abs/2607.11944)); report stability across seeds, not peak scores, and keep failure-grounded reflection (score-only and abstract-critique loops demonstrably fail to improve prompts).
- **Low-sample regime**: DSH sessions produce few scored turns per signature; that is precisely the regime where the deterministic bandit beats offline batch optimizers (legacy rationale), and where well-designed fixed prompts beat optimizers below ~30 examples — Stage 2 before Stage 3 is deliberate.
- **Cost**: target-model evaluation calls are the scarce budget ([APEX](https://arxiv.org/abs/2606.11459), [CRAFT](https://arxiv.org/abs/2606.04661)); budgets are validated Config fields, and accuracy-vs-prompt-length belongs on a Pareto front, not a weighted sum.
- **KV-cache churn**: variant flips invalidate the prefix; session-sticky selection by default.
- **Provenance erosion**: the auditability advantage survives only if attribution stays load-bearing (legacy P2): optimizer-authored variants are promotable only with a `parentVersion` edge and a folded evidence trail; missing attribution keeps a variant unpromotable, fail-closed.

## 8. Open questions

1. **Where does reward come from in DSH?** The legacy `RewardVector` has no counterpart here; candidates are critic verdicts over unit criteria (planner's own machinery), task-outcome signals from the goal/job layer, or explicit eval datasets. Stage 1's answer determines everything downstream.
2. **Online vs offline first**: the legacy loop is online (fold per turn, select per request). DSPy convention is offline compile. The seams above support both; online bandit first matches the low-sample regime, offline reflective runs fit the headless profile for batch evolution.
3. **Does the optimizer get a tool surface?** An agentic optimizer (SPEAR-style `evaluate`/`python`/`set_prompt` tools) would route through the existing tool capability rather than a new one — decide at Stage 3.
4. **Agent Note**: proceeding past this analysis requires a new `proposed/` architecture note cross-linking the 2026-08-16 implemented note (the decision this extends) and the supersession check; this document is input to that note, not the note itself.

## 9. Sources

Current repo: `packages/prompt/*`, `packages/planning/*`, implemented note [2026-08-16-dspy-signature-planner-plugins](../.agents/notes/implemented/architecture/2026-08-16-dspy-signature-planner-plugins.md).
Predecessor harness: `/home/arch/harness/RESEARCH-dspy-prompting-vs-harness-prompt-architecture.md` (§§6.5–6.7, P1–P4), `/home/arch/harness/crates/harness-host/src/prompt_optimizer.rs` (selection/duel/evolution constants and rationale), `crates/harness-learning/src/{policy,store}.rs`.
Literature: see the [companion digest](declarative-self-optimizable-prompt-engineering.md) references.
