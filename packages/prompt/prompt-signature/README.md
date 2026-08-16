# @deepseek-ai/dsh-prompt-signature

DSPy-style signature core: typed, versioned LLM call-site contracts, the prompt definitions that fulfil them, and structural conformance checks. A pure library with no Cordis service and no IO; catalogue and planner consumers render and check its definitions.

A **signature** declares *what* a model call consumes and produces, not *how*: named input and output fields, each with a description, a `required` flag, and a declared {@link FieldType}. A {@link PromptDef} pairs one signature with the versioned prompt text fulfilling it; `signatureOf()` lifts the definition into its {@link PromptSignature}. Definitions group into {@link PromptFamily} catalogues.

Conformance is structural, not present/absent: {@link checkConformance} grades free-text output (a required structured output that only free text arrived for is a `warning`, an empty output a `fail`), and {@link checkConformanceFields} grades the exact set of produced field names (`fail` on a missing required field, `warning` on unexpected extras).

## Design notes

- Field and signature identities validate at construction (`signatureField`, `SignatureId`); empty names fail loud.
- Definitions are immutable values; the catalogue registry owns their lifetime.
- The verdict vocabulary is the fixed union {@link SignatureConformance}; producer-specific checks (for example the planner's per-unit criteria) return the same verdicts.

## Model Experience

None, as the pure library registers no model context; catalogue and planner consumers render its definitions into prompts they own.

#### KV Cache effect

None, as the package issues no model requests and invalidates no prefix any consumer already holds.

## Known Limitations and Deferred Work

- **No field-level output parsing** — `checkConformanceFields` grades a caller-supplied list of produced field names; extracting those names from a concrete JSON or list payload is the caller's responsibility.
