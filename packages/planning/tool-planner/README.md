# @deepseek-ai/dsh-tool-planner

Model-facing consumer of the planner seam: registers the `consult_planner` tool, which runs the composed `ctx.planner` engine in isolation and returns the terse plan text the calling agent acts on.

## Config

| Field | Required | Default | Meaning |
|---|---|---|---|
| `toolName` | no | `consult_planner` | Registered tool name. |

## Tool contract

- **Arguments** — `objective` (required string) and optional `successCriteria` (string array). The tool normalizes them through the planning core before proposing.
- **Execution** — delegates to `ctx.planner.proposePlan()` with the calling agent's session so the engine can log its auxiliary requests; a non-agent caller still plans, without session logging.
- **Result** — `{ plan, unitCount, fellBack }`; the rendered `plan` is one line per unit with its id, contribution, `[needs: …]`, `[writes: …]`, and `criteria: …`. A fallback plan says so in its header.

## Model Experience

### `consult_planner` tool

#### What the model sees

The model receives the generated [`consult_planner` schema](../../../docs/tool-catalog.md#consult_planner) — the objective and optional success criteria — whenever the consumer is composed. The result text renders the plan verbatim: a header naming the unit count (or the fallback), then one line per unit.

#### Token effect

Conditional: the schema is present whenever the consumer is composed; the result contributes the rendered plan length only on calls.

#### KV Cache effect

Append-only: tool results append to history and do not rewrite earlier request tokens.

## Known Limitations and Deferred Work

- **No plan persistence** — the plan is returned as tool-result text only; durable plan state and replan support land with a consumer that needs to resume plans across turns.
