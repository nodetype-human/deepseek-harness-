# prompt/ — signature-linked prompt capability family

The DSPy-style prompt capability: prompts are typed, versioned data — a signature declares a call site's inputs and outputs, a prompt definition pairs one signature with the text fulfilling it, and compositions resolve prompts from a catalogue instead of hardcoding them.

| Package | Role | ctx key |
|---|---|---|
| [`prompt-signature/`](prompt-signature/README.md) | Pure signature types, field factories, and structural conformance checks | (library, no key) |
| [`prompt-catalog/`](prompt-catalog/README.md) | Registry of signature-linked prompts with variant and lineage lookups | `ctx.promptCatalog` |
| [`prompt-catalog-builtin/`](prompt-catalog-builtin/README.md) | Built-in agent, critic, meta, experience, and query families | (registers on `ctx.promptCatalog`) |
| [`prompt-catalog-section/`](prompt-catalog-section/README.md) | System-prompt section resolved from the catalogue at each assembly | (registers on `ctx.systemPrompt`) |
| [`prompt-example/`](prompt-example/README.md) | Signature-linked evidence examples and datasets with deterministic task identity | (library, no key) |
| [`prompt-metric/`](prompt-metric/README.md) | Registry of named metrics over evidence samples, with conformance and deterministic-check providers | `ctx.promptMetrics` |
| [`prompt-selection/`](prompt-selection/README.md) | Evidence-gated variant selection bandit over catalogue variants | `ctx.promptSelection` |
| [`prompt-optimizer/`](prompt-optimizer/README.md) | Evolution seam: meta-prompt-driven mutation into lineage-tracked catalogue children | `ctx.promptOptimizer` |

The child READMEs own registration, lookup, rendering, selection, and evolution contracts. The signature and catalogue packages stay pure data; the evidence, metric, selection, and optimizer seams are opt-in services that serving consumers compose, and durable evidence persistence plus curator automation remain deferred consumers of them.
