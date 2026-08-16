/**
 * The deterministic bandit: a pure function of the recorded evidence and the
 * selection policy, with no RNG, so equal evidence always selects the equal
 * variant.
 * @module @deepseek-ai/dsh-prompt-selection/select
 */

import type { PromptDef } from '@deepseek-ai/dsh-prompt-signature'
import type { SignatureEvidence } from './evidence.ts'
import type { SelectionSpec } from './config.ts'
import type { SelectionReason } from './types.ts'

/** One bandit outcome over the variant set of a signature. */
export interface SelectionPick {
  /** The chosen variant. */
  readonly def: PromptDef
  /** Why the chosen variant won. */
  readonly reason: SelectionReason
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/**
 * Select the variant to serve from one signature's variants and evidence.
 *
 * The discipline, in order: the first-registered variant is the baseline and
 * is always eligible. A challenger becomes promotable by winning at least
 * `minPairs` matched-task duels against the baseline by the selection margin,
 * or — below the duel bar — by a matured prior (at least `minSamples` folded
 * samples) leading the baseline prior by the margin; a bare argmax would
 * spend task-difficulty noise as signal. The highest-prior promotable
 * challenger wins; a tie keeps the baseline. Finally, the deterministic UCB
 * rule re-explores a lagging matured challenger once its optimistic bound
 * (`prior + c·sqrt(ln N / n)`) clears the chosen variant's prior —
 * uncertainty-proportional, so a clearly worse rival stays parked while a
 * plausible one is re-tried. The baseline is exempt from re-exploration:
 * promotion is evidence-gated, and optimism must not unseat a promoted
 * winner in favor of the shipped default. An unproven non-baseline is never
 * served, and an empty variant set throws so the caller fails closed.
 * @param variants - the signature's catalogue variants, registration order;
 * at least one.
 * @param evidence - the folded per-variant evidence.
 * @param spec - the validated selection policy.
 * @returns the chosen variant and reason.
 * @throws when the variant set is empty.
 */
export function selectVariant(
  variants: readonly PromptDef[],
  evidence: SignatureEvidence,
  spec: SelectionSpec,
): SelectionPick {
  const baseline = variants[0]
  if (baseline === undefined) {
    throw new Error('prompt-selection: selectVariant requires at least one variant')
  }
  const baselineSummary = evidence.summary(baseline.version)
  const baselinePrior = baselineSummary.prior ?? 0
  if (variants.length === 1) return { def: baseline, reason: 'baseline' }

  let winnerDef = baseline
  let reason: SelectionReason = 'baseline'
  let winnerPrior = baselinePrior
  for (const challenger of variants.slice(1)) {
    const summary = evidence.summary(challenger.version)
    if (summary.count < spec.minSamples || summary.prior === undefined) continue
    const duel = evidence.pairs(challenger.version, baseline.version)
    const wonDuel = duel.folded.length >= spec.minPairs && mean(duel.folded) >= spec.selectionMargin
    const clearedMargin = summary.prior >= baselinePrior + spec.selectionMargin
    if (!wonDuel && !clearedMargin) continue
    if (summary.prior > winnerPrior || winnerDef.version === baseline.version) {
      winnerDef = challenger
      reason = wonDuel ? 'duel' : 'exploit'
      winnerPrior = summary.prior
    }
  }

  const totalFolded = variants.reduce((sum, variant) => sum + evidence.summary(variant.version).count, 0)
  if (totalFolded > 1) {
    for (const variant of variants) {
      if (variant.version === winnerDef.version || variant.version === baseline.version) continue
      const summary = evidence.summary(variant.version)
      if (summary.count < spec.minSamples || summary.prior === undefined) continue
      const optimistic = summary.prior + spec.explorationC * Math.sqrt(Math.log(totalFolded) / summary.count)
      if (optimistic > winnerPrior) {
        winnerDef = variant
        reason = 're-explore'
        winnerPrior = summary.prior
      }
    }
  }
  return { def: winnerDef, reason }
}
