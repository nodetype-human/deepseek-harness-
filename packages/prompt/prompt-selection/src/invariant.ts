/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-prompt-selection`.
 * @module @deepseek-ai/dsh-prompt-selection/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-prompt-selection'

/** Cordis companion plugin name. */
export const name = 'prompt-selection-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: a malformed sample — unknown variant, score outside
 * [0, 1], or blank task identity — throws synchronously in `record()`, so
 * the evidence store can never hold a sample the catalogue does not know;
 * the fold contract is proven by the package tests.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
