/**
 * Deterministic task identity over canonical input values. Pure functions.
 * @module @deepseek-ai/dsh-prompt-example/task-id
 */

import { TaskId } from './brand.ts'

const FNV_OFFSET_BASIS = 0x811c9dc5
const FNV_PRIME = 0x01000193

/**
 * FNV-1a 32-bit hash of one string, returned as an unsigned integer. Order of
 * input text changes the digest; equal text always yields the equal digest.
 * @param text - the text to digest.
 * @returns the unsigned 32-bit digest.
 */
function fnv1a(text: string): number {
  let hash = FNV_OFFSET_BASIS
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, FNV_PRIME) >>> 0
  }
  return hash
}

/**
 * Derive the deterministic task identity of one canonical input map: the
 * FNV-1a digest of the field entries sorted by name, rendered as eight hex
 * characters. Field order in the input map does not affect the result, and
 * equal input values always yield the equal identity — the property paired
 * variant comparisons rely on.
 * @param inputs - canonical input values keyed by field name.
 * @returns the branded task identity.
 */
export function taskIdOf(inputs: Readonly<Record<string, string>>): TaskId {
  const canonical = Object.keys(inputs)
    .sort()
    .map(name => `${name}=${inputs[name]}`)
    .join('\n')
  return TaskId(fnv1a(canonical).toString(16).padStart(8, '0'))
}
