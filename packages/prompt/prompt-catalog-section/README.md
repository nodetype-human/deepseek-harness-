# @deepseek-ai/dsh-prompt-catalog-section

Serves one catalogue signature's prompt text as a system-prompt section. The section text resolves from `ctx.promptCatalog` at every assembly, so the composition names a signature instead of hardcoding prompt text; swapping the served prompt is a config change.

## Config

| Field | Required | Meaning |
|---|---|---|
| `signature` | yes | Signature name whose fulfilling text the section serves. |
| `version` | no | Exact variant version; absent serves the most recently registered variant. |
| `order` | no (default `0`) | Section order in the assembled prompt; `0` is the persona slot. |
| `sectionName` | no | Section registration name; defaults to `catalog:<signature>`. |
| `complete` | no (default `false`) | Treat the resolved text as the complete system prompt. |

An unknown signature or version fails the assembly that meets it; the catalogue itself stays the single source of truth.

## Model Experience

### Catalogue-served prompt section

#### What the model sees

The fulfilling text of the configured signature, rendered as one ordered system-prompt section. With `complete: true` it is the sole prompt section after cooperative assembly.

#### Token effect

Fixed per resolved variant: the section contributes that variant's text length at the configured order.

#### KV Cache effect

Prefix-stable while the resolved variant is unchanged; a config change to another signature or version, or a catalogue registration change that moves the resolved variant, replaces the section text and invalidates reuse from that point.

## Known Limitations and Deferred Work

- **No per-scope variant selection** — the served variant comes from plugin config; selecting different variants per agent scope needs a scope-aware resolver.
