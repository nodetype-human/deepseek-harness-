/**
 * DSPy-style signature core: typed, versioned LLM call-site contracts, the
 * prompt definitions that fulfil them, and structural conformance checks.
 * Pure library — no Cordis services, no IO.
 * @module @deepseek-ai/dsh-prompt-signature
 */

import { SignatureId } from './brand.ts'
import type { FieldType, PromptDef, PromptSignature, SignatureField } from './types.ts'

export { SignatureId } from './brand.ts'
export { checkConformance, checkConformanceFields } from './conformance.ts'
export type {
  FieldType,
  PromptDef,
  PromptFamily,
  PromptSignature,
  SignatureConformance,
  SignatureField,
} from './types.ts'

/**
 * Build a fully specified {@link SignatureField}.
 * @param name - the field's stable, non-empty name.
 * @param description - the per-field instruction.
 * @param required - whether a conforming sample must cover the field.
 * @param fieldType - the declared structural type.
 * @returns the immutable field declaration.
 * @throws when `name` is empty after trimming.
 */
export function signatureField(
  name: string,
  description: string,
  required: boolean,
  fieldType: FieldType,
): SignatureField {
  if (name.trim().length === 0) {
    throw new Error('prompt-signature: field name must be a non-empty string')
  }
  return Object.freeze({ name, description, required, fieldType })
}

/**
 * A required free-text field — the common case.
 * @param name - the field's stable, non-empty name.
 * @param description - the per-field instruction.
 * @returns the immutable field declaration.
 */
export function textField(name: string, description = ''): SignatureField {
  return signatureField(name, description, true, 'text')
}

/**
 * A required structured list field — a typed output a free-text-only response
 * cannot confirm.
 * @param name - the field's stable, non-empty name.
 * @param description - the per-field instruction.
 * @returns the immutable field declaration.
 */
export function listField(name: string, description = ''): SignatureField {
  return signatureField(name, description, true, 'list')
}

/**
 * The domain {@link PromptSignature} one prompt definition fulfils — the
 * contract whose `id` is the prompt `name`.
 * @param def - the signature-linked prompt definition.
 * @returns the lifted signature with the definition's fields and version.
 */
export function signatureOf(def: PromptDef): PromptSignature {
  return Object.freeze({
    id: SignatureId(def.name),
    name: def.name,
    version: def.version,
    inputFields: def.inputFields,
    outputFields: def.outputFields,
  })
}
