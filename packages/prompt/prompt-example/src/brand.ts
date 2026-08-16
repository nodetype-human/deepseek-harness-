/**
 * Branded identities for evidence examples and their task keys.
 * @module @deepseek-ai/dsh-prompt-example/brand
 */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque identity of one evidence example. */
export type ExampleId = Branded<'ExampleId'>
/** Opaque identity of one task — the paired-comparison key across variants. */
export type TaskId = Branded<'TaskId'>

/**
 * Brand one non-empty example identity.
 * @param value - the identity text to brand.
 * @returns the branded identity.
 */
export function ExampleId(value: string): ExampleId {
  if (value.trim().length === 0) {
    throw new Error('prompt-example: example id must be a non-empty string')
  }
  return value as ExampleId
}

/**
 * Brand one non-empty task identity.
 * @param value - the identity text to brand.
 * @returns the branded identity.
 */
export function TaskId(value: string): TaskId {
  if (value.trim().length === 0) {
    throw new Error('prompt-example: task id must be a non-empty string')
  }
  return value as TaskId
}
