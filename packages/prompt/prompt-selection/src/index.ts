/**
 * Evidence-gated variant selection (`ctx.promptSelection`): the deterministic
 * bandit that folds scored samples into per-variant priors and serves the
 * variant the evidence promotes. Selection is consumer policy — the catalogue
 * stays a pure registry — and the policy never serves an unproven
 * non-baseline, never folds a held-out task into a prior, and fails closed
 * for unknown variants.
 * @module @deepseek-ai/dsh-prompt-selection
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { TaskId } from '@deepseek-ai/dsh-prompt-example'
import type { SignatureId } from '@deepseek-ai/dsh-prompt-signature'
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-prompt-catalog'
import { DEFAULT_SELECTION, resolveSelectionConfig } from './config.ts'
import type { SelectionConfig, SelectionSpec } from './config.ts'
import { SignatureEvidence } from './evidence.ts'
import { selectVariant } from './select.ts'
import type { EvidenceSample, SelectionDecision, VariantEvidence } from './types.ts'

export { DEFAULT_SELECTION, resolveSelectionConfig } from './config.ts'
export type { SelectionConfig, SelectionSpec } from './config.ts'
export { SignatureEvidence } from './evidence.ts'
export { selectVariant } from './select.ts'
export type { SelectionPick } from './select.ts'
export type { EvidenceSample, SelectionDecision, SelectionReason, VariantEvidence } from './types.ts'

/** Exact change of served variant recorded before the flip takes effect. */
export interface PromptSelectionFlipEventData {
  /** Signature whose serving variant changed. */
  readonly signature: string
  /** The version served before the flip. */
  readonly from: string
  /** The version served after the flip. */
  readonly to: string
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Log-only record of one served-variant change for a session. */
    'prompt-selection/flip': PromptSelectionFlipEventData
  }
}

/**
 * The selection service. Evidence folds through {@link PromptSelection.record},
 * serving resolves through {@link PromptSelection.select}; both are pure
 * functions of the recorded samples and the validated policy, so equal
 * evidence always selects the equal variant.
 */
export class PromptSelection extends Service {
  /** Services required before selection can resolve variants. */
  static inject = ['promptCatalog']

  /** Loader schema for the selection discipline. */
  static Config: z<SelectionConfig> = z.object({
    minSamples: z.number().step(1).min(1).default(DEFAULT_SELECTION.minSamples),
    explorationC: z.number().default(DEFAULT_SELECTION.explorationC),
    selectionMargin: z.number().default(DEFAULT_SELECTION.selectionMargin),
    minPairs: z.number().step(1).min(1).default(DEFAULT_SELECTION.minPairs),
    heldOutDivisor: z.number().step(1).min(2).default(DEFAULT_SELECTION.heldOutDivisor),
  })

  /** Validated immutable selection policy. */
  readonly spec: SelectionSpec
  private readonly evidence = new Map<string, SignatureEvidence>()
  private readonly lastServed = new Map<string, string>()

  /**
   * Build the selection service over the composed catalogue.
   * @param ctx - Cordis context carrying the prompt catalogue.
   * @param config - untrusted discipline overrides.
   */
  constructor(ctx: Context, config: SelectionConfig = {}) {
    super(ctx, 'promptSelection')
    this.spec = resolveSelectionConfig(config)
  }

  /**
   * Fold one scored sample into its variant's evidence. The variant must
   * exist in the catalogue, the score must lie in [0, 1], and the task
   * identity must be valid — a malformed sample throws rather than
   * corrupting the priors it would feed.
   * @param sample - the scored sample attributed to the served variant.
   * @returns whether the sample's task landed in the held-out slice.
   */
  record(sample: EvidenceSample): { heldOut: boolean } {
    if (typeof sample.score !== 'number' || Number.isNaN(sample.score) || sample.score < 0 || sample.score > 1) {
      throw new Error(`prompt-selection: score must lie in [0, 1], got ${sample.score}`)
    }
    TaskId(sample.taskId)
    if (this.ctx.promptCatalog.variant(sample.signature, sample.version) === undefined) {
      throw new Error(`prompt-selection: catalogue has no variant "${sample.signature}" v${sample.version}`)
    }
    const store = this.storeFor(String(sample.signature))
    store.record(sample)
    return { heldOut: store.heldOut(sample.taskId) }
  }

  /**
   * Resolve the variant one signature serves under the recorded evidence.
   * The first-registered variant is the baseline; a challenger displaces it
   * only through the duel, margin, or re-exploration rules, and a signature
   * without catalogue variants yields `undefined` so the consumer fails
   * closed. When a session is supplied, a change of served variant appends a
   * `prompt-selection/flip` event before the new variant takes effect.
   * @param signature - signature to resolve.
   * @param session - optional session receiving flip records.
   * @returns the served variant, its baseline, and the reason; `undefined`
   * when the catalogue holds no variant for the signature.
   */
  select(signature: SignatureId | string, session?: Session): SelectionDecision | undefined {
    const variants = this.ctx.promptCatalog.variants(signature)
    const baseline = variants[0]
    if (baseline === undefined) return undefined
    const store = this.evidence.get(String(signature)) ?? new SignatureEvidence(this.spec.heldOutDivisor)
    const pick = selectVariant(variants, store, this.spec)
    const served = pick.def
    if (session !== undefined) {
      const key = `${session.id}:${String(signature)}`
      const last = this.lastServed.get(key)
      if (last !== undefined && last !== served.version) {
        session.append('prompt-selection/flip', {
          signature: String(signature),
          from: last,
          to: served.version,
        })
      }
      this.lastServed.set(key, served.version)
    }
    return { served, baseline, reason: pick.reason }
  }

  /**
   * The recorded evidence of one signature's variants.
   * @param signature - signature to summarize.
   * @returns per-variant summaries in first-record order, or `undefined`
   * without recorded samples.
   */
  evidenceFor(signature: SignatureId | string): VariantEvidence[] | undefined {
    const store = this.evidence.get(String(signature))
    if (store === undefined) return undefined
    return store.versions().map(version => store.summary(version))
  }

  /** The signature's evidence store, created on first fold. */
  private storeFor(signature: string): SignatureEvidence {
    const existing = this.evidence.get(signature)
    if (existing !== undefined) return existing
    const store = new SignatureEvidence(this.spec.heldOutDivisor)
    this.evidence.set(signature, store)
    return store
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    promptSelection: PromptSelection
  }
}

export default PromptSelection
