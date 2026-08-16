/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-prompt-optimizer`.
 * @module @deepseek-ai/dsh-prompt-optimizer/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-prompt-optimizer'

/** Cordis companion plugin name. */
export const name = 'prompt-optimizer-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: an empty child text, an unknown parent, and a
 * frontier beyond its cap throw synchronously in `evolve()`, and every child
 * passes the catalogue's registration-time validation before it exists, so
 * the optimizer can never persist an incoherent variant for an event-stream
 * check to catch; the evolve contract is proven by the package tests.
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
