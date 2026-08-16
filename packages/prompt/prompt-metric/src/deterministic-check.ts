/**
 * The deterministic-check metric: fixed value checks over a prediction's
 * output fields, evaluated without a model call. Pure and deterministic.
 * @module @deepseek-ai/dsh-prompt-metric/deterministic-check
 */

import type { MetricSample, MetricScore } from './types.ts'

/** One check operator over a produced field value. */
export type CheckOp = 'equals' | 'contains' | 'not-contains'

/** One fixed check on one output field of the graded prediction. */
export interface OutputCheck {
  /** The output field name the check applies to. */
  readonly field: string
  /** The comparison operator. */
  readonly op: CheckOp
  /** The comparison value. */
  readonly value: string
}

const CHECK_OPS: ReadonlySet<string> = new Set(['equals', 'contains', 'not-contains'])

/**
 * Build the deterministic-check metric over a fixed check list. The score is
 * the fraction of checks that pass; the feedback names the failing checks.
 * A check over an absent field fails for `equals` and `contains` and passes
 * for `not-contains`, which an absent value cannot violate.
 * @param checks - the fixed checks; at least one, each fully specified.
 * @returns the synchronous scoring function.
 * @throws when the list is empty or a check is malformed.
 */
export function deterministicCheckMetric(checks: readonly OutputCheck[]): (sample: MetricSample) => MetricScore {
  if (checks.length === 0) {
    throw new Error('prompt-metric: deterministic-check metric needs at least one check')
  }
  for (const check of checks) {
    if (check.field.trim().length === 0) {
      throw new Error('prompt-metric: check field must be a non-empty string')
    }
    if (!CHECK_OPS.has(check.op)) {
      throw new Error(`prompt-metric: unknown check op "${check.op}"`)
    }
  }
  const frozen = checks.map(check => ({ ...check }))
  return (sample) => {
    const failed: string[] = []
    for (const check of frozen) {
      const value = sample.prediction.fields?.[check.field] ?? sample.prediction.text
      const passes = check.op === 'not-contains'
        ? value === undefined || !value.includes(check.value)
        : value !== undefined && (check.op === 'equals' ? value === check.value : value.includes(check.value))
      if (!passes) failed.push(`${check.field}:${check.op}`)
    }
    return {
      score: (frozen.length - failed.length) / frozen.length,
      ...(failed.length === 0 ? {} : { feedback: `failed checks: ${failed.join(', ')}` }),
    }
  }
}
