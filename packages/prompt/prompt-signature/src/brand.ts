/**
 * The signature package's owned branded id: prompt signature identity. The
 * `Branded<B>` primitive lives in `@deepseek-ai/dsh-brand`.
 * @module @deepseek-ai/dsh-prompt-signature/brand
 */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque branded identity of one prompt signature, equal to the prompt name. */
export type SignatureId = Branded<'SignatureId'>

/**
 * Brand one non-empty signature name as a {@link SignatureId}.
 * @param value - candidate signature identity; whitespace-only or empty rejects.
 * @returns the branded identity.
 * @throws when `value` is empty after trimming.
 */
export function SignatureId(value: string): SignatureId {
  if (value.trim().length === 0) {
    throw new Error('prompt-signature: signature id must be a non-empty string')
  }
  return value as SignatureId
}
