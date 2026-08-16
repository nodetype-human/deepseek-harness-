/**
 * DSPy-style signature types: the typed, versioned call-site contract every
 * catalogue prompt fulfils. Types only — no runtime code.
 * @module @deepseek-ai/dsh-prompt-signature/types
 */

import type { SignatureId } from './brand.ts'

/**
 * The declared type of a signature input or output field. Conformance is
 * structural: a required non-text output cannot be confirmed from free text.
 */
export type FieldType = 'text' | 'list' | 'json'

/**
 * One typed, described field of a {@link PromptSignature}.
 *
 * A field is more than a name: `fieldType` enables structural validation of
 * produced output, `required` distinguishes a contract violation (a missing
 * required field) from a tolerable omission, and `description` is the
 * per-field instruction the prompt assembles from.
 */
export interface SignatureField {
  /** The field's stable name — the key it is produced or consumed under. */
  readonly name: string
  /** Human- and model-facing description: the per-field instruction. */
  readonly description: string
  /** Whether a conforming sample must cover this field. */
  readonly required: boolean
  /** The declared type used to structurally validate the field. */
  readonly fieldType: FieldType
}

/**
 * A typed, validatable LLM call-site contract (DSPy-style): declared input
 * and output fields paired with the identity the fulfilling prompt carries.
 */
export interface PromptSignature {
  /** Signature identity; equal to the fulfilling prompt's name. */
  readonly id: SignatureId
  /** Stable signature name. */
  readonly name: string
  /** The fulfilling prompt's version. */
  readonly version: string
  /** The typed input fields a comparable sample must cover. */
  readonly inputFields: readonly SignatureField[]
  /** The typed output fields the turn is expected to produce. */
  readonly outputFields: readonly SignatureField[]
}

/**
 * A signature-linked prompt: the optimizable contract plus the text fulfilling
 * it. The `name` doubles as the prompt's {@link SignatureId}.
 */
export interface PromptDef {
  /** Stable signature name (also the {@link SignatureId}). */
  readonly name: SignatureId
  /** The prompt version, bumped when the text changes materially. */
  readonly version: string
  /** The version this variant was derived from; absent for a baseline. */
  readonly parentVersion?: string
  /** The typed input fields a comparable sample must cover. */
  readonly inputFields: readonly SignatureField[]
  /** The typed output fields the turn is expected to produce. */
  readonly outputFields: readonly SignatureField[]
  /** The system-prompt text the agent runs. */
  readonly text: string
}

/** A named group of related prompt definitions — the unit of catalogue composition. */
export interface PromptFamily {
  /** The family's stable name. */
  readonly name: string
  /** The family's prompts, in declared order. */
  readonly prompts: readonly PromptDef[]
}

/**
 * The structural conformance verdict of one produced output against a
 * signature's declared output fields.
 */
export type SignatureConformance =
  /** Every required output is covered by output of the declared type. */
  | 'pass'
  /** Output arrived but a required structured output cannot be confirmed from it. */
  | 'warning'
  /** A required output is missing or the output is empty. */
  | 'fail'
  /** The signature declares no outputs. */
  | 'not-applicable'
