/**
 * The conformance metric: maps the signature's structural verdict onto a
 * score. Pure, deterministic, and model-free.
 * @module @deepseek-ai/dsh-prompt-metric/conformance
 */

import { checkConformance, checkConformanceFields } from '@deepseek-ai/dsh-prompt-signature'
import type { SignatureConformance } from '@deepseek-ai/dsh-prompt-signature'
import type { MetricSample, MetricScore } from './types.ts'

/** The fixed verdict-to-score mapping the conformance metric applies. */
const VERDICT_SCORES: Record<SignatureConformance, number> = {
  pass: 1,
  warning: 0.5,
  fail: 0,
  'not-applicable': 1,
}

/**
 * Build the conformance metric: field-valued predictions grade against the
 * produced field names, free-text predictions against the declared output
 * types. Scores follow the fixed mapping — pass 1, warning 0.5, fail 0,
 * not-applicable 1 — and the feedback names the verdict.
 * @returns the synchronous scoring function.
 */
export function conformanceMetric(): (sample: MetricSample) => MetricScore {
  return (sample) => {
    const verdict = sample.prediction.fields !== undefined
      ? checkConformanceFields(sample.signature, Object.keys(sample.prediction.fields))
      : checkConformance(sample.signature, sample.prediction.text ?? '')
    const score: MetricScore = {
      score: VERDICT_SCORES[verdict],
      feedback: `conformance: ${verdict}`,
    }
    return score
  }
}
