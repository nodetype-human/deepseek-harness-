# @deepseek-ai/dsh-prompt-catalog-builtin

The built-in signature-linked prompt families registered on `ctx.promptCatalog` by `@deepseek-ai/dsh-prompt-catalog`. Each prompt is a {@link PromptDef}: a typed, versioned call-site contract paired with the text fulfilling it.

Families, in catalogue order:

- **agent** — `agent.default`, `agent.real_tools` (v1–v4: prose baselines, an XML restructuring, and a single-compartment batching challenger), `agent.subagent` (v1 prose, v2 XML), `agent.observer`, `agent.planner` (v1 prose, v2 XML; declares per-unit `criteria` as a required list output so a criteria-less plan is a typed conformance failure).
- **critic** — `critic.criterion` (independent verdicts), `critic.author` (machine-checkable enrichment), `critic.negotiator` (second review of the enrichment).
- **meta** — `meta.rewrite` (incremental prompt improvement), `meta.restructure` (structural mutation after plateau).
- **experience** — `experience.summary` (reusable know-how distillation).
- **query** — `query.refine` (v1 prose baseline, v2 XML-structuring challenger).

Challenger variants exist for selection by an optimizer-style consumer; nothing here serves or ranks them. `resolve(name)` on the catalogue returns the most recently registered variant.

## Model Experience

Indirectly, through the consumers that resolve catalogue definitions — the catalogue prompt section renders one signature's text into the system prompt, and the LLM planner embeds the `agent.planner` guidance in its decomposition request.

#### KV Cache effect

None, as the package issues no model requests; cache effects belong to the consumer that renders the resolved text.

## Known Limitations and Deferred Work

- **Legacy tool vocabulary in agent texts** — the converted agent and subagent prompts name the legacy harness's tool surface (`fs.read`, `shell.status`, `get_sibling_work`); serving them verbatim in a DeepSeek Harness session needs a consumer-side adaptation of tool names.
