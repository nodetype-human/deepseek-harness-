# Declarative Self-Optimizable Prompt Engineering

Research digest, August 2026. Sources were fetched directly from arXiv, dspy.ai, and GitHub; links are inline. Scope: how prompt engineering becomes a declarative specification that a system can optimize by itself, what optimization methods exist, what the evidence says actually works, and how this maps onto the prompt capability already in this repo.

## 1. What the term means

Two commitments, both named in DSPy's self-description "Declarative Self-improving Python" ([README](https://github.com/stanfordnlp/dspy)):

- **Declarative**: a model call site declares *what* it consumes and produces — typed input/output fields, constraints — not *how* the prompt text is worded. Rendering the declaration into prompt text is a compiler/adapter step, not hand-written template strings.
- **Self-optimizable**: the program carries its own optimization targets (instruction text, few-shot demonstrations, module code, weights) and updates them against a metric or textual feedback, without a human editing the prompt.

The canonical loop: signature → module → program → optimizer ("compile") → deployed artifact. The artifact is saved and reloaded, so optimizer cost is paid once per task, not per request ([DSPy optimizer guide](https://dspy.ai/diving-deeper/choosing-an-optimizer/)).

## 2. The declarative layer

### Signatures and compilation

[DSPy: Compiling Declarative Language Model Calls into Self-Improving Pipelines](https://arxiv.org/abs/2310.03714) (ICLR 2024) defines LM pipelines as text transformation graphs whose nodes are declarative modules parameterized by instructions and demonstrations. A compiler optimizes any such pipeline against a metric. In the paper's case studies, compiled programs outperform standard few-shot prompting by over 25% (GPT-3.5) and 65% (llama2-13b-chat), and beat expert-created demonstrations by up to 46%.

Rendering is separated from specification: DSPy's adapters (ChatAdapter, XMLAdapter, JSONAdapter) turn one signature into different prompt encodings ([docs](https://dspy.ai/api/adapters/)). This split is what makes the same call site optimizable and portable across models.

### Constraints as declarations

[DSPy Assertions](https://arxiv.org/abs/2312.13382) adds `suggest`/`assert` constructs expressing computational constraints on LM outputs. They compile into retry/backtrack logic and support inference-time self-refinement; the paper reports improved constraint compliance and downstream accuracy on four case studies. Constraints are part of the declarative surface an optimizer can respect rather than prose a human hopes the model follows.

### Structured prompts as optimization units

Two 2026 papers converge on keeping a fixed prompt schema and editing inside it:

- [MPO: Modular Prompt Optimization](https://arxiv.org/abs/2601.04055) treats a prompt as fixed semantic sections (role, context, task, constraints, output format) and applies section-local textual gradients from a critic model. Outperforms TextGrad on ARC-Challenge and MMLU with LLaMA-3 8B and Mistral-7B while the schema stays fixed.
- [SAPO: segment-level APO](https://arxiv.org/abs/2608.11219) decomposes prompts into role/context/tasks/format and targets edits using top-5 and bottom-5 examples, avoiding the monolithic rewrites that improve one behavior while degrading others.

Section-local editing is the natural fit for systems that assemble prompts from sections (as this repo's system prompt does).

## 3. Optimization methods

### 3.1 Instruction search and induction

- [APE](https://arxiv.org/abs/2211.01910) (2022) treats the instruction as a program: an LLM proposes candidate instructions, a scorer selects. Beats human instructions on most of 24 NLP tasks.
- [OPRO](https://arxiv.org/abs/2309.03409) (2023) runs the LLM itself as the optimizer: each step generates new instructions from a meta-prompt listing prior candidates with their scores. Up to +8% on GSM8K and +50% on Big-Bench Hard over human prompts.
- [COPRO / MIPROv2](https://arxiv.org/abs/2406.11695) (2024) factorizes multi-stage program optimization into free-form instructions and few-shot demos per module, uses program- and data-aware instruction proposals, a stochastic mini-batch evaluation surrogate (Bayesian), and meta-optimization of the proposal process. Up to +13% over baseline optimizers across seven multi-stage programs.
- [PromptWizard](https://arxiv.org/abs/2405.18369) (Microsoft, 2024): critique-and-synthesis loop jointly refining instructions and in-context examples; evaluated on 45 tasks.

### 3.2 Textual-gradient methods and their limits

- [ProTeGi / APO](https://arxiv.org/abs/2305.03495) (2023): minibatches of failures produce natural-language "gradients" (criticisms); the prompt is edited in the opposite semantic direction, guided by beam search. Up to +31% on three NLP tasks plus jailbreak detection.
- [TextGrad](https://arxiv.org/abs/2406.07496) (2024): backpropagates LLM-generated textual feedback through compound-AI computation graphs, PyTorch-style API; applied to QA, code, molecules, treatment planning.

Status: the gradient framing has not survived scrutiny as a theory — textual feedback is not a gradient — and recent work builds on that finding explicitly. [SAGE](https://arxiv.org/abs/2606.18902) (2026) treats automatic prompt optimization as black-box stochastic search, citing work showing textual gradients do not function as gradients, and finds no single search strategy dominates across landscapes. Follow-ups add verification ([TextualVerifier](https://arxiv.org/abs/2511.03739)) and memory ([REMO](https://arxiv.org/abs/2508.18749)). Textual-feedback loops remain effective in practice as *structured edit proposals*; the backpropagation analogy should not be relied on for design.

### 3.3 Trace-based generative optimization

[Trace / OptoPrime](https://arxiv.org/abs/2406.16218) (Microsoft, 2024) formalizes Optimization with Trace Oracle (OPTO): the optimizer receives an execution trace plus feedback and updates heterogeneous parameters (prompts, code, hyperparameters). Execution traces play the role backpropagated gradients play in autodiff. OptoPrime is competitive with specialized optimizers across numerical, prompt, hyperparameter, and robot-control domains.

### 3.4 Evolutionary and reflective methods

- [PromptBreeder](https://arxiv.org/abs/2309.16797) (2023): evolves a population of task-prompts with mutation-prompts that are themselves evolved — self-referential improvement of the improver.
- [EvoPrompt](https://arxiv.org/abs/2309.08532) (2023): GA/DE evolutionary operators implemented via LLMs; up to +25% over human prompts on Big-Bench Hard across 31 datasets.
- [GEPA](https://arxiv.org/abs/2507.19457) (2025): reflective prompt evolution. Samples full trajectories (reasoning, tool calls, outputs), reflects in natural language to diagnose failures, proposes prompt updates, and merges complementary lessons from a Pareto frontier of attempts. Outperforms GRPO reinforcement learning by 6% average (up to 20%) with up to 35x fewer rollouts, and beats MIPROv2 by over 10%. Now integrated into DSPy ([GEPA docs](https://dspy.ai/api/optimizers/GEPA/overview/)); engine at [gepa-ai/gepa](https://github.com/gepa-ai/gepa). GEPA's metrics return `Prediction(score, feedback)` per predictor, making textual feedback a first-class optimization signal.
- [SePO](https://arxiv.org/abs/2606.04465) (2026): makes the loop fully self-referential — the prompt agent optimizes task agents' system prompts and its own system prompt under one evolutionary search with an archive of stepping-stone candidates. Two stages: pre-train on a multi-task pool, fine-tune on the target task. Beats Manual-CoT, TextGrad, and MetaSPO on AIME'25, ARC-AGI-1, GPQA, MBPP, and Sudoku.

### 3.5 Demonstration optimization

DSPy's BootstrapFewShot family bootstraps demonstrations by running the program and keeping successful trajectories; LabeledFewShot uses labeled data; KNN/KNNFewShot retrieve demos per input ([docs](https://dspy.ai/diving-deeper/choosing-an-optimizer/)). The documented rule of thumb: demo tuning tends to overfit, instruction tuning tends to generalize.

### 3.6 Weight-level optimization

[BootstrapFinetune](https://dspy.ai/api/optimizers/BootstrapFinetune/) distills bootstrapped demos into weights; [BetterTogether](https://arxiv.org/abs/2407.10930) alternates prompt and weight optimization so the same LM teaches itself; [Prompts as Auto-Optimized Training Hyperparameters](https://arxiv.org/abs/2406.11706) uses optimized prompts as the training data generator for finetuning.

### 3.7 Agentic optimizers

The optimizer itself becomes an agent with tools:

- [SPEAR](https://arxiv.org/abs/2605.26275) (2026): a free-form optimizer agent with four tools (`evaluate`, `python`, `set_prompt`, `finish`). Its Python sandbox authors structural error analysis (confusion matrices, error clustering) over the evaluation data — the largest single lever in ablations. Two guardrails make the long-horizon agent monotone: auto-rollback on metric regression and an optional metric floor. Beats GEPA and TextGrad on BBH-7 and wins all 13 industrial LLM-as-judge tasks tested.
- [SAGE](https://arxiv.org/abs/2606.18902) (2026): compares error-informed random search, a genetic algorithm, and a multi-agent pipeline with diagnostic code execution; effectiveness depends on landscape structure and error type. Demonstrated compounding eight noisy A/B test cycles into a robust retention gain in a deployed chatbot.
- [APEX](https://arxiv.org/abs/2606.11459) (2026): optimizes data usage alongside prompt search, stratifying the dev set into Easy/Hard/Mixed tiers from optimization lineage; under a fixed 5,000-call budget, data selection is the difference-maker.

Adjacent endpoint: optimizing the program, not just the prompt. [ADAS](https://arxiv.org/abs/2408.08435) has a meta agent write better agents in code; [Darwin Gödel Machine](https://arxiv.org/abs/2505.22954) iteratively self-modifies its own code within objective bounds. DSPy's `Flex` (optimizable module code) and `RLM` modules bring this into the declarative framework itself ([docs](https://dspy.ai/diving-deeper/)).

### 3.8 Probabilistic methods

[BayesPO](https://arxiv.org/abs/2607.16001) (2026): prompt optimization as posterior sampling over discrete prompt tokens — task likelihood times LM fluency prior, sampled with gradient-guided discrete MCMC and parallel tempering. Improves APE prompts from 60.0% to 63.2% on 24 instruction-induction subtasks; currently expensive and prone to overfitting small sets.

### 3.9 Continual and experience-based adaptation

[Agent Workflow Memory](https://arxiv.org/abs/2409.07429) (2024) induces reusable workflows from past trajectories and injects them into future prompts: +24.6% and +51.1% relative success on Mind2Web and WebArena. [RECAP](https://arxiv.org/abs/2606.06698) (2026) is the negative result: under a proactive adapt-then-test protocol with evolving constraints, six current prompt-optimization methods show no significant improvement — offline/reactive optimizers do not solve continual compliance.

## 4. Evidence-based lessons

1. **Failure-grounded reflection is the essential ingredient.** [MAGE](https://arxiv.org/abs/2607.11944) (2026) finds score-only loops (OPRO-style) and abstract-critique loops (Self-Refine-style) fail to improve prompts; methods need reflection grounded in concrete failures.
2. **Optimization is not always worth running.** [Prompt Optimization Is a Coin Flip](https://arxiv.org/abs/2604.14585) (2026): across 72 runs on Claude Haiku 4.5, 49% score below zero-shot. Interaction effects between prompts are not significant (joint optimization is not the missing piece); optimization helps when the task has exploitable output structure — a format the model can produce but does not default to. The paper provides an $80 ANOVA pre-test for coupling and a 10-minute headroom test to decide before optimizing.
3. **Small data: scaffold beats optimizer.** MAGE: at N=30, well-designed fixed prompts outperform all reflective optimizers; scaffold choice dominates optimizer choice in low-data regimes.
4. **Instructions generalize, demos overfit.** DSPy's documented heuristic, consistent with MIPROv2's factorization results.
5. **Edit families interact with task type.** A causal-inspired edit-level analysis ([2605.26655](https://arxiv.org/abs/2605.26655)) finds complexity-increasing and meta-instructional edits hurt math and multi-hop reasoning, while step-by-step and meta-cognitive edits help logical/sequential reasoning — robust across frameworks and backbones. Optimized prompts frequently fail to transfer across benchmarks.
6. **Stability is a first-class metric.** MAGE reports a Prompt Optimization Coupling Effect: combining stochastic signals in a closed reflective loop improves mean performance and amplifies variance (n=3→5 candidates: +21.6% accuracy, 3.7x variance). Evaluate performance and stability, not peak accuracy alone.
7. **Cost is an objective.** [CRAFT](https://arxiv.org/abs/2606.04661) (2026): optimized prompts grow long; collapsing accuracy and prompt-token cost into a weighted sum causes scalarization collapse. Pareto-front optimizers keep both regions reachable and make the trade-off a post-search choice.
8. **Guardrails make agentic optimization safe.** Auto-rollback on metric regression and metric floors (SPEAR); compile-once/save/reload artifacts (DSPy); regression-aware continual evaluation is still unsolved (RECAP).

## 5. Framework landscape (mid-2026)

- **DSPy** ([dspy.ai](https://dspy.ai)): the declarative reference implementation. Current optimizers: GEPA (reflective evolution, the flagship), SIMBA (self-reflective rules + demos from high-variability samples), MIPROv2, COPRO, BootstrapFewShot{,WithRandomSearch}, BootstrapFinetune, BetterTogether, Ensemble, InferRules, KNN/KNNFewShot, LabeledFewShot ([selection guide](https://dspy.ai/diving-deeper/choosing-an-optimizer/), [optimizer index](https://dspy.ai/api/optimizers/)). Also: assertions, `Flex` optimizable module code, RLM, optimizer tracking/observability. Every optimizer takes a metric; GEPA alone consumes per-predictor textual feedback. There is deliberately no LM-based auto-selection of optimizer — a human chooses along two axes (what to tune: instructions/demos/weights; and search strategy).
- **GEPA standalone** ([gepa-ai/gepa](https://github.com/gepa-ai/gepa)): framework-agnostic reflective evolution for any system with prompts.
- **Trace/OptoPrime** ([microsoft.github.io/Trace](https://microsoft.github.io/Trace/)): general workflow optimization with execution traces.
- **TextGrad**: still maintained; its gradient framing is best read as structured edit proposals (section 3.2).
- **PromptWizard** (Microsoft): critique-synthesis loop, used in production incident-RCA work ([eARCO](https://arxiv.org/abs/2504.11505)).
- Evaluation/telemetry layer: [Opik MCP patterns](https://arxiv.org/abs/2506.11019) integrate prompt traces, metrics, and versioned control into IDE/CI loops around DSPy/PromptWizard-style optimizers.

## 6. Relevance to this repository

The declarative half of the paradigm already exists in `packages/prompt/`:

- `prompt-signature` implements typed, versioned call-site declarations (named fields with descriptions, `required` flags, field types) and structural conformance grading — the same primitives DSPy calls signatures and adapters, with conformance verdicts (`fail`/`warning`) that are ready-made fitness signals for structure-oriented objectives.
- `prompt-catalog` stores signature-linked prompt definitions with variant and lineage lookups — the candidate archive and version history an evolutionary optimizer needs (GEPA's Pareto archive, SPEAR's rollback point).
- The [family README](../packages/prompt/README.md) explicitly defers optimization: "Selection and optimization policy belong to consumers, not to this family." An optimizer would therefore be a new capability seam — Service Definition, providers (reflective-evolution à la GEPA; Bayesian instruction proposal à la MIPROv2), and consumers (planner, critic, and meta prompt families) — not a change to the prompt family.
- The "model-visible ⟺ logged" invariant means the execution traces reflective optimizers consume (GEPA's trajectories, Trace's OPTO traces) are reconstructable from session logs; the raw material is already persisted.
- `prompt-catalog-section` resolves catalogue prompts into system-prompt sections at each assembly, which matches the section-local editing results (MPO, SAPO): optimize per section, keep the schema fixed.

Lessons to apply before building one: run a headroom pre-test per call site (Coin Flip), expect fixed scaffolds to win below ~30 labeled examples (MAGE), prefer instruction edits over demo edits for generalization, keep prompts on a versioned artifact with rollback (SPEAR/CRAFT), treat evaluation calls to the target model as the scarce budget (APEX), and track stability across seeds, not just peak scores (MAGE).

## 7. Open problems

- **Proactive continual adaptation**: conforming to evolving constraints before seeing test data (RECAP's negative result).
- **Transfer**: optimized prompts underperform when moved across tasks or backbones; edit-family/task interactions are systematic, not noise ([2605.26655](https://arxiv.org/abs/2605.26655)).
- **When to optimize**: cheap diagnostics (headroom tests, ANOVA coupling pre-tests) exist but are not yet standard practice ([2604.14585](https://arxiv.org/abs/2604.14585)).
- **Stability**: coupled stochastic optimization signals amplify variance; multi-objective fronts need retention without scalarization collapse (MAGE, CRAFT, [When Gradients Collide](https://arxiv.org/abs/2605.26046)).
- **Self-reference depth**: SePO optimizes the optimizer's own prompt; DGM-style systems optimize their own code. Where the recursion should stop in deployed products is unsettled.

## 8. References

Core: [DSPy 2310.03714](https://arxiv.org/abs/2310.03714) · [MIPROv2 2406.11695](https://arxiv.org/abs/2406.11695) · [GEPA 2507.19457](https://arxiv.org/abs/2507.19457) · [Assertions 2312.13382](https://arxiv.org/abs/2312.13382) · [APE 2211.01910](https://arxiv.org/abs/2211.01910) · [OPRO 2309.03409](https://arxiv.org/abs/2309.03409) · [ProTeGi/APO 2305.03495](https://arxiv.org/abs/2305.03495) · [TextGrad 2406.07496](https://arxiv.org/abs/2406.07496) · [Trace/OptoPrime 2406.16218](https://arxiv.org/abs/2406.16218) · [PromptBreeder 2309.16797](https://arxiv.org/abs/2309.16797) · [EvoPrompt 2309.08532](https://arxiv.org/abs/2309.08532) · [PromptWizard 2405.18369](https://arxiv.org/abs/2405.18369) · [BetterTogether 2407.10930](https://arxiv.org/abs/2407.10930) · [AWM 2409.07429](https://arxiv.org/abs/2409.07429) · [ADAS 2408.08435](https://arxiv.org/abs/2408.08435) · [DGM 2505.22954](https://arxiv.org/abs/2505.22954).

2026 wave: [MAGE 2607.11944](https://arxiv.org/abs/2607.11944) · [Coin Flip 2604.14585](https://arxiv.org/abs/2604.14585) · [SPEAR 2605.26275](https://arxiv.org/abs/2605.26275) · [SAGE/SPO 2606.18902](https://arxiv.org/abs/2606.18902) · [APEX 2606.11459](https://arxiv.org/abs/2606.11459) · [CRAFT 2606.04661](https://arxiv.org/abs/2606.04661) · [SePO 2606.04465](https://arxiv.org/abs/2606.04465) · [RECAP 2606.06698](https://arxiv.org/abs/2606.06698) · [BayesPO 2607.16001](https://arxiv.org/abs/2607.16001) · [SAPO 2608.11219](https://arxiv.org/abs/2608.11219) · [MPO 2601.04055](https://arxiv.org/abs/2601.04055) · [edit-level analysis 2605.26655](https://arxiv.org/abs/2605.26655).

Surveys: [Systematic survey of APO 2502.16923](https://arxiv.org/abs/2502.16923) · [APO survey, optimization perspective 2502.11560](https://arxiv.org/abs/2502.11560) · [Heuristic-search APO survey 2502.18746](https://arxiv.org/abs/2502.18746).
