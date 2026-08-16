/**
 * Per-variant evidence accumulation: scored samples folded into priors with
 * the deterministic held-out slice.
 * @module @deepseek-ai/dsh-prompt-selection/evidence
 */

import type { TaskId } from '@deepseek-ai/dsh-prompt-example'
import type { EvidenceSample, VariantEvidence } from './types.ts'

/** One folded sample with its held-out assignment. */
interface RecordedSample {
  readonly taskId: TaskId
  readonly score: number
  readonly heldOut: boolean
}

/**
 * Evidence for the variants of one signature, keyed by version. Sample
 * recording is append-only; all derived quantities recompute from the
 * recorded samples so the store stays a pure function of its input.
 */
export class SignatureEvidence {
  private readonly samples = new Map<string, RecordedSample[]>()

  constructor(private readonly heldOutDivisor: number) {}

  /**
   * The deterministic held-out assignment of one task: tasks whose identity
   * hashes into the held-out slice never feed selection priors, whatever
   * variant serves them, so the same task is held out consistently across
   * variants.
   * @param taskId - the task identity to assign.
   * @returns whether the task is held out.
   */
  heldOut(taskId: TaskId): boolean {
    return Number.parseInt(taskId, 16) % this.heldOutDivisor === 0
  }

  /**
   * Fold one scored sample into its variant's evidence.
   * @param sample - the scored sample, attributed to the served variant.
   */
  record(sample: EvidenceSample): void {
    const bucket = this.samples.get(sample.version) ?? []
    bucket.push({ taskId: sample.taskId, score: sample.score, heldOut: this.heldOut(sample.taskId) })
    this.samples.set(sample.version, bucket)
  }

  /**
   * The versions holding at least one recorded sample.
   * @returns version strings in first-record order.
   */
  versions(): string[] {
    return [...this.samples.keys()]
  }

  /**
   * One variant's evidence summary.
   * @param version - the variant to summarize.
   * @returns counts and prior; the prior is undefined without folded samples.
   */
  summary(version: string): VariantEvidence {
    const recorded = this.samples.get(version) ?? []
    const folded = recorded.filter(sample => !sample.heldOut)
    const prior = folded.length === 0
      ? undefined
      : folded.reduce((sum, sample) => sum + sample.score, 0) / folded.length
    return {
      version,
      count: folded.length,
      heldOutCount: recorded.length - folded.length,
      ...(prior === undefined ? {} : { prior }),
    }
  }

  /**
   * Matched-task pairs between two variants: tasks both variants ran, split
   * by held-out assignment. Held-out pairs confirm promotions; folded pairs
   * drive selection.
   * @param challenger - the contender's version.
   * @param incumbent - the incumbent's version.
   * @returns paired score differences (challenger minus incumbent) per task.
   */
  pairs(
    challenger: string,
    incumbent: string,
  ): { folded: readonly number[]; heldOut: readonly number[] } {
    const incumbentByTask = new Map<TaskId, number>()
    for (const sample of this.samples.get(incumbent) ?? []) {
      incumbentByTask.set(sample.taskId, sample.score)
    }
    const folded: number[] = []
    const heldOut: number[] = []
    for (const sample of this.samples.get(challenger) ?? []) {
      const incumbentScore = incumbentByTask.get(sample.taskId)
      if (incumbentScore === undefined) continue
      const delta = sample.score - incumbentScore
      if (sample.heldOut) heldOut.push(delta)
      else folded.push(delta)
    }
    return { folded, heldOut }
  }
}
