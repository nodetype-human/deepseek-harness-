/**
 * Structural conformance checks of produced output against a signature's
 * declared output fields. Pure functions.
 * @module @deepseek-ai/dsh-prompt-signature/conformance
 */

import type { PromptSignature, SignatureConformance } from './types.ts'

/**
 * Check a turn's free-text output against a signature's declared output
 * fields — the per-signature conformance verdict.
 *
 * Typed and structural, not merely present or absent:
 * - `not-applicable` when the signature declares no outputs.
 * - `fail` when the output is empty but a required output was expected.
 * - `warning` when text arrived but a required non-text output was
 *   contracted — the structure cannot be verified from free text, so it is a
 *   soft mismatch rather than a clean pass.
 * - `pass` when every required output is text-typed and non-empty text arrived.
 * @param signature - the contract the output is measured against.
 * @param output - the turn's free-text output.
 * @returns the structural verdict.
 */
export function checkConformance(signature: PromptSignature, output: string): SignatureConformance {
  if (signature.outputFields.length === 0) return 'not-applicable'
  if (output.trim().length === 0) return 'fail'
  // Non-empty text satisfies text-typed required outputs; a required output of
  // a structured type cannot be confirmed from free text.
  if (signature.outputFields.some(field => field.required && field.fieldType !== 'text')) {
    return 'warning'
  }
  return 'pass'
}

/**
 * Structurally check the set of output field names a turn actually produced
 * against the signature's required outputs — the field-level validation a
 * structured (for example JSON) producer enables.
 *
 * `fail` if any required output is missing; `warning` if every required output
 * is present but unexpected extra fields appeared; `pass` on an exact cover;
 * `not-applicable` when no outputs are declared.
 * @param signature - the contract the produced fields are measured against.
 * @param produced - output field names the turn actually produced.
 * @returns the structural verdict.
 */
export function checkConformanceFields(
  signature: PromptSignature,
  produced: readonly string[],
): SignatureConformance {
  if (signature.outputFields.length === 0) return 'not-applicable'
  const missing = signature.outputFields
    .some(field => field.required && !produced.includes(field.name))
  if (missing) return 'fail'
  const known = (name: string): boolean =>
    signature.outputFields.some(field => field.name === name)
  if (produced.some(name => !known(name))) return 'warning'
  return 'pass'
}
