/**
 * The canonical-inputs gate: an evidence sample is foldable only when it
 * covers the signature's declared inputs. Pure functions.
 * @module @deepseek-ai/dsh-prompt-example/canonical
 */

import type { PromptSignature } from '@deepseek-ai/dsh-prompt-signature'
import type { Example } from './types.ts'

/** The canonical-inputs verdict for one sample against its signature. */
export type CanonicalVerdict =
  | { readonly ok: true }
  | { readonly ok: false; readonly missing: readonly string[] }

/**
 * Check one sample against its signature's declared inputs: every required
 * input field must carry a present, non-blank value. A sample missing
 * canonical inputs is rejected at fold time — a reward fold fed by malformed
 * samples corrupts every prior downstream.
 * @param example - the sample to check.
 * @param signature - the contract the sample claims to exercise.
 * @returns `ok` when every required input is covered, else the missing names.
 */
export function checkCanonicalInputs(
  example: Example,
  signature: PromptSignature,
): CanonicalVerdict {
  const missing = signature.inputFields
    .filter(field => field.required)
    .map(field => field.name)
    .filter((name) => {
      const value = example.inputs[name]
      return value === undefined || value.trim().length === 0
    })
  return missing.length === 0 ? { ok: true } : { ok: false, missing }
}
