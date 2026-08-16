/** Package-owned invariant companion. @module @deepseek-ai/dsh-host-prompt-improve/invariant */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-host-prompt-improve'

/** Cordis companion plugin name. */
export const name = 'host-prompt-improve-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the gateway is a stateless Remote — every rewrite is a
 * standalone auxiliary LLM call with no durable or projected state to relate.
 */
const install: InvariantInstaller = () => {}

/** Register this package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
