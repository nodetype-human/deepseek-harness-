# @deepseek-ai/dsh-prompt-optimizer

English | [中文](README.zh.md)

Evolution seam for signature-linked prompts. `PromptOptimizer` (`ctx.promptOptimizer`) mutates a signature's catalogue variant into a lineage-tracked child through one auxiliary model call steered by the staged meta prompts, bounds the contending frontier, and folds the rewriter's measured improvement back into the meta variant's evidence. Optimizer output enters service only as catalogue rows — a child registers with a `parentVersion` edge and matures under the selection service like any authored variant; nothing loadable bypasses the catalogue.

## Behavior

Each `evolve()` round:

1. Resolves the parent variant (the configured version or the latest registration) and refuses an unknown signature, blank feedback, or a frontier already at `frontierCap` contending variants.
2. Resolves the mutation guidance — `meta.rewrite` for incremental mode, `meta.restructure` for structural mode, catalogue resolution first, package fallback text otherwise — and assembles the parent text with its measured reward (the selection service's prior, or `unmeasured`) and the failure feedback.
3. Sends one auxiliary model call (no tools, bounded by `timeoutMs`) and parses the reply: everything before the final `RATIONALE:` line is the child text, the line itself the rationale; a wrapping code fence is stripped. Provider errors propagate; an empty child text fails loudly.
4. Registers the child as the next integer version of the signature with a `parentVersion` edge to the parent, keeping the parent's typed input and output fields.

`foldRewriterReward()` is the self-referential fold: a matured child's prior improvement over its parent clamps to `±rewardClamp`, maps onto [0, 1], and records on the meta variant through the selection service, so the rewriter is scored by how much its rewrites improve prompts.

When the request carries a session, each auxiliary dispatch appends a `prompt-optimizer/request` log-only event recording the exact route, signature, mode, parent version, messages, and output cap before the call.

## Config

| Field | Required | Default | Meaning |
|---|---|---|---|
| `provider` | yes | — | Registered provider route for the mutation call. |
| `model` | yes | — | Model id for the mutation call. |
| `timeoutMs` | no | `60000` | End-to-end auxiliary request deadline. |
| `maxOutputTokens` | no | `4096` | Auxiliary generation output-token cap. |
| `rewriteSignature` | no | `meta.rewrite` | Catalogue signature supplying incremental guidance. |
| `restructureSignature` | no | `meta.restructure` | Catalogue signature supplying structural guidance. |
| `frontierCap` | no | `4` | Most contending variants one signature's frontier holds. |
| `rewardClamp` | no | `0.5` | Absolute bound on a child-vs-parent prior delta before folding. |

## Model Experience

### Auxiliary mutation call

#### What the model sees

One user message per round: the resolved meta guidance, the parent prompt in a `<parent_prompt>` block, the rendered measured reward, the failure feedback, and the reply contract (rewritten prompt alone, then a final `RATIONALE:` line). The call carries no tools and no conversation history. When the catalogue holds no meta signature, the package-owned fallback guidance is sent:

##### Incremental fallback guidance

```markdown
You are a prompt optimizer improving an agent's system prompt. Raise its WEAKEST measured dimensions WITHOUT changing the agent's role or its available tools.
```

##### Structural fallback guidance

```markdown
You are a prompt optimizer. This prompt has PLATEAUED on incremental edits, so try a fundamentally DIFFERENT STRUCTURE: reorganize into titled sections, pair each rule with its WHY, or invert prose into a tight checklist. PRESERVE the agent's role, its available tools, and its intent EXACTLY — change the FORM, never the capabilities.
```

#### Token effect

Independent auxiliary request: meta guidance plus parent prompt text plus feedback, capped by `maxOutputTokens`; nothing is retained in the conversation.

#### KV Cache effect

Independent model request; it neither extends nor invalidates the conversation prefix.

## Known Limitations and Deferred Work

- **No curator loop** — `evolve()` is invoked by a caller; nothing yet measures matured children automatically nor triggers `foldRewriterReward` on their behalf.
- **In-memory evidence only** — the rewriter fold lands in the selection service's in-memory evidence; durable priors arrive with the storage consumer.
- **No one-delta enforcement** — a child may change several things at once; the one-delta lineage discipline is a curation practice today, not a mechanical check.
- **Integer versions only** — `nextVersion` rejects a signature whose registered versions are not positive integers.
