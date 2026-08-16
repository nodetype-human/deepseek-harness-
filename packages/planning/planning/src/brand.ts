/**
 * The planner's owned branded id: work-unit identity. The `Branded<B>`
 * primitive lives in `@deepseek-ai/dsh-brand`.
 * @module @deepseek-ai/dsh-planning/brand
 */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque branded identity of one work unit inside a plan. */
export type WorkUnitId = Branded<'WorkUnitId'>

/**
 * Brand one non-empty unit id as a {@link WorkUnitId}.
 * @param value - candidate unit identity; whitespace-only or empty rejects.
 * @returns the branded identity.
 * @throws when `value` is empty after trimming.
 */
export function WorkUnitId(value: string): WorkUnitId {
  if (value.trim().length === 0) {
    throw new Error('planning: work unit id must be a non-empty string')
  }
  return value as WorkUnitId
}
