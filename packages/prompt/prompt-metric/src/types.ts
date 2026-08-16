/**
 * Metric types for the prompt-optimization seams: one scoring function shape
 * shared by evaluation and optimization. Types only — no runtime code.
 * @module @deepseek-ai/dsh-prompt-metric/types
 */

import type { PromptSignature } from '@deepseek-ai/dsh-prompt-signature'
import type { Example } from '@deepseek-ai/dsh-prompt-example'
import type { MetricName } from './brand.ts'

/**
 * One produced output under measurement: free text, structured field values,
 * or both. Field values are keyed by the signature's output field names.
 */
export interface Prediction {
  /** The turn's free-text output; absent when the producer is structured only. */
  readonly text?: string
  /** Produced output values keyed by output field name. */
  readonly fields?: Readonly<Record<string, string>>
}

/** The graded unit: one example, one prediction, the contract both claim. */
export interface MetricSample {
  /** The signature the sample and prediction belong to. */
  readonly signature: PromptSignature
  /** The scored task sample. */
  readonly example: Example
  /** The produced output under measurement. */
  readonly prediction: Prediction
}

/**
 * One metric outcome: a score in [0, 1] plus optional textual feedback a
 * reflective optimizer consumes alongside the score.
 */
export interface MetricScore {
  /** The outcome score, 0 (failed) to 1 (fully satisfied). */
  readonly score: number
  /** Optional textual feedback naming what the score reflects. */
  readonly feedback?: string
}

/**
 * A scoring function over one graded unit. Synchronous providers return the
 * score directly; model-backed judges may return a promise.
 */
export type PromptMetric = (sample: MetricSample) => MetricScore | Promise<MetricScore>

/** One named metric registration. */
export interface MetricSpec {
  /** The metric's registry identity. */
  readonly name: MetricName
  /** The scoring function. */
  readonly metric: PromptMetric
}
