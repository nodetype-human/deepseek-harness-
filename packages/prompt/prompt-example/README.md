# @deepseek-ai/dsh-prompt-example

English | [中文](README.zh.md)

Signature-linked evidence examples and datasets for the prompt-optimization seams. A pure library with no Cordis service and no IO: an {@link Example} pairs one signature with canonical named input values and a deterministic task identity, and a {@link Dataset} splits examples into a freely scored train set and a held-back dev set.

The task identity (`taskIdOf`) is the FNV-1a digest of the input entries sorted by field name, so the same task under two prompt variants carries the same identity — the key paired comparisons and the held-out slice rely on. `checkCanonicalInputs` is the fold-time gate: a sample missing a required input value is rejected before any score it carries can reach a variant's evidence.

## Design notes

- Example identities derive from signature and task (`<signature>@<taskId>`); equal inputs always produce equal identities, so dataset splits can reject duplicates and cross-split leaks structurally.
- The splits are disjoint by example identity: a task present in both would confirm promotions from the same evidence that drove selection.
- Input and expected-output values are opaque strings; grading them against a signature is the metric seam's work, not this library's.

## Model Experience

None, as the pure library registers no model context; evidence consumers render scored samples into the prompts they own.

#### KV Cache effect

None, as the package issues no model requests and invalidates no prefix any consumer already holds.

## Known Limitations and Deferred Work

- **No value semantics** — `inputs` and `expectedOutputs` carry opaque strings; structural or semantic comparison of values belongs to the metric providers that score examples.
