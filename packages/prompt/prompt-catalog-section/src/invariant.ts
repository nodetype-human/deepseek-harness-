/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-prompt-catalog-section`.
 * @module @deepseek-ai/dsh-prompt-catalog-section/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-prompt-catalog-section'

/** Cordis companion plugin name. */
export const name = 'prompt-catalog-section-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the section resolves catalogue data at assembly time
 * and owns no event stream or mutable state; the system-prompt assembly owns
 * section uniqueness and rendering.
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
