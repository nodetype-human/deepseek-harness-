# Agent Note: DSPy-style signature prompts and the planner agent as dsh plugins

Status: implemented

## Problem

The predecessor governed harness (`/home/arch/harness`) realized the DSPy "programming, not prompting" thesis as typed, versioned prompt data: `PromptSignature` call-site contracts paired with fulfilling text (`harness-prompts`), plus a model-backed planner agent (`harness-planning`'s `ModelPlanProposer`) that decomposed an objective into a validated work graph through one isolated model call. DeepSeek Harness had none of this: prompts were hardcoded plugin strings and no decomposition seam existed. The research comparison (`RESEARCH-dspy-prompting-vs-harness-prompt-architecture.md`) concluded the borrowable half is the declared, typed, versioned contract plus the governed single-call planner — not DSPy's compile-and-load optimizer artifacts.

## Decision

Two new package groups carry the conversion, following capability-seam roles:

- `packages/prompt/` — the signature capability. `prompt/signature` is the pure core: `SignatureField`/`PromptSignature`/`PromptDef` types with branded `SignatureId`, field factories, and the structural conformance checks (`checkConformance`, `checkConformanceFields`). `prompt/catalog` is the `ctx.promptCatalog` registry: registrations are Cordis effects, duplicates fail loud, lookups resolve variants and `parentVersion` ancestry. `prompt/catalog-builtin` registers the converted legacy families (agent incl. `real_tools` v1–v4 and `planner` v1–v2, critic, meta, experience, query). `prompt/catalog-section` serves one signature's text as a `ctx.systemPrompt` section resolved at each assembly, so compositions name a signature instead of hardcoding prompt text.
- `packages/planning/` — the planner seam. `planning/planning` declares `ctx.planner` (`PlannerEngine.proposePlan`) and owns the pure work-graph core: `normalizeObjective`, correct-by-birth `WorkGraph` (unique ids, no dangling/self dependencies, acyclic), deterministic topological order, dependency-depth phases, `planConformance`, and the single-unit fallback graph. `planning/planner-llm` is the converted planner agent: guidance resolves from the catalogue (`agent.planner` by default), the invariant UNIT-line output contract is appended by the engine, one auxiliary `ctx.llm` call is parsed and validated, parse-failure and criteria-failure self-heal once each, and a persistently bad response collapses to the single unit with `fellBack` reported; provider errors propagate. `planning/tool-planner` registers the model-facing `consult_planner` tool.

Model-visible ⟺ logged: each auxiliary planner dispatch appends a `planner/request` session event recording the exact route, messages, and output cap when the request carries a session. The planner signature's per-unit `criteria` stays a required list output, so a criteria-less plan is a typed conformance failure exactly as in the legacy system.

Legacy pieces deliberately not converted: the prompt-optimization/curator loop (reward priors, duels, `meta` execution), `governed_replan` (no durable plan state consumer yet), the planner's read-only workspace tools (no tool-bearing auxiliary-call seam), and objective-clock/id seams (DSH uses `crypto.randomUUID` plan ids). The built-in agent/subagent texts keep the legacy tool vocabulary verbatim; a consumer serving them in a DSH session owns adapting tool names.

## Alternatives considered

**One package combining catalogue, planner, and tool.** Rejected: the catalogue is prompt data infrastructure with consumers outside planning (the section plugin), and the planner seam's provider/consumer roles evolve independently of the signature core — the split follows the capability-seam rule.

**Implement the planner as a subagent spawn instead of a one-shot call.** Rejected: the legacy contract is an isolated single generation with a strict parseable output contract and fail-closed fallback; a subagent adds a loop, tools, and unbounded steps where the decomposition needs exactly one bounded request.

**Adopt DSPy proper (Python) behind the Python SDK.** Rejected per the research doc's P4: compile→save→load prompt artifacts bypass catalogue versioning and provenance; the converted shape keeps every served text an attributable catalogue row.

## Consequences

- Compositions can serve prompts by signature (`prompt/catalog-section`) and consult a real planner (`consult_planner`) without touching agent-loop; both mount as ordinary cordis.yml rows.
- The planner's auxiliary calls are logged before dispatch and bounded by `timeoutMs`; degradation surfaces as `fellBack`, never as a fabricated plan.
- Variant selection stays consumer policy: nothing in the converted packages rewards, ranks, or rewrites prompt text.
