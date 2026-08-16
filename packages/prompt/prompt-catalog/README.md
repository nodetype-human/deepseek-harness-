# @deepseek-ai/dsh-prompt-catalog

Registry service (`ctx.promptCatalog`) for signature-linked prompts: every prompt is a first-class {@link PromptDef} from `@deepseek-ai/dsh-prompt-signature` — a typed, versioned call-site contract paired with the text that fulfils it — never a hardcoded string. Compositions resolve prompts from this catalogue, and an optimizer-style consumer can target one prompt by its `SignatureId`.

## Service API

- `register(def)` — register one standalone prompt definition; duplicate name+version pairs throw.
- `registerFamily(family)` — register a named group of prompts attributed to one family; duplicate family names, duplicate variants, or any malformed def reject the whole family.
- `catalog()` / `families()` — detached views in registration order.
- `byName(name)` — the first registered variant (the baseline).
- `variants(name)` / `variant(name, version)` — the candidate set and exact resolution.
- `ancestry(name, version)` — the `parentVersion` chain from a variant up to its baseline.
- `resolve(name, version?)` — the exact variant, or the most recently registered one.

Registration validates at the door: a def must carry a non-empty name, version, and text and declare at least one input and one output field. Registrations are Cordis effects: disposing the registering fiber withdraws exactly its entries. Every commit emits `prompt-catalog/change`.

## Events

- `prompt-catalog/change` (emit) — a registration was added or withdrawn.

## Design notes

- The catalogue is composition data, not prompt policy: it stores and resolves definitions; the consumer decides what text reaches a model and when.
- Variant selection lives with the consumer (`resolve` supplies the latest registered variant; nothing here rewards or ranks).

## Model Experience

None, as the registry registers no prompt or schema of its own; consumers such as the catalogue prompt section and the LLM planner render resolved definitions into model context they own.

#### KV Cache effect

None, as the package issues no model requests and invalidates no prefix any consumer already holds.

## Known Limitations and Deferred Work

- **No scoped shadowing** — lookups read one global composition order; a per-agent shadow of a signature variant would need a scope-aware merge before presets could override catalogue entries.
