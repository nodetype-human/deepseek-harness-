/** Wire vocabulary for the prompt-improve Remote service. Client-safe. @module @deepseek-ai/dsh-host-prompt-improve/types */

/** One improvement request carrying the composer draft to rewrite. */
export interface PromptImproveRequest {
  /** The raw natural-language draft to rewrite. */
  readonly text: string
}

/** Successful improvement carrying the structured XML prompt. */
export interface PromptImproveSuccess {
  readonly ok: true
  /** The rewritten structured XML prompt. */
  readonly improved: string
  /** Provider route used for the rewrite. */
  readonly provider: string
  /** Model id used for the rewrite. */
  readonly model: string
}

/** Failed improvement carrying a human-readable reason. */
export interface PromptImproveFailure {
  readonly ok: false
  readonly error: string
}

/** Outcome of one improvement attempt. */
export type PromptImproveResult = PromptImproveSuccess | PromptImproveFailure
