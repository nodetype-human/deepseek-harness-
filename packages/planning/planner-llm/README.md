# @deepseek-ai/dsh-planner-llm

LLM-backed planner engine — the planner agent. It asks the configured model route to decompose an objective, parses the response into a correct-by-birth work graph, and stays fail-closed throughout. Provides `ctx.planner` (`PlannerEngine` from `@deepseek-ai/dsh-planning`).

## Behavior

Each `proposePlan()` round:

1. Resolves the decomposition guidance — the configured catalogue signature (`agent.planner` by default, latest variant) when a `ctx.promptCatalog` is composed, otherwise the built-in instruction — and appends the fixed UNIT-line output contract the parser needs. Guidance is optimizable; the contract is invariant, so optimization can never break parsing.
2. Sends one auxiliary model call (no tools, bounded by `timeoutMs`) and parses `UNIT <id> :: <what> :: needs=… :: writes=… :: criteria=…` lines, tolerating markdown-wrapped plans.
3. Self-heals once on parse failure (a re-prompt with a concrete few-shot example, kept only when it decomposes into more than one unit) and once on a criteria conformance failure (a re-prompt demanding per-unit criteria, kept only when it conforms).
4. Falls back to the conservative single unit covering the whole objective when the response persistently does not parse or validate, and reports `fellBack: true`. A provider error propagates — never a fabricated plan.

When the request carries a session, each auxiliary dispatch appends a `planner/request` log-only event recording the exact route, messages, and output cap before the call.

## Config

| Field | Required | Default | Meaning |
|---|---|---|---|
| `provider` | yes | — | Registered provider route for the decomposition call. |
| `model` | yes | — | Model id for the decomposition call. |
| `timeoutMs` | no | `60000` | End-to-end auxiliary request deadline. |
| `maxOutputTokens` | no | `4096` | Auxiliary generation output-token cap. |
| `signature` | no | `agent.planner` | Catalogue signature supplying the guidance. |
| `version` | no | latest | Exact guidance variant. |
| `reasoningEffort` | no | — | Adapter-owned reasoning effort; unsupported ids reject at exact-model resolution. |

## Model Experience

### Auxiliary decomposition call

#### What the model sees

One user message per round: the resolved guidance, the objective block (`OBJECTIVE:` and `SUCCESS CRITERIA:`), and the fixed UNIT-line contract. Retries replace the guidance with the few-shot reminder or the criteria demand. The call carries no tools and no conversation history.

#### Token effect

Independent auxiliary request: guidance plus objective text, capped by `maxOutputTokens`; nothing is retained in the conversation.

#### KV Cache effect

Independent model request; it neither extends nor invalidates the conversation prefix.

## Known Limitations and Deferred Work

- **No workspace inspection before planning** — the legacy planner offered read-only tools during decomposition so the plan fits real files; this engine plans from the objective text alone until a tool-bearing auxiliary call seam exists.
