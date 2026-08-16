/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-prompt-metric`.
 * @module @deepseek-ai/dsh-prompt-metric/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-prompt-metric'

/** Cordis companion plugin name. */
export const name = 'prompt-metric-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: duplicate metric names and malformed checks are
 * rejected synchronously at registration and construction, so the registry
 * can never reach an incoherent state for an event-stream check to catch;
 * the registration contract is proven by the package tests.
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
