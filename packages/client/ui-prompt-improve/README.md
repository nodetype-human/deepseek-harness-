# @deepseek-ai/dsh-client-ui-prompt-improve

English | [中文](README.zh.md)

Composer affordance that adds an optional "Improve" chip to the `conversation.input.right` tool-row seat, immediately before the send button. Clicking the chip rewrites the current draft into an optimized structured XML prompt through the [`promptImprove` Remote](../../host/prompt-improve/README.md) and replaces the draft in place so the change can be reviewed before sending; Alt-click improves and then sends without a separate review step.

The chip reads the draft and machine phase from the InputZone owner share and writes through the standard `inputActions` face (`setDraft`, `submit`); it keeps only transient busy/error state. It is disabled while the draft is empty, the input machine is not in the plain phase, or a rewrite is already in flight, and it surfaces Remote or business failures inline.

## Model Experience

Indirectly, through the host's `promptImprove` Remote: the browser half registers one slot entry and issues no model requests of its own; each click triggers one auxiliary provider request there (see that package's Model Experience).

#### KV Cache effect

None; this package assembles no model input.

## Known Limitations and Deferred Work

- **English-only copy** — the chip label and inline error strings are not localized; a locale dictionary is deferred.
- **No preview/undo** — the rewrite replaces the draft in place; the prior draft is only recoverable through the composer's own undo.
- **Single rewrite model** — the chip always targets the host default model selection; it cannot pick a model or reasoning effort per rewrite.
