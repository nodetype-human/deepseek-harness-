# Agent Note: Per-delegation preset selection

Status: implemented

English | [中文](2026-08-16-per-delegation-preset-selection.zh.md)

## Problem

A delegation child always joined its parent's standing agent-preset composition (`composeFrom`), so one delegating agent could not split work across heterogeneous agent configs — a planning agent on one preset could not delegate one unit to a coding preset and another to a reviewing preset without opening separate top-level sessions. The only composition selectors were the session-level preset choice at creation and the blank-session recompose contract, neither of which covers mid-session per-call routing.

## Decision

`SubagentStartRequest` gains an optional `agentPreset: string`, advertised through a matching `SubagentCapabilities.agentPreset` flag. When set, `applyChildComposition` mounts the named preset from the roster's standing mount instead of joining the parent's live composition; when absent, the previous join semantics are unchanged. The selection is recorded in two durable places: the child session header (`childSessionMeta`), so cold transcript reads rebuild the tool set the child actually ran under, and the `subagent/descriptor` event at version 3 for continuable children, so cold resume recomposes the descriptor's recorded preset even when the parent's composition has since moved.

Provider support is declared per capability: `spawn` supports it (a fresh child has no inherited history to misrepresent); `fork` and every out-of-process provider (`acp`, `codex`, `claude-code`, `dsh-sdk`) do not. `startContinuable` independently rejects an explicit preset on a provider whose children inherit parent history, because the manager — not the provider — composes continuable children, so the one-shot capability flags cannot gate that path.

The model-facing `subagent`/fork tools gain a `preset` parameter and a per-instance `allowedPresets` config. The guard runs in the tool's `execute`: a disallowed id fails before the roster is consulted, an unknown id fails through `agentPresets.resolve` naming the available presets, and a naming-without-roster composition fails loud rather than silently inheriting (schema wording is not enforcement — see the run_in_background precedent in the same file).

The composition helper's call signature went from synchronous to async, because `mount` awaits standing-mount validation while `composeFrom` is deliberately synchronous and cannot fail. Both call sites (one-shot driver, continuation manager) await it inside the creation window; a failed mount rolls back the unpublished child through the factory's existing transaction.

## File map

- Request and capability contract: `packages/subagent/subagent/src/types.ts` (`SubagentStartRequest.agentPreset`, `SubagentCapabilities.agentPreset`).
- Durable descriptor v3: `packages/subagent/subagent/src/descriptor.ts` (was v2; v2 payloads are no longer resumable, acceptable under the pre-release on-disk stance).
- Composition + header recording: `packages/subagent/subagent/src/child-agent.ts` (`applyChildComposition` async mount/join branch, `childSessionMeta` explicit-first resolution).
- Continuable create/descriptor/resume wiring: `packages/subagent/subagent/src/continuation.ts`; seeding-provider rejection in `packages/subagent/subagent/src/index.ts` (`startContinuable`).
- Providers: capability flags in `subagent-spawn-in-process`, `subagent-fork-in-process`, `subagent-acp`, `out-of-process.ts` (`NO_START_CAPABILITIES`).
- One-shot driver: `packages/subagent/subagent-in-process-driver/src/index.ts`.
- Model tool: `packages/subagent/tool-subagent/src/index.ts` (`preset` argument, `allowedPresets` guard, roster early-resolve).

## Alternatives considered

- **Provider-config binding (`provider: spawn@code`)**: bind the preset in the composition instead of the request. It is statically enumerable and mount-validated, but static in exactly the way that fails the motivating use case — the model selects the config per unit at delegation time, not at deploy time, and the pair count multiplies tool rows per (provider × preset).
- **Nothing (sessions + blank-session recompose)**: preserves the smallest seam, but recompose is unavailable once turns exist, so heterogeneous delegation from one running agent is unreachable; opening parallel top-level sessions for each preset forfeits parent lineage, depth accounting, and the continuable request/reply channel.
- **Fork honors explicit presets**: rejected because the fork seed replays the parent's completed turns, and replaying them under a different composition rewrites the composition the inherited history was produced under — the same defect the child header's `agentPreset` field exists to prevent, re-created inside one session.

## Consequences

Won: one planner-style parent can delegate heterogeneous units (`consult_planner`'s work graph run as a mixed-preset team) without leaving its session; cold reads and cold resumes of an explicit-preset child rebuild the composition it actually ran under, with the descriptor as the single durable authority; the capability-flag and seeding-provider gates keep request/rejection behavior loud at the earliest point.

Cost: `SUBAGENT_DESCRIPTOR_VERSION` moved 2 → 3, so children persisted under v2 report as not resumable (accepted under the pre-release on-disk stance); `applyChildComposition` becoming async widens the creation window by one mount await; a preset deleted after a child was persisted makes that child's cold resume fail loud rather than rejoining the parent, which is the intended trade but visible to operators.

## Testing

- `packages/subagent/subagent-in-process-driver/tests/preset-inheritance.spec.ts`: explicit selection composes and records the requested preset; an unknown preset rejects before composing any child.
- `packages/subagent/subagent/tests/continuation-preset.spec.ts` (new): continuable create on the explicit preset, descriptor recomposition on cold resume discriminated by the parent's unchanged live chain, inheritance status quo without a selection, and the continuable fork rejection.
- `packages/subagent/subagent-fork-in-process/tests/subagent-fork-in-process.spec.ts`: one-shot fork refuses an explicit preset at the service capability boundary.
- `packages/subagent/tool-subagent/tests/tool-subagent.spec.ts`: `allowedPresets` guard, unknown-preset roster error, passthrough to the provider request, and the no-roster refusal.
- `pnpm run test:snapshot:refresh` re-recorded the assembled-application expected outputs for the new `preset` parameter; the full keyless snapshot replay passes.
