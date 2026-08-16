/**
 * Registers the built-in signature-linked prompt families (agent, critic,
 * meta, experience, query) on `ctx.promptCatalog`. Named exports preserve
 * loader injection metadata.
 * @module @deepseek-ai/dsh-prompt-catalog-builtin
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only: projects the ctx.promptCatalog declaration onto this module.
import type {} from '@deepseek-ai/dsh-prompt-catalog'
import { BUILTIN_FAMILIES } from './families.ts'

export { BUILTIN_FAMILIES } from './families.ts'

/** Cordis plugin name. */
export const name = 'prompt-catalog-builtin'
/** Services required before the built-in catalogue registers. */
export const inject = ['promptCatalog']

/**
 * Register every built-in family on the prompt catalogue.
 * @param ctx - context exposing the prompt catalogue service.
 */
export function apply(ctx: Context): void {
  for (const family of BUILTIN_FAMILIES) {
    ctx.promptCatalog.registerFamily(family)
  }
}
