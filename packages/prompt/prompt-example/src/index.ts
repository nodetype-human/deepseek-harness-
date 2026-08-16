/**
 * Signature-linked evidence examples and datasets for the prompt-optimization
 * seams: typed task samples with deterministic task identity, the
 * canonical-inputs gate, and train/dev dataset containers. A pure library
 * with no Cordis service and no IO.
 * @module @deepseek-ai/dsh-prompt-example
 */

import type { SignatureId } from '@deepseek-ai/dsh-prompt-signature'
import { ExampleId } from './brand.ts'
import { taskIdOf } from './task-id.ts'
import type { Dataset, Example, ExampleSource } from './types.ts'

export { ExampleId, TaskId } from './brand.ts'
export { checkCanonicalInputs } from './canonical.ts'
export type { CanonicalVerdict } from './canonical.ts'
export { taskIdOf } from './task-id.ts'
export type { Dataset, Example, ExampleSource } from './types.ts'

/** The spec one example is built from. */
export interface ExampleSpec {
  /** Signature the sample exercises. */
  readonly signature: SignatureId
  /** Canonical input values keyed by the signature's input field names. */
  readonly inputs: Readonly<Record<string, string>>
  /** Expected output values keyed by output field names; absent when unlabeled. */
  readonly expectedOutputs?: Readonly<Record<string, string>>
  /** Where the sample came from; authored by default. */
  readonly source?: ExampleSource
}

/**
 * Build one evidence example. The identity is derived deterministically as
 * `<signature>@<taskId>`, so the same signature and input values always
 * produce the same example identity.
 * @param spec - signature, input values, and optional expected outputs.
 * @returns the immutable example.
 */
export function example(spec: ExampleSpec): Example {
  const taskId = taskIdOf(spec.inputs)
  return {
    id: ExampleId(`${spec.signature}@${taskId}`),
    signature: spec.signature,
    taskId,
    inputs: { ...spec.inputs },
    ...(spec.expectedOutputs === undefined ? {} : { expectedOutputs: { ...spec.expectedOutputs } }),
    source: spec.source ?? 'authored',
  }
}

/**
 * Build one named dataset over disjoint splits. Duplicate example identities
 * within a split and any identity present in both splits throw: a task in
 * both splits would confirm promotions from the evidence that drove them.
 * @param name - the dataset's stable name.
 * @param train - samples the optimization may score and fold freely.
 * @param dev - samples held back for promotion confirmation.
 * @returns the immutable dataset.
 */
export function dataset(
  name: string,
  train: readonly Example[],
  dev: readonly Example[] = [],
): Dataset {
  if (name.trim().length === 0) {
    throw new Error('prompt-example: dataset name must be a non-empty string')
  }
  assertDistinct(train, 'train')
  assertDistinct(dev, 'dev')
  const trainIds = new Set(train.map(sample => sample.id))
  const leak = dev.find(sample => trainIds.has(sample.id))
  if (leak !== undefined) {
    throw new Error(`prompt-example: example "${leak.id}" appears in both splits of "${name}"`)
  }
  return { name, train: [...train], dev: [...dev] }
}

/** Reject a split holding the same example identity twice. */
function assertDistinct(split: readonly Example[], splitName: string): void {
  const seen = new Set<string>()
  for (const sample of split) {
    if (seen.has(sample.id)) {
      throw new Error(`prompt-example: duplicate example "${sample.id}" in ${splitName} split`)
    }
    seen.add(sample.id)
  }
}
