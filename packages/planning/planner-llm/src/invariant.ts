/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-planner-llm`.
 * @module @deepseek-ai/dsh-planner-llm/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-planner-llm'

/** Cordis companion plugin name. */
export const name = 'planner-llm-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the engine holds one immutable resolved config and
 * performs stateless auxiliary calls; plan validity is enforced by WorkGraph
 * construction and the fallback contract, both covered by package tests.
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
