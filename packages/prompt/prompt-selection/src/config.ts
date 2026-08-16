/**
 * Selection discipline constants and configuration resolution. Every default
 * encodes a failure the discipline exists to prevent.
 * @module @deepseek-ai/dsh-prompt-selection/config
 */

/** Deployment-tunable selection policy; every field optional with defaults. */
export interface SelectionConfig {
  /** Samples a non-baseline variant needs before it may be served. */
  readonly minSamples?: number
  /** Exploration weight of the deterministic UCB re-sampling rule. */
  readonly explorationC?: number
  /** Prior lead a challenger needs to displace the baseline. */
  readonly selectionMargin?: number
  /** Matched-task duels a challenger needs before its paired verdict is trusted. */
  readonly minPairs?: number
  /** One task in this many is held out from selection priors. */
  readonly heldOutDivisor?: number
}

/** Validated immutable selection policy. */
export interface SelectionSpec {
  /** Samples a non-baseline variant needs before it may be served. */
  readonly minSamples: number
  /** Exploration weight of the deterministic UCB re-sampling rule. */
  readonly explorationC: number
  /** Prior lead a challenger needs to displace the baseline. */
  readonly selectionMargin: number
  /** Matched-task duels a challenger needs before its paired verdict is trusted. */
  readonly minPairs: number
  /** One task in this many is held out from selection priors. */
  readonly heldOutDivisor: number
}

/**
 * The defaults the legacy loop converged on. A non-baseline variant needs
 * three samples before serving (a single lucky sample never promotes); the
 * UCB exploration weight is 0.3; a challenger must lead the baseline prior by
 * 0.05 to displace it; paired duels are trusted after three matched tasks;
 * and one task in four is held out from selection priors.
 */
export const DEFAULT_SELECTION: SelectionSpec = Object.freeze({
  minSamples: 3,
  explorationC: 0.3,
  selectionMargin: 0.05,
  minPairs: 3,
  heldOutDivisor: 4,
})

const CONFIG_KEYS: ReadonlySet<string> = new Set([
  'minSamples',
  'explorationC',
  'selectionMargin',
  'minPairs',
  'heldOutDivisor',
])

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`prompt-selection: ${name} must be a positive integer`)
  }
}

/**
 * Validate and detach selection configuration: unknown keys, non-positive
 * integers, a non-positive exploration weight, an out-of-range margin, and a
 * held-out divisor below two all throw.
 * @param config - untrusted deployment policy.
 * @returns immutable policy with defaults applied.
 */
export function resolveSelectionConfig(config: SelectionConfig): SelectionSpec {
  const candidate: unknown = config
  if (candidate === null || typeof candidate !== 'object') {
    throw new Error('prompt-selection: configuration is required')
  }
  const value = candidate as SelectionConfig
  for (const key of Object.keys(value)) {
    if (!CONFIG_KEYS.has(key)) throw new Error(`prompt-selection: unknown config key "${key}"`)
  }
  const minSamples = value.minSamples ?? DEFAULT_SELECTION.minSamples
  const explorationC = value.explorationC ?? DEFAULT_SELECTION.explorationC
  const selectionMargin = value.selectionMargin ?? DEFAULT_SELECTION.selectionMargin
  const minPairs = value.minPairs ?? DEFAULT_SELECTION.minPairs
  const heldOutDivisor = value.heldOutDivisor ?? DEFAULT_SELECTION.heldOutDivisor
  assertPositiveInteger('minSamples', minSamples)
  assertPositiveInteger('minPairs', minPairs)
  assertPositiveInteger('heldOutDivisor', heldOutDivisor)
  if (!(typeof explorationC === 'number' && explorationC > 0)) {
    throw new Error('prompt-selection: explorationC must be a positive number')
  }
  if (heldOutDivisor < 2) {
    throw new Error('prompt-selection: heldOutDivisor must be at least 2')
  }
  if (!(typeof selectionMargin === 'number' && selectionMargin > 0 && selectionMargin < 1)) {
    throw new Error('prompt-selection: selectionMargin must lie in (0, 1)')
  }
  return Object.freeze({ minSamples, explorationC, selectionMargin, minPairs, heldOutDivisor })
}
