# planning/ — planner capability family

The planner agent capability: one decomposition engine maps an objective to a correct-by-birth work graph. The Service Definition and pure graph core are provider-free; the LLM provider is the converted planner agent; the tool consumer exposes it to the model.

| Package | Role | ctx key |
|---|---|---|
| [`planning/`](planning/README.md) | Service Definition plus the pure work-graph core (intake, validation, phases, conformance) | declares `ctx.planner` |
| [`planner-llm/`](planner-llm/README.md) | LLM-backed planner engine: one auxiliary call, parsed and validated, fail-closed | provides `ctx.planner` |
| [`tool-planner/`](tool-planner/README.md) | Model-facing `consult_planner` tool | (registers on `ctx.tools`) |

The child READMEs own the proposal contract, the prompt and parser behavior, and the tool schema.
