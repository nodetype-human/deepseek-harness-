# @deepseek-ai/dsh-host-prompt-improve

English | [中文](README.zh.md)

Host Remote service that rewrites a natural-language composer draft into an optimized, structured XML prompt. `PromptImproveGateway` registers the `promptImprove` service and publishes one generated direct Remote, `promptImprove/improve`. Each call runs a single auxiliary `ctx.llm.stream()` against the current default model selection, guided by a meta-prompt distilled from Claude prompting best practices (clarity, motivation, role, XML structure, long-context ordering, positive phrasing, explicit output format, and agentic/thinking guidance), and returns either the rewritten XML prompt or a business failure carrying the reason.

The reply is pinned to the XML prompt alone; a single wrapping markdown fence is stripped defensively. Empty drafts and drafts beyond 32,000 characters are rejected before any model call. Public payload types live under `./types`, and Typert generates the Host and Client Remote artifacts exposed by `./typert` and `./remote`.

The service is Remote-only and deliberately declares no same-process Cordis `Context` merge. Client packages consume it through the explicit [`api-remotes`](../../api/remotes/README.md) assembly rather than importing the Host implementation.

## Model Experience

### Auxiliary rewrite call

#### What the model sees

One user message per call: a rewrite instruction wrapping the draft in `<raw_request>` tags. The request carries the package-owned best-practices system prompt, and no tools or conversation history:

##### Best-practices rewrite guidance

```markdown
You are an expert prompt engineer. Rewrite the raw user request into an optimized, structured XML prompt by applying Claude prompting best practices.

Apply these principles:
1. Be clear and direct: make the task, desired output, format, and constraints explicit and specific; use numbered steps when order or completeness matters.
2. Add context: include the motivation and background the request implies so the goal is unambiguous.
3. Give a role: open with a concise expert role suited to the task.
4. Structure with XML tags: wrap each kind of content in its own descriptive tag; use consistent, descriptive tag names; nest tags when content has a natural hierarchy.
5. Order for long content: place long reference data near the top and the question or command at the end.
6. Phrase instructions positively: state what to do rather than what to avoid.
7. Specify the output format explicitly; an XML format indicator can pin the response shape.
8. For multi-step or agentic tasks: use explicit action language, direct parallel execution of independent tool calls, and ask for incremental progress and state tracking where relevant.
9. For complex reasoning, invite the model to think step by step before answering.
10. Preserve the user's intent, specifics, and language. Make reasonable implicit defaults explicit; never invent requirements that change the meaning.

Produce one structured XML prompt using this skeleton, omitting any section that has no content, and adding task-specific tags where helpful:
<role>the expert role for this task</role>
<context>background and motivation</context>
<task>one clear task statement</task>
<instructions>ordered, specific steps or directives</instructions>
<constraints>hard limits and rules</constraints>
<output_format>exact expected output shape</output_format>
<examples>only when examples genuinely help</examples>

Reply rules:
- Output ONLY the XML prompt: no preamble, no explanation, no markdown code fences.
- Keep the same language as the original request.
- Never answer the request itself; only rewrite it.
```

#### Token effect

Independent auxiliary request: the fixed system prompt plus the draft, output capped at 4,096 tokens; nothing is retained in any conversation.

#### KV Cache effect

Independent model request; each rewrite is self-contained, so it neither reuses nor warms a conversation prefix.

## Known Limitations and Deferred Work

- **Default model only** — the rewrite always uses `agentDefaultModel.currentSelection()`; it cannot target a specific session's selected model or reasoning effort.
- **No session attribution** — the auxiliary call is not tied to a session log, so rewrites are not reconstructable from any conversation history.
- **Bounded output** — a rewrite exceeding the 4,096-token output cap fails rather than truncating, asking for a shorter draft.
