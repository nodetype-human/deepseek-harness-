/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-planning`.
 * @module @deepseek-ai/dsh-planning/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-planning'

/** Cordis companion plugin name. */
export const name = 'planning-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the package owns the pure work-graph core and the
 * abstract engine declaration; graph correctness is enforced by construction
 * and unit tests, and the loaded provider owns its runtime state.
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
