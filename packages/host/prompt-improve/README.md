# @deepseek-ai/dsh-host-prompt-improve

English | [中文](README.zh.md)

Host Remote service that rewrites a natural-language composer draft into an optimized, structured XML prompt. `PromptImproveGateway` registers the `promptImprove` service and publishes one generated direct Remote, `promptImprove/improve`. Each call runs a single auxiliary `ctx.llm.stream()` against the current default model selection, guided by a meta-prompt distilled from Claude prompting best practices (clarity, motivation, role, XML structure, long-context ordering, positive phrasing, explicit output format, and agentic/thinking guidance), and returns either the rewritten XML prompt or a business failure carrying the reason.

The reply is pinned to the XML prompt alone; a single wrapping markdown fence is stripped defensively. Empty drafts and drafts beyond 32,000 characters are rejected before any model call. Public payload types live under `./types`, and Typert generates the Host and Client Remote artifacts exposed by `./typert` and `./remote`.

The service is Remote-only and deliberately declares no same-process Cordis `Context` merge. Client packages consume it through the explicit [`api-remotes`](../../api/remotes/README.md) assembly rather than importing the Host implementation.

## Model Experience

Each `improve` call issues one non-conversational provider request using the default model route: a fixed best-practices system prompt plus a user message wrapping the draft in `<raw_request>` tags. The rewrite is logged by the LLM seam as an auxiliary call, not appended to any session transcript.

#### KV Cache effect

Each rewrite sends a fresh, self-contained request (fixed system prompt + one draft), so it neither reuses nor warms a conversation prefix.

## Known Limitations and Deferred Work

- **Default model only** — the rewrite always uses `agentDefaultModel.currentSelection()`; it cannot target a specific session's selected model or reasoning effort.
- **No session attribution** — the auxiliary call is not tied to a session log, so rewrites are not reconstructable from any conversation history.
- **Bounded output** — a rewrite exceeding the 4,096-token output cap fails rather than truncating, asking for a shorter draft.
