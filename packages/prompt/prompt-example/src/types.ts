/**
 * Evidence example and dataset types: the signature-linked task samples the
 * prompt-optimization seams score, fold, and compare. Types only — no runtime
 * code.
 * @module @deepseek-ai/dsh-prompt-example/types
 */

import type { SignatureId } from '@deepseek-ai/dsh-prompt-signature'
import type { ExampleId, TaskId } from './brand.ts'

/** Where an example came from: authored for evaluation or observed in a run. */
export type ExampleSource = 'authored' | 'observed'

/**
 * One signature-linked task sample: canonical named input values, optional
 * expected output values, and the deterministic task identity that pairs the
 * same task across prompt variants.
 */
export interface Example {
  /** Example identity; unique within one dataset split. */
  readonly id: ExampleId
  /** Signature the sample exercises. */
  readonly signature: SignatureId
  /** Deterministic task identity derived from the input values. */
  readonly taskId: TaskId
  /** Canonical input values keyed by the signature's input field names. */
  readonly inputs: Readonly<Record<string, string>>
  /** Expected output values keyed by output field names; absent when unlabeled. */
  readonly expectedOutputs?: Readonly<Record<string, string>>
  /** Whether the sample was authored for evaluation or observed in a run. */
  readonly source: ExampleSource
}

/**
 * A named collection of examples split for optimization and confirmation. The
 * splits are disjoint by example identity: a task present in both would feed
 * the confirmation gate from the same evidence that drives selection.
 */
export interface Dataset {
  /** The dataset's stable name. */
  readonly name: string
  /** Samples the optimization may score and fold freely. */
  readonly train: readonly Example[]
  /** Samples held back for promotion confirmation. */
  readonly dev: readonly Example[]
}
