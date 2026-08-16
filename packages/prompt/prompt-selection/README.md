# @deepseek-ai/dsh-prompt-selection

English | [中文](README.zh.md)

Evidence-gated variant selection for signature-linked prompts: the deterministic bandit that folds scored samples into per-variant priors and serves the variant the evidence promotes. `PromptSelection` (`ctx.promptSelection`) is consumer policy per the prompt family README — the catalogue stays a pure registry — and mounts as an ordinary cordis.yml row over `ctx.promptCatalog`.

The discipline is the legacy loop's, and each constant encodes a past failure:

- **Maturity bar** (`minSamples`, default 3): a non-baseline variant needs three folded samples before it may be served; a single lucky sample never promotes.
- **Deterministic UCB re-exploration** (`explorationC`, default 0.3, no RNG): a lagging matured variant is re-served once its optimistic bound `prior + c·√(ln N / n)` clears the chosen variant's prior — explore-then-commit dormancy without wasted turns on clearly-worse variants, and equal evidence always selects the equal variant.
- **Selection margin** (`selectionMargin`, default 0.05): a prior keyed `signature@version` averages over whatever tasks the variant drew, and task difficulty moves scores more than prompt tweaks do, so a challenger must lead the baseline prior by the margin to displace it; a bare argmax would spend noise as signal.
- **Paired duels** (`minPairs`, default 3): matched tasks run by both challenger and baseline decide by their paired score differences — the only rule that removes the difficulty confound rather than bounding it.
- **Held-out slice** (`heldOutDivisor`, default 4): one task in four, assigned deterministically by task identity, never feeds a selection prior; held-out pairs exist to confirm promotions. A variant promoted on the same stream that selected it is indistinguishable from one gaming it.
- **Never an unproven non-baseline; an uncatalogued signature resolves to `undefined`** so the consumer fails closed.

`record()` validates at fold time — unknown variants, scores outside [0, 1], and blank task identities throw — and `select(signature, session?)` appends a `prompt-selection/flip` session event when the served variant changes for that session.

## Design notes

- Selection is a pure function of the recorded samples and the validated policy (`selectVariant`); the service adds catalogue resolution and per-session flip records.
- The first-registered catalogue variant is the baseline and stays eligible regardless of its own sample count.
- Configuration resolves through `resolveSelectionConfig` — the explicit request/spec split — and the Loader schema mirrors it.

## Model Experience

None, as selection resolves catalogue text other consumers serve; the served prompt's model-visible effects belong to the serving consumer.

#### KV Cache effect

None directly, as the package issues no model requests; a served-variant flip changes the serving consumer's prompt text and invalidates the prefix that consumer already holds.

## Known Limitations and Deferred Work

- **No durable evidence** — priors live in memory and reset on process exit; the mirror-and-hydrate persistence the legacy loop used is a storage-seam consumer, not built here.
- **No promotion gate on the held-out slice** — held-out pairs are recorded and reported through `SignatureEvidence.pairs`, but no consumer binds promotions to them yet; the binding arrives with the optimizer seam.
- **Session stickiness is per served signature, not per request batch** — a flip mid-session is possible whenever evidence changes; deployments that must pin a variant set `version` on the serving consumer instead.
